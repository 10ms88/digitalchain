// Покупки за Telegram Stars: перемешивания 🔀, подсказки 💡 и «решение партии» 🧭.
//
// 1. Игра: POST /api/invoice { pack } → сервер создаёт запись purchases (pending)
//    и счёт через createInvoiceLink (валюта XTR) → игра открывает его Telegram.WebApp.openInvoice.
// 2. Telegram шлёт на /tg/webhook pre_checkout_query → сервер сверяет покупку и подтверждает.
// 3. После оплаты приходит message.successful_payment → покупка помечается paid.
// 4. Игра: POST /api/claim → сервер один раз выдаёт оплаченные 🔀 (claimed_at).
//
// Повторная выдача невозможна: claimed_at ставится атомарно, charge_id уникален.

// kind — что выдаётся, amount — сколько. В базе количество хранится в колонке shuffles,
// тип восстанавливается по id пакета, поэтому id пакетов менять нельзя (только добавлять новые).
export const PACKS = {
  s5:   { kind: 'shuffles',  amount: 5,  stars: 15, title: '5 перемешиваний' },
  s15:  { kind: 'shuffles',  amount: 15, stars: 35, title: '15 перемешиваний' },
  s40:  { kind: 'shuffles',  amount: 40, stars: 75, title: '40 перемешиваний' },
  h5:   { kind: 'hints',     amount: 5,  stars: 10, title: '5 подсказок' },
  h20:  { kind: 'hints',     amount: 20, stars: 30, title: '20 подсказок' },
  sol1: { kind: 'solutions', amount: 1,  stars: 40, title: 'Решение партии' },
  lead: { kind: 'leader',    amount: 1,  stars: 25, title: 'Ходы лидера дня' },
};

const KIND_TEXT = {
  shuffles: (n) => '🔀 × ' + n + ' для игры «Цифровая цепочка». Перемешивания не сгорают и копятся между партиями.',
  hints: (n) => '💡 × ' + n + ': каждая подсказка показывает лучший следующий ход по алгоритму прохождения. Не сгорают.',
  solutions: () => '🧭 Решение партии: игра ведёт вас ход за ходом до конца партии. Включается в любой момент.',
  leader: () => '🏆 Победная партия лидера задания дня — ход за ходом. Пройдите задание так же, как лидер.',
};
const KIND_EMOJI = { shuffles: '🔀', hints: '💡', solutions: '🧭', leader: '🏆' };

export function getPacks() {
  return json({
    packs: Object.entries(PACKS).map(([id, p]) => ({
      id, kind: p.kind, amount: p.amount, stars: p.stars, title: p.title,
      shuffles: p.kind === 'shuffles' ? p.amount : 0, // для старых версий игры
    })),
  });
}

export async function postInvoice(request, env, authUser) {
  const user = await authUser(request, env);
  if (!user) return json({ error: 'unauthorized' }, 401);
  let body;
  try { body = await request.json(); } catch (e) { return json({ error: 'bad_json' }, 400); }
  const pack = PACKS[body && body.pack];
  if (!pack) return json({ error: 'bad_pack' }, 400);

  // Ходы лидера: продаются на конкретный день, и только если лидер (победная партия) есть
  if (pack.kind === 'leader') {
    if (!isRecentDayLocal(body.day)) return json({ error: 'bad_day' }, 400);
    const leader = await env.DB.prepare('SELECT user_id FROM replays WHERE day = ?1 AND won = 1 LIMIT 1').bind(body.day).first();
    if (!leader) return json({ error: 'no_leader' }, 409);
  }

  const id = crypto.randomUUID();
  if (pack.kind === 'leader') {
    await env.DB.prepare('INSERT INTO leader_unlocks (purchase_id, user_id, day) VALUES (?1, ?2, ?3)')
      .bind(id, user.id, body.day).run();
  }
  await env.DB.prepare(
    `INSERT INTO purchases (id, user_id, pack, stars, shuffles, status, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, 'pending', ?6)`
  ).bind(id, user.id, body.pack, pack.stars, pack.amount, Date.now()).run();

  const link = await tg(env, 'createInvoiceLink', {
    title: pack.title,
    description: KIND_TEXT[pack.kind](pack.amount),
    payload: id,
    currency: 'XTR',
    prices: [{ label: pack.title, amount: pack.stars }],
  });
  return json({ link, id });
}

export async function postClaim(request, env, authUser) {
  const user = await authUser(request, env);
  if (!user) return json({ error: 'unauthorized' }, 401);
  const { results } = await env.DB.prepare(
    `UPDATE purchases SET claimed_at = ?1
     WHERE user_id = ?2 AND status = 'paid' AND claimed_at IS NULL
     RETURNING pack, shuffles AS amount`
  ).bind(Date.now(), user.id).all();
  const out = { shuffles: 0, hints: 0, solutions: 0, purchases: results.length };
  for (const row of results) {
    const kind = (PACKS[row.pack] && PACKS[row.pack].kind) || 'shuffles';
    if (kind in out) out[kind] += row.amount;
  }
  return json(out);
}

// ─── Webhook бота ───────────────────────────────────────────────────

export async function handleWebhook(request, env) {
  if (!env.WEBHOOK_SECRET || request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.WEBHOOK_SECRET) {
    return new Response('forbidden', { status: 403 });
  }
  let update;
  try { update = await request.json(); } catch (e) { return new Response('ok'); }

  try {
    if (update.pre_checkout_query) await onPreCheckout(env, update.pre_checkout_query);
    else if (update.message && update.message.successful_payment) await onPaid(env, update.message);
    else if (update.message) await onMessage(env, update.message);
  } catch (e) {
    // Telegram повторит запрос, если ответить ошибкой; для pre_checkout это важно — пусть повторит
    console.error('webhook error', e);
    if (update.pre_checkout_query || (update.message && update.message.successful_payment)) {
      return new Response('error', { status: 500 });
    }
  }
  return new Response('ok');
}

async function onPreCheckout(env, q) {
  const row = await env.DB.prepare('SELECT * FROM purchases WHERE id = ?1').bind(q.invoice_payload).first();
  const ok = !!row && row.status === 'pending' && row.user_id === q.from.id &&
    q.currency === 'XTR' && q.total_amount === row.stars;
  await tg(env, 'answerPreCheckoutQuery', ok
    ? { pre_checkout_query_id: q.id, ok: true }
    : { pre_checkout_query_id: q.id, ok: false, error_message: 'Счёт устарел. Откройте магазин в игре и попробуйте ещё раз.' });
}

async function onPaid(env, message) {
  const sp = message.successful_payment;
  const res = await env.DB.prepare(
    `UPDATE purchases SET status = 'paid', charge_id = ?1, paid_at = ?2
     WHERE id = ?3 AND status = 'pending'`
  ).bind(sp.telegram_payment_charge_id, Date.now(), sp.invoice_payload).run();

  if (!res.meta.changes) {
    const row = await env.DB.prepare('SELECT status FROM purchases WHERE id = ?1').bind(sp.invoice_payload).first();
    if (row && row.status === 'paid') return; // повторная доставка — уже учтено
    console.error('payment for unknown purchase', sp.invoice_payload, sp.telegram_payment_charge_id);
    await notifyAdmin(env, '⚠️ Оплата без покупки: ' + sp.invoice_payload + ' charge ' + sp.telegram_payment_charge_id +
      ' от ' + message.from.id + ', ' + sp.total_amount + '⭐');
    return;
  }
  const row = await env.DB.prepare('SELECT pack, shuffles FROM purchases WHERE id = ?1').bind(sp.invoice_payload).first();
  const kind = (PACKS[row.pack] && PACKS[row.pack].kind) || 'shuffles';
  await tg(env, 'sendMessage', {
    chat_id: message.chat.id,
    text: kind === 'leader'
      ? 'Спасибо за покупку! 🏆 Ходы лидера открыты — откройте задание дня в игре.'
      : kind === 'solutions'
      ? 'Спасибо за покупку! 🧭 Решение партии уже ждёт вас в игре.'
      : 'Спасибо за покупку! +' + row.shuffles + ' ' + KIND_EMOJI[kind] + ' уже ждут вас в игре.',
    reply_markup: playKeyboard(env),
  }).catch((e) => console.error(e));
}

async function onMessage(env, m) {
  const text = (m.text || '').trim();
  const cmd = text.split(/\s+/)[0].replace(/@\w+$/, '').toLowerCase();
  const isAdmin = env.ADMIN_CHAT_ID && String(m.from && m.from.id) === String(env.ADMIN_CHAT_ID);

  if (cmd === '/start') {
    return reply(env, m, '🔢 Цифровая цепочка — убирайте пары соседних цифр: одинаковые или в сумме 10.\n\nНажмите «Играть», чтобы начать.', playKeyboard(env));
  }
  if (cmd === '/terms') {
    return reply(env, m,
      'Условия покупок\n\n' +
      '• В игре продаются перемешивания 🔀, подсказки 💡 и решение партии 🧭 за Telegram Stars. Это цифровые товары, они зачисляются сразу после оплаты.\n' +
      '• Подсказки и решение строит алгоритм по известным будущим цифрам. Перемешивание в расчёт не входит; если путь к победе не найден, подсказка покажет лучший найденный ход.\n' +
      '• Купленное не сгорает и хранится в вашем аккаунте Telegram.\n' +
      '• Если покупка не пришла или списание прошло по ошибке, напишите /paysupport — вернём звёзды или зачислим покупку.');
  }
  if (cmd === '/paysupport') {
    return reply(env, m, 'Опишите проблему с покупкой одним сообщением: что купили и когда. Разработчик получит его и ответит в этом чате.');
  }
  if (isAdmin && cmd === '/refund') {
    // /refund <user_id> <telegram_payment_charge_id>
    const [, userId, chargeId] = text.split(/\s+/);
    try {
      await tg(env, 'refundStarPayment', { user_id: Number(userId), telegram_payment_charge_id: chargeId });
      await env.DB.prepare(`UPDATE purchases SET status = 'refunded' WHERE charge_id = ?1`).bind(chargeId).run();
      return reply(env, m, '✅ Возврат выполнен');
    } catch (e) {
      return reply(env, m, '❌ ' + e.message);
    }
  }
  if (isAdmin && cmd === '/purchases') {
    const { results } = await env.DB.prepare(
      `SELECT user_id, pack, stars, status, charge_id, claimed_at FROM purchases
       WHERE status != 'pending' ORDER BY paid_at DESC LIMIT 15`
    ).all();
    return reply(env, m, results.length
      ? results.map((r) => r.user_id + ' · ' + r.pack + ' · ' + r.stars + '⭐ · ' + r.status + (r.claimed_at ? ' · выдано' : '') + '\n' + r.charge_id).join('\n\n')
      : 'Оплаченных покупок пока нет.');
  }

  // Любое другое сообщение пересылаем разработчику (поддержка)
  if (env.ADMIN_CHAT_ID && !isAdmin && text) {
    await tg(env, 'forwardMessage', { chat_id: env.ADMIN_CHAT_ID, from_chat_id: m.chat.id, message_id: m.message_id })
      .catch((e) => console.error(e));
    await tg(env, 'sendMessage', { chat_id: env.ADMIN_CHAT_ID, text: 'Ответить: user_id ' + m.from.id + (m.from.username ? ' @' + m.from.username : '') })
      .catch(() => {});
  }
}

// ─── Вспомогательное ────────────────────────────────────────────────

function playKeyboard(env) {
  return env.APP_URL ? { inline_keyboard: [[{ text: '🎮 Играть', web_app: { url: env.APP_URL } }]] } : undefined;
}

function reply(env, m, text, markup) {
  return tg(env, 'sendMessage', { chat_id: m.chat.id, text, reply_markup: markup });
}

function notifyAdmin(env, text) {
  if (!env.ADMIN_CHAT_ID) return Promise.resolve();
  return tg(env, 'sendMessage', { chat_id: env.ADMIN_CHAT_ID, text }).catch(() => {});
}

async function tg(env, method, payload) {
  const base = env.TG_API_BASE || 'https://api.telegram.org';
  const res = await fetch(base + '/bot' + env.BOT_TOKEN + '/' + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(method + ': ' + data.description);
  return data.result;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function isRecentDayLocal(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const t = Date.parse(day + 'T12:00:00Z');
  return Number.isFinite(t) && Math.abs(Date.now() - t) <= 2 * 24 * 60 * 60 * 1000;
}
