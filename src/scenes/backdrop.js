import * as THREE from 'three';

// Ruhiger, bewegter Hintergrund fuer Szenen, deren Inhalt als Text und Kacheln davor liegt:
// zwei Farbwolken, die langsam ineinander fliessen, mit weichen Lichtpunkten.

const vertexShader = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
const fragmentShader = /* glsl */ `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uA;
uniform vec3 uB;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { v += a * noise(p); p = p * 2.1 + 9.3; a *= 0.5; }
  return v;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime * 0.04;
  float n1 = fbm(uv * 1.1 + vec2(t, -t * 0.7));
  float n2 = fbm(uv * 1.7 - vec2(t * 0.8, t * 0.5) + n1);
  vec3 col = vec3(0.012, 0.02, 0.035);
  col += uA * smoothstep(0.2, 0.8, n1) * 0.95;
  col += uB * smoothstep(0.25, 0.85, n2) * 0.8;
  // weiche Lichtpunkte, die langsam aufsteigen
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    vec2 c = vec2(sin(fi * 2.4 + t * (0.6 + fi * 0.07)) * 0.9, fract(fi * 0.37 + t * (0.15 + fi * 0.02)) * 1.6 - 0.8);
    float r = 0.05 + 0.04 * fract(fi * 0.61);
    col += mix(uA, uB, fract(fi * 0.5)) * smoothstep(r, 0.0, length(uv - c)) * 0.3;
  }
  col *= 1.0 - 0.35 * dot(uv, uv);
  col += (hash(gl_FragCoord.xy + uTime) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}
`;

export class Backdrop {
  constructor(renderer, colorA, colorB) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.uniforms = {
      uRes: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uA: { value: new THREE.Color(colorA) },
      uB: { value: new THREE.Color(colorB) },
    };
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.uniforms, depthTest: false }));
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  resize() { this.renderer.getDrawingBufferSize(this.uniforms.uRes.value); }

  render(t) {
    this.uniforms.uTime.value = t;
    this.renderer.render(this.scene, this.camera);
  }
}
