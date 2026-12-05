---
paths:
  - "src/lib/stock*.js"
  - "src/lib/items*.js"
  - "src/stores/itemStore*.js"
  - "src/scripts/stock-locations.js"
  - "src/routes/manageItems/**"
  - "src/routes/manageTransactions/**"
  - "firestore.rules"
---

# Stock locations and offline actions

Items support `stockByStorage` with a stored combined `count`. `storageType` is the
starting location and cold/dry family. Legacy rows normalize on read and persist maps
on their next valid mutation. Cold items support Freezer and Refrigerator; dry items
support Dry Storage only. Creation accepts opening balances per allowed location.
An item with no stock anywhere displays and filters under its starting location.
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
balances with pending actions separately. Use a current browser with IndexedDB/Web Locks.

## Replay

- Replay requires the authenticated app to be open and connected. It is scoped by
  user/group and ordered per item; conflicts pause dependent actions. Sign-out retains
  work. Retry reuses the ID; cancellation checks the server receipt and cannot undo
  an already-applied action. A refreshed confirmation creates a new ID in the original
  queue position; later absolute actions retain their own conflict checks.
