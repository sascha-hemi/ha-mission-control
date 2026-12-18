"""Constants for Mission Control."""

DOMAIN = "mission_control"
EVENT = "mission_control"
URL_BASE = "/mission_control"

SCENES = [
    "auto", "sky", "forecast", "agenda", "house", "energy",
    "radar", "print", "music", "vacuum", "clock",
]
NIGHT_MODES = ["none", "clock", "dark"]

CONF_WEATHER = "weather"
CONF_FLIGHTS = "flights"
CONF_RADIUS_KM = "radius_km"
CONF_CALENDARS = "calendars"
CONF_WASTE_SENSORS = "waste_sensors"
CONF_PRINTERS = "printers"
CONF_MUSIC_PLAYERS = "music_players"
CONF_GRID_POWER = "grid_power"
CONF_FEED_IN_POWER = "feed_in_power"
CONF_SOLAR_POWER = "solar_power"
CONF_CONSUMERS = "consumers"
CONF_VACUUM = "vacuum"
CONF_VACUUM_MAP = "vacuum_map"
CONF_PERSONS = "persons"
CONF_INFO_ENTITIES = "info_entities"
CONF_CAMERA_1_TRIGGER = "camera_1_trigger"
CONF_CAMERA_1 = "camera_1"
CONF_CAMERA_2_TRIGGER = "camera_2_trigger"
CONF_CAMERA_2 = "camera_2"
CONF_MESSAGE_TRIGGERS = "message_triggers"
CONF_PRESENCE_BLANK = "presence_blank"
CONF_NIGHT_MODE = "night_mode"
CONF_NIGHT_START = "night_start"
CONF_NIGHT_END = "night_end"
CONF_MORNING_START = "morning_start"
CONF_MORNING_END = "morning_end"
CONF_DISPLAYS = "displays"

# Settings of version 0.1, still read so an existing setup keeps working.
LEGACY_CALENDAR = "calendar"
LEGACY_WASTE = "waste"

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
