// 앱 사용 통계를 GA4 Measurement Protocol로 넘긴다. API secret은 서버에만 둔다.
// 정해 둔 이벤트와 값만 통과시키고, 메모 내용 같은 자유 텍스트는 받지 않는다.
const EVENTS = new Set(['app_open', 'note_create', 'ai_organize', 'pet_select']);
const PARAMS = {
  session_id: v => typeof v === 'string' && /^\d{1,12}$/.test(v),
  app_version: v => typeof v === 'string' && /^[\w.+-]{1,32}$/.test(v),
  platform: v => ['win32', 'darwin', 'linux'].includes(v),
  kind: v => ['memo', 'command', 'meeting'].includes(v),
  result: v => ['ok', 'fail'].includes(v),
  pet: v => typeof v === 'string' && /^[\w-]{1,40}$/.test(v),
};
const MAX_BYTES = 8 * 1024;

function clean(body) {
  const clientId = body?.client_id;
  if (typeof clientId !== 'string' || !/^[0-9a-f-]{36}$/.test(clientId)) return null;
  if (!Array.isArray(body.events) || body.events.length < 1 || body.events.length > 20) return null;
  const events = [];
  for (const e of body.events) {
    if (!EVENTS.has(e?.name)) return null;
    const params = { engagement_time_msec: 1 };
    for (const [k, v] of Object.entries(e.params || {})) if (PARAMS[k]?.(v)) params[k] = v;
    events.push({ name: e.name, params });
  }
  return { client_id: clientId, events };
}

function ga4Route(measurementId, secret, provider = fetch) {
  return async (req, send) => {
    if (req.method !== 'POST') return send(404, { ok: false });
    if (!measurementId || !secret) return send(503, { ok: false, error: 'GA4 not configured' });
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BYTES) return send(413, { ok: false });
      chunks.push(chunk);
    }
    let body;
    try { body = clean(JSON.parse(Buffer.concat(chunks).toString())); } catch {}
    if (!body) return send(400, { ok: false });
    const url = 'https://www.google-analytics.com/mp/collect?measurement_id=' +
      encodeURIComponent(measurementId) + '&api_secret=' + encodeURIComponent(secret);
    const upstream = await provider(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10000), body: JSON.stringify(body),
    });
    send(upstream.ok ? 200 : 502, { ok: upstream.ok });
  };
}
module.exports = { ga4Route, clean };
