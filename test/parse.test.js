const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/parse.js');

// 2026-11-25(수) 오전 10:00 기준
const NOW = new Date(2026, 10, 25, 10, 0, 0);
test('메모 검색은 두벌식 오타, 겹받침, 영문 고유명사와 여러 단어를 지원한다', () => {
  const match = (q, text) => P.matchesSearch(text, P.searchWords(q));
  assert.ok(match('ghldml', '다음 회의 자료'));
  assert.ok(match('draft ghldml', '회의 DRAFT'));
  assert.ok(match('Rhc', '꽃'));
  assert.ok(match('rkqt', '값'));
  assert.ok(match('ghldml', '원문에 적은 ghldml'));
  assert.ok(!match('ghl', '홀로'));
  assert.ok(!match('g', '회의'));
});

test('섹션 이름은 다섯 글자 안에서 주제어와 완전한 글자를 유지한다', () => {
  assert.equal(P.shortSectionName('신제품 디자인 기획', '디자인'), '디자인');
  assert.equal(P.shortSectionName('회의 자료…'), '회의자료');
  assert.equal(P.shortSectionName('프로젝트일정'), '프로젝트');
  assert.equal(P.shortSectionName('정리 자료 모음'), '자료');
  assert.equal(P.shortSectionName('업무 후 점검 메모'), '업무점검');
  assert.equal(P.shortSectionName('고객인터뷰'), '고객인터뷰');
  assert.equal(P.shortSectionName('…'), '');
  assert.equal(P.shortSectionName('👩‍💻👩‍💻👩‍💻👩‍💻👩‍💻'), '👩‍💻👩‍💻👩‍💻👩‍💻👩‍💻');
});

const at = (y, m, d, h, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();

test('내일 12시까지 회의자료 제출 → 내일 12:00 마감', () => {
  const [e] = P.parseEvents('내일 12시까지 회의자료 제출', NOW);
  assert.equal(e.at, at(2026, 11, 26, 12));
  assert.equal(e.title, '회의자료 제출');
  assert.equal(e.deadline, true);
});

test('오후/오전 표기와 분', () => {
  assert.equal(P.parseEvents('모레 오후 3시 30분 치과', NOW)[0].at, at(2026, 11, 27, 15, 30));
  assert.equal(P.parseEvents('내일 오전 9시 반 스탠드업', NOW)[0].at, at(2026, 11, 26, 9, 30));
  assert.equal(P.parseEvents('내일 3시 미팅', NOW)[0].at, at(2026, 11, 26, 15));
});

test('요일 / 다음주 / 날짜', () => {
  assert.equal(P.parseEvents('금요일 오후 2시 팀 회의', NOW)[0].at, at(2026, 11, 27, 14));
  assert.equal(P.parseEvents('다음주 월요일 오전 10시 중간 발표', NOW)[0].at, at(2026, 11, 30, 10));
  assert.equal(P.parseEvents('12월 3일 저녁 7시 송년회', NOW)[0].at, at(2026, 12, 3, 19));
  assert.equal(P.parseEvents('12/24 크리스마스 선물', NOW)[0].at, at(2026, 12, 24, 9));
});

test('상대 시간', () => {
  assert.equal(P.parseEvents('30분 뒤 빨래 꺼내기', NOW)[0].at, NOW.getTime() + 30 * 60000);
  assert.equal(P.parseEvents('3일 뒤 택배 반품', NOW)[0].at, at(2026, 11, 28, 9));
});

test('날짜 없는 메모는 일정이 없다', () => {
  assert.deepEqual(P.parseEvents('우유, 달걀, 두부', NOW), []);
});

test('키워드 추측', () => {
  assert.equal(P.guessKeyword('내일 12시까지 회의자료 제출', ''), '회의자료');
});

test('한글 시각과 날짜만 적은 오늘 일정을 구분한다', () => {
  const [event] = P.parseEvents('금요일 오후 세 시까지 시안 준비', NOW);
  assert.equal(event.at, at(2026, 11, 27, 15));
  assert.equal(event.title, '시안 준비');
  assert.equal(event.allDay, false);
  assert.equal(P.parseEvents('내일 오전 열한 시 반 운동', NOW)[0].at, at(2026, 11, 26, 11, 30));
  assert.equal(P.parseEvents('오늘 자료 준비', NOW)[0].allDay, true);
  assert.deepEqual(P.parseEvents('네 시간 동안 자료 준비', NOW), []);
});

test('일정 조회는 날짜 경계와 메모 작성 의도를 구별한다', () => {
  const lookup = query => P.scheduleQuestion(query, NOW);
  assert.deepStrictEqual(lookup('다음주 월요일일정있나 확인해줘').date, new Date(2026,10,30));
  assert.deepStrictEqual(lookup('1월 2일 일정있나?').date, new Date(2027,0,2));
  assert.deepStrictEqual(lookup('이번 주 월요일 일정은?').date, new Date(2026,10,23));
  assert.deepStrictEqual(lookup('2028년 2월 29일 일정 보여줘').date, new Date(2028,1,29));
  assert.ok(lookup('2월 30일 일정 있어?').error);
  assert.strictEqual(lookup('월요일 회의 자료 확인'), null);
  assert.strictEqual(lookup('월요일 회의 일정 등록해줘'), null);
  const recurring = {at:+new Date(2026,10,23,11),repeat:'weekly'};
  assert.ok(P.occursOn(recurring,new Date(2026,10,30)));
  assert.ok(!P.occursOn(recurring,new Date(2026,10,24)));
  assert.ok(!P.occursOn({...recurring,done:true},new Date(2026,10,30)));
});

test('비서에게 하는 부탁 표현은 일정 이름에서 뺀다', () => {
  const now = new Date(2026, 10, 30, 11, 0);
  const title = (s) => P.parseEvents(s, now)[0]?.title;
  assert.equal(title('모레 저녁 7시 민지 생일 선물 사기 알려줘'), '민지 생일 선물 사기');
  assert.equal(title('내일 3시 회의 알림 설정해줘'), '회의');
  assert.equal(title('금요일까지 보고서 제출 잊지 않게 해줘'), '보고서 제출');
  assert.equal(title('내일 아침 8시에 우유 사라고 알려줘'), '우유 사기');
  assert.equal(title('내일 2시 치과 예약 리마인더 부탁해'), '치과 예약');
  assert.equal(title('내일 3시 알림판 교체'), '알림판 교체');
});

test('여러 할 일이 섞인 메모는 처음 나온 대표 항목으로 키워드를 정한다', () => {
  assert.equal(P.guessKeyword('내일 오후 3시 치과 예약\n금요일까지 보고서 제출\n우유, 계란 사기'), '치과');
  assert.equal(P.guessKeyword('내일 12시까지 회의자료 제출'), '회의자료');
});
