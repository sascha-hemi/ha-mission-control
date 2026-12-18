"""Shared base for the Mission Control control entities."""

from __future__ import annotations

from dataclasses import dataclass

from homeassistant.config_entries import ConfigEntry
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity import Entity
from homeassistant.util import slugify

from .const import CONF_DISPLAYS, DOMAIN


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


def displays(entry: ConfigEntry) -> list[Display]:
    """The main display plus the extra ones named in the settings (comma separated)."""
    names = {**entry.data, **entry.options}.get(CONF_DISPLAYS, "")
    found = {MAIN_DISPLAY.slug: MAIN_DISPLAY}
    for name in (part.strip() for part in names.split(",")):
        slug = slugify(name)
        if slug and slug not in found:
            found[slug] = Display(slug, name)
    return list(found.values())


def find_display(entry: ConfigEntry, wanted: str | None) -> Display:
    """Find a display by its name or slug; anything unknown is the main display."""
    if wanted:
        slug = slugify(wanted)
        for display in displays(entry):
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
