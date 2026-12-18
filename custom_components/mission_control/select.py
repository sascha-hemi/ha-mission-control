"""Scene selection for the Mission Control dashboard."""

from __future__ import annotations

from homeassistant.components.select import SelectEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.restore_state import RestoreEntity

from .const import SCENES
from .entity import Display, MissionControlEntity, displays


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    async_add_entities(SceneSelect(entry, display) for display in displays(entry))


class SceneSelect(MissionControlEntity, SelectEntity, RestoreEntity):
    """Which scene the dashboard shows; "auto" rotates."""

    _attr_icon = "mdi:monitor-dashboard"
    _attr_options = SCENES
    _attr_current_option = SCENES[0]

    def __init__(self, entry: ConfigEntry, display: Display) -> None:
        super().__init__(entry, display, "scene")

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        last = await self.async_get_last_state()
        if last is not None and last.state in SCENES:
            self._attr_current_option = last.state

    async def async_select_option(self, option: str) -> None:
        self._attr_current_option = option
        self.async_write_ha_state()
