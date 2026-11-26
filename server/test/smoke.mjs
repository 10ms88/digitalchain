// Проверка сервера на локальном `npm run dev`. Подписывает initData тестовым токеном из .dev.vars.
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

const BASE = process.env.API || 'http://localhost:8787';
const token = /BOT_TOKEN\s*=\s*"?([^"\n]+)"?/.exec(readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8'))[1];

function initDataFor(user, authDate = Math.floor(Date.now() / 1000)) {
  const params = new URLSearchParams({ auth_date: String(authDate), query_id: 'test', user: JSON.stringify(user) });
  const dcs = [...params.entries()].map(([k, v]) => k + '=' + v).sort().join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  params.set('hash', createHmac('sha256', secret).update(dcs).digest('hex'));
  return params.toString();
}

async function call(method, path, initData, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(initData ? { Authorization: 'tma ' + initData } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

const today = new Date().toISOString().slice(0, 10);
const alice = initDataFor({ id: 1001, first_name: 'Алиса', username: 'alice' });
const bob = initDataFor({ id: 1002, first_name: 'Боб' });
let failed = 0;
function check(name, cond, extra) {
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' → ' + JSON.stringify(extra)));
  if (!cond) failed++;
}

let r = await call('POST', '/api/score', alice, { score: 300, seconds: 120, moves: 12, won: true, daily: true, day: today });
check('alice daily score saved', r.status === 200 && r.data.ranks.classic.rank >= 1 && r.data.ranks.daily, r);

r = await call('POST', '/api/score', bob, { score: 500, seconds: 200, moves: 15, won: false });
check('bob classic score saved', r.status === 200, r);

r = await call('POST', '/api/score', alice, { score: 100, seconds: 50, moves: 6 });
check('lower score keeps best', r.status === 200 && r.data.ranks.classic.score === 300, r);

r = await call('GET', '/api/leaderboard?board=classic', alice);
check('classic order bob > alice', r.status === 200 && r.data.top[0].name === 'Боб' && r.data.me.rank === 2, r);

r = await call('GET', '/api/leaderboard?board=daily&day=' + today, null);
check('daily public view', r.status === 200 && r.data.top.length >= 1 && r.data.me === null, r);

r = await call('POST', '/api/score', alice.replace(/hash=\w+/, 'hash=' + 'a'.repeat(64)), { score: 10, seconds: 1, moves: 0 });
check('forged hash rejected', r.status === 401, r);

r = await call('POST', '/api/score', initDataFor({ id: 1003, first_name: 'Old' }, 1000), { score: 15, seconds: 5, moves: 1 });
check('stale initData rejected', r.status === 401, r);

r = await call('POST', '/api/score', alice, { score: 999999, seconds: 10, moves: 10 });
check('impossible score rejected', r.status === 422, r);

r = await call('POST', '/api/score', alice, { score: 30, seconds: 10, moves: 1, daily: true, day: '2001-01-01' });
check('old daily rejected', r.status === 422, r);

process.exitCode = failed ? 1 : 0;
