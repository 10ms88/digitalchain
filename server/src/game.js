// Правила «Цифровой цепочки» на сервере — для проверки записей партий задания дня.
// Должны в точности совпадать с telegram/app.js: раскладка дня, соседство, очки, перемешивание.
//
// Формат записи (log) — токены через пробел:
//   p<a>,<b>  — убрать пару клеток a и b
//   a         — «Добавить» (копии оставшихся на поле цифр в конец)
//   s<seed>   — перемешать (зерно генератора, чтобы результат воспроизводился)
//   x         — ошибочный ход (сбрасывает серию)

export const NUMBER_POOL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 11, 12, 13, 14, 15, 16, 17, 18, 19];
const COLS = 10;
const MAX_CELLS = 1000; // как в игре
const MAX_LOG = 4000;

export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function seededShuffle(arr, seed) {
  const a = arr.slice();
  let s = (seed >>> 0) || 1;
  for (let i = a.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

/** Генератор для перемешивания поля (mulberry32) — тот же, что в игре. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function dailySetup(day) {
  const seed = hashSeed(day);
  const cells = [];
  for (const v of seededShuffle(NUMBER_POOL, seed)) for (const ch of String(v)) cells.push(+ch);
  return { cells };
}

function filled(cells, p) { return p >= 0 && p < cells.length && cells[p] !== null; }

function areAdjacent(cells, pA, pB) {
  if (pA === pB) return false;
  const aR = Math.floor(pA / COLS), aC = pA % COLS;
  const bR = Math.floor(pB / COLS), bC = pB % COLS;
  if (aR === bR) {
    for (let c = Math.min(aC, bC) + 1; c < Math.max(aC, bC); c++) if (filled(cells, aR * COLS + c)) return false;
    return true;
  }
  if (aC === bC) {
    for (let r = Math.min(aR, bR) + 1; r < Math.max(aR, bR); r++) if (filled(cells, r * COLS + aC)) return false;
    return true;
  }
  for (let p = Math.min(pA, pB) + 1; p < Math.max(pA, pB); p++) if (filled(cells, p)) return false;
  return true;
}

function removeEmptyRows(cells) {
  let removed = 0;
  for (let r = Math.ceil(cells.length / COLS) - 1; r >= 0; r--) {
    let empty = true;
    for (let c = 0; c < COLS; c++) if (filled(cells, r * COLS + c)) { empty = false; break; }
    if (empty) { cells.splice(r * COLS, COLS); removed++; }
  }
  return removed;
}

/** Перемешивает значения непустых клеток — как shuffle() в игре. */
export function shuffleCells(cells, seed) {
  const rng = mulberry32(seed);
  const pos = [];
  const vals = [];
  for (let p = 0; p < cells.length; p++) if (cells[p] !== null) { pos.push(p); vals.push(cells[p]); }
  for (let i = vals.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = vals[i]; vals[i] = vals[j]; vals[j] = t;
  }
  pos.forEach((p, i) => { cells[p] = vals[i]; });
}

/** Проигрывает запись партии задания дня. Возвращает итог или { ok: false, error }. */
export function replayDaily(day, log) {
  if (typeof log !== 'string' || log.length > MAX_LOG) return { ok: false, error: 'bad_log' };
  const { cells: startCells } = dailySetup(day);
  const cells = startCells.slice();
  let score = 0, combo = 0, moves = 0, won = false;
  const tokens = log.trim() ? log.trim().split(/\s+/) : [];

  for (let i = 0; i < tokens.length; i++) {
    if (won) return { ok: false, error: 'moves_after_win' };
    const t = tokens[i];
    if (t === 'x') { combo = 0; continue; }
    if (t === 'a') {
      // «Добавить»: копии всех оставшихся цифр в конец (без ограничения числа нажатий)
      combo = 0;
      removeEmptyRows(cells);
      const copies = cells.filter((c) => c !== null);
      while (cells.length && cells[cells.length - 1] === null) cells.pop(); // сразу за последней цифрой
      if (cells.length + copies.length > MAX_CELLS) return { ok: false, error: 'field_too_big', at: i };
      for (const d of copies) cells.push(d);
      continue;
    }
    let m = /^s(\d{1,10})$/.exec(t);
    if (m) { shuffleCells(cells, Number(m[1]) >>> 0); combo = 0; continue; }
    m = /^p(\d{1,4}),(\d{1,4})$/.exec(t);
    if (m) {
      const a = Number(m[1]), b = Number(m[2]);
      if (!filled(cells, a) || !filled(cells, b) || !areAdjacent(cells, a, b)) return { ok: false, error: 'illegal_pair', at: i };
      const da = cells[a], db = cells[b];
      if (!(da === db || da + db === 10)) return { ok: false, error: 'illegal_pair', at: i };
      cells[a] = null; cells[b] = null;
      moves++; combo++;
      score += 10 + combo * 5;
      if (!cells.some((c) => c !== null)) { won = true; continue; }
      removeEmptyRows(cells);
      continue;
    }
    return { ok: false, error: 'bad_token', at: i };
  }
  return { ok: true, score, moves, won, tokens: tokens.length };
}
