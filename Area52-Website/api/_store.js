/**
 * Area 52 Milkshake Bar: shared code for the Vercel functions
 *   /api/santa   public:  the numbers the Save Santa page shows
 *   /api/hours   public:  the opening hours the home and contact pages show
 *   /api/owner   private: login and saving for the owner page at /admin/
 * Vercel does not turn files that start with "_" into web addresses.
 *
 * It needs two things switched on in Vercel (the owner page explains them too):
 *  1. Storage: an "Upstash for Redis" database connected to this project.
 *     Vercel then adds its address and token as environment variables by itself.
 *  2. OWNER_PASSWORD: an environment variable holding the owner's password (10+ characters).
 * Nothing to install: this only uses Node's built-in fetch and crypto.
 */
'use strict';

const crypto = require('crypto');

const MIN_PASSWORD = 10;
const SHAKES = 6;
const SESSION_SECONDS = 8 * 60 * 60; // logged out after 8 idle hours
const MAX_ATTEMPTS = 5;              // wrong passwords allowed...
const LOCK_SECONDS = 15 * 60;        // ...before a 15-minute pause
const HISTORY_KEEP = 40;             // saves remembered in "Recent updates"
const HISTORY_SHOW = 12;
const COOKIE = 'a52_owner';
const COOKIE_PATH = '/api/owner';

const KEYS = {
  hours: 'a52:hours', // opening hours (kept after Christmas, unlike the a52:santa:* keys)
  data: 'a52:santa:data',
  history: 'a52:santa:history',
  session: id => `a52:santa:session:${id}`,
  fails: who => `a52:santa:fails:${who}`,
};

const THEMES = {
  candycane:   { label: 'Candy cane',   shake: '#ffd2dc', drip: '#e3193f', straw: '#e3193f', top: 'top-candycane' },
  redvelvet:   { label: 'Red velvet',   shake: '#c81d3a', drip: '#fff3ea', straw: '#b8ff3c', top: 'top-holly' },
  snowball:    { label: 'Snowball',     shake: '#e6f3ff', drip: '#7fcfff', straw: '#8b5cf6', top: 'top-snow' },
  mintchoc:    { label: 'Mint choc',    shake: '#8eeaa9', drip: '#3b1f14', straw: '#e3193f', top: 'top-mint' },
  gingerbread: { label: 'Gingerbread',  shake: '#c8874a', drip: '#7a3f16', straw: '#b8ff3c', top: 'top-gingerbread' },
  santahat:    { label: 'Santa hat',    shake: '#ff7a95', drip: '#fff6ee', straw: '#b8ff3c', top: 'top-santahat' },
  goldstar:    { label: 'Golden star',  shake: '#f3d28b', drip: '#d9a92e', straw: '#ff3d9a', top: 'top-star' },
  coal:        { label: 'Lump of coal', shake: '#4a3a40', drip: '#120c12', straw: '#ff3d9a', top: 'top-coal' },
};

// The made-up starter shakes. While all six are unchanged, the owner page asks for the real ones.
const SAMPLE_SHAKES = [
  { name: 'Candy Cane Comet', description: 'Peppermint and vanilla, swirled with crushed candy cane.', list: 'nice', theme: 'candycane' },
  { name: 'Reindeer Red Velvet', description: 'Red velvet cake shake with a cream cheese drizzle and holly on top.', list: 'nice', theme: 'redvelvet' },
  { name: 'Snowball Supernova', description: 'Vanilla, marshmallow and white chocolate snow.', list: 'nice', theme: 'snowball' },
  { name: 'Lump of Coal', description: 'Dark chocolate and cookie crumble, for earthlings who have been a little naughty.', list: 'naughty', theme: 'coal' },
  { name: 'Gingerbread Getaway', description: 'Spiced gingerbread and caramel, with a runaway gingerbread man.', list: 'naughty', theme: 'gingerbread' },
  { name: 'Santa Hat Heist', description: "Strawberries and cream, wearing Santa's stolen hat.", list: 'naughty', theme: 'santahat' },
];

const isTheme = value => typeof value === 'string' && Object.prototype.hasOwnProperty.call(THEMES, value);

function lookFor(theme) {
  const t = THEMES[isTheme(theme) ? theme : 'candycane'];
  return { shake: t.shake, drip: t.drip, straw: t.straw, top: t.top };
}

function defaults() {
  return {
    goal: 200, nice: 0, naughty: 0, deadline: '2026-12-24T23:59:00+02:00', updatedAt: null, sampleShakes: true,
    shakes: SAMPLE_SHAKES.map(s => ({ name: s.name, description: s.description, price: '', list: s.list, theme: s.theme, look: lookFor(s.theme) })),
  };
}

/* ---------- settings from Vercel ---------- */
function redisConfig(env = process.env) {
  const pairs = [['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'], ['KV_REST_API_URL', 'KV_REST_API_TOKEN']];
  // Vercel lets people pick their own prefix when connecting storage, e.g. SANTA_KV_REST_API_URL
  for (const name of Object.keys(env).sort()) {
    if (/(_REST_API_URL|_REDIS_REST_URL)$/.test(name)) pairs.push([name, name.replace(/URL$/, 'TOKEN')]);
  }
  for (const [urlName, tokenName] of pairs) {
    const url = String(env[urlName] || '').trim();
    const token = String(env[tokenName] || '').trim();
    if (/^https?:\/\/\S+$/.test(url) && token) return { url: url.replace(/\/+$/, ''), token };
  }
  return null;
}

function ownerPassword(env = process.env) {
  return String(env.OWNER_PASSWORD || '').trim();
}

/* ---------- storage (Upstash Redis over HTTPS) ---------- */
class StorageError extends Error {}

async function redis(cfg, commands) {
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands.map(command => command.map(String))),
    signal: AbortSignal.timeout(8000),
  });
  let out = null;
  try { out = await res.json(); } catch (e) { /* reported below */ }
  if (!res.ok || !Array.isArray(out)) {
    throw new StorageError(`Storage answered ${res.status}${out && out.error ? `: ${out.error}` : ''}`);
  }
  return out.map(row => {
    if (row && row.error) throw new StorageError(`Storage command failed: ${row.error}`);
    return row ? row.result : null;
  });
}

function parseJson(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch (e) {
    return null;
  }
}

function parseHistory(list) {
  return (Array.isArray(list) ? list : []).map(parseJson).filter(Boolean).map(row => ({
    at: typeof row.at === 'string' ? row.at : null,
    nice: Number(row.nice) || 0,
    naughty: Number(row.naughty) || 0,
    goal: Number(row.goal) || 200,
  }));
}

/* ---------- password, sessions, login limits ---------- */
function checkPassword(typed, real) {
  const a = crypto.createHash('sha256').update(String(typed)).digest();
  const b = crypto.createHash('sha256').update(String(real)).digest();
  return crypto.timingSafeEqual(a, b) && String(real).length > 0;
}

// Stored with each login. It changes when the password changes, so old logins stop working.
function passwordStamp(cfg, password) {
  return crypto.createHash('sha256').update(`a52-owner|${cfg.token}|${password}`).digest('hex').slice(0, 24);
}

const newSessionToken = () => crypto.randomBytes(32).toString('base64url');
const sessionKey = token => KEYS.session(crypto.createHash('sha256').update(token).digest('hex'));

function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) {
      try { return decodeURIComponent(part.slice(eq + 1).trim()); } catch (e) { return ''; }
    }
  }
  return '';
}

const sessionCookie = token => `${COOKIE}=${token}; Path=${COOKIE_PATH}; HttpOnly; Secure; SameSite=Strict`;
const clearCookie = () => `${COOKIE}=; Path=${COOKIE_PATH}; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

/** Returns the storage key of a valid login, or null. Each visit keeps the login alive for 8 more hours. */
async function checkSession(req, cfg, password) {
  const token = readCookie(req, COOKIE);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const key = sessionKey(token);
  const [stamp] = await redis(cfg, [['GET', key], ['EXPIRE', key, SESSION_SECONDS]]);
  if (stamp && stamp === passwordStamp(cfg, password)) return key;
  if (stamp) await redis(cfg, [['DEL', key]]); // made with an old password
  return null;
}

/** Who is trying to log in: a scrambled IP address (IPv6 grouped per /64, as one home or phone gets a whole block). */
function clientKey(req) {
  const h = req.headers;
  let ip = String(h['x-real-ip'] || h['x-vercel-forwarded-for'] || String(h['x-forwarded-for'] || '').split(',')[0] || (req.socket && req.socket.remoteAddress) || 'unknown').trim().toLowerCase();
  if (ip.startsWith('::ffff:') && ip.includes('.')) ip = ip.slice(7);
  if (ip.includes(':')) {
    const [head, tail = ''] = ip.split('::');
    const front = head ? head.split(':') : [];
    const back = tail ? tail.split(':') : [];
    const groups = ip.includes('::') ? [...front, ...Array(Math.max(0, 8 - front.length - back.length)).fill('0'), ...back] : front;
    ip = groups.slice(0, 4).map(g => (parseInt(g, 16) || 0).toString(16)).join(':') + '::/64';
  }
  return crypto.createHash('sha256').update(`a52|${ip}`).digest('hex').slice(0, 32);
}

/* ---------- checking what the owner typed ---------- */
function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(text).slice(0, max).join('');
}

function realDate(y, m, d) {
  const date = new Date(Date.UTC(y, m - 1, d));
  return y >= 2000 && y <= 2100 && date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

// South Africa has no daylight saving, so its time is always UTC+2
const nowSast = () => new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 19) + '+02:00';

function validate(input) {
  const src = input && typeof input === 'object' ? input : {};
  const errors = [];
  const fmt = n => n.toLocaleString('en-ZA');
  const whole = (value, min, max, label) => {
    const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
    const n = /^\d{1,9}$/.test(text) ? Number(text) : NaN;
    if (!(n >= min && n <= max)) {
      errors.push(`${label} must be a whole number between ${fmt(min)} and ${fmt(max)}.`);
      return min;
    }
    return n;
  };

  const nice = whole(src.nice, 0, 1000000, 'Nice shakes sold');
  const naughty = whole(src.naughty, 0, 1000000, 'Naughty shakes sold');
  const goal = whole(src.goal, 1, 100000, 'Steps to save Santa');

  const date = typeof src.deadlineDate === 'string' ? src.deadlineDate.trim() : '';
  const time = typeof src.deadlineTime === 'string' && src.deadlineTime.trim() ? src.deadlineTime.trim() : '23:59';
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const tm = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/.exec(time);
  let deadline = '';
  if (dm && tm && realDate(Number(dm[1]), Number(dm[2]), Number(dm[3]))) deadline = `${date}T${tm[1]}:${tm[2]}:00+02:00`;
  else errors.push('Please enter a valid end date and time for the mission.');

  const given = Array.isArray(src.shakes) ? src.shakes : [];
  const shakes = [];
  for (let i = 0; i < SHAKES; i++) {
    const s = given[i] && typeof given[i] === 'object' ? given[i] : {};
    const name = cleanText(s.name, 40);
    const description = cleanText(s.description, 140);
    const priceText = cleanText(s.price, 12).replace(/\s+/g, '');
    let price = '';
    if (priceText) {
      const pm = /^[Rr]?(\d{1,4})(?:[.,](\d{1,2}))?$/.exec(priceText);
      if (pm) price = `R${pm[1]}${pm[2] ? `.${pm[2].padEnd(2, '0')}` : ''}`;
      else errors.push(`Shake ${i + 1}: the price should look like R75 (or leave it empty).`);
    }
    if (!name) errors.push(`Shake ${i + 1} needs a name.`);
    const theme = isTheme(s.theme) ? s.theme : 'candycane';
    shakes.push({ name, description, price, list: s.list === 'naughty' ? 'naughty' : 'nice', theme, look: lookFor(theme) });
  }
  const sampleShakes = shakes.every((s, i) => s.name === SAMPLE_SHAKES[i].name && s.description === SAMPLE_SHAKES[i].description);

  return { errors, data: { goal, nice, naughty, deadline, updatedAt: nowSast(), sampleShakes, shakes } };
}

/* ---------- opening hours ---------- */
// days[0] is Sunday, days[6] is Saturday (the same numbering as JavaScript's getDay)
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function defaultHours() {
  return {
    saved: false, updatedAt: null,
    days: DAY_NAMES.map((_, d) => ({ closed: false, open: '11:30', close: d === 0 ? '17:00' : '19:00' })),
  };
}

function parseHours(raw) {
  const data = parseJson(raw);
  return data && Array.isArray(data.days) && data.days.length === 7 ? data : null;
}

function validateHours(input) {
  const src = input && typeof input === 'object' ? input : {};
  const given = Array.isArray(src.days) ? src.days : [];
  const fallback = defaultHours().days;
  const errors = [];
  const time = value => {
    const m = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/.exec(typeof value === 'string' ? value.trim() : '');
    return m ? `${m[1]}:${m[2]}` : '';
  };
  const days = DAY_NAMES.map((name, d) => {
    const g = given[d] && typeof given[d] === 'object' ? given[d] : {};
    const closed = g.closed === true;
    const open = time(g.open);
    const close = time(g.close);
    if (!closed) {
      if (!open || !close) errors.push(`${name}: please enter both an opening and a closing time.`);
      else if (close <= open) errors.push(`${name}: the closing time must be later than the opening time.`);
    }
    // A closed day keeps its times, so ticking "Open" again brings them back
    return { closed, open: open || fallback[d].open, close: close || fallback[d].close };
  });
  return { errors, data: { saved: true, updatedAt: nowSast(), days } };
}

/* ---------- requests and answers ---------- */
function send(res, status, body, headers) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex');
  for (const [name, value] of Object.entries(headers || {})) res.setHeader(name, value);
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

// Another website can't send JSON here without the browser asking first, and the browser shows the Origin it came from
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  try { return new URL(origin).host.toLowerCase() === host; } catch (e) { return false; }
}

const isJsonRequest = req => /^application\/json\b/i.test(String(req.headers['content-type'] || ''));

async function readJson(req) {
  let body = req.body; // Vercel has usually read the JSON already (and throws here if it is broken)
  if (body === undefined) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 100000) throw new Error('Request too large');
      chunks.push(chunk);
    }
    body = Buffer.concat(chunks).toString('utf8');
  }
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  if (typeof body === 'string') body = body.trim() ? JSON.parse(body) : {};
  return body && typeof body === 'object' && !Array.isArray(body) ? body : {};
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

module.exports = {
  MIN_PASSWORD, SESSION_SECONDS, MAX_ATTEMPTS, LOCK_SECONDS, HISTORY_KEEP, HISTORY_SHOW, KEYS, THEMES,
  defaults, redisConfig, ownerPassword, redis, StorageError, parseJson, parseHistory,
  checkPassword, passwordStamp, newSessionToken, sessionKey, sessionCookie, clearCookie, checkSession, clientKey,
  validate, send, sameOrigin, isJsonRequest, readJson, sleep,
  defaultHours, parseHours, validateHours,
};
