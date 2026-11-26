package com.digitalchain.game;

import android.app.Activity;
import android.content.Context;
import android.util.Log;

import androidx.annotation.NonNull;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import com.yandex.mobile.ads.common.AdError;
import com.yandex.mobile.ads.common.AdImpression;
import com.yandex.mobile.ads.common.AdRequestConfiguration;
import com.yandex.mobile.ads.common.AdRequestError;
import com.yandex.mobile.ads.common.InitializationListener;
import com.yandex.mobile.ads.common.MobileAds;
import com.yandex.mobile.ads.interstitial.InterstitialAd;
import com.yandex.mobile.ads.interstitial.InterstitialAdEventListener;
import com.yandex.mobile.ads.interstitial.InterstitialAdLoadListener;
import com.yandex.mobile.ads.interstitial.InterstitialAdLoader;
import com.yandex.mobile.ads.rewarded.Reward;
import com.yandex.mobile.ads.rewarded.RewardedAd;
import com.yandex.mobile.ads.rewarded.RewardedAdEventListener;
import com.yandex.mobile.ads.rewarded.RewardedAdLoadListener;
import com.yandex.mobile.ads.rewarded.RewardedAdLoader;

/**
 * Capacitor-плагин для Yandex Mobile Ads SDK.
 *
 * Реализует:
 *  - initialize()       — инициализация SDK (вызывать при старте приложения)
 *  - showRewarded()     — rewarded-видео, resolve { rewarded: true|false }
 *  - showInterstitial() — межстраничная реклама, resolve { shown: true|false }
 *
 * API рассчитан на Yandex Mobile Ads SDK 7.x (см. android/app/build.gradle).
 * Если версия SDK иная — сигнатуры слушателей могут отличаться, сверяйтесь с документацией:
 * https://yandex.ru/dev/mobile-ads/doc/android/quick-start
 */
@CapacitorPlugin(name = "YandexAds")
public class YandexAdsPlugin extends Plugin {

    private static final String TAG = "YandexAdsPlugin";

    private boolean initialized = false;
    private RewardedAdLoader rewardedAdLoader;
    private InterstitialAdLoader interstitialAdLoader;

    @PluginMethod
    public void initialize(PluginCall call) {
        if (initialized) {
            resolveOk(call);
            return;
        }
        Context context = getContext();
        MobileAds.initialize(context, new InitializationListener() {
            @Override
            public void onInitializationCompleted() {
                initialized = true;
                resolveOk(call);
            }
        });
    }

    @PluginMethod
    public void showRewarded(final PluginCall call) {
        final String adUnitId = call.getString("adUnitId", null);
        if (adUnitId == null || adUnitId.isEmpty()) {
            call.reject("adUnitId is required");
            return;
        }
        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("no activity");
            return;
        }

        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                final boolean[] rewarded = { false };
                final boolean[] settled = { false };

                rewardedAdLoader = new RewardedAdLoader(activity);
                rewardedAdLoader.setAdLoadListener(new RewardedAdLoadListener() {
                    @Override
                    public void onAdLoaded(@NonNull final RewardedAd rewardedAd) {
                        rewardedAd.setAdEventListener(new RewardedAdEventListener() {
                            @Override
                            public void onAdShown() {
                            }

                            @Override
                            public void onAdFailedToShow(@NonNull AdError adError) {
                                Log.w(TAG, "rewarded failed to show: " + adError.getDescription());
                                resolveRewarded(call, settled, false);
                            }

                            @Override
                            public void onAdDismissed() {
                                resolveRewarded(call, settled, rewarded[0]);
                            }

                            @Override
                            public void onAdClicked() {
                            }

                            @Override
                            public void onAdImpression(@NonNull AdImpression adImpression) {
                            }

                            @Override
                            public void onRewarded(@NonNull Reward reward) {
                                rewarded[0] = true;
                            }
                        });
                        rewardedAd.show(activity);
                    }

                    @Override
                    public void onAdFailedToLoad(@NonNull AdRequestError adRequestError) {
                        Log.w(TAG, "rewarded failed to load: " + adRequestError.getDescription());
                        resolveRewarded(call, settled, false);
                    }
                });
                rewardedAdLoader.loadAd(new AdRequestConfiguration.Builder(adUnitId).build());
            }
        });
    }

    @PluginMethod
    public void showInterstitial(final PluginCall call) {
        final String adUnitId = call.getString("adUnitId", null);
        if (adUnitId == null || adUnitId.isEmpty()) {
            call.reject("adUnitId is required");
            return;
        }
        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("no activity");
            return;
        }

        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                final boolean[] settled = { false };

                interstitialAdLoader = new InterstitialAdLoader(activity);
                interstitialAdLoader.setAdLoadListener(new InterstitialAdLoadListener() {
                    @Override
                    public void onAdLoaded(@NonNull final InterstitialAd interstitialAd) {
                        interstitialAd.setAdEventListener(new InterstitialAdEventListener() {
                            @Override
                            public void onAdShown() {
                            }

                            @Override
                            public void onAdFailedToShow(@NonNull AdError adError) {
                                Log.w(TAG, "interstitial failed to show: " + adError.getDescription());
                                resolveInterstitial(call, settled, false);
                            }

                            @Override
                            public void onAdDismissed() {
                                resolveInterstitial(call, settled, true);
                            }

                            @Override
                            public void onAdClicked() {
                            }

                            @Override
                            public void onAdImpression(@NonNull AdImpression adImpression) {
                            }
                        });
                        interstitialAd.show(activity);
                    }

                    @Override
                    public void onAdFailedToLoad(@NonNull AdRequestError adRequestError) {
                        Log.w(TAG, "interstitial failed to load: " + adRequestError.getDescription());
                        resolveInterstitial(call, settled, false);
                    }
                });
                interstitialAdLoader.loadAd(new AdRequestConfiguration.Builder(adUnitId).build());
            }
        });
    }

    private void resolveRewarded(PluginCall call, boolean[] settled, boolean rewarded) {
        if (settled[0]) return;
        settled[0] = true;
        JSObject ret = new JSObject();
        ret.put("rewarded", rewarded);
        call.resolve(ret);
    }

    private void resolveInterstitial(PluginCall call, boolean[] settled, boolean shown) {
        if (settled[0]) return;
        settled[0] = true;
        JSObject ret = new JSObject();
        ret.put("shown", shown);
        call.resolve(ret);
    }

    private void resolveOk(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }
}
