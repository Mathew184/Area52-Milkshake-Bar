/**
 * Area 52 · Save Santa owner page backend: /api/owner (used by /admin/)
 *   GET                       am I logged in? If so: the saved numbers, recent updates and shake looks
 *   POST {action:"login"}     check the password (5 wrong tries = 15-minute pause)
 *   POST {action:"save"}      check and save the numbers; the Save Santa page shows them straight away
 *   POST {action:"saveHours"} check and save the opening hours; the home and contact pages show them
 *   POST {action:"logout"}
 */
'use strict';

const s = require('./_store');

async function ownerState(cfg) {
  const [raw, history, rawHours] = await s.redis(cfg, [['GET', s.KEYS.data], ['LRANGE', s.KEYS.history, 0, s.HISTORY_SHOW - 1], ['GET', s.KEYS.hours]]);
  const data = s.parseJson(raw);
  // Nothing saved yet: the page starts from data/santa-tracker.json, or from these samples if it can't load it
  return {
    ok: true, loggedIn: true, data, history: s.parseHistory(history), themes: s.THEMES, defaults: data ? null : s.defaults(),
    hours: s.parseHours(rawHours) || s.defaultHours(),
  };
}

async function saveHours(res, cfg, body) {
  const { errors, data } = s.validateHours(body.hours);
  if (errors.length) return s.send(res, 422, { ok: false, errors });
  await s.redis(cfg, [['SET', s.KEYS.hours, JSON.stringify(data)]]);
  return s.send(res, 200, { ok: true, loggedIn: true, hoursSaved: true, hours: data });
}

async function login(req, res, cfg, password, body) {
  const failKey = s.KEYS.fails(s.clientKey(req));
  const [count, ttl] = await s.redis(cfg, [['GET', failKey], ['TTL', failKey]]);
  if (Number(count) >= s.MAX_ATTEMPTS) {
    const minutes = Math.max(1, Math.ceil((Number(ttl) > 0 ? Number(ttl) : s.LOCK_SECONDS) / 60));
    return s.send(res, 429, { ok: false, error: `Too many wrong passwords. For safety, please wait ${minutes} minute${minutes === 1 ? '' : 's'} and try again.` });
  }

  // Phone keyboards like to add a space at the end, so spaces around the password are ignored
  const typed = typeof body.password === 'string' ? body.password.trim() : '';
  if (!typed || !s.checkPassword(typed, password)) {
    const [failures] = await s.redis(cfg, [['INCR', failKey], ['EXPIRE', failKey, s.LOCK_SECONDS]]);
    await s.sleep(400);
    const left = s.MAX_ATTEMPTS - Number(failures);
    return s.send(res, 401, {
      ok: false,
      error: left > 0
        ? `That password isn’t right. ${left} ${left === 1 ? 'try' : 'tries'} left before a short pause.`
        : 'Too many wrong passwords. For safety, please wait 15 minutes and try again.',
    });
  }

  const token = s.newSessionToken();
  await s.redis(cfg, [['DEL', failKey], ['SET', s.sessionKey(token), s.passwordStamp(cfg, password), 'EX', s.SESSION_SECONDS]]);
  return s.send(res, 200, await ownerState(cfg), { 'Set-Cookie': s.sessionCookie(token) });
}

async function save(res, cfg, body) {
  const { errors, data } = s.validate(body.data);
  if (errors.length) return s.send(res, 422, { ok: false, errors });

  const results = await s.redis(cfg, [
    ['SET', s.KEYS.data, JSON.stringify(data)],
    ['LPUSH', s.KEYS.history, JSON.stringify({ at: data.updatedAt, nice: data.nice, naughty: data.naughty, goal: data.goal })],
    ['LTRIM', s.KEYS.history, 0, s.HISTORY_KEEP - 1],
    ['LRANGE', s.KEYS.history, 0, s.HISTORY_SHOW - 1],
  ]);
  return s.send(res, 200, { ok: true, loggedIn: true, saved: true, data, history: s.parseHistory(results[3]), themes: s.THEMES, defaults: null });
}

module.exports = async function owner(req, res) {
  const method = String(req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'POST') return s.send(res, 405, { ok: false, error: 'Method not allowed.' }, { Allow: 'GET, POST' });
  if (!s.sameOrigin(req)) return s.send(res, 403, { ok: false, error: 'Blocked, because this request didn’t come from the owner page.' });

  const cfg = s.redisConfig();
  const password = s.ownerPassword();
  if (!cfg || password.length < s.MIN_PASSWORD) {
    return s.send(res, 503, {
      ok: false,
      setup: { api: true, storage: !!cfg, password: password.length >= s.MIN_PASSWORD, passwordTooShort: password.length > 0 && password.length < s.MIN_PASSWORD },
    });
  }

  let body = {};
  if (method === 'POST') {
    if (!s.isJsonRequest(req)) return s.send(res, 415, { ok: false, error: 'Please make changes from the owner page.' });
    try {
      body = await s.readJson(req);
    } catch (e) {
      return s.send(res, 400, { ok: false, error: 'That request couldn’t be read. Please try again.' });
    }
  }
  const action = method === 'GET' ? 'state' : String(body.action || '');

  try {
    if (action === 'login') return await login(req, res, cfg, password, body);

    const session = await s.checkSession(req, cfg, password);
    if (action === 'logout') {
      if (session) await s.redis(cfg, [['DEL', session]]);
      return s.send(res, 200, { ok: true, loggedIn: false }, { 'Set-Cookie': s.clearCookie() });
    }
    if (action === 'state') {
      return s.send(res, 200, session ? await ownerState(cfg) : { ok: true, loggedIn: false });
    }
    if (action === 'save') {
      if (!session) return s.send(res, 401, { ok: false, loggedIn: false, error: 'You were logged out after a long break. Please log in again.' });
      return await save(res, cfg, body);
    }
    if (action === 'saveHours') {
      if (!session) return s.send(res, 401, { ok: false, loggedIn: false, error: 'You were logged out after a long break. Please log in again.' });
      return await saveHours(res, cfg, body);
    }
    return s.send(res, 400, { ok: false, error: 'Unknown request.' });
  } catch (err) {
    console.error('[owner]', err && err.message ? err.message : err);
    return s.send(res, 502, { ok: false, storageError: true, error: 'The website couldn’t reach its storage just now. Please try again in a minute.' });
  }
};
