"""Mission Control: an ambient wall dashboard served and controlled by Home Assistant."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import Event, HomeAssistant, ServiceCall, callback
from homeassistant.helpers import (
    config_validation as cv,
    device_registry as dr,
    entity_registry as er,
)
from homeassistant.helpers.typing import ConfigType

from .const import (
    CONF_CALENDAR,
    CONF_CAMERA_1,
    CONF_CAMERA_1_TRIGGER,
    CONF_CAMERA_2,
    CONF_CAMERA_2_TRIGGER,
    CONF_FLIGHTS,
    CONF_MUSIC_PLAYERS,
    CONF_PRINTERS,
    CONF_RADIUS_KM,
    CONF_WASTE,
    CONF_WEATHER,
    DEFAULT_RADIUS_KM,
    DOMAIN,
    EVENT,
    PRINTER_ROLES,
    URL_BASE,
)

PLATFORMS = [Platform.SELECT, Platform.NUMBER, Platform.SWITCH]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
FRONTEND_DIR = Path(__file__).parent / "frontend"

SERVICE_SHOW_CAMERA = "show_camera"
SERVICE_SHOW_MESSAGE = "show_message"
SERVICE_NEXT_SCENE = "next_scene"

_SECONDS = vol.All(vol.Coerce(float), vol.Range(min=3, max=120))
SHOW_CAMERA_SCHEMA = vol.Schema(
    {
        vol.Required("camera"): cv.entity_id,
        vol.Optional("title"): cv.string,
        vol.Optional("subtitle"): cv.string,
        vol.Optional("seconds"): _SECONDS,
    }
)
SHOW_MESSAGE_SCHEMA = vol.Schema(
    {
        vol.Required("text"): cv.string,
        vol.Optional("title"): cv.string,
        vol.Optional("seconds"): _SECONDS,
    }
)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Serve the dashboard page and register the WebSocket commands and services."""
    if FRONTEND_DIR.is_dir():
        await hass.http.async_register_static_paths(
            [StaticPathConfig(URL_BASE, str(FRONTEND_DIR), cache_headers=False)]
        )

    websocket_api.async_register_command(hass, ws_config)
    websocket_api.async_register_command(hass, ws_subscribe)

    # The services put a command on the event bus; open dashboards receive it
    # through their mission_control/subscribe subscription.
    @callback
    def show_camera(call: ServiceCall) -> None:
        hass.bus.async_fire(EVENT, {"action": "camera", **call.data})

    @callback
    def show_message(call: ServiceCall) -> None:
        hass.bus.async_fire(EVENT, {"action": "message", **call.data})

    @callback
    def next_scene(call: ServiceCall) -> None:
        hass.bus.async_fire(EVENT, {"action": "next"})

    hass.services.async_register(DOMAIN, SERVICE_SHOW_CAMERA, show_camera, SHOW_CAMERA_SCHEMA)
    hass.services.async_register(DOMAIN, SERVICE_SHOW_MESSAGE, show_message, SHOW_MESSAGE_SCHEMA)
    hass.services.async_register(DOMAIN, SERVICE_NEXT_SCENE, next_scene)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Create the control entities."""
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Remove the control entities."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)


def _printer_entities(hass: HomeAssistant, device_id: str) -> dict[str, str]:
    """Find the entity for each printer role among the entities of one device."""
    entries = er.async_entries_for_device(er.async_get(hass), device_id)
    found: dict[str, str] = {}
    for role, keys in PRINTER_ROLES.items():
        domain = "image" if role == "image" else "sensor"
        candidates = [e for e in entries if e.domain == domain]
        match = next((e for e in candidates if e.translation_key in keys), None)
        if match is None:
            # Fall back to the end of the unique id. The shortest id wins, so
            # "..._status" is preferred over "..._ams_status".
            by_suffix = [
                e for e in candidates if any(e.unique_id.endswith(f"_{key}") for key in keys)
            ]
            match = min(by_suffix, key=lambda e: len(e.unique_id), default=None)
        if match is not None:
            found[role] = match.entity_id
    return found


def build_config(hass: HomeAssistant, entry: ConfigEntry) -> dict[str, Any]:
    """Build what the dashboard needs to know: which entities to read."""
    settings = {**entry.data, **entry.options}
    entity_registry = er.async_get(hass)
    device_registry = dr.async_get(hass)

    printers = []
    for device_id in settings.get(CONF_PRINTERS, []):
        device = device_registry.async_get(device_id)
        if device is None:
            continue
        printers.append(
            {
                "name": device.name_by_user or device.name or "Printer",
                "entities": _printer_entities(hass, device_id),
            }
        )

    camera_events = [
        {"trigger": settings[trigger], "camera": settings[camera]}
        for trigger, camera in (
            (CONF_CAMERA_1_TRIGGER, CONF_CAMERA_1),
            (CONF_CAMERA_2_TRIGGER, CONF_CAMERA_2),
        )
        if settings.get(trigger) and settings.get(camera)
    ]

    def control(platform: str, key: str) -> str | None:
        return entity_registry.async_get_entity_id(platform, DOMAIN, f"{entry.entry_id}_{key}")

    return {
        "radius_km": settings.get(CONF_RADIUS_KM, DEFAULT_RADIUS_KM),
        "home": {"latitude": hass.config.latitude, "longitude": hass.config.longitude},
        "entities": {
            "sun": "sun.sun",
            "weather": settings.get(CONF_WEATHER),
            "flights": settings.get(CONF_FLIGHTS),
            "waste": settings.get(CONF_WASTE),
            "calendar": settings.get(CONF_CALENDAR),
        },
        "printers": printers,
        "music_players": settings.get(CONF_MUSIC_PLAYERS, []),
        "camera_events": camera_events,
        "control": {
            "scene": control("select", "scene"),
            "rotate": control("number", "rotate"),
            "display": control("switch", "display"),
            "camera_popups": control("switch", "camera_popups"),
        },
    }


@websocket_api.websocket_command({vol.Required("type"): "mission_control/config"})
@callback
def ws_config(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Return the dashboard configuration."""
    entries = hass.config_entries.async_entries(DOMAIN)
    if not entries:
        connection.send_error(msg["id"], "not_configured", "Mission Control is not set up")
        return
    connection.send_result(msg["id"], build_config(hass, entries[0]))


@websocket_api.websocket_command({vol.Required("type"): "mission_control/subscribe"})
@callback
def ws_subscribe(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Forward dashboard commands to this connection.

    A dashboard uses this instead of subscribing to the event bus, which
    Home Assistant only allows for administrators.
    """

    @callback
    def forward(event: Event) -> None:
        connection.send_message(websocket_api.event_message(msg["id"], event.data))

    connection.subscriptions[msg["id"]] = hass.bus.async_listen(EVENT, forward)
    connection.send_result(msg["id"])
