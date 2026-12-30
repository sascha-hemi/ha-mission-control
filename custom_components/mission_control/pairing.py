"""Pair a display with Home Assistant without anyone typing a token.

A display that has no access yet asks for a pairing and shows a six-digit code.
Home Assistant shows the same code under Settings > Repairs. When an
administrator confirms it there, this integration creates a long-lived access
token for the display and hands it over. The token belongs to a dedicated,
non-admin user ("Mission Control Display"); deleting the token or the user in
Home Assistant revokes the display's access, and the display then asks again.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from http import HTTPStatus
import secrets
from typing import Any

from aiohttp import web

from homeassistant.auth.const import GROUP_ID_READ_ONLY
from homeassistant.auth.models import TOKEN_TYPE_LONG_LIVED_ACCESS_TOKEN, User
from homeassistant.components import persistent_notification
from homeassistant.components.http import KEY_HASS, HomeAssistantView
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.event import async_call_later
from homeassistant.util import dt as dt_util

from .const import DOMAIN
from .store import EditorError, get_store

USER_NAME = "Mission Control Display"
LIFETIME = timedelta(minutes=10)
TOKEN_LIFETIME = timedelta(days=3650)
MAX_PENDING = 5
_PAIRINGS = "pairings"


@dataclass
class Pairing:
    """One display waiting to be confirmed."""

    secret: str  # known only to the display that asked
    code: str  # shown on the display and in Home Assistant
    display: str
    created: datetime
    cancel_expiry: CALLBACK_TYPE
    token: str | None = None
    slug: str = ""  # the display it became when it was confirmed


class PairingError(Exception):
    """A pairing could not be confirmed."""


def _pairings(hass: HomeAssistant) -> dict[str, Pairing]:
    """Pending pairings by code."""
    return hass.data.setdefault(DOMAIN, {}).setdefault(_PAIRINGS, {})


def _issue_id(code: str) -> str:
    return f"pair_{code}"


@callback
def _forget(hass: HomeAssistant, code: str) -> None:
    """Drop a pairing together with its repair issue and notification."""
    pairing = _pairings(hass).pop(code, None)
    if pairing is not None:
        pairing.cancel_expiry()
    ir.async_delete_issue(hass, DOMAIN, _issue_id(code))
    persistent_notification.async_dismiss(hass, f"{DOMAIN}_{_issue_id(code)}")


@callback
def async_cancel_all(hass: HomeAssistant) -> None:
    """Drop every pending pairing (Home Assistant stops or the integration is removed)."""
    for code in list(_pairings(hass)):
        _forget(hass, code)


@callback
def async_start_pairing(hass: HomeAssistant, display: str) -> Pairing:
    """Register a display that asks for access and announce it in Home Assistant."""
    pairings = _pairings(hass)
    if len([p for p in pairings.values() if p.token is None]) >= MAX_PENDING:
        raise PairingError("Too many displays are waiting to be confirmed")

    code = f"{secrets.randbelow(10**6):06d}"
    while code in pairings:
        code = f"{secrets.randbelow(10**6):06d}"

    @callback
    def expire(_now: datetime) -> None:
        _forget(hass, code)

    pairing = Pairing(
        secret=secrets.token_urlsafe(32),
        code=code,
        display=display[:40],
        created=dt_util.utcnow(),
        cancel_expiry=async_call_later(hass, LIFETIME, expire),
    )
    pairings[code] = pairing

    placeholders = {"code": f"{code[:3]} {code[3:]}", "display": pairing.display or "–"}
    ir.async_create_issue(
        hass,
        DOMAIN,
        _issue_id(code),
        is_fixable=True,
        is_persistent=False,
        severity=ir.IssueSeverity.WARNING,
        translation_key="pair_display",
        translation_placeholders=placeholders,
        data={"code": code, "display": placeholders["display"], "shown_code": placeholders["code"]},
    )
    persistent_notification.async_create(
        hass,
        f"A display shows the code **{placeholders['code']}** and asks for access. "
        "Confirm it under Settings > Repairs.",
        title="Mission Control",
        notification_id=f"{DOMAIN}_{_issue_id(code)}",
    )
    return pairing


async def _display_user(hass: HomeAssistant) -> User:
    """The user all display tokens belong to; created on first use.

    It may only read. A display shows things; it never switches anything.
    """
    user = await async_find_display_user(hass)
    if user is None:
        return await hass.auth.async_create_user(USER_NAME, group_ids=[GROUP_ID_READ_ONLY])
    return user


async def async_find_display_user(hass: HomeAssistant) -> User | None:
    """The display user, if there is one; one from an earlier version is made read-only."""
    for user in await hass.auth.async_get_users():
        if user.name == USER_NAME and not user.system_generated and not user.credentials:
            if [group.id for group in user.groups] != [GROUP_ID_READ_ONLY]:
                await hass.auth.async_update_user(user, group_ids=[GROUP_ID_READ_ONLY])
            return user
    return None


@callback
def async_pending(hass: HomeAssistant) -> list[dict[str, str]]:
    """Displays that show a code and wait to be confirmed."""
    return [
        {"code": pairing.code, "display": pairing.display}
        for pairing in _pairings(hass).values()
        if pairing.token is None
    ]


async def async_revoke(hass: HomeAssistant, slug: str) -> None:
    """Take a display's access away; it then shows a code again."""
    store = get_store(hass)
    for token_id in store.tokens(slug):
        token = hass.auth.async_get_refresh_token(token_id)
        if token is not None:
            hass.auth.async_remove_refresh_token(token)
    store.clear_tokens(slug)


async def async_approve(hass: HomeAssistant, code: str, name: str | None = None) -> None:
    """Confirm a pairing: create the display's token and keep it ready for pick-up.

    With a name the display becomes a named display with its own entities and
    schedule; without one it is the main display.
    """
    pairing = _pairings(hass).get(code)
    if pairing is None:
        raise PairingError("This code is no longer valid")
    if pairing.token is not None:
        return
    store = get_store(hass)
    name = (name or "").strip()
    if name:
        known = set(store.displays)
        try:
            pairing.slug = store.add_display(name)
        except EditorError as err:
            raise PairingError(str(err)) from err
        pairing.display = name
        if pairing.slug not in known:
            # A new display gets its own entities; setting the entry up again creates them.
            for entry in hass.config_entries.async_entries(DOMAIN):
                hass.config_entries.async_schedule_reload(entry.entry_id)
    user = await _display_user(hass)
    # Token names must be unique per user.
    name = f"{pairing.display or 'Display'} · {dt_util.now().strftime('%Y-%m-%d %H:%M:%S')} · {code}"
    refresh_token = await hass.auth.async_create_refresh_token(
        user,
        client_name=name,
        token_type=TOKEN_TYPE_LONG_LIVED_ACCESS_TOKEN,
        access_token_expiration=TOKEN_LIFETIME,
    )
    pairing.token = hass.auth.async_create_access_token(refresh_token)
    store.add_token(pairing.slug, refresh_token.id)
    ir.async_delete_issue(hass, DOMAIN, _issue_id(code))
    persistent_notification.async_dismiss(hass, f"{DOMAIN}_{_issue_id(code)}")


async def _body(request: web.Request) -> dict[str, Any]:
    try:
        body = await request.json()
    except ValueError:
        return {}
    return body if isinstance(body, dict) else {}


class PairStartView(HomeAssistantView):
    """POST /api/mission_control/pair/start: a display asks for access.

    Open without login on purpose: the display has no access yet. It only
    returns a code; access is granted by an administrator inside Home Assistant.
    """

    url = "/api/mission_control/pair/start"
    name = "api:mission_control:pair_start"
    requires_auth = False

    async def post(self, request: web.Request) -> web.Response:
        hass = request.app[KEY_HASS]
        if not hass.config_entries.async_entries(DOMAIN):
            return self.json_message("Mission Control is not set up", HTTPStatus.NOT_FOUND)
        display = str((await _body(request)).get("display") or "")
        try:
            pairing = async_start_pairing(hass, display)
        except PairingError as err:
            return self.json_message(str(err), HTTPStatus.TOO_MANY_REQUESTS)
        return self.json(
            {"id": pairing.secret, "code": pairing.code, "expires_in": int(LIFETIME.total_seconds())}
        )


class PairPollView(HomeAssistantView):
    """POST /api/mission_control/pair/poll: the display asks whether it was confirmed.

    The token is handed out once, to whoever holds the pairing's secret.
    """

    url = "/api/mission_control/pair/poll"
    name = "api:mission_control:pair_poll"
    requires_auth = False

    async def post(self, request: web.Request) -> web.Response:
        hass = request.app[KEY_HASS]
        secret = str((await _body(request)).get("id") or "")
        pairing = next(
            (p for p in _pairings(hass).values() if secrets.compare_digest(p.secret, secret)), None
        )
        if pairing is None:
            return self.json({"status": "expired"}, HTTPStatus.NOT_FOUND)
        if pairing.token is None:
            return self.json({"status": "pending"})
        token = pairing.token
        _forget(hass, pairing.code)
        return self.json({"status": "approved", "token": token, "display": pairing.slug})
