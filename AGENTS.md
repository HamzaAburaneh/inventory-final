# StockSense — Agent Context

## Product and operating model

StockSense manages event inventory. The immediate customer is the user's CNE operation;
the longer-term direction is a niche SaaS for operators at events such as the CNE and
Calgary Stampede. Prioritize the working CNE workflow without assuming its calendar
fits every future customer.

- Inventory represents stock held in storage. Removing stock usually means issuing
  it to a booth, not recording a sale or measuring customer consumption. Forecast
  demand means stock issued to booths.
- Booths are tags identifying which stands use a product. An operator can have many
  booths, and one product can serve several. Booths do not have separate stock balances.
- Lending to and borrowing from other vendors is a separate business workflow. For
  example, fries lent to Compound are owed back to this operation, while cheese curds
  borrowed from Dwight are owed to Dwight. Settlement may be product or cash. These
  obligations are not additional stock on hand or ordinary issues to our own booths.
- Low-stock status compares the combined stock across storage locations with the
  item's single total low-stock threshold; separate location thresholds are not requested.
- A count of 1 means one of the item's tracked unit. Units vary (case, jug, package,
  etc.); users currently put this distinction in names. Do not assume every item is
  counted in cases merely because existing forecast/order copy says so.
- Historical freezer-to-fridge movements were recorded as a removal from one item
  and an addition to a duplicate. Those removals are not booth demand. Combining old
  histories can overstate demand. Equal removals/additions for the same product within
  five minutes, in either order, are transfer candidates for review, not proof from timing alone.
- A permissions redesign is out of scope unless requested. Preserve existing
  owner/member behavior and group isolation.

### Current implementation versus planned work

Document implemented behavior accurately. Product direction is not permission to add
features incidentally, and planned fields must not be described as existing.

Vendor loans are never deleted.

Broader event configuration and SaaS capabilities are future work.

## Area rules

Detail for these areas lives in `.claude/rules/`. Claude Code loads each file when it works
with matching files; other agents must read the relevant one before changing that area.

- `stock.md`: storage locations, offline stock actions and replay.
- `vendor-balances.md`: lending and borrowing with other vendors.
- `forecasting-history.md`: predictions API, history exclusions and season queries.
- `ui.md`: motion, dialogs, dropdowns, landing page and Svelte tooling.
- `section-pager.md`: landing-page scroll direction and inertia.

## Stack and architecture

- **SvelteKit 2 + Svelte 5**, with `compilerOptions.runes: true`. Use `$state`,
  `$derived`, `$effect`, and `$props`; no `export let` or `$:` reactive statements.
- **JavaScript + JSDoc**, not TypeScript. Shared typedefs live in `src/types.js`.
- **Predictions:** deterministic CNE calendar/cross-year baselines and ARIMA, with an
  optional OpenRouter AI layer. AI failures must preserve the deterministic fallback.
  Retain ARIMA's existing import compatibility and fallback handling.
- **UI:** Chart.js, Three.js, sweetalert2, and shared theme variables. Only light/dark
  are reachable through the UI theme toggle.
- `src/scripts/stock-locations.js` (stock maintenance) is dry-run by default and needs admin
  credentials.
- The item store keeps one catalog listener per account/group across pages; `loadItems`
  reuses it rather than reloading.

## Data and group boundaries

`src/types.js` is the canonical typedef reference; verify actual readers and writers
before changing a schema.

- **Item:** Canonical balances are nonnegative safe integers and sum to count. Invalid maps/total
  mismatches block stock mutation. Legacy case/whitespace/fridge/dry aliases normalize
  without a write. Booths are tags.
- **Transaction:** client entry time (`timestamp`) is distinct from authoritative `syncedAt`.
  Legacy rows may lack event/audit fields.
- **Group:** the app currently resolves one active group per user through their profile and
  group store.
- **OrderDraft:** lines are keyed by item ID; deletion or future merging must consider those
  references.

Inventory lives under `groups/{gid}/items` and `groups/{gid}/transactions`, alongside
`members`, `booths`, `orders`, `stockOperations`, `stockHistoryReviews`,
`stockHistoryReviewAudit` and `vendorLoans` (with `entries`). `userProfiles/{uid}` records the user's group;
`inviteCodes/{code}` supports joining. Preserve these paths and access boundaries.
New inventory operations must stay within the active group.

Invite codes are 16 characters. Rules admit only the code currently on the group doc; code
docs are never deleted. Removing a member replaces the code in the same batch. Booth colors
must be `#rrggbb`. Explicit sign-out clears the Firestore cache (only after pending writes
sync) and reloads; the stock-action queue is kept.

## Inventory correctness and history

- Every count change must write its matching ledger record atomically with the item
  update. `previousCount/newCount` describe item totals. Reset-all is per-item atomic,
  not a global transaction.
- Route stock changes through ledgered functions in `src/lib/items.js`. Metadata edits
  must not bypass the ledger. New stock fields require updated guards and item-store
  handling, not just database writes.
- Oversized removals/transfers fail without stock or ledger writes. Never clamp.
  No-op actions have deduplication receipts but no phantom ledger rows.
- Metadata edits cannot change total/maps, storage family, revision or aliases.
- Treat historical transactions as audit records. Do not silently rewrite them or
  reclassify ambiguous movements. The existing ledger does not fully distinguish booth
  issues, internal transfers, corrections, and other removals.

## Coding and scope conventions

- Exported functions in `src/lib/` need JSDoc parameters/returns. Import shared types
  from `src/types.js` through JSDoc typedefs.
- Put new Firestore access in `src/lib/`; pages/components must not call it directly.
  Existing auth/group infrastructure has exceptions; do not expand them casually.
- Preserve auth/group initialization, route guards, subscription cleanup, and group
  isolation. Client-side membership caches are hints, not authorization.
- Use notificationStore or existing sweetalert2/dialog patterns, never `alert()`.
- Stay in the stack; avoid unrelated rewrites or new frameworks. Targeted improvements
  to `Navbar.svelte` and `ThreeScene.svelte` are allowed when relevant to the request.
- Never commit `.env` or hardcode Firebase/OpenRouter keys. Never add `Co-Authored-By`
  trailers or other AI attribution to commit messages.
- Do not put mockups/scratch files in `static/`, which is publicly served.
- Update this document or the matching `.claude/rules/` file when an implemented change
  alters these contracts.

## Design and previews

Previews are opt-in: enter the preview-selection workflow only when the user explicitly
asks, including by writing `/make_a_preview` in their message. This is a conversational
trigger, not a claim that an installed slash command exists. Ordinary UI change requests
do not require a preview or selection round.

When requested, follow the `design-preview` skill.

All UI work must support light/dark and desktop/mobile. Use theme variables or
theme-scoped definitions for backgrounds, text, borders, shadows, focus/hover/active/
disabled states, placeholders, autofill, scrollbars, SVGs, and charts. No cross-theme
leaks or browser defaults that conflict with the theme. Palette values belong in the
theme system, not hardcoded into components.

Before changing the section pager or landing-page integration, explicitly read
`.claude/rules/section-pager.md`; do not assume every agent auto-loads it. Verify historical
design documents against current code; `HOMEPAGE_REDESIGN_PROMPT.md` describes an older design.

## Verification and delivery

**Commit, push, and deploy only when the user explicitly asks for that action.**
A request to implement or fix something does not authorize any of those actions.

Run checks appropriate to the work even when no commit is requested. Add meaningful
tests for new behavior. Documentation-only edits do not need an app build. Report what
was verified and any checks that could not be completed.

- `npm run check` currently runs only `svelte-kit sync`; it is not a type checker or
  proof that components compile. Do not report it as one.
- `npm run test:unit -- --run` runs Vitest once. Target relevant tests while iterating;
  avoid accidentally leaving a watch process running.
- For an authorized commit, pre-commit runs lint-staged (ESLint/Prettier), sync, and
  the unit suite in run mode.
- For an authorized push, pre-push runs only the build. The Chromium integration suite
  is not in the hook because it loads the machine heavily; run `npm run test:integration`
  by hand before a deploy or after changes to page flow, offline behavior, or the stock UI.
  Do not routinely bypass hooks or duplicate successful checks unnecessarily.
- Playwright starts its own fresh production build/preview. Use
  `npm run test:integration` for Chromium; `npm run test:cross-browser` covers Firefox
  and WebKit when warranted. Bare Playwright runs all configured browsers.
- The user checks UI changes in the browser themselves (light/dark, desktop/mobile,
  interactive states), so don't start a dev server or preview to verify them; still build
  for all of those. Section-pager changes need the relevant `sectionPager.test.js` and
  `home-scroll.test.js` regressions; the user does the wheel/trackpad/touch/keyboard check.

## Offline behavior and runtime gotchas

- Use Windows: node_modules is installed for Windows. Do not install/build from Linux
  against this dependency directory.
- The service worker registers only in production builds. Test PWA/offline behavior
  with a production build and preview, not dev. Current `tests/offline-pwa.test.js`
  covers the cached app shell, not inventory mutation synchronization.
- Firestore caching supports reads. Stock actions never send speculative absolute
  writes or ledger rows into its automatic offline write queue.
- Old installations may still have cached absolute writes. Synchronize and retire
  those clients before deployment/migration; never discard work by clearing persistence.
- Emulator tests use `firebase.stock-tests.json`, project `demo-stocksense`, Auth on
  localhost:9099 and Firestore on localhost:8088. Set `STOCK_EMULATOR_TESTS=1` and run
  Playwright with `playwright.stock.config.js`. Fixtures never use production credentials.

## Subagents

Work inline by default. Subagents start without the current conversation context and may
need to re-read files, so they usually cost more tokens overall. Use them only when
parallelism, an independent review, or keeping a large read-only investigation out of the
main context justifies that cost.

- **Use for:** broad read-only sweeps that produce a conclusion (e.g., every reader/writer
  of a field before a schema change; every place forecasting, backtesting, or analytics
  apply history exclusions); independent review after changes to stock operations, the
  offline queue, vendor transactions, ledger writes, or Firestore rules; and independent
  edits to clearly disjoint files.
- **Do not use for:** small or single-file changes, dependent/sequential steps, anything
  awaiting a user decision or approval, or commits, pushes, and deploys.
- One agent must own any change to a stock, ledger, or receipt write path end-to-end.
  Never split a single atomic write path across parallel agents.
- Brief each subagent with the exact paths, the goal, and the relevant `AGENTS.md` rules.
  Parallel editing agents must have clearly disjoint ownership and use worktree isolation
  or another provably safe isolation method.
- Treat subagent output as a draft. Review the actual diff/output, run the relevant tests
  yourself, and report what changed. A subagent's summary is not verification.
- Small `.svelte` edits may be handled inline with the Svelte MCP autofixer. Delegate
  multi-component or larger Svelte changes to `svelte-file-editor`.
