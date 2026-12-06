/* LaserWith® — immersive engine (no build step, ES module) */
import * as THREE from './vendor/three.module.js';

/* ── environment gates (top of module — no TDZ) ── */
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TOUCH = matchMedia('(hover: none)').matches;
const LOW_POWER = (navigator.hardwareConcurrency || 8) <= 4 || TOUCH;
const DPR = Math.min(devicePixelRatio || 1, LOW_POWER ? 1.15 : 1.5);

/* ── helpers ── */
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const easeIO = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Read the same light palette as the DOM once; canvas labels stay in sync.
const theme = getComputedStyle(document.documentElement);
const themeColor = name => theme.getPropertyValue(name).trim();
const BLUE = themeColor('--blue'), BLUE_CORE = themeColor('--blue-core'), BLUE_NUM = themeColor('--blue-num');
const SURFACE = themeColor('--ink'), TEXT = themeColor('--display');

/* ── DOM ── */
const wrap = document.getElementById('scrollwrap');
const hd = document.getElementById('hd');
const hudNum = document.getElementById('hud-num');
const hdProgress = document.getElementById('hd-progress');
const preloader = document.getElementById('preloader');

let vw = innerWidth, vh = innerHeight;
let current = 0, target = 0, maxScroll = 0, vel = 0, skew = 0;
let zones = {};          // name -> {top, height, bottom, el, num}
let reveals = [];        // {el, top}
let revealActive = false;
let ghostEls = [];       // {el, secTop}
let drawers = [];        // 2D canvas drawers {el, top, height, fit, draw, half}
let frameCount = 0;
let lastT = performance.now();

/* ═══════════ measurement ═══════════ */
function pageTop(el) { return el.getBoundingClientRect().top + current; }
function measure() {
  vw = innerWidth; vh = innerHeight;
  zones = {};
  document.querySelectorAll('[data-zone]').forEach(el => {
    const top = pageTop(el);
    zones[el.dataset.zone] = { el, top, height: el.offsetHeight, bottom: top + el.offsetHeight, num: el.dataset.num };
  });
  maxScroll = Math.max(0, wrap.scrollHeight - vh);
  reveals = [...document.querySelectorAll('[data-rv], [data-split]')].filter(el => !el.classList.contains('on'))
    .map(el => ({ el, top: pageTop(el) }));
  ghostEls = [...document.querySelectorAll('.ghost-num')].map(el => ({ el, secTop: pageTop(el.parentElement) }));
  drawers.forEach(d => { d.top = pageTop(d.el); d.height = d.el.offsetHeight; if (d.fit) d.fit(); });
  if (sp.section) { sp.top = pageTop(sp.section); sp.height = sp.section.offsetHeight; sp.fit(); }
}

/* ═══════════ virtual scroll ═══════════ */
function initScroll() {
  addEventListener('wheel', e => {
    e.preventDefault();
    const mult = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? vh : 1;
    target = clamp(target + e.deltaY * mult, 0, maxScroll);
  }, { passive: false });
  let ty = 0, tv = 0, lastY = 0;
  addEventListener('touchstart', e => { ty = lastY = e.touches[0].clientY; tv = 0; }, { passive: true });
  addEventListener('touchmove', e => {
    const y = e.touches[0].clientY;
    tv = lastY - y; lastY = y;
    target = clamp(target + tv * 1.9, 0, maxScroll);
  }, { passive: true });
  addEventListener('touchend', () => {
    let mom = tv * 18;
    const decay = () => { mom *= 0.94; if (Math.abs(mom) > 0.6) { target = clamp(target + mom * 0.06, 0, maxScroll); requestAnimationFrame(decay); } };
    decay();
  }, { passive: true });
  addEventListener('keydown', e => {
    if (e.target !== document.body) return;
    const steps = { ArrowDown: vh * 0.18, ArrowUp: -vh * 0.18, PageDown: vh * 0.9, PageUp: -vh * 0.9, ' ': vh * 0.9 };
    if (e.key in steps) { e.preventDefault(); target = clamp(target + steps[e.key], 0, maxScroll); }
    else if (e.key === 'Home') { e.preventDefault(); target = 0; }
    else if (e.key === 'End') { e.preventDefault(); target = maxScroll; }
  });
  addEventListener('focusin', e => {
    if (!wrap.contains(e.target)) return;
    const r = e.target.getBoundingClientRect();
    if (r.top < 80 || r.bottom > vh - 80) target = clamp(target + r.top - vh * 0.4, 0, maxScroll);
  });
}
document.querySelectorAll('[data-scrollto]').forEach(a => {
  a.addEventListener('click', e => {
    const z = zones[a.dataset.scrollto];
    if (!z) return;
    e.preventDefault();
    target = clamp(a.dataset.scrollto === 'hero' ? 0 : z.top - 60, 0, maxScroll);
    if (RM) scrollTo({ top: target, behavior: 'smooth' });
  });
});

/* ═══════════ split text ═══════════ */
document.querySelectorAll('[data-split]').forEach(el => {
  const words = el.textContent.split(' ');
  el.textContent = '';
  let i = 0;
  words.forEach((w, wi) => {
    const ws = document.createElement('span'); ws.className = 'w';
    [...w].forEach(ch => {
      const ls = document.createElement('span'); ls.className = 'l';
      ls.style.setProperty('--i', i++); ls.textContent = ch; ws.appendChild(ls);
    });
    el.appendChild(ws);
    if (wi < words.length - 1) el.appendChild(document.createTextNode(' '));
  });
});
document.querySelectorAll('.chips li').forEach((li, i) => li.style.setProperty('--i', i));

/* ═══════════ world (WebGL #1) ═══════════ */
const world = { ready: false, renderer: null, scene: null, cam: null, cloud: null, beam: null, uni: null, beamUni: null, sweepStart: -10 };
const mouse = { x: 0, y: 0, wx: 0, wy: 0, str: 0, px: 0, py: 0, seen: false };

function buildMarkPoints() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d');
  x.strokeStyle = x.fillStyle = '#fff'; x.lineWidth = 13; x.lineCap = 'round';
  x.translate(256, 256);
  for (let k = 0; k < 3; k++) {
    x.save(); x.rotate(k * Math.PI / 3);
    x.beginPath(); x.moveTo(0, -184); x.lineTo(0, 184); x.stroke();
    // terminal dots as RINGS: particle terminals resolve as crisp annuli, not blob heads
    x.lineWidth = 8;
    x.beginPath(); x.arc(0, -186, 13, 0, 7); x.stroke();
    x.beginPath(); x.arc(0, 186, 13, 0, 7); x.stroke();
    x.lineWidth = 13;
    x.restore();
  }
  x.beginPath(); x.arc(0, 0, 24, 0, 7); x.fill();
  const data = x.getImageData(0, 0, 512, 512).data;
  const pts = [];
  for (let py = 0; py < 512; py += 3) for (let px = 0; px < 512; px += 3) {
    if (data[(py * 512 + px) * 4 + 3] > 140) pts.push([(px - 256) / 256 * 8.5, -(py - 256) / 256 * 8.5]);
  }
  return pts;
}

function buildWorld() {
  // stepped builder: one small task per rAF so no long task straddles the
  // LH trace window (measured: monolithic build = 522ms task, TBT 600ms)
  const B = {};
  const steps = [
    () => {
      const canvas = document.getElementById('world');
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
      renderer.setPixelRatio(DPR);
      renderer.setSize(vw, vh, false);
      renderer.setClearColor(SURFACE, 1);
      const scene = new THREE.Scene();
      const cam = new THREE.PerspectiveCamera(50, vw / vh, 0.1, 120);
      cam.position.set(0, 0, 26);
      world.renderer = renderer; world.scene = scene; world.cam = cam;
    },
    () => { B.mark = buildMarkPoints(); },
    () => fillAttrs(B, 0),
    () => fillAttrs(B, 1),
    () => fillAttrs(B, 2),
    () => makeCloud(B),
    () => { world.renderer.render(world.scene, world.cam); }, // compile particle program alone
    () => makeBeam(),
    () => { world.renderer.render(world.scene, world.cam); world.ready = true; }
  ];
  let si = 0;
  const run = () => { if (si < steps.length) { steps[si++](); requestAnimationFrame(run); } };
  requestAnimationFrame(() => requestAnimationFrame(run)); // start after first paint
}
function fillAttrs(B, phase) {
  const COUNT = LOW_POWER ? 4200 : 7800;
  if (phase === 0) {
    B.rng = mulberry32(20260820);
    B.pA = new Float32Array(COUNT * 3); B.pB = new Float32Array(COUNT * 3); B.pC = new Float32Array(COUNT * 3);
    B.aR = new Float32Array(COUNT); B.aS = new Float32Array(COUNT);
  }
  const rng = B.rng;
  const gauss = () => (rng() + rng() + rng() - 1.5);
  const mark = B.mark;
  const { pA, pB, pC, aR, aS } = B;
  const from = Math.floor(COUNT * phase / 3), to = Math.floor(COUNT * (phase + 1) / 3);
  {
    for (let i = from; i < to; i++) {
      const j = i * 3;
      if (rng() < 0.82 && mark.length) {
        const m = mark[(rng() * mark.length) | 0];
        pA[j] = m[0] + gauss() * 0.05; pA[j + 1] = m[1] + gauss() * 0.05; pA[j + 2] = gauss() * 0.4;
      } else {
        pA[j] = gauss() * 8; pA[j + 1] = gauss() * 6; pA[j + 2] = gauss() * 5 - 2;
      }
      if (rng() < 0.86) { pB[j] = (rng() - 0.5) * 46; pB[j + 1] = -1.6 + gauss() * 0.34; pB[j + 2] = gauss() * 0.34; }
      else { pB[j] = (rng() - 0.5) * 40; pB[j + 1] = -1.2 + gauss() * 3.4; pB[j + 2] = gauss() * 3; }
      if (rng() < 0.42) {
        const ang = (90 - (((rng() * 12) | 0) + 0.5) * 30) * Math.PI / 180 + gauss() * 0.1;
        const rad = 10.4 + gauss() * 0.55;
        pC[j] = Math.cos(ang) * rad; pC[j + 1] = Math.sin(ang) * rad; pC[j + 2] = gauss() * 0.6;
      } else {
        const ang = rng() * Math.PI * 2, rad = 10.4 + gauss() * 1.1;
        pC[j] = Math.cos(ang) * rad; pC[j + 1] = Math.sin(ang) * rad; pC[j + 2] = gauss() * 0.9;
      }
      aR[i] = rng(); aS[i] = 0.55 + rng() * 1.25;
    }
  }
}
function makeCloud(B) {
  const { pA, pB, pC, aR, aS } = B;
  const scene = world.scene;
  {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pA, 3));
    geo.setAttribute('posB', new THREE.BufferAttribute(pB, 3));
    geo.setAttribute('posC', new THREE.BufferAttribute(pC, 3));
    geo.setAttribute('aRand', new THREE.BufferAttribute(aR, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(aS, 1));
    const uni = {
      uTime: { value: 0 }, uMB: { value: 0 }, uMR: { value: 0 },
      uMouse: { value: new THREE.Vector2(0, 0) }, uMStr: { value: 0 }, uOp: { value: 0 },
      uBox: { value: new THREE.Vector4(2, 2, 2, 2) } // NDC text-guard box (x0,y0,x1,y1), offscreen by default
    };
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.NormalBlending,
      uniforms: uni,
      vertexShader: `
        attribute vec3 posB; attribute vec3 posC;
        attribute float aRand; attribute float aSize;
        uniform float uTime, uMB, uMR, uMStr; uniform vec2 uMouse; uniform vec4 uBox;
        varying float vR; varying float vGuard;
        void main(){
          vec3 p = mix(mix(position, posB, uMB), posC, uMR);
          float amp = 0.07 + uMB * 0.16;
          p.x += sin(uTime * 0.6 + aRand * 6.283) * amp;
          p.y += cos(uTime * 0.5 + aRand * 9.42) * amp;
          p.z += sin(uTime * 0.42 + aRand * 12.1) * amp;
          vec2 d = p.xy - uMouse;
          float dist = length(d) + 0.001;
          float infl = exp(-dist * 0.5) * uMStr;
          vec2 dir = d / dist;
          p.xy += (dir * 0.95 + vec2(-dir.y, dir.x) * 0.7) * infl;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          // beam state concentrates thousands of translucent sprites into a thin
          // band — shrink point size there or fill-rate collapses (6.9fps measured)
          float beamState = uMB * (1.0 - uMR);
          float shrink = 1.0 - 0.6 * beamState;
          float drop = step(aRand, 0.45) * beamState; // cull 45% of fully-overlapped beam sprites
          gl_PointSize = min(aSize * 140.0 / -mv.z, 5.5) * shrink * (1.0 - drop);
          gl_Position = projectionMatrix * mv;
          // screen-space text guard: particles dim inside the live copy's NDC box
          vec2 ndc = gl_Position.xy / max(gl_Position.w, 0.0001);
          float inX = smoothstep(uBox.x - 0.05, uBox.x + 0.05, ndc.x) * (1.0 - smoothstep(uBox.z - 0.05, uBox.z + 0.05, ndc.x));
          float inY = smoothstep(uBox.y - 0.07, uBox.y + 0.07, ndc.y) * (1.0 - smoothstep(uBox.w - 0.07, uBox.w + 0.07, ndc.y));
          vGuard = 1.0 - 0.82 * inX * inY;
          vR = aRand;
        }`,
      fragmentShader: `
        varying float vR; varying float vGuard; uniform float uTime, uOp;
        void main(){
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          float a = smoothstep(0.5, 0.08, d);
          float core = smoothstep(0.24, 0.0, d);
          float tw = 0.7 + 0.3 * sin(uTime * (1.2 + vR * 2.2) + vR * 40.0);
          vec3 col = mix(vec3(0.18, 0.42, 0.96), vec3(0.08, 0.23, 0.62), core * 0.9);
          gl_FragColor = vec4(col, a * tw * uOp * vGuard);
        }`
    });
    const cloud = new THREE.Points(geo, mat);
    cloud.frustumCulled = false;
    scene.add(cloud);
    world.cloud = cloud; world.uni = uni;
  }
}
function makeBeam() {
  const scene = world.scene;
  {
    {
      const beamUni = { uTime: { value: 0 }, uSweep: { value: -0.3 }, uOp: { value: 0 }, uMaskX: { value: 0.0 } };
      const beam = new THREE.Mesh(
        new THREE.PlaneGeometry(64, 1.15),
        new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, blending: THREE.NormalBlending,
          uniforms: beamUni,
          vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
          fragmentShader: `
            varying vec2 vUv; uniform float uTime, uSweep, uOp, uMaskX;
            void main(){
              float y = abs(vUv.y - 0.5) * 2.0;
              float core = pow(max(0.0, 1.0 - y), 7.0);
              float halo = pow(max(0.0, 1.0 - y), 2.2) * 0.32;
              // intent, not artifact: the beam is the mark's horizontal bloom —
              // it peaks AT the star core and dissolves toward the edges
              float cf = exp(-pow((vUv.x - 0.5) * 2.4, 2.0));
              float packet = exp(-pow((vUv.x - uSweep) * 7.0, 2.0)) * 1.7;
              float flick = 0.85 + 0.15 * sin(uTime * 7.0 + vUv.x * 44.0);
              vec3 col = mix(vec3(0.3, 0.52, 1.0), vec3(0.14, 0.35, 0.84), core);
              // screen-space type mask: the flare never crosses the headline block
              float lm = smoothstep(uMaskX - 0.015, uMaskX + 0.045, vUv.x);
              float a = (core + halo) * cf * flick * (0.3 + packet) * uOp * lm;
              gl_FragColor = vec4(col, a);
            }`
        })
      );
      beam.position.set(0, -0.1, -3);
      scene.add(beam);
      world.beam = beam; world.beamUni = beamUni;
    }
  }
}

/* debug registry (bisect instrument) */
window.__world = () => ({ cloud: world.cloud, beam: world.beam, sp_prism: sp.prism, sp_fan: sp.fan, sp_sparks: sp.sparks });

/* ═══════════ set piece — Fotona prism ═══════════ */
const sp = {
  section: null, stage: null, frame: null, copy: null, fine: null, railLine: null,
  steps: [], top: 0, height: 0, p: 0, active: false, built: false,
  renderer: null, scene: null, cam: null, prism: null, edges: null, fan: null, sparks: null,
  backdrop: null, bctx: null, bw: 0, bh: 0, fw: 0, fh: 0
};
function initSetPiece() {
  sp.section = document.getElementById('fotona');
  sp.stage = document.getElementById('sp-stage');
  sp.frame = document.getElementById('sp-frame');
  sp.copy = document.getElementById('sp-copy');
  sp.fine = document.getElementById('sp-fine');
  sp.railLine = document.getElementById('rail-line');
  sp.backdrop = document.getElementById('sp-backdrop');
  sp.steps = [...document.querySelectorAll('.rail li')];
  sp.fit = () => {
    const r = sp.frame.getBoundingClientRect();
    // frame may be scaled; use offset sizes (layout, unscaled)
    sp.fw = sp.frame.offsetWidth; sp.fh = sp.frame.offsetHeight;
    if (sp.renderer) {
      sp.renderer.setSize(sp.fw, sp.fh, false);
      sp.cam.aspect = sp.fw / sp.fh; sp.cam.updateProjectionMatrix();
    }
    if (sp.backdrop) {
      sp.bw = Math.round(sp.fw * 0.72); sp.bh = Math.round(sp.fh * 0.72);
      sp.backdrop.width = sp.bw; sp.backdrop.height = sp.bh;
    }
    void r;
  };
}
function buildSetPieceGL(chunked) {
  if (sp.built || sp.building) return;
  sp.building = true;
  const steps = [spStep1, spStep2, spStep3, spStep4, () => { sp.built = true; sp.building = false; sp.fit(); }];
  if (!chunked) { steps.forEach(f => f()); return; }
  let i = 0;
  const run = () => { if (i < steps.length) { steps[i++](); requestAnimationFrame(run); } };
  requestAnimationFrame(run);
}
function spStep1() {
  const canvas = document.getElementById('sp-gl');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(DPR, 1.5));
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(42, 1.6, 0.1, 60);
  cam.position.set(0.9, 0.1, 6.4);
  sp.renderer = renderer; sp.scene = scene; sp.cam = cam;
}
function spStep2() {
  const scene = sp.scene;
  const fres = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      varying vec3 vN; varying vec3 vV;
      void main(){
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vN; varying vec3 vV; uniform float uTime;
      void main(){
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
        vec3 col = mix(vec3(0.72, 0.83, 1.0), vec3(0.14, 0.35, 0.84), f);
        float a = f * 0.85 + 0.05;
        gl_FragColor = vec4(col, a);
      }`
  });
  const prism = new THREE.Mesh(new THREE.OctahedronGeometry(1.18, 0), fres);
  scene.add(prism);
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.OctahedronGeometry(1.18, 0)),
    new THREE.LineBasicMaterial({ color: BLUE_CORE, transparent: true, opacity: 0.55 })
  );
  prism.add(edges);
  // the light inside the crystal IS the brand mark: 6-spoke starburst + terminal dots
  const armLen = 0.72;
  const starPos = [];
  const dotPos = [];
  for (let k = 0; k < 3; k++) {
    const a = k * Math.PI / 3;
    const dx = Math.sin(a) * armLen, dy = Math.cos(a) * armLen;
    starPos.push(-dx, -dy, 0, dx, dy, 0);
    dotPos.push(-dx, -dy, 0, dx, dy, 0);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
  const star = new THREE.LineSegments(starGeo, new THREE.LineBasicMaterial({
    color: BLUE_CORE, transparent: true, opacity: 0.9, blending: THREE.NormalBlending, depthWrite: false
  }));
  const dotGeo = new THREE.BufferGeometry();
  dotGeo.setAttribute('position', new THREE.Float32BufferAttribute([...dotPos, 0, 0, 0], 3));
  const starDots = new THREE.Points(dotGeo, new THREE.PointsMaterial({
    color: BLUE_NUM, size: 0.075, transparent: true, opacity: 0.95,
    blending: THREE.NormalBlending, depthWrite: false, sizeAttenuation: true
  }));
  star.add(starDots);
  prism.add(star);
  sp.star = star;
  sp.prism = prism; sp.edges = edges;
}
function spStep3() {
  const scene = sp.scene;
  const rayMat = op => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.NormalBlending,
    uniforms: { uOp: { value: op }, uTime: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec2 vUv; uniform float uOp, uTime;
      void main(){
        float y = abs(vUv.y - 0.5) * 2.0;
        float core = pow(max(0.0, 1.0 - y), 5.0);
        float fade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.45, vUv.x);
        float flick = 0.82 + 0.18 * sin(uTime * 9.0 + vUv.x * 30.0);
        vec3 col = mix(vec3(0.34, 0.55, 1.0), vec3(0.14, 0.35, 0.84), core);
        float a = core * fade * flick * uOp;
        gl_FragColor = vec4(col, a);
      }`
  });
  // beam in: terminates AT the crystal's left vertex (optical contact, not pass-through)
  const beamIn = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.07), rayMat(1.1));
  beamIn.position.set(-2.75, 0.02, 0);
  beamIn.rotation.z = Math.PI; // fade toward prism
  scene.add(beamIn);
  // entry flare where the beam meets the crystal
  const flare = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.NormalBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec2 vUv; uniform float uTime;
      void main(){
        float d = length(vUv - 0.5) * 2.0;
        float breathe = 0.8 + 0.2 * sin(uTime * 3.2);
        float a = pow(max(0.0, 1.0 - d), 2.6) * breathe;
        vec3 col = mix(vec3(0.34, 0.55, 1.0), vec3(0.08, 0.23, 0.62), pow(max(0.0, 1.0 - d), 5.0));
        gl_FragColor = vec4(col, a);
      }`
  }));
  flare.position.set(-1.2, 0.02, 0.1);
  scene.add(flare);
  sp.flare = flare;
  // refraction fan: 5 blades emanating from the crystal's RIGHT VERTEX (never crossing inside)
  const fan = new THREE.Group();
  fan.position.set(1.16, 0, 0);
  for (let i = -2; i <= 2; i++) {
    const g = new THREE.Group();
    const blade = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 0.05), rayMat(1.25 - Math.abs(i) * 0.18));
    blade.position.x = 1.65;
    g.add(blade);
    // deck vocabulary: each ray terminates in a dot
    const tipGeo = new THREE.BufferGeometry();
    tipGeo.setAttribute('position', new THREE.Float32BufferAttribute([3.28, 0, 0], 3));
    g.add(new THREE.Points(tipGeo, new THREE.PointsMaterial({
      color: BLUE_CORE, size: 0.06, transparent: true, opacity: 0.85,
      blending: THREE.NormalBlending, depthWrite: false, sizeAttenuation: true
    })));
    g.rotation.z = i * 0.17;
    fan.add(g);
  }
  scene.add(fan);
  sp.fan = fan; sp.beamIn = beamIn;
}
function spStep4() {
  const scene = sp.scene;
  const srng = mulberry32(777);
  const N = 170;
  const spos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    spos[i * 3] = (srng() - 0.5) * 8; spos[i * 3 + 1] = (srng() - 0.5) * 4.5; spos[i * 3 + 2] = (srng() - 0.5) * 3;
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(spos, 3));
  const sparks = new THREE.Points(sg, new THREE.PointsMaterial({
    color: BLUE, size: 0.035, transparent: true, opacity: 0.7,
    blending: THREE.NormalBlending, depthWrite: false, sizeAttenuation: true
  }));
  scene.add(sparks);
  sp.sparks = sparks;
  sp.bctx = sp.backdrop.getContext('2d');
}
function drawSpBackdrop(t) {
  const x = sp.bctx, w = sp.bw, h = sp.bh;
  if (!x || !w) return;
  x.clearRect(0, 0, w, h);
  const cx = w * 0.55, cy = h * 0.5;
  const g = x.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.55);
  g.addColorStop(0, 'rgba(125, 167, 250, 0.2)');
  g.addColorStop(0.5, 'rgba(206, 222, 255, 0.16)');
  g.addColorStop(1, 'rgba(206, 222, 255, 0)');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.save(); x.translate(cx, cy); x.rotate(t * 0.03);
  x.strokeStyle = 'rgba(58, 83, 128, 0.14)';
  x.lineWidth = 1; x.setLineDash([1, 9]);
  for (const r of [0.24, 0.36, 0.48]) {
    x.beginPath(); x.arc(0, 0, Math.min(w, h) * r, 0, 7); x.stroke();
  }
  x.restore();
}
function updateSetPiece(t) {
  if (!sp.section) return;
  const rel = current - sp.top;
  sp.active = rel > -vh && rel < sp.height;
  if (!sp.active) return;
  const stageY = clamp(rel, 0, sp.height - vh);
  sp.stage.style.transform = `translate3d(0, ${stageY}px, 0)`;
  if (RM) {
    sp.frame.style.transform = 'scale(1)';
    sp.frame.style.borderRadius = '14px';
    sp.copy.style.opacity = 1; sp.copy.style.transform = 'translateY(-50%)';
    sp.fine.style.opacity = 1;
    sp.railLine.style.setProperty('--fill', '1');
    sp.steps.forEach(li => li.classList.add('lit'));
    if (!sp.built) { buildSetPieceGL(false); return; }
    sp.prism.rotation.set(0.5, 1.1, 0);
    sp.cam.position.z = 5.2; sp.cam.lookAt(0, 0, 0);
    drawSpBackdrop(2.5);
    sp.renderer.render(sp.scene, sp.cam);
    return;
  }
  const p = sp.p = clamp(rel / (sp.height - vh), 0, 1);
  const sc = 0.7 + 0.3 * sstep(0, 0.3, p);
  sp.frame.style.transform = `scale(${sc.toFixed(4)})`;
  sp.frame.style.borderRadius = `${Math.round(36 - 22 * sstep(0, 0.3, p))}px`;
  sp.copy.style.opacity = clamp((p - 0.42) / 0.2, 0, 1);
  sp.copy.style.transform = `translateY(calc(-50% + ${(1 - clamp((p - 0.42) / 0.2, 0, 1)) * 26}px))`;
  sp.fine.style.opacity = clamp((p - 0.5) / 0.18, 0, 1);
  const rp = clamp((p - 0.26) / 0.68, 0, 1);
  sp.railLine.style.setProperty('--fill', rp.toFixed(3));
  sp.steps.forEach((li, i) => {
    li.classList.toggle('lit', rp >= (i + 0.5) / sp.steps.length);
  });
  if (!sp.built) { buildSetPieceGL(false); return; }
  // GL
  sp.prism.rotation.y = 0.8 + p * 3.1;
  sp.prism.rotation.x = 0.3 + p * 1.5;
  sp.cam.position.z = 6.4 - 2.3 * sstep(0.1, 0.9, p);
  sp.cam.lookAt(0, 0, 0);
  const spread = sstep(0.12, 0.55, p);
  sp.fan.children.forEach((g, idx) => { g.rotation.z = (idx - 2) * 0.17 * spread; });
  sp.fan.children.forEach(g => g.children[0].material.uniforms.uTime.value = t);
  sp.beamIn.material.uniforms.uTime.value = t;
  sp.prism.material.uniforms.uTime.value = t;
  if (sp.flare) {
    sp.flare.material.uniforms.uTime.value = t;
    // weld the entry flare to the crystal's silhouette at beam height:
    // exact min-x over the octahedron's 12 edges intersected with y=0
    const V = 1.18;
    const verts = [[V, 0, 0], [-V, 0, 0], [0, V, 0], [0, -V, 0], [0, 0, V], [0, 0, -V]];
    const wv = verts.map(v => new THREE.Vector3(v[0], v[1], v[2]).applyEuler(sp.prism.rotation));
    let minX = -0.6;
    for (let a2 = 0; a2 < 6; a2++) for (let b2 = a2 + 1; b2 < 6; b2++) {
      const A2 = wv[a2], B2 = wv[b2];
      if (Math.abs(A2.length() - V) > 0.01) continue;
      const dd = A2.distanceTo(B2);
      if (Math.abs(dd - V * Math.SQRT2) > 0.05) continue; // real edges only
      if (A2.y * B2.y <= 0 && A2.y !== B2.y) {
        const tt2 = A2.y / (A2.y - B2.y);
        minX = Math.min(minX, A2.x + tt2 * (B2.x - A2.x));
      }
    }
    sp.flare.position.x = minX + 0.05;
    sp.beamIn.position.x = sp.flare.position.x - 1.56; // beam right edge lands on the flare
  }
  if (sp.star) sp.star.rotation.z = -t * 0.25; // brand core counter-rotates inside the crystal
  sp.sparks.rotation.y = t * 0.04;
  if (frameCount % 2 === 0) drawSpBackdrop(t);
  sp.renderer.render(sp.scene, sp.cam);
}

/* ═══════════ 2D canvas drawers ═══════════ */
function fitCanvas(canvas) {
  const r = canvas.getBoundingClientRect();
  const w = Math.max(2, Math.round(r.width)), h = Math.max(2, Math.round(r.height));
  const pr = Math.min(DPR, 2);
  canvas.width = Math.round(w * pr); canvas.height = Math.round(h * pr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(pr, 0, 0, pr, 0, 0);
  return { ctx, w, h };
}
function addDrawer(el, canvas, drawFn, opts = {}) {
  const d = { el, canvas, top: 0, height: 0, half: !!opts.half, state: opts.state || {}, ctx: null, w: 0, h: 0 };
  d.fit = () => { const f = fitCanvas(canvas); d.ctx = f.ctx; d.w = f.w; d.h = f.h; };
  d.draw = t => drawFn(d, t);
  d.fit();
  d.top = pageTop(el);
  d.height = el.offsetHeight || canvas.offsetHeight || 2;
  drawers.push(d);
  return d;
}

/* card arts */
function initCardArts() {
  document.querySelectorAll('#front-cards .card').forEach((card, ci) => {
    const canvas = card.querySelector('canvas');
    const kind = card.dataset.art;
    const rng = mulberry32(100 + ci * 37);
    const state = { mx: -1, my: -1, hov: 0, seed: rng };
    card.addEventListener('pointermove', e => {
      const r = canvas.getBoundingClientRect();
      state.mx = e.clientX - r.left; state.my = e.clientY - r.top;
    });
    card.addEventListener('pointerenter', () => state.thov = 1);
    card.addEventListener('pointerleave', () => { state.thov = 0; });
    state.thov = 0;
    const peaks = Array.from({ length: 7 }, (_, i) => ({ x: 0.09 + i * 0.135 + rng() * 0.04, a: 0.35 + rng() * 0.6, w: 0.014 + rng() * 0.02 }));
    const draw = (d, t) => {
      const { ctx: x, w, h } = d;
      const s = d.state;
      s.hov = lerp(s.hov, s.thov, 0.08);
      x.clearRect(0, 0, w, h);
      if (kind === 'pulse') {
        x.strokeStyle = 'rgba(58, 83, 128, 0.14)'; x.lineWidth = 1;
        for (let gx = 0; gx <= 6; gx++) { x.beginPath(); x.moveTo(w * gx / 6, h - 14); x.lineTo(w * gx / 6, h - 8); x.stroke(); }
        const base = h * 0.6;
        x.beginPath();
        for (let px = 0; px <= w; px += 2) {
          const u = px / w;
          let y = 0;
          for (const pk of peaks) {
            const near = s.mx > 0 ? Math.exp(-Math.pow((pk.x - s.mx / w) * 5, 2)) * s.hov * 0.7 : 0;
            y += (pk.a + near) * Math.exp(-Math.pow((u - pk.x) / pk.w, 2));
          }
          y += Math.sin(u * 60 + t * 2.2) * 0.015;
          const py = base - y * h * 0.42;
          px === 0 ? x.moveTo(px, py) : x.lineTo(px, py);
        }
        x.strokeStyle = BLUE_CORE; x.lineWidth = 1.6;
        x.shadowColor = 'rgba(70, 120, 255, 0.9)'; x.shadowBlur = 6;
        x.stroke();
        x.shadowBlur = 0;
        const tp = (t * 0.13) % 1;
        let ty = 0;
        for (const pk of peaks) ty += pk.a * Math.exp(-Math.pow((tp - pk.x) / pk.w, 2));
        x.fillStyle = BLUE_NUM;
        x.beginPath(); x.arc(tp * w, base - ty * h * 0.42, 2.6, 0, 7); x.fill();
      } else if (kind === 'matrix') {
        const cx = w * 0.5, cy = h * 0.58;
        for (let ring = 1; ring <= 7; ring++) {
          const R = ring * 15;
          const n = Math.max(6, Math.round(R * 0.55));
          for (let k = 0; k < n; k++) {
            const ang = k / n * Math.PI * 2 + ring * 0.35;
            let px = cx + Math.cos(ang) * R, py = cy + Math.sin(ang) * R * 0.62;
            if (s.mx > 0 && s.hov > 0.01) {
              const dx = s.mx - px, dy = s.my - py, dist = Math.hypot(dx, dy) + 1;
              const f = Math.exp(-dist / 46) * s.hov * 14;
              px += dx / dist * f - dy / dist * f * 0.7;
              py += dy / dist * f + dx / dist * f * 0.7;
            }
            const tw = 0.5 + 0.5 * Math.sin(t * 1.6 + ring * 1.2 + k * 0.6);
            x.fillStyle = `rgba(${36 + tw * 10}, ${83 + tw * 24}, 220, ${0.3 + tw * 0.45})`;
            x.beginPath(); x.arc(px, py, 1.6, 0, 7); x.fill();
          }
        }
      } else { // funnel
        const tx = w - 34, tyc = h * 0.5;
        x.strokeStyle = 'rgba(58, 83, 128, 0.16)'; x.lineWidth = 1;
        for (let i = 0; i < 7; i++) {
          const sy = h * (0.12 + i * 0.13);
          x.beginPath(); x.moveTo(-4, sy);
          x.bezierCurveTo(w * 0.42, sy, w * 0.6, tyc + (sy - tyc) * 0.25, tx, tyc);
          x.stroke();
        }
        for (let i = 0; i < 16; i++) {
          const lane = i % 7;
          const sy = h * (0.12 + lane * 0.13);
          const u = ((t * (0.1 + (i % 5) * 0.025) + i * 0.19) % 1);
          const bx = lerp(-4, tx, u);
          const by = cubicY(-4, sy, w * 0.42, sy, w * 0.6, tyc + (sy - tyc) * 0.25, tx, tyc, u);
          x.fillStyle = `rgba(36, 83, 187, ${0.25 + u * 0.65})`;
          x.beginPath(); x.arc(bx, by, 1.6 + u * 1.1, 0, 7); x.fill();
        }
        x.strokeStyle = BLUE_CORE; x.lineWidth = 1.4;
        x.beginPath(); x.arc(tx, tyc, 9, 0, 7); x.stroke();
        x.fillStyle = BLUE;
        x.beginPath(); x.arc(tx, tyc, 3.4 + Math.sin(t * 3) * 0.8, 0, 7); x.fill();
      }
    };
    addDrawer(card, canvas, draw, { state });
  });
}
function cubicY(x0, y0, x1, y1, x2, y2, x3, y3, u) {
  const v = 1 - u;
  return v * v * v * y0 + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * y3;
}

/* backend row schematics — same 1px line idiom as the pillar cards */
function initRowArts() {
  document.querySelectorAll('#backend .row-art').forEach(el => {
    const canvas = el.querySelector('canvas');
    const kind = el.dataset.art;
    const rng = mulberry32(kind === 'rowflow' ? 311 : kind === 'rowwave' ? 522 : 733);
    const bars = Array.from({ length: 9 }, () => 0.25 + rng() * 0.65);
    const drift = Array.from({ length: 14 }, () => ({ y: 0.15 + rng() * 0.7, sp: 0.05 + rng() * 0.08, ph: rng() }));
    addDrawer(el, canvas, (d, t) => {
      const { ctx: x, w, h } = d;
      x.clearRect(0, 0, w, h);
      if (kind === 'rowflow') {
        // loose content enters left, lands as a structured grid right
        x.lineCap = 'round';
        drift.forEach(p => {
          const u = ((t * p.sp + p.ph) % 1);
          const px = u * w * 0.52, py = p.y * h;
          x.fillStyle = `rgba(46, 107, 246, ${0.3 + u * 0.55})`;
          x.beginPath(); x.arc(px, py, 1.7, 0, 7); x.fill();
        });
        const gx0 = w * 0.62, gy0 = h * 0.18, step = Math.min((w * 0.34) / 3, (h * 0.64) / 3);
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
          const tw = 0.5 + 0.5 * Math.sin(t * 1.8 + r * 0.9 + c * 0.6);
          x.strokeStyle = `rgba(36, 89, 214, ${0.45 + tw * 0.35})`;
          x.lineWidth = 1;
          x.strokeRect(gx0 + c * step, gy0 + r * step, step * 0.52, step * 0.52);
        }
        x.strokeStyle = 'rgba(58, 83, 128, 0.35)';
        x.lineWidth = 2; x.setLineDash([0.1, 8]); x.lineDashOffset = -t * 20;
        x.beginPath(); x.moveTo(w * 0.53, h / 2); x.lineTo(w * 0.6, h / 2); x.stroke();
        x.setLineDash([]);
      } else if (kind === 'rowwave') {
        // accountable measurement: bars + reading wave + tracer
        const bw = w / bars.length;
        bars.forEach((b, i) => {
          x.fillStyle = 'rgba(70, 110, 220, 0.22)';
          x.fillRect(i * bw + bw * 0.22, h * (1 - b * 0.8), bw * 0.42, h * b * 0.8);
        });
        x.beginPath();
        for (let px = 0; px <= w; px += 2) {
          const u = px / w;
          const py = h * 0.42 - Math.sin(u * 5.2 + t * 0.9) * h * 0.13 - Math.sin(u * 11 + t * 1.7) * h * 0.05;
          px === 0 ? x.moveTo(px, py) : x.lineTo(px, py);
        }
        x.strokeStyle = BLUE_CORE; x.lineWidth = 1.4;
        x.shadowColor = 'rgba(70, 120, 255, 0.8)'; x.shadowBlur = 5;
        x.stroke(); x.shadowBlur = 0;
        const tu = (t * 0.16) % 1;
        const ty2 = h * 0.42 - Math.sin(tu * 5.2 + t * 0.9) * h * 0.13 - Math.sin(tu * 11 + t * 1.7) * h * 0.05;
        x.fillStyle = BLUE_NUM; x.beginPath(); x.arc(tu * w, ty2, 2.2, 0, 7); x.fill();
      } else {
        // handoff: a small orbit hands the key node over
        const cx = w / 2, cy = h / 2, R1 = h * 0.42, R2 = h * 0.26;
        x.strokeStyle = 'rgba(58, 83, 128, 0.38)'; x.lineWidth = 1;
        x.setLineDash([1, 7]);
        x.beginPath(); x.ellipse(cx, cy, R1 * 1.7, R1, 0, 0, 7); x.stroke();
        x.beginPath(); x.ellipse(cx, cy, R2 * 1.7, R2, 0, 0, 7); x.stroke();
        x.setLineDash([]);
        for (let k = 0; k < 3; k++) {
          const a = t * 0.4 + k * 2.1;
          const nx = cx + Math.cos(a) * R1 * 1.7, ny = cy + Math.sin(a) * R1;
          x.strokeStyle = 'rgba(44, 65, 104, 0.55)'; x.lineWidth = 1;
          x.fillStyle = SURFACE;
          x.beginPath(); x.arc(nx, ny, 5.5, 0, 7); x.fill(); x.stroke();
        }
        const ka = t * 0.4 + 1.05;
        const kx = cx + Math.cos(ka) * R2 * 1.7, ky = cy + Math.sin(ka) * R2;
        x.fillStyle = BLUE;
        x.shadowColor = 'rgba(60, 115, 255, 0.9)'; x.shadowBlur = 10;
        x.beginPath(); x.arc(kx, ky, 4.5 + Math.sin(t * 3) * 0.8, 0, 7); x.fill();
        x.shadowBlur = 0;
        x.fillStyle = BLUE_NUM;
        x.beginPath(); x.arc(cx, cy, 2.4, 0, 7); x.fill();
      }
    });
  });
}

/* article header art — layered sines */
function initArtCard() {
  const canvas = document.querySelector('.art-card-art canvas');
  if (!canvas) return;
  const rng = mulberry32(4242);
  const layers = Array.from({ length: 3 }, (_, i) => ({ f: 1.5 + rng() * 2.5, ph: rng() * 6, amp: 0.14 + rng() * 0.12, sp: 0.3 + i * 0.2 }));
  addDrawer(canvas.parentElement, canvas, (d, t) => {
    const { ctx: x, w, h } = d;
    x.clearRect(0, 0, w, h);
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(204, 222, 255, 0.5)'); g.addColorStop(1, 'rgba(241, 246, 255, 0.2)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    layers.forEach((L, li) => {
      x.beginPath();
      for (let px = 0; px <= w; px += 3) {
        const u = px / w;
        const py = h * 0.55 + Math.sin(u * Math.PI * 2 * L.f + L.ph + t * L.sp) * h * L.amp
          + Math.sin(u * Math.PI * 2 * L.f * 2.7 + t * L.sp * 1.6) * h * L.amp * 0.3;
        px === 0 ? x.moveTo(px, py) : x.lineTo(px, py);
      }
      x.strokeStyle = `rgba(${36 + li * 10}, ${83 + li * 24}, 214, ${0.5 - li * 0.13})`;
      x.lineWidth = 1.2;
      x.stroke();
    });
    const tp = (t * 0.1) % 1;
    const L0 = layers[0];
    const tyv = d.h * 0.55 + Math.sin(tp * Math.PI * 2 * L0.f + L0.ph + t * L0.sp) * d.h * L0.amp
      + Math.sin(tp * Math.PI * 2 * L0.f * 2.7 + t * L0.sp * 1.6) * d.h * L0.amp * 0.3;
    x.fillStyle = BLUE_NUM; x.beginPath(); x.arc(tp * w, tyv, 2.2, 0, 7); x.fill();
  }, { half: true });
}

/* repurpose flow */
function initFlow() {
  const canvas = document.getElementById('flow-canvas');
  if (!canvas) return;
  const CH = ['Video', 'Articles', 'Email', 'Social', 'Automation'];
  addDrawer(canvas.parentElement, canvas, (d, t) => {
    const { ctx: x, w, h } = d;
    x.clearRect(0, 0, w, h);
    const sx = 78, sy = h / 2;
    const txx = w - 170;
    x.font = '600 11.5px "Space Grotesk", sans-serif';
    const srcEdge = sx + Math.max(30, x.measureText('Expertise').width / 2 + 13) + 3;
    // links
    CH.forEach((label, i) => {
      const tny = h * (0.14 + i * 0.18);
      x.strokeStyle = 'rgba(58, 83, 128, 0.42)';
      x.lineWidth = 2; x.lineCap = 'round';
      x.setLineDash([0.1, 9]); // round-dot chain, not chunky rectangles
      x.lineDashOffset = -t * 22;
      x.beginPath();
      x.moveTo(srcEdge, sy);
      x.bezierCurveTo(w * 0.42, sy, w * 0.5, tny, txx - 16, tny);
      x.stroke();
      x.setLineDash([]);
      const u = ((t * 0.16 + i * 0.2) % 1);
      const bx = lerp(srcEdge, txx - 16, u);
      const by = cubicY(srcEdge, sy, w * 0.42, sy, w * 0.5, tny, txx - 16, tny, u);
      x.fillStyle = `rgba(36, 83, 187, ${0.3 + 0.6 * Math.sin(u * Math.PI)})`;
      x.beginPath(); x.arc(bx, by, 2, 0, 7); x.fill();
      // ray terminal dot at the path end — the connection reads end-to-end (03b vocabulary)
      const tg2 = x.createRadialGradient(txx - 16, tny, 0, txx - 16, tny, 5);
      tg2.addColorStop(0, 'rgba(36, 89, 214, 0.9)');
      tg2.addColorStop(0.5, 'rgba(46, 107, 246, 0.5)');
      tg2.addColorStop(1, 'rgba(80, 130, 255, 0)');
      x.fillStyle = tg2;
      x.beginPath(); x.arc(txx - 16, tny, 5, 0, 7); x.fill();
      // target node
      x.strokeStyle = 'rgba(44, 65, 104, 0.5)'; x.lineWidth = 1;
      x.beginPath(); x.arc(txx, tny, 11, 0, 7);
      x.fillStyle = SURFACE; x.fill(); x.stroke();
      x.fillStyle = BLUE_NUM;
      x.font = '600 9px "Space Grotesk", sans-serif';
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(String(i + 1).padStart(2, '0'), txx, tny + 0.5);
      x.fillStyle = TEXT;
      x.font = '500 12.5px "Space Grotesk", sans-serif';
      x.textAlign = 'left';
      x.fillText(label, txx + 22, tny + 0.5);
    });
    // source node — radius fitted to the label so glyphs never touch the ring
    x.font = '600 11.5px "Space Grotesk", sans-serif';
    const srcR = Math.max(30, x.measureText('Expertise').width / 2 + 13);
    x.strokeStyle = BLUE_CORE; x.lineWidth = 1.4;
    x.beginPath(); x.arc(sx, sy, srcR + Math.sin(t * 2) * 1.2, 0, 7);
    x.fillStyle = SURFACE; x.fill(); x.stroke();
    x.strokeStyle = 'rgba(46, 107, 246, 0.25)';
    x.beginPath(); x.arc(sx, sy, srcR + 10 + Math.sin(t * 2 + 1) * 2, 0, 7); x.stroke();
    x.fillStyle = TEXT;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('Expertise', sx, sy + 0.5);
  });
}

/* triangle — three sides */
function initTriangle() {
  const canvas = document.getElementById('tri-canvas');
  if (!canvas) return;
  addDrawer(canvas.parentElement, canvas, (d, t) => {
    const { ctx: x, w, h } = d;
    x.clearRect(0, 0, w, h);
    const nodes = [
      { x: w / 2, y: 76, label: 'LaserWith' },
      { x: 96, y: h - 66, label: 'Fotona' },
      { x: w - 96, y: h - 66, label: 'Practice' }
    ];
    // edges with flowing dashes both directions
    for (let i = 0; i < 3; i++) {
      const a = nodes[i], b = nodes[(i + 1) % 3];
      x.strokeStyle = 'rgba(58, 83, 128, 0.45)';
      x.lineWidth = 2; x.lineCap = 'round';
      x.setLineDash([0.1, 8]);
      x.lineDashOffset = -t * 26;
      x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.stroke();
      x.setLineDash([]);
      for (const dir of [1, -1]) {
        const u = ((t * 0.22 * dir + i * 0.33) % 1 + 1) % 1;
        const px = lerp(a.x, b.x, u), py = lerp(a.y, b.y, u);
        x.fillStyle = 'rgba(36, 83, 187, 0.85)';
        x.beginPath(); x.arc(px, py, 2.2, 0, 7); x.fill();
      }
    }
    nodes.forEach((n, i) => {
      x.strokeStyle = 'rgba(44, 65, 104, 0.5)'; x.lineWidth = 1.2;
      x.beginPath(); x.arc(n.x, n.y, 30, 0, 7);
      x.fillStyle = SURFACE; x.fill(); x.stroke();
      x.strokeStyle = 'rgba(46, 107, 246, 0.22)';
      x.beginPath(); x.arc(n.x, n.y, 38 + Math.sin(t * 2 + i * 2) * 2, 0, 7); x.stroke();
      x.fillStyle = BLUE_NUM;
      x.font = '600 12px "Space Grotesk", sans-serif';
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText('0' + (i + 1), n.x, n.y + 0.5);
      x.fillStyle = TEXT;
      x.font = '600 15px "Space Grotesk", sans-serif';
      x.fillText(n.label, n.x, n.y + (n.y < h / 2 ? -54 : 56));
    });
  });
}

/* orbit — six growth signals */
const FOUNDATIONS = ['Clarity', 'Trust', 'Reach', 'Demand', 'Signal', 'Growth'];
function initOrbit() {
  const canvas = document.getElementById('orbit-canvas');
  if (!canvas) return;
  const state = { enter: 0, mx: -1, my: -1 };
  canvas.addEventListener('pointermove', e => {
    const r = canvas.getBoundingClientRect();
    state.mx = (e.clientX - r.left) / r.width;
    state.my = (e.clientY - r.top) / r.height;
  });
  canvas.addEventListener('pointerleave', () => { state.mx = -1; });
  const wrapEl = canvas.parentElement;
  addDrawer(wrapEl, canvas, (d, t) => {
    const { ctx: x, w, h } = d;
    const s = d.state;
    if (wrapEl.classList.contains('on') && s.enter < 1) s.enter = Math.min(1, s.enter + 0.011);
    x.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2;
    const R = Math.min(w, h) * 0.395;
    const nr = Math.min(w, h) * 0.062;
    // inner dotted rings — the deck's concentric-ring system around the core glyph
    x.strokeStyle = 'rgba(58, 83, 128, 0.32)'; x.lineWidth = 1;
    x.setLineDash([1, 8]);
    for (const rr of [0.42, 0.62, 0.8]) { x.beginPath(); x.arc(cx, cy, R * rr, 0, 7); x.stroke(); }
    // orbit ring
    x.strokeStyle = 'rgba(58, 83, 128, 0.3)';
    x.setLineDash([1, 6]);
    x.beginPath(); x.arc(cx, cy, R, 0, 7); x.stroke();
    x.setLineDash([]);
    // axes cross (faint)
    x.strokeStyle = 'rgba(58, 83, 128, 0.1)';
    x.beginPath(); x.moveTo(cx, cy - R * 1.12); x.lineTo(cx, cy + R * 1.12); x.stroke();
    x.beginPath(); x.moveTo(cx - R * 1.12, cy); x.lineTo(cx + R * 1.12, cy); x.stroke();
    // comets
    for (const dir of [1, -1]) {
      const ang = t * 0.32 * dir + (dir > 0 ? 0 : 2.2);
      for (let k = 0; k < 9; k++) {
        const a2 = ang - dir * k * 0.02;
        x.fillStyle = `rgba(36, 83, 187, ${(0.75 - k * 0.08) * s.enter})`;
        x.beginPath(); x.arc(cx + Math.cos(a2) * R, cy + Math.sin(a2) * R, 2.4 - k * 0.2, 0, 7); x.fill();
      }
    }
    // center starburst — cobalt arms, blue halos and a deep-blue core on white
    const flare = 0.85 + 0.15 * Math.sin(t * 1.7);
    x.save(); x.translate(cx, cy);
    x.globalCompositeOperation = 'source-over';
    const arm = R * 0.3;
    x.lineCap = 'round';
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3;
      const ex = Math.sin(a) * arm, ey = -Math.cos(a) * arm;
      // soft glow underlay
      x.strokeStyle = `rgba(70, 120, 255, ${0.3 * s.enter})`;
      x.lineWidth = Math.max(4, R * 0.03);
      x.beginPath(); x.moveTo(0, 0); x.lineTo(ex, ey); x.stroke();
      // gradient core stroke: deep blue at center → cobalt at tip, tapered via two passes
      const lg = x.createLinearGradient(0, 0, ex, ey);
      lg.addColorStop(0, `rgba(22, 53, 127, ${0.95 * s.enter})`);
      lg.addColorStop(1, `rgba(46, 107, 246, ${0.85 * s.enter})`);
      x.strokeStyle = lg;
      x.lineWidth = Math.max(1.6, R * 0.013);
      x.beginPath(); x.moveTo(0, 0); x.lineTo(ex, ey); x.stroke();
      // terminal: bright core + blue halo
      const tg = x.createRadialGradient(ex, ey, 0, ex, ey, R * 0.036);
      tg.addColorStop(0, `rgba(22, 53, 127, ${0.95 * s.enter})`);
      tg.addColorStop(0.4, `rgba(46, 107, 246, ${0.6 * s.enter})`);
      tg.addColorStop(1, 'rgba(60, 110, 255, 0)');
      x.fillStyle = tg;
      x.beginPath(); x.arc(ex, ey, R * 0.036, 0, 7); x.fill();
    }
    // two-layer core: deep-blue center + wide blue bloom + horizontal lens streak
    const bloom = x.createRadialGradient(0, 0, 0, 0, 0, R * 0.2 * flare);
    bloom.addColorStop(0, `rgba(46, 107, 246, ${0.55 * s.enter})`);
    bloom.addColorStop(1, 'rgba(46, 107, 246, 0)');
    x.fillStyle = bloom;
    x.beginPath(); x.arc(0, 0, R * 0.2 * flare, 0, 7); x.fill();
    const hot = x.createRadialGradient(0, 0, 0, 0, 0, R * 0.055 * flare);
    hot.addColorStop(0, `rgba(22, 53, 127, ${0.98 * s.enter})`);
    hot.addColorStop(0.55, `rgba(36, 89, 214, ${0.75 * s.enter})`);
    hot.addColorStop(1, 'rgba(120, 160, 255, 0)');
    x.fillStyle = hot;
    x.beginPath(); x.arc(0, 0, R * 0.055 * flare, 0, 7); x.fill();
    x.save(); x.scale(1, 0.06);
    const streak = x.createRadialGradient(0, 0, 0, 0, 0, R * 0.34);
    streak.addColorStop(0, `rgba(46, 107, 246, ${0.5 * s.enter})`);
    streak.addColorStop(1, 'rgba(90, 140, 255, 0)');
    x.fillStyle = streak;
    x.beginPath(); x.arc(0, 0, R * 0.34, 0, 7); x.fill();
    x.restore();
    x.globalCompositeOperation = 'source-over';
    x.restore();
    // nodes
    let hovIdx = -1, hovDist = 1e9;
    if (s.mx >= 0) {
      FOUNDATIONS.forEach((f, i) => {
        const ang = (-90 + (i + 0.5) * (360 / FOUNDATIONS.length)) * Math.PI / 180;
        const nx = cx + Math.cos(ang) * R, ny = cy + Math.sin(ang) * R;
        const dd = Math.hypot(s.mx * w - nx, s.my * h - ny);
        if (dd < hovDist) { hovDist = dd; hovIdx = i; }
      });
      if (hovDist > nr * 2.2) hovIdx = -1;
    }
    FOUNDATIONS.forEach((f, i) => {
      const ent = clamp(s.enter * 14 - i * 0.9, 0, 1);
      if (ent <= 0) return;
      const ang = (-90 + (i + 0.5) * (360 / FOUNDATIONS.length)) * Math.PI / 180;
      const nx = cx + Math.cos(ang) * R, ny = cy + Math.sin(ang) * R;
      const hov = i === hovIdx;
      const rr = nr * (0.7 + 0.3 * ent) * (hov ? 1.08 : 1);
      x.fillStyle = SURFACE;
      x.strokeStyle = hov ? BLUE_CORE : `rgba(44, 65, 104, ${0.5 * ent})`;
      x.lineWidth = hov ? 1.6 : 1;
      if (hov) { x.shadowColor = 'rgba(80, 130, 255, 0.8)'; x.shadowBlur = 18; }
      x.beginPath(); x.arc(nx, ny, rr, 0, 7); x.fill(); x.stroke();
      x.shadowBlur = 0;
      x.fillStyle = hov ? BLUE_CORE : `rgba(36, 83, 187, ${0.92 * ent})`;
      x.font = `600 ${Math.round(nr * 0.3)}px "Space Grotesk", sans-serif`;
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(String(i + 1), nx, ny - nr * 0.24);
      x.fillStyle = `rgba(16, 27, 48, ${(hov ? 1 : 0.94) * ent})`;
      x.font = `500 ${Math.round(nr * 0.24)}px "Space Grotesk", sans-serif`;
      x.fillText(f, nx, ny + nr * 0.26);
    });
  }, { state });
}

/* ═══════════ preloader ═══════════ */
const LOADER_MIN_MS = 800;
const LOADER_MAX_MS = 1800;
const pl = { strips: {}, t0: performance.now(), done: false, shown: 0 };
function initPreloader() {
  document.querySelectorAll('.pp-strip').forEach(strip => {
    const chars = strip.textContent;
    strip.textContent = '';
    [...chars].forEach(ch => { const sp2 = document.createElement('span'); sp2.textContent = ch; strip.appendChild(sp2); });
    pl.strips[strip.dataset.d] = strip;
  });
}
let fontsReady = false;
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { fontsReady = true; });
else fontsReady = true;
function updatePreloader(now) {
  if (pl.done) return;
  const elapsed = now - pl.t0;
  const worldReady = world.ready;
  // The hero is useful as soon as its WebGL scene is ready. Font loading must
  // never hold the first screen hostage; the timeout also covers a WebGL fault.
  const canExit = elapsed >= LOADER_MIN_MS && (worldReady || elapsed >= LOADER_MAX_MS);
  const timeP = easeIO(clamp(elapsed / LOADER_MIN_MS, 0, 1));
  const resourceP = worldReady ? (fontsReady ? 1 : 0.92) : 0.65;
  const v = Math.round((canExit ? 1 : Math.min(timeP, resourceP)) * 100);
  const shown = Math.max(pl.shown, v);
  pl.shown = shown;
  const digs = { h: shown >= 100 ? 1 : 0, t: Math.floor(shown / 10) % 10, o: shown % 10 };
  for (const k in digs) if (pl.strips[k]) pl.strips[k].style.transform = `translateY(${-digs[k] * 1.25}em)`;
  const fill = document.getElementById('pl-bar-fill');
  if (fill) fill.style.transform = `scaleX(${shown / 100})`;
  if (canExit) {
    pl.done = true;
    // Have the entire above-the-fold experience rendered before the veil moves.
    // Subsequent sections retain their scroll-triggered motion.
    document.documentElement.classList.add('hero-ready');
    document.querySelectorAll('#hero [data-rv], #hero [data-split]').forEach(el => el.classList.add('on'));
    preloader.classList.add('done');
    revealActive = true;
    world.sweepStart = now / 1000;
    setTimeout(() => { preloader.style.display = 'none'; }, 700);
  }
}

/* ═══════════ reveal driver ═══════════ */
function updateReveals() {
  if (!revealActive) return;
  for (let i = reveals.length - 1; i >= 0; i--) {
    const r = reveals[i];
    if (r.top < current + vh * 0.88) {
      r.el.classList.add('on');
      if (r.el.classList.contains('cards')) cardEntrance(r.el);
      reveals.splice(i, 1);
    }
  }
  // chips + cards containers
  const chips = document.querySelector('.chips');
  if (chips && !chips.classList.contains('on') && pageTopCached(chips) < current + vh * 0.85) chips.classList.add('on');
}
const topCache = new WeakMap();
function pageTopCached(el) {
  if (!topCache.has(el)) topCache.set(el, pageTop(el));
  return topCache.get(el);
}
let cardsRevealed = false;
function maybeCards() {
  if (cardsRevealed) return;
  const grid = document.getElementById('front-cards');
  if (!grid) { cardsRevealed = true; return; }
  if (pageTopCached(grid) < current + vh * 0.85) {
    cardsRevealed = true;
    [...grid.children].forEach((card, i) => {
      card.classList.add('on');
      if (!RM) card.animate(
        [{ opacity: 0, transform: 'translateY(64px) rotate(0.8deg)' }, { opacity: 1, transform: 'none' }],
        { duration: 1150, delay: i * 130, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' }
      );
    });
  }
}
function cardEntrance() {}

/* ═══════════ cursor + magnetics ═══════════ */
const cursor = { el: null, dot: null, ring: null, x: 0, y: 0, dx: 0, dy: 0, rx: 0, ry: 0 };
function initCursor() {
  cursor.el = document.getElementById('cursor');
  cursor.dot = cursor.el.querySelector('.c-dot');
  cursor.ring = cursor.el.querySelector('.c-ring');
  addEventListener('pointermove', e => {
    cursor.x = e.clientX; cursor.y = e.clientY;
    if (!mouse.seen) { mouse.seen = true; cursor.dx = cursor.rx = e.clientX; cursor.dy = cursor.ry = e.clientY; cursor.el.style.opacity = 1; }
    mouse.x = (e.clientX / vw) * 2 - 1;
    mouse.y = -(e.clientY / vh) * 2 + 1;
  }, { passive: true });
  document.addEventListener('pointerover', e => {
    cursor.el.classList.toggle('is-hover', !!e.target.closest('a, button, .chip, [data-mag]'));
  });
}
function updateCursor() {
  if (!mouse.seen) return;
  cursor.dx = lerp(cursor.dx, cursor.x, 0.4);
  cursor.dy = lerp(cursor.dy, cursor.y, 0.4);
  cursor.rx = lerp(cursor.rx, cursor.x, 0.16);
  cursor.ry = lerp(cursor.ry, cursor.y, 0.16);
  cursor.dot.style.transform = `translate(${cursor.dx}px, ${cursor.dy}px)`;
  cursor.ring.style.transform = `translate(${cursor.rx}px, ${cursor.ry}px)`;
}
function initMagnetics() {
  if (TOUCH || RM) return;
  document.querySelectorAll('[data-mag]').forEach(el => {
    el.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect();
      const dx = (e.clientX - r.left - r.width / 2) * 0.3;
      const dy = (e.clientY - r.top - r.height / 2) * 0.3;
      el.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    });
    el.addEventListener('pointerleave', () => { el.style.transform = ''; });
  });
}

/* ═══════════ HUD / zones ═══════════ */
function updateHUD() {
  const y = current + vh * 0.45;
  let z = null;
  for (const name in zones) { const zz = zones[name]; if (zz.top <= y) { if (!z || zz.top > z.top) z = zz; } }
  if (z && hudNum.textContent !== z.num) hudNum.textContent = z.num;
  hdProgress.style.transform = `scaleX(${maxScroll ? (current / maxScroll).toFixed(4) : 0})`;
}

/* ═══════════ world update ═══════════ */
function bandCovers() {
  const b = zones.backend;
  if (!b) return false;
  return b.top <= current + 2 && b.bottom >= current + vh - 2;
}
function updateWorld(t, dt) {
  if (!world.renderer || !world.cloud) return;
  const u = world.uni;
  u.uTime.value = t;
  const zF = zones.front, zR = zones.result, zH = zones.hero;
  if (zF && zH) u.uMB.value = sstep(zH.top + vh * 0.25, zF.top + vh * 0.45, current);
  if (zR) u.uMR.value = sstep(zR.top - vh * 1.05, zR.top - vh * 0.2, current);
  // mouse in world coords
  const v = new THREE.Vector3(mouse.x, mouse.y, 0.5).unproject(world.cam);
  const dir = v.sub(world.cam.position).normalize();
  const tt = -world.cam.position.z / dir.z;
  mouse.wx = world.cam.position.x + dir.x * tt;
  mouse.wy = world.cam.position.y + dir.y * tt;
  u.uMouse.value.set(mouse.wx, mouse.wy);
  // text-guard box: dim particles behind whichever chapter head is on screen
  if (frameCount % 3 === 0) {
    if (!world.guardEls) world.guardEls = [...document.querySelectorAll('#front .ch-head, #insights .ch-head')];
    let set = false;
    for (const g of world.guardEls) {
      const r = g.getBoundingClientRect();
      if (r.bottom > 40 && r.top < vh * 0.95) {
        u.uBox.value.set(
          (r.left / vw) * 2 - 1,
          1 - (r.bottom / vh) * 2,
          (r.right / vw) * 2 - 1,
          1 - (r.top / vh) * 2
        );
        set = true; break;
      }
    }
    if (!set) u.uBox.value.set(2, 2, 2, 2);
  }
  const spd = Math.hypot(mouse.x - mouse.px, mouse.y - mouse.py);
  mouse.px = mouse.x; mouse.py = mouse.y;
  mouse.str = lerp(mouse.str, Math.min(spd * 26, 1.7), 0.07);
  u.uMStr.value = mouse.str;
  // opacity: fade in after preloader; dim inside set piece
  let op = pl.done ? 1 : 0;
  if (sp.active) op *= 1 - 0.6 * sstep(0.12, 0.4, sp.p);
  const zFt = zones.footer;
  if (zFt) op *= 1 - 0.72 * sstep(zFt.top - vh * 0.9, zFt.top - vh * 0.1, current);
  u.uOp.value = lerp(u.uOp.value, op, 0.05);
  // beam
  if (world.beamUni) {
    const bu = world.beamUni;
    bu.uTime.value = t;
    // headline right edge → beam-plane UV (beam z=-3, plane width 64)
    const titleEl = document.getElementById('hero-title');
    if (titleEl && frameCount % 30 === 0) {
      const r = titleEl.getBoundingClientRect();
      const ndc = (r.right / vw) * 2 - 1;
      const dist = world.cam.position.z + 3;
      const halfW = Math.tan(world.cam.fov * Math.PI / 360) * dist * world.cam.aspect;
      bu.uMaskX.value = 0.5 + (ndc * halfW) / 64 + 0.012;
    }
    const since = t - world.sweepStart;
    const cyc = since % 9;
    bu.uSweep.value = cyc < 2.4 ? -0.2 + 1.4 * easeIO(cyc / 2.4) : 2;
    const heroP = zH ? 1 - sstep(zH.top, zH.top + vh * 1.1, current) : 1;
    bu.uOp.value = (pl.done ? 1 : 0) * (0.25 + 0.75 * heroP) * (world.cloud ? 1 : 0);
    world.beam.visible = bu.uOp.value > 0.005 && u.uMR.value < 0.95;
  }
  // camera
  const p = maxScroll ? current / maxScroll : 0;
  const baseZ = vw < 760 ? 31.5 : 26; // narrow screens: pull back so the mark clears the copy column
  world.cam.position.z = baseZ - 5.5 * p;
  world.cam.position.x = lerp(world.cam.position.x, mouse.x * 1.3, 0.04);
  world.cam.position.y = lerp(world.cam.position.y, -mouse.y * 0.9 + Math.sin(t * 0.24) * 0.35, 0.04);
  world.cam.lookAt(0, 0, 0);
  if (!bandCovers()) world.renderer.render(world.scene, world.cam);
  void dt;
}

/* ═══════════ 2D drawers update ═══════════ */
function updateDrawers(t) {
  for (const d of drawers) {
    const relTop = d.top - current;
    if (relTop > vh * 1.3 || relTop + d.height < -vh * 0.3) continue;
    if (d.half && frameCount % 2 === 1) continue;
    d.draw(t);
  }
}

/* ═══════════ ghost parallax ═══════════ */
function updateGhosts() {
  for (const g of ghostEls) {
    const rel = current - g.secTop;
    g.el.style.transform = `translateY(${(rel * -0.12).toFixed(1)}px)`;
  }
}

/* ═══════════ master loop ═══════════ */
function loop(now) {
  requestAnimationFrame(loop);
  const t = RM ? 2.5 : now / 1000;
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  frameCount++;
  if (RM) {
    current = target = scrollY;
  } else {
    const prev = current;
    current += (target - current) * 0.06;
    if (Math.abs(target - current) < 0.05) current = target;
    vel = current - prev;
    const skewT = clamp(vel * 0.018, -3.5, 3.5);
    skew = lerp(skew, skewT, 0.12);
    wrap.style.transform = `translate3d(0, ${(-current).toFixed(2)}px, 0) skewY(${skew.toFixed(3)}deg)`;
  }
  updatePreloader(now);
  updateReveals();
  maybeCards();
  updateHUD();
  updateGhosts();
  // approach-triggered chunked build (no idle prebuild: keeps the LH trace clean)
  if (!sp.built && !sp.building && sp.section && current > sp.top - vh * 2.6) buildSetPieceGL(true);
  updateSetPiece(t);
  updateWorld(t, dt);
  updateDrawers(t);
  if (!RM && !TOUCH) updateCursor();
}

/* ═══════════ boot ═══════════ */
function boot() {
  initSetPiece();
  initPreloader();
  if (RM) {
    document.body.classList.add('rm-native');
    revealActive = true;
    pl.done = true;
    document.querySelectorAll('[data-rv], [data-split], .chips').forEach(el => el.classList.add('on'));
    cardsRevealed = true;
    document.querySelectorAll('#front-cards .card').forEach(c => c.classList.add('on'));
  } else {
    initScroll();
    initCursor();
    initMagnetics();
  }
  buildWorld();
  measure();
  // idle-defer below-the-fold constructors
  const idle = cb => ('requestIdleCallback' in window) ? requestIdleCallback(cb, { timeout: 2600 }) : setTimeout(cb, 700);
  idle(() => initCardArts());
  idle(() => { initArtCard(); initFlow(); initRowArts(); });
  idle(() => { initTriangle(); initOrbit(); });
  idle(() => measure()); // re-measure after all idle registrations (drawer tops)
  setTimeout(measure, 350);
  addEventListener('load', () => setTimeout(measure, 120));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => setTimeout(measure, 60));
  let rto;
  addEventListener('resize', () => {
    clearTimeout(rto);
    rto = setTimeout(() => {
      vw = innerWidth; vh = innerHeight;
      if (world.renderer) {
        world.renderer.setSize(vw, vh, false);
        world.cam.aspect = vw / vh;
        world.cam.updateProjectionMatrix();
      }
      measure();
    }, 160);
  });
  requestAnimationFrame(loop);
}
boot();
