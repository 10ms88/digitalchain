/**
 * Yandex Ads — Capacitor Rewarded Video Plugin Wrapper
 * =====================================================
 * Exposes YandexAdsService on window for the game to use.
 * Falls back gracefully when not running in Capacitor.
 */

(function () {
  'use strict';

  const REWARDED_BLOCK_ID = 'R-M-xxxxxxxx-x'; // 🔁 Замените на ваш block ID

  let adsReady = false;
  let adLoaded = false;

  /**
   * Access the Yandex Ads Capacitor plugin.
   * Provided by a Capacitor plugin such as `capacitor-yandex-ads`
   * which registers itself as `window.Capacitor.Plugins.YandexAds`.
   */
  function getPlugin() {
    try {
      const cap = window.Capacitor;
      if (cap && cap.Plugins && cap.Plugins.YandexAds) {
        return cap.Plugins.YandexAds;
      }
    } catch (_) { /* ignore */ }
    return null;
  }

  /** Initialise Yandex Ads SDK. */
  async function init() {
    try {
      const yandex = getPlugin();
      if (!yandex) throw new Error('YandexAds plugin not found');

      await yandex.initialize();
      adsReady = true;
      console.log('[YandexAds] SDK initialised');

      await load();
    } catch (err) {
      console.warn('[YandexAds] Not available (running in browser?)', err);
      adsReady = false;
    }
  }

  /** Pre-load a rewarded video ad. */
  async function load() {
    try {
      const yandex = getPlugin();
      if (!yandex) return;

      await yandex.loadRewardedVideo({ blockId: REWARDED_BLOCK_ID });
      adLoaded = true;
      console.log('[YandexAds] Rewarded ad loaded');
    } catch (err) {
      console.warn('[YandexAds] Failed to load rewarded ad:', err);
      adLoaded = false;
    }
  }

  /** Show a rewarded video ad. Returns { rewarded: boolean }. */
  async function show() {
    try {
      const yandex = getPlugin();
      if (!yandex) return { rewarded: false };

      if (!adLoaded) await load();

      const result = await yandex.showRewardedVideo();
      console.log('[YandexAds] Show result:', result);

      // Pre-load next ad in background
      load();

      return { rewarded: !!(result && result.reward) };
    } catch (err) {
      console.warn('[YandexAds] Error showing ad:', err);
      adLoaded = false;
      return { rewarded: false };
    }
  }

  /** Check whether the plugin is available. */
  function isAvailable() {
    return getPlugin() !== null;
  }

  function isReady() { return adsReady; }

  // Expose globally
  window.YandexAdsService = {
    init: init,
    load: load,
    show: show,
    isAvailable: isAvailable,
    isReady: isReady,
  };

})();
