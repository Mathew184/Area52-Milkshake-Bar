/**
 * Area 52 · Save Santa public numbers: GET /api/santa (read by js/santa.js)
 *   200  the numbers last saved on the owner page
 *   404  nothing saved on the owner page yet    } the Save Santa page then reads
 *   503  storage not connected in Vercel yet     } data/santa-tracker.json instead
 * Vercel's network keeps each answer for 10 seconds, so busy days cost almost nothing.
 */
'use strict';

const s = require('./_store');

module.exports = async function santa(req, res) {
  const method = String(req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return s.send(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET, HEAD' });

  const cfg = s.redisConfig();
  if (!cfg) return s.send(res, 503, { error: 'not-set-up' });

  try {
    const [raw] = await s.redis(cfg, [['GET', s.KEYS.data]]);
    const data = s.parseJson(raw);
    if (!data) return s.send(res, 404, { error: 'not-saved-yet' });
    return s.send(res, 200, JSON.stringify(data), { 'Cache-Control': 'public, max-age=0, s-maxage=10' });
  } catch (err) {
    console.error('[santa]', err && err.message ? err.message : err);
    return s.send(res, 502, { error: 'storage-unavailable' });
  }
};
