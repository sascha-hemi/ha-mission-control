"""Config flow for Mission Control: choose what the dashboard shows."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlow,
)
from homeassistant.core import callback
from homeassistant.data_entry_flow import section
from homeassistant.helpers import selector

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
    LEGACY_CALENDAR,
    LEGACY_WASTE,
    NIGHT_MODES,
)


def _entity(domain: str | list[str] | None = None, multiple: bool = False) -> selector.EntitySelector:
    config = selector.EntitySelectorConfig(multiple=multiple)
    if domain is not None:
        config["domain"] = domain
    return selector.EntitySelector(config)


_TIME = selector.TimeSelector()

# The form, grouped into collapsible sections. Every field is optional.
SECTIONS: dict[str, dict[str, Any]] = {
    "weather": {
        CONF_WEATHER: _entity("weather"),
    },
    "agenda": {
        CONF_CALENDARS: _entity("calendar", multiple=True),
        CONF_WASTE_SENSORS: _entity("sensor", multiple=True),
    },
    "house": {
        CONF_PERSONS: _entity("person", multiple=True),
        CONF_INFO_ENTITIES: _entity(multiple=True),
    },
    "energy": {
        CONF_GRID_POWER: _entity("sensor"),
        CONF_FEED_IN_POWER: _entity("sensor"),
        CONF_SOLAR_POWER: _entity("sensor"),
        CONF_CONSUMERS: _entity("sensor", multiple=True),
    },
    "flights": {
        CONF_FLIGHTS: _entity("sensor"),
        CONF_RADIUS_KM: selector.NumberSelector(
            selector.NumberSelectorConfig(
                min=10, max=200, step=5, unit_of_measurement="km", mode=selector.NumberSelectorMode.BOX
            )
        ),
    },
    "printers": {
        CONF_PRINTERS: selector.DeviceSelector(selector.DeviceSelectorConfig(multiple=True)),
    },
    "music": {
        CONF_MUSIC_PLAYERS: _entity("media_player", multiple=True),
    },
    "vacuum": {
        CONF_VACUUM: _entity("vacuum"),
        CONF_VACUUM_MAP: _entity(["camera", "image"]),
    },
    "popups": {
        CONF_CAMERA_1_TRIGGER: _entity("binary_sensor"),
        CONF_CAMERA_1: _entity("camera"),
        CONF_CAMERA_2_TRIGGER: _entity("binary_sensor"),
        CONF_CAMERA_2: _entity("camera"),
        CONF_MESSAGE_TRIGGERS: _entity(["binary_sensor", "event"], multiple=True),
    },
    "behavior": {
        CONF_PRESENCE_BLANK: selector.BooleanSelector(),
        CONF_NIGHT_MODE: selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=NIGHT_MODES, translation_key=CONF_NIGHT_MODE, mode=selector.SelectSelectorMode.DROPDOWN
            )
        ),
        CONF_NIGHT_START: _TIME,
        CONF_NIGHT_END: _TIME,
        CONF_MORNING_START: _TIME,
        CONF_MORNING_END: _TIME,
    },
    "displays": {
        CONF_DISPLAYS: selector.TextSelector(),
    },
}
DEFAULTS: dict[str, Any] = {
    CONF_RADIUS_KM: DEFAULT_RADIUS_KM,
    CONF_NIGHT_MODE: "none",
    CONF_PRESENCE_BLANK: False,
}
_EMPTY = (None, "", [])


def build_schema(current: dict[str, Any]) -> vol.Schema:
    """Build the form with the current settings filled in."""
    current = dict(current)
    # Settings from version 0.1 held one calendar and one waste sensor.
    if current.get(LEGACY_CALENDAR) and not current.get(CONF_CALENDARS):
        current[CONF_CALENDARS] = [current[LEGACY_CALENDAR]]
    if current.get(LEGACY_WASTE) and not current.get(CONF_WASTE_SENSORS):
        current[CONF_WASTE_SENSORS] = [current[LEGACY_WASTE]]

    sections: dict[Any, Any] = {}
    for name, fields in SECTIONS.items():
        inner: dict[Any, Any] = {}
        for key, field_selector in fields.items():
            value = current.get(key, DEFAULTS.get(key))
            description = None if value in _EMPTY else {"suggested_value": value}
            inner[vol.Optional(key, description=description)] = field_selector
        sections[vol.Required(name)] = section(vol.Schema(inner), {"collapsed": name != "weather"})
    return vol.Schema(sections)


def flatten(user_input: dict[str, Any]) -> dict[str, Any]:
    """Turn the answers of all sections into one flat settings dict."""
    settings: dict[str, Any] = {}
    for answers in user_input.values():
        settings.update({key: value for key, value in answers.items() if value not in _EMPTY})
    return settings


class MissionControlConfigFlow(ConfigFlow, domain=DOMAIN):
    """Set up Mission Control."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is not None:
            return self.async_create_entry(title="Mission Control", data=flatten(user_input))
        return self.async_show_form(step_id="user", data_schema=build_schema({}))

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return MissionControlOptionsFlow()


class MissionControlOptionsFlow(OptionsFlow):
    """Change what the dashboard shows."""

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is not None:
            # The options replace the first setup completely, so a field the
            # user emptied is really gone.
            self.hass.config_entries.async_update_entry(self.config_entry, data={})
            return self.async_create_entry(data=flatten(user_input))
        current = {**self.config_entry.data, **self.config_entry.options}
        return self.async_show_form(step_id="init", data_schema=build_schema(current))
