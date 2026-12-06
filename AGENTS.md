# StockSense — Agent Context

StockSense manages event inventory, first for the user's CNE operation. Inventory is stock
held in storage: removing it usually means issuing it to a booth, not selling it. A count
of 1 is one of the item's tracked unit, which is not necessarily a case.

## Hard limits

- **Commit, push and deploy only when the user explicitly asks for that action.** A request
  to implement or fix something does not authorize any of them.
- Never commit `.env` or hardcode Firebase/OpenRouter keys. Never add `Co-Authored-By`
  trailers or other AI attribution to commit messages.
- Never silently rewrite or reclassify historical transactions; they are audit records.
- Never delete vendor loans.
- Never discard unsynced work by clearing persistence.
- Preserve group isolation, owner/member behavior, and existing Firestore paths and access
  boundaries. Do not redesign permissions or add features unless asked.

## Stock changes

- Every count change writes its matching ledger record atomically with the item update.
- Route stock changes through the ledgered functions in `src/lib/items.js`. Metadata edits
  must not bypass the ledger.
- Oversized removals/transfers fail without writing anything. Never clamp.

## Code

- SvelteKit 2 + Svelte 5 in runes mode: no `export let` or `$:` statements.
- JavaScript + JSDoc, not TypeScript. Exported functions in `src/lib/` need JSDoc
  parameters/returns, using the typedefs in `src/types.js`.
- Before changing a schema, check `src/types.js` and the actual readers and writers.
- Put new Firestore access in `src/lib/`, not in pages or components.
- Preserve auth/group initialization, route guards and subscription cleanup.
- Use notificationStore or the existing sweetalert2/dialog patterns, never `alert()`.
- Stay in the stack; avoid unrelated rewrites.
- Do not put mockups or scratch files in `static/`, which is publicly served.

## Testing

- **Never run unit tests, the build or integration tests unless the user asks.** Finishing
  a change does not authorize them. When committing or pushing, ask whether to run them
  first.
- Unit tests: `npm run test:unit -- --run`.
- `npm run check` only runs `svelte-kit sync`; it is not a type or compile check.
- No git hook runs the browser tests: when asked, run `npm run test:integration`
  (Chromium). Don't run bare Playwright, which starts every browser.
- The user checks UI changes in the browser: don't start a dev server or preview.

## Subagents

Work inline unless a subagent clearly earns its cost, and never use one for commits, pushes
or deploys. One agent owns any change to a stock, ledger or receipt write path end-to-end.
Verify subagent output yourself. Small `.svelte` edits can be made inline with the Svelte
autofixer; delegate larger ones to `svelte-file-editor`.

## Area rules

Read the matching file in `.claude/rules/` before planning, changing or answering questions
about its area. Claude Code loads one automatically only when it works with matching files.

- `stock.md`: stock validation, storage locations, offline actions, emulator tests.
- `groups.md`: groups, invite codes, booths, sign-out and database layout.
- `vendor-balances.md`: lending and borrowing with other vendors.
- `forecasting-history.md`: demand, predictions and transaction history.
- `ui.md`: themes, previews, motion, dialogs and Svelte tooling.
- `section-pager.md`: landing-page scrolling.

Update this file or the matching rule when a change alters what it says. Describe only what is
implemented; never document planned fields or features as existing.
