/* =====================================================================
   COSMIC CATCH — the Area 52 arcade game (home page)
   Catch the toppings the mothership drops, dodge the space rocks.
   ===================================================================== */
(() => {
  'use strict';
  const game = document.querySelector('[data-game]');
  if (!game) return;

  const canvas = game.querySelector('[data-game-canvas]');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  if (!ctx.roundRect) ctx.roundRect = function (x, y, w, h) { this.rect(x, y, w, h); }; // older browsers
  const overlay = game.querySelector('[data-game-overlay]');
  const panels = {
    start: game.querySelector('[data-panel="start"]'),
    paused: game.querySelector('[data-panel="paused"]'),
    over: game.querySelector('[data-panel="over"]'),
  };
  const $ = sel => game.querySelector(sel);
  const scoreEl = $('[data-game-score]');
  const livesEls = [...game.querySelectorAll('[data-game-lives] i')];
  const toastEl = $('[data-game-toast]');
  const bestEls = [$('[data-game-best]'), $('[data-game-best-final]')];
  const finalEl = $('[data-game-final]');
  const verdictEl = $('[data-game-verdict]');
  const bestBox = $('[data-game-best-box]');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- world (the logical size adapts to the screen: bigger sprites on phones) ---------- */
  let W = 800, H = 600, GROUND = H - 38;
  const TAU = Math.PI * 2;
  const FILL_MAX = 8;
  const SHAKE_COLOURS = ['#ff4d8d', '#a57bff', '#8eeaa9', '#ffc23d', '#7fcfff', '#d9a066'];
  const BEST_KEY = 'area52-cosmic-catch-best';

  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = arr => arr[(Math.random() * arr.length) | 0];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  let best = 0;
  try { best = Number(localStorage.getItem(BEST_KEY)) || 0; } catch (e) { /* storage unavailable */ }

  const ufo = new Image();
  ufo.src = 'assets/img/ufo-lime.png';

  let stars = [];
  const makeStars = () => {
    stars = Array.from({ length: Math.round(W * H / 4400) }, () => ({
      x: Math.random() * W, y: Math.random() * (GROUND - 20), r: rand(.4, 1.7),
      sp: rand(.6, 2.4), ph: rand(0, TAU), c: Math.random() < .15 ? '#ffc7e6' : (Math.random() < .2 ? '#e4ffb8' : '#ffffff'),
    }));
  };

  let state = 'ready';          // ready | playing | paused | over
  let t = 0, elapsed = 0, level = 1;
  let score = 0, lives = 3, combo = 0, mult = 1;
  let fill = 0, fillShown = 0, colourIndex = 0, cupColour = SHAKE_COLOURS[0], creamTimer = 0;
  let spawnTimer = 0, flash = 0, shakeAmt = 0, endTimer = 0;
  let items = [], particles = [], floaters = [];
  const ship = { x: W / 2, y: 100, beam: 0 };
  const cup = { x: W / 2, y: GROUND - 56, tw: 104, bw: 72, h: 108, target: W / 2 };
  const keys = { left: false, right: false };

  /* ---------- sizing (crisp on high-DPI screens) ---------- */
  let scale = 1;
  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    const newW = rect.width < 520 ? 560 : 800;
    const newH = Math.round(newW * rect.height / rect.width);
    if (newW !== W || newH !== H || !stars.length) {
      const kx = newW / W;
      W = newW; H = newH; GROUND = H - 38;
      cup.x *= kx; cup.target *= kx;
      cup.y = GROUND - cup.h / 2 - 4;
      makeStars();
    }
    scale = canvas.width / W;
    render();
  };

  /* ---------- UI helpers ---------- */
  const showPanel = name => {
    Object.entries(panels).forEach(([key, el]) => { if (el) el.hidden = key !== name; });
    overlay.classList.toggle('is-hidden', !name);
  };
  const setScore = v => { score = v; scoreEl.textContent = String(score); };
  const setLives = v => { lives = v; livesEls.forEach((el, i) => el.classList.toggle('is-lost', i >= lives)); };
  const setBest = () => bestEls.forEach(el => { if (el) el.textContent = String(best); });
  let toastTimer = 0;
  const toast = text => {
    toastEl.textContent = text;
    toastEl.classList.remove('is-on');
    void toastEl.offsetWidth; // restart the animation
    toastEl.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-on'), 1500);
  };
  setBest();

  /* ---------- game flow ---------- */
  const startGame = () => {
    t = 0; elapsed = 0; level = 1; combo = 0; mult = 1; fill = 0; fillShown = 0; creamTimer = 0;
    colourIndex = 0; cupColour = SHAKE_COLOURS[0];
    spawnTimer = .6; flash = 0; shakeAmt = 0; endTimer = 0;
    items = []; particles = []; floaters = [];
    cup.x = cup.target = W / 2;
    setScore(0); setLives(3);
    state = 'playing';
    game.classList.add('is-playing');
    showPanel(null);
    canvas.focus?.({ preventScroll: true });
    ensureLoop();
  };
  const pause = () => {
    if (state !== 'playing') return;
    state = 'paused';
    game.classList.remove('is-playing');
    keys.left = keys.right = false;
    showPanel('paused');
  };
  const resume = () => {
    if (state !== 'paused') return;
    state = 'playing';
    game.classList.add('is-playing');
    showPanel(null);
    ensureLoop();
  };
  const gameOver = () => {
    state = 'over';
    game.classList.remove('is-playing');
    const isBest = score > best;
    if (isBest) { best = score; try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) { /* ignore */ } }
    setBest();
    finalEl.textContent = String(score);
    bestBox.classList.toggle('is-best', isBest && score > 0);
    verdictEl.textContent = isBest && score > 0 ? 'New high score!'
      : score >= 700 ? 'Galactic legend!'
      : score >= 300 ? 'Out of this world!'
      : score >= 100 ? 'Shake-tastic!' : 'Nice try, earthling!';
    showPanel('over');
  };

  game.querySelectorAll('[data-game-start]').forEach(btn => btn.addEventListener('click', startGame));
  $('[data-game-resume]')?.addEventListener('click', resume);

  /* ---------- input ---------- */
  const inView = () => { const r = game.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; };
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (state === 'playing') {
      if (k === 'arrowleft' || k === 'a') { keys.left = true; e.preventDefault(); }
      if (k === 'arrowright' || k === 'd') { keys.right = true; e.preventDefault(); }
      if (k === 'p' || k === 'escape') { e.preventDefault(); pause(); }
    } else if (state === 'paused' && (k === 'p' || k === 'escape') && inView()) {
      e.preventDefault(); resume();
    }
  });
  window.addEventListener('keyup', e => {
    const k = e.key.toLowerCase();
    if (k === 'arrowleft' || k === 'a') keys.left = false;
    if (k === 'arrowright' || k === 'd') keys.right = false;
  });
  const pointerToWorld = e => {
    const r = canvas.getBoundingClientRect();
    return ((e.clientX - r.left) / r.width) * W;
  };
  canvas.addEventListener('pointermove', e => { if (state === 'playing') cup.target = pointerToWorld(e); });
  canvas.addEventListener('pointerdown', e => {
    if (state !== 'playing') return;
    cup.target = pointerToWorld(e);
    canvas.setPointerCapture?.(e.pointerId);
  });

  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  /* ---------- spawning ---------- */
  const TYPES = {
    cherry: { r: 18, pts: 10, good: true },
    cookie: { r: 19, pts: 10, good: true },
    choc: { r: 17, pts: 10, good: true },
    berry: { r: 18, pts: 10, good: true },
    star: { r: 20, pts: 50, good: true },
    rock: { r: 24, pts: 0, good: false },
  };
  const spawn = () => {
    const rockChance = Math.min(.12 + (level - 1) * .035, .36);
    let type;
    if (Math.random() < rockChance) type = 'rock';
    else if (Math.random() < .055) type = 'star';
    else type = pick(['cherry', 'cookie', 'choc', 'berry']);
    const def = TYPES[type];
    items.push({
      type, r: def.r, x: clamp(ship.x + rand(-26, 26), 30, W - 30), y: ship.y + 26,
      vx: rand(-40, 40), vy: 90 + level * 14, rot: rand(0, TAU), vr: rand(-2.5, 2.5), seed: Math.random(),
    });
    ship.beam = 1;
  };

  /* ---------- effects ---------- */
  const burst = (x, y, colour, n = 16, power = 220) => {
    for (let i = 0; i < n && particles.length < 260; i++) {
      const a = rand(0, TAU), s = rand(power * .3, power);
      particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 90, life: rand(.45, .9), max: .9, r: rand(1.6, 4.2), c: colour });
    }
  };
  const floatText = (x, y, text, c = '#b8ff3c') => floaters.push({ x, y, text, c, life: 1 });

  /* ---------- update ---------- */
  const update = dt => {
    t += dt;
    if (state === 'playing') elapsed += dt;
    const newLevel = 1 + Math.floor(elapsed / 14);
    if (state === 'playing' && newLevel > level) { level = newLevel; toast(`Level ${level}`); }

    // mothership drifts across the sky
    ship.x = W / 2 + Math.sin(t * .85) * (W / 2 - 140) + Math.sin(t * 2.1) * 30;
    ship.beam = Math.max(0, ship.beam - dt * 3);

    // the cup follows keys or the pointer/finger
    if (state === 'playing') {
      const speed = 560;
      if (keys.left || keys.right) {
        cup.x += ((keys.right ? 1 : 0) - (keys.left ? 1 : 0)) * speed * dt;
        cup.target = cup.x;
      } else {
        cup.x += (cup.target - cup.x) * Math.min(1, dt * 14);
      }
      cup.x = clamp(cup.x, cup.tw / 2 + 6, W - cup.tw / 2 - 6);

      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawn();
        spawnTimer = Math.max(.36, .95 - (level - 1) * .075) * rand(.75, 1.2);
      }
    }

    const top = cup.y - cup.h / 2;
    const maxV = 250 + level * 34, accel = 250 + level * 26;
    for (const it of items) {
      it.vy = Math.min(maxV, it.vy + accel * dt);
      it.x += it.vx * dt; it.y += it.vy * dt; it.rot += it.vr * dt;
      if (it.x < it.r || it.x > W - it.r) { it.vx *= -1; it.x = clamp(it.x, it.r, W - it.r); }
      if (it.done || state !== 'playing') continue;

      const dx = Math.abs(it.x - cup.x);
      if (TYPES[it.type].good) {
        // caught when it drops into the cup's mouth
        if (it.y + it.r * .4 >= top && it.y - it.r <= top + 18 && dx <= cup.tw / 2 - 2) {
          it.done = true;
          combo += 1;
          const newMult = Math.min(3, 1 + Math.floor(combo / 10));
          if (newMult > mult) toast(`Combo x${newMult}!`);
          mult = newMult;
          const pts = TYPES[it.type].pts * mult;
          setScore(score + pts);
          fill += it.type === 'star' ? 2 : 1;
          floatText(it.x, top - 10, `+${pts}`, it.type === 'star' ? '#ffd23f' : '#b8ff3c');
          burst(it.x, top + 6, it.type === 'star' ? '#ffd23f' : cupColour, it.type === 'star' ? 26 : 14);
          if (fill >= FILL_MAX) {
            fill = 0;
            creamTimer = 1.1;
            setScore(score + 100 * mult);
            toast(`Shake complete! +${100 * mult}`);
            burst(cup.x, top - 10, '#fff8f0', 34, 300);
            burst(cup.x, top - 10, cupColour, 24, 260);
            colourIndex = (colourIndex + 1) % SHAKE_COLOURS.length;
            setTimeout(() => { cupColour = SHAKE_COLOURS[colourIndex]; }, 500);
          }
        }
      } else {
        // a space rock hits the cup
        const hitY = it.y + it.r * .7 >= top && it.y - it.r * .7 <= cup.y + cup.h / 2;
        if (hitY && dx <= cup.tw / 2 + it.r * .55) {
          it.done = true;
          combo = 0; mult = 1;
          setLives(lives - 1);
          flash = 1;
          if (!reduceMotion) shakeAmt = 14;
          burst(it.x, it.y, '#ff8a3d', 22, 260);
          burst(it.x, it.y, '#8a8399', 18, 200);
          floatText(it.x, top - 14, 'Ouch!', '#ff8cc6');
          if (lives <= 0) { state = 'ending'; endTimer = .9; game.classList.remove('is-playing'); }
        }
      }
    }
    // missed toppings break the combo
    items = items.filter(it => {
      if (it.done) return false;
      if (it.y - it.r > H) { if (TYPES[it.type].good && state === 'playing') { combo = 0; mult = 1; } return false; }
      return true;
    });

    for (const p of particles) { p.vy += 520 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
    particles = particles.filter(p => p.life > 0);
    for (const f of floaters) { f.y -= 46 * dt; f.life -= dt * 1.1; }
    floaters = floaters.filter(f => f.life > 0);

    fillShown += (fill - fillShown) * Math.min(1, dt * 8);
    creamTimer = Math.max(0, creamTimer - dt);
    flash = Math.max(0, flash - dt * 2.4);
    shakeAmt = Math.max(0, shakeAmt - dt * 40);

    if (state === 'ending') { endTimer -= dt; if (endTimer <= 0) gameOver(); }
  };

  /* ---------- drawing ---------- */
  const drawBackground = () => {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#08061f'); sky.addColorStop(.55, '#150d3a'); sky.addColorStop(1, '#2c0f40');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);

    const neb = ctx.createRadialGradient(W * .84, H * .7, 10, W * .84, H * .7, 260);
    neb.addColorStop(0, 'rgba(255,61,154,.32)'); neb.addColorStop(1, 'rgba(255,61,154,0)');
    ctx.fillStyle = neb; ctx.fillRect(0, 0, W, H);
    const neb2 = ctx.createRadialGradient(W * .12, H * .3, 10, W * .12, H * .3, 240);
    neb2.addColorStop(0, 'rgba(139,92,246,.28)'); neb2.addColorStop(1, 'rgba(139,92,246,0)');
    ctx.fillStyle = neb2; ctx.fillRect(0, 0, W, H);

    for (const s of stars) {
      ctx.globalAlpha = .3 + .7 * (.5 + .5 * Math.sin(t * s.sp + s.ph));
      ctx.fillStyle = s.c;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // ringed planet
    ctx.save();
    ctx.translate(W * .86, H * .62);
    const pg = ctx.createRadialGradient(-12, -14, 4, 0, 0, 40);
    pg.addColorStop(0, '#ffd2ea'); pg.addColorStop(.5, '#ff5fae'); pg.addColorStop(1, '#5d1450');
    ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(0, 0, 38, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,210,63,.75)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(0, 0, 66, 15, -.35, 0, TAU); ctx.stroke();
    ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(0, 0, 38, Math.PI + .35, TAU + .35); ctx.fill();
    ctx.restore();

    // synthwave ground
    const ground = ctx.createLinearGradient(0, GROUND, 0, H);
    ground.addColorStop(0, 'rgba(184,255,60,.16)'); ground.addColorStop(1, 'rgba(184,255,60,0)');
    ctx.fillStyle = ground; ctx.fillRect(0, GROUND, W, H - GROUND);
    ctx.strokeStyle = 'rgba(184,255,60,.75)'; ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(184,255,60,.8)'; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.moveTo(0, GROUND); ctx.lineTo(W, GROUND); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(184,255,60,.16)'; ctx.lineWidth = 1;
    for (let i = -12; i <= 12; i++) { ctx.beginPath(); ctx.moveTo(W / 2 + i * 38, GROUND); ctx.lineTo(W / 2 + i * 120, H); ctx.stroke(); }
    for (let j = 1; j <= 3; j++) { const y = GROUND + j * j * 4; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  };

  const drawShip = () => {
    const w = 204, h = w * 131 / 352;
    const x = ship.x, y = ship.y + Math.sin(t * 2.2) * 5;
    const glow = ctx.createRadialGradient(x, y + 18, 4, x, y + 18, 130);
    glow.addColorStop(0, 'rgba(184,255,60,.3)'); glow.addColorStop(1, 'rgba(184,255,60,0)');
    ctx.fillStyle = glow; ctx.fillRect(x - 140, y - 60, 280, 220);
    if (ship.beam > 0) {
      ctx.save();
      ctx.globalAlpha = ship.beam * .85;
      const by = y + h * .3;
      const beam = ctx.createLinearGradient(0, by, 0, by + 150);
      beam.addColorStop(0, 'rgba(220,255,140,.95)'); beam.addColorStop(1, 'rgba(184,255,60,0)');
      ctx.fillStyle = beam;
      ctx.beginPath(); ctx.moveTo(x - 20, by); ctx.lineTo(x + 20, by); ctx.lineTo(x + 62, by + 150); ctx.lineTo(x - 62, by + 150); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    if (ufo.complete && ufo.naturalWidth) {
      ctx.drawImage(ufo, x - w / 2, y - h / 2, w, h);
    } else {
      ctx.fillStyle = '#6b6880';
      ctx.beginPath(); ctx.ellipse(x, y + 6, w / 2, h / 4, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#9b98b0';
      ctx.beginPath(); ctx.ellipse(x, y - 6, w / 5, h / 3, 0, Math.PI, TAU); ctx.fill();
    }
  };

  const shapes = {
    cherry(r) {
      ctx.strokeStyle = '#3d6b12'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(1, -r * .75); ctx.quadraticCurveTo(3, -r * 1.7, r * .95, -r * 1.95); ctx.stroke();
      const g = ctx.createRadialGradient(-r * .35, -r * .35, r * .1, 0, 0, r);
      g.addColorStop(0, '#ff7a96'); g.addColorStop(.5, '#e0123f'); g.addColorStop(1, '#850626');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.beginPath(); ctx.ellipse(-r * .36, -r * .4, r * .28, r * .17, -.6, 0, TAU); ctx.fill();
    },
    cookie(r) {
      ctx.fillStyle = '#f3ece2'; ctx.beginPath(); ctx.arc(2.5, 2.5, r, 0, TAU); ctx.fill();
      ctx.fillStyle = '#2e2320'; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#51403a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, r * .66, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, r * .28, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#51403a';
      for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; ctx.beginPath(); ctx.arc(Math.cos(a) * r * .84, Math.sin(a) * r * .84, 1.5, 0, TAU); ctx.fill(); }
    },
    choc(r) {
      ctx.fillStyle = '#4a2410';
      ctx.beginPath(); ctx.roundRect(-r, -r * .8, r * 2, r * 1.6, 5); ctx.fill();
      ctx.fillStyle = '#6b3a1c';
      ctx.beginPath(); ctx.roundRect(-r + 3, -r * .8 + 3, r * 2 - 6, r * 1.6 - 6, 3); ctx.fill();
      ctx.strokeStyle = '#3a1a0a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, -r * .8 + 3); ctx.lineTo(0, r * .8 - 3); ctx.moveTo(-r + 3, 0); ctx.lineTo(r - 3, 0); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.fillRect(-r + 5, -r * .8 + 5, r * .7, 3);
    },
    berry(r) {
      const g = ctx.createRadialGradient(-r * .3, -r * .2, 2, 0, 0, r * 1.2);
      g.addColorStop(0, '#ff6a7f'); g.addColorStop(1, '#c8102e');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(0, -r * .85);
      ctx.bezierCurveTo(r * 1.15, -r * .95, r * 1.05, r * .35, 0, r * 1.05);
      ctx.bezierCurveTo(-r * 1.05, r * .35, -r * 1.15, -r * .95, 0, -r * .85); ctx.fill();
      ctx.fillStyle = '#ffe08a';
      [[-.4, -.2], [.35, -.3], [0, .15], [-.3, .45], [.32, .4], [0, -.5]].forEach(([a, b]) => { ctx.beginPath(); ctx.ellipse(a * r, b * r, 1.3, 2, 0, 0, TAU); ctx.fill(); });
      ctx.fillStyle = '#35b24f';
      ctx.beginPath();
      for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i - 2) * .55; ctx.moveTo(0, -r * .8); ctx.lineTo(Math.cos(a) * r * .75, -r * .8 + Math.sin(a) * r * .45 - 2); }
      ctx.lineWidth = 4; ctx.strokeStyle = '#35b24f'; ctx.lineCap = 'round'; ctx.stroke();
    },
    star(r) {
      ctx.shadowColor = 'rgba(255,210,63,.95)'; ctx.shadowBlur = 18;
      const g = ctx.createRadialGradient(-r * .2, -r * .3, 2, 0, 0, r);
      g.addColorStop(0, '#fff6c2'); g.addColorStop(.6, '#ffd23f'); g.addColorStop(1, '#e59b0c');
      ctx.fillStyle = g; ctx.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5; const rr = i % 2 ? r * .45 : r; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      ctx.closePath(); ctx.fill();
      ctx.shadowBlur = 0;
    },
    rock(r, it) {
      // fiery trail (drawn in world space, above the rock)
      ctx.save(); ctx.rotate(-it.rot);
      const trail = ctx.createLinearGradient(0, -r * 3.2, 0, 0);
      trail.addColorStop(0, 'rgba(255,120,40,0)'); trail.addColorStop(1, 'rgba(255,150,60,.75)');
      ctx.fillStyle = trail;
      ctx.beginPath(); ctx.moveTo(-r * .7, -r * .1); ctx.lineTo(0, -r * 3.4); ctx.lineTo(r * .7, -r * .1); ctx.closePath(); ctx.fill();
      ctx.restore();
      const g = ctx.createRadialGradient(-r * .3, -r * .3, 2, 0, 0, r * 1.1);
      g.addColorStop(0, '#a49cb4'); g.addColorStop(1, '#4b4459');
      ctx.fillStyle = g; ctx.beginPath();
      for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; const rr = r * (.78 + .22 * Math.sin(i * 2.7 + it.seed * 10)); ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(30,24,40,.45)';
      ctx.beginPath(); ctx.arc(-r * .25, -r * .1, r * .22, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(r * .3, r * .28, r * .15, 0, TAU); ctx.fill();
    },
  };

  const drawItems = () => {
    for (const it of items) {
      ctx.save();
      ctx.translate(it.x, it.y);
      ctx.rotate(it.rot);
      shapes[it.type](it.r, it);
      ctx.restore();
    }
  };

  const glassPath = (inset = 0) => {
    const { x, y, tw, bw, h } = cup;
    const top = y - h / 2 + inset, bot = y + h / 2 - inset;
    const tl = x - tw / 2 + inset, tr = x + tw / 2 - inset;
    const bl = x - bw / 2 + inset, br = x + bw / 2 - inset;
    ctx.beginPath();
    ctx.moveTo(tl, top); ctx.lineTo(tr, top);
    ctx.lineTo(br + 2, bot - 10); ctx.quadraticCurveTo(br, bot, br - 10, bot);
    ctx.lineTo(bl + 10, bot); ctx.quadraticCurveTo(bl, bot, bl - 2, bot - 10);
    ctx.closePath();
  };

  const drawCup = () => {
    const { x, y, tw, h } = cup;
    const top = y - h / 2, bot = y + h / 2;
    // shadow + glow on the ground
    const sh = ctx.createRadialGradient(x, GROUND + 4, 2, x, GROUND + 4, 70);
    sh.addColorStop(0, 'rgba(184,255,60,.35)'); sh.addColorStop(1, 'rgba(184,255,60,0)');
    ctx.fillStyle = sh; ctx.fillRect(x - 80, GROUND - 20, 160, 50);

    // straw
    ctx.save();
    ctx.translate(x + 14, top + 10); ctx.rotate(.22);
    ctx.fillStyle = '#ff3d9a'; ctx.fillRect(-5, -78, 10, 80);
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.moveTo(-5, -74 + i * 11); ctx.lineTo(5, -80 + i * 11); ctx.lineTo(5, -75 + i * 11); ctx.lineTo(-5, -69 + i * 11); ctx.closePath(); ctx.fill(); }
    ctx.restore();

    // glass back
    glassPath(); ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fill();

    // liquid with a wobbly surface
    ctx.save();
    glassPath(4); ctx.clip();
    const level01 = .14 + .86 * clamp(fillShown / FILL_MAX, 0, 1);
    const ly = bot - 4 - (h - 8) * level01;
    ctx.fillStyle = cupColour;
    ctx.beginPath(); ctx.moveTo(x - tw / 2, bot);
    for (let i = 0; i <= 24; i++) { const px = x - tw / 2 + (tw * i) / 24; ctx.lineTo(px, ly + Math.sin(t * 6 + i * .7) * 2.4); }
    ctx.lineTo(x + tw / 2, bot); ctx.closePath(); ctx.fill();
    const shade = ctx.createLinearGradient(x - tw / 2, 0, x + tw / 2, 0);
    shade.addColorStop(0, 'rgba(255,255,255,.3)'); shade.addColorStop(.3, 'rgba(255,255,255,0)'); shade.addColorStop(1, 'rgba(0,0,0,.3)');
    ctx.fillStyle = shade; ctx.fillRect(x - tw / 2, top, tw, h);
    ctx.restore();

    // sticker
    ctx.fillStyle = '#0d0a1a'; ctx.beginPath(); ctx.arc(x, y + 18, 15, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#b8ff3c'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#b8ff3c';
    ctx.beginPath(); ctx.moveTo(x, y + 9);
    ctx.bezierCurveTo(x + 9, y + 9, x + 9, y + 22, x, y + 28);
    ctx.bezierCurveTo(x - 9, y + 22, x - 9, y + 9, x, y + 9); ctx.fill();
    ctx.fillStyle = '#0d0a1a';
    ctx.beginPath(); ctx.ellipse(x - 3.4, y + 17, 2.8, 1.7, .5, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x + 3.4, y + 17, 2.8, 1.7, -.5, 0, TAU); ctx.fill();

    // glass rim + highlights
    glassPath(); ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.beginPath(); ctx.moveTo(x - tw / 2 + 9, top + 10); ctx.lineTo(x - tw / 2 + 15, top + 10); ctx.lineTo(x - tw / 2 + 22, bot - 12); ctx.lineTo(x - tw / 2 + 17, bot - 12); ctx.closePath(); ctx.fill();

    // whipped cream pops up when a shake is completed
    if (creamTimer > 0) {
      const k = Math.min(1, creamTimer * 3) * (creamTimer < .25 ? creamTimer / .25 : 1);
      ctx.save(); ctx.globalAlpha = k; ctx.fillStyle = '#fff8f0';
      [[-28, 2, 16], [-10, -4, 18], [10, -4, 18], [28, 2, 16], [0, -18, 15], [0, -32, 9]].forEach(([dx, dy, r]) => { ctx.beginPath(); ctx.arc(x + dx, top + dy, r, 0, TAU); ctx.fill(); });
      ctx.fillStyle = '#d8113f'; ctx.beginPath(); ctx.arc(x + 2, top - 44, 8, 0, TAU); ctx.fill();
      ctx.restore();
    }

    // fill meter (little dots above the cup)
    for (let i = 0; i < FILL_MAX; i++) {
      ctx.fillStyle = i < fill ? '#b8ff3c' : 'rgba(255,255,255,.18)';
      ctx.beginPath(); ctx.arc(x - ((FILL_MAX - 1) * 9) / 2 + i * 9, bot + 16, 2.6, 0, TAU); ctx.fill();
    }
  };

  const drawFx = () => {
    for (const p of particles) {
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.font = '800 24px Unbounded, "DM Sans", sans-serif';
    for (const f of floaters) {
      ctx.globalAlpha = clamp(f.life, 0, 1);
      ctx.fillStyle = f.c; ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;
    if (mult > 1 && state === 'playing') {
      ctx.textAlign = 'left'; ctx.font = '800 16px Unbounded, "DM Sans", sans-serif';
      ctx.fillStyle = '#ffd23f'; ctx.fillText(`x${mult} combo`, 22, 82);
    }
    if (flash > 0) {
      const v = ctx.createRadialGradient(W / 2, H / 2, H * .2, W / 2, H / 2, H * .8);
      v.addColorStop(0, 'rgba(255,40,90,0)'); v.addColorStop(1, `rgba(255,40,90,${.55 * flash})`);
      ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
    }
  };

  function render() {
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (shakeAmt > 0) ctx.translate(rand(-shakeAmt, shakeAmt), rand(-shakeAmt, shakeAmt));
    drawBackground();
    drawShip();
    drawItems();
    drawCup();
    drawFx();
  }

  /* ---------- loop: runs only while the game is on screen ---------- */
  let raf = 0, last = 0, visible = false;
  const frame = now => {
    raf = 0;
    const dt = Math.min(.033, (now - (last || now)) / 1000);
    last = now;
    if (state !== 'paused') update(dt);
    render();
    const idleStill = reduceMotion && (state === 'ready' || state === 'over');
    if (visible && !idleStill && state !== 'paused') raf = requestAnimationFrame(frame);
  };
  function ensureLoop() {
    if (!raf && visible) { last = 0; raf = requestAnimationFrame(frame); }
  }

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(entries => {
      entries.forEach(entry => {
        visible = entry.isIntersecting;
        if (visible) ensureLoop();
        else if (state === 'playing') pause();
      });
    }, { threshold: .2 }).observe(game);
  } else {
    visible = true; ensureLoop();
  }

  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas);
  else window.addEventListener('resize', resize);
  ufo.addEventListener('load', () => render());
  if (document.fonts) document.fonts.ready.then(() => render());
  resize();
  showPanel('start');
})();
