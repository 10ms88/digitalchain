// «Ходы лидера дня»: запись лучшей победной партии задания дня и её продажа.

import { replayDaily } from './game.js';

/** Проверяет запись партии дня и сохраняет её, если она лучше прежней у этого игрока.
 *  Возвращает итог проигрывания (очки и победу считает сервер, а не игра). */
export async function saveDailyReplay(env, user, name, day, log, seconds) {
  const res = replayDaily(day, log);
  if (!res.ok) return res;
  const better = '(excluded.won > replays.won OR (excluded.won = replays.won AND (excluded.score > replays.score ' +
    'OR (excluded.score = replays.score AND excluded.seconds < replays.seconds))))';
  await env.DB.prepare(
    'INSERT INTO replays (day, user_id, name, won, score, seconds, moves, log, updated_at) ' +
    'VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) ' +
    'ON CONFLICT (day, user_id) DO UPDATE SET ' +
    'name = excluded.name, ' +
    'won = CASE WHEN ' + better + ' THEN excluded.won ELSE replays.won END, ' +
    'score = CASE WHEN ' + better + ' THEN excluded.score ELSE replays.score END, ' +
    'seconds = CASE WHEN ' + better + ' THEN excluded.seconds ELSE replays.seconds END, ' +
    'moves = CASE WHEN ' + better + ' THEN excluded.moves ELSE replays.moves END, ' +
    'log = CASE WHEN ' + better + ' THEN excluded.log ELSE replays.log END, ' +
    'updated_at = CASE WHEN ' + better + ' THEN excluded.updated_at ELSE replays.updated_at END'
  ).bind(day, user.id, name, res.won ? 1 : 0, res.score, seconds, res.moves, log.trim(), Date.now()).run();
  return res;
}

export async function leaderOf(env, day) {
  return env.DB.prepare(
    'SELECT user_id, name, score, seconds, moves, log FROM replays ' +
    'WHERE day = ?1 AND won = 1 ORDER BY score DESC, seconds ASC, updated_at ASC LIMIT 1'
  ).bind(day).first();
}

export async function hasUnlocked(env, userId, day) {
  const row = await env.DB.prepare(
    "SELECT 1 AS ok FROM leader_unlocks u JOIN purchases p ON p.id = u.purchase_id " +
    "WHERE u.user_id = ?1 AND u.day = ?2 AND p.status = 'paid' LIMIT 1"
  ).bind(userId, day).first();
  return !!row;
}

/** GET /api/leader?day= — кто лидер дня; ходы отдаются, только если куплены (или это сам лидер). */
export async function getLeader(url, request, env, authUser, isRecentDay) {
  const day = url.searchParams.get('day');
  if (!isRecentDay(day)) return json({ error: 'bad_day' }, 400);
  const leader = await leaderOf(env, day);
  if (!leader) return json({ day, exists: false });
  const user = await authUser(request, env);
  const own = !!user && user.id === leader.user_id;
  const unlocked = own || (!!user && await hasUnlocked(env, user.id, day));
  return json({
    day, exists: true, own, unlocked,
    name: leader.name, score: leader.score, seconds: leader.seconds, moves: leader.moves,
    log: unlocked ? leader.log : undefined,
  });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}
