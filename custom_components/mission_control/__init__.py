"""Mission Control: an ambient wall dashboard served and controlled by Home Assistant."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from aiohttp import web
import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView, StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EVENT_HOMEASSISTANT_STOP, Platform
from homeassistant.core import Event, HomeAssistant, ServiceCall, callback
from homeassistant.helpers import (
    config_validation as cv,
    device_registry as dr,
    entity_registry as er,
)
from homeassistant.helpers.typing import ConfigType

from .const import (
    CONF_CALENDARS,
    CONF_CAMERA_1,
    CONF_CAMERA_1_TRIGGER,
    CONF_CAMERA_2,
    CONF_CAMERA_2_TRIGGER,
    CONF_CONSUMERS,
    CONF_DISPLAYS,
    CONF_FEED_IN_POWER,
    CONF_FLIGHTS,
    CONF_GRID_POWER,
    CONF_INFO_ENTITIES,
    CONF_MESSAGE_TRIGGERS,
    CONF_MORNING_END,
    CONF_MORNING_START,
    CONF_MUSIC_PLAYERS,
    CONF_NIGHT_END,
    CONF_NIGHT_MODE,
    CONF_NIGHT_START,
    CONF_PERSONS,
    CONF_PRESENCE_BLANK,
    CONF_PRINTERS,
    CONF_RADIUS_KM,
    CONF_SOLAR_POWER,
    CONF_VACUUM,
    CONF_VACUUM_MAP,
    CONF_WASTE_SENSORS,
    CONF_WEATHER,
    DEFAULT_RADIUS_KM,
    DOMAIN,
    EVENT,
    LEGACY_CALENDAR,
    LEGACY_WASTE,
    PRINTER_ROLES,
    URL_BASE,
)
from . import editor_api, stream
from .entity import Display, displays, find_display
from .store import STORE, MissionStore, get_store
from .pairing import PairPollView, PairStartView, async_cancel_all, async_find_display_user
from .toolpath import ToolpathView

PLATFORMS = [Platform.SELECT, Platform.NUMBER, Platform.SWITCH]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
FRONTEND_DIR = Path(__file__).parent / "frontend"
_BUILD = "build"
_HAS_PANEL = "has_panel"
PANEL_PATH = "mission-control"
_LEGACY_KEYS = (
    CONF_DISPLAYS, CONF_NIGHT_MODE, CONF_NIGHT_START, CONF_NIGHT_END, CONF_MORNING_START, CONF_MORNING_END,
)


def _read_build() -> str:
    """Identify the installed version and page build, so an open page can tell it is outdated."""
    version = json.loads((Path(__file__).parent / "manifest.json").read_text())["version"]
    assets = FRONTEND_DIR / "assets"
    names = sorted(p.name for p in assets.iterdir()) if assets.is_dir() else []
    return "+".join([version, *names])

SERVICE_SHOW_CAMERA = "show_camera"
SERVICE_SHOW_MESSAGE = "show_message"
SERVICE_NEXT_SCENE = "next_scene"

_SECONDS = vol.All(vol.Coerce(float), vol.Range(min=3, max=120))
_DISPLAY = {vol.Optional("display"): cv.string}
SHOW_CAMERA_SCHEMA = vol.Schema(
    {
        vol.Required("camera"): cv.entity_id,
        vol.Optional("title"): cv.string,
        vol.Optional("subtitle"): cv.string,
        vol.Optional("seconds"): _SECONDS,
        **_DISPLAY,
    }
)
SHOW_MESSAGE_SCHEMA = vol.Schema(
    {
        vol.Required("text"): cv.string,
        vol.Optional("title"): cv.string,
        vol.Optional("seconds"): _SECONDS,
        **_DISPLAY,
    }
)
NEXT_SCENE_SCHEMA = vol.Schema(_DISPLAY)


def _entry(hass: HomeAssistant) -> ConfigEntry | None:
    entries = hass.config_entries.async_entries(DOMAIN)
    return entries[0] if entries else None


class PageView(HomeAssistantView):
    """The dashboard page itself, always fetched fresh.

    The page names its script by content hash. A browser that keeps an old copy
    of the page would keep loading the old script after an update, so the page
    must not be cached; the script and other assets may be.
    """

    url = f"{URL_BASE}/index.html"
    extra_urls = [URL_BASE, f"{URL_BASE}/"]
    name = "mission_control:page"
    requires_auth = False

    async def get(self, request: web.Request) -> web.StreamResponse:
        page = FRONTEND_DIR / "index.html"
        if not page.is_file():
            raise web.HTTPNotFound
        if request.path != self.url:
            raise web.HTTPFound(self.url)
        return web.FileResponse(page, headers={"Cache-Control": "no-cache, no-store, must-revalidate"})


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Serve the dashboard page and register the WebSocket commands and services."""
    # Registered before the static files so it answers for the page itself.
    hass.http.register_view(PageView())
    if FRONTEND_DIR.is_dir():
        await hass.http.async_register_static_paths(
            [StaticPathConfig(URL_BASE, str(FRONTEND_DIR), cache_headers=False)]
        )
    hass.http.register_view(ToolpathView())
    hass.http.register_view(PairStartView())
    hass.http.register_view(PairPollView())

    @callback
    def forget_pairings(_event: Event) -> None:
        async_cancel_all(hass)

    hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP, forget_pairings)
    hass.data.setdefault(DOMAIN, {})[_BUILD] = await hass.async_add_executor_job(_read_build)
    hass.data[DOMAIN][_HAS_PANEL] = await hass.async_add_executor_job((FRONTEND_DIR / "panel.js").is_file)
    store = hass.data[DOMAIN][STORE] = MissionStore(hass)
    await store.async_load()
    editor_api.async_register(hass)
    stream.async_register(hass)

    websocket_api.async_register_command(hass, ws_config)
    websocket_api.async_register_command(hass, ws_subscribe)

    # The services put a command on the event bus; open dashboards receive it
    # through their mission_control/subscribe subscription. A command without
    # "display" goes to every display.
    def fire(action: str, call: ServiceCall) -> None:
        data = {"action": action, **call.data}
        entry = _entry(hass)
        if "display" in data and entry is not None:
            data["display"] = find_display(hass, entry, data["display"]).slug
        hass.bus.async_fire(EVENT, data)

    @callback
    def show_camera(call: ServiceCall) -> None:
        fire("camera", call)

    @callback
    def show_message(call: ServiceCall) -> None:
        fire("message", call)

    @callback
    def next_scene(call: ServiceCall) -> None:
        fire("next", call)

    hass.services.async_register(DOMAIN, SERVICE_SHOW_CAMERA, show_camera, SHOW_CAMERA_SCHEMA)
    hass.services.async_register(DOMAIN, SERVICE_SHOW_MESSAGE, show_message, SHOW_MESSAGE_SCHEMA)
    hass.services.async_register(DOMAIN, SERVICE_NEXT_SCENE, next_scene, NEXT_SCENE_SCHEMA)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Create the control entities of every display and show the editor in the sidebar."""
    _migrate_legacy(hass, entry)
    # Displays paired with an earlier version could also control things; from now on they only read.
    await async_find_display_user(hass)
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    await _register_panel(hass)

    # Remove the device (and with it the entities) of a display that is no longer configured.
    wanted = {display.device_identifier(entry) for display in displays(hass, entry)}
    device_registry = dr.async_get(hass)
    for device in dr.async_entries_for_config_entry(device_registry, entry.entry_id):
        if not device.identifiers & wanted:
            device_registry.async_remove_device(device.id)

    entry.async_on_unload(entry.add_update_listener(_async_reload))
    return True


@callback
def _migrate_legacy(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Move displays and the night/morning times of earlier versions into the editor's storage."""
    settings = {**entry.data, **entry.options}
    if not any(key in settings for key in _LEGACY_KEYS):
        return
    store = get_store(hass)
    for name in str(settings.get(CONF_DISPLAYS, "")).split(","):
        if name.strip():
            store.add_display(name)
    rules = []
    every_day = list(range(7))
    night = settings.get(CONF_NIGHT_MODE)
    if night in ("clock", "dark") and settings.get(CONF_NIGHT_START) and settings.get(CONF_NIGHT_END):
        rules.append({"days": every_day, "from": settings[CONF_NIGHT_START][:5], "to": settings[CONF_NIGHT_END][:5], "mode": night, "scenes": []})
    if settings.get(CONF_MORNING_START) and settings.get(CONF_MORNING_END):
        rules.append({"days": every_day, "from": settings[CONF_MORNING_START][:5], "to": settings[CONF_MORNING_END][:5], "mode": "scenes", "scenes": ["agenda"]})
    if rules and not store.schedule(""):
        store.set_schedule("", rules)
    hass.config_entries.async_update_entry(
        entry,
        data={key: value for key, value in entry.data.items() if key not in _LEGACY_KEYS},
        options={key: value for key, value in entry.options.items() if key not in _LEGACY_KEYS},
    )


async def _register_panel(hass: HomeAssistant) -> None:
    """Add the editor to Home Assistant's sidebar (administrators only)."""
    if "frontend" not in hass.config.components or not hass.data[DOMAIN].get(_HAS_PANEL):
        return
    from homeassistant.components import frontend, panel_custom  # only with a user interface

    if PANEL_PATH in hass.data.get(frontend.DATA_PANELS, {}):
        return
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_PATH,
        webcomponent_name="mission-control-panel",
        sidebar_title="Mission Control",
        sidebar_icon="mdi:monitor-dashboard",
        # The build is part of the address so browsers fetch the editor anew after an update.
        module_url=f"{URL_BASE}/panel.js?v={abs(hash(hass.data[DOMAIN][_BUILD]))}",
        require_admin=True,
    )


async def _async_reload(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Changed settings may add or remove displays, so set the entry up again."""
    await hass.config_entries.async_reload(entry.entry_id)
    # Open dashboards read their settings once at start; tell them to start over.
    hass.bus.async_fire(EVENT, {"action": "reload"})


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Remove the control entities.

    Displays that wait for confirmation are kept: naming a display sets the entry
    up again, and its token must still be there when the display picks it up.
    """
    if "frontend" in hass.config.components:
        from homeassistant.components import frontend

        frontend.async_remove_panel(hass, PANEL_PATH, warn_if_unknown=False)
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


def _vacuum(hass: HomeAssistant, settings: dict[str, Any]) -> dict[str, Any]:
    """The vacuum, its map and the sensors of the same device worth showing."""
    entity_id = settings.get(CONF_VACUUM)
    if not entity_id:
        return {}
    found: dict[str, Any] = {"entity": entity_id, "map": settings.get(CONF_VACUUM_MAP)}
    registry = er.async_get(hass)
    entry = registry.async_get(entity_id)
    if entry is None or entry.device_id is None:
        return found
    for sensor in er.async_entries_for_device(registry, entry.device_id):
        if sensor.domain != "sensor":
            continue
        if (sensor.device_class or sensor.original_device_class) == "battery":
            found.setdefault("battery", sensor.entity_id)
        elif "current_statistics_area" in sensor.unique_id or "current_statistics_area" in sensor.entity_id:
            found.setdefault("area", sensor.entity_id)
        elif "current_statistics_time" in sensor.unique_id or "current_statistics_time" in sensor.entity_id:
            found.setdefault("time", sensor.entity_id)
    return found


def build_config(hass: HomeAssistant, entry: ConfigEntry, display: Display) -> dict[str, Any]:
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
                "id": device_id,
                # Bambuddy appends "(model / serial)" to the device name; keep the part before it.
                "name": (device.name_by_user or device.name or "Printer").split(" (")[0],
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
        return entity_registry.async_get_entity_id(platform, DOMAIN, display.unique_id(entry, key))

    calendars = settings.get(CONF_CALENDARS) or (
        [settings[LEGACY_CALENDAR]] if settings.get(LEGACY_CALENDAR) else []
    )
    waste_sensors = settings.get(CONF_WASTE_SENSORS) or (
        [settings[LEGACY_WASTE]] if settings.get(LEGACY_WASTE) else []
    )

    return {
        "build": hass.data.get(DOMAIN, {}).get(_BUILD),
        "display": display.slug,
        "radius_km": settings.get(CONF_RADIUS_KM, DEFAULT_RADIUS_KM),
        "home": {"latitude": hass.config.latitude, "longitude": hass.config.longitude},
        "entities": {
            "sun": "sun.sun",
            "weather": settings.get(CONF_WEATHER),
            "flights": settings.get(CONF_FLIGHTS),
        },
        "calendars": calendars,
        "waste_sensors": waste_sensors,
        "printers": printers,
        "music_players": settings.get(CONF_MUSIC_PLAYERS, []),
        "energy": {
            "grid": settings.get(CONF_GRID_POWER),
            "feed_in": settings.get(CONF_FEED_IN_POWER),
            "solar": settings.get(CONF_SOLAR_POWER),
            "consumers": settings.get(CONF_CONSUMERS, []),
        },
        "vacuum": _vacuum(hass, settings),
        "persons": settings.get(CONF_PERSONS, []),
        "info_entities": settings.get(CONF_INFO_ENTITIES, []),
        "camera_events": camera_events,
        "message_triggers": settings.get(CONF_MESSAGE_TRIGGERS, []),
        "presence_blank": settings.get(CONF_PRESENCE_BLANK, False),
        # Schedule of this display and the custom scenes, both made in the editor.
        "rules": get_store(hass).schedule(display.slug),
        "scenes": [{"id": key, **scene} for key, scene in get_store(hass).scenes.items()],
        "control": {
            "scene": control("select", "scene"),
            "rotate": control("number", "rotate"),
            "display": control("switch", "display"),
            "camera_popups": control("switch", "camera_popups"),
        },
    }


@websocket_api.websocket_command(
    {vol.Required("type"): "mission_control/config", vol.Optional("display"): str}
)
@callback
def ws_config(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Return the dashboard configuration for one display."""
    entry = _entry(hass)
    if entry is None:
        connection.send_error(msg["id"], "not_configured", "Mission Control is not set up")
        return
    display = find_display(hass, entry, msg.get("display"))
    connection.send_result(msg["id"], build_config(hass, entry, display))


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
