/**
 * Area 52 · opening hours: GET /api/hours (read by js/script.js on the home and contact pages)
 *   200  the hours last saved on the owner page: { days: [Sunday … Saturday], updatedAt }
 *   404  no hours saved on the owner page yet    } the pages then keep the hours
 *   503  storage not connected in Vercel yet     } written into their HTML
 * Vercel's network keeps each answer for 30 seconds.
 */
'use strict';

const s = require('./_store');

module.exports = async function hours(req, res) {
  const method = String(req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return s.send(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET, HEAD' });

  const cfg = s.redisConfig();
  if (!cfg) return s.send(res, 503, { error: 'not-set-up' });

  try {
    const [raw] = await s.redis(cfg, [['GET', s.KEYS.hours]]);
    const data = s.parseHours(raw);
    if (!data) return s.send(res, 404, { error: 'not-saved-yet' });
    return s.send(res, 200, { days: data.days, updatedAt: data.updatedAt || null }, { 'Cache-Control': 'public, max-age=0, s-maxage=30' });
  } catch (err) {
    console.error('[hours]', err && err.message ? err.message : err);
    return s.send(res, 502, { error: 'storage-unavailable' });
  }
};
