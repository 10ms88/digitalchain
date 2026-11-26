// Проверка магазина на локальном `npm run dev` с поддельным Telegram API на :8799
// (в .dev.vars: TG_API_BASE="http://localhost:8799", WEBHOOK_SECRET="local-webhook-secret").
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const BASE = process.env.API || 'http://localhost:8787';
const vars = readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8');
const token = /BOT_TOKEN\s*=\s*"?([^"\n]+)"?/.exec(vars)[1];
const secret = /WEBHOOK_SECRET\s*=\s*"?([^"\n]+)"?/.exec(vars)[1];

// ─── поддельный Telegram Bot API ───
const calls = [];
const mock = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const method = req.url.split('/').pop();
    const payload = JSON.parse(body || '{}');
    calls.push({ method, payload });
    const result = method === 'createInvoiceLink' ? 'https://t.me/$test_invoice' : true;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: true, result }));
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
async function hook(update, sec = secret) {
  const res = await fetch(BASE + '/tg/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': sec },
    body: JSON.stringify(update),
  });
  return res.status;
}
const last = (m) => [...calls].reverse().find((c) => c.method === m);

let failed = 0;
function check(name, cond, extra) {
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' → ' + JSON.stringify(extra)));
  if (!cond) failed++;
}

const uid = 5000 + Math.floor(Math.random() * 1e6);
const me = initDataFor({ id: uid, first_name: 'Покупатель' });

let r = await api('/api/packs');
check('packs listed', r.status === 200 && r.data.packs.length === 6 && r.data.packs.some((p) => p.kind === 'hints'), r);

r = await api('/api/invoice', null, { pack: 's5' });
check('invoice needs auth', r.status === 401, r);

r = await api('/api/invoice', me, { pack: 'nope' });
check('unknown pack rejected', r.status === 400, r);

r = await api('/api/invoice', me, { pack: 's15' });
const inv = last('createInvoiceLink');
check('invoice created in XTR', r.status === 200 && r.data.link && inv.payload.currency === 'XTR' &&
  inv.payload.prices[0].amount === 35 && inv.payload.payload === r.data.id, { r, inv });
const purchaseId = r.data.id;

check('webhook rejects bad secret', (await hook({ update_id: 1 }, 'wrong')) === 403);

await hook({ update_id: 2, pre_checkout_query: { id: 'q1', from: { id: uid }, currency: 'XTR', total_amount: 1, invoice_payload: purchaseId } });
check('pre_checkout wrong amount → ok:false', last('answerPreCheckoutQuery').payload.ok === false, last('answerPreCheckoutQuery'));

await hook({ update_id: 3, pre_checkout_query: { id: 'q2', from: { id: uid + 1 }, currency: 'XTR', total_amount: 35, invoice_payload: purchaseId } });
check('pre_checkout other user → ok:false', last('answerPreCheckoutQuery').payload.ok === false);

await hook({ update_id: 4, pre_checkout_query: { id: 'q3', from: { id: uid }, currency: 'XTR', total_amount: 35, invoice_payload: purchaseId } });
check('pre_checkout valid → ok:true', last('answerPreCheckoutQuery').payload.ok === true, last('answerPreCheckoutQuery'));

r = await api('/api/claim', me, {});
check('nothing to claim before payment', r.status === 200 && r.data.shuffles === 0, r);

const paid = { update_id: 5, message: { message_id: 10, chat: { id: uid }, from: { id: uid },
  successful_payment: { currency: 'XTR', total_amount: 35, invoice_payload: purchaseId, telegram_payment_charge_id: 'ch_' + uid } } };
await hook(paid);
check('thank-you message sent', /\+15/.test(last('sendMessage').payload.text), last('sendMessage'));
await hook({ ...paid, update_id: 6 }); // повторная доставка

r = await api('/api/claim', me, {});
check('claim gives 15 once', r.status === 200 && r.data.shuffles === 15, r);
r = await api('/api/claim', me, {});
check('second claim gives 0', r.status === 200 && r.data.shuffles === 0, r);

await hook({ update_id: 7, pre_checkout_query: { id: 'q4', from: { id: uid }, currency: 'XTR', total_amount: 35, invoice_payload: purchaseId } });
check('paid invoice cannot be paid again', last('answerPreCheckoutQuery').payload.ok === false);

await hook({ update_id: 8, message: { message_id: 11, chat: { id: uid }, from: { id: uid }, text: '/paysupport' } });
check('/paysupport answered', /проблем/i.test(last('sendMessage').payload.text));

// подсказки: покупка h5 → claim выдаёт hints: 5, а не shuffles
r = await api('/api/invoice', me, { pack: 'h5' });
const hintId = r.data.id;
check('hint invoice priced 10', last('createInvoiceLink').payload.prices[0].amount === 10, last('createInvoiceLink'));
await hook({ update_id: 9, pre_checkout_query: { id: 'q5', from: { id: uid }, currency: 'XTR', total_amount: 10, invoice_payload: hintId } });
await hook({ update_id: 10, message: { message_id: 12, chat: { id: uid }, from: { id: uid },
  successful_payment: { currency: 'XTR', total_amount: 10, invoice_payload: hintId, telegram_payment_charge_id: 'chh_' + uid } } });
check('hint thank-you mentions 💡', /💡/.test(last('sendMessage').payload.text), last('sendMessage'));
r = await api('/api/claim', me, {});
check('claim gives 5 hints, 0 shuffles', r.data.hints === 5 && r.data.shuffles === 0 && r.data.solutions === 0, r);

mock.close();
process.exitCode = failed ? 1 : 0;
