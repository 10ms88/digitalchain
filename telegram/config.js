// Настройки Telegram Mini App «Цифровая цепочка».
// Этот файл можно править без изменения кода игры.
window.APP_CONFIG = {
  // Прямая ссылка на Mini App, например 'https://t.me/DigitalChainBot/play'.
  // Используется в кнопке «Поделиться». Пусто — делимся только текстом.
  APP_URL: 'https://t.me/MikhailSoloschenkoBot/DigitalChain',

  // Адрес сервера таблицы лидеров (Cloudflare Worker из папки server/),
  // например 'https://digitalchain-leaderboard.<аккаунт>.workers.dev'. Пусто — рейтинг выключен.
  // Для локальной проверки: параметр ?api=http://localhost:8787
  API_URL: 'https://digitalchain-leaderboard.mmmsss-88.workers.dev',

  // ID rewarded-блока Adsgram (https://partner.adsgram.ai). Пусто — реклама выключена,
  // кнопка «🎬 +3 🔀» не показывается.
  ADSGRAM_BLOCK_ID: '',

  // true — Adsgram показывает тестовую рекламу (для отладки).
  ADSGRAM_DEBUG: false,

  // true — имитация рекламы без сети (локальная проверка). Также включается параметром ?fakeads=1.
  FAKE_ADS: false,
};
