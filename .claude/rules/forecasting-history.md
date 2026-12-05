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
  loaded season for oldest-first, and its feed keeps the review listener across season
  and filter changes. Event filters depend on stored fields; missing legacy events do
  not automatically match. Check both display orders and indexes when extending
  filters. Preserve device/server timestamp and `syncedAt` semantics.
