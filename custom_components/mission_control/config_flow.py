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
from homeassistant.helpers import selector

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
)


def _entity(domain: str, multiple: bool = False) -> selector.EntitySelector:
    return selector.EntitySelector(selector.EntitySelectorConfig(domain=domain, multiple=multiple))


SCHEMA = vol.Schema(
    {
        vol.Optional(CONF_WEATHER): _entity("weather"),
        vol.Optional(CONF_FLIGHTS): _entity("sensor"),
        vol.Optional(CONF_RADIUS_KM, default=DEFAULT_RADIUS_KM): selector.NumberSelector(
            selector.NumberSelectorConfig(
                min=10, max=200, step=5, unit_of_measurement="km", mode=selector.NumberSelectorMode.BOX
            )
        ),
        vol.Optional(CONF_WASTE): _entity("sensor"),
        vol.Optional(CONF_CALENDAR): _entity("calendar"),
        vol.Optional(CONF_PRINTERS): selector.DeviceSelector(
            selector.DeviceSelectorConfig(multiple=True)
        ),
        vol.Optional(CONF_MUSIC_PLAYERS): _entity("media_player", multiple=True),
        vol.Optional(CONF_CAMERA_1_TRIGGER): _entity("binary_sensor"),
        vol.Optional(CONF_CAMERA_1): _entity("camera"),
        vol.Optional(CONF_CAMERA_2_TRIGGER): _entity("binary_sensor"),
        vol.Optional(CONF_CAMERA_2): _entity("camera"),
    }
)


class MissionControlConfigFlow(ConfigFlow, domain=DOMAIN):
    """Set up Mission Control."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is not None:
            return self.async_create_entry(title="Mission Control", data=user_input)
        return self.async_show_form(step_id="user", data_schema=SCHEMA)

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
            return self.async_create_entry(data=user_input)
        current = {**self.config_entry.data, **self.config_entry.options}
        return self.async_show_form(
            step_id="init", data_schema=self.add_suggested_values_to_schema(SCHEMA, current)
        )
