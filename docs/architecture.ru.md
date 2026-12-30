# Как это устроено

[English](architecture.md) | Русский

Сначала компоненты, потом основные потоки. События `senkutools:` это сообщения между изолированным контент-скриптом и скриптами в мире страницы, в них только строки. Назад к [README](../README.ru.md).

## Где что работает

```mermaid
flowchart TB
  subgraph EXT["Расширение"]
    P["Меню<br/>форма настроек"]
    BG["Фоновый скрипт<br/>запрос токена, очистка при установке и обновлении"]
    ST["storage.local<br/>настройки, profileCollections"]
    DB["database.json<br/>цены карт внутри расширения"]
    ISO["Контент-скрипт, изолированный мир<br/>цикл отрисовки, ценники, итоги обмена, значок профиля,<br/>сортировка по цене, клавиши поиска, панель токена, постер из карт, переключатели и кнопки"]
    MAIN["Скрипты в мире страницы, MAIN<br/>app-mounted, client-swap, trade-capture,<br/>avatar-confirm"]
  end
  subgraph TAB["Вкладка браузера"]
    PAGE["Страница сайта<br/>приложение Vue, Vue Router, urql и graphcache, fetch страницы, DOM"]
  end
  subgraph NET["Сеть"]
    API["API сайта, CDN картинок карт и /sw.js"]
  end
  P -->|"сохраняет настройки"| ST
  BG -->|"убирает старые ключи при установке и обновлении"| ST
  ST -->|"изменение хранилища"| ISO
  DB -->|"runtime.getURL и fetch"| ISO
  ISO -->|"сообщение runtime, токен обратно (cookies API)"| BG
  ISO -->|"события senkutools: price-view, price-order, inventory-refresh, trades-replay, только строки"| MAIN
  MAIN -->|"события senkutools: trades, search, price, refresh, app-mounted, только строки"| ISO
  ISO -->|"рисует в DOM, следит за ним через MutationObserver"| PAGE
  MAIN -->|"подменяет клиент urql сайта своим с обработчиками впереди, оборачивает fetch для захвата обменов, ставит хук роутера, открывает окно подтверждения"| PAGE
  PAGE -->|"GraphQL по HTTP"| API
  ISO -->|"анонимный GraphQL для значка профиля и картинок постера, картинки карт для постера"| API
  MAIN -->|"промахи кэша fetchUserCards, анонимный обход для сортировки по цене, читает /sw.js"| API
```

## Сортировка по цене

```mermaid
sequenceDiagram
  participant U as Пользователь
  participant C as Контент-скрипт
  participant G as client-swap, обработчик цены
  participant A as API сайта
  participant S as Страница сайта
  U->>C: выбирает Цене в меню сортировки списка карт: профиль, конструктор колоды или окно обмена или кузницы
  C->>G: senkutools:price-view включить, с именем списка: grid или picker
  G->>A: обходит список по 100 карт, без токена
  G->>C: senkutools:price-rows и price-state, прогресс
  C->>G: senkutools:price-order, порядок по ценам из расширения
  G->>S: сам отвечает этому списку, по странице из обхода, клиент сайта его не видит
  G->>C: senkutools:price-state готово
```

## Итоги обмена

```mermaid
sequenceDiagram
  participant S as Страница сайта
  participant T as trade-capture
  participant C as Контент-скрипт
  C->>T: senkutools:trades-replay, один раз при старте
  T->>C: senkutools:trades, то, что уже собрано
  S->>T: через fetch приходит ответ с обменом
  T->>C: senkutools:trades, из копии ответа
  C->>S: рисует таблицу итогов в DOM
```

## Свежие списки карт

```mermaid
sequenceDiagram
  participant S as Страница сайта
  participant G as client-swap, кэш списков карт
  participant A as API сайта
  S->>G: запрашивает fetchUserCards, graphcache сайта страницы не хранит
  G->>A: дозагружает только отсутствующие страницы напрямую по HTTP с заголовками сайта
  G->>S: отдает кэш порциями по 60 карт с курсорами поколения
  S->>G: завершается forgeCards или смена блокировки
  G->>S: патчит кэш и активные виды цены в памяти, без запросов
  S->>G: непроверяемый фильтр, обмен, пак, дроп или ручное обновление
  G->>A: сбрасывает затронутые списки и запрашивает 1-ю страницу только для открытых запросов
  G->>S: открытая сетка или окно перерисовывается со свежим курсором поколения
```

## Поиск сайта

```mermaid
sequenceDiagram
  participant U as Пользователь
  participant S as Страница сайта
  participant R as client-swap, обработчик поиска
  participant A as API сайта
  participant C as Контент-скрипт
  U->>S: печатает в поиске сайта
  S->>R: запрос поиска проходит через обработчик поиска
  R->>A: просит 30 результатов вместо 10
  R->>C: senkutools:search, начало и конец каждого поиска
  C->>S: отмечает набранные слова, чинит Enter, стрелки и Ctrl+K
```

## Поиск в каталоге

```mermaid
sequenceDiagram
  participant U as Пользователь
  participant S as Страница сайта
  participant H as client-swap, обработчик каталога
  participant A as API сайта
  U->>S: Enter в поиске сайта, вкладка Манга или Аниме
  S->>H: открывает каталог с текстом в query
  H->>S: хук beforeEach: query становится фильтром поиска
  H->>S: хук afterEach: сменившийся набор фильтров, который каталог не прочитал, ещё раз заменяется с force
  S->>H: запрос каталога проходит через обработчик каталога
  H->>A: пустой ответ: просит search до 300 строк и catalogRowFacts на каждую страницу
  H->>S: отдаёт строки в формате каталога, с отметкой 18+
```

## Постер из карт

```mermaid
sequenceDiagram
  participant U as Пользователь
  participant S as Страница сайта
  participant C as Контент-скрипт
  participant A as API сайта
  participant N as CDN картинок карт
  U->>S: выбирает карты встроенным выделением сайта, долгое нажатие или Выделить всё
  U->>C: нажимает кнопку постера
  C->>S: читает выбранные строки сетки
  C->>A: запрашивает card(slug) для оригиналов выбранных карт, без токена
  A->>C: адрес картинки, 400x600
  C->>N: загружает каждый оригинал, cache reload
  N->>C: байты картинки
  C->>C: рисует постер на canvas
  U->>C: нажимает Скачать или Копировать
  C->>U: файл PNG, картинка в буфере, меню Поделиться или подсказка зажать на телефоне
```

## Предупреждение о цене аватарки

```mermaid
sequenceDiagram
  participant U as Пользователь
  participant V as avatar-confirm
  participant W as /sw.js
  participant S as Страница сайта
  U->>V: жмёт кнопку загрузки аватарки, клик удерживается
  V->>W: ищет чанк окна и картинку монеты
  V->>S: открывает окно подтверждения сайта, цена 5000 сенкоинов
  U->>V: подтверждает
  V->>S: повторяет клик, дальше работает сайт
```

## Панель токена

```mermaid
sequenceDiagram
  participant U as Пользователь
  participant O as Меню
  participant C as Контент-скрипт
  participant B as Фоновый скрипт
  participant K as Буфер обмена
  U->>O: включает панель токена и подтверждает предупреждение
  O->>C: изменение хранилища
  C->>B: сообщение runtime
  B->>C: cookie access_token или null
  U->>C: нажимает кнопку копирования
  C->>K: записывает токен
```
