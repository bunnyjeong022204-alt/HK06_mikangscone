(() => {
  const cfg = window.PEEKIT_SITE || {};
  window.dataLayer = window.dataLayer || [];
  const track = (event, params = {}) => window.dataLayer.push({ event, ...params });

  // GTM: config.js에 컨테이너 ID가 있을 때만 불러온다.
  if (/^GTM-[A-Z0-9]+$/.test(cfg.gtmId || '')) {
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    const s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtm.js?id=' + cfg.gtmId;
    document.head.appendChild(s);
  }

  // 방문자의 운영체제에 맞춰 첫 화면 버튼을 바꾼다. 첫 화면 버튼은 받기 영역으로 데려간다.
  const ua = navigator.userAgent;
  const isMac = /Macintosh|Mac OS X/.test(ua) && !/iPhone|iPad/.test(ua);
  if (isMac) {
    const [first, second] = document.querySelectorAll('#hero-cta .btn');
    first.textContent = 'Mac용 받기'; first.dataset.download = 'macArm';
    second.dataset.download = 'windows';
    second.textContent = 'Windows용 받기';
  }
  const isPhone = /Android|iPhone|iPad|iPod/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
  if (isPhone) {
    // 광고는 휴대폰에서 많이 누르니, 컴퓨터에서 열 수 있게 링크 복사를 먼저 보여준다.
    document.getElementById('phone-note').hidden = false;
    for (const [i, b] of [...document.querySelectorAll('#hero-cta .btn')].entries()) {
      if (i === 0) { b.textContent = '컴퓨터로 링크 보내기'; b.removeAttribute('data-download'); } else b.remove();
    }
    document.querySelector('.fine').textContent = 'Windows와 Mac에서 무료로 쓸 수 있어요.';
    const copy = document.getElementById('copy-link');
    copy.addEventListener('click', async () => {
      const url = location.origin + location.pathname;
      try {
        if (navigator.share) await navigator.share({ title: 'PeeKit 피킷', url });
        else { await navigator.clipboard.writeText(url); copy.textContent = '복사했어요'; }
        track('copy_link');
      } catch {}
    });
  } else {
    document.querySelector(`.dl[data-os="${isMac ? 'mac' : 'windows'}"]`)?.classList.add('is-mine');
  }

  // 다운로드 버튼: 실제 파일 주소를 넣고, 누르면 GTM으로 이벤트를 보낸다.
  const platformName = { windows: 'windows', macArm: 'mac_apple_silicon', macIntel: 'mac_intel' };
  for (const a of document.querySelectorAll('[data-download]')) {
    const key = a.dataset.download;
    if (!cfg.downloads?.[key]) continue;
    if (!a.closest('.desk')) a.href = cfg.downloads[key];
    a.addEventListener('click', () => track('download_click', { platform: platformName[key], placement: a.closest('.desk') ? 'hero' : 'download' }));
  }

  // ───── 펫 ─────
  const SHEETS = {
    'mono-cat': { name: '까망이', walk: [8, 12], idle: [6, 5], react: [4, 10] },
    'pastel-octopus': { name: '문어', walk: [12, 13], idle: [8, 5], react: [4, 10] },
    'vintage-teddy': { name: '곰돌이', walk: [4, 6], idle: [1, 5], react: [4, 10] },
    'block-dino': { name: '공룡', walk: [8, 9], idle: [4, 4], react: [4, 9] },
  };
  function paint(el, pet, anim) {
    const [frames, fps] = SHEETS[pet][anim];
    el.dataset.pet = pet; el.dataset.anim = anim;
    el.style.backgroundImage = `url(assets/pets/${pet}-${anim}.webp)`;
    el.style.setProperty('--frames', frames);
    el.style.setProperty('--fps', fps);
    // 프레임 수가 바뀌면 애니메이션을 처음부터 다시 돌린다.
    el.style.animationName = 'none'; void el.offsetWidth; el.style.animationName = '';
  }
  for (const el of document.querySelectorAll('.pet-card .pet-sprite')) paint(el, el.dataset.pet, 'idle');

  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const floor = document.getElementById('floor');
  const walker = document.getElementById('walker');
  const petEl = document.getElementById('pet');
  const bubble = document.getElementById('bubble');
  const voice = document.getElementById('pet-voice');

  // 펫이 먼저 거는 말: 앱에서 실제로 하는 말들
  const LINES = [
    '‘회의자료 제출’까지 60분 남았어. 슬슬 준비해 볼까?',
    '오늘은 최고 16도래. 겉옷 챙겨!',
    'D-3! ‘기말 발표’ 준비는 어때?',
    '어제 쓴 메모, 아직 안 봤지?',
    '내일 오전 10시에 치과 예약 있어.',
  ];
  let lineIndex = 0;

  let current = localStorage.getItem('peekit-pet');
  if (!SHEETS[current]) current = 'mono-cat';
  let x = Math.max(24, innerWidth * 0.18), dir = 1, mode = 'walk', until = 0, bubbleTimer = 0;
  const speed = 46; // px/s

  function setMode(next, ms) {
    mode = next;
    until = performance.now() + ms;
    paint(petEl, current, next === 'walk' ? 'walk' : next);
  }
  function say(text, ms = 4200) {
    bubble.textContent = text;
    bubble.hidden = false;
    placeBubble();
    voice.textContent = SHEETS[current].name + ': ' + text;
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => { bubble.hidden = true; }, ms);
  }
  function choosePet(pet, from) {
    if (!SHEETS[pet]) return;
    current = pet;
    localStorage.setItem('peekit-pet', pet);
    document.documentElement.dataset.pet = pet;
    for (const b of document.querySelectorAll('.pet-card')) b.setAttribute('aria-pressed', String(b.dataset.pet === pet));
    if (from) {
      track('pet_pick', { pet });
      setMode('react', 1600);
      say(`안녕! 나는 ${SHEETS[pet].name}야. 같이 메모하자.`, 3200);
    } else {
      paint(petEl, pet, mode === 'walk' ? 'walk' : mode);
    }
  }
  for (const b of document.querySelectorAll('.pet-card')) b.addEventListener('click', () => choosePet(b.dataset.pet, true));

  petEl.addEventListener('click', () => {
    setMode('react', 1400);
    say(LINES[lineIndex++ % LINES.length]);
  });

  // 말풍선이 화면 밖으로 나가지 않게 펫 위치에 맞춰 옆으로 밀어 준다.
  function placeBubble() {
    if (bubble.hidden) return;
    const w = bubble.offsetWidth, pw = walker.offsetWidth;
    const left = x + pw / 2 - w / 2;
    const right = innerWidth - 12;
    const shift = left < 12 ? 12 - left : left + w > right ? right - (left + w) : 0;
    bubble.style.translate = `calc(-50% + ${shift}px) 0`;
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const max = innerWidth - parseFloat(getComputedStyle(walker).width) - 8;
    if (mode === 'walk') {
      x += dir * speed * dt;
      if (x <= 8 || x >= max) { dir *= -1; x = Math.min(Math.max(x, 8), max); }
      if (now > until) {
        // 가끔 멈춰서 알림을 말한다.
        setMode('idle', 5200);
        say(LINES[lineIndex++ % LINES.length]);
      }
    } else if (now > until) {
      if (Math.random() < 0.35) dir *= -1;
      setMode('walk', 7000 + Math.random() * 6000);
    }
    walker.style.transform = `translateX(${x}px)`;
    placeBubble();
    petEl.classList.toggle('flip', dir < 0 && mode === 'walk');
    if (!reduce.matches && !floor.classList.contains('is-hidden')) requestAnimationFrame(frame);
  }
  function start() {
    if (reduce.matches) {
      // 움직임을 줄인 설정이면 오른쪽 아래에 앉아 있게 한다.
      x = innerWidth - 140; walker.style.transform = `translateX(${x}px)`;
      paint(petEl, current, 'idle');
      return;
    }
    last = performance.now();
    requestAnimationFrame(frame);
  }

  // 첫 화면에서 한 번만: 펫이 들어와서 알람을 말한다.
  choosePet(current, false);
  setMode('walk', 2600);
  start();
  reduce.addEventListener('change', start);
  addEventListener('resize', () => { x = Math.min(x, innerWidth - 120); });

  const toggle = document.getElementById('pet-toggle');
  function setHidden(hidden) {
    floor.classList.toggle('is-hidden', hidden);
    toggle.setAttribute('aria-pressed', String(hidden));
    toggle.textContent = hidden ? '펫 다시 부르기' : '펫 숨기기';
    localStorage.setItem('peekit-pet-hidden', hidden ? '1' : '');
    if (!hidden) start();
  }
  toggle.addEventListener('click', () => setHidden(!floor.classList.contains('is-hidden')));
  if (localStorage.getItem('peekit-pet-hidden')) setHidden(true);

  // 작업 표시줄 시계
  const clock = document.getElementById('tb-clock');
  const tick = () => { clock.textContent = new Date().toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }); };
  tick(); setInterval(tick, 30_000);
})();
