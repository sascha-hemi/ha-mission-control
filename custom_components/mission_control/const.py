"""Constants for Mission Control."""

DOMAIN = "mission_control"
EVENT = "mission_control"
URL_BASE = "/mission_control"

SCENES = ["auto", "sky", "radar", "print", "music"]

CONF_WEATHER = "weather"
CONF_FLIGHTS = "flights"
CONF_RADIUS_KM = "radius_km"
CONF_WASTE = "waste"
CONF_CALENDAR = "calendar"
CONF_PRINTERS = "printers"
CONF_MUSIC_PLAYERS = "music_players"
CONF_CAMERA_1_TRIGGER = "camera_1_trigger"
CONF_CAMERA_1 = "camera_1"
CONF_CAMERA_2_TRIGGER = "camera_2_trigger"
CONF_CAMERA_2 = "camera_2"

DEFAULT_RADIUS_KM = 60
DEFAULT_ROTATE_SECONDS = 25

# Which entity of a printer device plays which role. Matched first on the entity's
# translation key, then on the end of its unique id. Covers the Bambuddy and
# Bambu Lab integrations.
PRINTER_ROLES: dict[str, tuple[str, ...]] = {
    "status": ("print_status", "status"),
    "progress": ("progress", "print_progress"),
    "layer": ("current_layer",),
    "layers": ("total_layers", "total_layer_count"),
    "remaining": ("remaining_time",),
    "nozzle": ("nozzle_temperature", "nozzle_temp"),
    "bed": ("bed_temperature", "bed_temp"),
    "job": ("current_print", "subtask_name", "task_name"),
    "image": ("cover", "cover_image"),
}
