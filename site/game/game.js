(() => {
  // ───── 측정: GTM(dataLayer)으로 보낸다. 메모로 친 글자 같은 내용은 보내지 않는다. ─────
  const cfg = window.PEEKIT_SITE || {};
  window.dataLayer = window.dataLayer || [];
  const track = (event, params = {}) => window.dataLayer.push({ event, game: 'mangnae', ...params });
  if (/^GTM-[A-Z0-9]+$/.test(cfg.gtmId || '')) {
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    const s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtm.js?id=' + cfg.gtmId;
    document.head.appendChild(s);
  }

  const $ = (id) => document.getElementById(id);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = $('frame');
  const pageUrl = location.origin + location.pathname;

  // 휴대폰은 키보드가 없어서 PC로 안내한다.
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPad|iPod/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua))) {
    frame.hidden = true;
    $('phone').hidden = false;
    $('phone-copy').addEventListener('click', async (e) => {
      try {
        if (navigator.share) await navigator.share({ title: '막내 서기의 회의록', url: pageUrl });
        else { await navigator.clipboard.writeText(pageUrl); e.target.textContent = '복사했어요'; }
        track('copy_link', { placement: 'game_phone' });
      } catch {}
    });
    return;
  }

  // 알림 방식 실험(H1): 사람마다 펫 말풍선 또는 시스템 알림 중 하나를 무작위로 받는다.
  let variant = localStorage.getItem('mangnae-variant');
  if (variant !== 'pet' && variant !== 'system') {
    variant = Math.random() < 0.5 ? 'pet' : 'system';
    localStorage.setItem('mangnae-variant', variant);
  }

  // ───── 상태 ─────
  const DEFAULTS = { petSound: 'on', petSize: 'mid', petGuide: 'on', side: 'right', peek: 'on', font: '15', autoOrganize: 'auto', preDeadline: '60', preNormal: '10', morning: 'on', launch: 'on', analytics: 'on' };
  let state;
  function resetState() {
    state = {
      pet: null, score: 0, stage: 0, lines: [], spm: [], acc: [], reaction: null, findMs: null,
      muted: $('mute').getAttribute('aria-pressed') === 'true', settings: { ...DEFAULTS }, petClickHook: null,
    };
  }
  resetState();

  function show(screen) {
    frame.dataset.screen = screen;
    $('hud').hidden = !['meeting', 'desktop'].includes(screen);
  }
  function setStep(n) {
    state.stage = n;
    [...$('steps').children].forEach((li, i) => {
      li.classList.toggle('now', i === n - 1);
      li.classList.toggle('done', i < n - 1);
    });
  }
  function addScore(n, anchor) {
    if (n <= 0) return;
    state.score += n;
    $('score').textContent = state.score + '점';
    const r = (anchor || $('score')).getBoundingClientRect(), f = frame.getBoundingClientRect();
    const plus = document.createElement('span');
    plus.className = 'plus';
    plus.textContent = '+' + n;
    plus.style.left = Math.min(r.left - f.left + r.width / 2 - 16, f.width - 60) + 'px';
    plus.style.top = Math.max(r.top - f.top, 60) + 'px';
    frame.appendChild(plus);
    setTimeout(() => plus.remove(), 1000);
  }

  // 제한 시간 막대
  let timer = null;
  function startTimer(ms, onEnd) {
    stopTimer();
    const el = $('timer'), bar = $('timer-bar'), t0 = performance.now();
    el.hidden = false;
    const t = { stopped: false, left: () => Math.max(0, ms - (performance.now() - t0)) };
    const tick = (now) => {
      if (t.stopped) return;
      const left = Math.max(0, ms - (now - t0));
      bar.style.transform = `scaleX(${left / ms})`;
      el.classList.toggle('hurry', left < ms * 0.25);
      if (left <= 0) { t.stopped = true; onEnd(); } else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    timer = t;
    return t;
  }
  function stopTimer() { if (timer) timer.stopped = true; $('timer').hidden = true; }

  function speak(personId, who, text) {
    document.querySelectorAll('.person').forEach((p) => p.classList.remove('speaking'));
    if (personId) $(personId).classList.add('speaking');
    $('talk-who').textContent = who;
    $('talk-text').textContent = text;
    const talk = $('talk');
    talk.hidden = true; void talk.offsetWidth; talk.hidden = false;
  }
  function mission(html) { $('mission').innerHTML = html; }
  const callOn = (el) => { document.querySelectorAll('.call').forEach((x) => x.classList.remove('call')); if (el) el.classList.add('call'); };

  // ───── 펫 ─────
  const SHEETS = {
    'mono-cat': { name: '까망이', walk: [8, 12], idle: [6, 5], react: [4, 10] },
    'pastel-octopus': { name: '문어', walk: [12, 13], idle: [8, 5], react: [4, 10] },
    'vintage-teddy': { name: '곰돌이', walk: [4, 6], idle: [1, 5], react: [4, 10] },
    'block-dino': { name: '공룡', walk: [8, 9], idle: [4, 4], react: [4, 9] },
  };
  function paint(el, pet, anim) {
    const [frames, fps] = SHEETS[pet][anim];
    el.style.backgroundImage = `url(../assets/pets/${pet}-${anim}.webp)`;
    el.style.setProperty('--frames', frames);
    el.style.setProperty('--fps', fps);
    el.style.animationName = 'none'; void el.offsetWidth; el.style.animationName = '';
  }
  document.querySelectorAll('.sprite[data-pet]').forEach((el) => paint(el, el.dataset.pet, 'idle'));

  const walker = $('walker'), petEl = $('pet'), bubble = $('bubble');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let px = 40, dir = 1, mode = 'walk', modeUntil = 0, bubbleTimer = 0, bubbleClick = null, lastChat = 0, holdStill = false;

  function petMode(next, ms) {
    mode = next; modeUntil = performance.now() + ms;
    if (state.pet) paint(petEl, state.pet, next);
  }
  function petSay(text, ms = 2600, onClick) {
    if (!state.pet) return;
    if (state.muted && !onClick) return;
    bubble.textContent = text;
    bubble.classList.toggle('alarm', !!onClick);
    bubbleClick = onClick || null;
    bubble.hidden = false;
    $('voice').textContent = SHEETS[state.pet].name + ': ' + text;
    lastChat = performance.now();
    clearTimeout(bubbleTimer);
    if (ms) bubbleTimer = setTimeout(() => { bubble.hidden = true; bubbleClick = null; }, ms);
    placeBubble();
  }
  function hideBubble() { clearTimeout(bubbleTimer); bubble.hidden = true; bubbleClick = null; }
  function placeBubble() {
    if (bubble.hidden) return;
    const w = bubble.offsetWidth, left = px + 48 - w / 2, right = frame.clientWidth - 12;
    const shift = left < 12 ? 12 - left : left + w > right ? right - (left + w) : 0;
    bubble.style.translate = `calc(-50% + ${shift}px) 0`;
  }
  bubble.addEventListener('click', () => { if (bubbleClick) bubbleClick(); else if (state.petClickHook) state.petClickHook(); });
  petEl.addEventListener('click', () => {
    if (bubbleClick) return bubbleClick();
    if (state.petClickHook) return state.petClickHook();
    petMode('react', 1200);
    petSay(['나 불렀어?', '집중, 집중!', '메모는 내가 챙길게!'][Math.floor(Math.random() * 3)]);
  });

  const CHEERS = ['팀장님 말 빠르다…', '천천히, 정확하게!', '나만 믿어!', '오타는 내가 눈감아 줄게', '숨 한 번 쉬고!'];
  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (state.pet && !reduce) {
      const max = frame.clientWidth - 160;
      if (holdStill) {
        // 펫을 눌러야 하는 순간에는 제자리에 서 있는다.
      } else if (mode === 'walk') {
        px += dir * 42 * dt;
        if (px <= 8 || px >= max) { dir *= -1; px = Math.min(Math.max(px, 8), max); }
        if (now > modeUntil) petMode('idle', 3000 + Math.random() * 2500);
      } else if (now > modeUntil) {
        if (Math.random() < 0.4) dir *= -1;
        petMode('walk', 5000 + Math.random() * 5000);
      }
      walker.style.transform = `translateX(${px}px)`;
      petEl.classList.toggle('flip', dir < 0 && mode === 'walk' && !holdStill);
      placeBubble();
      if (frame.dataset.screen === 'meeting' && bubble.hidden && !holdStill && now - lastChat > 15000) {
        petSay(CHEERS[Math.floor(Math.random() * CHEERS.length)]);
      }
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  $('mute').addEventListener('click', (e) => {
    state.muted = !state.muted;
    e.currentTarget.setAttribute('aria-pressed', String(state.muted));
    e.currentTarget.textContent = state.muted ? '펫 말 걸기' : '펫 조용히';
    if (state.muted && !bubbleClick) hideBubble();
    track('pet_mute', { stage: state.stage, muted: state.muted, pet: state.pet });
  });

  // ───── 한글 타수·정확도 ─────
  const DOUBLE_VOWEL = new Set([9, 10, 11, 14, 15, 16, 19]);
  const DOUBLE_FINAL = new Set([3, 5, 6, 9, 10, 11, 12, 13, 14, 15, 18]);
  function strokes(str) {
    let n = 0;
    for (const ch of str) {
      const c = ch.charCodeAt(0) - 0xac00;
      if (c < 0 || c > 11171) { n += 1; continue; }
      const jung = Math.floor((c % 588) / 28), jong = c % 28;
      n += 1 + (DOUBLE_VOWEL.has(jung) ? 2 : 1) + (jong === 0 ? 0 : DOUBLE_FINAL.has(jong) ? 2 : 1);
    }
    return n;
  }
  function distance(a, b) {
    const x = [...a], y = [...b], d = Array.from({ length: y.length + 1 }, (_, j) => j);
    for (let i = 1; i <= x.length; i++) {
      let prev = d[0]; d[0] = i;
      for (let j = 1; j <= y.length; j++) {
        const tmp = d[j];
        d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (x[i - 1] === y[j - 1] ? 0 : 1));
        prev = tmp;
      }
    }
    return d[y.length];
  }
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const accuracy = (typed, target) => Math.max(0, 1 - distance(norm(typed), norm(target)) / [...target].length);

  // ───── 책갈피 · 메모지 (실제 앱처럼) ─────
  const shelf = $('shelf'), sheet = $('sheet'), workNotes = $('work-notes');
  let shelfHandler = null; // 단계마다 책갈피 클릭을 해석하는 함수
  shelf.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const key = b.id === 'gear' ? 'gear' : b.dataset.note ? 'note:' + b.dataset.note : b.dataset.sec;
    if (key === 'work') {
      const open = workNotes.hidden;
      workNotes.hidden = !open;
      b.setAttribute('aria-expanded', String(open));
    }
    if (shelfHandler) shelfHandler(key, b);
    else if (key === 'gear') openSettings(null);
  });
  function renderWorkNotes(withNew) {
    workNotes.innerHTML = '';
    if (state.savedNote) {
      const n = document.createElement('button');
      n.type = 'button'; n.className = 'note-tab'; n.dataset.note = 'meeting'; n.textContent = state.savedNote;
      workNotes.appendChild(n);
    }
    if (withNew) {
      const n = document.createElement('button');
      n.type = 'button'; n.className = 'note-tab new'; n.dataset.note = 'new'; n.textContent = '+ 새 메모';
      workNotes.appendChild(n);
    }
    $('work-count').textContent = state.savedNote ? '1' : '';
  }
  function closeShelfGroups() { workNotes.hidden = true; shelf.querySelector('[data-sec="work"]').setAttribute('aria-expanded', 'false'); }

  // ───── 화면 흐름 ─────
  $('start').addEventListener('click', () => { show('choose'); document.querySelector('.pet-card').focus(); });
  document.querySelectorAll('.pet-card').forEach((b) => b.addEventListener('click', () => {
    state.pet = b.dataset.pet;
    px = 60; petMode('walk', 4000);
    track('game_start', { pet: state.pet, variant });
    stage1();
  }));

  // 1단계: 펫 → 책갈피 → 새 메모 → 받아쓰기
  const LINES = [
    { id: 'p-lead', who: '박 팀장', say: '신규 앱 런칭은 12월 15일로 확정합니다.', memo: '신규 앱 런칭 12월 15일 확정' },
    { id: 'p-senior', who: '윤 선임', say: '디자인 시안은 다음 주 화요일 3시까지 드릴게요.', memo: '다음 주 화요일 3시까지 시안 제출' },
    { id: 'p-manager', who: '최 대리', say: '광고 예산은 300만 원으로 잡을게요.', memo: '광고 예산 300만 원' },
  ];
  function stage1() {
    show('meeting'); setStep(1);
    sheet.hidden = true; $('summary').hidden = true; shelf.hidden = true; closeShelfGroups();
    $('sheet-lines').innerHTML = ''; $('sheet-input').innerHTML = '';
    $('edge-zone').hidden = true; $('peek').hidden = true;
    state.savedNote = null;
    speak('p-lead', '박 팀장', '자, 회의 시작할게요. 서기는 받아 적어 주세요!');
    mission('<b>메모를 열어야 받아 적죠!</b> 펫을 누르면 책갈피가 나와요.');
    holdStill = true; petMode('idle', 60000);
    petSay('나를 눌러 봐! 메모 열어 줄게', 0);
    callOn(petEl);
    const t0 = performance.now();
    let misclicks = 0, opened = false;
    const limit = 25000;
    const timerRef = startTimer(limit, () => openSheet(true));
    state.petClickHook = () => {
      if (!shelf.hidden) return;
      state.petClickHook = null;
      holdStill = false; hideBubble();
      shelf.hidden = false;
      renderWorkNotes(true);
      mission('<b>업무</b> 책갈피를 눌러서 <b>새 메모</b>를 만드세요.');
      callOn(shelf.querySelector('[data-sec="work"]'));
      petSay('회의는 업무 섹션이지!', 2200);
    };
    shelfHandler = (key) => {
      if (key === 'work') { callOn(workNotes.hidden ? shelf.querySelector('[data-sec="work"]') : workNotes.querySelector('.new')); return; }
      if (key === 'note:new') return openSheet(false);
      if (['life', 'idea', 'add', 'gear'].includes(key)) { misclicks += 1; petSay(key === 'gear' ? '설정은 나중에! 지금은 메모' : '회의 메모는 업무 쪽이야', 1800); }
    };
    function openSheet(auto) {
      if (opened) return;
      opened = true;
      stopTimer();
      state.petClickHook = null; holdStill = false; callOn(null);
      shelf.hidden = false; closeShelfGroups(); renderWorkNotes(false);
      sheet.hidden = false;
      $('sheet-title').textContent = '주간 회의';
      const ms = Math.round(performance.now() - t0);
      if (!auto) addScore(Math.round(20 + 20 * (timerRef.left() / limit)), sheet);
      track('memo_open', { time_ms: ms, misclicks, auto });
      if (auto) petSay('내가 대신 열어 놨어! 빨리 받아 적자', 2200);
      shelfHandler = null;
      nextLine(0);
    }
  }
  function nextLine(i) {
    if (i >= LINES.length) { stopTimer(); track('stage_complete', { stage: 1, score: state.score }); return setTimeout(stage2, 700); }
    const line = LINES[i], limit = 20000;
    speak(line.id, line.who, line.say);
    mission(`<b>받아쓰기 ${i + 1}/3</b> 메모지 아래 문장을 그대로 치고 Enter`);
    const box = $('sheet-input');
    box.innerHTML = '<p class="target" id="target"></p><input class="type-in" id="type-in" autocomplete="off" spellcheck="false" aria-label="받아 적을 문장"><p class="hint">Enter로 메모에 적어요.</p>';
    const target = $('target'), input = $('type-in');
    const chars = [...line.memo];
    target.innerHTML = chars.map((c) => `<span>${c === ' ' ? '&nbsp;' : c}</span>`).join('');
    let composing = false, done = false, wantSubmit = false;
    const t0 = performance.now();
    const paintTarget = () => {
      const typed = [...input.value];
      const upto = composing ? typed.length - 1 : typed.length;
      [...target.children].forEach((s, k) => { s.className = k < upto ? (typed[k] === chars[k] ? 'ok' : 'no') : ''; });
    };
    const submit = () => {
      if (done) return;
      done = true;
      const typed = input.value, ms = performance.now() - t0, acc = accuracy(typed, line.memo);
      const left = timerRef.left();
      state.acc.push(acc);
      if (typed.trim()) state.spm.push(strokes(typed) / (ms / 60000));
      state.lines.push(typed.trim() || '(못 적음)');
      const li = document.createElement('li');
      li.textContent = typed.trim() || '…(놓쳤다)';
      $('sheet-lines').appendChild(li);
      addScore(Math.round(acc * 30 + (acc > 0.5 ? (left / limit) * 10 : 0)), li);
      petMode('react', 900);
      petSay(acc >= 0.95 ? '완벽해!' : acc >= 0.7 ? '뜻은 통해!' : '괜찮아, 다음엔 잡자!', 1600);
      nextLine(i + 1);
    };
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => {
      composing = false; paintTarget();
      if (wantSubmit) setTimeout(submit, 0); // 조합 중에 누른 Enter도 제출로 친다
    });
    input.addEventListener('input', paintTarget);
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      if (e.isComposing || e.keyCode === 229) { wantSubmit = true; return; }
      e.preventDefault(); submit();
    });
    const timerRef = startTimer(limit, submit);
    input.focus();
  }

  // 2단계: 메모 접기 → 자동 정리 + 알람
  function stage2() {
    setStep(2);
    $('sheet-input').innerHTML = '';
    speak('p-lead', '박 팀장', '좋아요, 회의 끝! 요약은 바로 올려 줄 수 있죠?');
    mission('<b>메모를 접으면</b> 피킷이 키워드, 요점, 일정, 알람을 알아서 정리해요. 메모지 위의 <b>접기</b>를 누르세요.');
    const foldBtn = $('fold');
    callOn(foldBtn);
    foldBtn.focus();
    const limit = 12000, t0 = performance.now();
    let finished = false;
    const timerRef = startTimer(limit, () => finish(false));
    foldBtn.onclick = () => finish(true);
    async function finish(byUser) {
      if (finished) return;
      finished = true;
      stopTimer(); callOn(null); foldBtn.onclick = null;
      const left = timerRef.left();
      sheet.classList.add('folding');
      petMode('react', 1200);
      petSay('정리 중… 잠깐만!', 1300);
      await wait(560);
      sheet.hidden = true; sheet.classList.remove('folding');
      state.savedNote = '신규 앱 런칭';
      renderWorkNotes(false);
      showSummary();
      addScore(byUser ? Math.round(30 + 30 * (left / limit)) : 5, $('summary'));
      speak('p-lead', '박 팀장', byUser ? '벌써요? 일정이랑 알람까지 정리됐네.' : '음… 일단 넘어갈게요.');
      track('memo_fold', { by_user: byUser, time_ms: Math.round(performance.now() - t0) });
      track('stage_complete', { stage: 2, score: state.score });
      await wait(1800);
      stage3();
    }
  }
  const LEAD = { '0': '알림 없음', '30': '30분 전에 알려줄게요', '60': '1시간 전에 알려줄게요', '180': '3시간 전에 알려줄게요', '1440': '하루 전에 알려줄게요' };
  function showSummary() {
    const box = $('summary');
    box.innerHTML = `<p class="ai-label">메모를 접어서 피킷이 정리했어요</p><dl><dt>키워드</dt><dd><span class="chip">신규 앱 런칭</span></dd><dt>요점</dt><dd>런칭일 확정, 시안 일정, 광고 예산</dd><dt>일정</dt><dd>12월 15일 (화) 앱 런칭<br>12월 8일 (화) 오후 3시 시안 제출</dd><dt>알람</dt><dd class="alarm-line" id="alarm-line">시안 제출 · ${LEAD[state.settings.preDeadline]}</dd></dl>`;
    box.hidden = false;
  }

  // 3단계: 설정 바꾸기 (탭을 찾아가야 한다)
  const SETTING_TABS = {
    pet: [
      ['petSound', '펫 효과음', [['on', '켜기'], ['off', '끄기']]],
      ['petSize', '펫 크기', [['small', '작게'], ['mid', '보통'], ['big', '크게']]],
      ['petGuide', '펫 기능 설명', [['on', '켜기'], ['off', '끄기']]],
    ],
    screen: [
      ['side', '책갈피 위치', [['left', '왼쪽'], ['right', '오른쪽']]],
      ['peek', '가장자리 미리보기', [['on', '켜기'], ['off', '끄기']]],
      ['font', '메모 글자 크기', [['14', '14px'], ['15', '15px'], ['16', '16px']]],
    ],
    alarm: [
      ['autoOrganize', '메모를 접으면 자동 정리', [['auto', '자동으로'], ['button', '버튼 누를 때만']]],
      ['preDeadline', '마감 미리 알림', [['0', '없음'], ['30', '30분 전'], ['60', '1시간 전'], ['180', '3시간 전'], ['1440', '하루 전']]],
      ['preNormal', '일정 미리 알림', [['0', '없음'], ['10', '10분 전'], ['30', '30분 전'], ['60', '1시간 전']]],
      ['morning', '아침 브리핑', [['on', '켜기'], ['off', '끄기']]],
    ],
    etc: [
      ['launch', '컴퓨터 켤 때 실행', [['on', '켜기'], ['off', '끄기']]],
      ['analytics', '사용 통계 보내기', [['on', '켜기'], ['off', '끄기']]],
    ],
  };
  let settingsDone = null;
  function renderPane(tab) {
    const pane = $('spanes');
    pane.innerHTML = '';
    for (const [key, label, opts] of SETTING_TABS[tab]) {
      const row = document.createElement('div');
      row.className = 'srow';
      const name = document.createElement('span');
      name.textContent = label;
      const seg = document.createElement('div');
      seg.className = 'seg'; seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', label);
      for (const [v, t] of opts) {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = t;
        b.setAttribute('aria-pressed', String(state.settings[key] === v));
        b.addEventListener('click', () => {
          state.settings[key] = v;
          seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          if (settingsDone) settingsDone.onChange(key, v);
        });
        seg.appendChild(b);
      }
      row.append(name, seg);
      pane.appendChild(row);
    }
  }
  $('stabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    $('stabs').querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    renderPane(b.dataset.tab);
    if (settingsDone) settingsDone.visited.add(b.dataset.tab);
  });
  function openSettings(task) {
    settingsDone = task;
    $('stabs').querySelectorAll('[data-tab]').forEach((x, i) => x.setAttribute('aria-selected', String(i === 0)));
    renderPane('pet');
    $('settings').hidden = false;
    $('stabs').querySelector('[data-tab]').focus();
  }
  $('settings-done').addEventListener('click', () => {
    $('settings').hidden = true;
    const t = settingsDone;
    settingsDone = null;
    if (t) t.close();
  });

  function stage3() {
    setStep(3);
    speak('p-senior', '윤 선임', '마감 알림은 30분 전이면 충분해요. 그리고 회의 중엔 펫 소리 꺼 주세요!');
    mission('<span class="todo" id="todo"><span data-k="preDeadline">마감 미리 알림 30분 전</span><span data-k="petSound">펫 효과음 끄기</span></span>책갈피 맨 위 <b>설정</b>에서 두 가지를 바꾸고 저장하세요.');
    callOn($('gear'));
    const limit = 35000, t0 = performance.now();
    let finished = false;
    const timerRef = startTimer(limit, () => finish(false));
    const todo = () => {
      document.querySelector('#todo [data-k="preDeadline"]')?.classList.toggle('done', state.settings.preDeadline === '30');
      document.querySelector('#todo [data-k="petSound"]')?.classList.toggle('done', state.settings.petSound === 'off');
    };
    const task = {
      visited: new Set(['pet']), changes: 0,
      onChange() { task.changes += 1; todo(); },
      close() {
        if (state.settings.preDeadline === '30' && state.settings.petSound === 'off') return finish(true);
        petSay(state.settings.preDeadline !== '30' ? '마감 알림이 아직이야! 알람 쪽 탭을 봐' : '펫 소리가 아직 켜져 있어!', 2400);
        callOn($('gear'));
      },
    };
    shelfHandler = (key) => {
      if (key === 'gear') { callOn(null); openSettings(task); }
    };
    function finish(ok) {
      if (finished) return;
      finished = true;
      stopTimer(); callOn(null);
      shelfHandler = null;
      $('settings').hidden = true; settingsDone = null;
      const left = timerRef.left();
      const deadlineOk = state.settings.preDeadline === '30', soundOk = state.settings.petSound === 'off';
      addScore((deadlineOk ? 40 : 0) + (soundOk ? 40 : 0) + (ok ? Math.round(20 * (left / limit)) : 0), $('summary'));
      const line = $('alarm-line');
      if (line) line.textContent = '시안 제출 · ' + LEAD[state.settings.preDeadline];
      petSay(ok ? '설정 완료! 알람도 30분 전으로 바꿨어' : '시간 초과… 일부만 바뀌었어', 2400);
      track('settings_task', {
        done: ok, deadline_ok: deadlineOk, sound_ok: soundOk,
        tabs_visited: [...task.visited].join(','), changes: task.changes,
        time_ms: Math.round(performance.now() - t0),
      });
      track('stage_complete', { stage: 3, score: state.score });
      setTimeout(stage4, 2200);
    }
  }

  // 4단계: 마감 직전 (알림 방식 A/B)
  function stage4() {
    setStep(4);
    show('desktop');
    $('summary').hidden = true; closeShelfGroups();
    hideBubble();
    const lead = state.settings.preDeadline;
    $('clock-card').querySelector('b').textContent = lead === '30' ? '12월 8일 화요일 오후 2:30' : lead === '60' ? '12월 8일 화요일 오후 2:00' : '12월 8일 화요일 오후 2:45';
    const leadWord = lead === '30' ? '30분' : lead === '60' ? '1시간' : '조금';
    $('toast').querySelector('span').innerHTML = `<b>PeeKit</b>‘시안 제출’ 마감 ${leadWord} 전이에요`;
    const MAILS = [['[공지] 12월 사내 행사 안내', '인사팀', true], ['시안 레퍼런스 공유드려요', '윤 선임', true], ['광고 소재 1차 확인 부탁', '최 대리', true], ['주간 회의록 잘 받았습니다', '박 팀장', false], ['택배가 도착했습니다', '관리실', true], ['연말 정산 서류 제출', '인사팀', true], ['점심 메뉴 투표', '최 대리', false]];
    const list = $('mails');
    list.innerHTML = MAILS.map(([t, w, u]) => `<li><button type="button" class="${u ? 'unread' : ''}"><span>${t}</span><small>${w}</small></button></li>`).join('');
    list.querySelectorAll('button.unread').forEach((b) => b.addEventListener('click', () => {
      b.classList.remove('unread'); addScore(3, b);
    }, { once: true }));
    list.querySelector('button').focus();
    let fired = 0, done = false, missTimer = 0;
    const respond = () => {
      if (done || !fired) return;
      done = true;
      clearTimeout(missTimer);
      const ms = Math.round(performance.now() - fired);
      state.reaction = ms;
      $('toast').hidden = true; hideBubble();
      addScore(Math.max(10, Math.round(100 - ms / 80)), petEl);
      track('alarm_react', { variant, reaction_ms: ms, missed: false, pet: state.pet, lead });
      petMode('react', 1500);
      setTimeout(() => petSay('딱 맞춰 봤다! 시안 무사히 제출 완료', 2400), 50);
      setTimeout(end4, 2600);
    };
    const miss = () => {
      if (done) return;
      done = true;
      $('toast').hidden = true; hideBubble();
      state.reaction = null;
      track('alarm_react', { variant, reaction_ms: 8000, missed: true, pet: state.pet, lead });
      petSay('알람을 놓쳤어… 다행히 선임님이 연장해 줬대', 2600);
      setTimeout(end4, 2800);
    };
    $('toast').onclick = respond;
    setTimeout(() => {
      fired = performance.now();
      if (variant === 'pet') { petMode('idle', 9000); petSay(`‘시안 제출’ 마감 ${leadWord} 전이야! 눌러서 메모 보기`, 0, respond); }
      else $('toast').hidden = false;
      missTimer = setTimeout(miss, 8000);
    }, 2600 + Math.random() * 2400);
    function end4() { track('stage_complete', { stage: 4, score: state.score }); stage5(); }
  }

  // 5단계: 기습 질문 (가장자리 미리보기 또는 책갈피)
  function stage5() {
    setStep(5);
    show('meeting');
    sheet.hidden = true; $('summary').hidden = true;
    speak('p-lead', '박 팀장', '그런데 아까 광고 예산이 얼마라고 했죠?');
    const peekOn = state.settings.peek === 'on';
    mission(peekOn ? '<b>메모를 다시 보려면</b> 화면 왼쪽 끝에 마우스를 대거나, 업무 책갈피에서 회의 메모를 여세요.' : '<b>메모를 다시 보려면</b> 업무 책갈피에서 회의 메모를 여세요. (가장자리 미리보기는 설정에서 꺼져 있어요)');
    const peek = $('peek'), zone = $('edge-zone');
    peek.innerHTML = '<h3>주간 회의</h3><ol></ol><small>정리: 광고 예산 300만 원</small>';
    const ol = peek.querySelector('ol');
    state.lines.forEach((l) => { const li = document.createElement('li'); li.textContent = l; ol.appendChild(li); });
    zone.hidden = !peekOn; peek.hidden = true;
    let via = 'none', finished = false;
    zone.onmouseenter = () => { if (via === 'none') via = 'edge_peek'; peek.hidden = false; };
    peek.onmouseleave = () => { peek.hidden = true; };
    shelfHandler = (key) => {
      if (key === 'note:meeting') {
        if (via === 'none') via = 'bookmark';
        sheet.hidden = false;
        $('sheet-input').innerHTML = '<p class="hint">정리: 광고 예산 300만 원</p>';
      }
    };
    const foot = document.createElement('div');
    foot.className = 'choices';
    foot.innerHTML = ['30만 원', '300만 원', '3,000만 원'].map((t) => `<button type="button" class="btn" data-a="${t}">${t}</button>`).join('');
    $('mission').after(foot);
    const limit = 15000, t0 = performance.now();
    const timerRef = startTimer(limit, () => finish(null));
    foot.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => finish(b.dataset.a)));
    function finish(answer) {
      if (finished) return;
      finished = true;
      stopTimer(); shelfHandler = null;
      const ok = answer === '300만 원', left = timerRef.left(), ms = Math.round(performance.now() - t0);
      state.findMs = ok ? ms : null;
      addScore(ok ? Math.round(50 + (left / limit) * 50) : answer ? 10 : 0, foot);
      speak('p-lead', '박 팀장', ok ? '맞아요, 300만 원. 역시 서기가 있으니 든든하네요.' : '300만 원이었죠. 다음엔 메모 꼭 확인해요!');
      track('memo_find', { via, correct: ok, time_ms: ms, peek_setting: state.settings.peek });
      track('stage_complete', { stage: 5, score: state.score });
      setTimeout(() => { foot.remove(); zone.hidden = true; peek.hidden = true; sheet.hidden = true; results(); }, 2000);
    }
  }

  // 결과
  const RANKS = [
    [450, '에이스 서기', '팀장님이 다음 회의도 맡기고 싶어 해요.'],
    [340, '일 잘하는 막내', '이 정도면 수습 딱지 떼도 되겠어요.'],
    [230, '꼼꼼한 막내', '조금만 빨라지면 에이스예요.'],
    [0, '허둥지둥 막내', '괜찮아요, 첫 주잖아요. 피킷이 있으니까요.'],
  ];
  function results() {
    stopTimer();
    show('result');
    hideBubble();
    shelf.hidden = true; sheet.hidden = true; $('summary').hidden = true;
    const [, title, line] = RANKS.find(([min]) => state.score >= min);
    $('rank-title').textContent = title;
    $('rank-line').textContent = line;
    $('total').textContent = state.score;
    const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
    const stats = [
      ['타자 속도', state.spm.length ? Math.min(999, Math.round(avg(state.spm))) + '타/분' : '-'],
      ['받아쓰기 정확도', Math.round(avg(state.acc) * 100) + '%'],
      ['알람 반응', state.reaction ? (state.reaction / 1000).toFixed(1) + '초' : '놓침'],
      ['메모 찾기', state.findMs ? (state.findMs / 1000).toFixed(1) + '초' : '-'],
    ];
    $('stats').innerHTML = stats.map(() => '<div><dt></dt><dd></dd></div>').join('');
    [...$('stats').children].forEach((d, i) => { d.firstChild.textContent = stats[i][0]; d.lastChild.textContent = stats[i][1]; });
    petMode('react', 1500);
    petSay(`${title}! 오늘 수고했어`, 3000);
    track('game_complete', { score: state.score, rank: title, pet: state.pet, variant });
    $('ask').classList.remove('done');
    $('ask').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  }
  $('ask').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    if ($('ask').classList.contains('done')) return;
    b.setAttribute('aria-pressed', 'true');
    $('ask').classList.add('done');
    track('memo_time_answer', { slot: b.dataset.slot });
  }));
  $('get-app').addEventListener('click', () => track('cta_click', { target: 'landing', score: state.score }));
  $('share').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const text = `막내 서기의 회의록에서 ${state.score}점, ‘${$('rank-title').textContent}’ 받았어요.`;
    try {
      if (navigator.share) await navigator.share({ title: '막내 서기의 회의록', text, url: pageUrl });
      else { await navigator.clipboard.writeText(`${text} ${pageUrl}`); btn.textContent = '복사했어요'; }
      track('share_click', { score: state.score });
    } catch {}
  });
  $('retry').addEventListener('click', () => {
    track('game_retry', { score: state.score });
    const pet = state.pet;
    resetState();
    state.pet = pet;
    $('score').textContent = '0점';
    $('share').textContent = '결과 공유하기';
    show('choose');
  });
})();
