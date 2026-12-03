/* =========================================================
   공업 일반 마스터 — 잠금 해제 (index.html · class.html 공용)

   정적 호스팅에서는 "화면에 비밀번호 칸"만 두면 보호가 되지 않는다.
   주소를 직접 치면 데이터 파일이 그대로 받아지기 때문이다.
   그래서 학습 데이터(bundle.enc)와 교과서 도판(enc/*.enc)을 실제로 AES-GCM 으로
   암호화해서 올리고, 여기서 WebCrypto 로 푼다. 암호가 틀리면 복호화가 실패한다.

   암호는 두 종류다 (수업용).
     교사용 — 문구형, 만료 없음. 열면 그 주 학생 코드가 화면에 바로 나온다.
     학생용 — 8자리 숫자, 그 주 월요일 ~ 다음 월요일 7일만.
   본문은 내용키(CK) 하나로 암호화돼 있고, CK 가 암호마다 따로 감싸여 있다.
   그래서 어떤 암호로 열든 같은 자료가 나오지만, 기간은 암호문 안에 박혀 있어
   화면이나 이 파일을 고쳐도 만료를 넘길 수 없다.

   한 번 연 기기는 암호를 저장해 두고 다음부터 바로 들어간다.
   ========================================================= */
window.GIMLock = (function () {
  /* 저장 키가 두 개다.
       LS_OWN    이 도구에서 성공한 암호
       LS_SHARED 도구 전체 공용 — 도구가 모두 hongyul67-cpu.github.io 한 곳에 있어
                 localStorage 를 공유하므로, 어디서든 한 번 열면 나머지도 그냥 열린다.
     실패했을 때 공용 키는 지우지 않는다. 이 도구에서 안 맞는 암호가
     다른 도구에서는 맞을 수 있어, 지우면 남의 기억까지 날리게 된다.
     기간이 있는 학생 코드는 공용 키에 넣지 않는다 — 다른 도구가 만료된 것을 물게 된다. */
  var LS_OWN = 'gim_pw_v1';
  var LS_SHARED = 'hong_pw_v1';
  var LS_SEM = 'hong_sem_v1';   // 학기 교사 코드 — 도구 공용(학기 끝나면 저절로 안 맞음)

  var ck = null;           // 내용키 — 데이터와 도판을 모두 이걸로 푼다
  var imgCache = {};       // 이름 → blob URL (한 번 푼 도판은 다시 풀지 않는다)
  var onOpen = null;
  var info = null;         // 열어 준 암호의 정보 (역할·기간)
  var build = '';          // 빌드 표식 — 도판 주소에 붙여 캐시를 무효화한다.
                           // 없으면 다시 빌드했을 때 옛 enc 파일이 캐시에서 나와 복호화가 실패한다.

  function b64(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function b64s(u) { var s = ''; for (var i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); }
  function $(id) { return document.getElementById(id); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function monday(d) { var x = new Date(d); var w = (x.getDay() + 6) % 7; x.setDate(x.getDate() - w); x.setHours(0, 0, 0, 0); return x; }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function pretty(c) { return c.slice(0, 4) + ' ' + c.slice(4); }

  /* nonce(12바이트) + 암호문 형태로 봉해 둔 것을 내용키로 푼다 */
  function unseal(buf) {
    var u = new Uint8Array(buf);
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, ck, u.slice(12));
  }

  function derive(pw, salt, iter) {
    return crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey'])
      .then(function (base) {
        return crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt: salt, iterations: iter, hash: 'SHA-256' },
          base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      });
  }

  /* 감싼 키들을 훑어 맞는 것을 찾는다. AES-GCM 은 즉시라 수백 개도 순식간이다.
     PBKDF2 는 salt 를 공유하므로 딱 한 번만 돈다. */
  function findKey(kek, keys) {
    var i = 0;
    function next() {
      if (i >= keys.length) return Promise.reject(new Error('BADPW'));
      var k = keys[i++];
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(k.iv) }, kek, b64(k.blob))
        .then(function (plain) { return JSON.parse(new TextDecoder().decode(plain)); })
        .catch(next);
    }
    return next();
  }

  function checkPeriod(nfo) {
    var today = iso(new Date());
    if (nfo.nbf && today < nfo.nbf) { var e = new Error('NOTYET'); e.when = nfo.nbf; throw e; }
    if (nfo.exp && today >= nfo.exp) { var x = new Error('EXPIRED'); x.when = nfo.exp; throw x; }
    return nfo;
  }

  function open(pw, quiet) {
    if (!quiet) say('여는 중…', 'dim');
    return fetch('bundle.enc', { cache: 'no-cache' }).then(function (r) { return r.json(); })
      .then(function (blob) {
        build = blob.build || '';
        return derive(pw, b64(blob.kdf.salt), blob.kdf.iter)
          .then(function (kek) { return findKey(kek, blob.keys); })
          .then(checkPeriod)
          .then(function (nfo) {
            info = nfo;
            return crypto.subtle.importKey('raw', b64(nfo.ck), { name: 'AES-GCM' }, false, ['decrypt'])
              .then(function (k) { ck = k; return unseal(b64(blob.data).buffer); });
          })
          .then(function (gz) {
            /* gzip 해제 — 브라우저 내장 */
            var ds = new DecompressionStream('gzip');
            return new Response(new Blob([gz]).stream().pipeThrough(ds)).text();
          })
          .then(function (txt) {
            var o = JSON.parse(txt);
            window.UNITS = o.UNITS;
            window.DRAWN_FIGS = o.DRAWN_FIGS;
            window.LESSON_UNITS = o.LESSON_UNITS;
            window.SUNEUNG = o.SUNEUNG || [];   // 수능 직탐 3회(2023~2025) — 예전 묶음엔 없다
            /* 슬라이드 그림칸 표 — 예전 묶음은 FIGS 라는 이름으로 들어 있었다 */
            window.SLIDEFIGS = o.SLIDEFIGS || (o.FIGPICS ? {} : o.FIGS) || {};
            /* 새 그림(공용 links/fig.js 형식) — 빌드 때 SVG 로 구워 둔 것을 그림 모음으로 되돌린다 */
            var P = o.FIGPICS || {}, R = {};
            Object.keys(P).forEach(function (k) {
              var svg = P[k].svg;
              R[k] = { cap: P[k].cap, cards: P[k].cards, slides: P[k].slides,
                       draw: function () { return svg; } };
            });
            window.FIGS = R;
            try {
              localStorage.setItem(LS_OWN, pw);
              /* 만료되는 코드는 공용에 넣지 않는다 */
              if (!info.exp) localStorage.setItem(LS_SHARED, pw);
              else if (info.role === 'teacher' && info.sem) localStorage.setItem(LS_SEM, pw);   // 학기 교사 코드는 따로 — 한 번 넣으면 그 학기 동안 모든 도구가 교사로
            } catch (e) {}
            /* 교사용으로 직접 열었을 때만 코드 화면을 띄운다.
               저장된 암호로 조용히 열릴 때(quiet)는 수업 중이므로 바로 들어간다. */
            if (!quiet && isT()) showCodes();
            else enter();
            return true;
          });
      })
      .catch(function (e) {
        ck = null; info = null;
        try { localStorage.removeItem(LS_OWN); } catch (e2) {}   // 공용 키는 건드리지 않는다
        try { if (e && e.message === 'EXPIRED' && localStorage.getItem(LS_SEM) === pw) localStorage.removeItem(LS_SEM); } catch (e3) {}   // 끝난 학기 교사 코드는 어느 도구에서나 끝난 것
        if (!quiet) {
          var m = e && e.message;
          if (m === 'EXPIRED') say('사용 기간이 끝난 코드입니다 (' + e.when + '까지).<br>선생님께 이번 주 코드를 받으세요.', 'bad');
          else if (m === 'NOTYET') say('아직 쓸 수 없는 코드입니다.<br>' + e.when + '부터 쓸 수 있어요.', 'bad');
          else say('암호가 맞지 않습니다.', 'bad');
          shake();
        } else { say('', 'dim'); }
        var pwEl = $('gimPw'); if (pwEl) { pwEl.value = ''; pwEl.focus(); }
        return false;
      });
  }

  /* 교사용으로 열었을 때 — 그 주 코드를 크게 보여 준다.
     코드표 파일을 뒤질 필요 없이 여기서 읽어 학생에게 불러 주면 된다. */
  function weekCode(ms, mon) {
    return crypto.subtle.importKey('raw', ms, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
      /* 접두어는 암호문 안(info.prefix)에서 온다 — 도구가 모두 같은 값을 쓴다 */
      .then(function (k) { return crypto.subtle.sign('HMAC', k, new TextEncoder().encode((info.prefix || 'HONGW|') + iso(mon))); })
      .then(function (sig) {
        var u = new Uint8Array(sig);
        var n = ((u[0] << 24) >>> 0) + (u[1] << 16) + (u[2] << 8) + u[3];
        return String(n % 90000000 + 10000000);
      });
  }

  /* 배포용으로 미리 불러 줘야 하므로 3개월(13주)치를 보여 준다.
     교실 화면에 띄울 때는 다음 주 코드가 보이지 않게 접어 둘 수 있다. */
  var WEEKS_SHOWN = 13;

  /* 교사 — 마스터 암호(시크릿 ms) 또는 학기 교사 코드(시크릿 대신 그 학기 학생 코드 표 codes) */
  function isT() { return !!(info && info.role === 'teacher' && (info.ms || info.codes)); }
  function codeAt(mon) {
    if (info.ms) return weekCode(b64(info.ms), mon);
    return Promise.resolve(info.codes[iso(mon)] || null);   // 학기 교사 코드 — 그 학기 주만
  }
  function semLine() { return info && info.sem ? info.sem + '학기 교사 코드로 열었어요 · 이 코드는 그 학기 동안만 통합니다.' : ''; }
  function codeRows(n) {
    var thisMon = monday(new Date());
    var mons = [];
    for (var i = 0; i < n; i++) mons.push(addDays(thisMon, i * 7));
    return Promise.all(mons.map(function (m) { return codeAt(m); }))
      .then(function (cs) {
        return mons.map(function (m, i) {
          return { mon: m, end: addDays(m, 7), code: cs[i], now: i === 0 };
        }).filter(function (r) { return r.code; });   // 학기 교사 코드는 표에 있는 주만
      });
  }

  function tableHTML(rows, folded) {
    return '<table class="codes"><tbody>' + rows.map(function (r, i) {
      var hide = folded && i > 0;
      return '<tr class="' + (r.now ? 'now' : '') + (hide ? ' fold' : '') + '">' +
             '<td>' + (i + 1) + '주</td>' +
             '<td>' + iso(r.mon).slice(5) + ' ~ ' + iso(r.end).slice(5) + '</td>' +
             '<td class="c">' + (hide ? '••••&nbsp;••••' : pretty(r.code)) + '</td>' +
             '<td><button class="cp" data-code="' + r.code + '">복사</button></td></tr>';
    }).join('') + '</tbody></table>';
  }

  function wireCopy(root) {
    Array.prototype.forEach.call(root.querySelectorAll('.cp'), function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var v = b.getAttribute('data-code'), old = b.textContent;
        var done = function () { b.textContent = '됐어요'; setTimeout(function () { b.textContent = old; }, 1200); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(v).then(done, done);
        else done();
      };
    });
  }

  function showCodes() {
    codeRows(WEEKS_SHOWN).then(function (rows) {
      if (!rows.length || !rows[0].now) return enter();
      var box = $('gimBox');
      box.innerHTML =
        '<div class="ico">🧑‍🏫</div>' +
        '<h1>이번 주 학생 코드</h1>' +
        '<div class="bigcode">' + pretty(rows[0].code) + '</div>' +
        '<p class="sub">' + iso(rows[0].mon) + ' ~ ' + iso(rows[0].end) + ' 까지 씁니다</p>' +
        '<div class="foldwarn" id="gimFold">교실 화면이면 <b>접어 두세요</b> · 눌러서 3개월치 보기</div>' +
        '<div class="codewrap">' + tableHTML(rows, true) + '</div>' +
        '<button id="gimGo2">열기</button>' +
        '<div class="note">학생에게는 이 8자리 숫자만 알려 주세요.<br>' +
        (info.sem ? semLine() : '교사용 암호를 알려 주면 기간 제한 없이 열립니다.') + '</div>';
      var folded = true;
      $('gimFold').onclick = function () {
        folded = !folded;
        box.querySelector('.codewrap').innerHTML = tableHTML(rows, folded);
        wireCopy(box);
        $('gimFold').innerHTML = folded
          ? '교실 화면이면 <b>접어 두세요</b> · 눌러서 3개월치 보기'
          : '3개월치를 보고 있습니다 · 눌러서 접기';
      };
      wireCopy(box);
      $('gimGo2').onclick = enter;
    }).catch(enter);
  }

  /* 잠금이 풀린 뒤에도 코드를 다시 꺼내 볼 수 있게 (배포용) */
  function panel() {
    if (!isT()) return false;
    codeRows(WEEKS_SHOWN).then(function (rows) {
      if (!rows.length || !rows[0].now) return;
      var ov = document.createElement('div');
      ov.id = 'gimPanel';
      ov.innerHTML = '<div id="gimBox">' +
        '<div class="ico">🔑</div><h1>주간 학생 코드</h1>' +
        '<div class="bigcode">' + pretty(rows[0].code) + '</div>' +
        '<p class="sub">이번 주 · ' + iso(rows[0].mon) + ' ~ ' + iso(rows[0].end) + '</p>' +
        '<div class="codewrap">' + tableHTML(rows, false) + '</div>' +
        '<button id="gimClose">닫기</button>' +
        '<div class="note">한 코드로 공업일반 · 허브 · 반도체 · NCS 가 모두 열립니다.<br>' +
        '코드는 그 주 월요일부터 7일간만 통합니다.' + (info.sem ? '<br>' + semLine() : '') + '</div></div>';
      document.body.appendChild(ov);
      wireCopy(ov);
      var close = function () { ov.remove(); };
      ov.querySelector('#gimClose').onclick = close;
      ov.onclick = function (e) { if (e.target === ov) close(); };
    });
    return true;
  }

  function enter() {
    var ov = $('gimLock'); if (ov) ov.remove();
    document.body.classList.remove('locked');
    if (onOpen) { var f = onOpen; onOpen = null; f(); }
  }

  /* 교과서 도판 — 필요할 때 한 장씩 받아서 푼다 */
  function img(el) {
    var name = el.getAttribute('data-enc');
    if (!name || !ck) return;
    if (imgCache[name]) { el.src = imgCache[name]; return; }
    fetch('enc/' + encodeURIComponent(name) + '.enc' + (build ? '?b=' + build : ''),
          { cache: 'force-cache' })
      .then(function (r) { return r.arrayBuffer(); })
      .then(unseal)
      .then(function (plain) {
        var url = URL.createObjectURL(new Blob([plain]));
        imgCache[name] = url; el.src = url;
      })
      .catch(function () {
        /* 조용히 빈 칸으로 두면 수업 중에 무슨 일인지 알 수 없다 */
        el.replaceWith(Object.assign(document.createElement('div'), {
          className: 'figfail', textContent: '도판을 열지 못했습니다 (' + name + ')'
        }));
      });
  }

  /* 방금 그린 화면 안의 도판을 모두 채운다 */
  function fill(root) {
    var els = (root || document).querySelectorAll('img[data-enc]:not([src])');
    for (var i = 0; i < els.length; i++) img(els[i]);
  }

  function say(t, c) {
    var m = $('gimMsg'); if (!m) return;
    m.innerHTML = t;
    m.style.color = c === 'bad' ? '#ff8a8a' : (c === 'ok' ? '#7ee7a0' : '#9b8fc4');
  }
  function shake() {
    var b = $('gimBox'); if (!b) return;
    b.style.animation = 'none'; void b.offsetWidth; b.style.animation = 'gimShake .3s';
  }

  var CSS = '' +
    '#gimLock{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;' +
    'background:radial-gradient(1200px 700px at 50% 0%,#241a44 0%,#120c22 60%,#0b0716 100%);padding:20px;overflow:auto}' +
    '#gimBox{width:min(440px,92vw);background:#1a1030;border:1px solid #3b2a63;border-radius:20px;' +
    'padding:34px 30px;box-shadow:0 24px 70px rgba(0,0,0,.55);text-align:center;margin:auto}' +
    '#gimBox .ico{font-size:44px;line-height:1}' +
    '#gimBox h1{margin:12px 0 4px;font-size:23px;color:#efe9ff;font-weight:800;letter-spacing:-.3px}' +
    '#gimBox p{margin:0 0 20px;font-size:14px;color:#9b8fc4;line-height:1.6}' +
    '#gimBox p.sub{margin:6px 0 18px}' +
    '#gimPw{width:100%;box-sizing:border-box;padding:14px 16px;font-size:17px;text-align:center;' +
    'letter-spacing:2px;border-radius:12px;border:1px solid #4a3878;background:#120c22;color:#efe9ff;outline:none}' +
    '#gimPw::placeholder{color:#5d5285;letter-spacing:0;font-size:13.5px}' +
    '#gimPw:focus{border-color:#8a6dff;box-shadow:0 0 0 3px rgba(138,109,255,.22)}' +
    '#gimGo,#gimGo2{width:100%;margin-top:12px;padding:14px;font-size:16px;font-weight:800;border:0;border-radius:12px;' +
    'background:linear-gradient(135deg,#8a6dff,#5b3fd6);color:#fff;cursor:pointer}' +
    '#gimGo:active,#gimGo2:active{transform:translateY(1px)}' +
    '#gimMsg{margin-top:14px;font-size:13.5px;min-height:19px;color:#9b8fc4;line-height:1.5}' +
    '#gimBox .note{margin-top:18px;padding-top:16px;border-top:1px solid #2e2150;font-size:12px;color:#7a6ea0;line-height:1.6}' +
    '#gimBox .bigcode{margin:10px 0 0;font-size:40px;font-weight:900;letter-spacing:4px;color:#ffd76a;' +
    'font-variant-numeric:tabular-nums}' +
    '#gimBox table.codes{width:100%;border-collapse:collapse;margin:6px 0 4px;font-size:13px}' +
    '#gimBox table.codes td{padding:6px 8px;border-top:1px solid #2e2150;color:#9b8fc4;text-align:left}' +
    '#gimBox table.codes td.c{text-align:right;color:#cfc4f0;font-weight:700;font-variant-numeric:tabular-nums}' +
    '#gimBox table.codes tr.now td{color:#ffd76a}' +
    '#gimBox table.codes tr.fold td.c{color:#5d5285;letter-spacing:1px}' +
    '#gimBox .codewrap{max-height:38vh;overflow:auto;margin:4px 0 2px}' +
    '#gimBox .foldwarn{margin:12px 0 4px;font-size:12.5px;color:#9b8fc4;cursor:pointer;' +
      'background:#241a44;border:1px solid #3b2a63;border-radius:10px;padding:8px 10px}' +
    '#gimBox button.cp{background:#2e2150;border:1px solid #4a3878;color:#cfc4f0;border-radius:8px;' +
      'padding:3px 8px;font-size:11.5px;cursor:pointer;font-family:inherit}' +
    '#gimBox button.cp:hover{background:#3b2a63}' +
    '#gimPanel{position:fixed;inset:0;z-index:99998;display:flex;align-items:center;justify-content:center;' +
      'background:rgba(9,6,20,.86);padding:20px;overflow:auto}' +
    '@keyframes gimShake{0%,100%{transform:translateX(0)}25%{transform:translateX(-7px)}75%{transform:translateX(7px)}}' +
    'body.locked{overflow:hidden}';

  var HTML = '' +
    '<div id="gimLock"><div id="gimBox">' +
    '<div class="ico">🔒</div>' +
    '<h1>공업 일반 마스터</h1>' +
    '<p>수업용 자료입니다.<br>선생님께 받은 이번 주 코드를 넣어 주세요.</p>' +
    '<input id="gimPw" type="password" inputmode="text" autocomplete="current-password" placeholder="8자 · 이번 주 코드 또는 이름번호" aria-label="암호">' +
    '<button id="gimGo">열기</button>' +
    '<div id="gimMsg"></div>' +
    '<div class="note">학생 코드는 그 주 월요일부터 7일간 씁니다.<br>' +
    '한 번 열면 이 기기에서는 다음부터 바로 들어갑니다.</div>' +
    '</div></div>';

  /* cb = 암호가 풀린 뒤 실행할 앱 시작 함수 */
  function mount(cb) {
    onOpen = cb;
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    document.body.insertAdjacentHTML('beforeend', HTML);
    document.body.classList.add('locked');
    $('gimGo').onclick = function () { open($('gimPw').value.replace(/\s+/g, '')); };
    $('gimPw').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('gimGo').click(); });

    /* 이 도구에서 쓰던 것 → 공용 것 순서로 조용히 시도한다.
       교사용으로 자동 해제될 때는 코드 화면을 띄우지 않고 바로 들어간다
       (수업 중에 매번 코드표가 뜨면 방해가 된다). */
    var tries = [];
    try {
      [LS_OWN, LS_SHARED, LS_SEM].forEach(function (k) { var v = localStorage.getItem(k); if (v && tries.indexOf(v) < 0) tries.push(v); });
    } catch (e) {}
    (function next(i) {
      if (i >= tries.length) { $('gimPw').focus(); return; }
      open(tries[i], true).then(function (ok) { if (!ok) next(i + 1); });
    })(0);
  }

  function forget() {
    try { localStorage.removeItem(LS_OWN); localStorage.removeItem(LS_SHARED); localStorage.removeItem(LS_SEM); } catch (e) {}
    location.reload();
  }

  /* 교사용으로 열려 있을 때 그 주 코드를 다시 보고 싶을 때 쓴다 */
  /* 이번 주 코드와 기간. 교사용으로 열었을 때만 값을 준다 —
     학생 코드로 들어온 사람에게 다음 주 코드까지 보여 주면 안 되기 때문이다. */
  function codes() {
    if (!isT()) return Promise.resolve(null);
    var mon = monday(new Date());
    return codeAt(mon).then(function (c) {
      if (!c) return null;
      return { code: pretty(c), raw: c, from: iso(mon), to: iso(addDays(mon, 7)), sem: info.sem || '' };
    });
  }

  return { mount: mount, open: open, img: img, fill: fill, forget: forget, codes: codes, panel: panel,
           role: function () { return info && info.role; } };
})();
