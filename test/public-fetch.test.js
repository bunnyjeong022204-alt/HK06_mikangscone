const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchPublic, isPrivateAddress } = require('../electron/public-fetch');
const { rateLimiter } = require('../server');

const publicDns = async () => [{ address: '93.184.216.34' }];

test('private, loopback and link-local addresses are recognised', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0',
    '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['93.184.216.34', '8.8.8.8', '172.32.0.1', '2606:4700::1111']) assert.equal(isPrivateAddress(ip), false, ip);
});

test('dropped image URLs cannot reach the local network', async () => {
  const provider = async () => { throw new Error('must not fetch'); };
  await assert.rejects(fetchPublic('http://127.0.0.1/admin', { provider }), /Private/);
  await assert.rejects(fetchPublic('http://[::1]/', { provider }), /Private/);
  await assert.rejects(fetchPublic('http://localhost:8080/', { provider }), /Private/);
  await assert.rejects(fetchPublic('http://router.example/', { provider, lookup: async () => [{ address: '192.168.0.1' }] }), /Private/);
  await assert.rejects(fetchPublic('file:///etc/passwd', { provider }), /Invalid/);
  await assert.rejects(fetchPublic('https://user:pw@example.org/a.png', { provider }), /Invalid/);
});

test('redirects are followed one hop at a time and re-checked', async () => {
  const seen = [];
  const provider = async (url, options) => {
    seen.push(url.href);
    assert.equal(options.redirect, 'manual');
    if (url.pathname === '/start') return new Response(null, { status: 302, headers: { location: '/image.png' } });
    if (url.pathname === '/image.png') return new Response('png', { headers: { 'content-type': 'image/png' } });
    return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data' } });
  };
  const ok = await fetchPublic('https://cdn.example/start', { provider, lookup: publicDns });
  assert.equal(await ok.text(), 'png');
  assert.deepEqual(seen, ['https://cdn.example/start', 'https://cdn.example/image.png']);
  await assert.rejects(fetchPublic('https://cdn.example/evil', { provider, lookup: publicDns }), /Private/);
});

test('open calendar and weather routes are limited per address', () => {
  let now = 0;
  const allow = rateLimiter(2, 1000, () => now);
  const req = ip => ({ headers: {}, socket: { remoteAddress: ip } });
  assert.equal(allow(req('a')), true);
  assert.equal(allow(req('a')), true);
  assert.equal(allow(req('a')), false);
  assert.equal(allow(req('b')), true);
  now = 1000;
  assert.equal(allow(req('a')), true);
});
