---
paths:
  - "src/lib/vendor*.js"
  - "src/components/Vendor*.svelte"
  - "src/routes/vendorBalances/**"
---

# Vendor balances

Lending to and borrowing from other vendors is separate from our own stock: fries lent to
Compound are owed back to us, and cheese curds borrowed from Dwight are owed to Dwight.
Settlement may be product or cash. These obligations are neither stock on hand nor issues to
our booths.

Vendor balances v1 is implemented at `/vendorBalances`: one loan per product lent or
borrowed, linked to an inventory item (stock moves) or a free-text product (no stock).
Returns move stock; cash settles whole units at the unit price captured with the loan
and never moves stock. Corrections need a reason. Repayment status is derived and
separate from review status; any new entry returns a loan to Needs review, and
reviewing changes neither stock nor what is owed. Loans are never deleted. Vendor
actions are online-only Firestore transactions (no offline queue); the entry ID is the
operation ID, so retries cannot apply twice. Vendor stock rows use event
`vendorMovement`, which forecasting and analytics exclude as not booth demand. Any
member can record and review; this does not authorize a permissions redesign.
The old vendor-named items ("Corn to compound") were carried over once, in 2026-09:
each became an opening loan (`opening`, `carriedOverFrom`; no stock move) and the old
item was deleted with a `vendorMovement`/`carryOver` ledger row. That tooling was then
removed; the page still displays those loans and rows. Their older ledger
rows, including real stock removals logged beside them, are not reclassified. See
VENDOR_BALANCES_FEATURE_BRIEF.md for the full workflow.
