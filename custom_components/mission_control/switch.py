"""Switches for the Mission Control dashboard."""

from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import STATE_OFF
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.restore_state import RestoreEntity

from .entity import Display, MissionControlEntity, displays


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    async_add_entities(
        ControlSwitch(entry, display, key, icon)
        for display in displays(hass, entry)
        for key, icon in (("display", "mdi:monitor"), ("camera_popups", "mdi:cctv"))
    )


class ControlSwitch(MissionControlEntity, SwitchEntity, RestoreEntity):
    """A setting of the dashboard that is on unless the user turned it off."""

    _attr_is_on = True

    def __init__(self, entry: ConfigEntry, display: Display, key: str, icon: str) -> None:
        super().__init__(entry, display, key)
        self._attr_icon = icon

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        last = await self.async_get_last_state()
        if last is not None:
            self._attr_is_on = last.state != STATE_OFF

    async def async_turn_on(self, **kwargs: Any) -> None:
        self._attr_is_on = True
        self.async_write_ha_state()

    async def async_turn_off(self, **kwargs: Any) -> None:
        self._attr_is_on = False
        self.async_write_ha_state()
