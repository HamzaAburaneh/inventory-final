---
paths:
  - "src/**/*.svelte"
  - "src/**/*.svelte.js"
  - "src/styles/**"
  - "src/lib/resizeMotion*.js"
  - "src/lib/floatingList*.js"
  - "src/lib/dialogBackdrop*.js"
  - "src/lib/numericInput*.js"
  - "src/lib/slidingIndicator*.js"
---

# UI behaviour

All UI work must support light/dark and desktop/mobile. Use theme variables or theme-scoped
definitions for backgrounds, text, borders, shadows, interaction states, placeholders,
autofill, scrollbars, SVGs and charts, with no cross-theme leaks or clashing browser
defaults. Palette values belong in the theme system, not in components.

Design previews are opt-in: only when the user explicitly asks, follow the `design-preview`
skill.

Nothing expands or shrinks with a jump. When building or changing anything that grows
or collapses (modals, panels, cards, lists, inline messages), use the technique in
`src/lib/resizeMotion.js`: content that appears or disappears gets `transition:reveal`
(it also eases a flex/grid parent's gap), and a container whose height follows
changing content attaches `smoothResize({ content })`, with a `[data-resizing]` rule
pinning any footer to the moving edge. Both honour reduced motion. All modals comply;
older inline page elements (e.g. vendor-card History, the stock queue panel) may not
yet. Dropdown lists never push content: they float over it and drop in toward their
box. Inside dialogs, use `floatingList` (`src/lib/floatingList.js`, as ItemPicker and
SuggestInput do), which puts the list in the top layer so a dialog can't clip it and
opens it upward when there's no room below. A `<dialog>` closes on its backdrop through
`closeOnBackdrop` (`src/lib/dialogBackdrop.js`), which ignores a drag that starts in the
card (selecting a box's text). Number and money boxes attach `numericInput`
(`src/lib/numericInput.js`), which refuses letters and stray symbols as they're typed.
Tooltips use the `tooltip` attachment (`src/lib/tooltip.svelte.js`), never a native
`title`: it drives the one `<Tooltip>` in the root layout, a top-layer popover in the calm
"paper" look (`--tooltip-*` tokens) that shows on mouse hover and keyboard focus, skips
hover on touch screens (`{ tap: true }` shows it on a tap), and hides on scroll or Escape.
It centres on the element's text, not its full box (`{ box: true }` centres on the box, for
a visible hover pill wider than its text); `{ overflowOnly: true }` shows a
tooltip that repeats cut-off text only when the text is actually cut off.
Every modal, drawer and sheet uses the calm dialog look from the `.dlg-*` classes in
`src/styles/global.css`: a title with an optional muted subtitle, a quiet close button,
muted field labels, and two equal-width soft buttons (`dlg-cancel` grey, `dlg-primary`
accent tint, `dlg-danger` red tint for destructive actions). No icon tiles in headers.
A highlight marking the current item among siblings (the navbar's accent pill, the
mobile menu's current tile) glides between them with `slidingIndicator`
(`src/lib/slidingIndicator.js`); the item keeps its own highlight until it lands.

The landing page currently uses full-viewport panels and a fixed section-navigation
dot rail, with the shared Three.js backdrop also used on login. Preserve keyboard
navigation and reduced-motion support when changing these features. Looping motion
currently stops only for reduced-motion preferences; no pause control is a known
accessibility gap, not a requirement to preserve.

## Svelte skills and tools

For Svelte component/module work, load `svelte-core-bestpractices` and use the Svelte MCP
documentation/autofixer workflow; `svelte-code-writer` documents the `@sveltejs/mcp` CLI
fallback for when the MCP tools are unavailable. Use runes for new component state while
preserving existing store contracts when unrelated to the task. Do not migrate working
stores merely for stylistic consistency.

### Svelte MCP server usage

Use the Svelte MCP server for Svelte/SvelteKit work: `list-sections` and then
`get-documentation` for sections whose `use_cases` match the task when you need API
details, and `svelte-autofixer` on any Svelte code you write, re-running it until it
reports no issues. Call `playground-link` only when the user asks for one, never for
code already written to project files.
