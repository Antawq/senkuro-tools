# How it works

English | [Русский](architecture.ru.md)

The components first, then the main flows. Events named `senkutools:` are the messages between the isolated content script and the page-world scripts, and carry strings only. Back to the [README](../README.md).

## Where the code runs

```mermaid
flowchart TB
  subgraph EXT["Extension"]
    P["Popup<br/>settings form"]
    BG["Background script<br/>token request, cleanup on install or update"]
    ST["storage.local<br/>settings, counted collections,<br/>filters and poster choices"]
    DB["names.json<br/>names and titles of the cards"]
    ISO["Content script, isolated world<br/>table of prices, one page loop, price tags, trade totals, profile chip,<br/>card lists with sort and filters, selected cards, card poster, search keys, token bar, switches and buttons"]
    MAIN["Scripts in the page world, MAIN<br/>app-mounted, client-swap, trade-capture,<br/>avatar-confirm"]
  end
  subgraph TAB["Browser tab"]
    PAGE["Site page<br/>Vue app, Vue Router, urql and graphcache, page fetch, DOM"]
  end
  subgraph NET["Network"]
    API["Site API, card image CDN and /sw.js"]
  end
  P -->|"saves settings"| ST
  BG -->|"removes retired keys on install or update"| ST
  ST -->|"storage change"| ISO
  DB -->|"runtime.getURL fetch, on the first search by name"| ISO
  ISO -->|"runtime message, token back (cookies API)"| BG
  ISO -->|"senkutools events: price-view, price-order, selection-changed, wanted-rows, inventory-refresh, trades-replay, strings only"| MAIN
  MAIN -->|"senkutools events: trades, search, price, kept-rows, refresh, app-mounted, strings only"| ISO
  ISO -->|"draws into the DOM, watches it with MutationObserver"| PAGE
  MAIN -->|"swaps the site urql client for its own with exchanges in front, wraps fetch for trade capture, adds a router guard, opens the confirm modal"| PAGE
  PAGE -->|"GraphQL over HTTP"| API
  ISO -->|"anonymous GraphQL for the profile chip and the poster art, card images for the poster"| API
  MAIN -->|"fetchUserCards cache misses, anonymous crawl for sorted and filtered lists, reads /sw.js"| API
```

## One page loop

The content script watches the page with one `MutationObserver` and answers it once per frame. Every feature names the place on the page it lives in, and runs only on the pages that have that place, plus once after the place is gone. A feature that throws is written to the console and does not stop the others. What the extension draws itself does not wake the loop up again.

## Card lists: sort by price, search by name, price range, lock, shards

```mermaid
sequenceDiagram
  participant U as User
  participant C as Content script
  participant G as client-swap, list exchange
  participant A as Site API
  participant S as Site page
  U->>C: sorts by price, sets a filter or enters the name field: cards page, deck builder, trade or forge window
  C->>G: senkutools:price-view on, naming the list: grid or picker
  G->>A: reads the list from both ends at once, 200 cards a request, no token
  G->>C: senkutools:price-rows, each part as it arrives, and price-state with the progress
  C->>G: senkutools:price-order, the rows that pass the filters, in the chosen order
  G->>S: answers that list itself, page by page, the site client never sees it
  Note over C,S: a filter is answered while the list is still being read, the price order waits for the whole list
```

The search field takes several names with signs: `+` adds, `-` leaves out, and a word with a colon says what is meant: `персонаж:` a character in every rank, `карта:` a name with a rank, `пак:` the cards of a pack, `тайтл:` the cards of a title. A comma goes on in the same way, a semicolon or another sign starts anew: `+ пак: Сладость или гадость, Нечистая сила; Мэттью, - Флинс (Genshin Impact)`. What it suggests comes from the list itself, and after a minus only from what is still shown. The packs come from the site API in one request, when the field is entered.

The list is read once and kept: the next search, another price range, the other direction or the other sort cost no request. Every filter is a value on the toolbar, and one function decides whether a row passes them all.

## Selected cards

```mermaid
sequenceDiagram
  participant U as User
  participant C as Content script
  participant G as client-swap, kept rows
  participant S as Site page
  U->>C: presses the poster button, or selects a card with a long press
  C->>S: presses the cards for the user, the selection stays the site's own
  U->>S: searches for another card
  G->>S: adds the selected rows the new list lacks to its end
  G->>C: senkutools:kept-rows, how many there are
  C->>S: hides those rows in the grid and shows the whole selection in the right column, or in a bar on phones
  U->>C: selects everything that was found
  C->>G: senkutools:wanted-rows, the found cards that are not on the page yet
  U->>C: takes a card off
  C->>G: senkutools:selection-changed, the row is not needed any more
```

The site keeps the selection, the extension only keeps its rows in the grid, so the site's own actions, the lock among them, see every selected card.

## API request limit

The site API stands behind Cloudflare, which refuses every request from an address for about ten seconds once it sends too many. The page then cannot even read who is signed in. So the page world and the content script keep one count of recent API requests, the site's own included, in `localStorage` under `senkutools:requests`, and every tab of the site shares it. The extension's own reading waits while 24 requests went out within the last 10.5 seconds, and for a whole window after a refusal. A refusal comes without CORS headers, so the page sees a network error: it counts as a refusal only when many requests went out just before it.

## Prices while the page loads

The content script carries the table of prices with it, so it asks for nothing: it starts with the page and draws the price tags as attributes on the cards the server sent, before the site's app takes the page over. The names and titles weigh twice as much and are read only when something is searched by name. Nothing else may touch the page until then: Vue leaves unknown attributes alone and removes unknown nodes.

## Trade totals

```mermaid
sequenceDiagram
  participant S as Site page
  participant T as trade-capture
  participant C as Content script
  C->>T: senkutools:trades-replay, once on start
  T->>C: senkutools:trades, what it already holds
  S->>T: a trade response arrives through fetch
  T->>C: senkutools:trades, from a copy of the response
  C->>S: renders the totals table into the DOM
```

## Fresh card lists

```mermaid
sequenceDiagram
  participant S as Site page
  participant G as client-swap, user cards cache
  participant A as Site API
  S->>G: asks fetchUserCards, site graphcache never stores the pages
  G->>A: fetches only uncached pages directly over HTTP with site headers
  G->>S: answers in 60-card cached chunks using generation cursors
  S->>G: forgeCards or lock mutation settles
  G->>S: patches cached lists and active list views in memory, no request
  S->>G: unjudgeable filter, trade, pack, drop or manual refresh
  G->>A: evicts affected lists and fetches page 1 only for mounted queries
  G->>S: active grid or picker redraws with a fresh generation cursor
```

## Site search

```mermaid
sequenceDiagram
  participant U as User
  participant S as Site page
  participant R as client-swap, search exchange
  participant A as Site API
  participant C as Content script
  U->>S: types in the site search
  S->>R: the search query passes the search exchange
  R->>A: asks for 30 results instead of 10
  R->>C: senkutools:search, start and end of each search
  C->>S: marks the typed words, fixes Enter, arrows and Ctrl+K
```

## Catalog search

```mermaid
sequenceDiagram
  participant U as User
  participant S as Site page
  participant H as client-swap, catalog exchange
  participant A as Site API
  U->>S: Enter in the site search, Manga or Anime tab
  S->>H: opens the catalog with the text in query
  H->>S: beforeEach guard: query becomes the search filter
  H->>S: afterEach hook: a changed filter set the catalog left unread is replaced once more with force
  S->>H: the catalog query passes the catalog exchange
  H->>A: empty answer: asks search, up to 300 rows, and catalogRowFacts for each page
  H->>S: hands back rows in the catalog format, with the 18+ flag
```

## Card poster

```mermaid
sequenceDiagram
  participant U as User
  participant C as Content script
  participant A as Site API
  participant N as Card image CDN
  U->>C: selects cards and presses the poster button
  C->>A: asks card(slug) for the original art of each selected card, no token
  A->>C: image address, 400x600
  C->>N: fetches each original, cache reload
  N->>C: image bytes
  C->>C: draws the poster on a canvas
  U->>C: presses Download or Copy
  C->>U: a PNG file, clipboard image, share sheet fallback, or long-press hint on touch
```

## Avatar price warning

```mermaid
sequenceDiagram
  participant U as User
  participant V as avatar-confirm
  participant W as /sw.js
  participant S as Site page
  U->>V: presses the avatar upload button, the click is held
  V->>W: finds the confirm chunk and coin image
  V->>S: opens the site confirm window, price 5000 senkoins
  U->>V: confirms
  V->>S: replays the click, the site takes over
```

## Token bar

```mermaid
sequenceDiagram
  participant U as User
  participant O as Popup
  participant C as Content script
  participant B as Background script
  participant K as Clipboard
  U->>O: turns the token bar on and confirms the warning
  O->>C: storage change
  C->>B: runtime message
  B->>C: access_token cookie, or null
  U->>C: presses the copy button
  C->>K: writes the token
```
