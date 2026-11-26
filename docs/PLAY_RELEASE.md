# Чеклист: реклама Яндекс + релиз в Google Play

## Часть A. Yandex Mobile Ads — что уже сделано и что осталось

### Уже реализовано в проекте

- Нативный плагин [`YandexAdsPlugin.java`](../android/app/src/main/java/com/digitalchain/game/YandexAdsPlugin.java)
  с методами `initialize`, `showRewarded`, `showInterstitial`.
- Плагин зарегистрирован в [`MainActivity.java`](../android/app/src/main/java/com/digitalchain/game/MainActivity.java).
- Зависимость SDK добавлена в [`android/app/build.gradle`](../android/app/build.gradle)
  (`com.yandex.android:mobileads`).
- JS-мост в [`index.html`](../index.html): нативный rewarded-видео с fallback на web-RTB,
  interstitial с частотным капом.
- Разрешение Advertising ID в [`AndroidManifest.xml`](../android/app/src/main/AndroidManifest.xml).
- Keep-правила Yandex SDK в [`proguard-rules.pro`](../android/app/proguard-rules.pro).

### Осталось сделать (требует аккаунтов и данных)

- [ ] Зарегистрировать приложение в кабинете **«Яндекс Реклама для разработчиков»**.
- [ ] Создать рекламные блоки: **Rewarded** и **Interstitial**, получить их `unit-id`.
- [ ] Заменить в [`index.html`](../index.html) плейсхолдеры
      `REWARDED_AD_UNIT_ID` и `INTERSTITIAL_AD_UNIT_ID` (`demo-*-yandex`) на боевые ID.
- [ ] Проверить актуальную версию SDK `com.yandex.android:mobileads` в
      [Maven Central](https://central.sonatype.com/artifact/com.yandex.android/mobileads)
      и при необходимости обновить в [`android/app/build.gradle`](../android/app/build.gradle).
- [ ] Собрать и протестировать на реальном устройстве: rewarded должен начислять
      очки **только** после `onRewarded`.
- [ ] Проверить поведение без сети и при отсутствии наполнения (`onAdFailedToLoad`).
- [ ] Если аудитория включает ЕЭЗ/Великобританию — добавить consent-диалог (GDPR).

### Важно про web-RTB

Веб-баннер [`showWebRtbAd()`](../index.html) оставлен как fallback для браузера.
В релизном Android-приложении должен использоваться **нативный** rewarded —
именно он вызывается первым, если плагин доступен.

---

## Часть B. Релиз в Google Play

### Техническая подготовка

- [ ] Сгенерировать release-keystore и заполнить `android/keystore.properties`
      (см. [`KEYSTORE.md`](KEYSTORE.md)).
- [ ] Проверить `versionCode` / `versionName` в [`android/app/build.gradle`](../android/app/build.gradle).
- [ ] Убедиться, что `compileSdk`/`targetSdk` соответствуют текущим требованиям Play
      ([`android/variables.gradle`](../android/variables.gradle)).
- [ ] Заменить стандартные иконки Capacitor на свои (в т.ч. `ic_launcher-playstore.png` 512×512).
- [ ] Проверить запуск на Android 7+ и на разных разрешениях экрана.
- [ ] Собрать **AAB**: `gradlew bundleRelease` или через Android Studio.

### Материалы магазина

- [ ] Иконка приложения 512×512 PNG.
- [ ] Feature graphic 1024×500.
- [ ] Минимум 2 (лучше 4–8) скриншота телефона.
- [ ] Короткое описание (до 80 символов).
- [ ] Полное описание (до 4000 символов).
- [ ] Категория, теги, контактный email, ссылка на сайт (если есть).
- [ ] **Политика конфиденциальности** — разместить [`privacy-policy.md`](privacy-policy.md)
      по публичному URL и указать ссылку.

### Play Console

- [ ] Аккаунт разработчика Google Play + верификация.
- [ ] **Data safety**: указать сбор Advertising ID и данных о взаимодействии с рекламой.
- [ ] **Ads declaration**: «содержит рекламу» = да.
- [ ] **Content rating**: пройти опрос.
- [ ] **Target audience / Families**: указать возрастную категорию.
- [ ] **App access**: отметить, что все функции доступны без ограничений.
- [ ] Выбрать страны распространения.

### Публикация

- [ ] Загрузить AAB в трек **Internal testing**, проверить установку и рекламу.
- [ ] **Closed testing**: для новых личных аккаунтов — минимум **12 тестеров 14 дней**.
- [ ] Открыть **Production**, настроить **Staged rollout** (5% → 20% → 50% → 100%).
- [ ] Включить **Play App Signing**.
- [ ] Следить за крэшами и отзывами после релиза.

---

## Часть C. Важное предупреждение (регион РФ)

Если аккаунт разработчика оформляется из России, публикация в Google Play
фактически недоступна: Google приостановил регистрацию новых разработчиков
из РФ и сервис Play Billing. В этом случае используйте альтернативы:

- **RuStore** (основной магазин в РФ, хорошо работает с Yandex Mobile Ads);
- **Huawei AppGallery**;
- **Samsung Galaxy Store**;
- **Yandex Store**.

Проверьте это до вложения усилий в Play Console.
