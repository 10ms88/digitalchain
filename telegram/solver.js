// Решатель «Цифровой цепочки»: ищет последовательность ходов, очищающую поле.
//
// Правила (как в игре):
//  • пара — соседние цифры, одинаковые или в сумме 10; соседство — по строке, по столбцу
//    или через перенос строки (между ними в порядке чтения пусто);
//  • после хода полностью пустые строки удаляются;
//  • «Добавить» дописывает копии всех оставшихся цифр (в порядке чтения) сразу за последней цифрой;
//  • победа — поле пустое.
// Перемешивание (случайное) в план не входит.
//
// Поиск — лучевой: на каждом шаге держится width самых перспективных позиций,
// при неудаче ширина растёт, добавляется случайный шум. Ограничен по времени.
//
// Работает как Web Worker (postMessage) и как модуль Node (module.exports).
(function (root) {
'use strict';

const COLS = 10;
const MAX_CELLS = 1000; // технический предел размера поля (как в игре)

/** Убирает полностью пустые строки. 0 — пустая клетка. Мутирует массив. */
function dropEmptyRows(cells) {
  for (let r = Math.ceil(cells.length / COLS) - 1; r >= 0; r--) {
    let empty = true;
    const end = Math.min(cells.length, r * COLS + COLS);
    for (let p = r * COLS; p < end; p++) if (cells[p] !== 0) { empty = false; break; }
    if (empty) cells.splice(r * COLS, COLS);
  }
}

/** Все допустимые пары [p0, q0, p1, q1, ...]. */
function findPairs(cells) {
  const n = cells.length;
  const pairs = [];
  for (let p = 0; p < n; p++) {
    const a = cells[p];
    if (!a) continue;
    // следующая непустая клетка в порядке чтения (та же строка или через перенос)
    for (let q = p + 1; q < n; q++) {
      if (!cells[q]) continue;
      const b = cells[q];
      if (a === b || a + b === 10) pairs.push(p, q);
      break;
    }
    // первая непустая клетка ниже по столбцу, если между ними по порядку чтения есть цифры
    for (let q = p + COLS; q < n; q += COLS) {
      if (!cells[q]) continue;
      const b = cells[q];
      let readingAdjacent = true;
      for (let k = p + 1; k < q; k++) if (cells[k]) { readingAdjacent = false; break; }
      if (!readingAdjacent && (a === b || a + b === 10)) pairs.push(p, q);
      break;
    }
  }
  return pairs;
}

function countFilled(cells) {
  let n = 0;
  for (const d of cells) if (d) n++;
  return n;
}

/** «Добавить»: убрать пустые строки и дописать копии оставшихся цифр. */
function applyAdd(cells) {
  const c = cells.slice();
  dropEmptyRows(c);
  const copies = c.filter(Boolean);
  while (c.length && c[c.length - 1] === 0) c.pop(); // копии — сразу за последней цифрой
  for (const d of copies) c.push(d);
  return c;
}

function mulberry(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function beam(start, width, deadline, rng) {
  const root0 = { cells: start, adds: 0, removed: 0, parent: null, move: null, left: countFilled(start) };
  let layer = [root0];
  const seen = new Set();
  let best = root0;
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
        children.push({ cells: c, adds: s.adds, removed: s.removed + 2, move: { type: 'pair', a: pairs[i], b: pairs[i + 1] } });
      }
      // «Добавить» имеет смысл, когда пар мало; и не даём полю разрастись
      if (pairs.length <= 4 && countFilled(s.cells) * 2 <= MAX_CELLS) {
        children.push({ cells: applyAdd(s.cells), adds: s.adds + 1, removed: s.removed, move: { type: 'add' } });
      }
      for (const ch of children) {
        nodes++;
        ch.parent = s;
        if (ch.move.type === 'pair' && ch.cells.length === 0) { ch.left = 0; return { best: ch, won: true, nodes }; }
        let k = '';
        for (const d of ch.cells) k += d;
        if (seen.has(k)) continue;
        seen.add(k);
        ch.left = countFilled(ch.cells);
        const np = findPairs(ch.cells).length / 2;
        // эвристика: меньше цифр осталось, больше доступных пар, меньше добавлений
        ch.h = -ch.left * 4 + Math.min(np, 8) * 3 - ch.adds * 6 + (rng ? rng() * 3 : 0);
        next.push(ch);
        if (ch.left < best.left || (ch.left === best.left && ch.removed > best.removed)) best = ch;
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

/** input: { cells: number[] (0 — пусто), budgetMs, width? } */
function solve(input) {
  const started = Date.now();
  const deadline = started + (input.budgetMs || 2000);
  const start = input.cells.map((d) => d || 0);
  dropEmptyRows(start);

  let best = null, nodes = 0, tries = 0, width = input.width || 60;
  while (Date.now() < deadline) {
    const r = beam(start, width, deadline, tries ? mulberry(tries * 7919) : null);
    nodes += r.nodes; tries++;
    if (!best || r.best.left < best.left) best = r.best;
    if (r.won) return { won: true, plan: planOf(r.best), nodes, tries, ms: Date.now() - started };
    if (r.timedOut) break;
    width = Math.min(Math.round(width * 1.6), 3000);
  }
  return { won: false, plan: best ? planOf(best) : [], left: best ? best.left : null, nodes, tries, ms: Date.now() - started };
}

const api = { solve, findPairs, dropEmptyRows, applyAdd, COLS, MAX_CELLS };
if (typeof module === 'object' && module.exports) module.exports = api;
else root.Solver = api;

// Режим Web Worker
if (typeof self !== 'undefined' && typeof window === 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = function (e) {
    self.postMessage({ id: e.data.id, result: solve(e.data) });
  };
}
})(typeof self !== 'undefined' ? self : this);
