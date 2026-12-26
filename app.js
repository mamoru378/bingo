'use strict';
(function () {
  var L = window.BingoLogic;
  var VERSION = '2';          // sw.js の VERSION と同じ数字にする
  var PEOPLE = 35;            // 参加者数
  var TIMER_MS = 15 * 60000;  // タイマーの長さ
  var LOCK_MS = 1000;         // 抽選ボタンを無効にする時間
  var KEY = 'bingo-lottery-state';
  var $ = function (id) { return document.getElementById(id); };

  /* ========== 状態 ========== */
  function freshTimer() { return { running: false, endAt: 0, left: TIMER_MS }; }
  function freshState() {
    return { rev: 0, draws: [], perDraw: 2, bingo: 0, sound: false, timer: freshTimer(), before: null };
  }
  var state = freshState();

  function clean(s) { // 読み込んだデータの点検。使えなければ null
    if (!s || typeof s !== 'object' || !L.validDraws(s.draws)) return null;
    var f = freshState(), t = s.timer || {};
    f.rev = Number.isFinite(s.rev) ? s.rev : 0;
    f.draws = s.draws;
    if ([1, 2, 3].indexOf(s.perDraw) >= 0) f.perDraw = s.perDraw;
    if (Number.isInteger(s.bingo)) f.bingo = Math.min(PEOPLE, Math.max(0, s.bingo));
    f.sound = s.sound === true;
    if (Number.isFinite(t.left)) f.timer.left = Math.min(TIMER_MS, Math.max(0, t.left));
    if (t.running === true && Number.isFinite(t.endAt)) { f.timer.running = true; f.timer.endAt = t.endAt; }
    if (s.before && !f.draws.length) { // リセットを取り消すための控え
      var b = clean({ draws: s.before.draws, bingo: s.before.bingo, timer: s.before.timer });
      if (b) f.before = { draws: b.draws, bingo: b.bingo, timer: b.timer };
    }
    return f;
  }

  /* ========== 保存(2か所に保存し、開いたときに新しいほうを使う) ==========
     localStorage: すぐ書けるが、直後の電池切れでは端末に残らないことがある
     IndexedDB   : 端末への書き込み完了まで指定できる(durability: strict) */
  var db = null;
  function readLocal() {
    try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch (e) { return null; }
  }
  function openDb() {
    return new Promise(function (ok) {
      try {
        var r = indexedDB.open(KEY, 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('s'); };
        r.onsuccess = function () { db = r.result; ok(); };
        r.onerror = function () { ok(); };
      } catch (e) { ok(); }
    });
  }
  function readDb() {
    return new Promise(function (ok) {
      if (!db) return ok(null);
      try {
        var r = db.transaction('s').objectStore('s').get('state');
        r.onsuccess = function () { ok(clean(r.result)); };
        r.onerror = function () { ok(null); };
      } catch (e) { ok(null); }
    });
  }
  function save() {
    state.rev++;
    var localOk = true;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { localOk = false; }
    var warn = function () {
      if (!localOk) toast('記録を保存できません。プライベートブラウズでないか、空き容量を確認してください。', 8000);
    };
    writeDb(warn);
  }
  function writeDb(onFail) {
    try {
      if (!db) throw 0;
      var tx = db.transaction('s', 'readwrite', { durability: 'strict' });
      tx.objectStore('s').put(JSON.parse(JSON.stringify(state)), 'state');
      tx.onabort = onFail;
    } catch (e) { onFail(); }
  }
  function adopt(s) { // 別の画面や保存先に、より新しい記録があれば取り込む
    if (s && s.rev > state.rev) { state = s; renderAll(true); return true; }
    return false;
  }

  /* ========== 抽選 ========== */
  var ready = false, lockedUntil = 0, lockTimer = 0;
  function lock(ms) {
    lockedUntil = Math.max(lockedUntil, performance.now() + ms);
    clearTimeout(lockTimer);
    lockTimer = setTimeout(renderDraw, lockedUntil - performance.now() + 5);
    renderDraw();
  }
  function draw() {
    if (!ready || performance.now() < lockedUntil) return;
    adopt(readLocal());
    var got = L.pick(state.draws, state.perDraw);
    if (!got.length) { renderDraw(); return; }
    state.draws.push(got);
    state.before = null; // 次の抽選をしたら、リセットは取り消せなくなる
    save(); // 表示より先に保存する
    lock(LOCK_MS);
    renderGame(false);
    beep('draw');
  }

  /* ========== 表示 ========== */
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function chips(nums) {
    var c = el('div', 'chips n' + nums.length);
    nums.forEach(function (n) { c.append(el('span', 'c' + L.letterOf(n), L.label(n))); });
    return c;
  }

  var cells = [];
  L.LETTERS.forEach(function (letter, r) {
    $('table').append(el('div', 'lt c' + letter, letter));
    for (var i = 1; i <= 15; i++) {
      var n = r * 15 + i;
      cells[n] = el('div', 'num c' + letter, n);
      cells[n].dataset.n = n;
      $('table').append(cells[n]);
    }
  });

  function renderGame(still) {
    var draws = state.draws, now = draws[draws.length - 1] || [];
    var stage = $('stage');
    stage.classList.toggle('still', !!still);
    stage.replaceChildren();
    if (now.length) {
      now.forEach(function (n) {
        var t = el('div', 'tile c' + L.letterOf(n));
        t.append(el('i', '', L.letterOf(n) + '-'), String(n));
        stage.append(t);
      });
    } else {
      var w = el('div', 'welcome');
      w.append('「抽選」を押すと', el('br'), '数字が出ます');
      if (state.before) {
        var back = el('button', 'restore', 'リセットを取り消す');
        back.type = 'button';
        back.onclick = undoReset;
        w.append(el('br'), back);
      }
      stage.append(w);
    }

    $('hist').replaceChildren.apply($('hist'), [1, 2, 3].map(function (back) {
      var box = el('div');
      box.append(el('small', '', back + '回前'), chips(draws[draws.length - 1 - back] || []));
      return box;
    }));

    var out = new Set(L.flatten(draws));
    for (var n = 1; n <= L.MAX; n++) {
      cells[n].classList.toggle('on', out.has(n));
      cells[n].classList.toggle('new', now.indexOf(n) >= 0);
    }
    $('sRounds').textContent = draws.length;
    $('sOut').textContent = out.size;
    $('sRest').textContent = L.MAX - out.size;
    fit();
    renderDraw();
    renderTimer();
  }

  function renderDraw() {
    var rest = L.MAX - L.flatten(state.draws).length, b = $('draw');
    b.disabled = !ready || rest === 0 || performance.now() < lockedUntil;
    b.classList.toggle('done', rest === 0);
    b.textContent = rest === 0 ? '75個すべて出ました' : '抽選';
    $('reset').disabled = !ready;
    $('seg').querySelectorAll('button').forEach(function (x) {
      x.setAttribute('aria-pressed', String(+x.dataset.n === state.perDraw));
    });
  }

  /* 数字を枠いっぱいの大きさにする */
  var ctx = document.createElement('canvas').getContext('2d');
  function fit() {
    var stage = $('stage'), k = stage.querySelectorAll('.tile').length;
    var c = cells[1].getBoundingClientRect();
    if (c.width) $('table').style.setProperty('--cell', Math.min(c.width / 1.42, c.height * 0.8).toFixed(1) + 'px');
    if (!k) { stage.style.gridTemplateColumns = stage.style.gridTemplateRows = ''; return; }
    var fam = getComputedStyle(document.documentElement).fontFamily;
    ctx.font = '800 100px ' + fam;
    var chipRatio = ctx.measureText('G-00').width / 100;
    document.querySelectorAll('#hist .chips').forEach(function (box) {
      var one = (box.clientWidth - 4 * (box.childElementCount - 1)) / box.childElementCount;
      box.style.setProperty('--chip', Math.min(one * 0.96 / chipRatio, box.clientHeight * 0.8).toFixed(1) + 'px');
    });
    ctx.font = '900 100px ' + fam;
    var ratio = (ctx.measureText('G-').width * 0.62 + ctx.measureText('00').width) / 100;
    var W = stage.clientWidth - 12, H = stage.clientHeight - 12;
    var size = function (cols, rows) {
      return Math.min((W - 6 * (cols - 1)) / cols * 0.94 / ratio, (H - 6 * (rows - 1)) / rows * 1.08);
    };
    var side = size(k, 1), stack = size(1, k), across = side > stack;
    stage.style.gridTemplateColumns = 'repeat(' + (across ? k : 1) + ', minmax(0, 1fr))';
    stage.style.gridTemplateRows = 'repeat(' + (across ? 1 : k) + ', minmax(0, 1fr))';
    stage.style.setProperty('--fs', Math.max(20, Math.floor(Math.max(side, stack))) + 'px');
  }
  if (window.ResizeObserver) new ResizeObserver(fit).observe($('stage'));
  window.addEventListener('resize', fit);

  function renderMenu() {
    $('bCount').textContent = state.bingo + '/' + PEOPLE + '人';
    $('bMinus').disabled = state.bingo <= 0;
    $('bPlus').disabled = state.bingo >= PEOPLE;
    $('undo').disabled = $('openLog').disabled = !state.draws.length;
    $('sound').setAttribute('aria-pressed', String(state.sound));
    $('soundState').textContent = state.sound ? 'オン' : 'オフ';
  }
  function renderAll(still) { renderGame(still); renderMenu(); }

  var toastTimer = 0;
  function toast(text, ms) {
    $('toast').textContent = text;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { $('toast').hidden = true; }, ms || 3000);
  }

  /* ========== タイマー ========== */
  function leftMs() {
    var t = state.timer;
    return t.running ? Math.min(TIMER_MS, Math.max(0, t.endAt - Date.now())) : t.left;
  }
  function renderTimer() {
    var left = leftMs(), t = state.timer;
    if (t.running && left <= 0) {
      state.timer = t = { running: false, endAt: 0, left: 0 };
      save();
      beep('end');
      toast('15分たちました', 5000);
    }
    var s = Math.ceil(left / 1000);
    $('time').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    $('time').classList.toggle('low', s <= 180);
    var pace = L.paceSeconds(left, L.MAX - L.flatten(state.draws).length, state.perDraw);
    $('pace').textContent = pace === null ? 'すべて出ました' : left <= 0 ? '時間終了' : '1回あたり約' + pace + '秒';
    $('timerToggle').hidden = left <= 0;
    $('timerToggle').textContent = t.running ? '一時停止' : left < TIMER_MS ? '再開' : '開始';
    $('timerReset').hidden = t.running || left >= TIMER_MS;
  }
  $('timerToggle').onclick = function () {
    var left = leftMs();
    state.timer = state.timer.running
      ? { running: false, endAt: 0, left: left }
      : { running: true, endAt: Date.now() + left, left: left };
    save(); renderTimer();
  };
  $('timerReset').onclick = function () { state.timer = freshTimer(); save(); renderTimer(); };
  setInterval(function () { if (state.timer.running) renderTimer(); }, 250);

  /* ========== 効果音(音声ファイルなし) ========== */
  var audio = null;
  function wakeAudio() {
    if (!state.sound) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state !== 'running') audio.resume();
    } catch (e) { audio = null; }
  }
  function beep(kind) {
    if (!state.sound) return;
    wakeAudio();
    if (!audio) return;
    (kind === 'end' ? [880, 660, 880, 660] : [784, 1175]).forEach(function (f, i) {
      var t = audio.currentTime + i * (kind === 'end' ? 0.25 : 0.09);
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      o.connect(g).connect(audio.destination);
      o.start(t); o.stop(t + 0.26);
    });
  }

  /* ========== メニュー ========== */
  document.querySelectorAll('dialog').forEach(function (d) {
    d.addEventListener('close', function () { lock(600); }); // 「とじる」の二度押しで抽選されるのを防ぐ
    d.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = function () { d.close(); }; });
  });
  $('menuBtn').onclick = function () { renderMenu(); $('menu').showModal(); };
  $('draw').onclick = draw;
  $('seg').onclick = function (e) {
    var n = +e.target.dataset.n;
    if (n) { state.perDraw = n; save(); renderDraw(); renderTimer(); }
  };
  function addBingo(d) {
    state.bingo = Math.min(PEOPLE, Math.max(0, state.bingo + d));
    save(); renderMenu();
  }
  $('bPlus').onclick = function () { addBingo(1); };
  $('bMinus').onclick = function () { addBingo(-1); };
  $('sound').onclick = function () { state.sound = !state.sound; save(); renderMenu(); beep('draw'); };
  function openWake() { $('wake').showModal(); $('wake').scrollTop = 0; }
  $('openWake').onclick = openWake;
  $('openLog').onclick = function () {
    $('logList').replaceChildren.apply($('logList'), state.draws.map(function (d, i) {
      var li = el('li');
      li.append(el('span', '', (i + 1) + '回目'), chips(d));
      return li;
    }));
    $('log').showModal();
    $('logList').scrollTop = $('logList').scrollHeight;
  };

  /* 確認画面。二度押しで進まないよう、少しの間「はい」側を押せなくする */
  function ask(title, text, yes, no, onYes) {
    $('askTitle').textContent = title;
    $('askText').textContent = text;
    $('askYes').textContent = yes;
    $('askNo').textContent = no;
    $('askYes').disabled = true;
    setTimeout(function () { $('askYes').disabled = false; }, 400);
    $('askNo').onclick = function () { $('ask').close(); };
    $('askYes').onclick = function () { $('ask').close(); onYes(); };
    $('ask').showModal();
    $('askNo').focus();
  }
  $('undo').onclick = function () {
    var i = state.draws.length, last = state.draws[i - 1];
    if (!last) return;
    ask('1つ戻しますか？', i + '回目の ' + last.map(L.label).join('、') + ' を取り消します。', '取り消す', 'やめる', function () {
      state.draws.pop();
      save(); renderAll(true);
      $('menu').close();
      toast(i + '回目を取り消しました');
    });
  };

  /* ========== リセット ========== */
  function resetAll() {
    var t = state.timer, used = state.draws.length || state.bingo || t.running || t.left < TIMER_MS;
    // 続けて2回リセットしても、最初に消した記録の控えを残す
    if (used && !(state.before && !state.draws.length)) {
      state.before = { draws: state.draws, bingo: state.bingo, timer: { running: t.running, endAt: t.endAt, left: leftMs() } };
    }
    state.draws = []; state.bingo = 0; state.timer = freshTimer();
    picked = []; renderCheck();
    state.rev += 1000; // 端末に残る古い記録が、後から読み込まれて復活するのを防ぐ
    save(); renderAll(true);
    toast('最初の状態に戻しました');
  }
  function undoReset() {
    var b = state.before;
    if (!b || state.draws.length) return;
    state.draws = b.draws; state.bingo = b.bingo; state.before = null;
    state.timer = { running: b.timer.running, endAt: Date.now() + b.timer.left, left: b.timer.left };
    save(); renderAll(true);
    toast('リセットを取り消しました');
  }
  $('reset').onclick = function () {
    ask('最初からやり直しますか？', '出た数字、ビンゴの人数、タイマーが最初に戻ります。\n次の抽選をするまでは取り消せます。', 'リセットする', 'キャンセル', resetAll);
  };

  /* ========== 当選確認 ========== */
  var picked = [];
  L.LETTERS.forEach(function (letter, c) {
    for (var r = 0; r <= 15; r++) {
      var n = c * 15 + r;
      var x = r ? el('button', '', n) : el('div', 'h c' + letter, letter);
      if (r) { x.type = 'button'; x.dataset.n = n; }
      x.style.setProperty('--col', c + 1);
      x.style.setProperty('--row', r + 1);
      $('checkGrid').append(x);
    }
  });
  function renderCheck() {
    var out = new Set(L.flatten(state.draws)), box = $('checkResult'), last = picked[picked.length - 1];
    $('checkGrid').querySelectorAll('button').forEach(function (b) {
      var n = +b.dataset.n, on = picked.indexOf(n) >= 0;
      b.className = on ? (out.has(n) ? 'yes' : 'no') + (n === last ? ' last' : '') : '';
    });
    if (!last) {
      box.className = 'cresult';
      box.textContent = '申告された数字をタップしてください(中央のFREEは確認不要)';
      return;
    }
    var hit = out.has(last), good = picked.filter(function (n) { return out.has(n); }).length;
    var when = state.draws.findIndex(function (d) { return d.indexOf(last) >= 0; }) + 1;
    box.className = 'cresult ' + (hit ? 'yes' : 'no');
    box.replaceChildren(
      el('strong', '', (hit ? '○ ' : '× ') + L.label(last) + (hit ? ' 出ています' : ' 出ていません')),
      el('span', '', (hit ? when + '回目 ／ ' : '') + picked.length + '個中' + good + '個が出ています')
    );
  }
  $('checkGrid').onclick = function (e) {
    var n = +e.target.dataset.n;
    if (!n) return;
    picked = picked.filter(function (x) { return x !== n; }).concat(n);
    renderCheck();
  };
  $('checkClear').onclick = function () { picked = []; renderCheck(); };
  $('openCheck').onclick = function () { picked = []; renderCheck(); $('check').showModal(); };

  /* ========== 画面を消さない ========== */
  var sentinel = null, wakeBusy = false, wakeWarned = false;
  // iOS 18.3以前は、ホーム画面から開いたときに画面ロック防止が効かない不具合がある。
  // 18.4で同時に入った機能の有無で見分ける。
  var oldIosApp = navigator.standalone === true && !('cookieStore' in window);
  var wakeOk = 'wakeLock' in navigator && !oldIosApp;
  function showWake(text, ok) { $('wakeState').textContent = text; $('wakeState').className = ok ? 'ok' : 'ng'; }
  function keepAwake(byTap) {
    if (!('wakeLock' in navigator) || sentinel || wakeBusy || document.visibilityState !== 'visible') return;
    wakeBusy = true;
    navigator.wakeLock.request('screen').then(function (s) {
      sentinel = s;
      if (wakeOk) showWake('消えません', true);
      s.addEventListener('release', function () { sentinel = null; if (wakeOk) showWake('消えることがあります', false); });
    }).catch(function () {
      if (!wakeOk) return;
      showWake('消えることがあります', false);
      if (byTap && !wakeWarned) { wakeWarned = true; toast('画面が自動で消えることがあります。メニューの「画面が消えてしまうときは」を見てください。', 6000); }
    }).then(function () { wakeBusy = false; });
  }
  document.addEventListener('click', function () { wakeAudio(); keepAwake(true); }, true);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') return;
    adopt(readLocal());
    renderTimer(); renderDraw(); keepAwake(false);
  });
  window.addEventListener('storage', function (e) { if (e.key === KEY) adopt(readLocal()); });

  /* ========== オフラインの準備 ========== */
  function showOff(text, ok) { $('offState').textContent = text; $('offState').className = ok ? 'ok' : 'ng'; }
  function setupOffline() {
    if (!('serviceWorker' in navigator)) { showOff('この開き方では使えません', false); return; }
    var first = !navigator.serviceWorker.controller;
    showOff('準備中…', false);
    navigator.serviceWorker.register('sw.js').catch(function () {
      if (first) showOff('まだです(ネットにつないで開き直す)', false);
    });
    navigator.serviceWorker.ready.then(function () {
      return Promise.all(['index.html', 'style.css', 'logic.js', 'app.js'].map(function (f) { return caches.match(f); }));
    }).then(function (r) {
      var ok = r.every(Boolean);
      showOff(ok ? '完了' : 'まだです(ネットにつないで開き直す)', ok);
      if (ok && first) toast('オフラインの準備ができました');
    });
  }

  /* ========== 起動 ========== */
  $('version').textContent = 'Ver.' + VERSION;
  state = readLocal() || state;
  renderAll(true);
  var timeout = new Promise(function (ok) { setTimeout(ok, 1500); });
  var fromDb = openDb().then(readDb).then(function (s) {
    // 操作の直後に閉じると、こちらだけ書き込みが間に合わないことがある。古ければ今の記録にそろえる
    if (!adopt(s) && (!s || s.rev < state.rev)) writeDb(function () {});
  });
  Promise.race([fromDb, timeout]).then(function () {
    ready = true;
    renderAll(true);
    if (!wakeOk) {
      showWake('設定が必要です', false);
      var seen = false;
      try { seen = localStorage.getItem(KEY + '-wake'); localStorage.setItem(KEY + '-wake', '1'); } catch (e) { /* 案内を毎回出すだけ */ }
      if (!seen) openWake();
    }
  });
  keepAwake(false);
  setupOffline();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
})();
