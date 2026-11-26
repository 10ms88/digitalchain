// «Ходы лидера дня»: запись партии → лидер → покупка → выдача записи.
// Нужен `npm run dev` и свободный порт 8799 (поддельный Telegram API поднимается здесь).
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dailySetup } from '../src/game.js';

const require = createRequire(import.meta.url);
const Solver = require('../../telegram/solver.js');
const BASE = process.env.API || 'http://localhost:8787';
const vars = readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8');
const token = /BOT_TOKEN\s*=\s*"?([^"\n]+)"?/.exec(vars)[1];
const secret = /WEBHOOK_SECRET\s*=\s*"?([^"\n]+)"?/.exec(vars)[1];

const calls = [];
const mock = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const method = req.url.split('/').pop();
    calls.push({ method, payload: JSON.parse(body || '{}') });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: true, result: method === 'createInvoiceLink' ? 'https://t.me/$x' : true }));
  });
}).listen(8799);

function initDataFor(user) {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify(user) });
  const dcs = [...params.entries()].map(([k, v]) => k + '=' + v).sort().join('\n');
  const key = createHmac('sha256', 'WebAppData').update(token).digest();
  params.set('hash', createHmac('sha256', key).update(dcs).digest('hex'));
  return params.toString();
}
async function api(path, initData, body) {
  const res = await fetch(BASE + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(initData ? { Authorization: 'tma ' + initData } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}
const hook = (u) => fetch(BASE + '/tg/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret }, body: JSON.stringify(u) });
let failed = 0;
function check(name, cond, extra) {
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' → ' + JSON.stringify(extra)));
  if (!cond) failed++;
}

// уникальный «день» в пределах ±1 от сегодня, чтобы не мешать прошлым прогонам — берём завтра
const day = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
const base = 900000 + Math.floor(Math.random() * 9e4);
const A = initDataFor({ id: base, first_name: 'Лидер' });
const B = initDataFor({ id: base + 1, first_name: 'Покупатель' });

let r = await api('/api/leader?day=' + day, B);
const hadLeader = r.data && r.data.exists;

// A проходит задание дня по решателю
const { cells } = dailySetup(day);
const plan = Solver.solve({ cells, budgetMs: 3000 });
check('solver wins daily', plan.won, { left: plan.left });
const log = plan.plan.map((m) => (m.type === 'add' ? 'a' : 'p' + m.a + ',' + m.b)).join(' ');
const moves = plan.plan.filter((m) => m.type === 'pair').length;

// клиент присылает заниженные очки — сервер считает сам
r = await api('/api/score', A, { score: 15 * moves, seconds: 5, moves, won: true, daily: true, day, log, gid: 'gl' + base });
check('daily score accepted', r.status === 200 && !r.data.dailyError, r.data);

r = await api('/api/leaderboard?board=daily&day=' + day, A);
check('daily board uses server-computed score', r.data.me && r.data.me.score > 15 * moves, r.data.me);

// подделка записи не принимается в задание дня
r = await api('/api/score', B, { score: 9999, seconds: 5, moves: 100, won: true, daily: true, day, log: 'p0,1 p0,1', gid: 'gf' + base });
check('forged daily log rejected', r.status === 422 || (r.data && r.data.dailyError), r.data);

r = await api('/api/leader?day=' + day, B);
check('leader exists, moves hidden before purchase', r.data.exists && r.data.unlocked === false && r.data.log === undefined, r.data);
if (!hadLeader) check('leader is A', r.data.name === 'Лидер', r.data);

r = await api('/api/leader?day=' + day, A);
if (!hadLeader) check('leader sees own moves', r.data.own === true && typeof r.data.log === 'string', r.data);

// B покупает ходы лидера
r = await api('/api/invoice', B, { pack: 'lead', day });
check('leader invoice 25⭐', r.status === 200 && calls.at(-1).payload.prices[0].amount === 25, r.data);
const pid = r.data.id;
await hook({ update_id: 1, pre_checkout_query: { id: 'q', from: { id: base + 1 }, currency: 'XTR', total_amount: 25, invoice_payload: pid } });
check('pre_checkout ok', calls.at(-1).payload.ok === true, calls.at(-1));
await hook({ update_id: 2, message: { message_id: 1, chat: { id: base + 1 }, from: { id: base + 1 },
  successful_payment: { currency: 'XTR', total_amount: 25, invoice_payload: pid, telegram_payment_charge_id: 'cl' + base } } });

r = await api('/api/leader?day=' + day, B);
check('after purchase moves are unlocked', r.data.unlocked === true && typeof r.data.log === 'string' && r.data.log.length > 0, r.data);

r = await api('/api/score', B, { score: 15 * moves, seconds: 1, moves, won: true, daily: true, day, log, gid: 'gb' + base });
check('buyer cannot enter daily board with leader moves', r.data.dailyError === 'leader_moves_purchased' && !(r.data.ranks && r.data.ranks.daily), r.data);

r = await api('/api/score', A, { score: 15, seconds: 1, moves: 1, won: false, daily: true, day, gid: 'gn' + base });
check('daily result without move log is not counted', r.data.dailyError === 'log_required', r.data);

r = await api('/api/invoice', B, { pack: 'lead', day: '2001-01-01' });
check('leader invoice for old day rejected', r.status === 400, r.data);

mock.close();
process.exitCode = failed ? 1 : 0;
