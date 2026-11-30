// PeeKit — 메인 프로세스
// 화면 전체를 덮는 투명한 "오버레이" 창 하나에 책갈피·캐릭터·메모지를 그린다.
// 오버레이는 평소 클릭이 아래 창으로 통과하고(click-through), 마우스가 책갈피/캐릭터/메모 위에 있을 때만 클릭을 받는다.
const path = require('path');
const {
  app, BrowserWindow, screen, ipcMain, Tray, Menu, Notification, globalShortcut,
  nativeImage, session, shell,
} = require('electron');
const store = require('./store');
const hostedAI = require('./hosted-ai');
const analytics = require('./analytics');
const ai = require('./ai');
const { watchForeground } = require('./foreground');
const { getWeather } = require('./weather');
const { calendar } = require('./google-calendar');
const { displayEdge } = require('./display-edge');

// Keep the original Electron profile after the product rename.
const profile = process.env.MIKKANG_USER_DATA || path.join(app.getPath('appData'), 'Mikang Memo');
require('node:fs').mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
const pet = require('../dist-pet/main/index.cjs');

const ARGS = process.argv.slice(1);
const DEMO = ARGS.includes('--demo');            // 가짜 바탕화면 배경을 깔아 미리보기 (개발·스크린샷용)
const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';

// 이미 실행 중이면 그 앱에 알리고(second-instance) 이 프로세스는 바로 끝낸다.
const HAS_LOCK = app.requestSingleInstanceLock();
if (!HAS_LOCK) app.exit(0);
app.setAppUserModelId('com.mikangscone.bookmarkmemo');
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-transparent-visuals');

const MODES = ['auto', 'desktop'];
let win = null, tray = null, interactive = false, lastCursor = '', modeOverride = 'auto';
let display = null;
let quitting = false;
let stopBackground = () => {};
let petControls = null;
let proPreview = false;

const send = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };

function placeOverlay(target) {
  if (!win || win.isDestroyed()) return;
  display = target || screen.getAllDisplays().find(d => d.id === display?.id) || screen.getPrimaryDisplay();
  lastCursor = '';
  const wa = display.workArea;
  win.setBounds({ x: wa.x, y: wa.y, width: wa.width, height: wa.height });
  send('display', { width: wa.width, height: wa.height });
}

function createOverlay() {
  display = screen.getPrimaryDisplay();
  const wa = display.workArea;
  win = new BrowserWindow({
    x: wa.x, y: wa.y, width: wa.width, height: wa.height,
    transparent: !DEMO, backgroundColor: DEMO ? '#cdd9e6' : '#00000000',
    frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, hasShadow: false, alwaysOnTop: true,
    ...(IS_MAC ? { type: 'panel' } : {}),
    show: false, title: 'PeeKit', icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  if (IS_MAC) {
    win.setAlwaysOnTop(true, 'floating');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    require('../dist-pet/main/stationary.node').pin(win.getNativeWindowHandle());
  } else {
    win.setAlwaysOnTop(true, 'pop-up-menu');
  }
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(__dirname, '..', 'src', 'index.html'), { query: { demo: DEMO ? '1' : '' } });
  win.once('ready-to-show', () => { win.showInactive(); placeOverlay(); });
  win.on('blur', () => send('win-blur'));
  win.on('closed', () => {
    win = null;
    if (!quitting) app.quit();
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  // 오버레이 화면이 다른 페이지로 바뀌지 않게 한다 (링크를 끌어다 놓거나 눌렀을 때 등).
  // 웹 주소면 기본 브라우저에서 대신 연다.
  win.webContents.on('will-navigate', (event, url) => {
    event.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });
  win.webContents.on('will-redirect', (event) => event.preventDefault());
}

function setInteractive(on) {
  if (!win || on === interactive) return;
  interactive = on;
  if (on) win.setIgnoreMouseEvents(false);
  else win.setIgnoreMouseEvents(true, { forward: true });
}

// 마우스 위치를 계속 렌더러에 알려준다 (가장자리 미리보기, 클릭 통과 판정에 사용).
function startCursorFeed() {
  return setInterval(() => {
    if (!win || !display) return;
    const p = screen.getCursorScreenPoint();
    const target = screen.getDisplayNearestPoint(p);
    const bounds = win.getContentBounds();
    const zoom = win.webContents.getZoomFactor();
    const edge = displayEdge(p, target);
    const msg = { x: (p.x - bounds.x) / zoom, y: (p.y - bounds.y) / zoom, edge, on: display.id === target.id, displayId: target.id };
    const sig = `${msg.x},${msg.y},${edge},${target.id},${msg.on}`;
    if (sig !== lastCursor) { lastCursor = sig; send('cursor', msg); }
  }, 40);
}

ipcMain.handle('win:peek-display', (event, id, side) => {
  if (event.sender !== win?.webContents) return false;
  const point = screen.getCursorScreenPoint();
  const target = screen.getDisplayNearestPoint(point);
  if (target.id !== id || !side || displayEdge(point, target) !== side) return false;
  if (display.id !== id) placeOverlay(target);
  return true;
});

function startForegroundWatch() {
  const ownPids = () => app.getAppMetrics().map((m) => m.pid).concat(process.pid);
  return watchForeground((info) => send('fg', info), ownPids);
}

function trayIcon() {
  const f = IS_MAC ? 'trayTemplate.png' : 'tray.png';
  const img = nativeImage.createFromPath(path.join(__dirname, '..', 'build', f));
  if (IS_MAC) img.setTemplateImage(true);
  return img.isEmpty() ? nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png')).resize({ width: 18, height: 18 }) : img;
}
let memoTips = [];
const hiddenTips = require('../dist-pet/main/hidden-guides.json').filter(({ id }) =>
  (!id.startsWith('windows:') || IS_WIN) && (!id.startsWith('mac:') || IS_MAC));
let petGuides = true;
function buildTrayMenu() {
  const mode = (v, label) => ({ label, type: 'radio', checked: modeOverride === v, click: () => { modeOverride = v; send('cmd', 'mode:' + v); buildTrayMenu(); } });
  const items = [
    { label: '책갈피 펼치기', accelerator: 'CommandOrControl+Shift+M', click: () => send('cmd', 'summon') },
    { label: '새 메모', click: () => send('cmd', 'new') },
    { label: '일정 보기', click: () => send('cmd', 'agenda') },
    { label: '전체보기', click: () => send('cmd', 'board') },
    { label: 'AI 비서', click: () => send('cmd', 'assistant') },
    petControls?.state().present
      ? { label: '데스크톱 펫 숨기기', click: () => pet.setPetVisible(false) }
      : { label: '펫 소환하기', click: () => petControls?.show() },
    { type: 'separator' },
    { label: '화면 모드', submenu: [mode('auto', '펫에서 열기'), mode('desktop', '책갈피 표시')] },
    { label: '설정…', click: () => send('cmd', 'settings') },
    { label: '데이터 폴더 열기', click: () => shell.openPath(store.dir()) },
    { type: 'separator' },
    { label: '종료', role: 'quit' },
  ];
  tray.setContextMenu(Menu.buildFromTemplate(items));
  petControls?.setFeatureTips([...memoTips, ...hiddenTips], petGuides);
}
async function openDroppedMacPhotos(paths) {
  const fs = require('node:fs/promises');
  const photos = [];
  let remaining = 60 * 1024 * 1024;
  for (const file of paths) {
    if (!/\.(jpe?g|jfif|pjpeg|pjp|png|apng|gif|webp|bmp|dib|svg|avif|heic|heif|ico|cur|tiff?)$/i.test(file)) continue;
    if (photos.length === 6) { send('pet-photo-error', '사진은 메모 하나에 6장까지 담을 수 있어요.'); break; }
    try {
      const stat = await fs.stat(file);
      if (!stat.isFile()) continue;
      if (stat.size > remaining) { send('pet-photo-error', '한 번에 60MB 이하의 사진을 놓아 주세요.'); continue; }
      const bytes = await fs.readFile(file);
      remaining -= bytes.byteLength;
      photos.push({ name: path.basename(file), type: '', bytes });
    } catch { send('pet-photo-error', '사진 파일을 읽을 수 없어요.'); }
  }
  if (photos.length) send('pet-photos', photos);
}
function createTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip(IS_MAC ? 'PeeKit · 사진을 놓아 메모 만들기' : 'PeeKit');
  if (IS_MAC) {
    tray.on('drop-files', (_event, files) => { void openDroppedMacPhotos(files); }); // @pet-tip mac:tray-drop 맥에서는 메뉴 막대의 PeeKit 아이콘에 사진이나 선택한 글을 끌어다 놓아
    tray.on('drop-text', (_event, text) => {
      if (text.trim()) send('pet-content', { text: text.slice(0, 100000), imageUrl: '' });
    });
  }
  buildTrayMenu();
  if (IS_WIN) tray.on('click', () => send('cmd', 'summon')); // @pet-tip windows:tray-click 윈도우 알림 영역의 메모링 아이콘을 한 번 눌러 책갈피를 펼쳐
}

function registerShortcuts() {
  globalShortcut.register('CommandOrControl+Shift+M', () => send('cmd', 'summon')); // @pet-tip app:summon 다른 창에서 책갈피를 열려면 윈도우는 Ctrl+Shift+M, 맥은 Command+Shift+M을 눌러
}

/* ───────── IPC ───────── */
// 오버레이 창의 원래 화면(src/index.html)에서 온 요청만 받는다.
// 같은 창이라도 다른 페이지로 바뀌었거나 iframe에서 보낸 요청은 거절한다.
const { pathToFileURL, fileURLToPath } = require('node:url');
const packageRoot = path.resolve(__dirname, '..');
const overlayPath = path.join(packageRoot, 'src', 'index.html');
const overlayURLs = new Set([pathToFileURL(overlayPath).href]);
function isOverlayPage(url) {
  const page = url.split(/[?#]/)[0];
  if (overlayURLs.has(page)) return true;
  if (!IS_WIN || !app.isPackaged || !page.startsWith('file:///')) return false;
  try {
    const file = fileURLToPath(page);
    const root = path.dirname(path.dirname(file));
    if (path.relative(root, file) !== path.join('src', 'index.html')) return false;
    // A portable build may load the same app.asar through a Windows 8.3 path.
    const nativePath = require('original-fs').realpathSync.native;
    if (nativePath(root) !== nativePath(packageRoot)) return false;
    overlayURLs.add(page);
    return true;
  } catch { return false; }
}
function fromOverlay(event) {
  const frame = event.senderFrame;
  return !!win && !win.isDestroyed() && event.sender === win.webContents &&
    !!frame && frame === win.webContents.mainFrame && isOverlayPage(frame.url);
}
// handle/on 대신 쓰면 출처 확인을 빠뜨릴 수 없다. 거절한 요청에는 rejected 값을 돌려준다.
const overlayHandle = (channel, fn, rejected = { ok: false }) =>
  ipcMain.handle(channel, (event, ...args) => (fromOverlay(event) ? fn(event, ...args) : rejected));
const overlayOn = (channel, fn) =>
  ipcMain.on(channel, (event, ...args) => { if (fromOverlay(event)) fn(event, ...args); });

ipcMain.on('state:flush', (event, state) => {
  if (!fromOverlay(event)) { event.returnValue = false; return; }
  try { store.saveState(state); event.returnValue = true; }
  catch { event.returnValue = false; }
});
overlayHandle('state:load', () => store.loadState(), null);
overlayHandle('state:save', async (_e, s) => { await store.saveStateAsync(s); return true; }, false);
let memoRegionActive = false;
overlayOn('win:memo-region', (_event, rects) => {
  if (!IS_WIN || !Array.isArray(rects)) return;
  const scale = win.webContents.getZoomFactor();
  const shape = rects.map(([x,y,right,bottom]) => ({
    x: Math.floor(x*scale), y: Math.floor(y*scale),
    width: Math.ceil(right*scale)-Math.floor(x*scale),
    height: Math.ceil(bottom*scale)-Math.floor(y*scale)
  }));
  win.setShape(shape);
  memoRegionActive = shape.length > 0;
  if (memoRegionActive) setInteractive(true);
});
overlayOn('win:interactive', (_e, on) => setInteractive(memoRegionActive || !!on));
overlayOn('win:focus', () => { if (IS_MAC) app.focus({ steal: true }); win.focus(); });
overlayOn('win:release', () => { if (IS_WIN) win.blur(); });
overlayHandle('app:info', () => ({ platform: process.platform, version: app.getVersion().replace(/\+(\d+)$/, '.$1'), demo: DEMO, args: ARGS, proPreview: !app.isPackaged || DEMO }), null);
ipcMain.handle('memo-pet:visible', (event, visible) => {
  if (!fromOverlay(event)) return false;
  if (visible === true) petControls?.show();
  else if (visible === false) pet.setPetVisible(false);
  return petControls?.state().present ?? false;
});
ipcMain.handle('memo-pet:controls', async (event, action, id) => {
  if (!fromOverlay(event) || !petControls) return null;
  if (action === 'show') petControls.show(typeof id === 'string' ? id : undefined);
  if (action === 'photo' && proPreview && typeof id === 'string') {
    petControls.importPhoto(id);
  }
  return petControls.state();
});
ipcMain.handle('memo-pet:schedule-speech', (event, text, id) => {
  if (!fromOverlay(event) || typeof text !== 'string') return false;
  const line = text.trim().slice(0, 160);
  return line ? (petControls?.speakSchedule(line, id) ?? false) : false;
});
ipcMain.on('memo-pet:show-briefing', (event, id, text) => {
  if (fromOverlay(event) && typeof id === 'string' && typeof text === 'string') {
    petControls?.showBriefing(id, text.slice(0, 600));
  }
});
overlayOn('app:openData', () => shell.openPath(store.dir()));
ipcMain.on('pet:perch', (event, id, anchor) => {
  if (!fromOverlay(event) || !(id === null || typeof id === 'string')) return;
  const origin = win.getBounds();
  const target = anchor && [anchor.x, anchor.y, anchor.width, anchor.height].every(Number.isFinite)
    ? { x: origin.x + anchor.x, y: origin.y + anchor.y, width: anchor.width, height: anchor.height, silent: anchor.silent === true, dashboard: anchor.dashboard === true } : undefined;
  petControls?.perch(id, target);
});
overlayOn('app:quit', () => app.quit());
ipcMain.on('settings:apply', (event, s) => {
  if (!s || typeof s !== 'object' || !fromOverlay(event)) return;
  if (typeof s.analytics === 'boolean') analytics.setEnabled(s.analytics);
  if (typeof s.petGuides === 'boolean') {
    petGuides = s.petGuides;
    if (tray && !Array.isArray(s.overviewCards)) buildTrayMenu();
  }
  if (Array.isArray(s.overviewCards)) {
    if (Array.isArray(s.memoTips)) memoTips = s.memoTips.filter(tip => typeof tip?.id === 'string' && typeof tip.instruction === 'string');
    if (tray) buildTrayMenu();
  }
  if (s.petVolume !== undefined) petControls?.setVolume(s.petVolume);
  if (s.bookmarkSide === 'left' || s.bookmarkSide === 'right') petControls?.setBookmarkSide(s.bookmarkSide);
  if (s.petSize !== undefined) petControls?.setSize(s.petSize);
  if (typeof s.proPreview === 'boolean') {
    proPreview = (!app.isPackaged || DEMO) && s.proPreview;
  }
  if (typeof s.launchAtLogin === 'boolean' && app.isPackaged) {
    const portable = IS_WIN && process.env.PORTABLE_EXECUTABLE_FILE;
    app.setLoginItemSettings({ openAtLogin: s.launchAtLogin, openAsHidden: true, ...(portable ? { path: portable } : {}) });
  }
  if (MODES.includes(s.modeOverride) && s.modeOverride !== modeOverride) { modeOverride = s.modeOverride; if (tray) buildTrayMenu(); }
});

overlayOn('notify', (_e, payload) => {
  if (!payload || typeof payload !== 'object' || !Notification.isSupported()) return;
  const title = typeof payload.title === 'string' ? payload.title.slice(0, 200) : '';
  const body = typeof payload.body === 'string' ? payload.body.slice(0, 1000) : '';
  const noteId = typeof payload.noteId === 'string' ? payload.noteId : null;
  if (!title && !body) return;
  const n = new Notification({ title, body, silent: false });
  n.on('click', () => { if (noteId) send('open-note', noteId); });
  n.show();
});

const personalOpenAI = require('./personal-openai');
const openAIRequest = (route, payload) => {
  const key = !hostedAI.direct && store.getKey('openai');
  return key ? personalOpenAI.request(key, route, payload) : hostedAI.request(route, store.getKey('hosted'), payload);
};
const notion = require('./notion-export').session();
overlayHandle('notion:action', (_e, action, data) => (notion ? notion(action, data) : { ok: false }));
const keyStatus = () => ({...store.keyStatus(), ...hostedAI.direct?.status()});
overlayHandle('keys:status', keyStatus, {});
overlayHandle('keys:set', (_e, name, value) => {
  if (typeof value !== 'string' && value != null) return { ...keyStatus(), error: '키 형식을 확인해 주세요.' };
  try {
    if (hostedAI.direct && ['openai','kma'].includes(name)) hostedAI.direct.set(name, value || '');
    else if (['anthropic', 'hosted', 'openai', 'kma'].includes(name)) store.setKey(name, value);
    return keyStatus();
  } catch (e) { return { ...keyStatus(), error: e.message || '키를 저장하지 못했어요.' }; }
}, {});

// 웹에서 끌어온 사진 주소. 내부망(내 컴퓨터·공유기 등) 주소와 그쪽으로 넘기는 리다이렉트는 거절한다.
const { fetchPublic } = require('./public-fetch');
overlayHandle('image:dropped-url', async (_e, source) => {
  if (typeof source !== 'string') throw new Error('Invalid image URL');
  const response = await fetchPublic(source);
  const type = response.headers.get('content-type')?.split(';')[0] || '';
  if (!response.ok || !type.startsWith('image/')) { await response.body?.cancel(); throw new Error('Image unavailable'); }
  const limit = 60 * 1024 * 1024;
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw new Error('Image too large');
    chunks.push(chunk);
  }
  return { bytes: Buffer.concat(chunks, size), type };
}, null);
// 아이폰 HEIC 사진 → JPEG (화면 쪽 보안 규칙을 느슨하게 하지 않도록 메인 프로세스에서 변환)
overlayHandle('image:heic', async (_e, buf) => {
  if (!(buf instanceof ArrayBuffer || ArrayBuffer.isView(buf)) || buf.byteLength > 60 * 1024 * 1024) throw new Error('Invalid HEIC data');
  const convert = require('heic-convert');
  const out = await convert({ buffer: Buffer.from(buf), format: 'JPEG', quality: 0.85 });
  return new Uint8Array(out);
}, null);
overlayHandle('ai:summarize', async (_e, payload) => {
  const key = store.getKey('anthropic');
  if (!key) return { ok: false, reason: 'nokey' };
  const input = payload && typeof payload === 'object' ? payload : {};
  const notes = Array.isArray(input.notes) ? input.notes : [];
  const voice = typeof input.voice === 'string' ? input.voice.slice(0, 300) : '';
  try { return { ok: true, text: await ai.summarizeAll(key, { notes, voice }) }; }
  catch (e) { return { ok: false, reason: 'error', error: ai.describeError(e) }; }
});
const mentionNote = require('./note-chatter').createNoteChatter(
  () => JSON.parse(require('node:fs').readFileSync(path.join(store.dir(), 'data.json'), 'utf8')),
  () => ({openai:store.getKey('openai'), anthropic:store.getKey('anthropic')})
);
ipcMain.handle('pet:note-chatter', async (event, id) => {
  const url = require('node:url').pathToFileURL(path.join(__dirname, '../dist-pet/renderer/index.html')).href;
  if (event.senderFrame !== event.sender.mainFrame || event.senderFrame?.url !== url || typeof id !== 'string') return '';
  try { return await mentionNote(id); } catch { return ''; }
});
overlayHandle('ai:search-notes', async (_e, payload) => {
  if (typeof payload?.query !== 'string' || !Array.isArray(payload.notes)) {
    return { ok: false };
  }
  const key = store.getKey('anthropic');
  if (!key) return { ok: false, reason: 'nokey' };
  const query = payload.query.trim().slice(0, 300);
  const notes = payload.notes.slice(0, 40).map((note) => ({
    title: typeof note?.title === 'string' ? note.title.slice(0, 300) : '',
    text: typeof note?.text === 'string' ? note.text.slice(0, 2600) : '',
  }));
  if (!query || !notes.length) return { ok: true, indexes: [] };
  try { return { ok: true, indexes: await ai.searchNotes(key, { query, notes }) }; }
  catch (e) { return { ok: false, reason: 'error', error: ai.describeError(e) }; }
});
overlayHandle('calendar:action', async (_e, action) => {
  if (!['status','connect','today','disconnect'].includes(action)) return {ok:false};
  if (hostedAI.direct && ['today','connect'].includes(action) && !(await hostedAI.request('/calendar/client')).ok) {
    const selection = await require('electron').dialog.showOpenDialog(win,{title:'Google 데스크톱 OAuth JSON 선택',properties:['openFile'],filters:[{name:'JSON',extensions:['json']}]});
    const state = await calendar('status');
    if (selection.canceled) return state;
    try { hostedAI.direct.useGoogle(JSON.parse(require('fs').readFileSync(selection.filePaths[0],'utf8').replace(/^\uFEFF/,''))); }
    catch { return {...state,ok:false,error:'Google 데스크톱 앱용 OAuth JSON을 선택해 주세요.'}; }
  }
  return calendar(action);
});
overlayHandle('weather:get', async (_e, city) => {
  try { return await getWeather(typeof city === 'string' ? city : ''); }
  catch { return { ok: false, error: '날씨를 가져오지 못했어요. 인터넷 연결을 확인해 주세요.' }; }
});
overlayHandle('keys:test', (_e, name) => name === 'kma' ? getWeather('서울') : name === 'openai' ? openAIRequest('/status') : name === 'hosted' ? hostedAI.request('/status', store.getKey(name)) : ai.testKey(store.getKey('anthropic')));
overlayHandle('ai:merge-candidates', (_e, notes) => openAIRequest('/merge-candidates', { notes }));
overlayOn('analytics:track', (_e, name, pet) => {
  if (name === 'note_create') analytics.track(name);
  else if (name === 'pet_select' && typeof pet === 'string') analytics.track(name, { pet });
});
async function organize(payload) {
  if (!payload || typeof payload !== 'object') return { ok: false, reason: 'error', error: '메모 형식을 확인해 주세요.' };
  const code = store.getKey('hosted');
  if (hostedAI.direct ? hostedAI.direct.status().openai : store.getKey('openai') || code) return openAIRequest('/organize', payload);
  if (payload.kind === 'meeting') return {ok:false,error:'회의록 정리를 사용하려면 AI 이용 코드나 OpenAI 키를 연결해 주세요.'};
  const key = store.getKey('anthropic');
  if (!key) return { ok: false, reason: 'nokey' };
  try { return { ok: true, result: await ai.organize(key, payload) }; }
  catch (e) { return { ok: false, reason: 'error', error: ai.describeError(e) }; }
}
overlayHandle('ai:organize', async (_e, payload) => {
  const result = await organize(payload);
  if (result.reason !== 'nokey') analytics.track('ai_organize', { kind: payload?.kind, result: result.ok ? 'ok' : 'fail' });
  return result;
});

/* ───────── 시작 ───────── */
app.on('second-instance', (_event, args) => {
  if (args.includes('--overview')) send('cmd', 'board');
  else if (petControls && !petControls.state().present) petControls.show();
  else send('cmd', 'summon');
});
app.whenReady().then(() => {
  if (!HAS_LOCK) return;
  analytics.track('app_open');
  if (IS_MAC && app.dock) app.dock.hide(); // 독 아이콘 없이 상주 (메뉴 막대 아이콘으로 조작)
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(['notifications', 'clipboard-sanitized-write'].includes(perm)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => ['notifications'].includes(perm));
  petControls = pet.startPet(() => {
    if (tray) buildTrayMenu();
    send('pet-changed');
  }, (anchor) => {
    if (!win) return;
    const target = screen.getDisplayNearestPoint({ x: Math.round(anchor.x + anchor.width / 2), y: Math.round(anchor.y + anchor.height / 2) });
    if (target.id !== display.id) placeOverlay(target);
    const origin = win.getBounds();
    send('cmd', 'pet-bookmarks', { ...anchor, x: anchor.x - origin.x, y: anchor.y - origin.y });
  }, (id) => send('pet-menu-selected', id),
  (id) => send('pet-briefing-request', id), (photos) => send('pet-photos', photos),
  (message) => send('pet-photo-error', message), (target) => send('cmd', target || 'board'), (content) => send('pet-content', content));
  createOverlay();
  createTray();
  registerShortcuts();
  const cursorTimer = startCursorFeed();
  const stopForeground = startForegroundWatch();
  stopBackground = () => {
    clearInterval(cursorTimer);
    stopForeground();
  };
  for (const event of ['display-metrics-changed', 'display-added', 'display-removed']) {
    screen.on(event, () => placeOverlay());
  }
});
app.on('before-quit', () => { quitting = true; stopBackground(); });
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
