import * as THREE from 'three';

// Musik: Das Cover liegt weichgezeichnet im Hintergrund (HTML/CSS), davor dreht sich das
// Cover als Schallplatte. WebGL zeichnet einen Strahlenkranz und Partikel darueber.
// Der Kranz bewegt sich nach einem festen Muster: Home Assistant liefert kein Tonsignal,
// also ist das keine echte Analyse der Musik.

const BARS = 180;
const DOTS = 260;

export class MusicScene {
  constructor(renderer) {
    this.title = 'Musik';
    this.renderer = renderer;
    this.hud = document.getElementById('hud-music');
    this.bg = document.getElementById('music-bg');
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);

    const barGeo = new THREE.PlaneGeometry(1, 1);
    barGeo.translate(0, 0.5, 0);
    this.bars = new THREE.InstancedMesh(barGeo, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthTest: false,
    }), BARS);
    this.bars.frustumCulled = false;
    this.scene.add(this.bars);

    this.dotPos = new Float32Array(DOTS * 3);
    this.dotSeed = Array.from({ length: DOTS }, () => ({
      x: Math.random(), y: Math.random(), speed: 0.01 + Math.random() * 0.03, phase: Math.random() * 6.28,
    }));
    const dotGeo = new THREE.BufferGeometry();
    dotGeo.setAttribute('position', new THREE.BufferAttribute(this.dotPos, 3));
    this.dots = new THREE.Points(dotGeo, new THREE.PointsMaterial({
      color: 0xffffff, size: 3, sizeAttenuation: false, transparent: true, opacity: 0.45,
      blending: THREE.AdditiveBlending, depthTest: false,
    }));
    this.dots.frustumCulled = false;
    this.scene.add(this.dots);

    this.level = 0;
    this.cover = null;
    this.hudTimer = 0;
    this.dummy = new THREE.Object3D();
    this.el = Object.fromEntries(['cover', 'player', 'title', 'artist', 'album', 'progress', 'bar', 'pos', 'dur']
      .map((k) => [k, document.getElementById('m-' + k)]));
    this.accent = new THREE.Color(0xffffff);
    this.accentTarget = new THREE.Color(0xffffff);
  }

  isRelevant(state) { return !!state.music?.playing; }

  // Kraeftigste Farbe des Covers bestimmen. Geht nur, wenn der Browser die Bildpunkte
  // lesen darf (gleiche Adresse wie die Seite); sonst bleibt der Kranz weiss.
  pickAccent(url) {
    this.accentTarget.set(0xffffff);
    if (!url) return;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 24;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(image, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        let r = 0, g = 0, b = 0, weight = 0;
        for (let i = 0; i < data.length; i += 4) {
          const max = Math.max(data[i], data[i + 1], data[i + 2]), min = Math.min(data[i], data[i + 1], data[i + 2]);
          const w = ((max - min) / 255) ** 2 * (max / 255) + 0.001; // satte, helle Punkte zaehlen mehr
          r += data[i] * w; g += data[i + 1] * w; b += data[i + 2] * w; weight += w;
        }
        const color = new THREE.Color(r / weight / 255, g / weight / 255, b / weight / 255);
        const hsl = color.getHSL({});
        this.accentTarget.setHSL(hsl.h, Math.min(1, hsl.s * 1.3 + 0.15), Math.max(0.62, hsl.l));
      } catch { /* Bildpunkte nicht lesbar: weiss lassen */ }
    };
    image.src = url;
  }

  enter() { this.bg.classList.add('active'); }
  leave() { this.bg.classList.remove('active'); }

  resize(w, h) {
    this.w = w;
    this.h = h;
    this.camera.right = w;
    this.camera.top = h;
    this.camera.updateProjectionMatrix();
  }

  update(dt, t, state) {
    const music = state.music || { playing: false };
    const { w, h } = this;
    const cx = w * 0.3, cy = h * 0.5, r = h * 0.215;

    // Ohne Wiedergabe faellt der Kranz in sich zusammen.
    this.level += ((music.playing ? 1 : 0.06) - this.level) * (1 - Math.exp(-dt * 3));
    const beat = Math.pow(0.5 + 0.5 * Math.sin(t * Math.PI * 2 * (118 / 60)), 6);
    const barWidth = Math.max(2, (2 * Math.PI * r) / BARS * 0.55);
    for (let i = 0; i < BARS; i++) {
      const angle = (i / BARS) * Math.PI * 2;
      const band = Math.abs((i / BARS) * 2 - 1); // gespiegelt, damit der Kranz symmetrisch ist
      let v = 0.5 + 0.5 * Math.sin(t * 3.1 + band * 11);
      v *= 0.55 + 0.45 * Math.sin(t * 1.3 + band * 23 + Math.sin(t * 0.7) * 3);
      v = Math.abs(v) * (1 - band * 0.45) + beat * 0.35 * (1 - band);
      const length = r * (0.05 + 0.6 * v * this.level);
      this.dummy.position.set(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r, 0);
      this.dummy.rotation.z = angle - Math.PI / 2;
      this.dummy.scale.set(barWidth, length, 1);
      this.dummy.updateMatrix();
      this.bars.setMatrixAt(i, this.dummy.matrix);
    }
    this.bars.instanceMatrix.needsUpdate = true;
    this.accent.lerp(this.accentTarget, 1 - Math.exp(-dt * 2));
    this.bars.material.color.copy(this.accent);
    this.dots.material.color.copy(this.accent);

    // Fortschritt laeuft zwischen zwei Meldungen des Players mit der Uhr weiter
    if (music.playing && music.duration > 0) {
      const position = Math.min(music.duration, music.position + (Date.now() - music.positionAt) / 1000);
      this.el.bar.style.width = `${(position / music.duration) * 100}%`;
      this.position = position;
    }

    for (let i = 0; i < DOTS; i++) {
      const d = this.dotSeed[i];
      d.y = (d.y + d.speed * dt) % 1;
      this.dotPos[i * 3] = (d.x + Math.sin(t * 0.3 + d.phase) * 0.01) * w;
      this.dotPos[i * 3 + 1] = d.y * h;
    }
    this.dots.geometry.attributes.position.needsUpdate = true;

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.5;
      const el = this.el;
      if (music.playing) {
        el.player.textContent = `Läuft gerade · ${music.player}`;
        el.title.textContent = music.title;
        el.artist.textContent = music.artist;
        el.album.textContent = music.album;
      } else {
        el.player.textContent = 'Musik';
        el.title.textContent = 'Keine Wiedergabe';
        el.artist.textContent = '';
        el.album.textContent = '';
      }
      const timed = music.playing && music.duration > 0;
      this.el.progress.hidden = !timed;
      if (timed) {
        const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
        this.el.pos.textContent = clock(this.position || 0);
        this.el.dur.textContent = clock(music.duration);
      }
      this.hud.style.setProperty('--accent', `#${this.accent.getHexString()}`);
      const cover = music.imageUrl || null;
      if (cover !== this.cover) {
        this.cover = cover;
        this.pickAccent(cover);
        if (cover) el.cover.src = cover; else el.cover.removeAttribute('src');
        this.bg.style.backgroundImage = cover ? `url("${cover}")` : 'none';
      }
    }
  }

  render() {
    // Durchsichtig zeichnen, damit das weichgezeichnete Cover hinter dem Canvas sichtbar bleibt.
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.render(this.scene, this.camera);
  }
}
