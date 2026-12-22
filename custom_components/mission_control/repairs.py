"""Confirm a display that asks for access (Settings > Repairs)."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant import data_entry_flow
from homeassistant.components.repairs import RepairsFlow
from homeassistant.core import HomeAssistant

from .pairing import PairingError, async_approve


class PairDisplayFlow(RepairsFlow):
    """Ask the administrator to compare the code and grant access."""

    def __init__(self, data: dict[str, Any]) -> None:
        self._code: str = data["code"]
        self._placeholders = {"code": data["shown_code"], "display": data["display"]}

    async def async_step_init(self, user_input: dict[str, str] | None = None) -> data_entry_flow.FlowResult:
        return await self.async_step_confirm()

    async def async_step_confirm(self, user_input: dict[str, str] | None = None) -> data_entry_flow.FlowResult:
        if user_input is not None:
            try:
                await async_approve(self.hass, self._code, user_input.get("name"))
            except PairingError:
                return self.async_abort(reason="expired")
            return self.async_create_entry(data={})
        return self.async_show_form(
            step_id="confirm",
            data_schema=vol.Schema({vol.Optional("name"): str}),
            description_placeholders=self._placeholders,
        )


async def async_create_fix_flow(
    hass: HomeAssistant, issue_id: str, data: dict[str, Any] | None
) -> RepairsFlow:
    return PairDisplayFlow(data or {})
