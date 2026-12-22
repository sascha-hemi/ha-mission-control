"""Shared base for the Mission Control control entities."""

from __future__ import annotations

from dataclasses import dataclass

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity import Entity
from homeassistant.util import slugify

from .const import DOMAIN


@dataclass(frozen=True)
class Display:
    """One screen. The main display has an empty slug and name."""

    slug: str
    name: str

    def unique_id(self, entry: ConfigEntry, key: str) -> str:
        return f"{entry.entry_id}_{self.slug}_{key}" if self.slug else f"{entry.entry_id}_{key}"

    def device_identifier(self, entry: ConfigEntry) -> tuple[str, str]:
        return (DOMAIN, f"{entry.entry_id}_{self.slug}" if self.slug else entry.entry_id)


MAIN_DISPLAY = Display("", "")


def displays(hass: HomeAssistant, entry: ConfigEntry) -> list[Display]:
    """The main display plus the named ones (added in the editor or when pairing)."""
    from .store import get_store  # imported late: store.py has no need for entities

    return [MAIN_DISPLAY] + [
        Display(slug, display["name"]) for slug, display in get_store(hass).displays.items() if slug
    ]


def find_display(hass: HomeAssistant, entry: ConfigEntry, wanted: str | None) -> Display:
    """Find a display by its name or slug; anything unknown is the main display."""
    if wanted:
        slug = slugify(wanted)
        for display in displays(hass, entry):
            if display.slug == slug:
                return display
    return MAIN_DISPLAY


class MissionControlEntity(Entity):
    """An entity that controls one display of the dashboard."""

    _attr_has_entity_name = True
    _attr_should_poll = False

    def __init__(self, entry: ConfigEntry, display: Display, key: str) -> None:
        self._attr_translation_key = key
        self._attr_unique_id = display.unique_id(entry, key)
        self._attr_device_info = DeviceInfo(
            identifiers={display.device_identifier(entry)},
            name=f"Mission Control {display.name}".strip(),
            entry_type=DeviceEntryType.SERVICE,
        )
