// Решатель «Цифровой цепочки»: ищет последовательность ходов, очищающую поле.
// Победа, как в игре, — поле пустое после хода; оставшиеся в пуле числа не важны.
//
// Будущее в партии детерминировано: пул чисел уже перемешан и выдаётся по 6 штук,
// поэтому решатель знает, какие цифры появятся после каждого «Добавить».
// Перемешивание (случайное) в план не входит.
//
// Поиск — DFS с упорядочиванием ходов, отсечением по чётности и памятью
// проигрышных позиций. Ограничен по времени: если победный путь не найден,
// возвращается лучший найденный (больше всего убранных цифр).
//
// Работает как Web Worker (postMessage) и как модуль Node (module.exports).
(function (root) {
'use strict';

const COLS = 10;
const ADD_BATCH = 6;

function digitsOf(v) { return String(v).split('').map(Number); }

/** Убирает полностью пустые строки (как в игре). Мутирует массив. */
function dropEmptyRows(cells) {
  for (let r = Math.ceil(cells.length / COLS) - 1; r >= 0; r--) {
    let empty = true;
    const end = Math.min(cells.length, r * COLS + COLS);
    for (let p = r * COLS; p < end; p++) if (cells[p] !== 0) { empty = false; break; }
    if (empty) cells.splice(r * COLS, COLS);
  }
}

/** Все допустимые пары. 0 — пустая клетка. Соседство — как в игре: по строке,
 *  по столбцу или через перенос строки (между ними в порядке чтения пусто). */
function findPairs(cells) {
  const n = cells.length;
  const pairs = [];
  for (let p = 0; p < n; p++) {
    const a = cells[p];
    if (!a) continue;
    // вправо/через перенос: первая непустая клетка дальше по порядку чтения
    for (let q = p + 1; q < n; q++) {
      if (!cells[q]) continue;
      const b = cells[q];
      if (a === b || a + b === 10) pairs.push(p, q);
      break;
    }
    // вниз по столбцу: первая непустая клетка ниже (если она не та же, что найдена выше)
    for (let q = p + COLS; q < n; q += COLS) {
      if (!cells[q]) continue;
      const b = cells[q];
      // если между p и q по порядку чтения всё пусто, эта пара уже добавлена выше
      let readingAdjacent = true;
      for (let k = p + 1; k < q; k++) if (cells[k]) { readingAdjacent = false; break; }
      if (!readingAdjacent && (a === b || a + b === 10)) pairs.push(p, q);
      break;
    }
  }
  return pairs;
}

/** Чётность групп {1,9} {2,8} {3,7} {4,6} {5}: каждая пара убирает 2 цифры одной группы. */
function groupOf(d) { return d === 5 ? 5 : Math.min(d, 10 - d); }

function solve(input) {
  const budget = input.budgetMs || 2000;
  const started = Date.now();
  const start = input.cells.map((d) => d || 0);
  const poolDigits = input.pool.map(digitsOf);

  // Глобальная проверка: все цифры (поле + пул) должны разбиваться на пары
  const parity = [0, 0, 0, 0, 0, 0];
  for (const d of start) if (d) parity[groupOf(d)] ^= 1;
  for (const ds of poolDigits) for (const d of ds) parity[groupOf(d)] ^= 1;
  const solvable = parity.every((x) => x === 0);

  const totalDigits = start.filter(Boolean).length + poolDigits.reduce((s, ds) => s + ds.length, 0);
  const dead = new Set();
  let nodes = 0;
  let timedOut = false;
  let best = { removed: -1, plan: [] };
  const plan = [];

  function key(cells, poolIdx) {
    let s = poolIdx + ':';
    for (const d of cells) s += d;
    return s;
  }

  function dfs(cells, poolIdx, removed) {
    if (++nodes % 2048 === 0 && Date.now() - started > budget) timedOut = true;
    if (timedOut) return false;

    if (removed > best.removed) best = { removed, plan: plan.slice() };
    if (removed > 0 && cells.every((d) => d === 0)) return true;

    const k = key(cells, poolIdx);
    if (dead.has(k)) return false;

    const pairs = findPairs(cells);
    // Упорядочивание: ходы, после которых убирается строка или пар остаётся больше, — первыми
    const moves = [];
    for (let i = 0; i < pairs.length; i += 2) {
      const p = pairs[i], q = pairs[i + 1];
      const next = cells.slice();
      next[p] = 0; next[q] = 0;
      const before = next.length;
      dropEmptyRows(next);
      const rowsGone = (before - next.length) / COLS;
      const nextPairs = findPairs(next).length / 2;
      moves.push({ p, q, next, score: rowsGone * 100 + nextPairs * 3 - (q - p) * 0.01 });
    }
    moves.sort((a, b) => b.score - a.score);

    for (const m of moves) {
      plan.push({ type: 'pair', a: m.p, b: m.q });
      if (dfs(m.next, poolIdx, removed + 2)) return true;
      plan.pop();
      if (timedOut) return false;
    }

    if (poolIdx < poolDigits.length) {
      const next = cells.slice();
      dropEmptyRows(next);
      const end = Math.min(poolDigits.length, poolIdx + ADD_BATCH);
      for (let i = poolIdx; i < end; i++) for (const d of poolDigits[i]) next.push(d);
      plan.push({ type: 'add' });
      if (dfs(next, end, removed)) return true;
      plan.pop();
      if (timedOut) return false;
    }

    if (dead.size < 400000) dead.add(k);
    return false;
  }

  const won = dfs(start, 0, 0);
  return {
    won,
    solvable,
    exhausted: !won && !timedOut,      // перебор завершён: победы нет без перемешивания
    plan: won ? plan.slice() : best.plan,
    removed: Math.max(best.removed, 0),
    totalDigits,
    nodes,
    ms: Date.now() - started,
  };
}

/** Лучевой поиск: на каждом шаге оставляет width самых перспективных позиций. */
let W = [4, 3, 0.5, 0.8, 8, 2];
function beam(start, poolDigits, totalDigits, width, deadline, rng) {
  let layer = [{ cells: start, poolIdx: 0, removed: 0, parent: null, move: null, h: 0 }];
  const seen = new Set();
  let best = layer[0];
  let nodes = 0;
  while (layer.length) {
    const next = [];
    for (const s of layer) {
      if (Date.now() > deadline) return { best, nodes, timedOut: true };
      const pairs = findPairs(s.cells);
      const children = [];
      for (let i = 0; i < pairs.length; i += 2) {
        const c = s.cells.slice();
        c[pairs[i]] = 0; c[pairs[i + 1]] = 0;
        dropEmptyRows(c);
        children.push({ cells: c, poolIdx: s.poolIdx, removed: s.removed + 2, move: { type: 'pair', a: pairs[i], b: pairs[i + 1] } });
      }
      if (s.poolIdx < poolDigits.length) {
        const c = s.cells.slice();
        dropEmptyRows(c);
        const end = Math.min(poolDigits.length, s.poolIdx + ADD_BATCH);
        for (let i = s.poolIdx; i < end; i++) for (const d of poolDigits[i]) c.push(d);
        children.push({ cells: c, poolIdx: end, removed: s.removed, move: { type: 'add' } });
      }
      for (const ch of children) {
        nodes++;
        let k = ch.poolIdx + ':';
        for (const d of ch.cells) k += d;
        if (seen.has(k)) continue;
        seen.add(k);
        ch.parent = s;
        // победа — поле пустое после хода (даже если в пуле ещё есть числа, как в игре)
        if (ch.move.type === 'pair' && ch.cells.length === 0) return { best: ch, won: true, nodes };
        const np = findPairs(ch.cells).length / 2;
        if (np === 0 && ch.poolIdx >= poolDigits.length) continue; // тупик
        // эвристика: убрано больше, доступных пар больше, поле короче, пул тратится позже
        ch.h = ch.removed * W[0] + Math.min(np, W[4]) * W[1] - ch.cells.length * W[2] +
          (poolDigits.length - ch.poolIdx) * W[3] + (rng ? rng() * W[5] : 0);
        next.push(ch);
        if (ch.removed > best.removed) best = ch;
      }
    }
    next.sort((a, b) => b.h - a.h);
    layer = next.slice(0, width);
  }
  return { best, nodes, timedOut: false };
}

function planOf(node) {
  const out = [];
  for (let n = node; n && n.move; n = n.parent) out.push(n.move);
  return out.reverse();
}

function mulberry(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Основная точка: лучевой поиск с растущей шириной и случайным шумом до победы или конца времени. */
function solveBeam(input) {
  const started = Date.now();
  const deadline = started + (input.budgetMs || 2000);
  const start = input.cells.map((d) => d || 0);
  dropEmptyRows(start);
  const poolDigits = input.pool.map(digitsOf);
  const totalDigits = start.filter(Boolean).length + poolDigits.reduce((s, ds) => s + ds.length, 0);

  const parity = [0, 0, 0, 0, 0, 0];
  for (const d of start) if (d) parity[groupOf(d)] ^= 1;
  for (const ds of poolDigits) for (const d of ds) parity[groupOf(d)] ^= 1;
  const solvable = parity.every((x) => x === 0);

  let best = null, nodes = 0, tries = 0, width = input.width || 60;
  while (Date.now() < deadline) {
    const r = beam(start, poolDigits, totalDigits, width, deadline, tries ? mulberry(tries * 7919) : null);
    nodes += r.nodes; tries++;
    if (!best || r.best.removed > best.removed) best = r.best;
    if (r.won) {
      return { won: true, solvable, plan: planOf(r.best), removed: r.best.removed, totalDigits, nodes, tries, ms: Date.now() - started };
    }
    if (r.timedOut) break;
    width = Math.min(Math.round(width * 1.6), 4000);
  }
  return { won: false, solvable, plan: best ? planOf(best) : [], removed: best ? best.removed : 0, totalDigits, nodes, tries, ms: Date.now() - started };
}

const api = { setWeights: (w) => { W = w; }, solve: solveBeam, solveDfs: solve, findPairs, dropEmptyRows, COLS, ADD_BATCH };
if (typeof module === 'object' && module.exports) module.exports = api;
else root.Solver = api;

// Режим Web Worker
if (typeof self !== 'undefined' && typeof window === 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = function (e) {
    const res = solveBeam(e.data);
    self.postMessage({ id: e.data.id, result: res });
  };
}
})(typeof self !== 'undefined' ? self : this);
