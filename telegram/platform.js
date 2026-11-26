// Мост к Telegram WebApp API с запасными вариантами для обычного браузера.
// Игра (app.js) обращается только к window.Platform и не знает про Telegram напрямую.
(function () {
'use strict';

const CFG = window.APP_CONFIG || {};
const tg = (window.Telegram && window.Telegram.WebApp) || null;
const inTelegram = !!(tg && tg.platform && tg.platform !== 'unknown');

function can(version) {
  return !!(inTelegram && typeof tg.isVersionAtLeast === 'function' && tg.isVersionAtLeast(version));
}

// ─── Тема ───────────────────────────────────────────────────────────
function applyTheme() {
  if (!inTelegram) return;
  document.documentElement.dataset.theme = tg.colorScheme === 'dark' ? 'dark' : 'light';
  if (can('6.1')) {
    try {
      tg.setHeaderColor('secondary_bg_color');
      tg.setBackgroundColor('secondary_bg_color');
    } catch (e) { /* ignore */ }
  }
}

// ─── Вибрация ───────────────────────────────────────────────────────
const HAPTIC = {
  select:  ['selection'],
  match:   ['impact', 'light'],
  add:     ['impact', 'medium'],
  shuffle: ['impact', 'soft'],
  error:   ['notification', 'error'],
  win:     ['notification', 'success'],
  lose:    ['notification', 'warning'],
};
const VIBRATE = { select: 10, match: [20, 30, 20], error: 60, shuffle: 15, win: [30, 40, 30], lose: 120 };

function haptic(kind) {
  const h = HAPTIC[kind];
  if (!h) return;
  if (can('6.1') && tg.HapticFeedback) {
    try {
      if (h[0] === 'selection') tg.HapticFeedback.selectionChanged();
      else if (h[0] === 'impact') tg.HapticFeedback.impactOccurred(h[1]);
      else tg.HapticFeedback.notificationOccurred(h[1]);
    } catch (e) { /* ignore */ }
    return;
  }
  try { if (navigator.vibrate && VIBRATE[kind]) navigator.vibrate(VIBRATE[kind]); } catch (e) { /* ignore */ }
}

// ─── Кнопка «Назад» (закрывает модальные окна) ──────────────────────
let backHandler = null;
function onBack() { if (backHandler) backHandler(); }
function setBack(fn) {
  backHandler = fn || null;
  if (can('6.1')) {
    try { backHandler ? tg.BackButton.show() : tg.BackButton.hide(); } catch (e) { /* ignore */ }
  }
}

// ─── Облачное хранилище Telegram (синхронизация между устройствами) ─
function hasCloud() { return can('6.9') && !!tg.CloudStorage; }

function cloudGet(keys) {
  if (!hasCloud()) return Promise.resolve({});
  return new Promise(function (resolve) {
    const timer = setTimeout(function () { resolve({}); }, 1500);
    try {
      tg.CloudStorage.getItems(keys, function (err, values) {
        clearTimeout(timer);
        resolve(err || !values ? {} : values);
      });
    } catch (e) {
      clearTimeout(timer);
      resolve({});
    }
  });
}

function cloudSet(key, value) {
  if (!hasCloud()) return;
  try { tg.CloudStorage.setItem(key, String(value), function () {}); } catch (e) { /* ignore */ }
}

// ─── Поделиться ─────────────────────────────────────────────────────
function share(text) {
  const url = CFG.APP_URL || '';
  if (inTelegram && url) {
    tg.openTelegramLink('https://t.me/share/url?url=' + encodeURIComponent(url) +
      '&text=' + encodeURIComponent(text));
    return Promise.resolve('shared');
  }
  if (navigator.share) {
    return navigator.share(url ? { text: text, url: url } : { text: text })
      .then(function () { return 'shared'; })
      .catch(function () { return 'cancelled'; });
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(url ? text + ' ' + url : text)
      .then(function () { return 'copied'; })
      .catch(function () { return 'failed'; });
  }
  return Promise.resolve('failed');
}

function canShare() {
  return !!((inTelegram && CFG.APP_URL) || navigator.share || (navigator.clipboard && navigator.clipboard.writeText));
}

// ─── Реклама (Adsgram rewarded) ─────────────────────────────────────
const fakeAds = !!CFG.FAKE_ADS || /[?&]fakeads=1\b/.test(location.search);
let adController = null;
let adsReadyCb = null;

function loadAds() {
  if (fakeAds || !CFG.ADSGRAM_BLOCK_ID || !inTelegram) return;
  const s = document.createElement('script');
  s.src = 'https://sad.adsgram.ai/js/sad.min.js';
  s.async = true;
  s.onload = function () {
    try {
      adController = window.Adsgram.init({
        blockId: String(CFG.ADSGRAM_BLOCK_ID),
        debug: !!CFG.ADSGRAM_DEBUG,
      });
      if (adsReadyCb) adsReadyCb();
    } catch (e) { console.warn('Adsgram init failed', e); }
  };
  document.head.appendChild(s);
}

function adsAvailable() { return fakeAds || !!adController; }

/** Promise<boolean>: true — реклама досмотрена и награда положена. */
function showRewarded() {
  if (fakeAds) return new Promise(function (r) { setTimeout(function () { r(true); }, 800); });
  if (!adController) return Promise.resolve(false);
  const timeout = new Promise(function (r) { setTimeout(function () { r(false); }, 90000); });
  const ad = adController.show()
    .then(function (res) { return !!(res && res.done); })
    .catch(function () { return false; });
  return Promise.race([ad, timeout]);
}

// ─── Оплата Telegram Stars ──────────────────────────────────────────
const fakePay = /[?&]fakepay=1\b/.test(location.search) && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

function canPay() { return fakePay || (can('6.1') && typeof tg.openInvoice === 'function'); }

/** Promise<'paid' | 'cancelled' | 'failed' | 'pending'> */
function openInvoice(link) {
  if (fakePay) return new Promise(function (r) { setTimeout(function () { r('paid'); }, 600); });
  if (!canPay()) return Promise.resolve('failed');
  return new Promise(function (resolve) {
    try { tg.openInvoice(link, function (status) { resolve(status || 'failed'); }); }
    catch (e) { resolve('failed'); }
  });
}

// ─── Инициализация ──────────────────────────────────────────────────
function init() {
  if (inTelegram) {
    try { tg.ready(); tg.expand(); } catch (e) { /* ignore */ }
    if (can('7.7')) { try { tg.disableVerticalSwipes(); } catch (e) { /* ignore */ } }
    applyTheme();
    tg.onEvent('themeChanged', applyTheme);
    if (can('6.1')) tg.BackButton.onClick(onBack);
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') onBack(); });
  loadAds();
}

window.Platform = {
  inTelegram: inTelegram,
  user: inTelegram && tg.initDataUnsafe ? tg.initDataUnsafe.user || null : null,
  initData: inTelegram ? tg.initData || '' : '',
  init: init,
  haptic: haptic,
  setBack: setBack,
  cloudGet: cloudGet,
  cloudSet: cloudSet,
  share: share,
  canShare: canShare,
  adsAvailable: adsAvailable,
  showRewarded: showRewarded,
  onAdsReady: function (fn) { adsReadyCb = fn; },
  canPay: canPay,
  openInvoice: openInvoice,
};
})();
