// Vorlage: nach config.local.js kopieren und anpassen. Nur fuer die lokale Entwicklung
// (npm run dev) gegen ein Home Assistant OHNE die Mission-Control-Integration, oder mit
// ?local=1 statt der Zuordnung aus der Integration. Alle Angaben sind freiwillig.

export const localConfig = {
  radius_km: 60,
  home: null, // null = Standort aus zone.home lesen
  entities: {
    sun: 'sun.sun',
    weather: 'weather.home',
    flights: 'sensor.flightradar24_current_in_area',
  },
  calendars: ['calendar.family'],
  waste_sensors: ['sensor.waste_next'],
  // Je Drucker die Entitaeten fuer status, progress, layer, layers, remaining, nozzle, bed, job, image
  printers: [
    { name: 'Printer', entities: { status: 'sensor.printer_print_status', progress: 'sensor.printer_progress' } },
  ],
  music_players: [], // leer = jeder Player, der gerade spielt
  energy: { grid: 'sensor.grid_power', feed_in: null, solar: null, consumers: ['sensor.fridge_power'] },
  vacuum: { entity: 'vacuum.robot', map: 'camera.robot_map', battery: 'sensor.robot_battery' },
  persons: ['person.someone'],
  info_entities: ['binary_sensor.washing_machine_running'],
  camera_events: [
    { trigger: 'binary_sensor.doorbell', camera: 'camera.front_door', title: 'Front door', subtitle: 'Doorbell' },
  ],
  message_triggers: [],
  presence_blank: false,
  schedule: { night_mode: 'none', night_start: '23:00:00', night_end: '06:00:00' },
  // Steuerung, z. B. ueber Helfer
  control: {
    scene: 'input_select.mission_control_scene',
    rotate: 'input_number.mission_control_scene_duration',
    display: 'input_boolean.mission_control_display',
    camera_popups: 'input_boolean.mission_control_camera_popups',
  },
  // Eintraege der Auswahlliste -> Szenen des Dashboards
  sceneOptions: { Automatic: 'auto', Sky: 'sky', Radar: 'radar', Print: 'print', Music: 'music' },
};
