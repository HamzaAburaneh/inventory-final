---
paths:
  - "src/lib/stock*.js"
  - "src/lib/items*.js"
  - "src/stores/itemStore*.js"
  - "src/scripts/stock-locations.js"
  - "src/routes/manageItems/**"
  - "src/routes/manageTransactions/**"
  - "firestore.rules"
  - "src/service-worker.js"
  - "tests/stock*"
  - "tests/firestore*"
  - "tests/offline*"
  - "playwright.stock.config.js"
  - "firebase.stock-tests.json"
---

# Stock locations and offline actions

Items support `stockByStorage` with a stored combined `count`. `storageType` is the
starting location and cold/dry family. Legacy rows normalize on read and persist maps
on their next valid mutation. Cold items support Freezer and Refrigerator; dry items
support Dry Storage only. Creation accepts opening balances per allowed location.
An item with no stock anywhere displays and filters under its starting location.
Under a location filter sorted by Name (the default), Manage Items lists items with stock in
that location first; any other column sort wins outright (`sortForDisplay` in `items.js`).
On phones, Manage Items shows compact rows that open an item sheet (count is read-only
there), with a sort menu that adds "Running low first" (`lowFirst`). Manage Items and
Adjust Stock summaries count the same way (`stockStatus` in `tableUtils.js`): "running low"
is above 0 but at or below the item's alert, "out of stock" is 0 (alert or not), and the two
never overlap. Each link (and the Items phone low button, for running low) filters to those
items. Low-stock row styling still uses `isLowStock`, which includes items at 0 with an alert.
Adjust Stock shows a location line only when it holds stock, was changed or opened this
visit, or is the starting location of an empty item; another allowed location opens through
its "+ Location" link or receives stock by Transfer. A single-item reset confirms inline on
the row and has no undo; Reset all keeps its confirm dialog. Each reset control shows only
when there is stock to reset (the row's item, or any item for Reset all). Adjust Stock rows hold their
order and membership until the next sort, filter, search or page change: a row that a +/−
moves out of the active sort or status/location filter stays where it is until then. A
single-item reset re-sorts once it shows 0, so its row glides (a vertical-only FLIP `animate:`) to its new
place, or fades out of a filter or page it no longer belongs on.
Duplicate cleanup is implemented as reviewed maintenance tooling with no merge UI.
Seven cold freezer/fridge pairs were merged live on 2026-09-22, and 54 of their 2026
freezer/fridge moves were confirmed as historical transfers. Split moves and unpaired
additions remain unreviewed. Merging was one-time cleanup: the history page has no merge
filter, though merge rows still render. See STOCK_LOCATIONS_ROLLOUT.md for requirements.
Optional per-item unit labels are a future feature; fractional quantities and unit
conversion are not currently requested.

Offline stock actions persist in IndexedDB before acknowledgment and replay against
current Firestore stock. Starting at 10, another device removing 2 followed by a queued
addition of 5 finishes at 13. Immutable operation receipts prevent duplicate application.
Web Locks coordinate tabs. Set/reset/delete compare balances and revision, including
prior pending actions; conflicts require refreshed confirmation. Screens show confirmed
balances with pending actions separately. Use a current browser with IndexedDB/Web Locks; Web Locks need a secure context
(HTTPS or localhost), so test on a phone with `npm run dev:phone` (HTTPS dev server).

## Replay

- Replay requires the authenticated app to be open and connected. It is scoped by
  user/group and ordered per item; conflicts pause dependent actions. Sign-out retains
  work. Retry reuses the ID; cancellation checks the server receipt and cannot undo
  an already-applied action. A refreshed confirmation creates a new ID in the original
  queue position; later absolute actions retain their own conflict checks.

## Validation

- Canonical balances are nonnegative safe integers and sum to `count`. Invalid maps or total
  mismatches block stock mutation. Legacy case/whitespace/fridge/dry aliases normalize
  without a write.
- `previousCount/newCount` describe item totals. Reset-all is per-item atomic, not a global
  transaction. No-op actions get deduplication receipts but no ledger rows.
- Metadata edits cannot change totals/maps, storage family, revision or aliases. New stock
  fields need updated guards and item-store handling, not just database writes.
- Low-stock status compares the combined stock across locations with the item's single
  threshold; per-location thresholds are not requested.
- Order draft lines are keyed by item ID; deletion or merging must consider them.
- The item store keeps one catalog listener per account/group across pages; `loadItems`
  reuses it rather than reloading.
- `src/scripts/stock-locations.js` (maintenance) is dry-run by default and needs admin
  credentials.

## Offline and testing

- Firestore caching supports reads. Stock actions never send speculative absolute writes or
  ledger rows into its automatic offline write queue.
- The service worker registers only in production builds, so test offline behavior with a
  build and preview. `tests/offline-pwa.test.js` covers the cached app shell, not stock sync.
- Emulator tests use `firebase.stock-tests.json`, project `demo-stocksense`, Auth on
  localhost:9099 and Firestore on localhost:8088. Set `STOCK_EMULATOR_TESTS=1` and run
  Playwright with `playwright.stock.config.js`. Never use production credentials.
