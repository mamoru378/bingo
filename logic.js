/* 抽選の計算だけをまとめたファイル(画面・保存とは独立。検証用プログラムからも同じものを使う) */
(function (root) {
  'use strict';
  var MAX = 75;
  var LETTERS = ['B', 'I', 'N', 'G', 'O'];

  function letterOf(n) { return LETTERS[Math.floor((n - 1) / 15)]; }
  function label(n) { return letterOf(n) + '-' + n; }

  /* 0以上max未満の偏りのない乱数 */
  function randomInt(max) {
    var limit = Math.floor(4294967296 / max) * max;
    var buf = new Uint32Array(1);
    do { root.crypto.getRandomValues(buf); } while (buf[0] >= limit);
    return buf[0] % max;
  }

  function flatten(draws) { return [].concat.apply([], draws); }

  function remaining(draws) {
    var used = new Set(flatten(draws));
    var rest = [];
    for (var n = 1; n <= MAX; n++) if (!used.has(n)) rest.push(n);
    return rest;
  }

  /* まだ出ていない数字から count 個(足りなければ残り全部)を選ぶ */
  function pick(draws, count) {
    var rest = remaining(draws);
    var out = [];
    while (out.length < count && rest.length) {
      out.push(rest.splice(randomInt(rest.length), 1)[0]);
    }
    return out;
  }

  /* 1回あたりの目安秒数。残りの数字がなければ null */
  function paceSeconds(remainMs, restCount, perDraw) {
    var rounds = Math.ceil(restCount / perDraw);
    return rounds > 0 ? Math.floor(remainMs / 1000 / rounds) : null;
  }

  /* 保存データの点検:1〜75の整数・重複なし・1回1〜3個でなければ無効 */
  function validDraws(draws) {
    if (!Array.isArray(draws)) return false;
    var seen = new Set();
    return draws.every(function (d) {
      return Array.isArray(d) && d.length >= 1 && d.length <= 3 && d.every(function (n) {
        if (!Number.isInteger(n) || n < 1 || n > MAX || seen.has(n)) return false;
        seen.add(n);
        return true;
      });
    });
  }

  root.BingoLogic = {
    MAX: MAX, LETTERS: LETTERS, letterOf: letterOf, label: label, flatten: flatten,
    remaining: remaining, pick: pick, paceSeconds: paceSeconds, validDraws: validDraws
  };
})(typeof self !== 'undefined' ? self : globalThis);
