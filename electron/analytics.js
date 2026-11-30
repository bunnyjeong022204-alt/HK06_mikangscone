// 사용 통계: 정해 둔 이벤트 이름과 앱 버전·OS만 운영 서버(/track)로 보내고, 서버가 GA4로 넘긴다.
// 메모 내용은 보내지 않는다. 설정의 "사용 통계 보내기"가 꺼져 있으면 아무것도 보내지 않는다.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { app } = require('electron');
const config = require('./ai-service.json');

const origin = process.env.MEMO_AI_ORIGIN || config.origin;
const sessionId = String(Math.floor(Date.now() / 1000));
let enabled = null; // 화면이 설정을 알려주기 전까지는 모아 둔다.
let pending = [];
let clientId = null;

function getClientId() {
  if (clientId) return clientId;
  const file = path.join(app.getPath('userData'), 'analytics-id');
  try { clientId = fs.readFileSync(file, 'utf8').trim(); } catch {}
  if (!/^[0-9a-f-]{36}$/.test(clientId || '')) {
    clientId = randomUUID();
    try { fs.writeFileSync(file, clientId); } catch {}
  }
  return clientId;
}

function send(events) {
  if (!origin || (!app.isPackaged && !process.env.MEMO_ANALYTICS_DEV)) return;
  let url;
  try { url = new URL('/track', origin); } catch { return; }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1')) return;
  fetch(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: getClientId(), events }),
  }).catch(() => {});
}

function track(name, params = {}) {
  const event = { name, params: { ...params, session_id: sessionId, app_version: app.getVersion(), platform: process.platform } };
  if (enabled === null) { if (pending.length < 20) pending.push(event); return; }
  if (enabled) send([event]);
}

function setEnabled(on) {
  enabled = !!on;
  const queued = pending;
  pending = [];
  if (enabled && queued.length) send(queued);
}

module.exports = { track, setEnabled };
