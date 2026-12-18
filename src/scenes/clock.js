// Nacht-Uhr: schwarzer Schirm mit gedimmter Uhr, die alle paar Minuten ihren Platz
// wechselt, damit sich nichts einbrennt. Erscheint nur ueber den Zeitplan oder die Szenenwahl.

export class ClockScene {
  constructor(renderer) {
    this.title = 'Uhr';
    this.renderer = renderer;
    this.hud = document.getElementById('hud-clock');
    this.box = document.getElementById('n-box');
    this.elTime = document.getElementById('n-time');
    this.elDate = document.getElementById('n-date');
    this.hudTimer = 0;
    this.moveTimer = 0;
  }

  isRelevant() { return false; }
  resize() {}

  update(dt) {
    this.hudTimer -= dt;
    this.moveTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 1;
      const now = new Date();
      this.elTime.textContent = now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      this.elDate.textContent = now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    }
    if (this.moveTimer <= 0) {
      this.moveTimer = 180;
      this.box.style.left = `${6 + Math.random() * 50}vw`;
      this.box.style.top = `${8 + Math.random() * 55}vh`;
    }
  }

  render() {
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.clear();
  }
}
