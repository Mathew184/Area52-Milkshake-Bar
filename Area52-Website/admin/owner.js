/* =====================================================================
   Area 52 · Save Santa owner page (admin/index.html)
   Talks to /api/owner, which runs on Vercel (see the api folder).
   ===================================================================== */
(() => {
  'use strict';

  const API = '/api/owner';
  const SHAKES = 6;
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const num = el => Math.max(0, Math.floor(Number(el && el.value) || 0));
  const count = v => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 0 ? n : 0; };
  const str = v => (typeof v === 'string' ? v : '');
  const when = (iso, options) => {
    const d = new Date(iso || '');
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', hour12: false, ...options }).format(d);
  };
  const longWhen = iso => when(iso, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  const flashBox = $('[data-flash]');
  const form = $('[data-owner-form]');
  const nice = $('#nice'), naughty = $('#naughty'), goal = $('#goal');
  const deadlineDate = $('#deadline_date'), deadlineTime = $('#deadline_time');
  const status = $('[data-dirty]');
  const saveBtn = $('[data-save]');
  let themes = {};
  let cards = [];
  let dirty = false;
  let pending = null; // unsaved changes, kept safe while the owner logs back in

  // Opening hours: their own form and Save button, apart from the Santa tracker
  const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const WEEK = [1, 2, 3, 4, 5, 6, 0]; // shown Monday first
  const DEFAULT_DAYS = DAY_NAMES.map((_, d) => ({ closed: false, open: '11:30', close: d === 0 ? '17:00' : '19:00' }));
  const hoursForm = $('[data-hours-form]');
  const hoursStatus = $('[data-hours-status]');
  const hoursBtn = $('[data-hours-save]');
  const hourRows = []; // indexed by day, 0 = Sunday
  let hoursDirty = false;
  let pendingHours = null;

  /* ---------- talking to the server ---------- */
  async function call(method, body) {
    let res;
    try {
      res = await fetch(API, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
        credentials: 'same-origin',
        cache: 'no-store',
      });
    } catch (e) {
      return { status: 0, data: { error: 'We couldn’t reach the website. Check your internet connection and try again.' } };
    }
    const data = await res.json().catch(() => null);
    return { status: res.status, data: data && typeof data === 'object' ? data : null };
  }

  /* ---------- screens and messages ---------- */
  function show(view) {
    $$('[data-view]').forEach(el => { el.hidden = el.dataset.view !== view; });
    document.body.className = `owner owner--${view}`;
    $('[data-bar-actions]').hidden = view !== 'dashboard';
  }

  function flash(type, messages) {
    const list = (Array.isArray(messages) ? messages : [messages]).filter(m => typeof m === 'string' && m);
    flashBox.textContent = '';
    flashBox.hidden = !list.length;
    if (!list.length) return;
    const box = document.createElement('div');
    box.className = `flash flash--${type}`;
    if (type === 'error') box.setAttribute('role', 'alert');
    box.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#${type === 'ok' ? 'i-check' : 'i-info'}"/></svg><div></div>`;
    list.forEach(message => {
      const p = document.createElement('p');
      p.textContent = message;
      box.lastChild.appendChild(p);
    });
    flashBox.appendChild(box);
  }

  const toTop = () => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

  function problem(message) {
    $('[data-problem-text]').textContent = message || 'The website had a problem. Please try again in a minute.';
    flash();
    show('problem');
  }

  function showSetup(setup) {
    const states = { api: setup.api, storage: setup.storage, password: setup.password };
    Object.entries(states).forEach(([key, value]) => {
      const step = $(`[data-check="${key}"]`);
      step.classList.toggle('is-done', value === true);
      step.classList.toggle('is-todo', value === false);
      $('[data-check-state]', step).textContent = value === true ? 'Done' : value === false ? 'To do' : 'Not checked yet';
      $('.setup-step__mark use', step).setAttribute('href', value === true ? '#i-check' : value === false ? '#i-close' : '#i-info');
    });
    $('[data-password-short]').hidden = !setup.passwordTooShort;
    flash();
    show('setup');
  }

  function showLogin(type, message) {
    show('login');
    flash(type, message);
    requestAnimationFrame(() => $('#password').focus());
  }

  function route(status, data) {
    if (data && data.setup) return showSetup(data.setup);
    if (status === 0) return problem(data && data.error);
    // No sensible answer: "not found" means the api folder isn't on the website (yet)
    if (!data || typeof data.ok !== 'boolean') {
      return status === 404 ? showSetup({ api: false, storage: null, password: null }) : problem();
    }
    if (data.loggedIn) return showDashboard(data);
    if (status >= 500 || !data.ok) return problem(data.error);
    return showLogin();
  }

  async function start() {
    show('loading');
    flash();
    const { status, data } = await call('GET');
    await route(status, data);
  }

  /* ---------- the form ---------- */
  function setStatus(text, isDirty) {
    dirty = isDirty;
    status.textContent = text;
    status.classList.toggle('is-dirty', isDirty);
  }
  const markDirty = () => { if (!dirty) setStatus('You have unsaved changes', true); };

  function paint(card) {
    const t = themes[$('[data-field="theme"]', card).value];
    if (!t) return;
    const svg = $('[data-theme-preview]', card);
    svg.style.setProperty('--shake', t.shake);
    svg.style.setProperty('--drip', t.drip);
    svg.style.setProperty('--straw', t.straw);
    $('[data-top]', svg).setAttribute('href', `#${t.top}`);
  }

  function paintList(card) {
    const isNaughty = $('[data-list][value="naughty"]', card).checked;
    card.classList.toggle('shake-edit--naughty', isNaughty);
    card.classList.toggle('shake-edit--nice', !isNaughty);
  }

  function buildCards() {
    if (cards.length) return;
    const box = $('[data-shakes]');
    const template = $('#shake-template');
    for (let i = 0; i < SHAKES; i++) {
      const card = template.content.firstElementChild.cloneNode(true);
      $('[data-shake-number]', card).textContent = String(i + 1);
      $$('[data-field]', card).forEach(el => { el.id = `${el.dataset.field}-${i}`; });
      $$('[data-for]', card).forEach(label => { label.htmlFor = `${label.dataset.for}-${i}`; });
      $$('[data-list]', card).forEach(radio => {
        radio.name = `list-${i}`;
        radio.addEventListener('change', () => paintList(card));
      });
      $('[data-list-group]', card).setAttribute('aria-label', `Shake ${i + 1} list`);
      const select = $('[data-field="theme"]', card);
      Object.entries(themes).forEach(([key, t]) => select.add(new Option(t.label, key)));
      select.addEventListener('change', () => paint(card));
      box.appendChild(card);
      cards.push(card);
    }
  }

  // Turns saved data (or data/santa-tracker.json) into what the form shows
  function toForm(raw) {
    const d = raw && typeof raw === 'object' ? raw : {};
    const deadline = str(d.deadline);
    const shakes = Array.isArray(d.shakes) ? d.shakes : [];
    return {
      nice: count(d.nice),
      naughty: count(d.naughty),
      goal: count(d.goal) || 200,
      deadlineDate: /^\d{4}-\d{2}-\d{2}$/.test(deadline.slice(0, 10)) ? deadline.slice(0, 10) : '2026-12-24',
      deadlineTime: /^\d{2}:\d{2}$/.test(deadline.slice(11, 16)) ? deadline.slice(11, 16) : '23:59',
      shakes: Array.from({ length: SHAKES }, (_, i) => {
        const s = shakes[i] && typeof shakes[i] === 'object' ? shakes[i] : {};
        return {
          name: str(s.name), description: str(s.description), price: str(s.price),
          list: s.list === 'naughty' ? 'naughty' : 'nice',
          theme: Object.prototype.hasOwnProperty.call(themes, s.theme) ? s.theme : 'candycane',
        };
      }),
    };
  }

  function fill(values) {
    nice.value = values.nice;
    naughty.value = values.naughty;
    goal.value = values.goal;
    deadlineDate.value = values.deadlineDate;
    deadlineTime.value = values.deadlineTime;
    cards.forEach((card, i) => {
      const s = values.shakes[i] || {};
      $('[data-field="name"]', card).value = str(s.name);
      $('[data-field="description"]', card).value = str(s.description);
      $('[data-field="price"]', card).value = str(s.price);
      $('[data-field="theme"]', card).value = Object.prototype.hasOwnProperty.call(themes, s.theme) ? s.theme : 'candycane';
      $(`[data-list][value="${s.list === 'naughty' ? 'naughty' : 'nice'}"]`, card).checked = true;
      paint(card);
      paintList(card);
    });
  }

  function collect() {
    return {
      nice: nice.value.trim(),
      naughty: naughty.value.trim(),
      goal: goal.value.trim(),
      deadlineDate: deadlineDate.value,
      deadlineTime: deadlineTime.value,
      shakes: cards.map(card => ({
        name: $('[data-field="name"]', card).value,
        description: $('[data-field="description"]', card).value,
        price: $('[data-field="price"]', card).value,
        list: $('[data-list][value="naughty"]', card).checked ? 'naughty' : 'nice',
        theme: $('[data-field="theme"]', card).value,
      })),
    };
  }

  function preview() {
    const g = Math.max(1, num(goal));
    const net = num(nice) - num(naughty);
    const p = Math.min(1, Math.max(0, net / g));
    $('[data-preview-fill]').style.width = `${(p * 100).toFixed(1)}%`;
    $('[data-preview-text]').textContent = `${Math.max(0, net)} of ${g} steps`;
    $('[data-preview-note]').textContent = p >= 1 ? 'Santa will be shown as saved, with a celebration!'
      : net <= 0 ? 'Santa will be shown up on the mothership.'
      : `Santa will be shown ${Math.round(p * 100)}% of the way down. ${g - net} more Nice shakes to go.`;
  }

  function renderSaved(saved) {
    const line = $('[data-last-saved]');
    line.textContent = '';
    if (!saved || !saved.updatedAt) {
      line.append('Not saved yet. Enter the totals below and press ');
      const strong = document.createElement('strong');
      strong.textContent = 'Save';
      line.append(strong, ' to update the website.');
      return;
    }
    const strong = document.createElement('strong');
    strong.textContent = longWhen(saved.updatedAt);
    line.append('Last saved ', strong, ` with ${count(saved.nice)} Nice and ${count(saved.naughty)} Naughty shakes.`);
  }

  function renderHistory(history) {
    const rows = Array.isArray(history) ? history : [];
    const body = $('[data-history-rows]');
    body.textContent = '';
    rows.forEach(row => {
      const tr = document.createElement('tr');
      [longWhen(row.at) || 'unknown', count(row.nice), count(row.naughty), `${Math.max(0, count(row.nice) - count(row.naughty))} / ${count(row.goal) || 200}`]
        .forEach(text => {
          const td = document.createElement('td');
          td.textContent = String(text);
          tr.appendChild(td);
        });
      body.appendChild(tr);
    });
    $('[data-history]').hidden = !rows.length;
    $('[data-history-empty]').hidden = !!rows.length;
  }

  /* ---------- opening hours ---------- */
  function setHoursStatus(text, isDirty, isOk) {
    hoursDirty = isDirty;
    hoursStatus.textContent = text;
    hoursStatus.classList.toggle('is-dirty', isDirty);
    hoursStatus.classList.toggle('is-ok', !!isOk);
  }

  function paintHourRow(row) {
    const closed = !$('[data-open-day]', row).checked;
    row.classList.toggle('is-closed', closed);
    $$('[data-time]', row).forEach(input => { input.disabled = closed; });
  }

  function buildHourRows() {
    if (hourRows.length) return;
    const box = $('[data-hours-rows]');
    const template = $('#hours-row-template');
    WEEK.forEach(d => {
      const row = template.content.firstElementChild.cloneNode(true);
      const name = DAY_NAMES[d];
      $('[data-day-name]', row).textContent = name;
      $('[data-open-day]', row).setAttribute('aria-label', `Open on ${name}`);
      $('[data-time="open"]', row).setAttribute('aria-label', `${name} opening time`);
      $('[data-time="close"]', row).setAttribute('aria-label', `${name} closing time`);
      $('[data-open-day]', row).addEventListener('change', () => paintHourRow(row));
      box.appendChild(row);
      hourRows[d] = row;
    });
  }

  function fillHours(hours) {
    const days = hours && Array.isArray(hours.days) && hours.days.length === 7 ? hours.days : DEFAULT_DAYS;
    hourRows.forEach((row, d) => {
      const day = days[d] && typeof days[d] === 'object' ? days[d] : DEFAULT_DAYS[d];
      $('[data-open-day]', row).checked = day.closed !== true;
      $('[data-time="open"]', row).value = /^\d{2}:\d{2}$/.test(str(day.open)) ? day.open : DEFAULT_DAYS[d].open;
      $('[data-time="close"]', row).value = /^\d{2}:\d{2}$/.test(str(day.close)) ? day.close : DEFAULT_DAYS[d].close;
      paintHourRow(row);
    });
  }

  function collectHours() {
    return {
      days: hourRows.map(row => ({
        closed: !$('[data-open-day]', row).checked,
        open: $('[data-time="open"]', row).value,
        close: $('[data-time="close"]', row).value,
      })),
    };
  }

  function renderHoursSaved(hours) {
    if (hours && hours.saved && hours.updatedAt) setHoursStatus(`Last saved ${longWhen(hours.updatedAt)}`, false);
    else setHoursStatus('Not saved yet. Press Save to put these hours on the website.', false);
  }

  // Before the first save: start from the numbers in data/santa-tracker.json
  async function startingData(fallback) {
    try {
      const res = await fetch(`/data/santa-tracker.json?t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        if (d && typeof d === 'object') return d;
      }
    } catch (e) { /* use the samples from the server */ }
    return fallback || {};
  }

  async function showDashboard(state) {
    themes = state.themes && typeof state.themes === 'object' ? state.themes : themes;
    buildCards();
    const start = state.data || await startingData(state.defaults);
    fill(pending || toForm(start));
    renderSaved(state.data);
    renderHistory(state.history);
    $('[data-sample-warning]').hidden = !start.sampleShakes;
    buildHourRows();
    fillHours(pendingHours || state.hours);
    if (pendingHours) {
      pendingHours = null;
      setHoursStatus('You have unsaved changes to the hours', true);
    } else {
      renderHoursSaved(state.hours);
    }
    show('dashboard');
    if (pending) {
      pending = null;
      setStatus('You have unsaved changes', true);
    } else {
      setStatus(state.data ? 'Everything is saved' : 'Not saved yet', false);
    }
    preview();
  }

  /* ---------- login and logout ---------- */
  $('[data-login-form]').addEventListener('submit', async e => {
    e.preventDefault();
    const input = $('#password');
    const button = $('[data-login-button]');
    if (!input.value.trim()) { flash('error', 'Please type your password.'); input.focus(); return; }
    button.disabled = true;
    const { status, data } = await call('POST', { action: 'login', password: input.value });
    button.disabled = false;
    if (status === 200 && data && data.loggedIn) {
      const restored = !!pending || !!pendingHours;
      input.value = '';
      await showDashboard(data);
      flash('ok', restored
        ? 'You’re logged in again, and your changes are still here. Press Save to update the website.'
        : 'Welcome back! Update the numbers below and press Save.');
      return;
    }
    if (data && data.setup) return showSetup(data.setup);
    flash('error', (data && data.error) || 'Something went wrong. Please try again.');
    input.select();
  });

  $$('[data-reveal-password]').forEach(btn => {
    const input = document.getElementById(btn.dataset.revealPassword);
    btn.addEventListener('click', () => {
      const reveal = input.type === 'password';
      input.type = reveal ? 'text' : 'password';
      btn.textContent = reveal ? 'Hide' : 'Show';
      btn.setAttribute('aria-pressed', String(reveal));
    });
  });

  $('[data-logout]').addEventListener('click', async () => {
    if ((dirty || hoursDirty) && !window.confirm('You have unsaved changes. Log out anyway?')) return;
    await call('POST', { action: 'logout' });
    setStatus('Everything is saved', false);
    setHoursStatus('', false);
    showLogin('ok', 'You’re logged out. See you tomorrow!');
  });

  $$('[data-retry]').forEach(btn => btn.addEventListener('click', start));

  /* ---------- saving ---------- */
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (saveBtn.disabled) return;
    const values = collect();
    saveBtn.disabled = true;
    status.textContent = 'Saving…';
    const { status: code, data } = await call('POST', { action: 'save', data: values });
    saveBtn.disabled = false;

    if (code === 200 && data && data.saved) {
      setStatus(`Saved at ${when(data.data.updatedAt, { hour: '2-digit', minute: '2-digit' })}. The website is updated.`, false);
      renderSaved(data.data);
      renderHistory(data.history);
      $('[data-sample-warning]').hidden = !data.data.sampleShakes;
      flash('ok', 'Saved! The Santa page shows the new numbers within about 10 seconds.');
      return;
    }
    if (code === 401) {
      pending = values;
      showLogin('error', 'You were logged out after a long break. Log in again and your changes will still be here.');
      return;
    }
    if (data && data.setup) return showSetup(data.setup);
    setStatus('Not saved. Please fix the problem at the top.', true);
    flash('error', (data && (data.errors || data.error)) || 'Couldn’t save. Please try again.');
    toTop();
  });

  form.querySelectorAll('[data-step]').forEach(btn => btn.addEventListener('click', () => {
    const target = document.getElementById(btn.dataset.target);
    target.value = Math.max(0, num(target) + Number(btn.dataset.step));
    target.dispatchEvent(new Event('input', { bubbles: true }));
  }));

  const quickBtn = $('[data-quick-add]');
  quickBtn.addEventListener('click', () => {
    const qNice = $('[data-quick="nice"]'), qNaughty = $('[data-quick="naughty"]');
    if (!num(qNice) && !num(qNaughty)) { qNice.focus(); return; }
    nice.value = num(nice) + num(qNice);
    naughty.value = num(naughty) + num(qNaughty);
    qNice.value = '';
    qNaughty.value = '';
    nice.dispatchEvent(new Event('input', { bubbles: true }));
    const label = $('span', quickBtn);
    quickBtn.classList.add('is-done');
    label.textContent = 'Added! Now press Save';
    setTimeout(() => { quickBtn.classList.remove('is-done'); label.textContent = 'Add to totals'; }, 2600);
  });
  // Enter in a quick-add box adds to the totals instead of saving the whole form
  $$('[data-quick]').forEach(input => input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); quickBtn.click(); }
  }));

  form.addEventListener('input', e => {
    if (e.target.matches('[data-quick]')) return; // only counts once "Add to totals" is pressed
    markDirty();
    preview();
  });
  form.addEventListener('change', e => { if (!e.target.matches('[data-quick]')) markDirty(); });
  window.addEventListener('beforeunload', e => { if (dirty || hoursDirty) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------- saving the opening hours ---------- */
  hoursForm.addEventListener('input', () => { if (!hoursDirty) setHoursStatus('You have unsaved changes to the hours', true); });
  hoursForm.addEventListener('change', () => { if (!hoursDirty) setHoursStatus('You have unsaved changes to the hours', true); });

  hoursForm.addEventListener('submit', async e => {
    e.preventDefault();
    if (hoursBtn.disabled) return;
    const values = collectHours();
    hoursBtn.disabled = true;
    hoursStatus.textContent = 'Saving…';
    const { status: code, data } = await call('POST', { action: 'saveHours', hours: values });
    hoursBtn.disabled = false;

    if (code === 200 && data && data.hoursSaved) {
      fillHours(data.hours);
      setHoursStatus('Saved! The website shows the new hours within about a minute.', false, true);
      flash();
      return;
    }
    if (code === 401) {
      pendingHours = values;
      showLogin('error', 'You were logged out after a long break. Log in again and your changes will still be here.');
      return;
    }
    if (data && data.setup) return showSetup(data.setup);
    setHoursStatus('Not saved. Please fix the problem at the top.', true);
    flash('error', (data && (data.errors || data.error)) || 'Couldn’t save. Please try again.');
    toTop();
  });

  start();
})();
