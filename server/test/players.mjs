// Проверка статистики игроков (попытки, победы, ходы) на локальном `npm run dev`.
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

const BASE = process.env.API || 'http://localhost:8787';
const token = /BOT_TOKEN\s*=\s*"?([^"\n]+)"?/.exec(readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8'))[1];

function initDataFor(user) {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify(user) });
  const dcs = [...params.entries()].map(([k, v]) => k + '=' + v).sort().join('\n');
  const key = createHmac('sha256', 'WebAppData').update(token).digest();
  params.set('hash', createHmac('sha256', key).update(dcs).digest('hex'));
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
let failed = 0;
function check(name, cond, extra) {
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' → ' + JSON.stringify(extra)));
  if (!cond) failed++;
}

const uid = 700000 + Math.floor(Math.random() * 1e5);
const me = initDataFor({ id: uid, first_name: 'Тестер' });
const g = (n) => 'game-' + uid + '-' + n;

await call('POST', '/api/score', me, { score: 150, seconds: 60, moves: 8, won: false, gid: g(1) });
await call('POST', '/api/score', me, { score: 150, seconds: 60, moves: 8, won: false, gid: g(1) }); // повтор той же партии
await call('POST', '/api/score', me, { score: 400, seconds: 200, moves: 20, won: true, gid: g(2) });
let r = await call('POST', '/api/score', me, { score: 30, seconds: 20, moves: 2, won: false, gid: g(3) });
check('score accepted', r.status === 200, r);

r = await call('GET', '/api/players', me);
check('me: 3 attempts, 1 win, 30 moves (repeat not double-counted)',
  r.status === 200 && r.data.me && r.data.me.games === 3 && r.data.me.wins === 1 && r.data.me.moves === 30, r.data.me);
check('players sorted by moves', r.data.top.every((p, i, a) => i === 0 || a[i - 1].moves >= p.moves), r.data.top.slice(0, 5));

r = await call('GET', '/api/players?sort=games', null);
check('public view sorted by attempts', r.status === 200 && r.data.me === null &&
  r.data.top.every((p, i, a) => i === 0 || a[i - 1].games >= p.games), r.data.top.slice(0, 5));

process.exitCode = failed ? 1 : 0;
