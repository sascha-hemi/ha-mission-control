"""Scene selection for the Mission Control dashboard."""

from __future__ import annotations

from homeassistant.components.select import SelectEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.restore_state import RestoreEntity

from .const import SCENES
from .editor_api import SIGNAL_SCENES
from .entity import Display, MissionControlEntity, displays
from .store import get_store


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    async_add_entities(SceneSelect(entry, display) for display in displays(hass, entry))


class SceneSelect(MissionControlEntity, SelectEntity, RestoreEntity):
    """Which scene the dashboard shows; "auto" rotates."""

    _attr_icon = "mdi:monitor-dashboard"
    _attr_current_option = SCENES[0]

    @property
    def options(self) -> list[str]:
        """The built-in scenes followed by the names of the custom ones."""
        return [*SCENES, *get_store(self.hass).scene_names()]

    def __init__(self, entry: ConfigEntry, display: Display) -> None:
        super().__init__(entry, display, "scene")

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        last = await self.async_get_last_state()
        if last is not None and last.state in self.options:
            self._attr_current_option = last.state
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_SCENES, self._scenes_changed))

    @callback
    def _scenes_changed(self) -> None:
        """A custom scene was added, renamed or removed."""
        if self._attr_current_option not in self.options:
            self._attr_current_option = SCENES[0]
        self.async_write_ha_state()

    async def async_select_option(self, option: str) -> None:
        self._attr_current_option = option
        self.async_write_ha_state()
