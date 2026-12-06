/**
 * Utility functions for table formatting and styling
 */

export function capitalizeWords(str) {
	return str
		.split(' ')
		.map((word) => word.charAt(0).toUpperCase() + word.slice(1))
		.join(' ');
}

/**
 * Format a money amount as "$1,234.50" (no space after the sign).
 * @param {number} amount - The amount
 * @returns {string} The formatted amount
 */
function formatMoney(amount) {
	return `$${amount.toLocaleString('en-US', {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2
	})}`;
}

/**
 * Format an item's unit cost, e.g. "$106.80".
 * @param {number|string|null|undefined} cost - Stored unit cost
 * @returns {string} The formatted cost, or '' when missing or not a number
 */
export function formatCost(cost) {
	if (cost == null || cost === '') return '';
	const numericCost = parseFloat(cost);
	return !isNaN(numericCost) ? formatMoney(numericCost) : '';
}

/**
 * Format the stock value of an item (count × unit cost), e.g. "$1,234.50".
 * @param {number|string|null|undefined} count - Stored count
 * @param {number|string|null|undefined} cost - Stored unit cost
 * @returns {string} The formatted value, or '' when either input is missing
 */
export function formatTotalValue(count, cost) {
	if (count == null || cost == null || count === '' || cost === '') return '';
	const numericCount = parseFloat(count);
	const numericCost = parseFloat(cost);
	if (isNaN(numericCount) || isNaN(numericCost)) return '';
	return formatMoney(numericCount * numericCost);
}

/**
 * Resolve booth ids to their display labels.
 * @param {string[] | string} booths - Booth id(s) as stored on an item.
 * @param {Object.<string, {label: string, color: string}>} [boothsById] - The
 *   active group's managed booths, keyed by id. Ids not present here are
 *   "unmanaged" (e.g. a deleted booth still tagged on an old item) and fall
 *   back to a capitalized version of the raw id.
 * @returns {string[]} Display labels, in the same order as `booths`.
 */
export function formatBooths(booths, boothsById = {}) {
	if (!booths || booths.length === 0) return [];
	const boothArray = Array.isArray(booths) ? booths : [booths];
	return boothArray.map(
		(booth) =>
			boothsById[booth]?.label ?? booth.charAt(0).toUpperCase() + booth.slice(1).toLowerCase()
	);
}

/**
 * Whether an item is at or below its low-stock threshold.
 * A threshold of 0 (or missing) means "no alert configured", so it never flags.
 * @param {{ count?: number|string, lowCount?: number|string }} item
 * @returns {boolean} true when stock has reached the low-stock alert level
 */
export function isLowStock(item) {
	const count = parseFloat(item?.count) || 0;
	const low = parseFloat(item?.lowCount) || 0;
	return low > 0 && count <= low;
}

/**
 * Map a storage type to an icon name understood by `Icon.svelte`.
 * @param {string} storageType - the item's storage type
 * @returns {string} the icon name (defaults to 'package')
 */
export function getStorageTypeIcon(storageType) {
	switch ((storageType || '').toLowerCase()) {
		case 'freezer':
			return 'snowflake';
		case 'refrigerator':
			return 'thermometer';
		case 'dry storage':
			return 'package';
		default:
			return 'package';
	}
}

/**
 * Booth colors end up inside inline `style` attributes, so only a plain hex
 * color is ever used; anything else becomes a neutral grey.
 * @param {unknown} color - Stored color
 * @returns {string} A safe hex color
 */
export function safeBoothColor(color) {
	return typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#374151';
}

/**
 * Resolve a booth id to its chip style.
 * @param {string} boothId - The raw booth id as stored on an item (NOT the
 *   formatted display label — see formatBooths).
 * @param {Object.<string, {label: string, color: string}>} [boothsById] - The
 *   active group's managed booths, keyed by id.
 * @returns {{backgroundColor: string, color: string}} Chip background + text color.
 *   Ids not present in `boothsById` (unmanaged/deleted booths) get a neutral
 *   grey fallback rather than disappearing.
 */
export function getBoothStyle(boothId, boothsById = {}) {
	const booth = boothsById[boothId];
	return booth
		? { backgroundColor: safeBoothColor(booth.color), color: '#FFFFFF' }
		: { backgroundColor: '#374151', color: '#E5E7EB' };
}

// `numeric` columns are right-aligned with tabular figures.
/**
 * The colour a booth pill is tinted with: the booth's own (sanitized) colour, or
 * the theme's muted grey for an unmanaged/deleted booth id.
 * @param {string} boothId - The raw booth id as stored on an item
 * @param {Object.<string, {label: string, color: string}>} [boothsById] - The
 *   active group's managed booths, keyed by id.
 * @returns {string} A hex colour or a CSS variable reference
 */
export function boothTagColor(boothId, boothsById = {}) {
	const booth = boothsById[boothId];
	return booth ? safeBoothColor(booth.color) : 'var(--calm-muted)';
}

export const TABLE_COLUMNS = [
	{ name: 'name', width: '26%', minWidth: '10rem', numeric: false },
	{ name: 'count', width: '7%', minWidth: '4.5rem', numeric: true },
	{ name: 'lowCount', width: '8%', minWidth: '5.5rem', numeric: true },
	{ name: 'cost', width: '9%', minWidth: '6rem', numeric: true },
	{ name: 'totalValue', width: '10%', minWidth: '7rem', numeric: true },
	{ name: 'stockByStorage', width: '20%', minWidth: '11rem', numeric: false },
	{ name: 'booths', width: '16%', minWidth: '9rem', numeric: false },
	{ name: '', width: '4%', minWidth: '2.75rem', numeric: false }
];

/**
 * Resolve a transition/animation duration, collapsing to 0 when the user
 * prefers reduced motion.
 * @param {number} base - the intended duration in milliseconds
 * @param {boolean} reducedMotion - whether the user prefers reduced motion
 * @returns {number} the duration to use in milliseconds
 */
export function motionDuration(base, reducedMotion) {
	return reducedMotion ? 0 : base;
}

/**
 * Duration (ms) for a table row's exit (fade-out) transition.
 *
 * Rows fade out only on an explicit delete. Search / pagination changes are
 * list replacements, not deletes: their removals must resolve in 0ms so a
 * leaving `<tr>` is never left mid-fade. Svelte pins outroing rows with
 * `position: absolute` so surviving rows can `animate:flip`, and an absolutely
 * positioned `<tr>` blockifies — dropping out of the table's column model and
 * collapsing its cells. A 0ms exit removes the row before that is ever visible.
 * @param {boolean} isDeleting - whether the row is leaving due to an explicit delete
 * @param {boolean} reducedMotion - whether the user prefers reduced motion
 * @returns {number} the duration to use in milliseconds
 */
export function rowExitDuration(isDeleting, reducedMotion) {
	return reducedMotion || !isDeleting ? 0 : 150;
}

/**
 * Header label for a table column, in sentence case.
 * @param {string} columnName - Column key from TABLE_COLUMNS
 * @returns {string} The label
 */
export function getColumnDisplayName(columnName) {
	switch (columnName) {
		case 'totalValue':
			return 'Value';
		case 'booths':
			return 'Booths';
		case 'lowCount':
			return 'Low alert';
		case 'cost':
			return 'Unit cost';
		case 'stockByStorage':
			return 'Location';
		default:
			return columnName.charAt(0).toUpperCase() + columnName.slice(1);
	}
}
