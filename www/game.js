/* احمي القطة — Cat Safe
   لعبة رسم: ارسم خط واحد يحمي القطة من النحل لمدة 10 ثواني.
   ملف واحد بيشتغل في التطبيق وجوه Indigo Bitrix Notifier:
   CatSafeGame.mount(host, options) → { destroy, load, phase, idle, renderIcon, setSpeed }
   options: t(ar,en) للغة · sound · volume · onWin(level, stars) · version · store {load, save} */
(function (root) {
  'use strict';
  function mount(host, options) {
  const opt = options || {};
  const T_ = (ar, en) => (opt.t ? opt.t(ar, en) : ar);
  const { Engine, Bodies, Body, Composite, Events, Query, Vector } = root.Matter;
  const LEVELS = root.CAT_SAFE_LEVELS;
  const W = 720, H = 1280, HUD = 150, SURVIVE = 10, T = 16, STEP = 1000 / 60;
  const doc = host.ownerDocument || document;
  const cvs = doc.createElement('canvas');
  cvs.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;user-select:none;-webkit-user-select:none';
  host.appendChild(cvs);
  let ctx = cvs.getContext('2d');
  const cleanup = [];
  const on = (target, ev, fn, o) => { target.addEventListener(ev, fn, o); cleanup.push(() => target.removeEventListener(ev, fn, o)); };
  let dead = false, raf = 0, speed = 1;
  const FONT = 'system-ui, -apple-system, "Segoe UI", Tahoma, "Noto Sans Arabic", sans-serif';

  // ---------- شاشة ومقاس ----------
  let scale = 1, offX = 0, offY = 0;
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const bw = host.clientWidth || innerWidth, bh = host.clientHeight || innerHeight;
    cvs.width = Math.max(1, Math.round(bw * dpr));
    cvs.height = Math.max(1, Math.round(bh * dpr));
    scale = Math.min(cvs.width / W, cvs.height / H);
    offX = (cvs.width - W * scale) / 2;
    offY = cvs.height - H * scale; // العالم ملزوق تحت، والمساحة الزيادة سما فوق
  }
  if (root.ResizeObserver) { const ro = new ResizeObserver(resize); ro.observe(host); cleanup.push(() => ro.disconnect()); } else on(root, 'resize', resize);
  resize();
  const toWorld = (e) => {
    const r = cvs.getBoundingClientRect();
    const px = (e.clientX - r.left) * (cvs.width / r.width);
    const py = (e.clientY - r.top) * (cvs.height / r.height);
    return { x: (px - offX) / scale, y: (py - offY) / scale };
  };

  // ---------- حفظ التقدم ----------
  const KEY = 'catSafe.v1';
  const store = opt.store || {
    load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } },
    save(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* اللعبة شغالة من غيره */ } },
  };
  const save = { stars: [], sound: true };
  Object.assign(save, store.load() || {});
  if (opt.sound === false) save.sound = false;
  const VOL = opt.volume == null ? 1 : opt.volume;
  const persist = () => store.save(save);
  const isUnlocked = (i) => i === 0 || (save.stars[i - 1] || 0) > 0;

  // ---------- صوت (متولد بالكود، من غير ملفات) ----------
  let ac = null, buzz = null;
  function audio() {
    if (dead) return null;
    if (!ac) { try { ac = new (root.AudioContext || root.webkitAudioContext)(); } catch (e) { return null; } }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }
  function tone(f, dur, type = 'sine', vol = 0.15, to) {
    if (!save.sound) return; const a = audio(); if (!a) return;
    const o = a.createOscillator(), g = a.createGain(), t = a.currentTime;
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(Math.max(0.0002, vol * VOL), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(dur, vol = 0.4) {
    if (!save.sound) return; const a = audio(); if (!a) return;
    const n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
    const s = a.createBufferSource(), g = a.createGain(), f = a.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 900; g.gain.value = vol * VOL;
    s.buffer = buf; s.connect(f).connect(g).connect(a.destination); s.start();
  }
  const sfx = {
    tap: () => tone(660, 0.08, 'triangle', 0.12),
    draw: () => tone(900 + Math.random() * 300, 0.03, 'square', 0.02),
    win: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.25, 'triangle', 0.16), i * 120)),
    lose: () => { tone(620, 0.35, 'triangle', 0.12, 300); setTimeout(() => tone(420, 0.5, 'triangle', 0.1, 180), 220); },
    star: (i) => tone(800 + i * 200, 0.18, 'sine', 0.15),
    sting: () => tone(1400, 0.08, 'square', 0.06, 600),
    boom: () => { noise(0.8, 0.6); tone(90, 0.5, 'sine', 0.3, 40); },
    meow: () => { tone(700, 0.18, 'sine', 0.12, 1000); setTimeout(() => tone(1000, 0.3, 'sine', 0.1, 600), 170); },
  };
  function buzzStart() {
    if (!save.sound || buzz) return; const a = audio(); if (!a) return;
    const o = a.createOscillator(), g = a.createGain(), lfo = a.createOscillator(), lg = a.createGain();
    o.type = 'sawtooth'; o.frequency.value = 190; lfo.frequency.value = 23; lg.gain.value = 18;
    lfo.connect(lg).connect(o.frequency); g.gain.value = 0;
    o.connect(g).connect(a.destination); o.start(); lfo.start();
    buzz = { o, g, lfo };
  }
  function buzzLevel(v) { if (buzz) buzz.g.gain.setTargetAtTime(Math.min(0.05, v) * VOL, ac.currentTime, 0.1); }
  function buzzStop() { if (!buzz) return; const b = buzz; buzz = null; b.g.gain.setTargetAtTime(0, ac.currentTime, 0.05); setTimeout(() => { try { b.o.stop(); b.lfo.stop(); } catch (e) {} }, 300); }

  // ---------- حالة اللعبة ----------
  let screen = 'menu';            // menu | levels | play
  let phase = 'draw';             // draw | run | won | lost
  let engine, lvl, li = 0, line = null;
  let pets = [], solids = [], walls = [], crates = [], spikes = [], water = [], lava = [], bombs = [], rocks = [], hives = [], bees = [], fx = [];
  let pts = [], drawing = false, inkUsed = 0, timer = SURVIVE, runT = 0, endT = 0, stars = 0, loseWhy = '', victim = null, clock = 0;
  let buttons = [];
  let version = opt.version || '';
  if (!opt.version && /^https?:/.test(location.protocol)) fetch('version.json', { cache: 'no-store' }).then(r => r.json()).then(v => { version = String(v.version); }).catch(() => {});

  function loadLevel(i) {
    li = i; lvl = LEVELS[i];
    engine = Engine.create({ positionIterations: 14, velocityIterations: 10 }); engine.gravity.y = 1;
    pets = []; solids = []; walls = []; crates = []; spikes = []; water = []; lava = []; bombs = []; rocks = []; hives = []; bees = []; fx = [];
    line = null; pts = []; drawing = false; inkUsed = 0; timer = SURVIVE; runT = 0; endT = 0; stars = 0; phase = 'draw'; victim = null;
    const st = { isStatic: true, friction: 0.9, label: 'wall' };
    const edges = [Bodies.rectangle(-30, 640, 60, 4000, st), Bodies.rectangle(W + 30, 640, 60, 4000, st), Bodies.rectangle(360, 1400, 2000, 80, st)];
    for (const w of lvl.walls || []) walls.push(Bodies.rectangle(w[0], w[1], w[2], w[3], { ...st, angle: (w[4] || 0) * Math.PI / 180 }));
    for (const s of lvl.spikes || []) spikes.push(Bodies.rectangle(s[0], s[1], s[2], 40, { isStatic: true, friction: 0.9, label: 'spike' }));
    for (const w of lvl.water || []) water.push(Bodies.rectangle(w[0], w[1], w[2], w[3], { isStatic: true, isSensor: true, label: 'water' }));
    for (const w of lvl.lava || []) lava.push(Bodies.rectangle(w[0], w[1], w[2], w[3], { isStatic: true, isSensor: true, label: 'lava' }));
    for (const c of lvl.crates || []) { const b = Bodies.rectangle(c[0], c[1], c[2], c[2], { density: 0.0012, friction: 0.8, label: 'crate', chamfer: { radius: 4 } }); b.plugin.size = c[2]; crates.push(b); }
    for (const r of lvl.rocks || []) { const b = Bodies.circle(r[0], r[1], r[2], { density: 0.004, friction: 0.6, restitution: 0.1, label: 'rock' }); b.plugin.r = r[2]; rocks.push(b); }
    for (const m of lvl.bombs || []) { const b = Bodies.circle(m[0], m[1], 26, { density: 0.002, friction: 0.7, label: 'bomb' }); b.plugin.fuse = m[2] || 4; bombs.push(b); }
    for (const c of lvl.cats) pets.push(Bodies.rectangle(c[0], c[1], 76, 60, { chamfer: { radius: 16 }, density: 0.002, friction: 0.9, frictionAir: 0.01, label: 'cat' }));
    const per = Math.ceil(lvl.bees / lvl.hives.length);
    hives = lvl.hives.map(h => ({ x: h[0], y: h[1], left: per, cd: 0.3 + Math.random() * 0.2 }));
    solids = [...edges, ...walls, ...spikes, ...crates, ...rocks, ...bombs, ...pets];
    Composite.add(engine.world, [...edges, ...walls, ...spikes, ...water, ...lava, ...crates, ...rocks, ...bombs, ...pets]);
    Events.on(engine, 'collisionStart', onHit);
    Events.on(engine, 'collisionActive', onHit);
    screen = 'play';
  }

  const rootOf = (b) => b.parent || b;
  function onHit(e) {
    for (const p of e.pairs) {
      const a = rootOf(p.bodyA), b = rootOf(p.bodyB);
      if (a.label === 'bee' && b.label !== 'cat') a.plugin.touch = 6;
      if (b.label === 'bee' && a.label !== 'cat') b.plugin.touch = 6;
      if (phase !== 'run') continue;
      const cat = a.label === 'cat' ? a : b.label === 'cat' ? b : null;
      if (!cat) continue;
      const other = cat === a ? b : a;
      if (other.label === 'bee') lose('sting', cat);
      else if (other.label === 'spike') lose('spike', cat);
      else if (other.label === 'water') lose('water', cat);
      else if (other.label === 'lava') lose('lava', cat);
      else if (other.label === 'rock' && Vector.magnitude(Vector.sub(other.velocity, cat.velocity)) > 5) lose('rock', cat);
    }
  }
  function lose(why, cat) {
    if (phase !== 'run') return;
    phase = 'lost'; loseWhy = why; victim = cat; endT = 0; sfx.lose(); if (why === 'sting') sfx.sting();
  }
  function win() {
    phase = 'won'; endT = 0;
    const f = inkUsed / lvl.ink;
    stars = f <= 0.4 ? 3 : f <= 0.7 ? 2 : 1;
    save.stars[li] = Math.max(save.stars[li] || 0, stars); persist();
    sfx.win(); setTimeout(sfx.meow, 500); buzzStop();
    if (opt.onWin) { try { opt.onWin(li + 1, stars); } catch (e) { /* شغل البرنامج اللي شايل اللعبة */ } }
  }

  // ---------- القنابل ----------
  function explode(bomb) {
    const c = bomb.position, R = 270;
    Composite.remove(engine.world, bomb);
    bombs.splice(bombs.indexOf(bomb), 1); solids.splice(solids.indexOf(bomb), 1);
    fx.push({ x: c.x, y: c.y, t: 0 });
    sfx.boom();
    const movers = [...pets, ...crates, ...rocks, ...bombs, ...(line ? [line] : [])];
    for (const b of movers) {
      const d = Vector.sub(b.position, c), dist = Vector.magnitude(d) || 1;
      if (dist > R) continue;
      const k = (1 - dist / R) * 0.03 * b.mass;
      Body.applyForce(b, b.position, Vector.mult(Vector.normalise(d), k));
    }
    for (let i = bees.length - 1; i >= 0; i--) {
      if (Vector.magnitude(Vector.sub(bees[i].position, c)) < R * 0.8) { Composite.remove(engine.world, bees[i]); bees.splice(i, 1); }
    }
    for (const p of pets) {
      const dist = Vector.magnitude(Vector.sub(p.position, c));
      if (dist > 120) continue;
      const shield = line ? Query.ray([line], c, p.position, 4).length > 0 : false;
      if (!shield) lose('bomb', p);
    }
  }

  // ---------- الرسم ----------
  const probe = (p) => Query.collides(Bodies.circle(p.x, p.y, T / 2 + 4), solids).length > 0;
  function segDist(p, a, b) {
    const ab = Vector.sub(b, a), l2 = Vector.magnitudeSquared(ab) || 1;
    const t = Math.max(0, Math.min(1, Vector.dot(Vector.sub(p, a), ab) / l2));
    return Vector.magnitude(Vector.sub(p, Vector.add(a, Vector.mult(ab, t))));
  }
  function blocked(a, b) {
    if (b.y < HUD + 10 || b.x < 4 || b.x > W - 4 || b.y > H - 4) return true;
    for (const h of hives) if (segDist(h, a, b) < 56) return true;
    if (probe(b)) return true;
    return Query.ray(solids, a, b, T + 8).length > 0;
  }
  function startStroke(p) {
    if (blocked(p, p)) return;
    drawing = true; pts = [p]; inkUsed = 0;
  }
  let lastSfx = 0;
  function extendStroke(p) {
    const last = pts[pts.length - 1];
    let d = Vector.magnitude(Vector.sub(p, last));
    if (d < 8) return;
    const left = lvl.ink - inkUsed;
    if (left <= 1) return endStroke();
    if (d > left) { p = Vector.add(last, Vector.mult(Vector.normalise(Vector.sub(p, last)), left)); d = left; }
    const n = Math.ceil(d / 14);
    for (let k = 1; k <= n; k++) {
      const q = Vector.add(last, Vector.mult(Vector.sub(p, last), k / n));
      const prev = pts[pts.length - 1];
      if (blocked(prev, q)) return;
      inkUsed += Vector.magnitude(Vector.sub(q, prev)); pts.push(q);
    }
    if (clock - lastSfx > 0.06) { sfx.draw(); lastSfx = clock; }
    if (lvl.ink - inkUsed <= 1) endStroke();
  }
  function endStroke() {
    if (!drawing) return;
    drawing = false;
    if (pts.length < 2 || inkUsed < 20) { pts = []; inkUsed = 0; return; }
    const parts = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], m = Vector.mult(Vector.add(a, b), 0.5);
      parts.push(Bodies.rectangle(m.x, m.y, Vector.magnitude(Vector.sub(b, a)) + 2, T + 6, { angle: Math.atan2(b.y - a.y, b.x - a.x) }));
    }
    for (let i = 0; i < pts.length; i += 2) parts.push(Bodies.circle(pts[i].x, pts[i].y, T / 2 + 3));
    line = Body.create({ parts, friction: 0.8, density: 0.0015, label: 'line' });
    line.plugin.local = pts.map(p => Vector.sub(p, line.position));
    Composite.add(engine.world, line);
    phase = 'run'; runT = 0; buzzStart();
  }

  // ---------- النحل ----------
  function spawnBee(h) {
    const b = Bodies.circle(h.x + (Math.random() - 0.5) * 20, h.y + 36, 12, {
      frictionAir: 0.02, density: 0.00025, restitution: 0.4, label: 'bee', collisionFilter: { group: -1 },
    });
    b.plugin = { seed: Math.random() * 100, touch: 0, tgt: 0 };
    bees.push(b); Composite.add(engine.world, b);
  }
  function updateBees() {
    const g = engine.gravity.y * engine.gravity.scale;
    const speed = 5.6 + Math.min(1.6, li * 0.035);
    for (const b of bees) {
      b.force.y -= b.mass * g; // النحل بيطير، الجاذبية مش بتأثر فيه
      if (Math.random() < 0.02 || !pets[b.plugin.tgt]) {
        let best = 0, bd = 1e9;
        pets.forEach((p, i) => { const d = Vector.magnitude(Vector.sub(p.position, b.position)); if (d < bd) { bd = d; best = i; } });
        b.plugin.tgt = best;
      }
      const pet = pets[b.plugin.tgt];
      const s = b.plugin.seed + clock * 3;
      let tgt;
      if (phase === 'won') tgt = { x: b.position.x + Math.cos(b.plugin.seed) * 200, y: -300 };
      else tgt = { x: pet.position.x + Math.cos(s) * 30, y: pet.position.y + Math.sin(s * 1.3) * 30 };
      const dir = Vector.normalise(Vector.sub(tgt, b.position));
      const wob = { x: Math.cos(s * 2.1) * 2.4, y: Math.sin(s * 1.7) * 2.4 };
      const want = Vector.add(Vector.mult(dir, phase === 'won' ? 9 : speed), wob);
      const k = b.plugin.touch > 0 ? 0.04 : 0.1;
      Body.setVelocity(b, Vector.add(Vector.mult(b.velocity, 1 - k), Vector.mult(want, k)));
      if (b.plugin.touch > 0) b.plugin.touch--;
    }
    if (phase === 'won') {
      for (let i = bees.length - 1; i >= 0; i--) if (bees[i].position.y < -100) { Composite.remove(engine.world, bees[i]); bees.splice(i, 1); }
    }
  }

  // ---------- تحديث ----------
  function step(dt) {
    clock += dt;
    for (let i = fx.length - 1; i >= 0; i--) { fx[i].t += dt; if (fx[i].t > 0.7) fx.splice(i, 1); }
    if (screen !== 'play' || phase === 'draw') return;
    Engine.update(engine, STEP);
    if (phase === 'run') {
      runT += dt; timer = Math.max(0, SURVIVE - runT);
      for (const h of hives) {
        h.cd -= dt;
        if (h.left > 0 && h.cd <= 0) { spawnBee(h); h.left--; h.cd = 0.14; }
      }
      for (const m of [...bombs]) { m.plugin.fuse -= dt; if (m.plugin.fuse <= 0) explode(m); }
      for (const p of pets) {
        const q = p.position;
        if (q.y > H + 60 || q.x < -80 || q.x > W + 80) lose('fall', p);
      }
      if (timer <= 0 && phase === 'run') win();
    } else endT += dt;
    updateBees();
    if (phase === 'run' || phase === 'lost') buzzLevel(bees.length * 0.002);
    if (phase === 'lost' && endT > 1.4) buzzStop();
  }

  // ---------- إدخال ----------
  on(cvs, 'pointerdown', (e) => {
    e.preventDefault(); audio();
    const p = toWorld(e);
    for (let i = buttons.length - 1; i >= 0; i--) {
      const b = buttons[i];
      if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
        if (screen === 'levels' && lvDrag) { lvDrag.btn = b; return; } // في شاشة المستويات بنستنى نعرف ده ضغطة ولا سحب
        sfx.tap(); b.fn(); return;
      }
    }
    if (screen === 'play' && phase === 'draw') { try { cvs.setPointerCapture(e.pointerId); } catch (er) {} startStroke(p); }
  });
  on(cvs, 'pointermove', (e) => { if (drawing) { e.preventDefault(); extendStroke(toWorld(e)); } });
  const up = () => { if (drawing) endStroke(); };
  on(cvs, 'pointerup', up);
  on(cvs, 'pointercancel', up);
  on(doc, 'visibilitychange', () => { if (doc.hidden) buzzStop(); else if (screen === 'play' && phase === 'run') buzzStart(); });

  // ---------- رسم الشاشة ----------
  function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }
  function ell(x, y, rx, ry, rot = 0) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); }
  function text(s, x, y, size, color = '#fff', align = 'center', weight = 800, stroke) {
    ctx.font = `${weight} ${size}px ${FONT}`; ctx.textAlign = align; ctx.textBaseline = 'middle';
    ctx.direction = /[\u0600-\u06FF]/.test(s) ? 'rtl' : 'ltr';
    if (stroke) { ctx.lineWidth = size * 0.18; ctx.strokeStyle = stroke; ctx.lineJoin = 'round'; ctx.strokeText(s, x, y); }
    ctx.fillStyle = color; ctx.fillText(s, x, y); ctx.direction = 'ltr';
  }
  function button(x, y, w, h, label, fn, color = '#ffb020', size = 40) {
    buttons.push({ x, y, w, h, fn });
    ctx.fillStyle = 'rgba(0,0,0,.18)'; rr(x, y + 7, w, h, 26); ctx.fill();
    ctx.fillStyle = color; rr(x, y, w, h, 26); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.25)'; rr(x + 8, y + 6, w - 16, h * 0.38, 18); ctx.fill();
    if (typeof label === 'function') label(x + w / 2, y + h / 2); else text(label, x + w / 2, y + h / 2 + 2, size, '#fff', 'center', 900, 'rgba(0,0,0,.25)');
  }
  function iconBtn(x, y, kind, fn) {
    button(x, y, 88, 88, (cx, cy) => {
      ctx.strokeStyle = '#fff'; ctx.fillStyle = '#fff'; ctx.lineWidth = 9; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      if (kind === 'back') { ctx.moveTo(cx + 10, cy - 20); ctx.lineTo(cx - 12, cy); ctx.lineTo(cx + 10, cy + 20); ctx.stroke(); }
      else if (kind === 'restart') { ctx.arc(cx, cy, 20, -0.4, Math.PI * 1.55); ctx.stroke(); ctx.beginPath(); ctx.moveTo(cx + 26, cy - 22); ctx.lineTo(cx + 22, cy - 2); ctx.lineTo(cx + 4, cy - 12); ctx.closePath(); ctx.fill(); }
      else if (kind === 'sound') {
        ctx.moveTo(cx - 22, cy - 9); ctx.lineTo(cx - 12, cy - 9); ctx.lineTo(cx + 2, cy - 22); ctx.lineTo(cx + 2, cy + 22); ctx.lineTo(cx - 12, cy + 9); ctx.lineTo(cx - 22, cy + 9); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.lineWidth = 6;
        if (save.sound) { ctx.arc(cx + 6, cy, 14, -0.8, 0.8); ctx.stroke(); }
        else { ctx.moveTo(cx + 10, cy - 10); ctx.lineTo(cx + 26, cy + 10); ctx.moveTo(cx + 26, cy - 10); ctx.lineTo(cx + 10, cy + 10); ctx.stroke(); }
      }
    }, kind === 'restart' ? '#4caf50' : '#4a90e2');
  }
  function star(x, y, r, on) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r2 = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * r2, y + Math.sin(a) * r2); }
    ctx.closePath(); ctx.fillStyle = on ? '#ffd23f' : 'rgba(0,0,0,.18)'; ctx.fill();
    ctx.lineWidth = r * 0.12; ctx.strokeStyle = on ? '#e09a00' : 'rgba(0,0,0,.12)'; ctx.stroke();
  }

  function sky() {
    const g = ctx.createLinearGradient(0, 0, 0, cvs.height);
    g.addColorStop(0, '#8fd0ff'); g.addColorStop(1, '#fde9f3');
    ctx.fillStyle = g; ctx.fillRect(0, 0, cvs.width, cvs.height);
  }
  function clouds() {
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    const c = [[120, 260, 1], [560, 420, 0.8], [300, 600, 0.6], [640, 180, 0.7]];
    for (const [x0, y, s] of c) {
      const x = ((x0 + clock * 8 * s) % (W + 200)) - 100;
      ctx.beginPath(); ctx.arc(x, y, 34 * s, 0, 7); ctx.arc(x + 36 * s, y - 14 * s, 40 * s, 0, 7); ctx.arc(x + 76 * s, y, 30 * s, 0, 7); ctx.fill();
    }
  }
  function poly(b) { ctx.beginPath(); for (const v of b.vertices) ctx.lineTo(v.x, v.y); ctx.closePath(); }
  function drawWall(b) {
    poly(b); ctx.fillStyle = '#9b6a3c'; ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = '#7a4f28'; ctx.stroke();
    const [a, c] = b.vertices;
    ctx.save(); poly(b); ctx.clip();
    ctx.fillStyle = 'rgba(0,0,0,.08)';
    for (let i = 0; i < 6; i++) { const t = (i + 0.5) / 6; ctx.beginPath(); ctx.arc(a.x + (c.x - a.x) * t, a.y + (c.y - a.y) * t + 40, 8, 0, 7); ctx.fill(); }
    ctx.restore();
    ctx.lineCap = 'round'; ctx.lineWidth = 18; ctx.strokeStyle = '#4caf50';
    ctx.beginPath(); ctx.moveTo(a.x, a.y + 4); ctx.lineTo(c.x, c.y + 4); ctx.stroke();
    ctx.lineWidth = 7; ctx.strokeStyle = '#7ddc6a';
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.stroke();
  }
  function drawCrate(b) {
    ctx.save(); ctx.translate(b.position.x, b.position.y); ctx.rotate(b.angle);
    const r = b.plugin.size / 2;
    ctx.fillStyle = '#d9963f'; rr(-r, -r, r * 2, r * 2, 6); ctx.fill();
    ctx.lineWidth = 6; ctx.strokeStyle = '#a0632a'; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-r + 8, -r + 8); ctx.lineTo(r - 8, r - 8); ctx.moveTo(r - 8, -r + 8); ctx.lineTo(-r + 8, r - 8); ctx.stroke();
    ctx.restore();
  }
  function drawRock(b) {
    const r = b.plugin.r;
    ctx.save(); ctx.translate(b.position.x, b.position.y); ctx.rotate(b.angle);
    ctx.fillStyle = '#8a8f98'; ctx.beginPath();
    for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, k = r * (0.92 + ((i * 37) % 7) / 60); ctx.lineTo(Math.cos(a) * k, Math.sin(a) * k); }
    ctx.closePath(); ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = '#5f646c'; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ell(-r * 0.3, -r * 0.35, r * 0.35, r * 0.22, -0.5); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.15)'; ell(r * 0.3, r * 0.25, r * 0.18, r * 0.12); ctx.fill();
    ctx.restore();
  }
  function drawBomb(b) {
    ctx.save(); ctx.translate(b.position.x, b.position.y); ctx.rotate(b.angle);
    const f = b.plugin.fuse, urgent = phase === 'run' && f < 1.2 && Math.sin(clock * 30) > 0;
    ctx.fillStyle = urgent ? '#c0392b' : '#2d2f3a'; ell(0, 0, 26, 26); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.25)'; ell(-9, -9, 8, 6, -0.6); ctx.fill();
    ctx.fillStyle = '#555'; rr(-8, -34, 16, 10, 3); ctx.fill();
    ctx.strokeStyle = '#a0632a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(0, -34); ctx.quadraticCurveTo(10, -46, 6, -54); ctx.stroke();
    if (phase === 'run') { ctx.fillStyle = Math.sin(clock * 40) > 0 ? '#ffd23f' : '#ff7a1a'; ell(6, -56, 6, 6); ctx.fill(); }
    ctx.rotate(-b.angle);
    text(phase === 'run' ? String(Math.ceil(f)) : String(Math.ceil(f)), 0, 2, 22, '#fff', 'center', 900);
    ctx.restore();
  }
  function drawSpikes(b) {
    const x0 = b.bounds.min.x, x1 = b.bounds.max.x, y0 = b.bounds.min.y, y1 = b.bounds.max.y;
    ctx.fillStyle = '#5b6470'; ctx.fillRect(x0, y1 - 10, x1 - x0, 10);
    const n = Math.round((x1 - x0) / 30);
    ctx.fillStyle = '#c5ccd6'; ctx.strokeStyle = '#6b7684'; ctx.lineWidth = 3;
    for (let i = 0; i < n; i++) {
      const x = x0 + (i + 0.5) * (x1 - x0) / n, w = (x1 - x0) / n / 2;
      ctx.beginPath(); ctx.moveTo(x - w, y1 - 8); ctx.lineTo(x, y0); ctx.lineTo(x + w, y1 - 8); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }
  function drawLiquid(b, hot, alpha = 1) {
    const x0 = b.bounds.min.x, x1 = b.bounds.max.x, y0 = b.bounds.min.y;
    const wave = (x) => y0 + Math.sin(x / 40 + clock * (hot ? 1.5 : 2.5)) * (hot ? 4 : 6);
    ctx.globalAlpha = alpha;
    if (hot) { const g = ctx.createLinearGradient(0, y0, 0, y0 + 120); g.addColorStop(0, '#ffb21a'); g.addColorStop(1, '#e2341d'); ctx.fillStyle = g; }
    else ctx.fillStyle = 'rgba(40,140,230,.72)';
    ctx.beginPath(); ctx.moveTo(x0, H + 400);
    for (let x = x0; x <= x1 + 1; x += 12) ctx.lineTo(x, wave(x));
    ctx.lineTo(x1, H + 400); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = hot ? '#ffe36b' : 'rgba(255,255,255,.6)'; ctx.lineWidth = 5; ctx.beginPath();
    for (let x = x0; x <= x1 + 1; x += 12) ctx.lineTo(x, wave(x));
    ctx.stroke();
    if (hot && alpha === 1) {
      ctx.fillStyle = 'rgba(255,230,120,.8)';
      for (let i = 0; i < 4; i++) { const x = x0 + ((i * 97 + clock * 30) % (x1 - x0)), k = (clock * 0.8 + i * 0.3) % 1; ell(x, y0 + 20 - k * 30, 5 * (1 - k), 5 * (1 - k)); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }
  function drawHive(h) {
    ctx.save(); ctx.translate(h.x, h.y);
    ctx.strokeStyle = '#6d4b2a'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(0, -48); ctx.lineTo(0, -70); ctx.stroke();
    const rows = [[-38, 26], [-14, 40], [10, 46], [32, 40]];
    for (const [y, w] of rows) { ctx.fillStyle = '#f2a516'; rr(-w, y - 14, w * 2, 28, 14); ctx.fill(); ctx.strokeStyle = '#c47a07'; ctx.lineWidth = 4; ctx.stroke(); }
    ctx.fillStyle = '#4a2c0c'; ell(0, 14, 12, 10); ctx.fill();
    ctx.restore();
  }
  function drawBee(b) {
    const v = b.velocity, ang = Math.atan2(v.y, v.x), flip = v.x < 0;
    ctx.save(); ctx.translate(b.position.x, b.position.y); ctx.rotate(flip ? ang + Math.PI : ang); if (flip) ctx.scale(-1, 1);
    const f = Math.sin(clock * 60 + b.plugin.seed) * 0.5 + 0.5;
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.strokeStyle = 'rgba(80,80,80,.5)'; ctx.lineWidth = 2;
    ell(-3, -12, 8, 12 * (0.4 + f * 0.6), -0.3); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffcc1a'; ell(0, 0, 16, 12); ctx.fill();
    ctx.save(); ctx.clip(); ctx.fillStyle = '#2a2a2a'; ctx.fillRect(-6, -14, 6, 28); ctx.fillRect(4, -14, 5, 28); ctx.restore();
    ctx.strokeStyle = '#2a2a2a'; ctx.lineWidth = 2.5; ell(0, 0, 16, 12); ctx.stroke();
    ctx.fillStyle = '#2a2a2a'; ctx.beginPath(); ctx.moveTo(-16, -3); ctx.lineTo(-24, 0); ctx.lineTo(-16, 3); ctx.fill();
    ctx.beginPath(); ctx.arc(11, -3, 2.6, 0, 7); ctx.fill();
    ctx.restore();
  }
  function drawFx() {
    for (const e of fx) {
      const k = e.t / 0.7;
      ctx.fillStyle = `rgba(255,${180 - k * 120},40,${1 - k})`; ell(e.x, e.y, 40 + k * 230, 40 + k * 230); ctx.fill();
      ctx.fillStyle = `rgba(255,255,200,${0.9 - k})`; ell(e.x, e.y, 30 + k * 120, 30 + k * 120); ctx.fill();
    }
  }

  // القطة: قطة برتقالي كيوت بعيون كبيرة (تصميم خاص باللعبة)
  const FUR = '#f7b25c', FUR_D = '#e48a2f', CREAM = '#fff3df', PINK = '#ff9db5', INK = '#3a2618';
  function drawCatAt(x, y, ang, mood, look = 0, s = 1) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(s, s);
    const t = clock;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // ديل
    const wag = mood === 'happy' ? Math.sin(t * 10) * 0.8 : mood === 'idle' ? Math.sin(t * 2.5) * 0.4 : mood === 'scared' ? 0.9 : -0.3;
    ctx.strokeStyle = FUR_D; ctx.lineWidth = 12;
    ctx.beginPath(); ctx.moveTo(-26, 20); ctx.bezierCurveTo(-52, 22, -50, -4, -44 + wag * 6, -24 + Math.abs(wag) * 4); ctx.stroke();
    ctx.strokeStyle = FUR; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(-26, 20); ctx.bezierCurveTo(-52, 22, -50, -4, -44 + wag * 6, -24 + Math.abs(wag) * 4); ctx.stroke();
    // جسم
    ctx.fillStyle = FUR; rr(-34, -2, 64, 34, 17); ctx.fill();
    ctx.strokeStyle = FUR_D; ctx.lineWidth = 4;
    for (const sx of [-24, -14]) { ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx + 4, 12); ctx.stroke(); }
    ctx.fillStyle = CREAM; ell(6, 18, 17, 13); ctx.fill();
    ell(-18, 31, 10, 6); ctx.fill(); ell(16, 31, 10, 6); ctx.fill();
    ctx.fillStyle = PINK; ell(-18, 33, 3, 1.8); ctx.fill(); ell(16, 33, 3, 1.8); ctx.fill();
    // راس
    ctx.save(); ctx.translate(8 + look * 3, -16);
    const earW = mood === 'scared' ? Math.sin(t * 28) * 1.5 : 0;
    for (const sd of [-1, 1]) {
      ctx.fillStyle = FUR; ctx.beginPath(); ctx.moveTo(sd * 8, -18); ctx.lineTo(sd * (27 + earW), -38); ctx.lineTo(sd * 28, -6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = PINK; ctx.beginPath(); ctx.moveTo(sd * 12, -17); ctx.lineTo(sd * (24 + earW), -31); ctx.lineTo(sd * 24, -10); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = FUR; ell(0, 0, 31, 26); ctx.fill();
    ctx.strokeStyle = FUR_D; ctx.lineWidth = 4;
    for (const sx of [-6, 0, 6]) { ctx.beginPath(); ctx.moveTo(sx, -25); ctx.lineTo(sx, -17 + Math.abs(sx) * 0.3); ctx.stroke(); }
    ctx.fillStyle = CREAM; ell(0, 11, 16, 11); ctx.fill();
    ctx.fillStyle = 'rgba(255,120,150,.45)'; ell(-20, 8, 6, 4); ctx.fill(); ell(20, 8, 6, 4); ctx.fill();
    const ex = look * 2.5;
    ctx.fillStyle = INK; ctx.strokeStyle = INK; ctx.lineWidth = 3.5;
    if (mood === 'happy') {
      for (const sx of [-12, 12]) { ctx.beginPath(); ctx.arc(sx + ex, -1, 6, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke(); }
      ctx.fillStyle = '#c8445f'; ell(0, 13, 6, 6); ctx.fill(); ctx.fillStyle = PINK; ell(0, 16, 4, 3); ctx.fill();
    } else if (mood === 'hurt') {
      for (const sd of [-1, 1]) { const cx = sd * 12 + ex; ctx.beginPath(); ctx.moveTo(cx - 5 * sd, -6); ctx.lineTo(cx + 5 * sd, -1); ctx.lineTo(cx - 5 * sd, 4); ctx.stroke(); }
      ctx.fillStyle = '#6cc6ff'; ell(-18, 10 + (t * 40 % 14), 3, 5); ctx.fill(); ell(18, 10 + ((t * 40 + 7) % 14), 3, 5); ctx.fill();
      ctx.fillStyle = '#ff5a5a'; ell(-14, -20, 5, 5); ctx.fill();
      ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 18, 5, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    } else if (mood === 'scared') {
      for (const sx of [-12, 12]) { ctx.fillStyle = '#fff'; ell(sx + ex, -1, 8.5, 9.5); ctx.fill(); ctx.lineWidth = 2.5; ctx.stroke(); ctx.fillStyle = INK; ell(sx + ex + look * 2, 0, 3.2, 3.6); ctx.fill(); }
      ctx.fillStyle = '#a8dcff'; ell(-28, -10, 3.5, 6); ctx.fill();
      ctx.strokeStyle = INK; ctx.lineWidth = 3; ell(0, 16, 3.5, 4); ctx.stroke();
    } else {
      const blink = (t % 3.4) < 0.12;
      for (const sx of [-12, 12]) {
        if (blink) { ctx.beginPath(); ctx.moveTo(sx - 6 + ex, 0); ctx.lineTo(sx + 6 + ex, 0); ctx.stroke(); continue; }
        ctx.fillStyle = INK; ell(sx + ex, -1, 7.5, 9); ctx.fill();
        ctx.fillStyle = '#fff'; ell(sx + ex + 2.5, -4.5, 3, 3.4); ctx.fill(); ell(sx + ex - 2.5, 3, 1.5, 1.5); ctx.fill();
      }
    }
    ctx.fillStyle = PINK; ctx.beginPath(); ctx.moveTo(-4.5, 6); ctx.lineTo(4.5, 6); ctx.lineTo(0, 10.5); ctx.closePath(); ctx.fill();
    if (mood === 'idle') {
      ctx.strokeStyle = INK; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(-4, 11, 4, 0.1, Math.PI - 0.6); ctx.stroke();
      ctx.beginPath(); ctx.arc(4, 11, 4, 0.6, Math.PI - 0.1); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(58,38,24,.55)'; ctx.lineWidth = 1.8;
    for (const sd of [-1, 1]) for (const dy of [-2, 4]) { ctx.beginPath(); ctx.moveTo(sd * 18, 9 + dy * 0.4); ctx.lineTo(sd * 36, 6 + dy); ctx.stroke(); }
    ctx.restore();
    ctx.restore();
  }
  function drawStroke(list, off, ang) {
    if (list.length < 2) return;
    ctx.save(); if (off) { ctx.translate(off.x, off.y); ctx.rotate(ang); }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,.15)'; ctx.lineWidth = T + 4; ctx.beginPath();
    list.forEach((p, i) => i ? ctx.lineTo(p.x, p.y + 3) : ctx.moveTo(p.x, p.y + 3)); ctx.stroke();
    ctx.strokeStyle = '#2b2b3a'; ctx.lineWidth = T; ctx.beginPath();
    list.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke();
    ctx.restore();
  }

  function drawPlay() {
    clouds();
    for (const w of water) drawLiquid(w, false);
    for (const w of lava) drawLiquid(w, true);
    for (const w of walls) drawWall(w);
    for (const s of spikes) drawSpikes(s);
    for (const c of crates) drawCrate(c);
    for (const r of rocks) drawRock(r);
    for (const h of hives) drawHive(h);
    for (const p of pets) {
      let mood = 'idle', look = 0, nearest = 1e9;
      for (const b of bees) { const d = Vector.magnitude(Vector.sub(b.position, p.position)); if (d < nearest) { nearest = d; look = Math.sign(b.position.x - p.position.x); } }
      if (phase === 'run' && nearest < 260) mood = 'scared';
      if (phase === 'won') mood = 'happy';
      if (phase === 'lost') mood = p === victim ? 'hurt' : 'scared';
      if (phase === 'draw' && hives.length) look = Math.sign(hives[0].x - p.position.x) * 0.5;
      drawCatAt(p.position.x, p.position.y, p.angle, mood, look);
    }
    for (const m of bombs) drawBomb(m);
    if (line) drawStroke(line.plugin.local, line.position, line.angle); else drawStroke(pts);
    for (const b of bees) drawBee(b);
    for (const w of water) drawLiquid(w, false, 0.35);
    drawFx();

    // HUD
    iconBtn(20, 24, 'back', () => { buzzStop(); screen = 'levels'; });
    iconBtn(W - 108, 24, 'restart', () => { buzzStop(); loadLevel(li); });
    text(T_(`مستوى ${li + 1}`, `Level ${li + 1}`), W / 2, 52, 44, '#fff', 'center', 900, 'rgba(0,0,0,.35)');
    const left = Math.max(0, 1 - inkUsed / lvl.ink);
    ctx.fillStyle = 'rgba(0,0,0,.25)'; rr(W / 2 - 170, 92, 340, 26, 13); ctx.fill();
    ctx.fillStyle = left > 0.6 ? '#ffd23f' : left > 0.3 ? '#ffa23f' : '#ff5f5f'; rr(W / 2 - 166, 96, Math.max(0, 332 * left), 18, 9); ctx.fill();
    for (const m of [0.6, 0.3]) { ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.fillRect(W / 2 - 166 + 332 * m - 1.5, 94, 3, 22); }
    if (phase === 'run' || (phase === 'lost' && runT > 0)) text(String(Math.ceil(timer)), W / 2, 200, 92, '#fff', 'center', 900, 'rgba(0,0,0,.35)');
    if (phase === 'draw') {
      if (lvl.tip) {
        text(T_(lvl.tip, lvl.tipEn || lvl.tip), W / 2, 200, 32, '#fff', 'center', 800, 'rgba(0,0,0,.45)');
        if (li === 0 && !drawing) {
          const p = pets[0], k = (clock % 2) / 2, a = Math.PI * (1.1 + k * 0.8);
          ctx.fillStyle = 'rgba(255,255,255,.9)'; ell(p.position.x + Math.cos(a) * 110, p.position.y + 20 + Math.sin(a) * 110, 18, 18); ctx.fill();
          ctx.strokeStyle = '#2b2b3a'; ctx.lineWidth = 4; ctx.stroke();
        }
      } else text(T_('ارسم خط واحد', 'Draw one line'), W / 2, 200, 32, 'rgba(255,255,255,.95)', 'center', 800, 'rgba(0,0,0,.3)');
    }
    if (phase === 'won' && endT > 0.9) panelWin();
    if (phase === 'lost' && endT > 1.3) panelLose();
  }

  function panel(h) {
    ctx.fillStyle = 'rgba(40,20,60,.45)'; ctx.fillRect(-offX / scale, -offY / scale, cvs.width / scale, cvs.height / scale);
    const y = (H - h) / 2 + 40;
    ctx.fillStyle = 'rgba(0,0,0,.2)'; rr(80, y + 10, W - 160, h, 40); ctx.fill();
    ctx.fillStyle = '#fffaf0'; rr(80, y, W - 160, h, 40); ctx.fill();
    return y;
  }
  let shownStars = 0;
  function panelWin() {
    const y = panel(600);
    const last = li === LEVELS.length - 1;
    text(last ? T_('خلّصت كل المستويات!', 'All levels done!') : (pets.length > 1 ? T_('برافو! القطط في أمان', 'The cats are safe!') : T_('برافو! القطة في أمان', 'The cat is safe!')), W / 2, y + 70, 42, '#2d7d32', 'center', 900);
    const k = Math.min(3, Math.floor((endT - 0.9) / 0.3));
    if (k > shownStars && shownStars < stars) { shownStars = k; if (shownStars <= stars) sfx.star(shownStars); }
    for (let i = 0; i < 3; i++) star(W / 2 + (i - 1) * 130, y + 190 - (i === 1 ? 20 : 0), i === 1 ? 62 : 52, i < Math.min(stars, k));
    drawCatAt(W / 2, y + 320, 0, 'happy', 0, 1.3);
    if (!last) button(W / 2 - 200, y + 400, 400, 96, T_('المستوى اللي بعده', 'Next level'), () => { shownStars = 0; loadLevel(li + 1); }, '#4caf50', 38);
    button(W / 2 - 200, y + (last ? 400 : 505), 190, 76, T_('إعادة', 'Replay'), () => { shownStars = 0; loadLevel(li); }, '#4a90e2', 32);
    button(W / 2 + 10, y + (last ? 400 : 505), 190, 76, T_('المستويات', 'Levels'), () => { shownStars = 0; screen = 'levels'; }, '#ffb020', 32);
  }
  function panelLose() {
    const y = panel(520);
    const m = { sting: ['النحل لسع القطة!', 'A bee stung the cat!'], spike: ['القطة وقعت على الشوك!', 'The cat hit the spikes!'], water: ['القطة وقعت في المية!', 'The cat fell in the water!'],
      lava: ['القطة وقعت في الحمم!', 'The cat fell in the lava!'], fall: ['القطة وقعت!', 'The cat fell!'], bomb: ['القنبلة فرقعت جنب القطة!', 'The bomb went off by the cat!'],
      rock: ['الصخرة خبطت القطة!', 'The rock hit the cat!'] }[loseWhy] || ['حاول تاني', 'Try again'];
    const msg = T_(m[0], m[1]);
    text(msg, W / 2, y + 80, 42, '#c62828', 'center', 900);
    drawCatAt(W / 2, y + 220, 0, 'hurt', 0, 1.5);
    button(W / 2 - 200, y + 310, 400, 96, T_('حاول تاني', 'Try again'), () => loadLevel(li), '#4caf50', 40);
    button(W / 2 - 200, y + 420, 400, 76, T_('المستويات', 'Levels'), () => { screen = 'levels'; }, '#ffb020', 32);
  }

  function drawMenu() {
    clouds();
    ctx.fillStyle = '#9b6a3c'; ctx.fillRect(-400, 1120, W + 800, 400);
    ctx.fillStyle = '#4caf50'; ctx.fillRect(-400, 1110, W + 800, 22);
    text(T_('احمي القطة', 'Cat Safe'), W / 2, 250, 104, '#fff', 'center', 900, '#e0702f');
    if (T_('a', 'b') === 'a') text('CAT SAFE', W / 2, 345, 44, '#fff6d0', 'center', 900, 'rgba(0,0,0,.25)');
    const cx = W / 2, cy = 720;
    drawCatAt(cx, cy + 60, 0, 'idle', 0, 2.6);
    ctx.lineCap = 'round'; ctx.strokeStyle = '#2b2b3a'; ctx.lineWidth = T;
    ctx.beginPath(); ctx.arc(cx, cy + 100, 185, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    for (let i = 0; i < 7; i++) {
      const a = clock * 1.3 + i * 0.9, r = 240 + Math.sin(clock * 2 + i) * 20;
      drawBee({ position: { x: cx + Math.cos(a) * r * 0.9, y: cy - 60 + Math.sin(a) * r * 0.45 - 80 }, velocity: { x: -Math.sin(a), y: Math.cos(a) * 0.5 }, plugin: { seed: i } });
    }
    button(W / 2 - 180, 960, 360, 120, T_('العب', 'Play'), () => { screen = 'levels'; }, '#4caf50', 60);
    iconBtn(W - 108, 24, 'sound', () => { save.sound = !save.sound; persist(); if (!save.sound) buzzStop(); });
    const total = save.stars.reduce((a, b) => a + (b || 0), 0);
    text(`★ ${total} / ${LEVELS.length * 3}`, 40, 68, 36, '#fff', 'left', 900, 'rgba(0,0,0,.3)');
    if (version) text(`v${version}`, W / 2, 1220, 24, 'rgba(255,255,255,.75)');
  }
  // شاشة المستويات بتسكرول لو المستويات كتير
  let lvScroll = 0, lvDrag = null;
  const LV = { cols: 5, size: 104, gap: 22, y0: 160 };
  const lvRows = () => Math.ceil(LEVELS.length / LV.cols);
  const lvMax = () => Math.max(0, LV.y0 + lvRows() * (LV.size + LV.gap + 6) + 40 - H);
  function drawLevels() {
    const x0 = (W - (LV.cols * LV.size + (LV.cols - 1) * LV.gap)) / 2;
    ctx.save(); ctx.translate(0, -lvScroll);
    LEVELS.forEach((_, i) => {
      const x = x0 + (i % LV.cols) * (LV.size + LV.gap), y = LV.y0 + Math.floor(i / LV.cols) * (LV.size + LV.gap + 6);
      const open = isUnlocked(i), st = save.stars[i] || 0;
      if (y - lvScroll < HUD - 20 || y - lvScroll > H) return;
      if (open) {
        button(x, y, LV.size, LV.size, String(i + 1), () => loadLevel(i), st ? '#4caf50' : '#ffb020', 40);
        buttons[buttons.length - 1].y -= lvScroll;
        for (let k = 0; k < 3; k++) star(x + LV.size / 2 + (k - 1) * 28, y + LV.size - 4, 13, k < st);
      } else {
        ctx.fillStyle = 'rgba(0,0,0,.18)'; rr(x, y, LV.size, LV.size, 26); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.7)'; rr(x + LV.size / 2 - 18, y + LV.size / 2 - 6, 36, 28, 6); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(x + LV.size / 2, y + LV.size / 2 - 8, 12, Math.PI, 0); ctx.stroke();
      }
    });
    ctx.restore();
    const g = ctx.createLinearGradient(0, 0, 0, HUD); g.addColorStop(0, 'rgba(143,208,255,1)'); g.addColorStop(1, 'rgba(143,208,255,0)');
    ctx.fillStyle = g; ctx.fillRect(-offX / scale, -offY / scale, cvs.width / scale, offY / scale + HUD);
    iconBtn(20, 24, 'back', () => { screen = 'menu'; });
    text(T_('المستويات', 'Levels'), W / 2, 70, 56, '#fff', 'center', 900, 'rgba(0,0,0,.3)');
  }
  on(cvs, 'pointerdown', (e) => { if (screen === 'levels') lvDrag = { y: toWorld(e).y, s: lvScroll, moved: false }; }, true);
  on(cvs, 'pointermove', (e) => {
    if (screen !== 'levels' || !lvDrag || !(e.buttons || e.pointerType === 'touch')) return;
    const dy = toWorld(e).y - lvDrag.y;
    if (Math.abs(dy) > 12) lvDrag.moved = true;
    lvScroll = Math.max(0, Math.min(lvMax(), lvDrag.s - dy));
  });
  on(doc, 'pointerup', () => { const d = lvDrag; lvDrag = null; if (screen === 'levels' && d && d.btn && !d.moved) { sfx.tap(); d.btn.fn(); } });
  on(cvs, 'wheel', (e) => { if (screen === 'levels') lvScroll = Math.max(0, Math.min(lvMax(), lvScroll + e.deltaY)); }, { passive: true });

  function render() {
    buttons = [];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    sky();
    ctx.setTransform(scale, 0, 0, scale, offX, offY);
    if (screen === 'menu') drawMenu();
    else if (screen === 'levels') drawLevels();
    else drawPlay();
    if (root.__updateReady && screen !== 'play') text(T_('في تحديث جديد — بيتطبق دلوقتي…', 'Updating to the new version…'), W / 2, 1180, 26, '#fff', 'center', 800, 'rgba(0,0,0,.4)');
  }

  let last = performance.now(), acc = 0;
  function frame(now) {
    if (dead) return;
    acc += Math.min(100, now - last) * speed; last = now;
    while (acc >= STEP) { step(STEP / 1000); acc -= STEP; }
    render();
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  // للمحدّث والاختبار
  return {
    destroy() {
      dead = true; cancelAnimationFrame(raf); buzzStop();
      cleanup.forEach((f) => { try { f(); } catch (e) { /* ignore */ } });
      if (ac) { try { ac.close(); } catch (e) { /* ignore */ } }
      cvs.remove();
    },
    setSpeed: (v) => { speed = v; },
    load: (i) => loadLevel(i),
    phase: () => phase + (phase === 'lost' ? ':' + loseWhy : ''),
    idle: () => screen !== 'play' || (phase === 'draw' && !drawing && pts.length === 0) || phase === 'won' || phase === 'lost',
    renderIcon(size, pad = 0) {
      const c = doc.createElement('canvas'); c.width = c.height = size;
      const k = c.getContext('2d'), saved = ctx, savedClock = clock; ctx = k; clock = 0.5;
      const g = k.createLinearGradient(0, 0, 0, size); g.addColorStop(0, '#8fd0ff'); g.addColorStop(1, '#ffe6f1');
      k.fillStyle = g; k.fillRect(0, 0, size, size);
      const s2 = size / 200 * (1 - pad * 2); k.setTransform(s2, 0, 0, s2, size * pad, size * pad);
      k.fillStyle = '#9b6a3c'; k.fillRect(-100, 162, 400, 200); k.fillStyle = '#4caf50'; k.fillRect(-100, 156, 400, 12);
      drawCatAt(104, 128, 0, 'idle', 0, 1.4);
      k.lineCap = 'round'; k.strokeStyle = '#2b2b3a'; k.lineWidth = 10;
      k.beginPath(); k.arc(102, 166, 116, Math.PI * 1.1, Math.PI * 1.9); k.stroke();
      drawBee({ position: { x: 38, y: 36 }, velocity: { x: 1, y: 0.3 }, plugin: { seed: 1 } });
      drawBee({ position: { x: 166, y: 46 }, velocity: { x: -1, y: 0.2 }, plugin: { seed: 2 } });
      ctx = saved; clock = savedClock;
      return c.toDataURL('image/png');
    },
  };
  }
  root.CatSafeGame = { mount };
})(typeof window !== 'undefined' ? window : globalThis);
