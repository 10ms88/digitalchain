// «Цифровая цепочка» — игровая логика Telegram Mini App.
// Правила те же, что в основной версии (../index.html); платформенные вещи — в platform.js.
(function () {
'use strict';

const P = window.Platform;

// ═══════════════════════════════════════════════════════════════════
//  ХРАНИЛИЩЕ
// ═══════════════════════════════════════════════════════════════════

const KEY = {
  high: 'dc_highScore',
  sound: 'dc_soundOn',
  tutorial: 'dc_tutorialDone',
  daily: 'dc_dailyDone',
  mode: 'dc_mode',
  state: 'dc_tg_state',
  pending: 'dc_pending_scores',
  bonus: 'dc_bonus_shuffles',
  hints: 'dc_hint_credits',
  solutions: 'dc_solution_credits',
};

function load(key, def) {
  try { const v = localStorage.getItem(key); return v === null ? def : v; }
  catch (e) { return def; }
}
function save(key, val) {
  try { localStorage.setItem(key, String(val)); } catch (e) { /* ignore */ }
}
/** Сохраняет локально и в облако Telegram (рекорд, настройки). */
function saveSynced(key, val) {
  save(key, val);
  P.cloudSet(key, val);
}

// ═══════════════════════════════════════════════════════════════════
//  ЗВУК
// ═══════════════════════════════════════════════════════════════════

let audioCtx = null;
function beep(freq, dur, type) {
  if (!soundOn) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type || 'sine';
    o.frequency.value = freq;
    o.connect(g); g.connect(audioCtx.destination);
    const t = audioCtx.currentTime;
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.start(t); o.stop(t + dur);
  } catch (e) { /* ignore */ }
}

function fx(kind) {
  P.haptic(kind);
  switch (kind) {
    case 'match':
      beep(660, 0.12, 'triangle');
      setTimeout(function () { beep(880, 0.12, 'triangle'); }, 60);
      break;
    case 'error': beep(180, 0.2, 'sawtooth'); break;
    case 'add': beep(440, 0.1, 'triangle'); break;
    case 'win':
      beep(523, 0.15, 'triangle');
      setTimeout(function () { beep(659, 0.15, 'triangle'); }, 120);
      setTimeout(function () { beep(784, 0.2, 'triangle'); }, 240);
      break;
    case 'lose':
      beep(300, 0.3, 'sawtooth');
      setTimeout(function () { beep(200, 0.4, 'sawtooth'); }, 150);
      break;
  }
}

// ═══════════════════════════════════════════════════════════════════
//  КОНСТАНТЫ И СОСТОЯНИЕ
// ═══════════════════════════════════════════════════════════════════

const NUMBER_POOL = [1,2,3,4,5,6,7,8,9,1,11,12,13,14,15,16,17,18,19];
const COLS = 10;
const MAX_CELLS = 1000; // технический предел поля: «Добавить» удваивает оставшиеся цифры
const AD_REWARD = 3;
const HUES = [0, 30, 55, 120, 170, 210, 240, 300, 330, 15];

let cells = [];          // { digit, groupId, origValue } | null
let moveLog = [];
let leaderSteps = null;    // ходы лидера дня (без 'x'), если игрок проходит по ним
let leaderIdx = 0;          // запись ходов: p<a>,<b> | a | s<seed> | x
let selPos = null;
let iteration = 1;
let moves = 0;
let seconds = 0;
let score = 0;
let combo = 0;
let shufflePoints = 0;        // 🔀 этой партии (реклама)
let bonusShuffles = parseInt(load(KEY.bonus, '0'), 10) || 0; // купленные 🔀, не сгорают
function totalShuffles() { return shufflePoints + bonusShuffles; }
let hintCredits = parseInt(load(KEY.hints, '0'), 10) || 0;         // купленные 💡
let solutionCredits = parseInt(load(KEY.solutions, '0'), 10) || 0; // купленные 🧭
let guided = false; // в этой партии включено «Решение партии»
let uid = 0;
let active = true;
let animating = false;
let dailyMode = false;
let dailyKey = '';
let justAdded = new Set();
let gameId = newGid();
function newGid() { return 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

let highScore = parseInt(load(KEY.high, '0'), 10) || 0;
let soundOn = load(KEY.sound, '1') === '1';
let gameMode = load(KEY.mode, 'normal');
if (['normal', 'hints', 'premium'].indexOf(gameMode) < 0) gameMode = 'normal';

let timerInterval = null;
let toastTimer = null;

// Иконки (stroke, 24×24) — вставляются в элементы с data-icon
const ICON_PATHS = {
  calendar: '<rect x="3" y="4.5" width="18" height="16" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2.2-2.5 3.9"/><path d="M12 17.2h.01"/>',
  restart: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4v4.5H8"/>',
  sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18.3 6.3a8 8 0 0 1 0 11.4"/>',
  mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  hintsOff: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.9V16h5v-.2c0-.8.4-1.5 1-1.9A6 6 0 0 0 12 3z"/>',
  hints: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.9V16h5v-.2c0-.8.4-1.5 1-1.9A6 6 0 0 0 12 3z" fill="currentColor" fill-opacity=".25"/>',
  premium: '<path d="M12 3l2.2 5.2L20 9l-4.3 3.9L17 19l-5-3-5 3 1.3-6.1L4 9l5.8-.8z" fill="currentColor" fill-opacity=".3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  shuffle: '<path d="M3 6h3.5c2 0 3.2.9 4.3 2.6l2.4 3.8c1.1 1.7 2.3 2.6 4.3 2.6H21"/><path d="M3 18h3.5c1.6 0 2.7-.6 3.6-1.7M14 7.7c.9-1.1 2-1.7 3.5-1.7H21"/><path d="M18.5 3.5L21 6l-2.5 2.5M18.5 12.5L21 15l-2.5 2.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9.2v5.6l4.6-2.8z" fill="currentColor"/>',
  hint: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.9V16h5v-.2c0-.8.4-1.5 1-1.9A6 6 0 0 0 12 3z" fill="currentColor" fill-opacity=".35"/><path d="M12 6.5v3l1.8 1.2"/>',
  star: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z" fill="currentColor" fill-opacity=".3"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4"/><path d="M12 13v4M8.5 20.5h7M10 17h4v3.5h-4z"/>',
};
function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (ICON_PATHS[name] || '') + '</svg>';
}
function setIcon(el, name) { el.innerHTML = icon(name); }
document.querySelectorAll('[data-icon]').forEach(function (el) {
  el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
});

const $ = function (id) { return document.getElementById(id); };
const $grid = $('grid');
const $msg = $('message');
const $status = $('statusBar');
const $noMoves = $('noMovesBanner');
const $overlay = $('iteration-overlay');
const $toast = $('toast');
const $addBtn = $('addBtn');
const $shuffleBtn = $('shuffleBtn');
const $adBtn = $('adBtn');
const $modeBtn = $('modeBtn');
const $soundBtn = $('soundBtn');
const $dailyBtn = $('dailyBtn');
const $dailyBadge = $('dailyBadge');

// ═══════════════════════════════════════════════════════════════════
//  ПРАВИЛА
// ═══════════════════════════════════════════════════════════════════

function isFilled(p) { return p < cells.length && cells[p] !== null; }

/** Соседство: между клетками нет цифр — по строке, по столбцу
 *  или через перенос строки (конец строки N → начало строки N+1). */
function areAdjacent(pA, pB) {
  if (pA === pB) return false;
  const aR = Math.floor(pA / COLS), aC = pA % COLS;
  const bR = Math.floor(pB / COLS), bC = pB % COLS;

  if (aR === bR) {
    for (let c = Math.min(aC, bC) + 1; c < Math.max(aC, bC); c++) {
      if (isFilled(aR * COLS + c)) return false;
    }
    return true;
  }
  if (aC === bC) {
    for (let r = Math.min(aR, bR) + 1; r < Math.max(aR, bR); r++) {
      if (isFilled(r * COLS + aC)) return false;
    }
    return true;
  }
  // Через перенос: всё между позициями в порядке чтения должно быть пустым
  const lo = Math.min(pA, pB), hi = Math.max(pA, pB);
  for (let p = lo + 1; p < hi; p++) {
    if (isFilled(p)) return false;
  }
  return true;
}

function digitsMatch(a, b) { return a === b || a + b === 10; }

function findAllPairs(limit) {
  const pairs = [];
  for (let p = 0; p < cells.length; p++) {
    if (cells[p] === null) continue;
    for (let q = p + 1; q < cells.length; q++) {
      if (cells[q] === null || !areAdjacent(p, q)) continue;
      if (digitsMatch(cells[p].digit, cells[q].digit)) {
        pairs.push({ dA: cells[p].digit, dB: cells[q].digit });
        if (limit && pairs.length >= limit) return pairs;
      }
    }
  }
  return pairs;
}

function hasMoves() { return findAllPairs(1).length > 0; }

function partnersOf(pos) {
  if (!isFilled(pos)) return [];
  const out = [];
  for (let q = 0; q < cells.length; q++) {
    if (q === pos || cells[q] === null || !areAdjacent(pos, q)) continue;
    if (digitsMatch(cells[pos].digit, cells[q].digit)) out.push(q);
  }
  return out;
}

function countNonEmpty() {
  let n = 0;
  for (const c of cells) if (c !== null) n++;
  return n;
}

// ═══════════════════════════════════════════════════════════════════
//  ПОСТРОЕНИЕ ПОЛЯ
// ═══════════════════════════════════════════════════════════════════

function numberToCells(v) {
  const gid = uid++;
  return String(v).split('').map(function (ch) {
    return { digit: +ch, groupId: gid, origValue: v };
  });
}

function shuffleArray(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function todayKey() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}
function seededShuffle(arr, seed) {
  const a = arr.slice();
  let s = (seed >>> 0) || 1;
  for (let i = a.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

/** «Добавить»: дописать копии всех оставшихся цифр (в порядке чтения) сразу за последней цифрой. */
function addRemaining() {
  const copies = [];
  for (const c of cells) if (c !== null) copies.push({ digit: c.digit, groupId: uid++, origValue: c.digit });
  // копии идут сразу за последней цифрой — пустые клетки в конце поля заполняются
  while (cells.length && cells[cells.length - 1] === null) cells.pop();
  const start = cells.length;
  for (const c of copies) cells.push(c);
  justAdded = new Set();
  for (let p = start; p < cells.length; p++) justAdded.add(p);
  return copies.length;
}

/** Генератор для перемешивания (mulberry32) — такой же на сервере, чтобы партию можно было проиграть заново. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function removeEmptyRows() {
  let removed = 0;
  for (let r = Math.ceil(cells.length / COLS) - 1; r >= 0; r--) {
    let empty = true;
    for (let c = 0; c < COLS; c++) {
      if (isFilled(r * COLS + c)) { empty = false; break; }
    }
    if (empty) { cells.splice(r * COLS, COLS); removed++; }
  }
  return removed;
}

// ═══════════════════════════════════════════════════════════════════
//  СОХРАНЕНИЕ ПАРТИИ (Mini App часто закрывают — продолжаем с места)
// ═══════════════════════════════════════════════════════════════════

function persist() {
  const snap = {
    v: 1,
    cells: cells.map(function (c) { return c ? [c.digit, c.groupId, c.origValue] : 0; }),
    log: moveLog.join(' '), iteration: iteration, moves: moves, seconds: seconds, score: score,
    shufflePoints: shufflePoints, uid: uid, active: active,
    dailyMode: dailyMode, dailyKey: dailyKey, guided: guided, gid: gameId,
    leader: leaderSteps ? leaderSteps.join(' ') : '', lidx: leaderIdx,
  };
  try { localStorage.setItem(KEY.state, JSON.stringify(snap)); } catch (e) { /* ignore */ }
}

function restore() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY.state) || 'null');
    if (!s || s.v !== 1 || !s.active || !Array.isArray(s.cells)) return false;
    cells = s.cells.map(function (c) {
      return Array.isArray(c) ? { digit: c[0], groupId: c[1], origValue: c[2] } : null;
    });
    if (countNonEmpty() === 0) return false;
    moveLog = typeof s.log === 'string' && s.log ? s.log.split(' ') : [];
    iteration = s.iteration | 0 || 1;
    moves = s.moves | 0;
    seconds = s.seconds | 0;
    score = s.score | 0;
    shufflePoints = s.shufflePoints | 0;
    uid = s.uid | 0;
    dailyMode = !!s.dailyMode;
    dailyKey = s.dailyKey || '';
    guided = !!s.guided;
    gameId = typeof s.gid === 'string' ? s.gid : newGid();
    leaderSteps = typeof s.leader === 'string' && s.leader ? s.leader.split(' ') : null;
    leaderIdx = s.lidx | 0;
    combo = 0;
    active = true;
    return true;
  } catch (e) {
    return false;
  }
}

// ═══════════════════════════════════════════════════════════════════
//  ОТРИСОВКА
// ═══════════════════════════════════════════════════════════════════

function setMsg(kind, text) {
  $msg.className = kind || '';
  $msg.textContent = text || '';
}

function render() {
  $grid.textContent = '';
  updateStats();

  if (countNonEmpty() === 0) {
    const d = document.createElement('div');
    d.className = 'empty-msg';
    d.textContent = '🎉 Поле очищено!';
    $grid.appendChild(d);
    updateStatus();
    persist();
    return;
  }

  const total = Math.ceil(cells.length / COLS) * COLS;
  const partners = selPos !== null && gameMode === 'premium' ? partnersOf(selPos) : [];
  const frag = document.createDocumentFragment();

  for (let p = 0; p < total; p++) {
    const div = document.createElement('div');
    div.className = 'cell';
    div.dataset.pos = p;

    if (isFilled(p)) {
      const c = cells[p];
      div.textContent = c.digit;
      div.style.setProperty('--h', HUES[c.groupId % HUES.length]);

      if (String(c.origValue).length === 2) {
        const first = !(p > 0 && cells[p - 1] && cells[p - 1].groupId === c.groupId);
        div.classList.add(first ? 'cell-first' : 'cell-last');
        if (first && p % COLS === COLS - 1) div.classList.add('cell-wrap-start');
        if (!first && p % COLS === 0) div.classList.add('cell-wrap-end');
        const lbl = document.createElement('span');
        lbl.className = 'group-label';
        lbl.textContent = c.origValue;
        div.appendChild(lbl);
      }

      if (p === selPos) div.classList.add('selected');
      else if (partners.indexOf(p) >= 0) div.classList.add('valid-partner');
      if (justAdded.has(p)) div.classList.add('appearing');
      if (hintShown && hintShown.type === 'pair' && (p === hintShown.a || p === hintShown.b)) div.classList.add('hinted');
    } else {
      div.classList.add('empty');
    }
    frag.appendChild(div);
  }
  $grid.appendChild(frag);
  justAdded = new Set();

  updateStatus();
  persist();
}

function updateStatus() {
  $status.textContent = '';
  if (!active || gameMode === 'normal') return;
  const span = document.createElement('span');
  if (selPos !== null) {
    const ps = partnersOf(selPos);
    span.className = ps.length ? 'ok' : 'bad';
    span.textContent = ps.length
      ? '✓ Можно в пару: ' + ps.map(function (q) { return cells[q].digit; }).join(', ')
      : '✗ Для этой цифры пары нет';
  } else {
    const pairs = findAllPairs(6);
    span.className = pairs.length ? 'ok' : 'bad';
    span.textContent = pairs.length
      ? 'Пары: ' + pairs.slice(0, 5).map(function (x) { return x.dA + '+' + x.dB; }).join(', ') + (pairs.length > 5 ? '…' : '')
      : '✗ Ходов нет';
  }
  $status.appendChild(span);
}

function formatTime(sec) {
  return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}

function updateStats() {
  $('scoreDisplay').textContent = score;
  $('highDisplay').textContent = Math.max(highScore, score);
  $('cellDisplay').textContent = countNonEmpty();
  $('poolDisplay').textContent = iteration - 1;
  $('timeDisplay').textContent = formatTime(seconds);
  $('shuffleDisplay').textContent = totalShuffles();
  $('addCount').textContent = '+' + countNonEmpty();
  const ads = P.adsAvailable();
  const shop = shopAvailable();
  const leaderShuffle = leaderNext() && leaderNext()[0] === 's';
  $shuffleBtn.classList.toggle('hidden', totalShuffles() <= 0 && !ads && !shop && !leaderShuffle);
  $shuffleBtn.disabled = (totalShuffles() <= 0 && !shop && !leaderShuffle) || !active;
  $('shopBtn').classList.toggle('hidden', !shop);
  const $hint = $('hintBtn');
  $hint.classList.toggle('hidden', !shop && hintCredits <= 0 && !guided);
  $hint.classList.toggle('guided', guided);
  $hint.disabled = !active;
  $('hintCount').textContent = guided ? '🧭' : hintCredits;
  $addBtn.disabled = !active;
  $adBtn.classList.toggle('hidden', !ads);
  $adBtn.disabled = !active;
  $dailyBadge.classList.toggle('hidden', !dailyMode);
  if (dailyMode) $dailyBadge.textContent = 'Задание дня · ' + dailyKey.split('-').reverse().slice(0, 2).join('.');
  const $combo = $('comboBadge');
  $combo.classList.toggle('hidden', combo < 2 || !active);
  $combo.textContent = '×' + combo;
}

/** Всплывающие «+N» над убранной парой. */
function floatScore(rects, text) {
  const board = $('board');
  const b = board.getBoundingClientRect();
  if (!rects.length) return;
  const x = rects.reduce(function (s, r) { return s + r.left + r.width / 2; }, 0) / rects.length;
  const y = rects.reduce(function (s, r) { return s + r.top + r.height / 2; }, 0) / rects.length;
  const el = document.createElement('div');
  el.className = 'score-float';
  el.textContent = text;
  el.style.left = (x - b.left) + 'px';
  el.style.top = (y - b.top + board.scrollTop) + 'px';
  board.appendChild(el);
  setTimeout(function () { el.remove(); }, 950);
  const s = $('scoreDisplay');
  s.classList.remove('bump');
  void s.offsetWidth;
  s.classList.add('bump');
}

function showToast(text) {
  $toast.textContent = text;
  $toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { $toast.classList.add('hidden'); }, 1400);
}

// ═══════════════════════════════════════════════════════════════════
//  ТАЙМЕР (на паузе, когда приложение свёрнуто)
// ═══════════════════════════════════════════════════════════════════

function startTimer() {
  if (timerInterval || !active || document.hidden) return;
  timerInterval = setInterval(function () {
    seconds++;
    $('timeDisplay').textContent = formatTime(seconds);
  }, 1000);
}
function stopTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
}

document.addEventListener('visibilitychange', function () {
  if (document.hidden) { stopTimer(); persist(); }
  else startTimer();
});

// ═══════════════════════════════════════════════════════════════════
//  ХОД ИГРОКА
// ═══════════════════════════════════════════════════════════════════

function cellEl(p) { return $grid.querySelector('[data-pos="' + p + '"]'); }

function handleClick(pos) {
  if (!active || animating || !isFilled(pos)) return;

  if (selPos === null) {
    selPos = pos;
    fx('select');
    render();
    setMsg('', 'Выбрана ' + cells[pos].digit + '. Теперь соседнюю цифру.');
    return;
  }
  if (selPos === pos) {
    selPos = null;
    render();
    setMsg('', '');
    return;
  }

  const dA = cells[selPos].digit;
  const dB = cells[pos].digit;

  if (!areAdjacent(selPos, pos) || !digitsMatch(dA, dB)) {
    const notAdj = !areAdjacent(selPos, pos);
    combo = 0;
    moveLog.push('x');
    fx('error');
    selPos = null;
    render();
    const fresh = cellEl(pos);
    if (fresh) {
      fresh.classList.add('shake');
      setTimeout(function () { fresh.classList.remove('shake'); }, 350);
    }
    setMsg('bad', notAdj
      ? '❌ Цифры не соседние — между ними есть другие'
      : '❌ ' + dA + ' и ' + dB + ' не подходят: нужны одинаковые или сумма 10');
    return;
  }

  removePair(selPos, pos);
}

function removePair(pA, pB) {
  animating = true;
  moveLog.push('p' + pA + ',' + pB);
  const dA = cells[pA].digit;
  const dB = cells[pB].digit;
  const rects = [];
  [pA, pB].forEach(function (p) {
    const el = cellEl(p);
    if (el) { rects.push(el.getBoundingClientRect()); el.classList.add('removing'); }
  });
  selPos = null;

  setTimeout(function () {
    cells[pA] = null;
    cells[pB] = null;
    moves++;
    combo++;
    const gained = 10 + combo * 5;
    score += gained;
    animating = false;
    fx('match');
    floatScore(rects, '+' + gained);

    if (countNonEmpty() === 0) { win(); return; }

    const cleared = removeEmptyRows();
    if (cleared > 0) shufflePoints += cleared; // награда: +1 🔀 за каждую убранную строку
    render();
    setMsg('ok', cleared > 0
      ? '✓ ' + (cleared > 1 ? cleared + ' строки убраны' : 'Строка убрана') + '! +' + gained + ' · +' + cleared + ' 🔀'
      : '✓ ' + dA + ' и ' + dB + ' · +' + gained + (combo > 1 ? ' (серия ×' + combo + ')' : ''));
    evaluateState();
    afterMove({ type: 'pair', a: pA, b: pB });
  }, 400);
}

// ═══════════════════════════════════════════════════════════════════
//  ПОБЕДА / ПОРАЖЕНИЕ
// ═══════════════════════════════════════════════════════════════════

function evaluateState() {
  if (!active) return;
  if (countNonEmpty() === 0) { win(); return; }
  if (hasMoves()) { $noMoves.classList.add('hidden'); return; }
  $noMoves.classList.remove('hidden');
  setMsg('info', 'Ходов нет — нажмите «Добавить»: оставшиеся цифры допишутся в конец');
}

function finish(won) {
  active = false;
  stopTimer();
  $noMoves.classList.add('hidden');
  const record = score > highScore;
  if (record) { highScore = score; saveSynced(KEY.high, highScore); }
  render();
  submitResult(won);
  return record;
}

function win() {
  const record = finish(true);
  fx('win');
  if (dailyMode) saveSynced(KEY.daily, dailyKey);
  updateDailyBtn();
  setMsg('ok', '🎉 Поле очищено!');
  showResult(true, record);
}

function lose() {
  const record = finish(false);
  fx('lose');
  setMsg('bad', 'Ходов больше нет. Осталось цифр: ' + countNonEmpty());
  showResult(false, record);
}

function showResult(won, record) {
  $('resultEmoji').textContent = won ? (dailyMode ? '🏅' : '🎉') : '🧩';
  $('resultTitle').textContent = won ? (dailyMode ? 'Задание дня выполнено!' : 'Победа!') : 'Игра окончена';
  $('resultText').textContent = won
    ? 'Все цифры убраны.'
    : 'Ходов и чисел в пуле больше нет. Осталось цифр: ' + countNonEmpty() + '.';
  $('resultScore').textContent = score;
  $('resultTime').textContent = formatTime(seconds);
  $('resultMoves').textContent = moves;
  $('resultRecord').classList.toggle('hidden', !record);
  $('resultAd').classList.toggle('hidden', won || !P.adsAvailable());
  $('resultShop').classList.toggle('hidden', won || !shopAvailable());
  $('resultShare').classList.toggle('hidden', !P.canShare());
  $('resultShare').dataset.won = won ? '1' : '0';
  openModal('result');
}

function shareResult() {
  const won = $('resultShare').dataset.won === '1';
  const text = '🔢 Цифровая цепочка' + (dailyMode ? ' · задание дня ' + dailyKey : '') + ': ' +
    (won ? 'очистил(а) поле' : 'набрал(а)') + ' ' + score + ' очков за ' + formatTime(seconds) + '. Сможешь лучше?';
  P.share(text).then(function (r) {
    if (r === 'copied') showToast('Скопировано');
  });
}

// ═══════════════════════════════════════════════════════════════════
//  ДОБАВИТЬ / ПЕРЕМЕШАТЬ / РЕКЛАМА
// ═══════════════════════════════════════════════════════════════════

function handleAdd() {
  if (!active || animating) return;
  if (cells.length + countNonEmpty() > MAX_CELLS) {
    fx('error');
    setMsg('info', 'Поле слишком большое — уберите несколько пар или перемешайте 🔀');
    return;
  }
  moveLog.push('a');
  animating = true;
  selPos = null;
  combo = 0;
  $noMoves.classList.add('hidden');
  $overlay.classList.add('show');

  setTimeout(function () {
    $overlay.classList.remove('show');
    iteration++;
    removeEmptyRows();
    addRemaining();
    animating = false;
    fx('add');
    render();
    setMsg('info', 'Цифры добавлены (итерация ' + iteration + ')');
    evaluateState();
    afterMove({ type: 'add' });
    // прокрутить к новым цифрам
    const board = $('board');
    board.scrollTo({ top: board.scrollHeight, behavior: 'smooth' });
  }, 700);
}

function shuffle(forcedSeed, free) {
  if (typeof forcedSeed === 'object') forcedSeed = undefined; // вызов из обработчика клика
  if (!active || animating) return;
  if (!free && totalShuffles() <= 0) { if (shopAvailable()) openShop(); return; }
  const positions = [];
  const values = [];
  for (let p = 0; p < cells.length; p++) {
    if (cells[p] !== null) { positions.push(p); values.push(cells[p]); }
  }
  if (positions.length < 2) return;
  const seed = (forcedSeed !== undefined ? forcedSeed : Math.floor(Math.random() * 4294967296)) >>> 0;
  const rng = mulberry32(seed);
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = values[i]; values[i] = values[j]; values[j] = t;
  }
  positions.forEach(function (p, i) { cells[p] = values[i]; });
  moveLog.push('s' + seed);

  if (free) { /* ход лидера: перемешивание входит в купленное решение */ }
  else if (shufflePoints > 0) shufflePoints--;
  else { bonusShuffles--; saveSynced(KEY.bonus, bonusShuffles); }
  combo = 0;
  selPos = null;
  fx('shuffle');
  render();
  setMsg('info', '🔀 Цифры перемешаны');
  evaluateState();
  afterMove({ type: 'shuffle' });
}

/** Добровольный просмотр рекламы за +3 🔀. */
function watchAd(onDone) {
  if (animating) return;
  animating = true;
  setMsg('info', '⏳ Загружаем рекламу…');
  P.showRewarded().then(function (ok) {
    animating = false;
    if (ok) {
      shufflePoints += AD_REWARD;
      fx('add');
      setMsg('ok', '🎬 Спасибо! +' + AD_REWARD + ' 🔀');
    } else {
      setMsg('bad', 'Реклама сейчас недоступна');
    }
    updateStats();
    persist();
    if (onDone) onDone(ok);
  });
}

/** После проигрыша: игрок получил 🔀 (реклама или покупка) — продолжаем партию. */
function resumeAfterLose() {
  closeModal('result');
  closeModal('shop');
  active = true;
  render();
  startTimer();
  evaluateState();
}

function continueAfterAd() {
  watchAd(function (ok) {
    if (!ok) return;
    closeModal('result');
    active = true;
    render();
    startTimer();
    evaluateState();
  });
}

// ═══════════════════════════════════════════════════════════════════
//  ТАБЛИЦА ЛИДЕРОВ (сервер из папки server/)
// ═══════════════════════════════════════════════════════════════════

const URLQ = new URLSearchParams(location.search);
const LOCAL_DEV = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const API_URL = ((LOCAL_DEV && URLQ.get('api')) || (window.APP_CONFIG || {}).API_URL || '').replace(/\/+$/, '');
// Вне Telegram (локальная отладка) initData можно передать параметром ?initData=
const INIT_DATA = P.initData || (LOCAL_DEV && URLQ.get('initData')) || '';
const MY_ID = (function () {
  try { return JSON.parse(new URLSearchParams(INIT_DATA).get('user')).id; } catch (e) { return null; }
})();
let leadersBoard = 'classic';
let leadersReq = 0;

function api(path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (INIT_DATA) headers.Authorization = 'tma ' + INIT_DATA;
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 8000);
  return fetch(API_URL + path, {
    method: body ? 'POST' : 'GET',
    headers: headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: ctrl ? ctrl.signal : undefined,
  }).then(function (res) {
    return res.json().catch(function () { return {}; }).then(function (data) {
      if (!res.ok) { const err = new Error(data.error || String(res.status)); err.status = res.status; throw err; }
      return data;
    });
  }).finally(function () { clearTimeout(timer); });
}

function canSubmit() { return !!(API_URL && INIT_DATA); }

function loadPending() {
  try { const a = JSON.parse(localStorage.getItem(KEY.pending) || '[]'); return Array.isArray(a) ? a : []; }
  catch (e) { return []; }
}
function savePending(list) { save(KEY.pending, JSON.stringify(list.slice(-5))); }

/** Отправляет накопленные результаты. Сетевые ошибки — оставить на потом, отказ сервера — выбросить. */
function flushPending() {
  if (!canSubmit()) return Promise.resolve(null);
  const list = loadPending();
  if (!list.length) return Promise.resolve(null);
  let last = null;
  return list.reduce(function (chain, entry) {
    return chain.then(function (keep) {
      return api('/api/score', entry)
        .then(function (res) { last = res; return keep; })
        .catch(function (e) { return e.status ? keep : keep.concat([entry]); });
    });
  }, Promise.resolve([])).then(function (keep) {
    savePending(keep);
    return last;
  });
}

function submitResult(won, abandoned) {
  const $rank = $('resultRank');
  if (!abandoned) $rank.classList.add('hidden');
  if (!canSubmit() || moves <= 0) return;
  const list = loadPending();
  list.push({ score: score, seconds: seconds, moves: moves, won: !!won, daily: dailyMode, day: dailyKey || undefined, gid: gameId,
    log: dailyMode ? moveLog.join(' ') : undefined });
  savePending(list);
  const wasDaily = dailyMode;
  flushPending().then(function (res) {
    if (abandoned || !res || !res.ranks) return;
    const r = wasDaily && res.ranks.daily ? res.ranks.daily : res.ranks.classic;
    if (!r) return;
    $rank.textContent = (wasDaily ? 'Задание дня: ' : 'Рейтинг: ') + r.rank + '-е место →';
    $rank.dataset.board = wasDaily ? 'daily' : 'classic';
    $rank.classList.remove('hidden');
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** Строка таблицы. r.sub — подпись под именем, r.value — число справа, r.unit — подпись к числу. */
function leaderRow(r, isMe) {
  const medal = ['🥇', '🥈', '🥉'][r.rank - 1];
  const initial = (r.name || '?').trim().charAt(0).toUpperCase();
  return '<li class="' + (isMe ? 'me' : '') + '">' +
    '<span class="pos">' + (medal || r.rank) + '</span>' +
    '<span class="ava" style="--h:' + ((r.id || 0) * 47 % 360) + '">' + escapeHtml(initial) + '</span>' +
    '<span class="who"><span>' + escapeHtml(r.name || 'Игрок') +
      (isMe ? ' <em>· вы</em>' : '') + '</span>' +
      '<small>' + escapeHtml(r.sub) + '</small></span>' +
    '<span class="val"><b>' + r.value + '</b>' + (r.unit ? '<small>' + r.unit + '</small>' : '') + '</span></li>';
}

function scoreRow(r) { return { rank: r.rank, id: r.id, name: r.name, sub: formatTime(r.seconds || 0), value: r.score }; }
function playerRow(r) {
  return {
    rank: r.rank, id: r.id, name: r.name,
    sub: r.games + ' ' + plural(r.games, 'попытка', 'попытки', 'попыток') + ' · ' + r.wins + ' ' + plural(r.wins, 'победа', 'победы', 'побед'),
    value: r.moves, unit: plural(r.moves, 'ход', 'хода', 'ходов'),
  };
}

function loadLeaders() {
  const $list = $('leadersList');
  const $me = $('leadersMe');
  document.querySelectorAll('#leaders .tab').forEach(function (t) {
    t.classList.toggle('active', t.dataset.board === leadersBoard);
  });
  $list.innerHTML = '<li class="state">Загрузка…</li>';
  $me.classList.add('hidden');
  $('leaderOffer').classList.add('hidden');
  const req = ++leadersReq;
  const players = leadersBoard === 'players';
  const path = players ? '/api/players?sort=moves'
    : '/api/leaderboard' + (leadersBoard === 'daily' ? '?board=daily&day=' + todayKey() : '?board=classic');
  const toRow = players ? playerRow : scoreRow;
  $('leadersHint').textContent = players
    ? 'Сколько ходов сделал каждый игрок за все попытки'
    : leadersBoard === 'daily' ? 'Лучший результат в задании дня' : 'Лучший результат за всё время';
  api(path).then(function (data) {
    if (req !== leadersReq) return;
    if (!data.top.length) {
      $list.innerHTML = '<li class="state">Пока никого. Сыграйте первым!</li>';
    } else {
      $list.innerHTML = data.top.map(function (r) { return leaderRow(toRow(r), r.id === MY_ID); }).join('');
    }
    if (leadersBoard === 'daily') loadLeaderOffer(req);
    if (data.me && data.me.rank > data.top.length) {
      const mine = Object.assign({ rank: data.me.rank, id: MY_ID, name: (P.user && P.user.first_name) || 'Вы' }, data.me);
      $me.innerHTML = '<ol class="leaders">' + leaderRow(toRow(mine), true) + '</ol>';
      $me.classList.remove('hidden');
    } else if (!data.me && !INIT_DATA) {
      $me.textContent = 'Откройте игру в Telegram, чтобы попасть в рейтинг.';
      $me.classList.remove('hidden');
    }
  }).catch(function () {
    if (req !== leadersReq) return;
    $list.innerHTML = '<li class="state">Не удалось загрузить рейтинг. Проверьте интернет.</li>';
  });
}

// ═══════════════════════════════════════════════════════════════════
//  ХОДЫ ЛИДЕРА ДНЯ (продаются за Stars; сервер хранит проверенную запись)
// ═══════════════════════════════════════════════════════════════════

function leaderNext() { return leaderSteps && leaderIdx < leaderSteps.length ? leaderSteps[leaderIdx] : null; }

function loadLeaderOffer(req) {
  const box = $('leaderOffer');
  api('/api/leader?day=' + todayKey()).then(function (d) {
    if (req !== leadersReq) return;
    box.classList.remove('hidden');
    box.className = 'leader-offer';
    if (!d.exists) {
      box.innerHTML = '<span>🏆 Сегодня задание дня ещё никто не прошёл — станьте лидером!</span>';
    } else if (d.own) {
      box.innerHTML = '<span>🏆 Вы — лидер дня! Вашу партию могут купить другие игроки.</span>';
    } else if (d.unlocked) {
      box.innerHTML = '<span>🏆 Лидер: ' + escapeHtml(d.name) + ' · ' + d.score + ' очков</span>' +
        '<button class="btn primary" id="leaderPlay">Пройти по ходам лидера</button>';
      $('leaderPlay').addEventListener('click', function () { startLeaderReplay(d.log); });
    } else if (shopAvailable()) {
      box.innerHTML = '<span>🏆 Лидер: ' + escapeHtml(d.name) + ' · ' + d.score + ' очков за ' + formatTime(d.seconds) + '</span>' +
        '<button class="btn stars" id="leaderBuy">Купить ходы лидера · ⭐ 25</button>';
      $('leaderBuy').addEventListener('click', buyLeader);
    } else {
      box.innerHTML = '<span>🏆 Лидер: ' + escapeHtml(d.name) + ' · ' + d.score + ' очков</span>';
    }
  }).catch(function () { /* без предложения */ });
}

function buyLeader() {
  if (buying) return;
  buying = true;
  const day = todayKey();
  const btn = $('leaderBuy');
  if (btn) { btn.disabled = true; btn.textContent = 'Открываем оплату…'; }
  api('/api/invoice', { pack: 'lead', day: day })
    .then(function (d) { return P.openInvoice(d.link); })
    .then(function (status) {
      if (status !== 'paid' && status !== 'pending') {
        if (btn) { btn.disabled = false; btn.textContent = status === 'cancelled' ? 'Купить ходы лидера · ⭐ 25' : 'Не удалось оплатить — ещё раз'; }
        return;
      }
      if (btn) btn.textContent = 'Оплата прошла, открываем…';
      let left = 8;
      const poll = function () {
        return api('/api/leader?day=' + day).then(function (d) {
          if (d.unlocked && d.log !== undefined) { startLeaderReplay(d.log); return; }
          if (left-- > 0) return new Promise(function (res) { setTimeout(res, 1500); }).then(poll);
          if (btn) btn.textContent = 'Оплачено. Откройте вкладку позже.';
        });
      };
      return poll();
    })
    .catch(function () { if (btn) { btn.disabled = false; btn.textContent = 'Магазин недоступен'; } })
    .finally(function () { buying = false; });
}

function startLeaderReplay(log) {
  const steps = String(log || '').split(/\s+/).filter(function (t) { return t && t !== 'x'; });
  if (!steps.length) return;
  const go = function () {
    startDaily();
    leaderSteps = steps;
    leaderIdx = 0;
    persist();
    showToast('🏆 Ходы лидера');
    showLeaderStep();
  };
  if (gameInProgress()) askConfirm('Начать задание дня заново?', 'Текущая партия будет потеряна. Задание дня начнётся с начала — по ходам лидера.', 'Начать', go);
  else { closeAllModals(); go(); }
}

function showLeaderStep() {
  const t = leaderNext();
  if (!t || !active) return;
  const n = leaderIdx + 1, total = leaderSteps.length;
  if (t === 'a') {
    $addBtn.classList.add('hint-pulse');
    setMsg('info', '🏆 Ход ' + n + ' из ' + total + ': нажмите «Добавить»');
  } else if (t[0] === 's') {
    updateStats();
    $shuffleBtn.classList.add('hint-pulse');
    setMsg('info', '🏆 Ход ' + n + ' из ' + total + ': нажмите 🔀 (бесплатно)');
  } else {
    const m = /^p(\d+),(\d+)$/.exec(t);
    if (!m) { leaderSteps = null; return; }
    hintShown = { type: 'pair', a: Number(m[1]), b: Number(m[2]) };
    selPos = null;
    render();
    const ca = cells[hintShown.a], cb = cells[hintShown.b];
    setMsg('info', '🏆 Ход ' + n + ' из ' + total + ': уберите ' + (ca ? ca.digit : '?') + ' и ' + (cb ? cb.digit : '?'));
    const el = cellEl(hintShown.a);
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

function followLeader(move) {
  const t = leaderNext();
  if (!t) { leaderSteps = null; return; }
  let ok = false;
  if (move.type === 'add') ok = t === 'a';
  else if (move.type === 'shuffle') ok = t[0] === 's';
  else if (move.type === 'pair') {
    const m = /^p(\d+),(\d+)$/.exec(t);
    ok = !!m && ((+m[1] === move.a && +m[2] === move.b) || (+m[1] === move.b && +m[2] === move.a));
  }
  if (!ok) {
    leaderSteps = null;
    setMsg('info', 'Вы пошли своим путём — подсказки лидера выключены');
    persist();
    return;
  }
  leaderIdx++;
  persist();
  if (active) setTimeout(showLeaderStep, 200);
}

function openLeaders(board) {
  leadersBoard = board || (dailyMode ? 'daily' : 'classic');
  openModal('leaders');
  loadLeaders();
}

// ═══════════════════════════════════════════════════════════════════
//  МАГАЗИН: 🔀 ЗА TELEGRAM STARS
// ═══════════════════════════════════════════════════════════════════

let packsCache = null;
let shopResume = false; // открыт из окна проигрыша — после покупки продолжить партию
let buying = false;

const KIND_INFO = {
  shuffles: { title: 'Перемешивания', emoji: '🔀', note: 'Меняют цифры местами, когда ходов нет' },
  hints: { title: 'Подсказки', emoji: '💡', note: 'Лучший следующий ход по алгоритму прохождения' },
  solutions: { title: 'Решение партии', emoji: '🧭', note: 'Игра ведёт вас ход за ходом до конца партии' },
};

function shopAvailable() { return canSubmit() && P.canPay(); }

function setShopStatus(kind, text) {
  const el = $('shopStatus');
  el.className = 'shop-status ' + (kind || '');
  el.textContent = text || '';
}

function balanceText() {
  return 'У вас: 🔀 ' + totalShuffles() + ' · 💡 ' + hintCredits + ' · 🧭 ' + solutionCredits;
}

function renderPacks() {
  const box = $('shopPacks');
  if (!packsCache) { box.innerHTML = '<div class="pack-state">Загрузка…</div>'; return; }
  let html = '';
  ['hints', 'solutions', 'shuffles'].forEach(function (kind) {
    const list = packsCache.filter(function (p) { return (p.kind || 'shuffles') === kind; });
    if (!list.length) return;
    const info = KIND_INFO[kind];
    html += '<section class="pack-group" data-kind="' + kind + '"><h3>' + info.emoji + ' ' + info.title +
      '<small>' + info.note + '</small></h3><div class="packs">';
    if (kind === 'solutions' && solutionCredits > 0 && active && !guided) {
      html += '<button class="pack use" data-use="solution"><span class="amount">🧭 Включить</span>' +
        '<span class="price">есть ' + solutionCredits + '</span></button>';
    }
    list.forEach(function (p, i) {
      const best = kind === 'shuffles' && i === 1;
      const amount = kind === 'solutions' ? '🧭 1 партия' : info.emoji + ' × ' + (p.amount || p.shuffles);
      html += '<button class="pack' + (best ? ' best' : '') + '" data-pack="' + escapeHtml(p.id) + '">' +
        (best ? '<span class="tag">Выгодно</span>' : '') +
        '<span class="amount">' + amount + '</span>' +
        '<span class="price">⭐ ' + p.stars + '</span></button>';
    });
    html += '</div></section>';
  });
  box.innerHTML = html;
  box.querySelectorAll('[data-pack]').forEach(function (b) {
    b.addEventListener('click', function () { buyPack(b.dataset.pack); });
  });
  box.querySelectorAll('[data-use="solution"]').forEach(function (b) {
    b.addEventListener('click', function () { closeModal('shop'); activateGuided(); });
  });
}

function openShop(resume, focusKind) {
  if (!shopAvailable()) return;
  shopResume = !!resume;
  setShopStatus('', balanceText());
  openModal('shop', function () { if (shopResume && !active) openModal('result'); });
  renderPacks();
  const focus = function () {
    const sec = focusKind && document.querySelector('.pack-group[data-kind="' + focusKind + '"]');
    if (sec) sec.scrollIntoView({ block: 'nearest' });
  };
  if (!packsCache) {
    api('/api/packs').then(function (d) { packsCache = d.packs; renderPacks(); focus(); })
      .catch(function () { $('shopPacks').innerHTML = '<div class="pack-state">Магазин недоступен. Проверьте интернет.</div>'; });
  } else {
    focus();
  }
}

function buyPack(packId) {
  if (buying) return;
  buying = true;
  $('shopPacks').classList.add('busy');
  setShopStatus('', 'Открываем оплату…');
  api('/api/invoice', { pack: packId })
    .then(function (d) { return P.openInvoice(d.link); })
    .then(function (status) {
      if (status === 'paid' || status === 'pending') {
        setShopStatus('', 'Оплата прошла, зачисляем…');
        return claimPurchases(8).then(function (got) {
          if (got.total > 0) {
            setShopStatus('ok', 'Зачислено: ' + got.text);
            if (got.solutions > 0 && active && !guided) {
              setTimeout(function () { closeModal('shop'); activateGuided(); }, 700);
            } else if (shopResume && !active && got.shuffles > 0) {
              setTimeout(resumeAfterLose, 700);
            } else {
              setTimeout(function () { closeModal('shop'); }, 900);
            }
          } else {
            setShopStatus('bad', 'Оплата получена, но покупка ещё не пришла. Она зачислится при следующем запуске.');
          }
        });
      }
      if (status === 'cancelled') setShopStatus('', 'Оплата отменена');
      else setShopStatus('bad', 'Не удалось оплатить. Попробуйте ещё раз.');
    })
    .catch(function () { setShopStatus('bad', 'Магазин недоступен. Проверьте интернет.'); })
    .finally(function () { buying = false; $('shopPacks').classList.remove('busy'); });
}

/** Забирает оплаченные покупки с сервера. attempts > 0 — подождать webhook (оплата только что прошла). */
function claimPurchases(attempts) {
  const none = { total: 0, shuffles: 0, hints: 0, solutions: 0, text: '' };
  if (!canSubmit()) return Promise.resolve(none);
  let left = attempts || 0;
  function tryOnce() {
    return api('/api/claim', {}).then(function (d) {
      const got = { shuffles: d.shuffles | 0, hints: d.hints | 0, solutions: d.solutions | 0 };
      got.total = got.shuffles + got.hints + got.solutions;
      if (got.total > 0) {
        const parts = [];
        if (got.shuffles) { bonusShuffles += got.shuffles; saveSynced(KEY.bonus, bonusShuffles); parts.push('+' + got.shuffles + ' 🔀'); }
        if (got.hints) { hintCredits += got.hints; saveSynced(KEY.hints, hintCredits); parts.push('+' + got.hints + ' 💡'); }
        if (got.solutions) { solutionCredits += got.solutions; saveSynced(KEY.solutions, solutionCredits); parts.push('+' + got.solutions + ' 🧭'); }
        got.text = parts.join(' ');
        fx('win');
        showToast(got.text);
        updateStats();
        if (active) evaluateState();
        return got;
      }
      if (left-- > 0) return new Promise(function (r) { setTimeout(r, 1500); }).then(tryOnce);
      return none;
    }).catch(function () { return none; });
  }
  return tryOnce();
}

// ═══════════════════════════════════════════════════════════════════
//  ПОДСКАЗКИ 💡 И РЕШЕНИЕ ПАРТИИ 🧭 (алгоритм — solver.js)
// ═══════════════════════════════════════════════════════════════════

const HINT_BUDGET_MS = 2500;
let solverWorker = null;
let solveSeq = 0;
let hintBusy = false;
let hintShown = null;   // { type: 'pair', a, b } | { type: 'add' }
let planCache = null;   // { plan, won, key } — план, действительный для позиции key

function boardDigits() { return cells.map(function (c) { return c ? c.digit : 0; }); }
function positionKey(digits) { return digits.join(''); }

function runSolver() {
  const input = { cells: boardDigits(), budgetMs: HINT_BUDGET_MS, id: ++solveSeq };
  if (!solverWorker && typeof Worker === 'function') {
    try { solverWorker = new Worker('solver.js'); } catch (e) { solverWorker = null; }
  }
  if (!solverWorker) return Promise.resolve(window.Solver ? window.Solver.solve(input) : null);
  return new Promise(function (resolve) {
    const timer = setTimeout(function () { resolve(null); }, HINT_BUDGET_MS + 4000);
    solverWorker.onmessage = function (e) {
      if (e.data && e.data.id === input.id) { clearTimeout(timer); resolve(e.data.result); }
    };
    solverWorker.onerror = function () { clearTimeout(timer); resolve(null); };
    solverWorker.postMessage(input);
  });
}

/** План для текущей позиции: из кэша, если игрок шёл по нему, иначе — новый расчёт. */
function currentPlan() {
  const key = positionKey(boardDigits());
  if (planCache && planCache.key === key && planCache.plan.length) return Promise.resolve(planCache);
  return runSolver().then(function (res) {
    if (!res) return null;
    planCache = { plan: res.plan, won: res.won, key: key };
    return planCache;
  });
}

/** Позиция после хода (по правилам solver.js) — чтобы следующий шаг плана брать из кэша. */
function advancePlanCache(move) {
  if (!planCache || !window.Solver) return;
  const head = planCache.plan[0];
  const same = head && head.type === move.type && (move.type === 'add' || (head.a === move.a && head.b === move.b));
  if (!same) { planCache = null; return; }
  planCache.plan = planCache.plan.slice(1);
  // ключ пересчитаем по фактическому состоянию после хода
  planCache.key = null;
  planCache.pending = true;
}
function syncPlanKey() {
  if (planCache && planCache.pending) {
    planCache.key = positionKey(boardDigits());
    planCache.pending = false;
  }
}

function clearHint() {
  hintShown = null;
  $addBtn.classList.remove('hint-pulse');
  $shuffleBtn.classList.remove('hint-pulse');
}

function requestHint() {
  if (!active || animating || hintBusy) return;
  if (!guided && hintCredits <= 0) {
    if (shopAvailable()) openShop(false, 'hints');
    else setMsg('info', 'Подсказки продаются в магазине Telegram-версии игры');
    return;
  }
  hintBusy = true;
  $('hintBtn').classList.add('busy');
  setMsg('info', guided ? '🧭 Считаю следующий ход…' : '💡 Ищу лучший ход…');
  currentPlan().then(function (pc) {
    hintBusy = false;
    $('hintBtn').classList.remove('busy');
    if (!active) return;
    if (!pc || !pc.plan.length) {
      setMsg('bad', totalShuffles() > 0 ? 'Ходов не найдено — перемешайте поле 🔀' : 'Ходов не найдено');
      return;
    }
    if (!guided) { hintCredits--; saveSynced(KEY.hints, hintCredits); }
    showHint(pc.plan[0], pc.won);
    updateStats();
  });
}

function showHint(move, won) {
  hintShown = move;
  selPos = null;
  render();
  const tail = won ? ' — путь к победе найден' : ' — лучший найденный ход';
  if (move.type === 'add') {
    $addBtn.classList.add('hint-pulse');
    setMsg('info', (guided ? '🧭' : '💡') + ' Нажмите «Добавить»' + tail);
  } else {
    setMsg('info', (guided ? '🧭' : '💡') + ' Уберите ' + cells[move.a].digit + ' и ' + cells[move.b].digit + tail);
    const el = cellEl(move.a);
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  P.haptic('select');
}

/** Вызывается после каждого хода игрока. */
function afterMove(move) {
  advancePlanCache(move);
  clearHint();
  syncPlanKey();
  if (leaderSteps) followLeader(move);
  if (guided && active && !animating) setTimeout(requestHint, 250);
}

function activateGuided() {
  if (!active || guided) return;
  if (solutionCredits <= 0) { openShop(false, 'solutions'); return; }
  solutionCredits--;
  saveSynced(KEY.solutions, solutionCredits);
  guided = true;
  persist();
  updateStats();
  showToast('🧭 Решение включено');
  requestHint();
}

// ═══════════════════════════════════════════════════════════════════
//  НОВАЯ ИГРА / ЗАДАНИЕ ДНЯ
// ═══════════════════════════════════════════════════════════════════

function resetState() {
  if (active && moves > 0) submitResult(false, true);
  moveLog = [];
  gameId = newGid();
  stopTimer();
  closeAllModals();
  $overlay.classList.remove('show');
  $noMoves.classList.add('hidden');
  selPos = null;
  iteration = 1;
  moves = 0;
  seconds = 0;
  score = 0;
  combo = 0;
  shufflePoints = 0;
  uid = 0;
  active = true;
  animating = false;
  guided = false;
  leaderSteps = null;
  leaderIdx = 0;
  planCache = null;
  clearHint();
}

function newGame() {
  resetState();
  dailyMode = false;
  dailyKey = '';
  cells = [];
  for (const v of NUMBER_POOL) cells.push.apply(cells, numberToCells(v));
  render();
  setMsg('info', 'Новая игра! Убирайте соседние пары: одинаковые или сумма 10.');
  startTimer();
  evaluateState();
}

function startDaily() {
  resetState();
  dailyMode = true;
  dailyKey = todayKey();
  const seed = hashSeed(dailyKey);
  cells = [];
  for (const v of seededShuffle(NUMBER_POOL, seed)) cells.push.apply(cells, numberToCells(v));
  render();
  setMsg('info', '📅 Задание дня: у всех одинаковое поле. Очистите его целиком!');
  startTimer();
  evaluateState();
}

function gameInProgress() { return active && moves > 0; }

function askReset() {
  if (animating) return;
  if (!gameInProgress()) { newGame(); return; }
  askConfirm('Начать заново?', 'Текущая партия будет потеряна.', 'Заново', newGame);
}

function askDaily() {
  if (animating) return;
  const done = load(KEY.daily, '') === todayKey();
  const title = done ? 'Сыграть задание дня ещё раз?' : 'Начать задание дня?';
  if (!gameInProgress() && !done) { startDaily(); return; }
  askConfirm(title, gameInProgress() ? 'Текущая партия будет потеряна.' : 'Вы уже выполнили его сегодня.', 'Играть', startDaily);
}

function updateDailyBtn() {
  const done = load(KEY.daily, '') === todayKey();
  $dailyBtn.classList.toggle('done', done);
  $dailyBtn.title = done ? 'Задание дня выполнено' : 'Задание дня';
}

// ═══════════════════════════════════════════════════════════════════
//  МОДАЛЬНЫЕ ОКНА (кнопка «Назад» Telegram закрывает их)
// ═══════════════════════════════════════════════════════════════════

const MODALS = ['tutorial', 'confirm', 'result', 'leaders', 'shop'];
let confirmCb = null;

function openModal(id, onBack) {
  MODALS.forEach(function (m) { if (m !== id) $(m).classList.add('hidden'); });
  $(id).classList.remove('hidden');
  P.setBack(function () {
    closeModal(id);
    if (onBack) onBack();
  });
}
function closeModal(id) {
  $(id).classList.add('hidden');
  P.setBack(null);
}
function closeAllModals() {
  MODALS.forEach(function (m) { $(m).classList.add('hidden'); });
  P.setBack(null);
}

function askConfirm(title, text, okLabel, cb) {
  $('confirmTitle').textContent = title;
  $('confirmText').textContent = text;
  $('confirmYes').textContent = okLabel;
  confirmCb = cb;
  openModal('confirm');
}

function showTutorial() {
  const name = P.user && P.user.first_name;
  $('tutorialTitle').textContent = name ? 'Привет, ' + name + '!' : 'Как играть';
  openModal('tutorial', markTutorialDone);
}
function markTutorialDone() { saveSynced(KEY.tutorial, '1'); }

// ═══════════════════════════════════════════════════════════════════
//  РЕЖИМ ПОДСКАЗОК И ЗВУК
// ═══════════════════════════════════════════════════════════════════

const MODES = ['normal', 'hints', 'premium'];
const MODE_ICON = { normal: 'hintsOff', hints: 'hints', premium: 'premium' };
const MODE_NAME = { normal: 'Без показа пар', hints: 'Показ пар', premium: 'Подсветка пар' };

function updateModeBtn() {
  setIcon($modeBtn, MODE_ICON[gameMode]);
  $modeBtn.classList.toggle('on', gameMode !== 'normal');
  $modeBtn.title = 'Режим: ' + MODE_NAME[gameMode];
}
function toggleMode() {
  gameMode = MODES[(MODES.indexOf(gameMode) + 1) % MODES.length];
  save(KEY.mode, gameMode);
  updateModeBtn();
  showToast(MODE_NAME[gameMode]);
  P.haptic('select');
  render();
}

function updateSoundBtn() {
  setIcon($soundBtn, soundOn ? 'sound' : 'mute');
  $soundBtn.title = soundOn ? 'Звук включён' : 'Звук выключен';
}
function toggleSound() {
  soundOn = !soundOn;
  saveSynced(KEY.sound, soundOn ? '1' : '0');
  updateSoundBtn();
  showToast(soundOn ? 'Звук включён' : 'Звук выключен');
}

// ═══════════════════════════════════════════════════════════════════
//  ЗАПУСК
// ═══════════════════════════════════════════════════════════════════

$grid.addEventListener('click', function (e) {
  const el = e.target.closest('.cell');
  if (el && el.dataset.pos !== undefined) handleClick(+el.dataset.pos);
});
$addBtn.addEventListener('click', handleAdd);
$shuffleBtn.addEventListener('click', function () {
  const next = leaderNext();
  if (next && next[0] === 's') shuffle(Number(next.slice(1)), true);
  else shuffle();
});
$dailyBadge.addEventListener('click', function () { openLeaders('daily'); });
$('shopBtn').addEventListener('click', function () { openShop(); });
$('hintBtn').addEventListener('click', requestHint);
$('shopClose').addEventListener('click', function () {
  closeModal('shop');
  if (shopResume && !active) openModal('result');
});
$('resultShop').addEventListener('click', function () { openShop(true); });
$adBtn.addEventListener('click', function () { watchAd(function () { evaluateState(); }); });
$modeBtn.addEventListener('click', toggleMode);
$soundBtn.addEventListener('click', toggleSound);
$dailyBtn.addEventListener('click', askDaily);
$('helpBtn').addEventListener('click', showTutorial);
$('resetBtn').addEventListener('click', askReset);
$('tutorialStart').addEventListener('click', function () { closeModal('tutorial'); markTutorialDone(); });
$('confirmNo').addEventListener('click', function () { closeModal('confirm'); });
$('confirmYes').addEventListener('click', function () {
  const cb = confirmCb;
  confirmCb = null;
  closeModal('confirm');
  if (cb) cb();
});
$('resultNew').addEventListener('click', newGame);
$('resultShare').addEventListener('click', shareResult);
$('resultAd').addEventListener('click', continueAfterAd);
$('resultRank').addEventListener('click', function () { openLeaders($('resultRank').dataset.board); });
$('leaderBtn').addEventListener('click', function () { openLeaders(); });
$('leadersClose').addEventListener('click', function () { closeModal('leaders'); });
document.querySelectorAll('#leaders .tab').forEach(function (t) {
  t.addEventListener('click', function () { leadersBoard = t.dataset.board; P.haptic('select'); loadLeaders(); });
});
$('leaderBtn').classList.toggle('hidden', !API_URL);

P.init();
P.onAdsReady(updateStats);
flushPending();
updateModeBtn();
updateSoundBtn();
updateDailyBtn();

if (restore()) {
  render();
  setMsg('info', guided ? '🧭 Решение партии включено' : 'С возвращением! Продолжаем партию.');
  if (guided) setTimeout(requestHint, 400);
  if (leaderSteps) setTimeout(showLeaderStep, 400);
  startTimer();
  evaluateState();
} else {
  newGame();
}

// Подтягиваем рекорд и настройки из облака Telegram, затем решаем про обучение
P.cloudGet([KEY.high, KEY.tutorial, KEY.daily, KEY.sound, KEY.bonus, KEY.hints, KEY.solutions]).then(function (v) {
  if (/^\d+$/.test(v[KEY.hints] || '')) { hintCredits = parseInt(v[KEY.hints], 10); save(KEY.hints, hintCredits); }
  if (/^\d+$/.test(v[KEY.solutions] || '')) { solutionCredits = parseInt(v[KEY.solutions], 10); save(KEY.solutions, solutionCredits); }
  if (/^\d+$/.test(v[KEY.bonus] || '')) {
    bonusShuffles = parseInt(v[KEY.bonus], 10);
    save(KEY.bonus, bonusShuffles);
  }
  const cloudHigh = parseInt(v[KEY.high] || '0', 10) || 0;
  if (cloudHigh > highScore) { highScore = cloudHigh; save(KEY.high, highScore); }
  else if (highScore > cloudHigh) P.cloudSet(KEY.high, highScore);
  if (v[KEY.tutorial] === '1') save(KEY.tutorial, '1');
  if (v[KEY.daily] && v[KEY.daily] > load(KEY.daily, '')) save(KEY.daily, v[KEY.daily]);
  if (v[KEY.sound] === '0' || v[KEY.sound] === '1') {
    soundOn = v[KEY.sound] === '1';
    save(KEY.sound, v[KEY.sound]);
    updateSoundBtn();
  }
  updateStats();
  updateDailyBtn();
  if (load(KEY.tutorial, '0') !== '1') showTutorial();
  // после синхронизации баланса — забрать оплаченные, но не выданные покупки
  claimPurchases(0);
});

})();
