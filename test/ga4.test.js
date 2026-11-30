const test = require('node:test');
const assert = require('node:assert/strict');
const { openLedger } = require('../server/ledger');
const { service } = require('../server');

test('/track forwards only allowed events and params to GA4 with the server-side secret', async t => {
  process.env.GA4_API_SECRET = 'test-secret';
  t.after(() => { delete process.env.GA4_API_SECRET; });
  const calls = [];
  const provider = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true }; };
  const server = service(openLedger(':memory:'), '', provider).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = body => fetch(base + '/track', { method: 'POST', body: JSON.stringify(body) });
  const id = '123e4567-e89b-42d3-a456-426614174000';

  const ok = await post({ client_id: id, events: [{ name: 'ai_organize', params: { kind: 'memo', result: 'ok', text: '비밀 메모', session_id: '1764480000' } }] });
  assert.equal(ok.status, 200);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /measurement_id=G-WEPSXPLKBJ&api_secret=test-secret$/);
  assert.deepEqual(calls[0].body, { client_id: id, events: [{ name: 'ai_organize', params: { engagement_time_msec: 1, kind: 'memo', result: 'ok', session_id: '1764480000' } }] });

  assert.equal((await post({ client_id: id, events: [{ name: 'purchase' }] })).status, 400);
  assert.equal((await post({ client_id: 'x', events: [{ name: 'app_open' }] })).status, 400);
  assert.equal(calls.length, 1);
});
