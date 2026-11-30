// 내 컴퓨터(userData 폴더)에 메모와 설정을 저장한다. API 키는 OS 키체인 기반 safeStorage로 암호화한다.
const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');

const dir = () => app.getPath('userData');
const file = (n) => path.join(dir(), n);

function readState(name) {
  try {
    const state = JSON.parse(fs.readFileSync(file(name), 'utf8'));
    if (!Array.isArray(state?.notes)) throw new SyntaxError('메모 목록이 없습니다.');
    return state;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}
let primaryValid = false;
let writable = false;
function loadState() {
  writable = false;
  primaryValid = false;
  let damaged = false;
  let state;
  try { state = readState('data.json'); }
  catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    fs.copyFileSync(file('data.json'), file('data.damaged-' + require('crypto').randomUUID() + '.json'));
    damaged = true;
  }
  primaryValid = !!state;
  if (!state) {
    try { state = readState('data.bak.json'); }
    catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      fs.renameSync(file('data.bak.json'), file('backup.damaged-' + require('crypto').randomUUID() + '.json'));
      damaged = true;
    }
    if (state) state._recoveryNotice = '마지막 정상 백업에서 메모를 복구했어요.';
    else if (damaged) state = { notes: [], _recoveryNotice: '손상된 파일을 데이터 폴더에 보관했어요. 복구할 백업이 없어 빈 목록으로 열었어요.' };
  }
  writable = true;
  return state;
}
// 백업(data.bak.json)은 저장할 때마다가 아니라 이 간격마다 한 번만 새로 만든다.
// 사진이 든 큰 메모 파일을 매번 복사하면 메인 프로세스가 멈추기 때문이다.
const BACKUP_INTERVAL = 10 * 60 * 1000;
let lastBackup = 0;
let generation = 0;       // 저장 요청 순번. 늦게 끝난 옛 저장이 새 저장을 덮어쓰지 않게 한다.
let queue = Promise.resolve();
const tmpName = () => 'data.' + require('crypto').randomUUID() + '.tmp';

function checkWritable(state) {
  if (!writable || !Array.isArray(state?.notes)) throw new Error('메모 저장소를 확인해 주세요.');
}
function finishWrite(tmp) {
  fs.renameSync(file(tmp), file('data.json'));
  if (!primaryValid && !fs.existsSync(file('data.bak.json'))) fs.copyFileSync(file('data.json'), file('data.bak.json'));
  primaryValid = true;
}

// 앱을 닫을 때처럼 반드시 바로 끝나야 하는 저장. 진행 중인 비동기 저장보다 항상 우선한다.
function saveState(state) {
  checkWritable(state);
  const mine = ++generation;
  if (primaryValid && Date.now() - lastBackup > BACKUP_INTERVAL) {
    fs.copyFileSync(file('data.json'), file('data.bak.tmp'));
    fs.renameSync(file('data.bak.tmp'), file('data.bak.json'));
    lastBackup = Date.now();
  }
  fs.mkdirSync(dir(), { recursive: true });
  const tmp = tmpName();
  fs.writeFileSync(file(tmp), JSON.stringify(state));
  if (mine === generation) finishWrite(tmp); else fs.rmSync(file(tmp), { force: true });
}

// 평소 저장. 파일 쓰기와 백업 복사를 비동기로 해서 커서·펫 움직임이 끊기지 않게 한다.
function saveStateAsync(state) {
  checkWritable(state);
  const mine = ++generation;
  const text = JSON.stringify(state);
  const run = async () => {
    if (mine !== generation) return;   // 더 새로운 저장이 이미 들어왔다.
    const fsp = fs.promises;
    await fsp.mkdir(dir(), { recursive: true });
    if (primaryValid && Date.now() - lastBackup > BACKUP_INTERVAL) {
      await fsp.copyFile(file('data.json'), file('data.bak.tmp'));
      fs.renameSync(file('data.bak.tmp'), file('data.bak.json'));
      lastBackup = Date.now();
    }
    const tmp = tmpName();
    await fsp.writeFile(file(tmp), text);
    // 이 확인과 교체 사이에는 다른 코드가 끼어들 수 없다 (동기 실행).
    if (mine === generation) finishWrite(tmp); else await fsp.rm(file(tmp), { force: true });
  };
  const task = queue.then(run);
  queue = task.catch(() => {});
  return task;
}

let keys = null;
let keysUnreadable = false;   // keys.bin이 있지만 지금은 풀 수 없음 (보안 저장소 상태가 바뀐 경우 등)
function parseKeys(txt) {
  const value = JSON.parse(txt);
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}
function loadKeys() {
  if (keys) return keys;
  keys = {};
  keysUnreadable = false;
  let buf;
  try { buf = fs.readFileSync(file('keys.bin')); } catch { return keys; }
  const attempts = [];
  if (safeStorage.isEncryptionAvailable()) attempts.push(() => parseKeys(safeStorage.decryptString(buf)));
  attempts.push(() => parseKeys(buf.toString('utf8')));   // 예전에 평문으로 저장된 파일
  for (const read of attempts) {
    try { keys = read(); return keys; } catch {}
  }
  keysUnreadable = true;
  return keys;
}
function setKey(name, value) {
  loadKeys();
  const encrypted = safeStorage.isEncryptionAvailable();
  if (value && !encrypted) throw new Error('이 기기의 보안 저장소를 사용할 수 없어 키를 저장하지 않았어요.');
  // 풀 수 없던 파일을 덮어쓰기 전에 따로 보관한다 (보안 저장소가 돌아오면 되살릴 수 있게).
  if (keysUnreadable) {
    fs.renameSync(file('keys.bin'), file('keys.unreadable-' + require('crypto').randomUUID() + '.bin'));
    keysUnreadable = false;
  }
  if (value) keys[name] = String(value).trim(); else delete keys[name];
  fs.mkdirSync(dir(), { recursive: true });
  if (!Object.keys(keys).length) { fs.rmSync(file('keys.bin'), { force: true }); return; }
  const txt = JSON.stringify(keys);
  const tmp = file('keys.bin.tmp');
  fs.writeFileSync(tmp, encrypted ? safeStorage.encryptString(txt) : Buffer.from(txt, 'utf8'), { mode: 0o600 });
  fs.renameSync(tmp, file('keys.bin'));
}
const getKey = name => loadKeys()[name] || (name === 'anthropic' ? process.env.ANTHROPIC_API_KEY : '') || '';
const keyStatus = () => ({ kma: !!getKey('kma'), openai: !!getKey('openai'), anthropic: !!getKey('anthropic'), hosted: !!getKey('hosted') });

module.exports = {
  dir, loadState, saveState, saveStateAsync,
  getKey, setKey, keyStatus,
};
