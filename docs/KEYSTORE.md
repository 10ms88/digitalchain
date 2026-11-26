# Генерация release-ключа и настройка подписи

Для публикации в Google Play APK/AAB должен быть подписан **release-ключом**.
Сейчас [`android/app/build.gradle`](../android/app/build.gradle) умеет читать
параметры подписи из файла `android/keystore.properties`. Если файла нет —
сборка падает обратно на debug-ключ (только для локальных тестов).

## 1. Сгенерировать keystore

Выполните из папки [`android/`](../android) (нужен установленный JDK):

```cmd
keytool -genkeypair -v -keystore release.keystore -alias digitalchain ^
  -keyalg RSA -keysize 2048 -validity 10000
```

Утилита спросит пароль хранилища, пароль ключа и данные владельца.
**Сохраните пароли в надёжном месте** — потеря ключа означает невозможность
обновлять приложение в Play.

Параметры:

| Параметр | Значение |
|---|---|
| `-keystore release.keystore` | имя файла ключа (создастся в `android/`) |
| `-alias digitalchain` | алиас ключа |
| `-validity 10000` | срок действия в днях (~27 лет, рекомендуемый минимум — 25 лет) |

## 2. Создать `android/keystore.properties`

Скопируйте шаблон [`android/keystore.properties.example`](../android/keystore.properties.example)
в `android/keystore.properties` и подставьте свои значения:

```properties
storeFile=release.keystore
storePassword=ВАШ_ПАРОЛЬ_ХРАНИЛИЩА
keyAlias=digitalchain
keyPassword=ВАШ_ПАРОЛЬ_КЛЮЧА
```

`storeFile` задаётся относительно папки `android/`.

## 3. Проверить, что файлы не попадут в git

Файлы `keystore.properties`, `*.keystore`, `*.jks` уже добавлены в
[`.gitignore`](../.gitignore). Никогда не коммитьте ключ и пароли.

## 4. Собрать подписанный AAB

Через Android Studio:

**Build → Generate Signed Bundle / APK → Android App Bundle → Release**

Либо через Gradle из папки [`android/`](../android):

```cmd
gradlew bundleRelease
```

Готовый файл появится в `android/app/build/outputs/bundle/release/app-release.aab`.

## 5. Play App Signing

При первой загрузке AAB в консоль Play включите **Play App Signing**.
Google будет хранить ключ подписи приложения, а ваш ключ станет
«upload key» для загрузки новых версий.
