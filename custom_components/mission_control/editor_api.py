"""WebSocket commands of the editor panel (administrators only)."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.util import dt as dt_util

from .const import DOMAIN, EVENT, SCENES
from .entity import displays
from .pairing import PairingError, async_approve, async_pending, async_revoke
from .store import EditorError, get_store
from .stream import SIGNAL_NEEDS

SIGNAL_SCENES = f"{DOMAIN}_scenes_changed"
STATUS = "display_status"
STATUS_MAX_AGE = 90  # seconds after which a display counts as off

_TIME = vol.Match(r"^\d{2}:\d{2}$")
RULE_SCHEMA = vol.Schema(
    {
        vol.Required("days"): [vol.All(int, vol.Range(min=0, max=6))],
        vol.Required("from"): _TIME,
        vol.Required("to"): _TIME,
        vol.Required("mode"): vol.In(["scenes", "clock", "dark"]),
        vol.Optional("scenes", default=list): [str],
    }
)
SCENE_SCHEMA = vol.Schema(
    {
        vol.Required("name"): str,
        vol.Optional("background", default="blue"): str,
        vol.Optional("rotate", default=True): bool,
        vol.Optional("elements", default=list): [dict],
    }
)


def _entry(hass: HomeAssistant):
    entries = hass.config_entries.async_entries(DOMAIN)
    return entries[0] if entries else None


@callback
def _refresh_dashboards(hass: HomeAssistant) -> None:
    """Tell open dashboards that scenes or schedules changed."""
    hass.bus.async_fire(EVENT, {"action": "config"})


def _state(hass: HomeAssistant) -> dict[str, Any]:
    store = get_store(hass)
    entry = _entry(hass)
    return {
        "builtin_scenes": [scene for scene in SCENES if scene != "auto"],
        "scenes": [{"id": key, **scene} for key, scene in store.scenes.items()],
        "displays": [
            {
                "slug": display.slug,
                "name": display.name,
                "schedule": store.schedule(display.slug),
                "paired": bool(store.tokens(display.slug)),
                # What the display last reported about itself (scene, frame rate), if it is on.
                "status": hass.data[DOMAIN].get(STATUS, {}).get(display.slug),
            }
            for display in (displays(hass, entry) if entry else [])
        ],
        "pending": async_pending(hass),
    }


def _command(schema: dict[Any, Any]):
    """An admin-only command that answers with the editor's whole state."""

    def decorator(func):
        @websocket_api.websocket_command(schema)
        @websocket_api.require_admin
        @websocket_api.async_response
        async def handler(hass, connection, msg):
            if _entry(hass) is None:
                connection.send_error(msg["id"], "not_configured", "Mission Control is not set up")
                return
            try:
                extra = await func(hass, msg) or {}
            except (EditorError, PairingError, vol.Invalid) as err:
                connection.send_error(msg["id"], "invalid", str(err))
                return
            connection.send_result(msg["id"], {**_state(hass), **extra})

        return handler

    return decorator


@_command({vol.Required("type"): "mission_control/editor/get"})
async def ws_get(hass: HomeAssistant, msg: dict[str, Any]) -> None:
    return None


@_command(
    {
        vol.Required("type"): "mission_control/editor/save_scene",
        vol.Optional("scene_id"): vol.Any(str, None),
        vol.Required("scene"): dict,
    }
)
async def ws_save_scene(hass: HomeAssistant, msg: dict[str, Any]) -> dict[str, Any]:
    scene_id = get_store(hass).save_scene(msg.get("scene_id"), SCENE_SCHEMA(msg["scene"]))
    async_dispatcher_send(hass, SIGNAL_SCENES)
    async_dispatcher_send(hass, SIGNAL_NEEDS)  # the scene may show entities not sent so far
    _refresh_dashboards(hass)
    return {"scene_id": scene_id}


@_command({vol.Required("type"): "mission_control/editor/delete_scene", vol.Required("scene_id"): str})
async def ws_delete_scene(hass: HomeAssistant, msg: dict[str, Any]) -> None:
    get_store(hass).remove_scene(msg["scene_id"])
    async_dispatcher_send(hass, SIGNAL_SCENES)
    _refresh_dashboards(hass)


@_command(
    {
        vol.Required("type"): "mission_control/editor/save_schedule",
        vol.Required("display"): str,
        vol.Required("rules"): list,
    }
)
async def ws_save_schedule(hass: HomeAssistant, msg: dict[str, Any]) -> None:
    get_store(hass).set_schedule(msg["display"], [RULE_SCHEMA(rule) for rule in msg["rules"]])
    _refresh_dashboards(hass)


@_command({vol.Required("type"): "mission_control/editor/add_display", vol.Required("name"): str})
async def ws_add_display(hass: HomeAssistant, msg: dict[str, Any]) -> None:
    get_store(hass).add_display(msg["name"])
    # A new display gets its own entities; setting the entry up again creates them.
    await hass.config_entries.async_reload(_entry(hass).entry_id)


@_command({vol.Required("type"): "mission_control/editor/delete_display", vol.Required("display"): str})
async def ws_delete_display(hass: HomeAssistant, msg: dict[str, Any]) -> None:
    if not msg["display"]:
        raise EditorError("The main display cannot be removed")
    await async_revoke(hass, msg["display"])
    get_store(hass).remove_display(msg["display"])
    await hass.config_entries.async_reload(_entry(hass).entry_id)


@_command(
    {
        vol.Required("type"): "mission_control/editor/approve",
        vol.Required("code"): str,
        vol.Optional("name"): vol.Any(str, None),
    }
)
async def ws_approve(hass: HomeAssistant, msg: dict[str, Any]) -> None:
    await async_approve(hass, msg["code"], msg.get("name"))


@_command({vol.Required("type"): "mission_control/editor/revoke", vol.Required("display"): str})
async def ws_revoke(hass: HomeAssistant, msg: dict[str, Any]) -> None:
    await async_revoke(hass, msg["display"])


@_command(
    {
        vol.Required("type"): "mission_control/editor/show_scene",
        vol.Required("display"): str,
        vol.Required("scene"): str,
    }
)
async def ws_show_scene(hass: HomeAssistant, msg: dict[str, Any]) -> None:
    """Show a scene on a display right now, to check it there."""
    hass.bus.async_fire(EVENT, {"action": "scene", "scene": msg["scene"], "display": msg["display"]})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "mission_control/status",
        vol.Optional("display", default=""): str,
        vol.Optional("scene", default=""): str,
        vol.Optional("fps", default=0): vol.Coerce(float),
        vol.Optional("level", default=0): int,
    }
)
@callback
def ws_status(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """A dashboard reports what it shows and how smoothly; kept in memory only."""
    hass.data[DOMAIN].setdefault(STATUS, {})[msg["display"]] = {
        "scene": msg["scene"][:40],
        "fps": round(msg["fps"]),
        "level": msg["level"],
        "seen": dt_util.utcnow().isoformat(),
    }
    connection.send_result(msg["id"])


@callback
def async_register(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_status)
    for command in (
        ws_get, ws_save_scene, ws_delete_scene, ws_save_schedule, ws_add_display, ws_delete_display,
        ws_approve, ws_revoke, ws_show_scene,
    ):
        websocket_api.async_register_command(hass, command)
