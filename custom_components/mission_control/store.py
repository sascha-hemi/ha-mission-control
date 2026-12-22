"""What users create in the editor: displays with their schedules, and custom scenes.

Kept in Home Assistant's storage, next to the settings of the config entry.
"""

from __future__ import annotations

from typing import Any
import uuid

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.storage import Store
from homeassistant.util import slugify

from .const import DOMAIN, SCENES

STORE = "store"
MAX_SCENES = 40
MAX_ELEMENTS = 60
MAX_RULES = 30


class EditorError(Exception):
    """Something from the editor could not be saved; the message says why."""


class MissionStore:
    """Displays (slug -> {"name", "schedule"}) and scenes (id -> scene)."""

    def __init__(self, hass: HomeAssistant) -> None:
        self._store: Store[dict[str, Any]] = Store(hass, 1, DOMAIN)
        self.displays: dict[str, dict[str, Any]] = {}
        self.scenes: dict[str, dict[str, Any]] = {}

    async def async_load(self) -> None:
        data = await self._store.async_load() or {}
        self.displays = data.get("displays", {})
        self.scenes = data.get("scenes", {})

    @callback
    def _save(self) -> None:
        self._store.async_delay_save(lambda: {"displays": self.displays, "scenes": self.scenes}, 1)

    # Displays -----------------------------------------------------------------

    @callback
    def add_display(self, name: str) -> str:
        """Add a named display and return its slug; an existing one is kept."""
        name = name.strip()[:40]
        slug = slugify(name)
        if not slug:
            raise EditorError("A display needs a name")
        if slug not in self.displays:
            self.displays[slug] = {"name": name, "schedule": []}
            self._save()
        return slug

    @callback
    def tokens(self, slug: str) -> list[str]:
        """Ids of the access tokens handed to a display ("" is the main display)."""
        return self.displays.get(slug, {}).get("tokens", [])

    @callback
    def add_token(self, slug: str, token_id: str) -> None:
        self.displays.setdefault(slug, {"name": "", "schedule": []}).setdefault("tokens", []).append(token_id)
        self._save()

    @callback
    def clear_tokens(self, slug: str) -> None:
        if slug in self.displays:
            self.displays[slug]["tokens"] = []
            self._save()

    @callback
    def remove_display(self, slug: str) -> None:
        if self.displays.pop(slug, None) is not None:
            self._save()

    @callback
    def schedule(self, slug: str) -> list[dict[str, Any]]:
        return self.displays.get(slug, {}).get("schedule", [])

    @callback
    def set_schedule(self, slug: str, rules: list[dict[str, Any]]) -> None:
        """Replace the schedule of a display ("" is the main display)."""
        if slug and slug not in self.displays:
            raise EditorError("Unknown display")
        if len(rules) > MAX_RULES:
            raise EditorError("Too many rules")
        self.displays.setdefault(slug, {"name": "", "schedule": []})["schedule"] = rules
        self._save()

    # Scenes -------------------------------------------------------------------

    @callback
    def scene_names(self) -> list[str]:
        return [scene["name"] for scene in self.scenes.values()]

    @callback
    def save_scene(self, scene_id: str | None, scene: dict[str, Any]) -> str:
        """Create or replace a custom scene and return its id."""
        name = str(scene.get("name", "")).strip()[:40]
        if not name:
            raise EditorError("A scene needs a name")
        if name in SCENES:
            raise EditorError("This name is used by a built-in scene")
        if any(other["name"] == name for key, other in self.scenes.items() if key != scene_id):
            raise EditorError("Another scene already has this name")
        if len(scene.get("elements", [])) > MAX_ELEMENTS:
            raise EditorError("Too many elements")
        if scene_id not in self.scenes:
            if len(self.scenes) >= MAX_SCENES:
                raise EditorError("Too many scenes")
            scene_id = uuid.uuid4().hex[:12]
        self.scenes[scene_id] = {**scene, "name": name}
        self._save()
        return scene_id

    @callback
    def remove_scene(self, scene_id: str) -> None:
        if self.scenes.pop(scene_id, None) is None:
            return
        # A schedule must not keep pointing at a scene that is gone.
        for display in self.displays.values():
            for rule in display.get("schedule", []):
                rule["scenes"] = [s for s in rule.get("scenes", []) if s != scene_id]
        self._save()


def get_store(hass: HomeAssistant) -> MissionStore:
    return hass.data[DOMAIN][STORE]
