/* fx.js — riflesso olografico su tutte le foto: un solo contesto WebGL2
   condiviso, copiato in un canvas 2D sopra ogni immagine. */
import { state } from './data.js';

const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Intensità del riflesso: 0 = nessuno, 1 = originale. */
const REFLECTION = 0.28;

const VERT = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;

/* ---------- utilità GL ---------- */
function makeGL(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' });
  return gl || null;
}
function program(gl, frag) {
  const mk = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const pr = gl.createProgram();
  gl.attachShader(pr, mk(gl.VERTEX_SHADER, VERT));
  gl.attachShader(pr, mk(gl.FRAGMENT_SHADER, frag));
  gl.bindAttribLocation(pr, 0, 'p');
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const u = {};
  const n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(pr, i); u[a.name] = gl.getUniformLocation(pr, a.name); }
  return { pr, u };
}

const HOLO = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D tex;
uniform vec2 res, texel, light;      // light: -1..1 sulla scheda
uniform float ar, hover, t, fill, lift;

vec3 wavelengthColor(float w){
  vec3 r = (vec3(w) - vec3(.610,.545,.460)) / vec3(.045,.038,.032);
  float vis = smoothstep(.380,.410,w) * (1. - smoothstep(.700,.780,w));
  return exp(-.5*r*r) * vis;
}
// m·λ = d·dot(L+V, across): reticolo di diffrazione a riflessione (GPU Gems 8)
vec3 diffraction(vec2 across, vec2 lv, float spacing){
  float path = spacing * abs(dot(lv, across));
  float along = dot(lv, vec2(-across.y, across.x));
  float env = exp(-along*along/.36);
  vec3 c = vec3(0);
  for (int m = 1; m <= 3; m++) c += wavelengthColor(path / float(m)) / float(m*m);
  return c * env;
}
vec3 pearl(float ph){ return vec3(.55,.52,.64) + vec3(.43,.40,.34) * cos(6.2831853 * (ph + vec3(.05,.38,.63))); }
float hash(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
float luma(vec3 c){ return dot(c, vec3(.299,.587,.114)); }

void main(){
  float ca = res.x / res.y;
  vec2 sz = ca > ar ? vec2(ar / ca, 1.) : vec2(1., ca / ar);   // foto intera, mai ritagliata
  vec2 q = vec2(uv.x, 1. - uv.y);
  vec2 tuv = (q - vec2(.5, .5 - lift * (1. - sz.y))) / sz + .5;
  vec3 img = texture(tex, tuv).rgb;

  // bordi dell'immagine = «incisione» che cattura la luce
  vec2 e = texel * 1.4;
  float l0 = luma(img);
  float gx = luma(texture(tex, tuv + vec2(e.x,0.)).rgb) - luma(texture(tex, tuv - vec2(e.x,0.)).rgb);
  float gy = luma(texture(tex, tuv + vec2(0.,e.y)).rgb) - luma(texture(tex, tuv - vec2(0.,e.y)).rgb);
  float edge = length(vec2(gx, gy));
  vec2 across = edge > 1e-4 ? vec2(gx, gy) / edge : vec2(1., 0.);
  float engraving = smoothstep(.015, .22, edge);

  vec2 p = (uv - .5) * 2.;
  vec2 d = p - light;
  float sweep = d.x * .72 + d.y * .52 + sin(p.y * 4. + p.x * 3.) * .08;
  float band = exp(-(sweep/.62)*(sweep/.62));
  float glint = exp(-(sweep/.14)*(sweep/.14));
  float spot = exp(-dot(d * vec2(.9,.7), d * vec2(.9,.7)) * 1.3);
  float lit = band * spot;

  vec3 L = normalize(vec3(light, 1.2) - vec3(p, 0.));
  vec3 V = normalize(vec3(-light * .15, 1.));
  vec2 lv = (L + V).xy;
  float ph = dot(lv, vec2(.48,-.32)) + p.y * .32 + l0 * .25;
  vec3 pr = pearl(ph);
  float reveal = .16 + hover * (.55 + lit * 1.1);

  vec3 foilE = vec3(.12,.14,.18) + pr * .65 + diffraction(across, lv, 1.35) * .55;
  vec3 col = img;
  col += foilE * engraving * reveal * (.35 + lit);                      // linee diffrangenti sui bordi
  col += pr * lit * (.10 + .16 * hover) * (.25 + l0);                   // madreperla sulle luci
  col += vec3(.9,.95,1.) * glint * spot * hover * .10 * engraving;     // lampo d'argento
  float sp = pow(max(hash(floor(q * res * .6)) , 0.), 38.) * glint * spot;
  col += pr * sp * (.5 + hover);                                        // scintille
  col = mix(img, col, ${REFLECTION.toFixed(2)});                              // riflesso attenuato
  col *= 1. - .22 * dot(p, p) * .25;                                    // vignettatura lieve
  if (any(lessThan(tuv, vec2(-.002))) || any(greaterThan(tuv, vec2(1.002)))) {
    if (fill < .5) { o = vec4(0); return; }
    col = textureLod(tex, q, 5.).rgb * .38 + pr * lit * .14;
  }
  o = vec4(col, 1.);
}`;

const glc = document.createElement('canvas');
let gl = null, P = null, dead = false;
const jobs = new Set(), cache = new Map();   // src -> {tex, ar, texel, ready}
let raf = 0, lastT = 0, tiltAsked = false, tilt = null;

function init() {
  if (gl || dead) return !dead;
  try { gl = makeGL(glc); P = program(gl, HOLO); } catch (e) { console.warn('holo', e); dead = true; }
  glc.addEventListener('webglcontextlost', () => { dead = true; jobs.forEach(j => j.cv.remove()); jobs.clear(); });
  return !dead;
}
/* texture ridotte a 768 px e riciclate: memoria contenuta anche sui telefoni */
function texture(src) {
  let e = cache.get(src);
  if (e) { cache.delete(src); cache.set(src, e); return e; }
  e = { tex: gl.createTexture(), ar: 1, texel: [1 / 512, 1 / 512], ready: false };
  cache.set(src, e);
  if (cache.size > 32) { const [k, old] = cache.entries().next().value; gl.deleteTexture(old.tex); cache.delete(k); }
  const img = new Image();
  img.onload = () => {
    if (cache.get(src) !== e) return;
    const k = Math.min(1, 768 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    gl.bindTexture(gl.TEXTURE_2D, e.tex);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); } catch (_) { return; }
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    e.ar = c.width / c.height; e.texel = [1 / c.width, 1 / c.height]; e.ready = true;
  };
  img.src = src;
  return e;
}
function draw(j, sec) {
  const { img, cv } = j;
  const src = img.currentSrc || img.src;
  if (!src || !img.offsetWidth) { cv.style.display = 'none'; return; }
  if (j.follow) Object.assign(cv.style, { display: '', left: img.offsetLeft + 'px', top: img.offsetTop + 'px',
    width: img.offsetWidth + 'px', height: img.offsetHeight + 'px', transform: img.style.transform });
  else cv.style.display = '';
  const e = texture(src);
  if (!e.ready) { cv.style.display = 'none'; return; }
  const d = Math.min(devicePixelRatio || 1, 2) * (state.ecoMode ? 0.6 : 0.85);
  const w = Math.max(2, Math.min(1400, Math.round(cv.clientWidth * d)));
  const h = Math.max(2, Math.round(w * cv.clientHeight / Math.max(1, cv.clientWidth)));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  if (glc.width < w) glc.width = w;
  if (glc.height < h) glc.height = h;
  // luce: puntatore/tocco, poi giroscopio, altrimenti deriva lenta
  let target = j.target, hv = 1;
  if (performance.now() > j.until) {
    target = tilt || [Math.sin(sec * .55 + j.ph) * .75, Math.cos(sec * .41 + j.ph) * .55];
    hv = tilt ? .55 : .25;
  }
  j.hover += (hv - j.hover) * .15;
  j.cur[0] += (target[0] - j.cur[0]) * .16; j.cur[1] += (target[1] - j.cur[1]) * .16;
  gl.viewport(0, 0, w, h);
  gl.useProgram(P.pr);
  gl.bindTexture(gl.TEXTURE_2D, e.tex);
  gl.uniform2f(P.u.res, w, h);
  gl.uniform2f(P.u.texel, e.texel[0], e.texel[1]);
  gl.uniform2f(P.u.light, j.cur[0], j.cur[1]);
  gl.uniform1f(P.u.ar, e.ar);
  gl.uniform1f(P.u.hover, j.hover);
  gl.uniform1f(P.u.t, sec);
  gl.uniform1f(P.u.fill, j.fill);
  gl.uniform1f(P.u.lift, j.lift);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const c = cv.getContext('2d');
  c.clearRect(0, 0, w, h);
  c.drawImage(glc, 0, glc.height - h, w, h, 0, 0, w, h);
}
function tick(t) {
  raf = 0;
  if (!document.hidden && t - lastT >= (state.ecoMode ? 66 : 40)) {
    lastT = t;
    for (const j of jobs) {
      if (!j.cv.isConnected) { jobs.delete(j); continue; }
      if (j.follow || (j.visible && state.viewMode === 'list')) draw(j, t / 1000);
    }
  }
  if (jobs.size) raf = requestAnimationFrame(tick);
}

/** Aggiunge il riflesso sopra <img>. follow: segue posizione e zoom (scheda, schermo intero). */
export function holo(img, host, { fill = 0, lift = 0, follow = false } = {}) {
  if (RM || !img || !init()) return;
  const cv = document.createElement('canvas');
  cv.className = 'holo';
  cv.setAttribute('aria-hidden', 'true');
  img.after(cv);
  const j = { img, cv, fill, lift, follow, visible: false, target: [0, 0], cur: [.3, -.3], hover: 0, until: 0, ph: Math.random() * 6 };
  const move = e => {
    const r = cv.getBoundingClientRect();
    j.target = [((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1];
    j.until = performance.now() + 1800;
  };
  host.addEventListener('pointermove', move, { passive: true });
  host.addEventListener('pointerdown', e => { move(e); requestTilt(); }, { passive: true });
  if (!follow) new IntersectionObserver(es => { j.visible = es[0].isIntersecting; }, { rootMargin: '80px' }).observe(host);
  jobs.add(j);
  if (!raf) raf = requestAnimationFrame(tick);
}
addEventListener('deviceorientation', e => {
  if (e.gamma != null) tilt = [Math.max(-1, Math.min(1, e.gamma / 28)), Math.max(-1, Math.min(1, (e.beta - 50) / 28))];
}, { passive: true });
function requestTilt() {
  if (tiltAsked) return; tiltAsked = true;
  const D = window.DeviceOrientationEvent;
  if (D && typeof D.requestPermission === 'function') D.requestPermission().catch(() => {});
}
