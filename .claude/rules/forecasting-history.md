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
  an account or group change resets it. Event filters depend on stored fields;
  missing legacy events do not automatically match. Check both display orders when
  extending filters. Preserve device/server timestamp and `syncedAt` semantics.
