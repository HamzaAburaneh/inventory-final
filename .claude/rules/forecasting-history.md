---
paths:
  - "src/lib/*rediction*.js"
  - "src/lib/cneCalendar*.js"
  - "src/lib/transaction*.js"
  - "src/lib/stockHistory*.js"
  - "src/routes/api/**"
  - "src/routes/inventoryPredictions/**"
  - "src/routes/transactionHistory/**"
  - "src/routes/transactionAnalysis/**"
---

# Forecasting and history

## Demand

- Forecast demand means stock issued to booths, not sales or customer consumption.
- Historical freezer-to-fridge moves were recorded as a removal from one item and an
  addition to a duplicate. They are not demand, and combining those histories can overstate
  it. Equal removals/additions for a product within five minutes, in either order, are
  transfer candidates for review, not proof.
- The ledger does not fully distinguish booth issues, internal transfers, corrections and
  other removals.
- Client entry time (`timestamp`) differs from authoritative `syncedAt`; legacy rows may lack
  event/audit fields.
- Don't assume the CNE calendar fits every future event.

## Predictions

Predictions are deterministic CNE calendar/cross-year baselines and ARIMA, with an optional
OpenRouter AI layer. AI failures must preserve the deterministic fallback. Keep ARIMA's
import compatibility and fallback handling.

## Predictions API

The prediction API does not read inventory from Firestore. The authenticated client reads
group data and posts it with a Firebase ID token; the server verifies the token and computes
results. Registration is open, so `predictionRequest.js` caps size, history window (800 days)
and per-user rate. Paid AI calls also require the caller's group ID in the server variable
`AI_ALLOWED_GROUP_IDS` and a member row there (read with the caller's token); otherwise the
deterministic result returns labelled "AI unavailable".
Normal prediction and backtest modes must agree on demand handling.

## History

- Forecasting maps aliases to survivors and excludes explicit transfers, merges and
  both sides of confirmed historical transfers before run selection, sampling,
  training, actuals and AI inputs. Analytics uses the same exclusions. Unreviewed and
  unrelated legacy/lifecycle behavior stays unchanged; audit names/IDs remain original.
- History queries are CNE-season-scoped and always newest-first; the page reverses the
  loaded season for oldest-first. Type filters narrow the loaded season in the browser
  (no new query or read); only a season or workspace change re-queries. The feed keeps
  the review listener across these changes. It is shared across visits
  (`getSeasonHistory` in `src/lib/runes/seasonHistory.svelte.js`) and stays open after
  leaving the page, like the item catalog, so a return visit shows the season at once;
  an account or group change resets it. The root layout preloads it
  (`preloadSeasonHistory`): about 3 s after a workspace is ready, when the browser is idle,
  it opens the default view (latest season, no filter) unless the page already started
  the feed. That is one season read per app start, even without a History visit. Event filters depend on stored fields;
  missing legacy events do not automatically match. Check both display orders when
  extending filters. Preserve device/server timestamp and `syncedAt` semantics.
- History reads `?season=` and `?item=` once on open (Analytics links an item's records this
  way); after that the page owns both.

## Analytics

- The page reads one CNE season of movement rows (`fetchSeasonMovement`) plus the previous
  season for comparison, then slices by range, day and item in the browser with the pure
  helpers in `src/lib/analyticsOverview.js`. Range, day or item changes never re-query.
- Seasons read are cached for the session per account, group and year. A season more than
  two days past its end is served from the cache alone; a live one shows the cached rows
  and refreshes in the background. Both season reads share one reviews/items read, and
  the comparison never delays the page.
- Days are the fair window's days (`fairWindowForYear`), numbered from 1; rows bucket by
  Toronto calendar day and hour. "vs last year" compares the same day numbers.
- Storage splits use the row's `location`; rows without one count as "Not recorded". The
  "What stood out" storage card shows only when rows with a location cover at least half
  of the issued units.
