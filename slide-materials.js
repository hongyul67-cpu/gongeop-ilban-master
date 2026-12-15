/* 교재 수업 슬라이드(20차시 118장)의 장 주소(ind-book-N) · 관련 자료 · 차시 형성평가 연결.
   원고·그림은 잠긴 묶음(bundle.enc) 안에 있고, 이 파일에는 장 번호와 자료 주소만 둔다.
   잠금을 푼 뒤 index.html 의 buildDeck() 이 만든 장에 붙인다. */
(function () {
  'use strict';
  var W = window, q = new URLSearchParams(location.search);
  /* 차시별 장 수 — 원고가 바뀌면 콘솔에 알린다 */
  var COUNT = [9, 7, 7, 6, 6, 7, 5, 5, 5, 9, 5, 5, 5, 6, 5, 5, 5, 5, 5, 6];
  var WEEK = ['업체마다 들어오는 것 찾기', '다음 업체로 넘어가는 물건 찾기', '제조와 운송이 더한 가치 비교하기',
    '같은 기준을 쓰면 줄어드는 확인 작업', '센서가 맡는 일과 사람이 판단할 때', '센서값이 기록과 결정으로 가는 길',
    '문제 하나에 맞는 기술 고르기', '계획·완료·불량을 같은 단위로', '불량 수와 불량률이 다른 말을 할 때',
    '불량 유형을 공정에 묶고 조사 질문 쓰기', '대책과 확인할 기록을 한 쌍으로', '총량과 제품 한 개당 수치',
    '같은 변화, 다른 입장', '장점과 새 부담, 모자란 자료는 질문으로', '직무 설명에서 공통 역량 찾기',
    '경험을 역량의 근거로 바꾸기', '계획 초안 고치고 내 계획 세우기'];
  var MOD = [[1, 'value-chain.html', '가치사슬도'], [4, 'tech-compare.html', '기술 비교'],
    [8, 'production-report.html', '생산일보'], [12, 'impact-compare.html', '전후 비교'], [15, 'career-plan.html', '진로 계획']];
  /* 장 번호 → 그 장의 개념을 다른 사례에 적용하는 주 (앞에 적은 주가 가장 가깝다) */
  var MAP = {
    1: [1], 2: [1], 3: [1, 3], 4: [1], 5: [2], 6: [3], 7: [2, 1], 8: [1], 9: [3, 2, 1], 12: [1], 13: [2], 21: [6],
    30: [4], 31: [4], 32: [4], 33: [4], 35: [4, 7], 36: [5], 37: [5], 38: [5], 40: [5], 41: [5], 42: [5, 7],
    43: [7], 45: [6], 46: [6], 47: [7, 6], 51: [6], 55: [12], 56: [13],
    58: [10], 59: [11], 60: [8], 61: [10], 62: [11], 63: [9, 8], 64: [11, 9], 65: [8], 66: [11],
    77: [14], 78: [5], 80: [13, 12], 81: [14], 82: [12, 13], 85: [12], 86: [13], 87: [14], 90: [5], 92: [14], 93: [5],
    99: [15], 100: [15], 101: [15], 102: [15], 108: [15], 109: [16], 110: [15], 111: [15], 112: [16],
    113: [17], 114: [17], 115: [15], 117: [17], 118: [17]
  };
  /* 같은 주제를 현장 사례에 적용한다. 도입 사례와 구분해 자료명을 표시한다. */
  var APPLY = {
    10: [1],11: [1],14: [2],15: [3],16: [14],17: [13],18: [16],19: [5],20: [6],22: [14],23: [13],
    24: [2],25: [14],26: [2],27: [2],28: [3],29: [6],34: [4],39: [5],44: [6],48: [7],49: [15],
    50: [13],52: [14],53: [7],54: [7],57: [14],67: [2],68: [2],69: [14],70: [6],71: [2],
    72: [15],73: [15],74: [15],75: [3],76: [7],79: [13],83: [12],84: [14],88: [15],89: [5],
    91: [13],94: [7],95: [14],96: [7],97: [7],98: [15],103: [16],104: [16],105: [16],106: [16],107: [16],116: [17]
  };
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function materials(n, topic) {
    var out = [], mods = {};
    if (topic) out.push({ label: '관련 설명 · 배우기 카드 · ' + topic.title, url: 'index.html?learn=' + topic.id });
    (MAP[n] || APPLY[n] || []).forEach(function (w) {
      out.push({ label: '응용 · ' + w + '주 유인물 · ' + WEEK[w - 1], url: 'handout/w' + two(w) + '.html' });
      out.push({ label: '응용 · ' + w + '주 시범과 짝 PC 실습', url: 'handout/class-w' + two(w) + '.html#practice' });
      var k = MOD.length - 1; while (MOD[k][0] > w) k--;
      mods[k] = mods[k] || w;
    });
    Object.keys(mods).forEach(function (k) {
      out.push({ label: '응용 · ' + MOD[k][2] + ' 보충지', url: 'handout/m' + (+k + 1) + '-plus.html' });
      out.push({ label: '응용 · ' + MOD[k][2] + ' 설명과 그림', url: MOD[k][1] + '?w=' + mods[k] + '#slides' });
      out.push({ label: '응용 · ' + MOD[k][2] + ' 실습 파일', url: MOD[k][1] + '?w=' + mods[k] + '#assignment' });
    });
    return out;
  }
  function attach(menu) {
    var topics = [], n = 0, at = 0;
    (W.UNITS || []).forEach(function (u) { (u.topics || []).forEach(function (t) { topics.push(t); }); });
    menu.forEach(function (m) {
      var deck = m.run && m.run.kind === 'lesson' && !m.wide && m.run.deck;
      if (!deck) return;
      var topic = topics[at], quiz = (topic && topic.quiz) || [];
      if (deck.length !== COUNT[at]) console.warn('slide-materials: ' + (at + 1) + '차시 장 수가 바뀌었습니다', deck.length, COUNT[at]);
      deck.forEach(function (s, k) {
        n++;
        s.materialId = 'ind-book-' + n;
        s.materials = materials(n, topic);
        /* 차시 형성평가 — 배우기 카드의 같은 차시 문항을 평가 묶음(별도 슬라이드)으로만 보낸다 */
        var z = quiz[k];
        if (z && z.opts && Number.isInteger(z.a)) s.assessment = { q: z.q, o: z.opts, a: z.a, e: z.why || '' };
      });
      at++;
    });
    return menu;
  }
  var build = W.buildDeck;
  if (typeof build === 'function') W.buildDeck = function () { return attach(build()); };

  /* 교과서 도판은 잠긴 그림이라 활동지 창·인쇄본에서도 풀어 넣는다(본문은 index.html 이 맡는다). */
  new MutationObserver(function () {
    var box = document.querySelectorAll('#bp-sheet img[data-enc]:not([src]),.ps-root img[data-enc]:not([src])');
    if (box.length) box.forEach(function (im) { try { W.GIMLock.fill(im.parentNode); } catch (e) {} });
  }).observe(document.documentElement, { childList: true, subtree: true });

  /* 잠금이 풀리고 첫 화면이 그려진 뒤 주소가 가리키는 곳을 연다. */
  var learn = q.get('learn'), board = q.has('bp-slide') || q.has('bp-sheet') || q.has('bp-order');
  if (!learn && !board) return;
  var timer = setInterval(function () {
    if (!W.UNITS || !W.LESSON_UNITS || !(W.MAXRP > 0)) return;
    clearInterval(timer);
    if (board) W.openBoard();
    else if (W.TOPICS[learn]) W.startLearn(learn);
  }, 150);
})();
