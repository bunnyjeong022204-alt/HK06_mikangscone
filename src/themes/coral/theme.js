(function (root) {
  const id = 'coral-otter';
  root.Chars.CHARS[id] = {
    name: '해달', desc: '조약돌을 아끼는 하늘빛 해달', petId: id,
    color: '#bdd9ef', ink: '#37566e', className: 'coral-otter-avatar',
    voice: {
      description: '잠깐 갸웃하고, 느긋한 ~다요 말투로 메모를 챙기는 해달.',
      greeting: () => '어어… 왔어요? 옆에 자리 있다요.',
      completed: ({ count }) => count ? `하나 끝냈다요. 남은 일은 ${count}개예요.` : '다 했다요. 이제 조개 소리 들을 시간…',
      noteSummary: ({ notes, sections }) => `하나씩 세 봤다요. 섹션 ${sections}곳에 메모가 ${notes}개예요.`,
      morning: ({count, next, time}) => count ? `어… 오늘 일정은 ${count}개다요. 첫 일정은 ${time} ‘${next}’예요.` : '오늘은 일정이 비었다요.',
      scheduleSoon: ({minutes,title,deadline}) => `${minutes}분 뒤 ‘${title}’ ${deadline ? '마감' : '시작'}이다요.`,
      scheduleNow: ({title,deadline}) => `어어, 지금 ‘${title}’ ${deadline ? '마감' : '시작'} 시간이다요.`,
      briefing: ({count,list,next}) => (count ? `오늘 일정 ${count}개다요. ${list}.` : '오늘 남은 일정은 없다요.') + (next ? ` 다음 알람은 ${next}예요.` : ''),
      petBriefing: ({count,next,time}) => count ? `일정이 ${count}개 남았다요. 다음은 ${time} ‘${next}’예요.` : '오늘 남은 일정은 없다요. 잠깐 같이 쉴래요?',
      outside: ({temperature}) => ` 바깥은 ${temperature}라네요. 슬쩍 확인했다요.`,
      weather: w => root.Chars.weatherDetails(w) + (w.rain ? ' 어어… 우산 챙겨요.' : ' 살짝 들여다봤다요.'),
      lunch: ({minutes}) => `다음 일정까지 ${minutes}분이다요. 밥 먹을까요?`,
      oldNote: ({weeks}) => `${weeks}주 만에 꺼낸 메모다요. 같이 볼래요?`,
      organized: ({keyword,alarm,reminders}) => `‘${keyword}’ 메모, 챙겨 뒀다요.` + (alarm ? ` 알람은 ${alarm}예요.` : '') + (reminders ? ` ${reminders} 전에도 알려 줄게요.` : ''),
      notFound: () => '어라… 아직 못 찾았다요. 다른 말로 찾아볼까요?',
    },
  };
  root.Chars.ORDER.push(id);
  root.MemoThemes.register({
    id: 'coral', name: '산호빛 물가', character: id, petSpecies: id,
    preview: ['#cfe6f6', '#eef8fb', '#ffbdaf', '#e8a9bc'],
    sectionColors: ['#ffc6b5', '#f4b5bb', '#ffddbc', '#efb6c8', '#f5cdc2', '#f0aa91', '#eed6cd', '#eea4a2']
      .map(bg => ({ bg, ink: '#563936' })),
    noteColors: [
      { id: 'tide', name: '잔물결', bg: '#edf7fc', tab: '#badbec', ink: '#294b60' },
      { id: 'foam', name: '바다 거품', bg: '#f4fbfb', tab: '#cce7e8', ink: '#315258' },
      { id: 'pearl', name: '진주빛', bg: '#fff7f3', tab: '#f4d2c5', ink: '#594641' },
    ],
    paperShapes: ['shell'], paperLabels: { shell: '조개 편지지' },
  });
})(typeof self !== 'undefined' ? self : this);
