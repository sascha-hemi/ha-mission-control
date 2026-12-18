// Ereignis-Einblendung (z. B. Klingel oder Person an der Haustuer).
// Ohne Bild-URL zeigt sie ein animiertes Testbild.

export class EventOverlay {
  constructor() {
    this.root = document.getElementById('event');
    this.canvas = document.getElementById('ev-canvas');
    this.img = document.getElementById('ev-img');
    this.title = document.getElementById('ev-title');
    this.sub = document.getElementById('ev-sub');
    this.text = document.getElementById('ev-text');
    this.ctx = this.canvas.getContext('2d');
    this.remaining = 0;
    this.drawTimer = 0;
  }

  get visible() { return this.remaining > 0; }

  // Mit text erscheint eine reine Textmeldung, sonst ein Kamerabild (oder das Testbild).
  show({ title, subtitle = '', imageUrl, text }, seconds = 12) {
    this.title.textContent = title;
    this.sub.textContent = subtitle;
    this.text.hidden = !text;
    this.text.textContent = text || '';
    if (text) {
      this.img.hidden = true;
      this.canvas.hidden = true;
    } else if (imageUrl) {
      this.img.src = imageUrl;
      this.img.hidden = false;
      this.canvas.hidden = true;
    } else {
      this.img.hidden = true;
      this.canvas.hidden = false;
    }
    this.remaining = seconds;
    this.root.classList.add('on');
  }

  hide() {
    this.remaining = 0;
    this.root.classList.remove('on');
    // Laufenden Kamerastrom beenden, sonst laedt er im Hintergrund weiter.
    if (!this.img.hidden) setTimeout(() => { if (!this.visible) this.img.removeAttribute('src'); }, 600);
  }

  update(dt, t) {
    if (!this.visible) return;
    this.remaining -= dt;
    if (this.remaining <= 0) { this.hide(); return; }
    if (this.canvas.hidden) return;
    this.drawTimer -= dt;
    if (this.drawTimer > 0) return;
    this.drawTimer = 0.08;
    this.drawTestImage(t);
  }

  drawTestImage(t) {
    const { ctx, canvas } = this;
    const w = canvas.width, h = canvas.height;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#16222e');
    g.addColorStop(1, '#070b10');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // Rauschen in Baendern, damit es nach Kamerabild aussieht.
    for (let i = 0; i < 70; i++) {
      ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`;
      ctx.fillRect(0, Math.random() * h, w, 1 + Math.random() * 3);
    }
    // Erkennungsrahmen, der leicht wandert.
    const bx = w * 0.42 + Math.sin(t * 0.8) * 30, by = h * 0.24, bw = w * 0.17, bh = h * 0.58;
    ctx.strokeStyle = '#3fe0d0';
    ctx.lineWidth = 3;
    ctx.strokeRect(bx, by, bw, bh);
    ctx.fillStyle = '#3fe0d0';
    ctx.font = '600 20px ui-monospace, Menlo, monospace';
    ctx.fillText('PERSON 94 %', bx, by - 10);
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.fillText('TESTBILD · ' + new Date().toLocaleTimeString('de-DE'), 24, h - 24);
    if (Math.floor(t * 2) % 2 === 0) {
      ctx.fillStyle = '#ff4d4d';
      ctx.beginPath();
      ctx.arc(w - 36, 36, 9, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
