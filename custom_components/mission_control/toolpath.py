"""The real model of a running print, as toolpaths per layer.

Bambuddy keeps the sliced file of a running print. A browser may not ask
Bambuddy directly (no CORS headers, and the API key must stay on the server),
so the dashboard asks this view. It reuses the connection of the Bambuddy
integration, downloads the G-code and reduces it to the lines the nozzle
draws, layer by layer.
"""

from __future__ import annotations

import asyncio
from http import HTTPStatus
from typing import Any

from aiohttp import ClientError, ClientTimeout, web

from homeassistant.components.http import KEY_HASS, HomeAssistantView
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .const import DOMAIN

BAMBUDDY_DOMAIN = "bambuddy"
MAX_GCODE_BYTES = 120 * 1024 * 1024
MAX_POINTS = 160_000
_TIMEOUT = ClientTimeout(total=120)
_CACHE = "toolpath_cache"


class ToolpathError(Exception):
    """The toolpath of a print is not available; the message says why."""


def parse_gcode(text: str, max_points: int = MAX_POINTS) -> dict[str, Any]:
    """Reduce G-code to the extruded lines of each layer.

    Returns {"layers": [{"z": mm, "paths": [[x0, y0, x1, y1, ...], ...]}],
    "bounds": {"min": [x, y, z], "max": [x, y, z]}, "points": n}. Travel moves
    are left out; arcs are drawn as straight lines to their end point.
    """
    x = y = z = e = 0.0
    absolute_xyz = True
    absolute_e = True
    layers: dict[float, list[list[float]]] = {}
    path: list[float] | None = None

    for raw in text.splitlines():
        line = raw.split(";", 1)[0].strip()
        if not line:
            continue
        parts = line.split()
        command = parts[0].upper()
        if command == "G90":
            absolute_xyz = True
        elif command == "G91":
            absolute_xyz = False
        elif command == "M82":
            absolute_e = True
        elif command == "M83":
            absolute_e = False
        elif command == "G92":
            for part in parts[1:]:
                if part[:1].upper() == "E":
                    try:
                        e = float(part[1:])
                    except ValueError:
                        pass
            path = None
        elif command in ("G0", "G1", "G2", "G3"):
            nx, ny, nz, extruded = x, y, z, 0.0
            try:
                for part in parts[1:]:
                    axis, value = part[:1].upper(), part[1:]
                    if axis == "X":
                        nx = float(value) if absolute_xyz else x + float(value)
                    elif axis == "Y":
                        ny = float(value) if absolute_xyz else y + float(value)
                    elif axis == "Z":
                        nz = float(value) if absolute_xyz else z + float(value)
                    elif axis == "E":
                        amount = float(value)
                        extruded = amount - e if absolute_e else amount
                        if absolute_e:
                            e = amount
            except ValueError:
                continue
            moved = nx != x or ny != y
            if moved and extruded > 0 and nz == z:
                if path is None:
                    path = [round(x, 2), round(y, 2)]
                    layers.setdefault(round(z, 2), []).append(path)
                path.extend((round(nx, 2), round(ny, 2)))
            else:
                # A travel move, a retraction or a height change ends the line.
                path = None
            x, y, z = nx, ny, nz

    if not layers:
        raise ToolpathError("The G-code contains no extrusion moves")

    # Vase mode and non-planar prints change the height all the time; group
    # such prints into 0.2 mm steps so they stay a reasonable number of layers.
    if len(layers) > 3000:
        grouped: dict[float, list[list[float]]] = {}
        for height, paths in layers.items():
            grouped.setdefault(round(round(height / 0.2) * 0.2, 2), []).extend(paths)
        layers = grouped

    # Thin the lines out until the whole model fits the point budget.
    step = 0.3
    while True:
        thinned = {
            height: [_thin(p, step) for p in paths] for height, paths in layers.items()
        }
        points = sum(len(p) // 2 for paths in thinned.values() for p in paths)
        if points <= max_points or step > 20:
            break
        step *= 1.6

    ordered = sorted(thinned.items())
    xs = [v for _, paths in ordered for p in paths for v in p[0::2]]
    ys = [v for _, paths in ordered for p in paths for v in p[1::2]]
    return {
        "layers": [{"z": height, "paths": paths} for height, paths in ordered],
        "bounds": {
            "min": [min(xs), min(ys), ordered[0][0]],
            "max": [max(xs), max(ys), ordered[-1][0]],
        },
        "points": points,
    }


def _thin(path: list[float], step: float) -> list[float]:
    """Drop points closer than step (mm) to the last kept one; keep both ends."""
    if len(path) <= 4:
        return path
    kept = [path[0], path[1]]
    limit = step * step
    for i in range(2, len(path) - 2, 2):
        dx, dy = path[i] - kept[-2], path[i + 1] - kept[-1]
        if dx * dx + dy * dy >= limit:
            kept.extend((path[i], path[i + 1]))
    kept.extend(path[-2:])
    return kept


def _bambuddy_printer(hass: HomeAssistant, device_id: str) -> tuple[str, str | None, bool, Any]:
    """Find the Bambuddy address, API key and printer id behind a device."""
    device = dr.async_get(hass).async_get(device_id)
    if device is None:
        raise ToolpathError("Unknown device")
    entry = next(
        (
            candidate
            for entry_id in device.config_entries
            if (candidate := hass.config_entries.async_get_entry(entry_id)) is not None
            and candidate.domain == BAMBUDDY_DOMAIN
        ),
        None,
    )
    if entry is None:
        raise ToolpathError("The device does not belong to the Bambuddy integration")
    url = entry.data.get("url")
    if not url:
        raise ToolpathError("The Bambuddy integration has no address stored")

    # Bambuddy's entities carry the printer's serial number in their unique id.
    unique_ids = " ".join(
        e.unique_id.lower() for e in er.async_entries_for_device(er.async_get(hass), device_id)
    )
    identifiers = " ".join(str(part).lower() for pair in device.identifiers for part in pair)
    for printer in entry.options.get("printers", []):
        serial = str(printer.get("serial_number", "")).lower()
        if serial and (serial in unique_ids or serial in identifiers):
            return url.rstrip("/"), entry.data.get("api_key"), entry.data.get("verify_ssl", True), printer.get("printer_id")
    raise ToolpathError("Could not match the device to a Bambuddy printer")


async def async_get_toolpath(hass: HomeAssistant, device_id: str) -> dict[str, Any]:
    """Fetch and parse the toolpath of the print running on a printer."""
    url, api_key, verify_ssl, printer_id = _bambuddy_printer(hass, device_id)
    headers = {"X-API-Key": api_key} if api_key else {}
    session = async_get_clientsession(hass, verify_ssl=verify_ssl)
    base = f"{url}/api/v1"

    try:
        async with session.get(f"{base}/printers/{printer_id}/status", headers=headers, timeout=_TIMEOUT) as response:
            response.raise_for_status()
            status = await response.json()
        archive_id = status.get("current_archive_id")
        if archive_id is None:
            raise ToolpathError("Bambuddy has no file for a running print on this printer")
        plate = status.get("current_plate_id")

        cache: dict[Any, dict[str, Any]] = hass.data.setdefault(DOMAIN, {}).setdefault(_CACHE, {})
        key = (url, archive_id, plate)
        if key in cache:
            return cache[key]

        params = {"plate": str(plate)} if plate is not None else None
        async with session.get(
            f"{base}/archives/{archive_id}/gcode", headers=headers, params=params, timeout=_TIMEOUT
        ) as response:
            response.raise_for_status()
            if int(response.headers.get("Content-Length") or 0) > MAX_GCODE_BYTES:
                raise ToolpathError("The G-code file is too large")
            text = await response.text()
    except (ClientError, asyncio.TimeoutError) as err:
        raise ToolpathError(f"Bambuddy did not answer: {err}") from err

    result = await hass.async_add_executor_job(parse_gcode, text)
    result["archive_id"] = archive_id
    result["plate"] = plate
    cache.clear()  # only the current print is worth keeping
    cache[key] = result
    return result


class ToolpathView(HomeAssistantView):
    """GET /api/mission_control/toolpath/<device id>: the running print as toolpaths."""

    url = "/api/mission_control/toolpath/{device_id}"
    name = "api:mission_control:toolpath"
    requires_auth = True

    async def get(self, request: web.Request, device_id: str) -> web.Response:
        hass = request.app[KEY_HASS]
        try:
            return self.json(await async_get_toolpath(hass, device_id))
        except ToolpathError as err:
            return self.json_message(str(err), HTTPStatus.NOT_FOUND)
