"""The lean data stream for a display.

A dashboard used to subscribe to every entity of Home Assistant and work out
on its own which ones matter. On a small display computer that costs frames:
thousands of entities, many of them changing every second. Here the
integration decides what a display needs, sends only that, and bundles
changes so the display hears from it at most twice a second.

It also fetches calendar events for the display. A display's access token may
only read, and asking a calendar for its events is a service call.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.const import EVENT_STATE_CHANGED
from homeassistant.core import Event, HomeAssistant, State, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.event import async_call_later
from homeassistant.util import dt as dt_util

from .const import DOMAIN

SIGNAL_NEEDS = f"{DOMAIN}_needs_changed"
FLUSH_SECONDS = 0.5
AGENDA_DAYS = 7

# Whole groups a display shows without the user choosing each entity:
# places on the radar, the house status, cameras for pop-ups.
_DOMAINS = ("zone.", "light.", "cover.", "camera.")
_OPENINGS = ("door", "window", "garage_door")


def _collect(value: Any, found: set[str]) -> None:
    """Gather everything that looks like an entity id from a nested config."""
    if isinstance(value, str):
        if "." in value and " " not in value and "/" not in value:
            found.add(value)
    elif isinstance(value, dict):
        for item in value.values():
            _collect(item, found)
    elif isinstance(value, (list, tuple)):
        for item in value:
            _collect(item, found)


def needed_entities(config: dict[str, Any]) -> tuple[set[str], bool]:
    """The entities a display's config names, and whether it wants every media player."""
    found: set[str] = {"zone.home"}
    for key in (
        "entities", "calendars", "waste_sensors", "music_players", "energy", "vacuum",
        "persons", "info_entities", "camera_events", "message_triggers", "control",
    ):
        _collect(config.get(key), found)
    for printer in config.get("printers", []):
        _collect(printer.get("entities"), found)
    for scene in config.get("scenes", []):
        for element in scene.get("elements", []):
            _collect(element.get("entity"), found)
            _collect(element.get("entities"), found)
    # Without chosen players the music scene follows whichever player is playing.
    return found, not config.get("music_players")


def _wanted(entity_id: str, state: State | None, named: set[str], all_players: bool) -> bool:
    if entity_id in named or entity_id.startswith(_DOMAINS):
        return True
    if all_players and entity_id.startswith("media_player."):
        return True
    return (
        state is not None
        and entity_id.startswith("binary_sensor.")
        and state.attributes.get("device_class") in _OPENINGS
    )


def _dump(state: State) -> dict[str, Any]:
    return {"entity_id": state.entity_id, "state": state.state, "attributes": dict(state.attributes)}


@websocket_api.websocket_command(
    {vol.Required("type"): "mission_control/subscribe_states", vol.Optional("display"): str}
)
@callback
def ws_subscribe_states(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Send the states a display needs, then their changes in small bundles."""
    from . import _entry, build_config  # imported late: __init__ imports this module
    from .entity import find_display

    entry = _entry(hass)
    if entry is None:
        connection.send_error(msg["id"], "not_configured", "Mission Control is not set up")
        return
    display = find_display(hass, entry, msg.get("display"))

    named: set[str] = set()
    all_players = False
    pending: dict[str, dict[str, Any] | None] = {}
    cancel_flush: list[Any] = []

    def send(payload: dict[str, Any]) -> None:
        connection.send_message(websocket_api.event_message(msg["id"], payload))

    @callback
    def flush(_now: datetime | None = None) -> None:
        cancel_flush.clear()
        if not pending:
            return
        changed = {key: value for key, value in pending.items() if value is not None}
        removed = [key for key, value in pending.items() if value is None]
        pending.clear()
        send({"changed": changed, "removed": removed})

    @callback
    def state_changed(event: Event) -> None:
        entity_id = event.data["entity_id"]
        new_state = event.data["new_state"]
        if not _wanted(entity_id, new_state or event.data["old_state"], named, all_players):
            return
        pending[entity_id] = _dump(new_state) if new_state is not None else None
        if not cancel_flush:
            cancel_flush.append(async_call_later(hass, FLUSH_SECONDS, flush))

    @callback
    def snapshot() -> None:
        """Send everything the display needs (at the start, and when its needs change)."""
        nonlocal named, all_players
        named, all_players = needed_entities(build_config(hass, entry, display))
        pending.clear()
        send(
            {
                "states": {
                    state.entity_id: _dump(state)
                    for state in hass.states.async_all()
                    if _wanted(state.entity_id, state, named, all_players)
                }
            }
        )

    @callback
    def unsubscribe() -> None:
        for remove in (remove_listener, remove_signal, *cancel_flush):
            remove()

    remove_listener = hass.bus.async_listen(EVENT_STATE_CHANGED, state_changed)
    # A custom scene saved in the editor may show entities the display did not need before.
    remove_signal = async_dispatcher_connect(hass, SIGNAL_NEEDS, snapshot)
    connection.subscriptions[msg["id"]] = unsubscribe
    connection.send_result(msg["id"])
    snapshot()


@websocket_api.websocket_command(
    {vol.Required("type"): "mission_control/agenda", vol.Optional("display"): str}
)
@websocket_api.async_response
async def ws_agenda(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The events of the configured calendars for the coming week."""
    from . import _entry, build_config
    from .entity import find_display

    entry = _entry(hass)
    if entry is None:
        connection.send_error(msg["id"], "not_configured", "Mission Control is not set up")
        return
    calendars = [
        entity_id
        for entity_id in build_config(hass, entry, find_display(hass, entry, msg.get("display")))["calendars"]
        if hass.states.get(entity_id) is not None
    ]
    events: list[dict[str, Any]] = []
    if calendars and hass.services.has_service("calendar", "get_events"):
        start = dt_util.now()
        response = await hass.services.async_call(
            "calendar",
            "get_events",
            {
                "entity_id": calendars,
                "start_date_time": start.isoformat(),
                "end_date_time": (start + timedelta(days=AGENDA_DAYS)).isoformat(),
            },
            blocking=True,
            return_response=True,
        )
        for calendar, data in (response or {}).items():
            for event in data.get("events", []):
                events.append(
                    {
                        "calendar": calendar,
                        "summary": event.get("summary", ""),
                        "start": str(event.get("start", "")),
                        "end": str(event.get("end", "")),
                    }
                )
    connection.send_result(msg["id"], {"events": events})


@callback
def async_register(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_subscribe_states)
    websocket_api.async_register_command(hass, ws_agenda)
