// Сервер «Цифровой цепочки» (Cloudflare Worker + D1): таблица лидеров и покупки за Telegram Stars.
//
// GET  /api/leaderboard?board=classic|daily&day=YYYY-MM-DD  — топ и место игрока
// POST /api/score  { score, seconds, moves, won, daily, day, gid } — сохранить результат партии
// GET  /api/players?sort=moves|games — игроки: попытки, победы, ходы
// GET  /api/packs, POST /api/invoice, POST /api/claim, POST /tg/webhook — магазин (см. shop.js)
//
// Игрок определяется по Telegram initData из заголовка «Authorization: tma <initData>».
// Подпись проверяется секретом BOT_TOKEN, поэтому подделать чужого игрока нельзя.

import { getPacks, postInvoice, postClaim, handleWebhook } from './shop.js';
import { saveDailyReplay, getLeader, hasUnlocked } from './leader.js';

const TOP_LIMIT = 50;
const AUTH_MAX_AGE = 24 * 60 * 60; // initData старше суток не принимаем

// «Добавить» не ограничено, поэтому ходов может быть много; предел — от размера поля.
// За ход 10 + 5 × серия очков.
const MAX_MOVES = 5000;
function maxScoreFor(moves) { return 10 * moves + 5 * moves * (moves + 1) / 2; }

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);
    try {
      let res;
      if (url.pathname === '/api/leaderboard' && request.method === 'GET') {
        res = await getLeaderboard(url, request, env);
      } else if (url.pathname === '/api/score' && request.method === 'POST') {
        res = await postScore(request, env);
      } else if (url.pathname === '/api/players' && request.method === 'GET') {
        res = await getPlayers(url, request, env);
      } else if (url.pathname === '/api/leader' && request.method === 'GET') {
        res = await getLeader(url, request, env, authUser, isRecentDay);
      } else if (url.pathname === '/api/packs' && request.method === 'GET') {
        res = getPacks(env);
      } else if (url.pathname === '/api/invoice' && request.method === 'POST') {
        res = await postInvoice(request, env, authUser);
      } else if (url.pathname === '/api/claim' && request.method === 'POST') {
        res = await postClaim(request, env, authUser);
      } else if (url.pathname === '/tg/webhook' && request.method === 'POST') {
        return await handleWebhook(request, env);
      } else if (url.pathname === '/' || url.pathname === '/health') {
        res = json({ ok: true });
      } else {
        res = json({ error: 'not_found' }, 404);
      }
      for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
      return res;
    } catch (e) {
      console.error(e);
      return json({ error: 'server_error' }, 500, cors);
    }
  },
};

// ─── Эндпоинты ──────────────────────────────────────────────────────

async function getLeaderboard(url, request, env) {
  const board = boardKey(url.searchParams.get('board'), url.searchParams.get('day'));
  if (!board) return json({ error: 'bad_board' }, 400);

  const { results } = await env.DB.prepare(
    `SELECT user_id, name, username, score, seconds FROM scores
     WHERE board = ?1 ORDER BY score DESC, seconds ASC, updated_at ASC LIMIT ?2`
  ).bind(board, TOP_LIMIT).all();

  const top = results.map((r, i) => ({
    rank: i + 1, name: r.name, username: r.username, score: r.score, seconds: r.seconds, id: r.user_id,
  }));

  let me = null;
  const user = await authUser(request, env);
  if (user) me = await rankOf(env, board, user.id);

  const total = (await env.DB.prepare('SELECT COUNT(*) AS n FROM scores WHERE board = ?1').bind(board).first()).n;
  return json({ board, total, top, me });
}

async function postScore(request, env) {
  const user = await authUser(request, env);
  if (!user) return json({ error: 'unauthorized' }, 401);

  let body;
  try { body = await request.json(); } catch (e) { return json({ error: 'bad_json' }, 400); }

  const score = int(body.score);
  const seconds = int(body.seconds);
  const moves = int(body.moves);
  if (score === null || seconds === null || moves === null) return json({ error: 'bad_fields' }, 400);
  if (moves < 0 || moves > MAX_MOVES || score < 0 || score > maxScoreFor(moves) || score < 15 * moves || seconds < 0) {
    return json({ error: 'implausible' }, 422);
  }

  const boards = ['classic'];
  let dailyScore = score, dailyMoves = moves, dailyError = null;
  if (body.daily) {
    if (!isRecentDay(body.day)) return json({ error: 'bad_day' }, 422);
    if (await hasUnlocked(env, user.id, body.day)) {
      // Купил ходы лидера на этот день — партия не идёт в таблицу дня и не может стать лидерской
      dailyError = 'leader_moves_purchased';
    } else if (typeof body.log === 'string') {
      // Запись ходов: сервер сам проигрывает партию и считает очки задания дня
      const rep = await saveDailyReplay(env, user, displayName(user), body.day, body.log, seconds);
      if (rep.ok) {
        dailyScore = rep.score;
        dailyMoves = rep.moves;
        boards.push('daily:' + body.day);
      } else {
        dailyError = rep.error;
      }
    } else {
      dailyError = 'log_required'; // без записи ходов результат дня не проверить
    }
  }

  const name = displayName(user);
  const now = Date.now();
  const stmt = env.DB.prepare(
    `INSERT INTO scores (board, user_id, name, username, score, seconds, moves, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
     ON CONFLICT (board, user_id) DO UPDATE SET
       name = excluded.name,
       username = excluded.username,
       score = CASE WHEN excluded.score > scores.score
                     OR (excluded.score = scores.score AND excluded.seconds < scores.seconds)
                    THEN excluded.score ELSE scores.score END,
       seconds = CASE WHEN excluded.score > scores.score
                     OR (excluded.score = scores.score AND excluded.seconds < scores.seconds)
                    THEN excluded.seconds ELSE scores.seconds END,
       moves = CASE WHEN excluded.score > scores.score THEN excluded.moves ELSE scores.moves END,
       updated_at = CASE WHEN excluded.score > scores.score
                     OR (excluded.score = scores.score AND excluded.seconds < scores.seconds)
                    THEN excluded.updated_at ELSE scores.updated_at END`
  );
  // Статистика игрока; gid защищает от двойного учёта при повторной отправке
  const gid = typeof body.gid === 'string' && /^[\w-]{6,40}$/.test(body.gid) ? body.gid : null;
  const same = 'excluded.last_gid IS NOT NULL AND excluded.last_gid = players.last_gid';
  const playerStmt = env.DB.prepare(
    'INSERT INTO players (user_id, name, username, games, wins, moves, last_gid, updated_at) ' +
    'VALUES (?1, ?2, ?3, 1, ?4, ?5, ?6, ?7) ' +
    'ON CONFLICT (user_id) DO UPDATE SET ' +
    'name = excluded.name, username = excluded.username, ' +
    'games = players.games + CASE WHEN ' + same + ' THEN 0 ELSE 1 END, ' +
    'wins = players.wins + CASE WHEN ' + same + ' THEN 0 ELSE excluded.wins END, ' +
    'moves = players.moves + CASE WHEN ' + same + ' THEN 0 ELSE excluded.moves END, ' +
    'last_gid = excluded.last_gid, updated_at = excluded.updated_at'
  ).bind(user.id, name, user.username || null, body.won ? 1 : 0, moves, gid, now);
  const scoreStmts = boards
    .map((b) => b.startsWith('daily:')
      ? { b, sc: dailyScore, mv: dailyMoves }
      : { b, sc: score, mv: moves })
    .filter((x) => x.sc > 0)
    .map((x) => stmt.bind(x.b, user.id, name, user.username || null, x.sc, seconds, x.mv, now));
  await env.DB.batch(scoreStmts.concat([playerStmt]));

  const ranks = {};
  if (score > 0) for (const b of boards) ranks[b.startsWith('daily:') ? 'daily' : 'classic'] = await rankOf(env, b, user.id);
  return json({ ok: true, ranks, dailyError: dailyError || undefined });
}

async function getPlayers(url, request, env) {
  const sort = url.searchParams.get('sort') === 'games' ? 'games' : 'moves';
  const order = sort === 'games' ? 'games DESC, moves DESC' : 'moves DESC, games ASC';
  const { results } = await env.DB.prepare(
    'SELECT user_id, name, games, wins, moves FROM players ORDER BY ' + order + ', updated_at ASC LIMIT ?1'
  ).bind(TOP_LIMIT).all();
  const top = results.map((r, i) => ({ rank: i + 1, id: r.user_id, name: r.name, games: r.games, wins: r.wins, moves: r.moves }));

  let me = null;
  const user = await authUser(request, env);
  if (user) {
    const row = await env.DB.prepare('SELECT games, wins, moves FROM players WHERE user_id = ?1').bind(user.id).first();
    if (row) {
      const better = sort === 'games'
        ? await env.DB.prepare('SELECT COUNT(*) AS n FROM players WHERE games > ?1 OR (games = ?1 AND moves > ?2)').bind(row.games, row.moves).first()
        : await env.DB.prepare('SELECT COUNT(*) AS n FROM players WHERE moves > ?1 OR (moves = ?1 AND games < ?2)').bind(row.moves, row.games).first();
      me = { rank: better.n + 1, games: row.games, wins: row.wins, moves: row.moves };
    }
  }
  const total = (await env.DB.prepare('SELECT COUNT(*) AS n FROM players').first()).n;
  return json({ sort, total, top, me });
}

async function rankOf(env, board, userId) {
  const row = await env.DB.prepare(
    'SELECT score, seconds, updated_at FROM scores WHERE board = ?1 AND user_id = ?2'
  ).bind(board, userId).first();
  if (!row) return null;
  const better = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM scores WHERE board = ?1 AND (score > ?2
       OR (score = ?2 AND seconds < ?3)
       OR (score = ?2 AND seconds = ?3 AND updated_at < ?4))`
  ).bind(board, row.score, row.seconds, row.updated_at).first();
  return { rank: better.n + 1, score: row.score, seconds: row.seconds };
}

// ─── Проверка Telegram initData ─────────────────────────────────────
// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app

async function authUser(request, env) {
  const header = request.headers.get('Authorization') || '';
  if (!header.startsWith('tma ') || !env.BOT_TOKEN) return null;
  const initData = header.slice(4);
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');

  const dataCheckString = [...params.entries()]
    .map(([k, v]) => k + '=' + v)
    .sort()
    .join('\n');

  const secret = await hmac(enc('WebAppData'), enc(env.BOT_TOKEN));
  const expected = toHex(await hmac(secret, enc(dataCheckString)));
  if (!timingSafeEqual(expected, hash)) return null;

  const authDate = Number(params.get('auth_date'));
  if (!authDate || Date.now() / 1000 - authDate > AUTH_MAX_AGE) return null;

  try {
    const user = JSON.parse(params.get('user') || 'null');
    return user && Number.isInteger(user.id) ? user : null;
  } catch (e) {
    return null;
  }
}

async function hmac(keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, dataBytes));
}
function enc(s) { return new TextEncoder().encode(s); }
function toHex(bytes) { return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(''); }
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ─── Вспомогательное ────────────────────────────────────────────────

function boardKey(board, day) {
  if (board === 'classic' || !board) return 'classic';
  if (board === 'daily' && isRecentDay(day)) return 'daily:' + day;
  return null;
}

/** Дата задания дня: сегодня ±1 день по UTC (у игроков разные часовые пояса). */
function isRecentDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const t = Date.parse(day + 'T12:00:00Z');
  return Number.isFinite(t) && Math.abs(Date.now() - t) <= 2 * 24 * 60 * 60 * 1000;
}

function displayName(u) {
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ').trim();
  return (name || u.username || 'Player').slice(0, 40);
}

function int(v) { return Number.isInteger(v) ? v : null; }

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const ok = allowed.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin : allowed[0] || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}
