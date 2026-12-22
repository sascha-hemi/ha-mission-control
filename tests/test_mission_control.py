"""Tests for the Mission Control integration."""

import pytest

from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import device_registry as dr, entity_registry as er
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_capture_events

from custom_components.mission_control.toolpath import ToolpathError, parse_gcode

DOMAIN = "mission_control"

SECTIONS = (
    "weather", "agenda", "house", "energy", "flights", "printers",
    "music", "vacuum", "popups", "behavior", "displays",
)


def _form(**answers: dict) -> dict:
    """Answers for the sectioned form; sections that are not named stay empty."""
    return {name: answers.get(name, {}) for name in SECTIONS}


async def _setup(hass: HomeAssistant, data: dict) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, data=data, title="Mission Control")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


def _printer(hass: HomeAssistant, source: MockConfigEntry | None = None) -> str:
    """Register a printer device the way the Bambuddy integration does."""
    if source is None:
        source = MockConfigEntry(domain="bambuddy")
        source.add_to_hass(hass)
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=source.entry_id, identifiers={("bambuddy", "p1")}, name="A1 Mini (A1 Mini / 0000)"
    )
    registry = er.async_get(hass)
    for domain, key, translation_key in (
        ("sensor", "status", "print_status"),
        ("sensor", "ams_status", "ams_status"),
        ("sensor", "progress", "progress"),
        ("sensor", "current_layer", "current_layer"),
        ("sensor", "total_layers", "total_layers"),
        ("sensor", "remaining_time", "remaining_time"),
        ("sensor", "nozzle_temp", None),  # found through the unique id alone
        ("sensor", "bed_temp", "bed_temperature"),
        ("sensor", "current_print", "current_print"),
        ("image", "cover", "cover"),
    ):
        registry.async_get_or_create(
            domain, "bambuddy", f"entry_pSERIAL42_{key}", device_id=device.id,
            translation_key=translation_key, suggested_object_id=f"a1_{key}",
        )
    return device.id


async def test_config_flow(hass: HomeAssistant) -> None:
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    assert result["type"] is FlowResultType.FORM
    result = await hass.config_entries.flow.async_configure(
        result["flow_id"],
        _form(
            weather={"weather": "weather.home"},
            flights={"radius_km": 80},
            agenda={"calendars": ["calendar.family"]},
            behavior={"night_mode": "clock", "night_start": "23:00:00", "night_end": "06:00:00"},
        ),
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["data"] == {
        "weather": "weather.home",
        "radius_km": 80,
        "calendars": ["calendar.family"],
        "night_mode": "clock",
        "night_start": "23:00:00",
        "night_end": "06:00:00",
    }

    # Only one dashboard per Home Assistant.
    second = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    assert second["type"] is FlowResultType.ABORT


async def test_options_flow_replaces_settings(hass: HomeAssistant) -> None:
    # "calendar" is a setting of version 0.1.
    entry = await _setup(hass, {"weather": "weather.home", "calendar": "calendar.family"})
    result = await hass.config_entries.options.async_init(entry.entry_id)
    assert result["type"] is FlowResultType.FORM
    result = await hass.config_entries.options.async_configure(
        result["flow_id"], _form(weather={"weather": "weather.other"}, flights={"radius_km": 60})
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    assert {**entry.data, **entry.options} == {"weather": "weather.other", "radius_km": 60}


async def test_control_entities(hass: HomeAssistant) -> None:
    await _setup(hass, {})
    assert hass.states.get("select.mission_control_scene").state == "auto"
    assert float(hass.states.get("number.mission_control_scene_duration").state) == 25
    assert hass.states.get("switch.mission_control_display").state == "on"
    assert hass.states.get("switch.mission_control_camera_pop_ups").state == "on"

    await hass.services.async_call(
        "select", "select_option",
        {"entity_id": "select.mission_control_scene", "option": "energy"}, blocking=True,
    )
    await hass.services.async_call(
        "switch", "turn_off", {"entity_id": "switch.mission_control_display"}, blocking=True
    )
    await hass.services.async_call(
        "number", "set_value",
        {"entity_id": "number.mission_control_scene_duration", "value": 40}, blocking=True,
    )
    assert hass.states.get("select.mission_control_scene").state == "energy"
    assert hass.states.get("switch.mission_control_display").state == "off"
    assert float(hass.states.get("number.mission_control_scene_duration").state) == 40


async def test_ws_config(hass: HomeAssistant, hass_ws_client) -> None:
    device_id = _printer(hass)
    await _setup(
        hass,
        {
            "weather": "weather.home",
            "waste": "sensor.waste",  # setting of version 0.1
            "printers": [device_id],
            "grid_power": "sensor.grid",
            "consumers": ["sensor.fridge"],
            "persons": ["person.a"],
            "presence_blank": True,
            "night_mode": "dark",
            "camera_1_trigger": "binary_sensor.doorbell",
            "camera_1": "camera.door",
            "camera_2_trigger": "binary_sensor.person",  # no camera chosen: ignored
        },
    )
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "mission_control/config"})
    response = await client.receive_json()
    assert response["success"]
    config = response["result"]

    assert config["display"] == ""
    assert "+index-" in config["build"]  # version and page build, for outdated open pages
    assert config["radius_km"] == 60
    assert config["entities"] == {"sun": "sun.sun", "weather": "weather.home", "flights": None}
    assert config["waste_sensors"] == ["sensor.waste"]
    assert config["calendars"] == []
    assert config["energy"] == {"grid": "sensor.grid", "feed_in": None, "solar": None, "consumers": ["sensor.fridge"]}
    assert config["persons"] == ["person.a"]
    assert config["presence_blank"] is True
    assert config["schedule"]["night_mode"] == "dark"
    assert config["vacuum"] == {}
    assert config["camera_events"] == [{"trigger": "binary_sensor.doorbell", "camera": "camera.door"}]
    assert config["control"] == {
        "scene": "select.mission_control_scene",
        "rotate": "number.mission_control_scene_duration",
        "display": "switch.mission_control_display",
        "camera_popups": "switch.mission_control_camera_pop_ups",
    }
    assert config["printers"] == [
        {
            "id": device_id,
            "name": "A1 Mini",
            "entities": {
                "status": "sensor.a1_status",  # not the AMS status
                "progress": "sensor.a1_progress",
                "layer": "sensor.a1_current_layer",
                "layers": "sensor.a1_total_layers",
                "remaining": "sensor.a1_remaining_time",
                "nozzle": "sensor.a1_nozzle_temp",
                "bed": "sensor.a1_bed_temp",
                "job": "sensor.a1_current_print",
                "image": "image.a1_cover",
            },
        }
    ]


async def test_vacuum_sensors_are_found(hass: HomeAssistant, hass_ws_client) -> None:
    source = MockConfigEntry(domain="mqtt")
    source.add_to_hass(hass)
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=source.entry_id, identifiers={("mqtt", "robot")}, name="Robot"
    )
    registry = er.async_get(hass)
    registry.async_get_or_create("vacuum", "mqtt", "robot_vacuum", device_id=device.id, suggested_object_id="robot")
    registry.async_get_or_create(
        "sensor", "mqtt", "robot_battery", device_id=device.id,
        original_device_class="battery", suggested_object_id="robot_battery",
    )
    registry.async_get_or_create(
        "sensor", "mqtt", "robot_current_statistics_area", device_id=device.id, suggested_object_id="robot_area"
    )
    await _setup(hass, {"vacuum": "vacuum.robot", "vacuum_map": "camera.robot_map"})
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "mission_control/config"})
    config = (await client.receive_json())["result"]
    assert config["vacuum"] == {
        "entity": "vacuum.robot",
        "map": "camera.robot_map",
        "battery": "sensor.robot_battery",
        "area": "sensor.robot_area",
    }


async def test_additional_displays(hass: HomeAssistant, hass_ws_client) -> None:
    entry = await _setup(hass, {"displays": "Küche, Flur"})
    assert hass.states.get("select.mission_control_scene") is not None
    assert hass.states.get("select.mission_control_kuche_scene") is not None
    assert hass.states.get("switch.mission_control_flur_display") is not None

    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "mission_control/config", "display": "Küche"})
    config = (await client.receive_json())["result"]
    assert config["display"] == "kuche"
    assert config["control"]["scene"] == "select.mission_control_kuche_scene"

    # An unknown display gets the main display's entities.
    await client.send_json_auto_id({"type": "mission_control/config", "display": "nowhere"})
    assert (await client.receive_json())["result"]["control"]["scene"] == "select.mission_control_scene"

    # A command for one display carries its slug.
    events = async_capture_events(hass, "mission_control")
    await hass.services.async_call(DOMAIN, "next_scene", {"display": "Küche"}, blocking=True)
    assert events[0].data == {"action": "next", "display": "kuche"}

    # Removing a display removes its entities, and open dashboards are told to start over.
    events.clear()
    hass.config_entries.async_update_entry(entry, options={"displays": "Flur"})
    await hass.async_block_till_done()
    assert [event.data for event in events] == [{"action": "reload"}]
    assert hass.states.get("select.mission_control_kuche_scene") is None
    assert er.async_get(hass).async_get("select.mission_control_kuche_scene") is None
    assert hass.states.get("select.mission_control_flur_scene") is not None


async def test_ws_config_without_entry(hass: HomeAssistant, hass_ws_client) -> None:
    from homeassistant.setup import async_setup_component

    assert await async_setup_component(hass, DOMAIN, {})
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "mission_control/config"})
    response = await client.receive_json()
    assert not response["success"]
    assert response["error"]["code"] == "not_configured"


async def test_services_reach_a_subscribed_dashboard(hass: HomeAssistant, hass_ws_client) -> None:
    await _setup(hass, {})
    events = async_capture_events(hass, "mission_control")
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "mission_control/subscribe"})
    assert (await client.receive_json())["success"]

    await hass.services.async_call(
        DOMAIN, "show_message", {"text": "Waschmaschine fertig", "seconds": 8}, blocking=True
    )
    message = await client.receive_json()
    assert message["event"] == {"action": "message", "text": "Waschmaschine fertig", "seconds": 8.0}

    await hass.services.async_call(DOMAIN, "show_camera", {"camera": "camera.door"}, blocking=True)
    assert (await client.receive_json())["event"] == {"action": "camera", "camera": "camera.door"}

    await hass.services.async_call(DOMAIN, "next_scene", {}, blocking=True)
    assert (await client.receive_json())["event"] == {"action": "next"}
    assert len(events) == 3


async def test_dashboard_page_is_served(hass: HomeAssistant, hass_client) -> None:
    await _setup(hass, {})
    client = await hass_client()
    response = await client.get("/mission_control/index.html")
    assert response.status == 200
    assert "Mission Control" in await response.text()


GCODE = """
M83 ; relative extrusion
G1 Z0.2 F600
G1 X10 Y10 F9000        ; travel
G1 X20 Y10 E0.5         ; extrude
G1 X20 Y20 E0.5
G1 E-0.8 F1800          ; retract
G1 X50 Y50              ; travel
G1 X60 Y50 E0.4
; CHANGE_LAYER
G1 Z0.4
G1 X10 Y10
G1 X10 Y30 E0.9
"""


def test_parse_gcode() -> None:
    result = parse_gcode(GCODE)
    assert result["layers"] == [
        {"z": 0.2, "paths": [[10.0, 10.0, 20.0, 10.0, 20.0, 20.0], [50.0, 50.0, 60.0, 50.0]]},
        {"z": 0.4, "paths": [[10.0, 10.0, 10.0, 30.0]]},
    ]
    assert result["bounds"] == {"min": [10.0, 10.0, 0.2], "max": [60.0, 50.0, 0.4]}
    assert result["points"] == 7


def test_parse_gcode_absolute_extrusion_and_budget() -> None:
    lines = ["M82", "G92 E0", "G1 Z0.2", "G1 X0 Y0"]
    lines += [f"G1 X{i * 0.1:.1f} Y0 E{i * 0.01:.2f}" for i in range(1, 2001)]
    result = parse_gcode("\n".join(lines), max_points=50)
    assert result["points"] <= 50
    path = result["layers"][0]["paths"][0]
    assert path[:2] == [0.0, 0.0] and path[-2:] == [200.0, 0.0]  # both ends survive the thinning


def test_parse_gcode_without_extrusion() -> None:
    with pytest.raises(ToolpathError):
        parse_gcode("G1 X10 Y10\nG1 X20 Y20\n")


async def test_toolpath_view(hass: HomeAssistant, hass_client, aioclient_mock) -> None:
    bambuddy = MockConfigEntry(
        domain="bambuddy",
        data={"url": "http://bambuddy.local:8000", "api_key": "bb_test", "verify_ssl": True},
        options={"printers": [{"printer_id": 7, "printer_name": "A1", "serial_number": "SERIAL42"}]},
    )
    bambuddy.add_to_hass(hass)
    device_id = _printer(hass, bambuddy)
    await _setup(hass, {"printers": [device_id]})
    client = await hass_client()

    # No print running: Bambuddy names no archive.
    aioclient_mock.get(
        "http://bambuddy.local:8000/api/v1/printers/7/status", json={"current_archive_id": None}
    )
    response = await client.get(f"/api/mission_control/toolpath/{device_id}")
    assert response.status == 404

    aioclient_mock.clear_requests()
    aioclient_mock.get(
        "http://bambuddy.local:8000/api/v1/printers/7/status",
        json={"current_archive_id": 31, "current_plate_id": 2},
    )
    aioclient_mock.get("http://bambuddy.local:8000/api/v1/archives/31/gcode?plate=2", text=GCODE)
    response = await client.get(f"/api/mission_control/toolpath/{device_id}")
    assert response.status == 200
    body = await response.json()
    assert body["archive_id"] == 31 and body["plate"] == 2
    assert len(body["layers"]) == 2
    assert aioclient_mock.mock_calls[-1][3] == {"X-API-Key": "bb_test"}

    # A device that is not a Bambuddy printer.
    response = await client.get("/api/mission_control/toolpath/unknown")
    assert response.status == 404


async def test_pair_a_display(hass: HomeAssistant, hass_client_no_auth, hass_ws_client) -> None:
    from homeassistant.helpers import issue_registry as ir

    from custom_components.mission_control.pairing import USER_NAME, async_approve
    from custom_components.mission_control.repairs import async_create_fix_flow

    await _setup(hass, {})
    client = await hass_client_no_auth()

    # A display without access asks for a pairing and gets a code to show.
    response = await client.post("/api/mission_control/pair/start", json={"display": "Küche"})
    assert response.status == 200
    started = await response.json()
    code = started["code"]
    assert len(code) == 6 and code.isdigit()

    # Home Assistant announces it as a repair that an administrator can confirm.
    issue = ir.async_get(hass).async_get_issue(DOMAIN, f"pair_{code}")
    assert issue is not None and issue.is_fixable
    assert issue.translation_placeholders == {"code": f"{code[:3]} {code[3:]}", "display": "Küche"}

    # Nothing is handed out before that, and not to someone guessing the secret.
    response = await client.post("/api/mission_control/pair/poll", json={"id": started["id"]})
    assert await response.json() == {"status": "pending"}
    response = await client.post("/api/mission_control/pair/poll", json={"id": "guess"})
    assert response.status == 404
    response = await client.post("/api/mission_control/pair/poll", json={})
    assert response.status == 404

    # The administrator confirms in the repair flow.
    flow = await async_create_fix_flow(hass, issue.issue_id, issue.data)
    flow.hass = hass
    form = await flow.async_step_init()
    assert form["step_id"] == "confirm"
    assert form["description_placeholders"] == {"code": f"{code[:3]} {code[3:]}", "display": "Küche"}
    done = await flow.async_step_confirm({})
    assert done["type"] == "create_entry"
    assert ir.async_get(hass).async_get_issue(DOMAIN, f"pair_{code}") is None

    # The display picks its token up, exactly once.
    response = await client.post("/api/mission_control/pair/poll", json={"id": started["id"]})
    picked = await response.json()
    assert picked["status"] == "approved"
    response = await client.post("/api/mission_control/pair/poll", json={"id": started["id"]})
    assert response.status == 404

    # The token belongs to a dedicated user without admin rights and works for the dashboard.
    refresh_token = hass.auth.async_validate_access_token(picked["token"])
    assert refresh_token is not None
    assert refresh_token.user.name == USER_NAME
    assert not refresh_token.user.is_admin and not refresh_token.user.system_generated
    ws = await hass_ws_client(hass, picked["token"])
    await ws.send_json_auto_id({"type": "mission_control/config"})
    assert (await ws.receive_json())["success"]
    await ws.send_json_auto_id({"type": "mission_control/subscribe"})
    assert (await ws.receive_json())["success"]

    # A second display reuses the same user.
    response = await client.post("/api/mission_control/pair/start", json={})
    second = await response.json()
    await async_approve(hass, second["code"])
    users = [u for u in await hass.auth.async_get_users() if u.name == USER_NAME]
    assert len(users) == 1 and len(users[0].refresh_tokens) == 2


async def test_pairing_limits(hass: HomeAssistant, hass_client_no_auth, freezer) -> None:
    from datetime import timedelta

    from homeassistant.helpers import issue_registry as ir
    from pytest_homeassistant_custom_component.common import async_fire_time_changed

    from custom_components.mission_control.pairing import PairingError, async_approve

    # Without the integration set up there is nothing to pair with.
    from homeassistant.setup import async_setup_component

    assert await async_setup_component(hass, DOMAIN, {})
    client = await hass_client_no_auth()
    assert (await client.post("/api/mission_control/pair/start", json={})).status == 404

    await _setup(hass, {})
    codes = []
    for _ in range(5):
        response = await client.post("/api/mission_control/pair/start", json={})
        codes.append((await response.json())["code"])
    # Someone in the network cannot flood Home Assistant with requests.
    assert (await client.post("/api/mission_control/pair/start", json={})).status == 429

    # Unconfirmed codes expire.
    freezer.tick(timedelta(minutes=11))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()
    assert ir.async_get(hass).async_get_issue(DOMAIN, f"pair_{codes[0]}") is None
    with pytest.raises(PairingError):
        await async_approve(hass, codes[0])
    assert (await client.post("/api/mission_control/pair/start", json={})).status == 200
