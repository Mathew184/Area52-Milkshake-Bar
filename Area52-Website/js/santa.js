/* =====================================================================
   SAVE SANTA — live rescue tracker (santa.html)
   Reads the numbers the owner saves at /admin/ (from /api/santa on Vercel).
   Until the owner page is set up, it reads data/santa-tracker.json instead.
   Santa's position = Nice shakes minus Naughty shakes, out of the goal.
   ===================================================================== */
(() => {
  'use strict';
  if (!document.body.hasAttribute('data-santa-page')) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DURATION = reduceMotion ? 0 : 3400; // matches the CSS transition on Santa
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fmt = n => new Intl.NumberFormat('en-ZA').format(n);
  const setText = (sel, text) => $$(sel).forEach(el => { el.textContent = text; });

  const rescue = $('[data-rescue]');
  const DEFAULT_LOOK = { shake: '#ffd2dc', drip: '#e3193f', straw: '#e3193f', top: 'top-candycane' };
  const isHex = v => typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v);
  const isTop = v => typeof v === 'string' && /^top-[a-z]+$/.test(v) && !!document.getElementById(v);

  /* ---------- data ---------- */
  const normalise = raw => {
    const d = raw && typeof raw === 'object' ? raw : {};
    const count = v => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 0 ? n : 0; };
    return {
      goal: Math.max(1, count(d.goal) || 200),
      nice: count(d.nice),
      naughty: count(d.naughty),
      deadline: typeof d.deadline === 'string' ? d.deadline : '',
      updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : '',
      shakes: Array.isArray(d.shakes) ? d.shakes.filter(s => s && typeof s.name === 'string' && s.name.trim()).slice(0, 12) : [],
    };
  };

  const embedded = () => {
    try { return JSON.parse($('#santa-data').textContent); } catch (e) { return {}; }
  };

  const pause = attempt => new Promise(r => setTimeout(r, 900 * (attempt + 1)));
  const NOT_SET_UP = 'not-set-up';

  // The numbers saved on the owner page. "?fresh" on the page address skips the 10-second copy Vercel keeps.
  async function fromOwnerPage() {
    const fresh = new URLSearchParams(location.search).has('fresh');
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(`/api/santa${fresh ? `?t=${Date.now()}` : ''}`, { cache: 'no-store' });
        if (res.status === 404 || res.status === 503) return NOT_SET_UP;
        if (res.ok) {
          const data = await res.json().catch(() => null);
          return data && typeof data === 'object' ? normalise(data) : NOT_SET_UP;
        }
      } catch (e) { /* network hiccup: try again */ }
      await pause(attempt);
    }
    return null;
  }

  async function fromFile() {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(`data/santa-tracker.json?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) return normalise(await res.json());
      } catch (e) { /* network hiccup: try again */ }
      await pause(attempt);
    }
    return null;
  }

  async function getData() {
    // Opened straight from a computer folder: browsers block reading files, so use the copy in the page
    if (location.protocol === 'file:') return normalise(embedded());
    const live = await fromOwnerPage();
    return live === NOT_SET_UP ? fromFile() : live;
  }

  /* ---------- small helpers ---------- */
  const formatDate = (iso, options) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', ...options }).format(d);
  };

  function timeLeft(deadline) {
    const end = new Date(deadline);
    if (Number.isNaN(end.getTime())) return { value: '–', note: 'Until Christmas', over: false };
    const ms = end.getTime() - Date.now();
    if (ms <= 0) return { value: '0', note: 'The mission has ended', over: true };
    const days = Math.floor(ms / 86400000);
    if (days >= 1) return { value: fmt(days), note: days === 1 ? 'day to go' : 'days to go', over: false };
    return { value: `${Math.max(1, Math.ceil(ms / 3600000))}h`, note: 'Last day of the mission!', over: false };
  }

  function statusFor(d, p, net, over) {
    const toGo = fmt(Math.max(0, d.goal - net));
    if (p >= 1) return { cls: 'is-saved', text: 'Santa is saved! Thank you, Lydenburg. Christmas is back on track!' };
    if (over) return { cls: 'is-warning', text: `The mission has ended. Lydenburg brought Santa ${fmt(Math.max(net, 0))} of ${fmt(d.goal)} steps home.` };
    if (net <= 0 && d.naughty > 0) return { cls: 'is-warning', text: 'Uh-oh! The Naughty list is winning. Santa is stuck on the mothership!' };
    if (net <= 0) return { cls: '', text: 'Santa is up on the mothership. Order a Nice shake to start the rescue!' };
    if (p < 0.5) return { cls: '', text: `Santa is on his way down. ${toGo} more Nice shakes to go!` };
    if (p < 0.9) return { cls: '', text: `More than halfway home! Only ${toGo} Nice shakes to go.` };
    return { cls: '', text: `Almost there! Santa can see Lydenburg. Just ${toGo} to go!` };
  }

  function countTo(el, from, to, duration) {
    if (!el) return;
    if (!duration || from === to) { el.textContent = fmt(to); return; }
    const start = performance.now();
    const step = now => {
      const t = clamp((now - start) / duration, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = fmt(Math.round(from + (to - from) * eased));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function whenVisible(el, fn) {
    if (!el || !('IntersectionObserver' in window)) { fn(); return; }
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { io.disconnect(); fn(); }
    }, { threshold: 0.35 });
    io.observe(el);
  }

  /* ---------- rendering ---------- */
  function renderScale(goal) {
    const list = $('[data-scale]');
    if (!list) return;
    list.textContent = '';
    for (let i = 0; i <= 4; i++) {
      const li = document.createElement('li');
      li.style.setProperty('--t', String(i / 4));
      li.textContent = fmt(Math.round((goal * i) / 4)) + (i === 4 ? ' ★' : '');
      if (i === 4) li.classList.add('is-goal');
      list.appendChild(li);
    }
  }

  function shakeItem(s) {
    const look = s.look && typeof s.look === 'object' ? s.look : {};
    const li = document.createElement('li');
    li.className = 'xshake';
    li.style.setProperty('--shake', isHex(look.shake) ? look.shake : DEFAULT_LOOK.shake);
    li.style.setProperty('--drip', isHex(look.drip) ? look.drip : DEFAULT_LOOK.drip);
    li.style.setProperty('--straw', isHex(look.straw) ? look.straw : DEFAULT_LOOK.straw);
    const top = isTop(look.top) ? look.top : DEFAULT_LOOK.top;
    li.innerHTML =
      '<div class="xshake__art"><svg viewBox="0 0 200 280" aria-hidden="true"><use href="#shake"/><use href="#' + top + '"/></svg></div>' +
      '<div class="xshake__body"><div class="xshake__top"><h4></h4><span class="price"></span></div><p></p></div>';
    li.querySelector('h4').textContent = s.name.trim();
    const price = li.querySelector('.price');
    const p = typeof s.price === 'string' ? s.price.trim() : '';
    if (p) price.textContent = p;
    else { price.textContent = 'Ask in store'; price.classList.add('price--ask'); }
    li.querySelector('p').textContent = typeof s.description === 'string' ? s.description : '';
    return li;
  }

  function renderShakes(shakes) {
    ['nice', 'naughty'].forEach(list => {
      const ul = $(`[data-list="${list}"]`);
      if (!ul) return;
      ul.textContent = '';
      shakes.filter(s => (s.list === 'naughty' ? 'naughty' : 'nice') === list).forEach(s => ul.appendChild(shakeItem(s)));
      if (!ul.children.length) {
        const li = document.createElement('li');
        li.className = 'xshake__empty';
        li.textContent = 'Landing soon. Ask the crew in store!';
        ul.appendChild(li);
      }
    });
  }

  /* ---------- falling snow + celebration confetti ---------- */
  function sky(canvas) {
    const api = { burst() {} };
    if (!canvas || reduceMotion) return api;
    const ctx = canvas.getContext('2d');
    if (!ctx) return api;
    let w = 0, h = 0, flakes = [], bits = [], raf = 0, last = 0, visible = false;
    const COLOURS = ['#b8ff3c', '#ff3d9a', '#ffd23f', '#7fcfff', '#ffffff', '#b69bff'];
    const flake = anywhere => ({
      x: Math.random() * w, y: anywhere ? Math.random() * h : -8, r: 0.7 + Math.random() * 2,
      vy: 14 + Math.random() * 34, vx: -6 + Math.random() * 12, ph: Math.random() * 6.28, a: 0.35 + Math.random() * 0.55,
    });
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = r.width; h = r.height;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      flakes = Array.from({ length: Math.round((w * h) / 6500) }, () => flake(true));
    };
    const frame = now => {
      raf = visible ? requestAnimationFrame(frame) : 0;
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      for (const f of flakes) {
        f.ph += dt * 1.6;
        f.y += f.vy * dt;
        f.x += (f.vx + Math.sin(f.ph) * 10) * dt;
        if (f.y > h + 6 || f.x < -10 || f.x > w + 10) Object.assign(f, flake(false));
        ctx.globalAlpha = f.a;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill();
      }
      for (const b of bits) {
        b.vy += 260 * dt; b.vx *= 0.99;
        b.x += b.vx * dt; b.y += b.vy * dt; b.rot += b.vr * dt; b.life -= dt;
        ctx.globalAlpha = clamp(b.life, 0, 1);
        ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot);
        ctx.fillStyle = b.c; ctx.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2);
        ctx.restore();
      }
      bits = bits.filter(b => b.life > 0 && b.y < h + 20);
      ctx.globalAlpha = 1;
    };
    const start = () => { if (!raf && visible) { last = 0; raf = requestAnimationFrame(frame); } };
    if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas); else resize();
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([e]) => { visible = e.isIntersecting; start(); }).observe(canvas);
    } else { visible = true; start(); }
    api.burst = () => {
      for (let i = 0; i < 140; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
        const s = 160 + Math.random() * 320;
        bits.push({ x: w / 2, y: h * 0.62, vx: Math.cos(a) * s, vy: Math.sin(a) * s, rot: Math.random() * 6, vr: -6 + Math.random() * 12, s: 6 + Math.random() * 7, c: COLOURS[i % COLOURS.length], life: 2.2 + Math.random() * 1.4 });
      }
      start();
    };
    return api;
  }

  const effects = sky($('[data-snow]'));

  /* ---------- put it all together ---------- */
  function render(d) {
    const net = d.nice - d.naughty;
    const p = clamp(net / d.goal, 0, 1);
    const left = timeLeft(d.deadline);
    const status = statusFor(d, p, net, left.over);

    setText('[data-goal]', fmt(d.goal));
    renderScale(d.goal);
    renderShakes(d.shakes);

    const statusEl = $('[data-status]');
    if (statusEl) {
      statusEl.classList.remove('is-warning', 'is-saved');
      if (status.cls) statusEl.classList.add(status.cls);
    }
    setText('[data-status-text]', status.text);
    setText('[data-stat="days"]', left.value);
    setText('[data-stat="deadline"]', left.note);
    setText('[data-meter-label]', `${fmt(Math.max(net, 0))} of ${fmt(d.goal)} steps`);
    const meter = $('[data-meter]');
    if (meter) { meter.setAttribute('aria-valuemax', String(d.goal)); meter.setAttribute('aria-valuenow', String(clamp(net, 0, d.goal))); }
    if (d.updatedAt) {
      const when = formatDate(d.updatedAt, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false });
      if (when) setText('[data-updated]', `Last updated ${when}. The crew updates the numbers every day.`);
    }
    if (rescue) rescue.classList.toggle('is-stuck', net <= 0);

    whenVisible(rescue, () => {
      if (rescue) {
        rescue.style.setProperty('--p', '0');
        requestAnimationFrame(() => requestAnimationFrame(() => rescue.style.setProperty('--p', String(p))));
      }
      const fill = $('[data-meter-fill]');
      if (fill) requestAnimationFrame(() => { fill.style.width = `${p * 100}%`; });
      countTo($('[data-santa-count]'), 0, net, DURATION);
      countTo($('[data-stat="nice"]'), 0, d.nice, DURATION);
      countTo($('[data-stat="naughty"]'), 0, d.naughty, DURATION);
      countTo($('[data-stat="needed"]'), d.goal, Math.max(0, d.goal - net), DURATION);
      if (p >= 1) {
        setTimeout(() => {
          if (rescue) rescue.classList.add('is-saved');
          const banner = $('[data-saved]');
          if (banner) banner.hidden = false;
          effects.burst();
        }, DURATION + 150);
      }
    });
  }

  function showError() {
    const statusEl = $('[data-status]');
    if (statusEl) statusEl.classList.add('is-warning');
    setText('[data-status-text]', 'We couldn’t load the latest rescue numbers. Please refresh the page to try again.');
    setText('[data-stat="nice"], [data-stat="naughty"], [data-stat="needed"]', '–');
    renderShakes([]);
  }

  getData().then(d => (d ? render(d) : showError()));
})();
