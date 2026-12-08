---
paths:
  - "src/lib/groups*.js"
  - "src/lib/activeGroup*.js"
  - "src/lib/booths*.js"
  - "src/lib/localCache*.js"
  - "src/lib/userProfiles*.js"
  - "src/stores/groupStore*.js"
  - "src/stores/authStore*.js"
  - "src/routes/login/**"
  - "src/routes/onboarding/**"
  - "src/routes/profile/**"
  - "firestore.rules"
---

# Groups and data layout

Inventory lives under `groups/{gid}/items` and `groups/{gid}/transactions`, alongside
`members`, `booths`, `orders`, `stockOperations`, `stockHistoryReviews`,
`stockHistoryReviewAudit` and `vendorLoans` (with `entries`). `userProfiles/{uid}` records the
user's group; `inviteCodes/{code}` supports joining. New inventory operations stay within the
active group.

- The app resolves one active group per user through their profile and the group store.
- Client-side membership caches are hints, not authorization.
- Invite codes are 16 characters; rules refuse any other format when a code is created or used
  to join. Rules admit only the code currently on the group doc; code docs are never deleted.
  Removing a member replaces the code in the same batch.
- Booths are tags saying which stands use a product. A product can serve several, and booths
  have no stock balances of their own. Booth colors must be `#rrggbb`.
- Explicit sign-out clears the Firestore cache (only after pending writes sync) and reloads;
  the stock-action queue is kept.
- On the dev server only, a signed-out load on localhost or a private LAN address signs in the account from
  `VITE_DEV_LOGIN_EMAIL`/`VITE_DEV_LOGIN_PASSWORD` in `.env.local`
  (`src/lib/devAutoLogin.js`, imported only under `import.meta.env.DEV`). Sign-out skips
  it for the next load only.
