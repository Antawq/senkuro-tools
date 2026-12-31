# SenkuTools

Цены на картах, итоги обменов и инструменты аккаунта для senkuro.me, shiruho.com и senkognito.com.

[English](README.md) | Русский

[![Release](https://img.shields.io/github/v/release/Antawq/senkuro-tools)](https://github.com/Antawq/senkuro-tools/releases/latest) [![Last commit](https://img.shields.io/github/last-commit/Antawq/senkuro-tools)](https://github.com/Antawq/senkuro-tools/commits/main) [![Issues](https://img.shields.io/github/issues/Antawq/senkuro-tools)](https://github.com/Antawq/senkuro-tools/issues) [![Telegram](https://img.shields.io/endpoint?url=https%3A%2F%2Ftg.sumanjay.workers.dev%2FSenkuTools&label=Telegram&color=26A5E4)](https://t.me/SenkuTools) ![Manifest V3](https://img.shields.io/badge/manifest-v3-4285f4) ![Firefox 142+](https://img.shields.io/badge/firefox-142%2B-ff7139) [![WXT](https://img.shields.io/github/package-json/dependency-version/Antawq/senkuro-tools/dev/wxt?label=WXT&color=67d55e)](https://wxt.dev)

## Возможности

Настройки открываются по значку расширения.

- Цены на картах
- Итоги обмена
- Дата обмена
- Ценность профиля
- Сортировка по цене
- Свежие списки карт
- Переключатель карт и осколков
- Выбранные карты в одном окне, от поиска к поиску
- Постер из карт (PNG, JPEG или WebP)
- Поиск персонажа в своих картах, окнах обмена, конструкторе колоды и каталоге карт
- Фильтры по цене, замку и осколкам, а в поле поиска по персонажу, карте, паку и тайтлу
- Сброс фильтров в каталоге тайтлов
- Улучшенный поиск сайта
- Копирование имени карты (по умолчанию выключено)
- Предупреждение о цене аватарки
- Панель токена (по умолчанию выключена)

```mermaid
flowchart LR
  D[цены из базы] --> C[SenkuTools] --> U([ценники, итоги, сортировка])
  S[настройки меню] --> C
  R[данные сайта] --> C
```

[Подробнее](docs/architecture.ru.md)

## Установка

Файлы лежат в [последнем релизе](https://github.com/Antawq/senkuro-tools/releases/latest).

- **Chrome, Edge, Brave, Opera:** распакуйте `senkutools-<версия>-chrome.zip`, откройте `chrome://extensions`, включите режим разработчика, нажмите «Загрузить распакованное» и выберите папку.
- **Firefox:** сборка не подписана. Откройте `about:debugging#/runtime/this-firefox`, нажмите «Загрузить временное дополнение» (Load Temporary Add-on) и выберите `senkutools-<версия>.xpi`. После перезапуска оно пропадёт.
- **Zen, Developer Edition, Nightly:** в `about:config` поставьте `xpinstall.signatures.required` в `false`, затем установите `.xpi` через `about:addons` (шестерёнка, Install Add-on From File).

## Приватность

- Аналитики нет.
- Обращается только к поддерживаемым сайтам, их API и CDN картинок карт.
- Цены лежат внутри расширения.
- Токен читается только при включённой панели и никуда не отправляется.
- Разрешения: `storage`, `clipboardWrite`, `cookies` (cookie `access_token`, для панели токена) и шесть адресов сайтов.

## Разработка

`npm install`, затем `npm run dev`, `npm run build`, `npm test` и `npm run zip`. Коммиты пишутся по [Conventional Commits](https://www.conventionalcommits.org) на английском.

## Связь

[@SenkuTools](https://t.me/SenkuTools) в Telegram или [issue](https://github.com/Antawq/senkuro-tools/issues). Авторы: phaivroh ([.com](https://senkuro.com/users/phaivroh), [.me](https://senkuro.me/users/phaivroh)). Anta ([.com](https://senkuro.com/users/chu), [.me](https://senkuro.me/users/chu)).
