// Vorlage: nach config.local.js kopieren und anpassen. Nur fuer die lokale Entwicklung
// (npm run dev) gegen ein Home Assistant OHNE die Mission-Control-Integration.

export const localConfig = {
  radius_km: 60,
  home: null, // null = Standort aus zone.home lesen
  entities: {
    sun: 'sun.sun',
    weather: 'weather.home',
    flights: 'sensor.flightradar24_current_in_area',
    waste: 'sensor.waste_next',
    calendar: 'calendar.family',
  },
  // Je Drucker die Entitaeten fuer status, progress, layer, layers, remaining, nozzle, bed, job, image
  printers: [
    { name: 'Printer', entities: { status: 'sensor.printer_print_status', progress: 'sensor.printer_progress' } },
  ],
  // Leer = jeder Player, der gerade spielt.
  music_players: [],
  camera_events: [
    { trigger: 'binary_sensor.doorbell', camera: 'camera.front_door', title: 'Front door', subtitle: 'Doorbell' },
  ],
  // Steuerung, z. B. ueber Helfer
  control: {
    scene: 'input_select.mission_control_scene',
    rotate: 'input_number.mission_control_scene_duration',
    display: 'input_boolean.mission_control_display',
    camera_popups: 'input_boolean.mission_control_camera_popups',
  },
  // Eintraege der Auswahlliste -> Szenen des Dashboards (auto, sky, radar, print, music)
  sceneOptions: { Automatic: 'auto', Sky: 'sky', Radar: 'radar', Print: 'print', Music: 'music' },
};
