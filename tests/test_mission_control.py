"""Tests for the Mission Control integration."""

from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import device_registry as dr, entity_registry as er
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_capture_events

DOMAIN = "mission_control"


async def _setup(hass: HomeAssistant, data: dict) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, data=data, title="Mission Control")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


def _printer(hass: HomeAssistant) -> str:
    """Register a printer device the way the Bambuddy integration does."""
    source = MockConfigEntry(domain="bambuddy")
    source.add_to_hass(hass)
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=source.entry_id, identifiers={("bambuddy", "p1")}, name="A1 Mini"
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
            domain, "bambuddy", f"entry_p1_{key}", device_id=device.id,
            translation_key=translation_key, suggested_object_id=f"a1_{key}",
        )
    return device.id


async def test_config_flow(hass: HomeAssistant) -> None:
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    assert result["type"] is FlowResultType.FORM
    result = await hass.config_entries.flow.async_configure(
        result["flow_id"], {"weather": "weather.home", "radius_km": 80}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["data"] == {"weather": "weather.home", "radius_km": 80}

    # Only one dashboard per Home Assistant.
    second = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    assert second["type"] is FlowResultType.ABORT


async def test_options_flow_replaces_settings(hass: HomeAssistant) -> None:
    entry = await _setup(hass, {"weather": "weather.home", "calendar": "calendar.family"})
    result = await hass.config_entries.options.async_init(entry.entry_id)
    assert result["type"] is FlowResultType.FORM
    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {"weather": "weather.other", "radius_km": 60}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert {**entry.data, **entry.options} == {"weather": "weather.other", "radius_km": 60}


async def test_control_entities(hass: HomeAssistant) -> None:
    await _setup(hass, {})
    assert hass.states.get("select.mission_control_scene").state == "auto"
    assert float(hass.states.get("number.mission_control_scene_duration").state) == 25
    assert hass.states.get("switch.mission_control_display").state == "on"
    assert hass.states.get("switch.mission_control_camera_pop_ups").state == "on"

    await hass.services.async_call(
        "select", "select_option",
        {"entity_id": "select.mission_control_scene", "option": "music"}, blocking=True,
    )
    await hass.services.async_call(
        "switch", "turn_off", {"entity_id": "switch.mission_control_display"}, blocking=True
    )
    await hass.services.async_call(
        "number", "set_value",
        {"entity_id": "number.mission_control_scene_duration", "value": 40}, blocking=True,
    )
    assert hass.states.get("select.mission_control_scene").state == "music"
    assert hass.states.get("switch.mission_control_display").state == "off"
    assert float(hass.states.get("number.mission_control_scene_duration").state) == 40


async def test_ws_config(hass: HomeAssistant, hass_ws_client) -> None:
    device_id = _printer(hass)
    await _setup(
        hass,
        {
            "weather": "weather.home",
            "printers": [device_id],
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

    assert config["radius_km"] == 60
    assert config["entities"]["weather"] == "weather.home"
    assert config["entities"]["flights"] is None
    assert config["camera_events"] == [{"trigger": "binary_sensor.doorbell", "camera": "camera.door"}]
    assert config["control"] == {
        "scene": "select.mission_control_scene",
        "rotate": "number.mission_control_scene_duration",
        "display": "switch.mission_control_display",
        "camera_popups": "switch.mission_control_camera_pop_ups",
    }
    assert config["printers"] == [
        {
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
