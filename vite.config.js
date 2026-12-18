import { defineConfig } from 'vite';

// Die gebaute Seite landet in der Integration und wird von Home Assistant unter
// /mission_control/ ausgeliefert. Relative Pfade, damit sie dort funktionieren.
export default defineConfig(({ command }) => ({
  base: './',
  // Adresse und Token aus .env.local gelten nur fuer "npm run dev". Beim Bauen werden sie
  // fest durch leere Werte ersetzt, damit das Token nie in der ausgelieferten Seite landet.
  define: command === 'build'
    ? { 'import.meta.env.VITE_HA_URL': '""', 'import.meta.env.VITE_HA_TOKEN': '""' }
    : {},
  build: {
    outDir: 'custom_components/mission_control/frontend',
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
  },
}));
