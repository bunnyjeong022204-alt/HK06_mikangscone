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

  // ───── 공통 상태 ─────
  let state;
  function resetState() {
    state = { pet: null, score: 0, stage: 0, lines: [], strokesPerMin: [], acc: [], reaction: null, findMs: null, muted: $('mute').getAttribute('aria-pressed') === 'true' };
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
    plus.style.left = (r.left - f.left + r.width / 2 - 16) + 'px';
    plus.style.top = (r.top - f.top) + 'px';
    frame.appendChild(plus);
    setTimeout(() => plus.remove(), 1000);
  }

  // 제한 시간 막대
  let timer = null;
  function startTimer(ms, onEnd) {
    stopTimer();
    const el = $('timer'), bar = $('timer-bar'), t0 = performance.now();
    el.hidden = false;
    const t = { stopped: false, left: () => Math.max(0, ms - (performance.now() - t0)), ms };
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

  // 회의실 대사
  function speak(personId, who, text) {
    document.querySelectorAll('.person').forEach((p) => p.classList.remove('speaking'));
    if (personId) $(personId).classList.add('speaking');
    $('talk-who').textContent = who;
    $('talk-text').textContent = text;
    const talk = $('talk');
    talk.hidden = true; void talk.offsetWidth; talk.hidden = false;
  }
  function mission(html) { $('mission').innerHTML = html; }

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
  let px = 40, dir = 1, mode = 'walk', modeUntil = 0, bubbleTimer = 0, bubbleClick = null, lastChat = 0;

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
  bubble.addEventListener('click', () => bubbleClick && bubbleClick());
  petEl.addEventListener('click', () => {
    if (bubbleClick) return bubbleClick();
    petMode('react', 1200);
    petSay(['나 불렀어?', '집중, 집중!', '메모는 내가 챙길게!'][Math.floor(Math.random() * 3)]);
  });

  const CHEERS = ['팀장님 말 빠르다…', '천천히, 정확하게!', '나만 믿어!', '오타는 내가 눈감아 줄게', '숨 한 번 쉬고!'];
  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (state.pet && !reduce) {
      const max = frame.clientWidth - 104;
      if (mode === 'walk') {
        px += dir * 42 * dt;
        if (px <= 8 || px >= max) { dir *= -1; px = Math.min(Math.max(px, 8), max); }
        if (now > modeUntil) petMode('idle', 3000 + Math.random() * 2500);
      } else if (now > modeUntil) {
        if (Math.random() < 0.4) dir *= -1;
        petMode('walk', 5000 + Math.random() * 5000);
      }
      walker.style.transform = `translateX(${px}px)`;
      petEl.classList.toggle('flip', dir < 0 && mode === 'walk');
      placeBubble();
      if (['meeting'].includes(frame.dataset.screen) && bubble.hidden && now - lastChat > 14000) {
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

  // ───── 화면 흐름 ─────
  $('start').addEventListener('click', () => { show('choose'); document.querySelector('.pet-card').focus(); });
  document.querySelectorAll('.pet-card').forEach((b) => b.addEventListener('click', () => {
    state.pet = b.dataset.pet;
    px = 40; petMode('walk', 4000);
    track('game_start', { pet: state.pet, variant });
    stage1();
  }));

  // 1단계: 받아쓰기
  const LINES = [
    { id: 'p-lead', who: '박 팀장', say: '신규 앱 런칭은 12월 15일로 확정합니다.', memo: '신규 앱 런칭 12월 15일 확정' },
    { id: 'p-senior', who: '윤 선임', say: '디자인 시안은 다음 주 화요일 3시까지 드릴게요.', memo: '다음 주 화요일 3시까지 시안 제출' },
    { id: 'p-manager', who: '최 대리', say: '광고 예산은 300만 원으로 잡을게요.', memo: '광고 예산 300만 원' },
  ];
  function stage1() {
    show('meeting'); setStep(1);
    $('memo').hidden = false; $('ai').hidden = true; $('memo-lines').innerHTML = '';
    $('bookmark').hidden = true; $('edge-zone').hidden = true; $('peek').hidden = true;
    petSay('회의 시작! 들리는 대로 받아 적자', 2800);
    nextLine(0);
  }
  function nextLine(i) {
    if (i >= LINES.length) { stopTimer(); track('stage_complete', { stage: 1, score: state.score }); return setTimeout(stage2, 700); }
    const line = LINES[i], limit = 20000;
    speak(line.id, line.who, line.say);
    mission(`<b>받아쓰기 ${i + 1}/3</b> 아래 문장을 그대로 치고 Enter`);
    const foot = $('memo-foot');
    foot.innerHTML = '<p class="target" id="target"></p><input class="type-in" id="type-in" autocomplete="off" spellcheck="false" aria-label="받아 적을 문장"><p class="hint">Enter로 메모에 적어요.</p>';
    const target = $('target'), input = $('type-in');
    const chars = [...line.memo];
    target.innerHTML = chars.map((c) => `<span>${c === ' ' ? '&nbsp;' : c}</span>`).join('');
    let composing = false, done = false, wantSubmit = false;
    const t0 = performance.now();
    const paintTarget = () => {
      const typed = [...input.value];
      const upto = composing ? typed.length - 1 : typed.length;
      [...target.children].forEach((s, k) => {
        s.className = k < upto ? (typed[k] === chars[k] ? 'ok' : 'no') : '';
      });
    };
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => {
      composing = false; paintTarget();
      if (wantSubmit) setTimeout(submit, 0); // 조합 중에 누른 Enter도 제출로 친다
    });
    input.addEventListener('input', paintTarget);
    const submit = () => {
      if (done) return;
      done = true;
      const typed = input.value, ms = performance.now() - t0, acc = accuracy(typed, line.memo);
      const left = timerRef.left();
      state.acc.push(acc);
      if (typed.trim()) state.strokesPerMin.push(strokes(typed) / (ms / 60000));
      state.lines.push(typed.trim() || '(못 적음)');
      const li = document.createElement('li');
      li.textContent = typed.trim() || '…(놓쳤다)';
      $('memo-lines').appendChild(li);
      const pts = Math.round(acc * 30 + (acc > 0.5 ? (left / limit) * 10 : 0));
      addScore(pts, li);
      petMode('react', 900);
      petSay(acc >= 0.95 ? '완벽해!' : acc >= 0.7 ? '뜻은 통해!' : '괜찮아, 다음엔 잡자!', 1600);
      nextLine(i + 1);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      if (e.isComposing || e.keyCode === 229) { wantSubmit = true; return; }
      e.preventDefault(); submit();
    });
    const timerRef = startTimer(limit, submit);
    input.focus();
  }

  // 2단계: 접어서 정리
  function stage2() {
    setStep(2);
    speak('p-lead', '박 팀장', '회의 끝나기 전에 요약 좀 올려 줄래요?');
    mission('<b>메모를 접으면</b> 피킷이 키워드, 요점, 일정을 정리해요. 정리되면 팀장님께 보내세요.');
    const foot = $('memo-foot');
    foot.innerHTML = '<button type="button" class="btn primary" id="fold">메모 접기</button>';
    const limit = 12000, t0 = performance.now();
    const timerRef = startTimer(limit, () => finish(false));
    let folded = false, finished = false;
    $('fold').focus();
    $('fold').addEventListener('click', () => {
      if (folded) return;
      folded = true;
      const memo = $('memo');
      memo.classList.add('folding');
      petMode('react', 1200);
      petSay('정리 중… 잠깐만!', 1400);
      setTimeout(() => {
        memo.classList.remove('folding');
        const ai = $('ai');
        ai.innerHTML = '<p class="ai-label">메모를 접으면 비서가 정리했어요</p><dl><dt>키워드</dt><dd><span class="chip">신규 앱 런칭</span></dd><dt>요점</dt><dd>런칭일 확정, 시안 일정, 광고 예산</dd><dt>일정</dt><dd>12월 15일 (화) 앱 런칭<br>12월 8일 (화) 오후 3시 시안 제출</dd></dl>';
        ai.hidden = false;
        foot.innerHTML = '<button type="button" class="btn primary" id="send">팀장님께 보내기</button>';
        $('send').focus();
        $('send').addEventListener('click', () => finish(true));
      }, 750);
    });
    function finish(sent) {
      if (finished) return;
      finished = true;
      stopTimer();
      const left = timerRef.left();
      addScore(sent ? Math.round(30 + (left / limit) * 50) : 10, $('memo'));
      speak('p-lead', '박 팀장', sent ? '오, 벌써요? 깔끔하네요.' : '음… 일단 넘어갈게요.');
      track('ai_summary_use', { sent, time_ms: Math.round(performance.now() - t0) });
      track('stage_complete', { stage: 2, score: state.score });
      setTimeout(stage3, 1300);
    }
  }

  // 3단계: 알람 세우기 (게임 속 오늘 = 2026년 12월 3일 목요일)
  function stage3() {
    setStep(3);
    speak('p-senior', '윤 선임', '시안은 다음 주 화요일 3시까지예요. 꼭 알람 맞춰 두세요!');
    mission('<b>오늘은 12월 3일 목요일.</b> 시안 마감 알람을 정확히 맞추세요.');
    const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
    const dates = Array.from({ length: 14 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 11, 3 + i));
      return { v: d.toISOString().slice(0, 10), t: `12월 ${d.getUTCDate()}일 (${DAYS[d.getUTCDay()]})` };
    });
    const hours = Array.from({ length: 10 }, (_, i) => 9 + i);
    const hourLabel = (h) => (h < 12 ? `오전 ${h}시` : h === 12 ? '오후 12시' : `오후 ${h - 12}시`);
    const foot = $('memo-foot');
    foot.innerHTML = `<div class="alarm"><div class="alarm-row"><select id="al-date" aria-label="날짜"><option value="">날짜 고르기</option>${dates.map((d) => `<option value="${d.v}">${d.t}</option>`).join('')}</select><select id="al-hour" aria-label="시간"><option value="">시간 고르기</option>${hours.map((h) => `<option value="${h}">${hourLabel(h)}</option>`).join('')}</select></div><div class="alarm-actions"><button type="button" class="btn" id="al-auto">피킷이 날짜 찾기</button><button type="button" class="btn primary" id="al-save">알람 저장</button></div></div>`;
    const limit = 20000, t0 = performance.now();
    let method = 'manual', tries = 0, finished = false;
    const timerRef = startTimer(limit, () => finish(false));
    const dateEl = $('al-date'), hourEl = $('al-hour');
    $('al-auto').addEventListener('click', () => {
      method = 'auto';
      dateEl.value = '2026-12-08'; hourEl.value = '15';
      dateEl.classList.add('right'); hourEl.classList.add('right');
      petMode('react', 900);
      petSay('‘다음 주 화요일 3시’ 찾았어!', 2000);
      $('al-save').focus();
    });
    [dateEl, hourEl].forEach((el) => el.addEventListener('change', () => el.classList.remove('right')));
    $('al-save').addEventListener('click', () => {
      tries += 1;
      if (dateEl.value === '2026-12-08' && hourEl.value === '15') return finish(true);
      petSay(!dateEl.value || !hourEl.value ? '날짜랑 시간을 둘 다 골라 줘' : '앗, 다음 주 화요일이 아니야!', 2200);
    });
    dateEl.focus();
    function finish(ok) {
      if (finished) return;
      finished = true;
      stopTimer();
      const left = timerRef.left();
      addScore(ok ? Math.round(40 + (left / limit) * 40 - (tries - 1) * 5) : 0, $('memo'));
      petSay(ok ? '알람 저장! 1시간 전에 알려줄게' : '시간이 지났어… 알람은 내가 몰래 맞춰 둘게', 2400);
      track('alarm_set', { method, correct: ok, tries, time_ms: Math.round(performance.now() - t0) });
      track('stage_complete', { stage: 3, score: state.score });
      setTimeout(stage4, 1600);
    }
  }

  // 4단계: 마감 직전 (알림 방식 A/B)
  function stage4() {
    setStep(4);
    show('desktop');
    hideBubble();
    const MAILS = [['[공지] 12월 사내 행사 안내', '인사팀', true], ['시안 레퍼런스 공유드려요', '윤 선임', true], ['광고 소재 1차 확인 부탁', '최 대리', true], ['주간 회의록 잘 받았습니다', '박 팀장', false], ['택배가 도착했습니다', '관리실', true], ['연말 정산 서류 제출', '인사팀', true], ['점심 메뉴 투표', '최 대리', false]];
    const list = $('mails');
    list.innerHTML = MAILS.map(([t, w, u], i) => `<li><button type="button" class="${u ? 'unread' : ''}" data-i="${i}"><span>${t}</span><small>${w}</small></button></li>`).join('');
    list.querySelectorAll('button.unread').forEach((b) => b.addEventListener('click', () => {
      if (!b.classList.contains('unread')) return;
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
      track('alarm_react', { variant, reaction_ms: ms, missed: false, pet: state.pet });
      petMode('react', 1500);
      setTimeout(() => petSay('딱 맞춰 봤다! 시안 무사히 제출 완료', 2400), 50);
      setTimeout(end4, 2600);
    };
    const miss = () => {
      if (done) return;
      done = true;
      $('toast').hidden = true; hideBubble();
      state.reaction = null;
      track('alarm_react', { variant, reaction_ms: 8000, missed: true, pet: state.pet });
      petSay('알람을 놓쳤어… 다행히 선임님이 연장해 줬대', 2600);
      setTimeout(end4, 2800);
    };
    $('toast').onclick = respond;
    setTimeout(() => {
      fired = performance.now();
      if (variant === 'pet') { petMode('idle', 9000); petSay('‘시안 제출’ 마감 1시간 전이야! 눌러서 메모 보기', 0, respond); }
      else $('toast').hidden = false;
      missTimer = setTimeout(miss, 8000);
    }, 2600 + Math.random() * 2400);
    function end4() { track('stage_complete', { stage: 4, score: state.score }); stage5(); }
  }

  // 5단계: 기습 질문 (가장자리 미리보기)
  function stage5() {
    setStep(5);
    show('meeting');
    $('memo').hidden = true;
    speak('p-lead', '박 팀장', '그런데 아까 광고 예산이 얼마라고 했죠?');
    mission('<b>메모를 다시 보려면</b> 화면 오른쪽 끝에 마우스를 대거나 책갈피를 누르세요.');
    const peek = $('peek'), zone = $('edge-zone'), mark = $('bookmark');
    peek.innerHTML = `<h3>주간 회의</h3><ol>${state.lines.map((l) => `<li></li>`).join('')}</ol><small>정리: 광고 예산 300만 원</small>`;
    [...peek.querySelectorAll('li')].forEach((li, i) => { li.textContent = state.lines[i]; });
    zone.hidden = false; mark.hidden = false; peek.hidden = true;
    let via = 'none', finished = false;
    const open = (how) => { if (via === 'none') via = how; peek.hidden = false; };
    zone.onmouseenter = () => open('edge_peek');
    mark.onclick = () => { if (peek.hidden) open('bookmark'); else peek.hidden = true; };
    peek.onmouseleave = () => { if (via === 'edge_peek') peek.hidden = true; };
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
      stopTimer();
      const ok = answer === '300만 원', left = timerRef.left(), ms = Math.round(performance.now() - t0);
      state.findMs = ok ? ms : null;
      addScore(ok ? Math.round(50 + (left / limit) * 50) : answer ? 10 : 0, foot);
      speak('p-lead', '박 팀장', ok ? '맞아요, 300만 원. 역시 서기가 있으니 든든하네요.' : '300만 원이었죠. 다음엔 메모 꼭 확인해요!');
      track('memo_find', { via, correct: ok, time_ms: ms });
      track('stage_complete', { stage: 5, score: state.score });
      setTimeout(() => { foot.remove(); zone.hidden = true; mark.hidden = true; peek.hidden = true; results(); }, 2000);
    }
  }

  // 결과
  const RANKS = [
    [400, '에이스 서기', '팀장님이 다음 회의도 맡기고 싶어 해요.'],
    [300, '일 잘하는 막내', '이 정도면 수습 딱지 떼도 되겠어요.'],
    [200, '꼼꼼한 막내', '조금만 빨라지면 에이스예요.'],
    [0, '허둥지둥 막내', '괜찮아요, 첫 주잖아요. 피킷이 있으니까요.'],
  ];
  function results() {
    stopTimer();
    show('result');
    hideBubble();
    const [, title, line] = RANKS.find(([min]) => state.score >= min);
    $('rank-title').textContent = title;
    $('rank-line').textContent = line;
    $('total').textContent = state.score;
    const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
    const stats = [
      ['타자 속도', state.strokesPerMin.length ? Math.round(avg(state.strokesPerMin)) + '타/분' : '-'],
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
    const text = `막내 서기의 회의록에서 ${state.score}점, ‘${$('rank-title').textContent}’ 받았어요.`;
    try {
      if (navigator.share) await navigator.share({ title: '막내 서기의 회의록', text, url: pageUrl });
      else { await navigator.clipboard.writeText(`${text} ${pageUrl}`); e.currentTarget.textContent = '복사했어요'; }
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
