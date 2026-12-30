// 3D layer for the portfolio. Every scene mirrors a plain HTML demo on the page:
// the HTML stays the source of truth (keyboard, screen readers, no-WebGL), and
// the scene listens for its `demo:*` events. Scenes load when scrolled near,
// pause off screen or in a hidden tab, and stop moving under reduced motion.
import * as THREE from 'three';

window.__gl3 = true;
const D = window.__demo || (window.__demo = {});
const rm = matchMedia('(prefers-reduced-motion: reduce)');
const dark = matchMedia('(prefers-color-scheme: dark)');
let still = rm.matches;
const stages = [];
rm.addEventListener('change', e => { still = e.matches; stages.forEach(s => s.dirty = true); });

// Eases toward a target, or jumps straight there under reduced motion.
const damp = (a, b, k, dt) => still ? b : THREE.MathUtils.damp(a, b, k, dt);
// Resolves any CSS colour (var(), light-dark()) as the element sees it.
const css = (el, value) => {
  const p = document.createElement('i');
  p.style.cssText = 'position:absolute;visibility:hidden;color:' + value;
  el.append(p);
  const c = getComputedStyle(p).color;
  p.remove();
  return new THREE.Color(c);
};
const usd = n => '$' + Math.round(n).toLocaleString('en-US');

class Stage {
  constructor(host, label, fov = 35) {
    this.host = host;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.domElement.setAttribute('role', 'img');
    r.domElement.setAttribute('aria-label', label);
    this.lbl = document.createElement('div');
    this.lbl.className = 'lbls';
    this.lbl.setAttribute('aria-hidden', 'true');
    host.append(r.domElement, this.lbl);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 200);
    this.t = 0; this.last = 0; this.dirty = true; this.on = false; this.sp = null;
    this.labels = []; this.picks = []; this.hover = null;
    this.ptr = new THREE.Vector2(); this.ps = new THREE.Vector2();
    this.ray = new THREE.Raycaster();
    new ResizeObserver(() => this.resize()).observe(host);
    new IntersectionObserver(e => { this.on = e.at(-1).isIntersecting; this.loop(); }, { rootMargin: '80px' }).observe(host);
    document.addEventListener('visibilitychange', () => this.loop());
    host.addEventListener('pointermove', e => {
      this.ptr.copy(this.ndc(e));
      this.setHover(this.pick(e));
    });
    host.addEventListener('pointerleave', () => { this.ptr.set(0, 0); this.setHover(null); });
    host.addEventListener('click', e => { const o = this.pick(e); if (o) o.userData.onPick(); });
    stages.push(this);
  }
  ndc(e) {
    const b = this.host.getBoundingClientRect();
    return new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
  }
  pick(e) {
    if (!this.picks.length) return null;
    this.ray.setFromCamera(this.ndc(e), this.camera);
    let o = this.ray.intersectObjects(this.picks, true)[0]?.object;
    while (o && !o.userData.onPick) o = o.parent;
    return o || null;
  }
  setHover(o) {
    if (o === this.hover) return;
    this.hover = o;
    this.host.style.cursor = o ? 'pointer' : '';
    this.dirty = true;
  }
  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.w = w; this.h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.onResize?.(w, h);
    this.camera.updateProjectionMatrix();
    this.dirty = true;
    if (!this.on) this.draw();
  }
  loop() {
    this.last = 0;
    this.renderer.setAnimationLoop(this.on && !document.hidden ? t => this.frame(t) : null);
  }
  frame(time) {
    const dt = this.last ? Math.min((time - this.last) / 1000, 0.05) : 0.016;
    this.last = time;
    if (!still) this.t += dt;
    this.ps.x = damp(this.ps.x, this.ptr.x, 3, dt);
    this.ps.y = damp(this.ps.y, this.ptr.y, 3, dt);
    // Scroll progress of the scene through the viewport: 0 as it enters at the bottom, 1 as it leaves at the top.
    const b = this.host.getBoundingClientRect(), vh = innerHeight;
    const sp = THREE.MathUtils.clamp((vh - b.top) / (vh + b.height), 0, 1);
    this.sp = this.sp === null ? sp : damp(this.sp, sp, 6, dt);
    const moving = this.update(dt);
    if (!still || moving || this.dirty) this.draw();
  }
  draw() {
    this.renderer.render(this.scene, this.camera);
    this.place();
    this.dirty = false;
  }
  // HTML labels that follow 3D points: crisp text, no font textures.
  label(html, obj, off = new THREE.Vector3(), cls = '') {
    const el = document.createElement('span');
    el.className = 'lb' + (cls ? ' lb-' + cls : '');
    el.innerHTML = html;
    this.lbl.append(el);
    const L = { el, obj, off };
    this.labels.push(L);
    return L;
  }
  place() {
    const v = new THREE.Vector3();
    for (const L of this.labels) {
      L.obj.getWorldPosition(v).add(L.off).project(this.camera);
      // Keep the label inside the scene so text never runs off a narrow screen.
      const half = L.el.offsetWidth / 2, x = Math.min(Math.max((v.x + 1) / 2 * this.w, half + 4), this.w - half - 4);
      L.el.style.transform = `translate(${x}px,${(1 - v.y) / 2 * this.h}px) translate(-50%,-100%)`;
      L.el.style.visibility = v.z > 1 ? 'hidden' : '';
    }
  }
  lights(sky = '#ffffff', ground = '#335553', key = 2.4) {
    this.scene.add(new THREE.HemisphereLight(sky, ground, 1.5));
    const d = new THREE.DirectionalLight('#ffffff', key);
    d.position.set(4, 10, 6);
    this.scene.add(d);
  }
}

// Scroll-driven values; under reduced motion everything sits at its resting state.
const sk = s => still ? 0.5 : s.sp ?? 0.5;
const rise = (s, a, b) => still ? 1 : THREE.MathUtils.smoothstep(s.sp ?? 1, a, b);

const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.1, ...extra });
const listen = (k, fn) => { addEventListener('demo:' + k, e => fn(e.detail)); if (D[k]) fn(D[k]); };

// ---------- Hero: the systems William built, as a living service map ----------
function hero(host) {
  const s = new Stage(host, 'A 3D map of the systems William built, linked like services, with data moving between them', 40);
  const { scene, camera } = s;
  s.lights('#cdeee9', '#0b1112', 1.6);
  const acc = new THREE.Color('#7cc8c0'), warm = new THREE.Color('#ffc2ae');
  const g = new THREE.Group();
  scene.add(g);

  // [name, x, y, z, link]: entries with a link are projects; the rest is the stack under them.
  const N = [
    ['Truck ETA engine', -3.4, 2.6, 0.5, '#eta'], ['Bid leveling agent', 3.4, 2.4, -1, '#work'],
    ['Shift engine', -3.6, -2.6, 1, '#shifts'], ['LLM usage tracking', 3, -2.7, 1.2, '#usage'],
    ['Quazar', 0.2, 0.1, 2.6, '#quazar'],
    ['PostgreSQL', -0.2, -5, -1.5], ['Redis', 6, -0.6, -3], ['Sidekiq', -6.4, 0.2, -2.2], ['Go', -0.6, 5.2, -2.6],
    ['Rails', -6.2, 4.6, -4], ['Python', 6.4, 4, -3.6], ['AWS', 2.8, 5.8, -5], ['GPS', -2.2, 0.8, -4.6], ['LLMs', 5.6, -4.6, -2.4],
    ['TypeScript', -0.8, -2.5, 3.4]];
  // Only real links: each project to the tools it was built with. Quazar is a side project, so it links to its own stack.
  const E = [[0, 9], [0, 12], [1, 10], [1, 13], [1, 9], [2, 9], [2, 5], [2, 7], [3, 13], [3, 5],
    [4, 14], [4, 13], [7, 6], [8, 5], [11, 5], [11, 8], [11, 10]];

  const major = new THREE.IcosahedronGeometry(0.85, 0), shell = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.35, 0));
  const minor = new THREE.SphereGeometry(0.3, 18, 12);
  const nodes = N.map(([name, x, y, z, href], i) => {
    const n = new THREE.Group();
    n.position.set(x, y, z);
    n.userData.base = n.position.clone();
    n.userData.phase = i * 1.7;
    if (href) {
      const core = new THREE.Mesh(major, std(acc, { emissive: acc, emissiveIntensity: 0.45, flatShading: true, metalness: 0.3, roughness: 0.35 }));
      const wire = new THREE.LineSegments(shell, new THREE.LineBasicMaterial({ color: acc, transparent: true, opacity: 0.35 }));
      n.add(core, wire);
      n.userData.wire = wire;
      n.userData.onPick = () => { location.hash = href; };
      s.picks.push(n);
      n.userData.lb = s.label(`${name} <b aria-hidden="true">\u2192</b>`, n, new THREE.Vector3(0, 1.5, 0), 'maj');
    } else {
      n.add(new THREE.Mesh(minor, std('#dfe9e7', { emissive: '#dfe9e7', emissiveIntensity: 0.15 })));
      s.label(name, n, new THREE.Vector3(0, 0.6, 0), 'min');
    }
    n.scale.setScalar(still ? 1 : 0.001);
    g.add(n);
    return n;
  });

  // Curved links with packets running along them.
  const curves = E.map(([a, b]) => {
    const A = nodes[a].position, B = nodes[b].position;
    const mid = A.clone().lerp(B, 0.5).add(new THREE.Vector3(0, 0, 1.4));
    return new THREE.QuadraticBezierCurve3(A.clone(), mid, B.clone());
  });
  const lineMats = curves.map((c, i) => {
    const m = new THREE.LineBasicMaterial({ color: acc, transparent: true, opacity: 0.3 });
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(c.getPoints(48)), m);
    l.userData.ends = E[i];
    g.add(l);
    return m;
  });
  const P = curves.length * 2;
  const pk = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: warm }), P);
  const packets = [...Array(P)].map((_, i) => ({ c: i % curves.length, t: Math.random(), sp: 0.12 + Math.random() * 0.18, dir: i < curves.length ? 1 : -1 }));
  g.add(pk);

  // Dust field for depth.
  const star = new Float32Array(1400 * 3);
  for (let i = 0; i < star.length; i += 3) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(14 + Math.random() * 26);
    star.set([v.x, v.y, v.z], i);
  }
  const dust = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(star, 3)),
    new THREE.PointsMaterial({ color: '#9fbcb8', size: 0.07, transparent: true, opacity: 0.55, depthWrite: false }));
  scene.add(dust);

  s.onResize = (w, h) => {
    const wide = w > 860 && w / h > 1.2;
    g.position.x = wide ? 5.2 : 0;
    camera.position.set(0, 0, wide ? 21 : w < 600 ? 23 : 25);
  };
  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  const t0 = performance.now();
  s.update = dt => {
    const born = (performance.now() - t0) / 1000;
    g.rotation.y = s.t * 0.06 + s.ps.x * 0.45;
    const out = still ? 0 : THREE.MathUtils.smoothstep(s.sp ?? 0, 0.55, 0.95);
    g.rotation.x = -s.ps.y * 0.22 + out * 0.5;
    g.position.z = -out * 9;
    dust.rotation.y = s.t * 0.01;
    nodes.forEach((n, i) => {
      const hov = s.hover === n;
      const grow = still ? 1 : THREE.MathUtils.smoothstep(born, i * 0.06, i * 0.06 + 0.6);
      const target = (hov ? 1.35 : 1) * grow;
      n.scale.setScalar(Math.max(0.001, damp(n.scale.x, target, 10, dt)));
      n.position.y = n.userData.base.y + (still ? 0 : Math.sin(s.t * 0.9 + n.userData.phase) * 0.12);
      n.rotation.y += still ? 0 : dt * (hov ? 1.6 : 0.35);
      n.userData.lb?.el.classList.toggle('lb-on', hov);
    });
    lineMats.forEach((mt, i) => {
      const lit = s.hover && E[i].includes(nodes.indexOf(s.hover));
      mt.opacity = damp(mt.opacity, lit ? 0.85 : 0.3, 8, dt);
    });
    packets.forEach((p, i) => {
      if (!still) p.t = (p.t + dt * p.sp) % 1;
      curves[p.c].getPoint(p.dir > 0 ? p.t : 1 - p.t, v);
      m.makeTranslation(v.x, v.y, v.z);
      pk.setMatrixAt(i, m);
    });
    pk.instanceMatrix.needsUpdate = true;
    return born < 2;
  };
}

// ---------- Truck ETA: a road, three stops and a GPS-tracked truck ----------
function eta(host) {
  const s = new Stage(host, '3D road with a truck and three stops. It follows the delay slider and GPS button below.', 32);
  const { scene, camera } = s;
  s.lights('#ffffff', '#0b3b38', 2.2);
  const late = new THREE.Color('#ffc2ae'), white = new THREE.Color('#ffffff');
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), std('#1b5a56', { roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2;
  const grid = new THREE.GridHelper(60, 60, '#ffffff', '#ffffff');
  grid.material.transparent = true; grid.material.opacity = 0.07; grid.position.y = 0.01;
  scene.add(ground, grid);

  const curve = new THREE.CatmullRomCurve3([[-11, 0, 2], [-6, 0, -0.8], [-1.5, 0, 1.6], [3, 0, -1.4], [7.5, 0, 0.8], [12, 0, -1.2]].map(p => new THREE.Vector3(...p)));
  const road = new THREE.Mesh(new THREE.TubeGeometry(curve, 240, 0.62, 10, false), std('#0c2f2d', { roughness: 0.8 }));
  road.scale.y = 0.05;
  const dash = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(300)), new THREE.LineDashedMaterial({ color: '#ffffff', dashSize: 0.32, gapSize: 0.32, transparent: true, opacity: 0.7 }));
  dash.computeLineDistances();
  dash.position.y = 0.06;
  scene.add(road, dash);

  const U = [0.47, 0.67, 0.88];
  const stops = U.map((u, i) => {
    const p = curve.getPointAt(u), n = new THREE.Group();
    n.position.copy(p).add(new THREE.Vector3(0, 0, 1.1));
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.6), std('#ffffff'));
    pole.position.y = 0.8;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 16), std('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.2 }));
    head.position.y = 1.7;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 40), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03;
    n.add(pole, head, ring);
    scene.add(n);
    return { n, head, ring, lb: s.label('', head, new THREE.Vector3(0, 0.55, 0), 'stop'), late: false };
  });

  // Truck, built along +z so lookAt points it down the road.
  const truck = new THREE.Group(), body = std('#ffffff', { transparent: true }), cabM = std('#9fe1d9', { transparent: true }), tyre = std('#13201f', { transparent: true });
  const trailer = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.66, 1.6), body);
  trailer.position.set(0, 0.55, -0.2);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.55, 0.55), cabM);
  cab.position.set(0, 0.5, 0.92);
  truck.add(trailer, cab);
  for (const [x, z] of [[-0.33, -0.7], [0.33, -0.7], [-0.33, 0.85], [0.33, 0.85]]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 16), tyre);
    w.rotation.z = Math.PI / 2; w.position.set(x, 0.17, z);
    truck.add(w);
  }
  scene.add(truck);
  const tl = s.label('', truck, new THREE.Vector3(0, 1.9, 0), 'truck');

  // GPS beam: rings rise from the truck while the signal is live.
  const beam = new THREE.Group();
  const rings = [0, 1, 2].map(i => {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.025, 8, 40), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true }));
    r.rotation.x = Math.PI / 2; r.userData.k = i / 3;
    beam.add(r);
    return r;
  });
  scene.add(beam);
  const ghost = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.85, 48), new THREE.MeshBasicMaterial({ color: late, transparent: true, side: THREE.DoubleSide }));
  ghost.rotation.x = -Math.PI / 2; ghost.position.y = 0.05;
  scene.add(ghost);

  let st = { d: 15, lost: false, late: [0, 0, 5], times: ['10:20', '12:55', '15:50'] }, u = null, sig = 1;
  listen('eta', x => { st = x; s.dirty = true;
    stops.forEach((p, i) => {
      p.late = x.late[i] > 0;
      p.lb.el.innerHTML = `<span>Stop ${i + 1}</span> <b>${x.times[i]}</b><em>${p.late ? x.late[i] + ' min late' : 'On time'}</em>`;
      p.lb.el.classList.toggle('lb-late', p.late);
    });
    tl.el.textContent = x.lost ? 'Last known: 9:40' : '';
  });

  s.onResize = (w, h) => {
    const near = w < 640;
    camera.position.set(near ? 1 : 1.5, near ? 15 : 10.5, near ? 17 : 15);
    camera.lookAt(1.8, 0, 0);
    camera.fov = near ? 44 : 34;
  };
  const p = new THREE.Vector3(), tg = new THREE.Vector3();
  s.update = dt => {
    const target = 0.33 - (st.d / 45) * 0.22;
    if (u === null || still) u = target;
    else if (!st.lost) u = damp(u, target, 4, dt);
    curve.getPointAt(u, p); curve.getTangentAt(u, tg);
    truck.position.copy(p);
    truck.position.y = still || st.lost ? 0 : Math.abs(Math.sin(s.t * 9)) * 0.03;
    truck.lookAt(p.clone().add(tg));
    sig = damp(sig, st.lost ? 0 : 1, 6, dt);
    const op = 0.35 + 0.65 * sig;
    [body, cabM, tyre].forEach(m => { m.opacity = op; m.depthWrite = op > 0.9; });
    beam.position.copy(p);
    rings.forEach(r => {
      const k = still ? r.userData.k : (r.userData.k + s.t * 0.45) % 1;
      r.position.y = 1.2 + k * 3.2;
      r.scale.setScalar(1 + k * 0.8);
      r.material.opacity = (1 - k) * 0.8 * sig;
    });
    ghost.position.x = p.x; ghost.position.z = p.z;
    const pulse = still ? 0.5 : (s.t * 1.2) % 1;
    ghost.scale.setScalar(1 + pulse * 0.8);
    ghost.material.opacity = (1 - sig) * (1 - pulse) * 0.9;
    stops.forEach((q, i) => {
      q.head.material.color.lerp(q.late ? late : white, still ? 1 : 0.15);
      q.head.material.emissive.copy(q.head.material.color);
      q.ring.material.color.copy(q.head.material.color);
      q.head.position.y = 1.7 + (q.late && !still ? Math.sin(s.t * 5 + i) * 0.1 : 0);
    });
    const k = sk(s) - 0.5, near = s.w < 640;
    camera.position.x = (near ? 1 : 1.5) + s.ps.x * 1.2 + k * 4;
    camera.position.y = (near ? 15 : 10.5) - k * 4;
    camera.lookAt(1.8 + k * 2, 0, 0);
    return false;
  };
}

// ---------- Bids: four quotes as towers, missing work stacked on top ----------
function bids(host, section) {
  const s = new Stage(host, '3D towers for the four bids. Suggested costs for missing work stack on top when the bids are levelled.', 30);
  const { scene, camera } = s;
  s.lights('#ffffff', '#8a9a98', 2);
  let C;
  const theme = () => { C = { ink: css(section, 'var(--ink)'), acc: css(section, 'var(--acc)'), bg: css(section, 'var(--bg)'), line: css(section, 'var(--line)') }; };
  theme();
  const plate = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.24, 3.4), std(C.bg));
  plate.position.y = -0.12;
  scene.add(plate);
  const unit = new THREE.BoxGeometry(1.5, 1, 1.5).translate(0, 0.5, 0), edges = new THREE.EdgesGeometry(unit);
  const towers = ['A', 'B', 'C', 'D'].map((id, i) => {
    const t = new THREE.Group();
    t.position.x = (i - 1.5) * 3;
    const base = new THREE.Mesh(unit, std(C.ink));
    const gap = new THREE.Mesh(unit, std(C.acc, { transparent: true, opacity: 0 }));
    const gapE = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: C.acc, transparent: true, opacity: 0 }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.42, 48), new THREE.MeshBasicMaterial({ color: C.acc, transparent: true, opacity: 0, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02;
    const top = new THREE.Object3D();
    gap.add(gapE);
    t.add(base, gap, ring, top);
    t.userData.onPick = () => section.querySelector(`[data-b="${id}"]`).click();
    s.picks.push(t);
    scene.add(t);
    return { id, t, base, gap, gapE, ring, top, lb: s.label('', top, new THREE.Vector3(0, 0.35, 0), 'bid'), h: 0.01, g: 0.01, v: 0, ga: 0 };
  });
  const recolor = () => {
    plate.material.color.copy(C.bg);
    towers.forEach(T => { T.base.material.color.copy(C.ink); T.gap.material.color.copy(C.acc); T.gapE.material.color.copy(C.acc); T.ring.material.color.copy(C.acc); });
    s.dirty = true;
  };
  dark.addEventListener('change', () => { theme(); recolor(); });

  let st = { step: 0, pick: null, bids: [] };
  listen('bids', x => { st = x; s.dirty = true;
    x.bids.forEach((b, i) => {
      const T = towers[i];
      T.lb.el.innerHTML = `<b>${b.id}</b> ${usd(b.base + (x.step == 2 ? b.gap : 0))}${x.step && b.gap ? `<em>${x.step == 1 ? 'missing ' : '+'}${usd(b.gap)}</em>` : ''}`;
      T.lb.el.classList.toggle('lb-on', x.pick == b.id);
    });
  });

  s.onResize = (w, h) => {
    const near = w < 640;
    camera.position.set(0, near ? 9 : 6.5, near ? 22 : 15);
    camera.lookAt(0, 2.4, 0);
  };
  const H = v => v / 60000 * 6;
  s.update = dt => {
    let moving = false;
    towers.forEach((T, i) => {
      const b = st.bids[i]; if (!b) return;
      const hov = s.hover === T.t, picked = st.pick == T.id;
      const th = H(b.base), tg = st.step ? H(b.gap) : 0;
      T.h = damp(T.h, th, 6, dt); T.g = damp(T.g, Math.max(tg, 0.001), 6, dt);
      T.ga = damp(T.ga, st.step == 2 ? 1 : st.step == 1 ? 0.28 : 0, 6, dt);
      moving ||= Math.abs(T.h - th) > 0.002 || Math.abs(T.g - Math.max(tg, 0.001)) > 0.002;
      T.base.scale.y = T.h;
      T.gap.position.y = T.h; T.gap.scale.y = T.g;
      T.gap.material.opacity = T.ga; T.gap.visible = tg > 0;
      T.gapE.material.opacity = st.step == 1 ? 1 : 0;
      T.top.position.y = T.h + (st.step ? T.g : 0);
      T.t.position.y = damp(T.t.position.y, hov || picked ? 0.22 : 0, 10, dt);
      const up = rise(s, 0.06 + i * 0.04, 0.26 + i * 0.04);
      T.t.scale.y = Math.max(0.001, up);
      T.lb.el.style.opacity = up;
      T.ring.material.opacity = damp(T.ring.material.opacity, picked ? 1 : hov ? 0.4 : 0, 10, dt);
      T.base.material.emissive.copy(C.acc).multiplyScalar(hov ? 0.25 : 0);
    });
    scene.rotation.y = s.ps.x * 0.18 + (still ? 0 : Math.sin(s.t * 0.3) * 0.05);
    return moving;
  };
}

// ---------- Shifts: a week of shift slabs feeding a shifts table ----------
function shifts(host, section) {
  const s = new Stage(host, '3D week of shifts. Newer schedules replace older ones, and running the job twice adds no duplicate rows.', 32);
  const { scene, camera } = s;
  s.lights('#ffffff', '#8a9a98', 2);
  let C;
  const theme = () => { C = { ink: css(section, 'var(--ink)'), acc: css(section, 'var(--acc)'), soft: css(section, 'var(--soft)'), dim: css(section, 'var(--dim)') }; };
  theme();
  const Y = h => (h - 8) * 0.38;
  const floor = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.2, 2.6), std(C.soft));
  floor.position.set(-1.3, -0.1, 0);
  scene.add(floor);
  const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  const slab = (from, to) => new THREE.BoxGeometry(1.25, Y(to) - Y(from), 0.5).translate(0, (Y(to) + Y(from)) / 2, 0);
  const oG = slab(8, 17), nG = slab(12, 21), oE = new THREE.EdgesGeometry(oG);
  const days = names.map((d, i) => {
    const g = new THREE.Group();
    g.position.x = -5 + i * 1.7;
    const o = new THREE.Mesh(oG, std(C.ink, { transparent: true }));
    const oe = new THREE.LineSegments(oE, new THREE.LineDashedMaterial({ color: C.dim, dashSize: 0.12, gapSize: 0.1, transparent: true, opacity: 0 }));
    oe.computeLineDistances();
    const n = new THREE.Mesh(nG, std(C.acc, { transparent: true, opacity: 0 }));
    n.position.z = 0.6;
    g.add(o, oe, n);
    g.userData.onPick = () => section.querySelectorAll('.day')[i].click();
    s.picks.push(g);
    scene.add(g);
    s.label(d, g, new THREE.Vector3(0, -0.15, 0.9), 'day');
    return { g, o, oe, n, on: false, k: 0 };
  });
  const hours = new THREE.Object3D();
  scene.add(hours);
  [8, 12, 17, 21].forEach(h => { const o = new THREE.Object3D(); o.position.set(-6.2, Y(h), 0); hours.add(o); s.label(h + ':00', o, new THREE.Vector3(0, 0.12, 0), 'hr'); });

  // The shifts table: one disc per stored row.
  const db = new THREE.Group();
  db.position.set(3.8, 0, 0);
  scene.add(db);
  const shell = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.CylinderGeometry(0.85, 0.85, 1.6, 24, 1, true)), new THREE.LineBasicMaterial({ color: C.dim, transparent: true, opacity: 0.5 }));
  shell.position.y = 0.8;
  db.add(shell);
  const discG = new THREE.CylinderGeometry(0.75, 0.75, 0.24, 40);
  const discs = names.map((_, i) => {
    const m = new THREE.Mesh(discG, std(C.ink, { emissive: C.acc, emissiveIntensity: 0 }));
    m.position.y = 0.14 + i * 0.3;
    m.scale.setScalar(0.001);
    db.add(m);
    return m;
  });
  const dbTop = new THREE.Object3D();
  db.add(dbTop);
  const dl = s.label('', dbTop, new THREE.Vector3(0, 0.2, 0), 'db');

  const recolor = () => {
    floor.material.color.copy(C.soft);
    days.forEach(d => { d.o.material.color.copy(C.ink); d.oe.material.color.copy(C.dim); d.n.material.color.copy(C.acc); });
    discs.forEach(m => { m.material.color.copy(C.ink); m.material.emissive.copy(C.acc); });
    shell.material.color.copy(C.dim);
    s.dirty = true;
  };
  dark.addEventListener('change', () => { theme(); recolor(); });

  const fly = [], cube = new THREE.BoxGeometry(0.3, 0.3, 0.3);
  let rows = 0, runs = 0;
  listen('shifts', x => {
    s.dirty = true;
    days.forEach((d, i) => d.on = x.on.includes(i));
    if (x.run && x.n !== runs) {
      runs = x.n;
      x.run.forEach((r, i) => {
        if (still) return;
        const m = new THREE.Mesh(cube, std(r == 'same' ? C.dim : C.acc, { transparent: true }));
        scene.add(m);
        fly.push({ m, i, r, t: -i * 0.12 });
      });
    }
    rows = x.saved;
    dl.el.innerHTML = `shifts table <b>${rows} row${rows == 1 ? '' : 's'}</b>`;
  });

  s.onResize = (w, h) => {
    const near = w < 640;
    camera.position.set(near ? 0.4 : -0.2, near ? 7.5 : 5.2, near ? 22 : 14.5);
    camera.lookAt(near ? 0 : -0.6, 2.3, 0);
  };
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  s.update = dt => {
    days.forEach((d, i) => {
      d.k = damp(d.k, d.on ? 1 : 0, 7, dt);
      d.n.material.opacity = d.k;
      d.n.position.y = (1 - d.k) * 1.5;
      d.o.material.opacity = 1 - d.k * 0.88;
      d.oe.material.opacity = d.k;
      d.hs = damp(d.hs ?? 1, s.hover === d.g ? 1.06 : 1, 10, dt);
      d.g.scale.set(d.hs, d.hs * Math.max(0.001, rise(s, 0.06 + i * 0.04, 0.26 + i * 0.04)), d.hs);
    });
    discs.forEach((m, i) => {
      m.scale.setScalar(Math.max(0.001, damp(m.scale.x, i < rows ? 1 : 0.001, 8, dt)));
      m.material.emissiveIntensity = damp(m.material.emissiveIntensity, 0, 3, dt);
    });
    dbTop.position.y = 0.14 + Math.max(rows, 1) * 0.3;
    // Each run sends one cube per day; a cube for an unchanged day bounces off.
    for (let k = fly.length - 1; k >= 0; k--) {
      const f = fly[k];
      f.t += dt * 1.1;
      const t = THREE.MathUtils.clamp(f.t, 0, 1);
      a.set(-5 + f.i * 1.7, Y(17) + 0.6, 0.3);
      b.set(3.8, 0.3 + f.i * 0.3, 0);
      const reach = f.r == 'same' ? 0.62 : 1, q = f.r == 'same' && t > 0.5 ? 0.62 - (t - 0.5) * 0.9 : t * reach;
      f.m.position.lerpVectors(a, b, q);
      f.m.position.y += Math.sin(q * Math.PI) * 1.4;
      f.m.rotation.set(t * 4, t * 3, 0);
      f.m.visible = f.t > 0;
      f.m.material.opacity = f.r == 'same' ? 1 - Math.max(0, t - 0.5) * 2 : 1;
      if (f.t >= 1) {
        if (f.r != 'same') discs[f.i].material.emissiveIntensity = 0.9;
        scene.remove(f.m); f.m.material.dispose(); fly.splice(k, 1);
      }
    }
    scene.rotation.y = s.ps.x * 0.15;
    return fly.length > 0;
  };
}

// ---------- Quazar: agents orbit the app, coloured by what they need ----------
function quazar(host) {
  const s = new Stage(host, '3D view of five coding agents orbiting Quazar, coloured by status: working, waiting for you, or done', 36);
  const { scene, camera } = s;
  s.lights('#ffffff', '#111111', 1.4);
  const COL = { working: new THREE.Color('#61afef'), waiting: new THREE.Color('#e5c07b'), done: new THREE.Color('#98c379') };
  const core = new THREE.Group();
  core.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.85, 1), std('#1c1f26', { emissive: '#61afef', emissiveIntensity: 0.35, flatShading: true })),
    new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.25, 1)), new THREE.LineBasicMaterial({ color: '#61afef', transparent: true, opacity: 0.3 })));
  scene.add(core);
  const orbit = (r, tilt) => {
    const pts = [...Array(97)].map((_, i) => { const a = i / 96 * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r); });
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.08 }));
    l.rotation.set(tilt, 0, tilt * 0.6);
    scene.add(l);
    return l;
  };
  const halo = new THREE.SphereGeometry(0.62, 24, 16), ball = new THREE.SphereGeometry(0.38, 24, 16);
  const agents = [...Array(5)].map((_, i) => {
    const r = 3 + i * 0.75, tilt = (i - 2) * 0.22, path = orbit(r, tilt);
    const g = new THREE.Group();
    const m = new THREE.Mesh(ball, std('#61afef', { emissive: '#61afef', emissiveIntensity: 0.8 }));
    const h = new THREE.Mesh(halo, new THREE.MeshBasicMaterial({ color: '#61afef', transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending }));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.03, 8, 40), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0 }));
    g.add(m, h, ring);
    path.add(g);
    g.userData.onPick = () => window.__qzOpen?.(i);
    s.picks.push(g);
    return { g, m, h, ring, r, a: i * 1.3, sp: 0.35 - i * 0.04, st: 'working', lb: s.label('', g, new THREE.Vector3(0, 0.75, 0), 'agent') };
  });
  let st = null;
  listen('qz', x => { st = x; s.dirty = true;
    agents.forEach((A, i) => {
      A.st = x.st[i];
      A.lb.el.innerHTML = `${x.names[i]}<em>${A.st == 'waiting' ? 'Needs you' : A.st == 'done' ? 'Done' : 'Working'}</em>`;
      A.lb.el.className = 'lb lb-agent lb-' + A.st + (x.act == i ? ' lb-act' : '');
    });
  });
  s.onResize = (w, h) => { s.cy = w < 640 ? 13 : 6.5; s.cz = w < 640 ? 18 : 10; };
  s.update = dt => {
    core.rotation.y += still ? 0 : dt * 0.3;
    const k = sk(s) - 0.5;
    camera.position.set(0, s.cy + k * 7, s.cz - k * 2);
    camera.lookAt(0, 0.7, 0);
    agents.forEach((A, i) => {
      if (!still) A.a += dt * A.sp * (A.st == 'done' ? 0.35 : A.st == 'waiting' ? 0.15 : 1);
      A.g.position.set(Math.cos(A.a) * A.r, 0, Math.sin(A.a) * A.r);
      const c = COL[A.st] || COL.working;
      A.m.material.color.lerp(c, still ? 1 : 0.1);
      A.m.material.emissive.copy(A.m.material.color);
      A.h.material.color.copy(A.m.material.color);
      const pulse = still ? 0.5 : (Math.sin(s.t * (A.st == 'waiting' ? 5 : 2.5) + i) + 1) / 2;
      A.h.scale.setScalar(A.st == 'waiting' ? 1.1 + pulse * 0.5 : A.st == 'working' ? 0.85 + pulse * 0.15 : 0.8);
      A.h.material.opacity = A.st == 'waiting' ? 0.22 + pulse * 0.2 : 0.14;
      A.ring.material.opacity = damp(A.ring.material.opacity, st && st.act == i ? 0.9 : 0, 8, dt);
      A.ring.rotation.x = s.t * 1.5;
      A.g.scale.setScalar(damp(A.g.scale.x, s.hover === A.g ? 1.3 : 1, 10, dt));
    });
    scene.rotation.x = -s.ps.y * 0.15;
    scene.rotation.y = s.ps.x * 0.3;
    return false;
  };
}

// Build each scene the first time it nears the viewport.
const build = { hero3d: hero, eta3d: eta, bids3d: bids, shift3d: shifts, qz3d: quazar };
const lazy = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return;
  lazy.unobserve(e.target);
  const sec = e.target.closest('section,.band');
  try {
    build[e.target.id](e.target, sec);
    sec.classList.add('is3d');
  } catch (err) {
    console.warn('3D scene skipped:', err);
    e.target.remove();
  }
}), { rootMargin: '400px' });
Object.keys(build).forEach(id => { const el = document.getElementById(id); if (el) lazy.observe(el); });
