/* =====================================================================
   AREA 52 MILKSHAKE BAR — site behaviour (all pages)
   ===================================================================== */
(() => {
  'use strict';
  const root = document.documentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Header: solid background once the page scrolls ---------- */
  const header = document.querySelector('[data-header]');
  if (header) {
    const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  /* ---------- Mobile navigation ---------- */
  const toggle = document.querySelector('[data-nav-toggle]');
  const panel = document.querySelector('[data-mobile-nav]');
  if (toggle && panel) {
    const behind = document.querySelectorAll('main, footer, .announce');
    const setOpen = open => {
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      panel.classList.toggle('is-open', open);
      panel.inert = !open;
      behind.forEach(el => { el.inert = open; });
      root.classList.toggle('nav-open', open);
      if (open) panel.querySelector('a')?.focus({ preventScroll: true });
    };
    toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
    panel.addEventListener('click', e => { if (e.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && panel.classList.contains('is-open')) { setOpen(false); toggle.focus(); }
    });
    window.matchMedia('(min-width: 961px)').addEventListener('change', e => { if (e.matches) setOpen(false); });
  }

  /* ---------- Reveal-on-scroll ---------- */
  const reveals = document.querySelectorAll('[data-reveal]');
  if ('IntersectionObserver' in window && !reduceMotion) {
    const io = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        io.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.1 });
    reveals.forEach(el => io.observe(el));
  } else {
    reveals.forEach(el => el.classList.add('is-in'));
  }

  /* ---------- Opening hours: live "open now" status (South African time) ----------
     The schedule is read from the hours list on the page:
     <li data-days="1,2,3,4,5,6" data-open="11:30" data-close="19:00">  (0 = Sunday)
     A closed day is <li data-days="0" data-closed>.
     Hours saved on the owner page (/admin/) come from /api/hours and replace that list. */
  const hoursList = document.querySelector('[data-hours]');
  if (hoursList) {
    let rows = [];
    const readRows = () => {
      rows = [...hoursList.querySelectorAll('li[data-days]')].map(li => ({
        li,
        days: li.dataset.days.split(',').map(Number),
        closed: li.hasAttribute('data-closed') || !li.dataset.open || !li.dataset.close,
        open: li.dataset.open,
        close: li.dataset.close,
      }));
    };
    const toMinutes = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const rowFor = d => rows.find(r => r.days.includes(d));
    const forDay = d => { const r = rowFor(d); return r && !r.closed ? r : null; };

    const update = () => {
      const now = new Date();
      // South Africa is UTC+2 all year (no daylight saving)
      const sa = new Date(now.getTime() + (now.getTimezoneOffset() + 120) * 60000);
      const day = sa.getDay();
      const mins = sa.getHours() * 60 + sa.getMinutes();
      const todayRow = rowFor(day);
      const today = forDay(day);
      rows.forEach(r => r.li.classList.toggle('is-today', r === todayRow));

      let open = false;
      let text = 'Closed';
      if (today && mins >= toMinutes(today.open) && mins < toMinutes(today.close)) {
        open = true;
        text = toMinutes(today.close) - mins <= 30 ? `Closing soon · until ${today.close}` : `Open now · until ${today.close}`;
      } else if (today && mins < toMinutes(today.open)) {
        text = `Closed · opens at ${today.open}`;
      } else {
        for (let i = 1; i <= 7; i++) {
          const d = (day + i) % 7;
          const next = forDay(d);
          if (next) { text = `Closed · opens ${i === 1 ? 'tomorrow' : dayNames[d]} ${next.open}`; break; }
        }
      }
      document.querySelectorAll('[data-open-status]').forEach(el => {
        el.classList.toggle('is-open', open);
        el.classList.toggle('is-closed', !open);
        (el.querySelector('[data-open-status-text]') || el).textContent = text;
      });
    };
    readRows();
    update();
    setInterval(update, 60000);

    // Use the hours saved on the owner page, if any. If this fails, the hours written into the page stay.
    const isTime = t => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
    fetch('/api/hours', { headers: { Accept: 'application/json' } })
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        const days = data && Array.isArray(data.days) && data.days.length === 7 ? data.days : null;
        if (!days || !days.every(d => d && (d.closed === true || (isTime(d.open) && isTime(d.close) && d.open < d.close)))) return;
        const key = d => (days[d].closed === true ? 'closed' : `${days[d].open}-${days[d].close}`);
        // Days in a row with the same hours share a line, e.g. "Monday – Saturday"
        const groups = [];
        [1, 2, 3, 4, 5, 6, 0].forEach(d => {
          const last = groups[groups.length - 1];
          if (last && last.key === key(d)) last.days.push(d);
          else groups.push({ key: key(d), days: [d] });
        });
        hoursList.textContent = '';
        groups.forEach(g => {
          const first = days[g.days[0]];
          const li = document.createElement('li');
          li.dataset.days = g.days.join(',');
          if (first.closed === true) li.setAttribute('data-closed', '');
          else { li.dataset.open = first.open; li.dataset.close = first.close; }
          const name = document.createElement('span');
          name.textContent = g.days.length > 1 ? `${dayNames[g.days[0]]} – ${dayNames[g.days[g.days.length - 1]]}` : dayNames[g.days[0]];
          const time = document.createElement('span');
          time.textContent = first.closed === true ? 'Closed' : `${first.open} – ${first.close}`;
          li.append(name, time);
          hoursList.appendChild(li);
        });
        readRows();
        update();
      })
      .catch(() => { /* keep the hours written into the page */ });
  }

  /* ---------- Carousel (signature shakes) ---------- */
  document.querySelectorAll('[data-carousel]').forEach(carousel => {
    const track = carousel.querySelector('[data-carousel-track]');
    const scope = carousel.closest('section') || document;
    const prev = scope.querySelector('[data-carousel-prev]');
    const next = scope.querySelector('[data-carousel-next]');
    const bar = scope.querySelector('[data-carousel-bar]');
    if (!track) return;

    const step = () => {
      const card = track.children[0];
      const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
      return card ? card.getBoundingClientRect().width + gap : track.clientWidth * 0.8;
    };
    const go = dir => track.scrollBy({ left: dir * step(), behavior: reduceMotion ? 'auto' : 'smooth' });
    prev?.addEventListener('click', () => go(-1));
    next?.addEventListener('click', () => go(1));

    const update = () => {
      const max = track.scrollWidth - track.clientWidth;
      if (prev) prev.disabled = track.scrollLeft <= 4;
      if (next) next.disabled = track.scrollLeft >= max - 4;
      if (bar) {
        bar.style.width = `${Math.min(100, (track.clientWidth / track.scrollWidth) * 100)}%`;
        bar.style.transform = `translateX(${(track.scrollLeft / track.clientWidth) * 100}%)`;
      }
    };
    track.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();

    // keyboard: arrow keys move between cards when the track has focus
    track.tabIndex = 0;
    track.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    });

    // drag to scroll with a mouse (touch already scrolls natively)
    let dragging = false, moved = false, startX = 0, startLeft = 0;
    track.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      dragging = true; moved = false; startX = e.clientX; startLeft = track.scrollLeft;
    });
    window.addEventListener('pointermove', e => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) > 6) { moved = true; track.style.scrollSnapType = 'none'; track.style.cursor = 'grabbing'; }
      if (moved) track.scrollLeft = startLeft - dx;
    });
    window.addEventListener('pointerup', () => {
      if (!dragging) return;
      dragging = false;
      track.style.cursor = '';
      if (moved) {
        const snapTo = Math.round(track.scrollLeft / step()) * step();
        track.style.scrollSnapType = '';
        track.scrollTo({ left: snapTo, behavior: reduceMotion ? 'auto' : 'smooth' });
      }
    });
    track.addEventListener('click', e => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
    track.addEventListener('dragstart', e => e.preventDefault());
  });

  /* ---------- Cards: soft glow that follows the pointer ---------- */
  if (window.matchMedia('(hover: hover)').matches) {
    document.querySelectorAll('.shake-card').forEach(card => {
      card.addEventListener('pointermove', e => {
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${e.clientX - r.left}px`);
        card.style.setProperty('--my', `${e.clientY - r.top}px`);
      });
    });
  }

  /* ---------- Menu page: highlight the section you're reading ---------- */
  const jumpLinks = [...document.querySelectorAll('[data-jump] a[href^="#"]')];
  if (jumpLinks.length) {
    const sections = jumpLinks.map(a => document.querySelector(a.getAttribute('href')));
    let ticking = false;
    const spy = () => {
      ticking = false;
      const line = window.innerHeight * 0.45; // the section crossing 45% of the screen is "current"
      let current = 0;
      sections.forEach((s, i) => { if (s && s.getBoundingClientRect().top <= line) current = i; });
      jumpLinks.forEach((a, i) => a.classList.toggle('is-active', i === current));
    };
    spy();
    window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(spy); } }, { passive: true });
    window.addEventListener('resize', spy);
  }

  /* ---------- Contact form: opens the visitor's email app, pre-filled ---------- */
  const form = document.querySelector('[data-mailto-form]');
  if (form) {
    const status = form.querySelector('[data-form-status]');
    const fields = [...form.querySelectorAll('[required]')];
    const validate = input => {
      const field = input.closest('.field');
      const error = field?.querySelector('.field__error');
      let message = '';
      if (!input.value.trim()) message = 'Please fill this in, earthling.';
      else if (input.type === 'email' && !input.checkValidity()) message = 'That email address doesn’t look quite right.';
      field?.classList.toggle('is-invalid', !!message);
      input.setAttribute('aria-invalid', String(!!message));
      if (error) error.textContent = message;
      return !message;
    };
    fields.forEach(input => {
      input.addEventListener('blur', () => { if (input.value) validate(input); });
      input.addEventListener('input', () => { if (input.closest('.field')?.classList.contains('is-invalid')) validate(input); });
    });
    form.addEventListener('submit', e => {
      e.preventDefault();
      const results = fields.map(validate); // check every field so all problems show at once
      const firstBad = fields[results.indexOf(false)];
      if (firstBad) { firstBad.focus(); return; }
      const data = new FormData(form);
      const name = String(data.get('name') || '').trim();
      const subject = `Website enquiry from ${name}`;
      const body = [
        String(data.get('message') || '').trim(),
        '',
        '—',
        `Name: ${name}`,
        `Email: ${String(data.get('email') || '').trim()}`,
        data.get('phone') ? `Phone: ${String(data.get('phone')).trim()}` : '',
      ].filter(Boolean).join('\n');
      window.location.href = `mailto:${form.dataset.mailtoForm}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      if (status) status.classList.add('is-visible');
    });
  }

  /* ---------- Footer year ---------- */
  document.querySelectorAll('[data-year]').forEach(el => { el.textContent = String(new Date().getFullYear()); });
})();
