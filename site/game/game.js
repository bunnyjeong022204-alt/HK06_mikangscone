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
      muted: false, settings: { ...DEFAULTS }, petClickHook: null,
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
  // ───── 펫 6종: 실제 앱(테마별 theme.js)의 말투와 메모지 색을 따른다 ─────
  const SHEETS = {
    'basic-memoring': { walk: [4, 10], idle: [1, 5], react: [1, 2] },
    'mono-cat': { walk: [8, 12], idle: [6, 5], react: [4, 10] },
    'pastel-octopus': { walk: [12, 13], idle: [8, 5], react: [4, 10] },
    'vintage-teddy': { walk: [4, 6], idle: [1, 5], react: [4, 10] },
    'block-dino': { walk: [8, 9], idle: [4, 4], react: [4, 9] },
    'coral-otter': { walk: [4, 7], idle: [1, 5], react: [3, 5] },
  };
  const PETS = {
    'basic-memoring': {
      name: '메모링', theme: '기본', sample: '안녕하세요! 오늘도 함께 기록해요!',
      paper: { bg: '#fff9df', head: '#f5df87', ink: '#65532b' },
      v: {
        poke: ['부르셨어요!', '같이 기록해요!', '메모는 제가 챙길게요!'],
        cheer: ['천천히 정확하게 적어요!', '오타는 제가 고칠게요!', '거의 다 왔어요!'],
        callPet: '저를 눌러 주세요! 메모를 열어 드릴게요!', toWork: '회의는 업무 섹션이에요!', wrongSec: '회의 메모는 업무 쪽이에요!', gearLater: '설정은 나중에요! 지금은 메모예요!',
        autoOpen: '제가 대신 열어 뒀어요! 얼른 받아 적어요!', perfect: '완벽해요!', ok: '뜻은 다 통해요!', miss: '괜찮아요! 다음 문장 잡아요!', organizing: '정리하고 있어요!',
        setDeadline: '마감 알림이 아직이에요! 알람 탭을 봐 주세요!', setSound: '펫 효과음이 아직 켜져 있어요!', setDone: '설정 완료! 알람도 30분 전으로 바꿨어요!', setLate: '시간이 지났어요! 일부만 바뀌었어요!',
        capAsk: '중요한 메일은 캡처해서 저한테 주세요!', capDrag: '그 캡처를 저한테 끌어다 놓아 주세요!', capWrong: '이건 할 일이 아닌 것 같아요! 다른 메일을 봐 주세요!', capRight: '사진 속 일정을 찾았어요! 12월 15일 오후 4시, 5층 대회의실이에요!', capAuto: '시간이 없어서 제가 담아 뒀어요!',
        alarm: (m) => `${m} 뒤에 ‘시안 제출’ 마감이에요! 눌러서 확인해요!`, alarmDone: '시안 제출 완료! 해냈어요!', alarmMore: '시안 제출 완료! 메일도 마저 해요!', alarmMiss: '알람을 놓쳤어요! 다행히 선임님이 연장해 주셨대요!',
        notionDone: '노션에 올렸어요! 팀원들도 바로 볼 수 있어요!',
        trashAsk: '다 끝낸 메모는 책갈피를 위로 끌어 버려요!', trashDone: '깔끔하게 치웠어요!', trashAuto: '제가 대신 치워 뒀어요!', result: (t) => `${t}! 오늘 정말 수고하셨어요!`,
      },
    },
    'mono-cat': {
      name: '까망이', theme: '모노 스케치', sample: '뭐 봐. 챙길 거 있어?',
      paper: { bg: '#ffffff', head: '#1c1c1c', headInk: '#ffffff', ink: '#1c1c1c' },
      v: {
        poke: ['왜.', '귀찮게 하지 마.', '뭐, 챙길 거 있어?'],
        cheer: ['팀장 말 빠르네. 따라가.', '오타 나도 안 죽어.', '집중해. 두 번 말 안 한다.'],
        callPet: '나 눌러. 메모 열어 줄게.', toWork: '회의는 업무지. 당연한 걸.', wrongSec: '거기 아니야. 업무.', gearLater: '설정은 나중에. 지금은 메모.',
        autoOpen: '답답해서 내가 열었어. 빨리 적어.', perfect: '오, 제법인데.', ok: '뭐, 뜻은 통해.', miss: '놓쳤네. 다음 거 잡아.', organizing: '정리 중. 기다려.',
        setDeadline: '마감 알림 아직이야. 알람 탭 봐.', setSound: '내 소리 아직 켜져 있잖아.', setDone: '설정 끝. 30분 전에 내가 부를게.', setLate: '늦었어. 반만 바뀌었네.',
        capAsk: '중요한 메일만 캡처해서 줘. 쓸데없는 건 사절.', capDrag: '그거 나한테 끌어다 놔.', capWrong: '이건 할 일 아니잖아. 다시 골라.', capRight: '찾았어. 12월 15일 오후 4시, 5층 대회의실.', capAuto: '시간 없으니까 내가 넣어 뒀어.',
        alarm: (m) => `${m} 뒤 ‘시안 제출’ 마감. 두 번 말 안 한다.`, alarmDone: '시안 제출 끝. 이제 좀 쉬어.', alarmMore: '시안은 끝. 메일도 마저 해.', alarmMiss: '놓쳤잖아. 선임이 연장해 줬대. 운 좋네.',
        notionDone: '노션에 올렸어. 이제 다들 알아서 보겠지.',
        trashAsk: '끝난 메모는 위로 끌어서 버려. 쌓아 두지 마.', trashDone: '치웠네. 깔끔.', trashAuto: '내가 치웠어. 츄르 하나.', result: (t) => `${t}. 수고했어. 나도 잔다.`,
      },
    },
    'pastel-octopus': {
      name: '문어', theme: '파스텔', sample: '잠깐 같이 살펴볼까요?',
      paper: { bg: '#e3dbf4', head: '#d4c8ef', ink: '#463a63' },
      v: {
        poke: ['저 불렀어요?', '같이 해요!', '메모는 제가 챙길게요.'],
        cheer: ['천천히 해도 괜찮아요.', '오타는 제가 정리해 드릴게요.', '잘하고 있어요!'],
        callPet: '저를 눌러 주세요. 메모 열어 드릴게요.', toWork: '회의는 업무 섹션이에요.', wrongSec: '회의 메모는 업무 쪽이에요.', gearLater: '설정은 조금 이따가요.',
        autoOpen: '제가 열어 뒀어요. 얼른 적어요!', perfect: '완벽해요!', ok: '뜻은 다 통해요.', miss: '괜찮아요, 다음 걸 잡아요.', organizing: '정리하고 있어요.',
        setDeadline: '마감 알림이 아직이에요. 알람 탭을 봐 주세요.', setSound: '효과음이 아직 켜져 있어요.', setDone: '정리했어요. 30분 전에 알려 드릴게요.', setLate: '시간이 지나서 일부만 바뀌었어요.',
        capAsk: '중요한 메일은 캡처해서 저한테 주세요.', capDrag: '그 캡처를 저한테 끌어다 놓아 주세요.', capWrong: '이건 할 일이 아닌 것 같아요. 다른 메일을 볼까요?', capRight: '사진 속 일정을 찾았어요. 12월 15일 오후 4시, 5층 대회의실이에요.', capAuto: '시간이 없어서 제가 담아 뒀어요.',
        alarm: (m) => `${m} 뒤 ‘시안 제출’ 마감이에요. 준비됐어요?`, alarmDone: '잘하셨어요! 시안 제출 완료예요.', alarmMore: '시안 제출 완료! 메일도 마저 해요.', alarmMiss: '알람을 놓쳤어요. 선임님이 연장해 주셨대요.',
        notionDone: '노션에 올렸어요. 다들 바로 볼 수 있어요.',
        trashAsk: '다 끝낸 메모는 책갈피를 위로 끌어서 버려요.', trashDone: '깔끔해졌어요!', trashAuto: '제가 대신 치워 뒀어요.', result: (t) => `${t}! 오늘 하루도 수고 많으셨어요.`,
      },
    },
    'vintage-teddy': {
      name: '곰돌이', theme: '빈티지 크래프트', sample: '주인님, 무엇을 준비해 드릴까요?',
      paper: { bg: '#f5ecd8', head: '#d5c1a1', ink: '#493d2e' },
      v: {
        poke: ['부르셨습니까, 주인님?', '차 한 잔 하시겠습니까?', '메모는 제가 챙기겠습니다.'],
        cheer: ['서두르지 마십시오, 주인님.', '오타는 제가 다듬어 두겠습니다.', '훌륭하십니다, 주인님.'],
        callPet: '주인님, 저를 눌러 주십시오. 메모를 열어 드리겠습니다.', toWork: '회의는 업무 섹션에 두시지요.', wrongSec: '주인님, 회의 메모는 업무 쪽입니다.', gearLater: '설정은 잠시 뒤에 하시지요.',
        autoOpen: '제가 먼저 열어 두었습니다. 받아 적으시지요.', perfect: '완벽하십니다, 주인님.', ok: '뜻은 충분히 전해집니다.', miss: '괜찮습니다. 다음 문장을 잡으시지요.', organizing: '정리하고 있습니다, 주인님.',
        setDeadline: '주인님, 마감 알림이 아직입니다. 알람 탭을 보시지요.', setSound: '제 소리가 아직 켜져 있습니다.', setDone: '설정을 마쳤습니다. 30분 전에 알려 드리겠습니다.', setLate: '시간이 지나 일부만 바뀌었습니다.',
        capAsk: '주인님, 중요한 메일은 캡처해서 제게 건네주십시오.', capDrag: '그 캡처를 제게 끌어다 놓아 주십시오.', capWrong: '주인님, 이것은 할 일이 아닌 듯합니다.', capRight: '찾았습니다. 12월 15일 오후 4시, 5층 대회의실입니다.', capAuto: '시간이 없어 제가 담아 두었습니다.',
        alarm: (m) => `주인님, ${m} 뒤 ‘시안 제출’ 마감입니다. 슬슬 준비하시지요.`, alarmDone: '시안 제출을 마치셨습니다. 훌륭하십니다.', alarmMore: '시안은 마치셨습니다. 메일도 마저 보시지요.', alarmMiss: '알람을 놓치셨습니다. 다행히 선임님께서 연장해 주셨답니다.',
        notionDone: '노션에 정리해 올려 두었습니다, 주인님.',
        trashAsk: '끝난 메모는 책갈피를 위로 끌어 치우시지요.', trashDone: '깔끔히 치워 두었습니다.', trashAuto: '제가 대신 치워 두었습니다.', result: (t) => `${t}. 오늘도 수고 많으셨습니다, 주인님.`,
      },
    },
    'block-dino': {
      name: '공룡', theme: '블록 장난감', sample: '거, 일어났나. 오늘 일정부터 챙기게.',
      paper: { bg: '#fff5db', head: '#ffd247', ink: '#222819' },
      v: {
        poke: ['거, 왜 부르나.', '꼬리 밟지 말게.', '메모는 내가 챙기겠네.'],
        cheer: ['팀장 말이 빠르구먼. 따라가게.', '오타는 내가 봐주겠네.', '허리 펴고 적게.'],
        callPet: '거, 나를 누르게. 메모를 열어 주겠네.', toWork: '회의는 업무 섹션일세.', wrongSec: '거기 아닐세. 업무를 누르게.', gearLater: '설정은 나중일세. 지금은 메모하게.',
        autoOpen: '답답해서 내가 열었구먼. 어서 적게.', perfect: '허, 제법이구먼.', ok: '뜻은 통하네.', miss: '놓쳤구먼. 다음 걸 잡게.', organizing: '정리 중일세. 잠깐 기다리게.',
        setDeadline: '마감 알림이 그대로일세. 알람 탭을 보게.', setSound: '내 울음소리가 아직 켜져 있구먼.', setDone: '설정 끝일세. 30분 전에 내가 부르겠네.', setLate: '늦었구먼. 절반만 바뀌었네.',
        capAsk: '중요한 메일만 캡처해서 내게 던지게.', capDrag: '그걸 내게 끌어다 놓게.', capWrong: '이건 할 일이 아닐세. 다시 고르게.', capRight: '찾았네. 12월 15일 오후 4시, 5층 대회의실일세.', capAuto: '시간이 없으니 내가 넣어 뒀구먼.',
        alarm: (m) => `‘시안 제출’ 마감까지 ${m} 남았네. 슬슬 준비하게.`, alarmDone: '시안 제출 끝일세. 잘했구먼.', alarmMore: '시안은 끝났네. 메일도 마저 하게.', alarmMiss: '알람을 놓쳤구먼. 선임이 연장해 줬다네.',
        notionDone: '노션에 올렸네. 다들 보라고 하게.',
        trashAsk: '끝난 메모는 위로 끌어서 버리게. 쌓아 두지 말고.', trashDone: '깔끔하구먼.', trashAuto: '내가 치웠네. 고맙다는 말은 됐네.', result: (t) => `${t}일세. 오늘 고생 많았네.`,
      },
    },
    'coral-otter': {
      name: '해달', theme: '산호빛 물가', sample: '어어… 왔어요? 옆에 자리 있다요.',
      paper: { bg: '#edf7fc', head: '#badbec', ink: '#294b60' },
      v: {
        poke: ['어어… 불렀다요?', '조약돌 볼래요?', '메모는 내가 챙긴다요.'],
        cheer: ['천천히 해도 된다요.', '오타는 내가 고쳐 준다요.', '잘하고 있다요.'],
        callPet: '어어… 나 눌러요. 메모 열어 준다요.', toWork: '회의는 업무 섹션이다요.', wrongSec: '어라… 회의 메모는 업무 쪽이다요.', gearLater: '설정은 조금 이따가다요.',
        autoOpen: '내가 열어 뒀다요. 얼른 적어요.', perfect: '완벽하다요!', ok: '뜻은 통한다요.', miss: '괜찮다요. 다음 거 잡아요.', organizing: '정리하는 중이다요…',
        setDeadline: '마감 알림이 아직이다요. 알람 탭 봐요.', setSound: '내 소리 아직 켜져 있다요.', setDone: '챙겨 뒀다요. 30분 전에 알려 줄게요.', setLate: '어어… 시간 지나서 반만 바뀌었다요.',
        capAsk: '중요한 메일은 캡처해서 나한테 줘요.', capDrag: '그거 나한테 끌어다 놔요.', capWrong: '어라… 이건 할 일 아닌 것 같다요.', capRight: '찾았다요. 12월 15일 오후 4시, 5층 대회의실이다요.', capAuto: '시간 없어서 내가 담아 뒀다요.',
        alarm: (m) => `${m} 뒤 ‘시안 제출’ 마감이다요. 눌러서 확인해요.`, alarmDone: '시안 제출 끝났다요. 잘했다요.', alarmMore: '시안은 끝났다요. 메일도 마저 해요.', alarmMiss: '어어… 알람 놓쳤다요. 선임님이 연장해 줬대요.',
        notionDone: '노션에 퐁 올려 뒀다요.',
        trashAsk: '다 끝난 메모는 위로 끌어서 버려요. 조약돌처럼 퐁.', trashDone: '깔끔해졌다요.', trashAuto: '내가 대신 치웠다요.', result: (t) => `${t}다요. 이제 조개 소리 들을 시간…`,
      },
    },
  };
  const PET_ORDER = ['basic-memoring', 'mono-cat', 'pastel-octopus', 'vintage-teddy', 'block-dino', 'coral-otter'];
  const V = (key, ...args) => {
    const v = PETS[state.pet]?.v[key];
    if (Array.isArray(v)) return v[Math.floor(Math.random() * v.length)];
    return typeof v === 'function' ? v(...args) : v || '';
  };
  function applyTheme(pet) {
    const p = PETS[pet].paper;
    frame.style.setProperty('--sheet-bg', p.bg);
    frame.style.setProperty('--sheet-head', p.head);
    frame.style.setProperty('--sheet-head-ink', p.headInk || p.ink);
    frame.style.setProperty('--sheet-ink', p.ink);
  }
  function paint(el, pet, anim) {
    const [frames, fps] = SHEETS[pet][anim];
    el.style.backgroundImage = `url(../assets/pets/${pet}-${anim}.webp)`;
    el.style.setProperty('--frames', frames);
    el.style.setProperty('--fps', fps);
    el.style.animationName = 'none'; void el.offsetWidth; el.style.animationName = '';
  }
  // 펫 고르기 카드와 시작 화면의 펫 줄은 PET_ORDER로 만든다.
  $('pet-cards').innerHTML = PET_ORDER.map((id) => `<button type="button" class="pet-card" data-pet="${id}"><span class="sprite" data-pet="${id}"></span><b></b><small></small><q></q></button>`).join('');
  $('pet-cards').querySelectorAll('.pet-card').forEach((b) => {
    const p = PETS[b.dataset.pet];
    b.querySelector('b').textContent = p.name;
    b.querySelector('small').textContent = p.theme + ' 테마';
    b.querySelector('q').textContent = p.sample;
  });
  $('intro-pets').innerHTML = PET_ORDER.map((id) => `<span class="sprite" data-pet="${id}"></span>`).join('');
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
    if (onClick) {
      const ok = document.createElement('button');
      ok.type = 'button'; ok.className = 'bubble-ok'; ok.textContent = '확인';
      bubble.appendChild(ok);
    }
    bubble.classList.toggle('alarm', !!onClick);
    bubbleClick = onClick || null;
    bubble.hidden = false;
    $('voice').textContent = PETS[state.pet].name + ': ' + text;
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
  const PERCH = new Set(['basic-memoring', 'block-dino', 'mono-cat', 'pastel-octopus', 'vintage-teddy']);
  const perchImg = document.createElement('img');
  perchImg.className = 'perch-img'; perchImg.alt = '';
  walker.appendChild(perchImg);
  perchImg.addEventListener('click', () => petEl.click());
  const isPerched = () => !!state.pet && frame.dataset.screen === 'meeting' && !shelf.hidden && (!sheet.hidden || !workNotes.hidden);
  petEl.addEventListener('click', () => {
    if (bubbleClick) return bubbleClick();
    if (state.petClickHook) return state.petClickHook();
    petMode('react', 1200);
    petSay(V('poke'));
  });

  // 펫 자리: 책갈피가 펼쳐졌거나 메모지가 열려 있으면 책갈피 위에 앉고, 아니면 바닥에 선다.
  // 애니메이션 프레임과 상관없이 화면이 바뀌는 즉시 맞춘다 (움직임 줄이기 설정이나 탭 전환에도 사라지지 않게).
  function syncPet() {
    if (!state.pet) return false;
    const perched = isPerched();
    const usePerchArt = perched && PERCH.has(state.pet);
    walker.classList.toggle('perched', usePerchArt);
    if (usePerchArt && !perchImg.src.includes(state.pet)) perchImg.src = `../assets/perched/${state.pet}.webp`;
    if (perched) {
      const topY = shelf.offsetTop + shelf.querySelector('.shelf-top').offsetTop;
      px = frame.clientWidth - 100;
      const lift = usePerchArt ? 2 : 20;
      walker.style.transform = `translate(${px}px, ${topY - (frame.clientHeight - 6) + lift}px)`;
      petEl.classList.remove('flip');
    } else {
      px = Math.min(Math.max(px, 8), frame.clientWidth - 160);
      walker.style.transform = `translateX(${px}px)`;
    }
    placeBubble();
    return perched;
  }
  new MutationObserver(() => syncPet()).observe(frame, { subtree: true, attributes: true, attributeFilter: ['hidden', 'data-screen'] });
  addEventListener('resize', () => syncPet());

  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    try {
      if (state.pet && !syncPet() && !reduce) {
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
          petSay(V('cheer'));
        }
      }
    } catch (err) {
      // 한 프레임의 오류로 펫이 멈추지 않게 한다.
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);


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
    const key = b.id === 'gear' ? 'gear' : b.id === 'plus' ? 'plus' : b.dataset.note ? 'note:' + b.dataset.note : b.dataset.sec;
    if (key === 'work') {
      const open = workNotes.hidden;
      workNotes.hidden = !open;
      b.setAttribute('aria-expanded', String(open));
    }
    if (shelfHandler) shelfHandler(key, b);
    else if (key === 'gear') openSettings(null);
  });
  function renderWorkNotes(born) {
    workNotes.innerHTML = '';
    const add = (key, label, color) => {
      const n = document.createElement('button');
      n.type = 'button'; n.className = 'note-tab' + (born === key ? ' new-born' : ''); n.dataset.note = key; n.textContent = label;
      if (color) n.style.setProperty('--note-c', color);
      workNotes.appendChild(n);
    };
    if (state.draft || state.savedNote) add('meeting', state.savedNote || '새 메모');
    if (state.capNote) add('event', state.capNote.title, '#e3f4ea');
    $('work-count').textContent = String(((state.draft || state.savedNote) ? 1 : 0) + (state.capNote ? 1 : 0) || '');
  }
  function openShelfGroup() { workNotes.hidden = false; shelf.querySelector('[data-sec="work"]').setAttribute('aria-expanded', 'true'); }
  function closeShelfGroups() { workNotes.hidden = true; shelf.querySelector('[data-sec="work"]').setAttribute('aria-expanded', 'false'); }

  // ───── 화면 흐름 ─────
  $('start').addEventListener('click', () => { show('choose'); document.querySelector('.pet-card').focus(); });
  $('pet-cards').querySelectorAll('.pet-card').forEach((b) => b.addEventListener('click', () => {
    state.pet = b.dataset.pet;
    applyTheme(state.pet);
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
    state.savedNote = null; state.capNote = null; state.draft = false;
    speak('p-lead', '박 팀장', '자, 회의 시작할게요. 서기는 받아 적어 주세요!');
    mission('<b>메모를 열어야 받아 적죠!</b> 펫을 누르면 책갈피가 나와요.');
    holdStill = true; petMode('idle', 60000);
    petSay(V('callPet'), 0);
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
      renderWorkNotes();
      mission('<b>업무</b> 책갈피를 누르고, 맨 위 <b>+</b> 를 눌러 새 메모를 만드세요.');
      callOn(shelf.querySelector('[data-sec="work"]'));
      petSay(V('toWork'), 2200);
    };
    shelfHandler = (key) => {
      if (key === 'work') { callOn(workNotes.hidden ? shelf.querySelector('[data-sec="work"]') : $('plus')); return; }
      if (key === 'plus') return openSheet(false);
      if (['life', 'idea', 'add', 'gear'].includes(key)) { misclicks += 1; petSay(key === 'gear' ? V('gearLater') : V('wrongSec'), 1800); }
    };
    function openSheet(auto) {
      if (opened) return;
      opened = true;
      stopTimer();
      state.petClickHook = null; holdStill = false; callOn(null);
      shelf.hidden = false; state.draft = true; openShelfGroup(); renderWorkNotes('meeting');
      sheet.hidden = false;
      $('sheet-title').textContent = '주간 회의';
      const ms = Math.round(performance.now() - t0);
      if (!auto) addScore(Math.round(20 + 20 * (timerRef.left() / limit)), sheet);
      track('memo_open', { time_ms: ms, misclicks, auto });
      if (auto) petSay(V('autoOpen'), 2200);
      shelfHandler = null;
      nextLine(0);
    }
  }
  function nextLine(i) {
    if (i >= LINES.length) { stopTimer(); track('stage_complete', { stage: 1, score: state.score }); return setTimeout(stage2, 700); }
    const line = LINES[i], limit = [20000, 14000, 10000][i];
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
      petSay(acc >= 0.95 ? V('perfect') : acc >= 0.7 ? V('ok') : V('miss'), 1600);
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
    speak('p-lead', '박 팀장', '좋아요, 회의 끝! 회의록은 노션에 올려 주세요.');
    mission('<b>메모를 접으면</b> 피킷이 키워드, 요점, 일정, 알람을 정리해요. 정리되면 <b>노션에 올리기</b>를 누르세요.');
    const foldBtn = $('fold');
    callOn(foldBtn);
    foldBtn.focus();
    const limit = 20000, t0 = performance.now();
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
      petSay(V('organizing'), 1300);
      await wait(560);
      sheet.hidden = true; sheet.classList.remove('folding');
      state.savedNote = '신규 앱 런칭';
      renderWorkNotes();
      closeShelfGroups();
      await showRelief();
      showSummary();
      addScore(byUser ? Math.round(20 + 20 * (left / limit)) : 5, $('summary'));
      track('memo_fold', { by_user: byUser, time_ms: Math.round(performance.now() - t0) });
      // 정리된 회의록을 노션에 올린다
      const up = document.createElement('button');
      up.type = 'button'; up.className = 'btn primary notion-up';
      up.innerHTML = '<span class="notion-n" aria-hidden="true">N</span>노션에 올리기';
      $('summary').appendChild(up);
      callOn(up); up.focus();
      const t1 = performance.now(), upLimit = 10000;
      const upTimer = startTimer(upLimit, () => upload(false));
      up.onclick = () => upload(true);
      let uploaded = false;
      async function upload(byClick) {
        if (uploaded) return;
        uploaded = true;
        stopTimer(); callOn(null);
        const leftUp = upTimer.left();
        up.disabled = true;
        up.innerHTML = '<span class="notion-n" aria-hidden="true">N</span>' + (byClick ? '노션에 올렸어요' : '시간이 지나 못 올렸어요');
        up.classList.toggle('done', byClick);
        addScore(byClick ? Math.round(20 + 20 * (leftUp / upLimit)) : 0, up);
        speak('p-lead', '박 팀장', byClick ? '노션에서 바로 봤어요. 일정이랑 알람까지 정리됐네요.' : '음… 회의록은 나중에라도 올려 줘요.');
        petMode('react', 1200);
        petSay(byClick ? V('notionDone') : V('miss'), 2200);
        track('notion_upload', { done: byClick, time_ms: Math.round(performance.now() - t1) });
        track('stage_complete', { stage: 2, score: state.score });
        await wait(2000);
        stage3();
      }
    }
  }
  // 오타가 있어도 피킷이 고쳐서 정리한다는 걸 보여 주는 팝업
  const isMissed = (i) => !state.lines[i] || state.lines[i] === '(못 적음)' || (state.acc[i] ?? 0) < 0.25;
  function showRelief() {
    const fixes = [], missed = [];
    LINES.forEach((l, i) => {
      if (isMissed(i)) missed.push(l.memo);
      else if (norm(state.lines[i]) !== norm(l.memo)) fixes.push({ typed: state.lines[i], target: l.memo });
    });
    const box = $('relief');
    box.innerHTML = '';
    const h3 = document.createElement('h3');
    const p = document.createElement('p');
    if (missed.length) {
      h3.textContent = '메모를 놓쳤어요';
      p.textContent = fixes.length
        ? '오타는 피킷이 고쳤지만, 적지 않은 내용은 피킷도 정리할 수 없어요.'
        : '적지 않은 내용은 피킷도 정리할 수 없어요. 짧게라도 적어 두면 피킷이 정리해 줘요.';
    } else if (fixes.length) {
      h3.textContent = '오타가 있어도 걱정 마세요!';
      p.textContent = '피킷이 알아서 정리해 드렸어요.';
    } else {
      h3.textContent = '오타 하나 없이 완벽해요!';
      p.textContent = '피킷이 그대로 정리해 드렸어요.';
    }
    box.append(h3, p);
    if (fixes.length) {
      const ul = document.createElement('ul');
      for (const f of fixes) {
        const li = document.createElement('li');
        const del = document.createElement('del'); del.textContent = f.typed;
        const ins = document.createElement('ins'); ins.textContent = '→ ' + f.target;
        li.append(del, ins);
        ul.appendChild(li);
      }
      box.appendChild(ul);
    }
    if (missed.length) {
      const ul = document.createElement('ul');
      ul.className = 'missed';
      for (const m of missed) {
        const li = document.createElement('li');
        li.textContent = '✕ ' + m;
        const small = document.createElement('small'); small.textContent = ' 기록 없음';
        li.appendChild(small);
        ul.appendChild(li);
      }
      box.appendChild(ul);
    }
    const ok = document.createElement('button');
    ok.type = 'button'; ok.className = 'btn primary'; ok.style.marginTop = '1rem'; ok.textContent = '확인';
    box.appendChild(ok);
    box.hidden = false;
    track('typo_fixed', { lines_with_typos: fixes.length, missed: missed.length, avg_acc: Math.round((state.acc.reduce((x, y) => x + y, 0) / Math.max(1, state.acc.length)) * 100) });
    ok.focus();
    return new Promise((resolve) => {
      const close = () => { clearTimeout(t); box.hidden = true; resolve(); };
      const t = setTimeout(close, fixes.length || missed.length ? 7000 : 2500);
      ok.onclick = close;
    });
  }
  const LEAD = { '0': '알림 없음', '30': '30분 전에 알려줄게요', '60': '1시간 전에 알려줄게요', '180': '3시간 전에 알려줄게요', '1440': '하루 전에 알려줄게요' };
  function showSummary() {
    const box = $('summary');
    const has = (i) => !isMissed(i);
    const points = [has(0) && '런칭일 확정', has(1) && '시안 일정', has(2) && '광고 예산'].filter(Boolean);
    const dates = [has(0) && '12월 15일 (화) 앱 런칭', has(1) && '12월 8일 (화) 오후 3시 시안 제출'].filter(Boolean);
    box.innerHTML = `<p class="ai-label">메모를 접어서 피킷이 정리했어요</p><dl><dt>키워드</dt><dd><span class="chip">신규 앱 런칭</span></dd><dt>요점</dt><dd>${points.join(', ') || '정리할 내용이 없어요'}</dd>${dates.length ? `<dt>일정</dt><dd>${dates.join('<br>')}</dd>` : ''}${has(1) ? `<dt>알람</dt><dd class="alarm-line" id="alarm-line">시안 제출 · ${LEAD[state.settings.preDeadline]}</dd>` : ''}</dl>`;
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
    $('summary').querySelector('.notion-up')?.remove();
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
        petSay(state.settings.preDeadline !== '30' ? V('setDeadline') : V('setSound'), 2400);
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
      petSay(ok ? V('setDone') : V('setLate'), 2400);
      track('settings_task', {
        done: ok, deadline_ok: deadlineOk, sound_ok: soundOk,
        tabs_visited: [...task.visited].join(','), changes: task.changes,
        time_ms: Math.round(performance.now() - t0),
      });
      track('stage_complete', { stage: 3, score: state.score });
      setTimeout(stage4, 2200);
    }
  }

  // 4단계: 중요한 메일을 캡처해서 펫에게 끌어다 놓기. 그러는 동안 마감 알림이 온다 (A/B).
  const MAILS = [
    { id: 'event', title: '[중요] 런칭 행사 장소·시간 변경', from: '박 팀장', body: ['12월 15일 런칭 행사 장소가 5층 대회의실로 바뀌었어요.', '시작 시간도 오후 4시로 늦춰졌습니다.', '전원 참석 부탁드려요.'], key: true },
    { id: 'ref', title: '시안 레퍼런스 공유드려요', from: '윤 선임', body: ['참고용 레퍼런스 링크 모음이에요.', '편할 때 보셔도 돼요.'] },
    { id: 'parcel', title: '택배가 도착했습니다', from: '관리실', body: ['1층 무인 보관함 7번에 보관 중입니다.'] },
    { id: 'lunch', title: '점심 메뉴 투표', from: '최 대리', body: ['오늘 점심 김치찌개 vs 돈가스, 투표해 주세요!'] },
    { id: 'ad', title: '[광고] 연말 특가 최대 70%', from: '쇼핑몰', body: ['지금 바로 확인하세요.'] },
    { id: 'hr', title: '12월 사내 행사 안내', from: '인사팀', body: ['송년회 일정은 추후 공지할 예정입니다.'] },
  ];
  const EVENT_NOTE = { key: 'event', title: '런칭 행사 안내', lines: ['12월 15일 (화) 오후 4시', '5층 대회의실', '전원 참석'] };
  function stage4() {
    setStep(4);
    show('desktop');
    $('summary').hidden = true; closeShelfGroups();
    hideBubble();
    const lead = state.settings.preDeadline;
    const leadWord = lead === '30' ? '30분' : lead === '60' ? '1시간' : '조금';
    const clockText = lead === '30' ? '12월 8일 화요일 오후 2:30' : lead === '60' ? '12월 8일 화요일 오후 2:00' : '12월 8일 화요일 오후 2:45';
    $('clock-card').innerHTML = `<small>일주일 뒤 · ${clockText.slice(-7)}</small><b>중요한 메일을 캡처해서 펫에게 끌어다 놓으세요</b>`;
    $('toast').querySelector('span').innerHTML = `<b>PeeKit</b>‘시안 제출’ 마감 ${leadWord} 전이에요`;

    // 펫은 받아 줄 자리에 서 있는다.
    holdStill = true; px = Math.round(frame.clientWidth * 0.12); petMode('idle', 60000);
    petSay(V('capAsk'), 3000);

    const list = $('mails'), view = $('mail-view'), snip = $('snip');
    list.innerHTML = MAILS.map((m) => `<li><button type="button" class="unread" data-id="${m.id}"><span></span><small></small></button></li>`).join('');
    list.querySelectorAll('button').forEach((b, i) => { b.firstChild.textContent = MAILS[i].title; b.lastChild.textContent = MAILS[i].from; });
    view.innerHTML = '<p class="mail-empty">메일을 누르면 내용이 보여요.</p>';
    snip.disabled = true;
    let current = null, captured = false, alarmDone = false, wrongDrops = 0, captures = 0, finished = false;
    const t0 = performance.now(), limit = 32000;
    const timerRef = startTimer(limit, () => {
      if (captured) return;
      captured = true; removeShot();
      saveEventNote();
      petSay(V('capAuto'), 2400);
      track('capture_drop', { correct: false, auto: true, wrong_drops: wrongDrops, captures, time_ms: limit });
      maybeEnd();
    });
    list.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      list.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      b.classList.remove('unread');
      current = MAILS.find((m) => m.id === b.dataset.id);
      view.innerHTML = '';
      const h4 = document.createElement('h4'); h4.textContent = current.title;
      const from = document.createElement('p'); from.className = 'from'; from.textContent = '보낸 사람 · ' + current.from;
      view.append(h4, from);
      current.body.forEach((t) => { const p = document.createElement('p'); p.textContent = t; view.appendChild(p); });
      snip.disabled = captured;
      if (!captured) callOn(snip);
    };
    let shot = null;
    function removeShot() { if (shot) { shot.remove(); shot = null; } walker.classList.remove('drop-ready'); }
    snip.onclick = () => {
      if (!current || captured) return;
      captures += 1;
      callOn(null);
      view.classList.remove('flash'); void view.offsetWidth; view.classList.add('flash');
      track('mail_capture', { important: !!current.key });
      removeShot();
      const mail = current;
      shot = document.createElement('div');
      shot.className = 'shot';
      const b = document.createElement('b'); b.textContent = mail.title;
      const p = document.createElement('span'); p.textContent = mail.body[0];
      const s = document.createElement('small'); s.textContent = '캡처됨 · 펫에게 끌어다 놓기';
      shot.append(b, p, s);
      frame.appendChild(shot);
      const fr = frame.getBoundingClientRect();
      let x = fr.width - 260, y = fr.height - 230;
      const place = () => { shot.style.left = x + 'px'; shot.style.top = y + 'px'; };
      place();
      petSay(V('capDrag'), 2200);
      let dx = 0, dy = 0, dragging = false;
      shot.addEventListener('pointerdown', (e) => {
        dragging = true; try { shot.setPointerCapture(e.pointerId); } catch {} shot.classList.add('dragging');
        walker.classList.add('drop-ready');
        const r = shot.getBoundingClientRect(); dx = e.clientX - r.left; dy = e.clientY - r.top;
      });
      shot.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const f = frame.getBoundingClientRect();
        x = e.clientX - f.left - dx; y = e.clientY - f.top - dy; place();
      });
      shot.addEventListener('pointerup', (e) => {
        if (!dragging) return;
        dragging = false; shot.classList.remove('dragging'); walker.classList.remove('drop-ready');
        const pr = petEl.getBoundingClientRect();
        const hit = e.clientX >= pr.left - 30 && e.clientX <= pr.right + 30 && e.clientY >= pr.top - 40 && e.clientY <= pr.bottom + 20;
        if (!hit) return;
        if (!mail.key) {
          wrongDrops += 1; removeShot();
          petMode('react', 900);
          petSay(V('capWrong'), 2400);
          return;
        }
        captured = true; removeShot(); stopTimerIfDone();
        const left = timerRef.left();
        petMode('react', 1400);
        petSay(V('capRight'), 3000);
        saveEventNote();
        addScore(Math.max(10, Math.round(40 + 40 * (left / limit)) - wrongDrops * 5), petEl);
        track('capture_drop', { correct: true, auto: false, wrong_drops: wrongDrops, captures, time_ms: Math.round(performance.now() - t0) });
        maybeEnd();
      });
    };
    function saveEventNote() { state.capNote = EVENT_NOTE; renderWorkNotes(false); }
    function stopTimerIfDone() { if (alarmDone) stopTimer(); }

    // 마감 알림 A/B: 작업 도중에 온다.
    let fired = 0, missTimer = 0;
    const respond = () => {
      if (alarmDone || !fired) return;
      alarmDone = true;
      clearTimeout(missTimer);
      const ms = Math.round(performance.now() - fired);
      state.reaction = ms;
      $('toast').hidden = true; if (bubbleClick) hideBubble();
      addScore(Math.max(10, Math.round(100 - ms / 80)), petEl);
      track('alarm_react', { variant, reaction_ms: ms, missed: false, pet: state.pet, lead });
      petMode('react', 1200);
      setTimeout(() => petSay(captured ? V('alarmDone') : V('alarmMore'), 2400), 50);
      maybeEnd();
    };
    const miss = () => {
      if (alarmDone) return;
      alarmDone = true;
      $('toast').hidden = true; if (bubbleClick) hideBubble();
      state.reaction = null;
      track('alarm_react', { variant, reaction_ms: 8000, missed: true, pet: state.pet, lead });
      petSay(V('alarmMiss'), 2600);
      maybeEnd();
    };
    $('toast-ok').onclick = respond;
    setTimeout(() => {
      fired = performance.now();
      if (variant === 'pet') petSay(V('alarm', leadWord), 0, respond);
      else $('toast').hidden = false;
      missTimer = setTimeout(miss, 8000);
    }, 5000 + Math.random() * 3000);
    function maybeEnd() {
      if (finished || !captured || !alarmDone) return;
      finished = true;
      stopTimer(); callOn(null); removeShot();
      holdStill = false;
      track('stage_complete', { stage: 4, score: state.score });
      setTimeout(stage5, 2600);
    }
  }

  // 5단계: 기습 질문. 가장자리에 마우스를 대고 휠로 최근 메모를 넘기거나, 책갈피에서 찾는다.
  const OLD_NOTES = [
    { key: 'shop', title: '장보기 목록', lines: ['우유, 계란', '세제 리필'] },
    { key: 'dentist', title: '치과 예약', lines: ['12월 12일 오전 10시', '스케일링'] },
    { key: 'gift', title: '생일 선물 아이디어', lines: ['엄마: 목도리', '민지: 향초'] },
  ];
  function meetingNote() {
    const lines = state.lines.filter((_, i) => !isMissed(i));
    if (!isMissed(2)) lines.push('정리: 광고 예산 300만 원');
    return { key: 'meeting', title: '신규 앱 런칭', lines: lines.length ? lines : ['(적은 내용이 없어요)'] };
  }
  function openNote(note) {
    sheet.hidden = false;
    $('sheet-title').textContent = note.title;
    const ol = $('sheet-lines');
    ol.innerHTML = '';
    note.lines.forEach((l) => { const li = document.createElement('li'); li.textContent = l; ol.appendChild(li); });
    $('sheet-input').innerHTML = '';
  }
  const QUESTIONS = [
    { who: '박 팀장', id: 'p-lead', say: '그런데 아까 회의에서 광고 예산이 얼마라고 했죠?', options: ['30만 원', '300만 원', '3,000만 원'], answer: '300만 원', note: 'meeting' },
    { who: '박 팀장', id: 'p-lead', say: '아, 그리고 런칭 행사 몇 층으로 바뀌었죠?', options: ['2층', '5층', '7층'], answer: '5층', note: 'event' },
  ];
  function stage5() {
    setStep(5);
    show('meeting');
    sheet.hidden = true; $('summary').hidden = true;
    const recent = [state.capNote || EVENT_NOTE, OLD_NOTES[0], OLD_NOTES[1], meetingNote(), OLD_NOTES[2]];
    const peekOn = state.settings.peek === 'on';
    const peek = $('peek'), zone = $('edge-zone');
    let idx = 0, wheels = 0, lastWheel = 0;
    const renderPeek = () => {
      const n = recent[idx];
      peek.innerHTML = '';
      const card = document.createElement('div');
      card.className = 'peek-card';
      const h3 = document.createElement('h3'); h3.textContent = n.title;
      const ol = document.createElement('ol');
      n.lines.forEach((l) => { const li = document.createElement('li'); li.textContent = l; ol.appendChild(li); });
      const meta = document.createElement('div'); meta.className = 'peek-meta';
      const hint = document.createElement('span'); hint.textContent = `휠로 넘기기 · ${idx + 1}/${recent.length}`;
      const dots = document.createElement('span'); dots.className = 'peek-dots';
      recent.forEach((_, i) => { const d = document.createElement('i'); if (i === idx) d.className = 'on'; dots.appendChild(d); });
      meta.append(hint, dots);
      card.append(h3, ol, meta);
      card.onclick = () => { openNote(n); peek.hidden = true; };
      peek.appendChild(card);
    };
    const onWheel = (e) => {
      e.preventDefault();
      const now = performance.now();
      if (now - lastWheel < 160) return;
      lastWheel = now;
      idx = (idx + (e.deltaY > 0 ? 1 : -1) + recent.length) % recent.length;
      wheels += 1; qWheels += 1;
      $('edge-hint').hidden = true;
      if (via === 'none') via = 'edge_peek';
      peek.hidden = false;
      renderPeek();
    };
    zone.hidden = !peekOn; peek.hidden = true;
    const hint = $('edge-hint');
    hint.hidden = !peekOn; hint.classList.remove('used');
    zone.onmouseenter = () => { if (via === 'none') via = 'edge_peek'; hint.classList.add('used'); renderPeek(); peek.hidden = false; };
    zone.onwheel = onWheel; peek.onwheel = onWheel;
    peek.onmouseleave = () => { peek.hidden = true; };
    shelfHandler = (key) => {
      if (key === 'note:meeting' || key === 'note:event') {
        if (via === 'none') via = 'bookmark';
        openNote(key === 'note:meeting' ? meetingNote() : (state.capNote || EVENT_NOTE));
      }
    };
    let via = 'none', qWheels = 0, found = [];
    const foot = document.createElement('div');
    foot.className = 'choices';
    $('mission').after(foot);
    ask(0);
    function ask(q) {
      if (q >= QUESTIONS.length) return end5();
      const Q = QUESTIONS[q];
      via = 'none'; qWheels = 0;
      speak(Q.id, Q.who, Q.say);
      mission(peekOn
        ? `<b>기습 질문 ${q + 1}/2</b> 화면 왼쪽 끝 <b>보라색 줄</b>에 마우스를 올리고 <b>휠을 굴려</b> 최근 메모를 넘겨 보세요. 업무 책갈피에서 찾아도 돼요.`
        : `<b>기습 질문 ${q + 1}/2</b> 업무 책갈피에서 메모를 찾으세요. (가장자리 미리보기는 설정에서 꺼져 있어요)`);
      foot.innerHTML = Q.options.map((t) => `<button type="button" class="btn" data-a="${t}">${t}</button>`).join('');
      const limit = 18000, t0 = performance.now();
      let answered = false;
      const timerRef = startTimer(limit, () => answer(null));
      foot.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => answer(b.dataset.a)));
      function answer(a) {
        if (answered) return;
        answered = true;
        stopTimer();
        const ok = a === Q.answer, ms = Math.round(performance.now() - t0), left = timerRef.left();
        if (ok) found.push(ms);
        addScore(ok ? Math.round(40 + (left / limit) * 40) : a ? 5 : 0, foot);
        speak(Q.id, Q.who, ok ? `맞아요, ${Q.answer}. 든든하네요.` : `${Q.answer}였죠. 메모 꼭 확인해요!`);
        track('memo_find', { q: q + 1, via, wheels: qWheels, correct: ok, time_ms: ms, peek_setting: state.settings.peek });
        sheet.hidden = true; peek.hidden = true;
        setTimeout(() => ask(q + 1), 1600);
      }
    }
    function end5() {
      shelfHandler = null;
      state.findMs = found.length ? Math.round(found.reduce((a, b) => a + b, 0) / found.length) : null;
      track('peek_scroll', { wheels, used: wheels > 0 });
      track('stage_complete', { stage: 5, score: state.score });
      setTimeout(() => { foot.remove(); zone.hidden = true; peek.hidden = true; sheet.hidden = true; $('edge-hint').hidden = true; stage6(); }, 600);
    }
  }

  // 6단계: 마무리. 다 처리한 메모 책갈피를 위로 끌어올려 휴지통으로 보낸다 (실제 앱과 같은 동작).
  function stage6() {
    setStep(6);
    show('meeting');
    sheet.hidden = true;
    speak('p-lead', '박 팀장', '오늘 회의 건은 다 처리했죠? 메모 정리하고 마무리해요.');
    mission('다 처리한 <b>‘신규 앱 런칭’</b> 메모 책갈피를 <b>위로 끌어올리면</b> 휴지통으로 가요.');
    workNotes.hidden = false;
    shelf.querySelector('[data-sec="work"]').setAttribute('aria-expanded', 'true');
    const tab = workNotes.querySelector('[data-note="meeting"]');
    if (!tab) return results();
    const label = tab.textContent;
    callOn(tab);
    petSay(V('trashAsk'), 3400);
    const limit = 15000, t0 = performance.now();
    let done = false, tries = 0, startY = null, moved = false;
    const timerRef = startTimer(limit, () => finish(false));
    tab.onpointerdown = (e) => {
      startY = e.clientY; moved = false;
      try { tab.setPointerCapture(e.pointerId); } catch {}
      e.preventDefault();
    };
    tab.onpointermove = (e) => {
      if (startY == null) return;
      const dy = Math.min(0, e.clientY - startY);
      if (dy < -4) moved = true;
      tab.style.translate = `0 ${dy}px`;
      const ready = dy < -48;
      tab.classList.toggle('trash-ready', ready);
      tab.textContent = ready ? '버리기' : label;
    };
    tab.onpointerup = (e) => {
      if (startY == null) return;
      const dy = e.clientY - startY;
      startY = null;
      if (dy < -48) return finish(true);
      if (moved) tries += 1;
      tab.style.translate = ''; tab.classList.remove('trash-ready'); tab.textContent = label;
      petSay(V('trashAsk'), 2400);
    };
    function finish(byUser) {
      if (done) return;
      done = true;
      stopTimer(); callOn(null);
      tab.onpointerdown = tab.onpointermove = tab.onpointerup = null;
      const gone = () => { state.savedNote = null; state.draft = false; renderWorkNotes(); };
      tab.classList.add('trash-ready'); tab.textContent = '버리기';
      const anim = tab.animate([{ transform: 'translateY(-40px)', opacity: 1 }, { transform: 'translateY(-110px)', opacity: 0 }], { duration: 320, easing: 'ease-out' });
      anim.finished.then(gone, gone);
      addScore(byUser ? Math.round(20 + 30 * (timerRef.left() / limit)) : 0, shelf);
      petMode('react', 1200);
      petSay(byUser ? V('trashDone') : V('trashAuto'), 2200);
      track('trash_drag', { done: byUser, tries, time_ms: Math.round(performance.now() - t0) });
      track('stage_complete', { stage: 6, score: state.score });
      setTimeout(results, 2200);
    }
  }

  // 결과
  const RANKS = [
    [600, '에이스 서기', '팀장님이 다음 회의도 맡기고 싶어 해요.'],
    [460, '일 잘하는 막내', '이 정도면 수습 딱지 떼도 되겠어요.'],
    [320, '꼼꼼한 막내', '조금만 빨라지면 에이스예요.'],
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
    petSay(V('result', title), 3000);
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
