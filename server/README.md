# Сервер таблицы лидеров

Cloudflare Worker + база D1. Бесплатного тарифа Cloudflare хватает с большим запасом
(100 000 запросов в день, 5 ГБ базы).

## Как это работает

- Игра после каждой партии отправляет `POST /api/score` с очками, временем и числом ходов.
- Игрок определяется по `initData` Telegram в заголовке `Authorization: tma …`.
  Сервер проверяет подпись токеном бота, поэтому записать очки за другого человека нельзя.
- Хранится лучший результат каждого игрока на двух досках: **за всё время** и **задание дня** (по датам).
- `GET /api/leaderboard?board=classic|daily&day=YYYY-MM-DD` — топ-50 и место игрока.
- Отсекаются невозможные результаты: больше 42 ходов, очков больше, чем позволяет формула
  `10 + 5 × серия`, задание дня не за сегодня (±1 день).

Полной защиты от накрутки нет: правила проверяются на клиенте, и опытный игрок может
отправить правдоподобный, но не сыгранный результат. Для казуального рейтинга этого достаточно.

## Покупки 🔀 за Telegram Stars ([`src/shop.js`](src/shop.js))

- Пакеты и цены — константа `PACKS` в `shop.js` (сейчас 5🔀 = 15⭐, 15🔀 = 35⭐, 40🔀 = 75⭐).
- Игра просит счёт `POST /api/invoice`, открывает его через `Telegram.WebApp.openInvoice`.
- Telegram присылает на `/tg/webhook` `pre_checkout_query` (сервер сверяет покупку) и после оплаты
  `successful_payment` (покупка помечается оплаченной). Игра забирает 🔀 через `POST /api/claim` — один раз.
- Webhook защищён секретом `WEBHOOK_SECRET` (заголовок `X-Telegram-Bot-Api-Secret-Token`).
- Бот отвечает на `/start`, `/terms`, `/paysupport`; остальные сообщения пересылаются разработчику
  (`ADMIN_CHAT_ID`). Разработчику доступны `/purchases` (последние оплаты) и
  `/refund <user_id> <charge_id>` (вернуть звёзды).

Заработанные звёзды видны в @BotFather → бот → Balance; вывод — через Fragment.

При смене адреса сервера или секрета webhook заново регистрируется вызовом `setWebhook`
с `secret_token` и `allowed_updates: ["message", "pre_checkout_query"]`.

## Развёртывание (один раз)

Все команды — из папки `server/`.

1. Зарегистрируйтесь на https://dash.cloudflare.com (бесплатно) и войдите из консоли:
   ```powershell
   npx wrangler login
   ```
2. Создайте базу и вставьте выведенный `database_id` в [`wrangler.toml`](wrangler.toml):
   ```powershell
   npx wrangler d1 create digitalchain
   ```
3. Создайте таблицу:
   ```powershell
   npm run db:remote
   ```
4. Задайте токен бота как секрет (команда попросит вставить токен, в файлы он не попадёт):
   ```powershell
   npx wrangler secret put BOT_TOKEN
   ```
5. Опубликуйте:
   ```powershell
   npm run deploy
   ```
   В конце будет адрес вида `https://digitalchain-leaderboard.<аккаунт>.workers.dev`.
6. Впишите этот адрес в `API_URL` в [`../telegram/config.js`](../telegram/config.js) и обновите игру
   на GitHub Pages (см. [`../telegram/README.md`](../telegram/README.md)).

Если перевыпустите токен бота (`/revoke` в @BotFather), повторите шаг 4 с новым токеном —
иначе сервер перестанет принимать результаты.

## Локальная проверка

```powershell
npm install
npm run db:local
npm run dev
```

В другом окне:
```powershell
npm test
```

Файл `.dev.vars` содержит **тестовый** токен для локального запуска (в git не попадает).
Чтобы проверить игру с локальным сервером в браузере, откройте
`http://localhost:5173/?api=http://localhost:8787&initData=<подписанная строка>` —
тест `test/smoke.mjs` показывает, как подписать initData тестовым токеном.
