// The app's one hover/focus tooltip. Attach `tooltip(text)` to an element and
// the single <Tooltip> in the root layout shows `text` above it. It replaces
// native `title` tooltips, which are OS chrome: they ignore the theme, wait
// about a second, and never appear for keyboard or touch users.
//
// The tooltip lives in the top layer (a manual popover), so it also shows over
// open dialogs, and it uses viewport coordinates, so any scroll hides it rather
// than leaving it behind.

export const TOOLTIP_ID = 'app-tooltip';

const GUTTER = 16; // closest the tooltip comes to the viewport's sides
const MAX_WIDTH = 288; // matches the component's max-width (18rem)
const GAP = 8; // space between the element and the tooltip
const ROOM_ABOVE = 48; // less than this above the element: open below it

/**
 * What the layout's <Tooltip> renders.
 * @type {{ text: string, x: number, y: number, below: boolean, visible: boolean }}
 */
export const tooltipState = $state({ text: '', x: 0, y: 0, below: false, visible: false });

/** @type {HTMLElement | null} */
let owner = null;
let ownerHadDescription = false;

/** Closes the tooltip when the page scrolls or the user presses elsewhere. */
function onDismissEvent(/** @type {Event} */ event) {
	if (event.type === 'pointerdown' && owner?.contains(/** @type {Node} */ (event.target))) return;
	hideTooltip();
}

/**
 * Horizontal centre of what the element visibly shows. A block, a table cell or
 * a stretched button can be far wider than its text, so centre on the text's
 * box when it is narrower (and inside the element, as when cut off).
 * @param {HTMLElement} node - Element the tooltip describes
 * @param {DOMRect} rect - The element's box
 * @returns {number} Viewport x
 */
function contentCenter(node, rect) {
	const range = document.createRange();
	range.selectNodeContents(node);
	const box = range.getBoundingClientRect();
	if (box.width === 0) return rect.left + rect.width / 2;
	const left = Math.max(rect.left, box.left);
	const right = Math.min(rect.right, box.right);
	return right > left ? (left + right) / 2 : rect.left + rect.width / 2;
}

/**
 * Shows `text` for `node`, centred above it (or below when there's no room) and
 * kept inside the viewport.
 * @param {HTMLElement} node - Element the tooltip describes
 * @param {string} text - Tooltip text
 * @param {boolean} [box] - Centre on the element's box rather than its text
 * @returns {void}
 */
function showFor(node, text, box = false) {
	if (owner && owner !== node) hideTooltip();
	const rect = node.getBoundingClientRect();
	const half = Math.min(MAX_WIDTH / 2, (window.innerWidth - GUTTER * 2) / 2);
	const center = box ? rect.left + rect.width / 2 : contentCenter(node, rect);
	const below = rect.top < ROOM_ABOVE;
	tooltipState.x = Math.min(window.innerWidth - half - GUTTER, Math.max(half + GUTTER, center));
	tooltipState.y = below ? rect.bottom + GAP : rect.top - GAP;
	tooltipState.below = below;
	tooltipState.text = text;
	tooltipState.visible = true;
	if (owner !== node) {
		owner = node;
		ownerHadDescription = node.hasAttribute('aria-describedby');
		if (!ownerHadDescription) node.setAttribute('aria-describedby', TOOLTIP_ID);
		window.addEventListener('scroll', onDismissEvent, { capture: true, passive: true });
		window.addEventListener('resize', onDismissEvent);
		document.addEventListener('pointerdown', onDismissEvent, { capture: true });
	}
}

/**
 * Hides the tooltip, whichever element it belongs to.
 * @returns {void}
 */
export function hideTooltip() {
	tooltipState.visible = false;
	if (!owner) return;
	if (!ownerHadDescription) owner.removeAttribute('aria-describedby');
	owner = null;
	window.removeEventListener('scroll', onDismissEvent, { capture: true });
	window.removeEventListener('resize', onDismissEvent);
	document.removeEventListener('pointerdown', onDismissEvent, { capture: true });
}

/**
 * Attachment that shows `text` in the app tooltip while a mouse hovers the
 * element or it has keyboard focus. Escape closes it. Hover is ignored on
 * touch screens, where mouseleave never comes; pass `tap: true` to show it on
 * a tap instead (for controls whose tooltip carries information). Pass
 * `overflowOnly: true` for text that repeats the element's own, cut-off text.
 * It centres on the element's text; pass `box: true` for an element whose own
 * box is visible (a hover pill wider than its text).
 * @param {string | null | undefined} text - Tooltip text; empty shows nothing
 * @param {{ tap?: boolean, overflowOnly?: boolean, box?: boolean }} [options] - `tap`:
 *   also show on a touch or pen tap; `overflowOnly`: only when the element's text is
 *   cut off; `box`: centre on the element's box, not its text
 * @returns {import('svelte/attachments').Attachment<HTMLElement>}
 */
export function tooltip(text, options = {}) {
	return (node) => {
		if (!text) return;
		const label = text;
		// A full-text tooltip on cut-off text is noise when nothing is cut off.
		const wanted = () => !options.overflowOnly || node.scrollWidth > node.clientWidth;
		const onEnter = () => {
			if (!window.matchMedia('(hover: none)').matches && wanted())
				showFor(node, label, options.box);
		};
		const onFocus = () => {
			if (node.matches(':focus-visible') && wanted()) showFor(node, label, options.box);
		};
		const onPointerDown = (/** @type {PointerEvent} */ event) => {
			if (event.pointerType === 'mouse') hide();
		};
		const onPointerUp = (/** @type {PointerEvent} */ event) => {
			if (options.tap && event.pointerType !== 'mouse' && wanted())
				showFor(node, label, options.box);
		};
		const onKey = (/** @type {KeyboardEvent} */ event) => {
			if (event.key === 'Escape') hide();
		};
		const hide = () => {
			if (owner === node) hideTooltip();
		};
		node.addEventListener('mouseenter', onEnter);
		node.addEventListener('mouseleave', hide);
		node.addEventListener('focus', onFocus);
		node.addEventListener('blur', hide);
		node.addEventListener('pointerdown', onPointerDown);
		node.addEventListener('pointerup', onPointerUp);
		node.addEventListener('keydown', onKey);
		// While shown, a new text (e.g. a checkbox that was just ticked) replaces
		// the old one in place.
		if (owner === node && tooltipState.visible) tooltipState.text = label;
		return () => {
			node.removeEventListener('mouseenter', onEnter);
			node.removeEventListener('mouseleave', hide);
			node.removeEventListener('focus', onFocus);
			node.removeEventListener('blur', hide);
			node.removeEventListener('pointerdown', onPointerDown);
			node.removeEventListener('pointerup', onPointerUp);
			node.removeEventListener('keydown', onKey);
			// The text changing re-runs the attachment on the same node: keep the
			// tooltip open for that, close it when the node goes away.
			queueMicrotask(() => {
				if (owner === node && !node.isConnected) hideTooltip();
			});
		};
	};
}
