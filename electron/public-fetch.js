// 웹에서 끌어온 사진 주소를 메인 프로세스가 대신 받을 때, 내 컴퓨터·공유기 같은 내부망 주소로는 요청하지 않는다.
const dns = require('node:dns/promises');
const net = require('node:net');

function ipv4Private(ip) {
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||   // CGNAT
    (a === 169 && b === 254) ||             // 링크 로컬 (클라우드 메타데이터 포함)
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19));
}

function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) return ipv4Private(ip);
  if (!net.isIPv6(ip)) return true;
  const v6 = ip.toLowerCase().replace(/^\[|\]$/g, '');
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
  if (mapped) return ipv4Private(mapped[1]);
  return v6 === '::' || v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || /^ff/.test(v6) ||
    /^::ffff:/.test(v6) || /^64:ff9b:/.test(v6);
}

async function assertPublicUrl(url, lookup = dns.lookup) {
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid image URL');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (/^localhost$|\.localhost$|\.local$|\.internal$/i.test(host)) throw new Error('Private image URL');
  const addresses = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) throw new Error('Private image URL');
}

// 리다이렉트도 한 단계씩 직접 따라가며 매번 주소를 다시 확인한다.
async function fetchPublic(source, { provider = fetch, lookup = dns.lookup, maxRedirects = 5, timeout = 15000 } = {}) {
  const signal = AbortSignal.timeout(timeout);
  let url = new URL(source);
  for (let hop = 0; ; hop++) {
    await assertPublicUrl(url, lookup);
    const response = await provider(url, { credentials: 'omit', redirect: 'manual', signal });
    if (response.status < 300 || response.status >= 400) return response;
    await response.body?.cancel();
    const next = response.headers.get('location');
    if (!next || hop >= maxRedirects) throw new Error('Image unavailable');
    url = new URL(next, url);
  }
}

module.exports = { fetchPublic, assertPublicUrl, isPrivateAddress };
