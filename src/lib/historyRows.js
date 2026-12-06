// How the History page shows one ledger row: its type (icon and colour), its
// label, the Change figure and the stock left afterwards. Display only: rows
// are never rewritten.
import { vendorMovementLabel } from './vendorBalances.js';

/** @typedef {import('../types.js').Transaction} Transaction */

/**
 * @typedef {'add' | 'remove' | 'created' | 'deleted' | 'transfer' | 'vendor' | 'merge'} HistoryKind
 */

/**
 * The display type of a ledger row. Rows without an `event` (legacy) are count
 * changes, typed by the sign of the change.
 * @param {Transaction & { historicalTransfer?: boolean }} transaction - A ledger row or combined historical transfer.
 * @returns {HistoryKind} Its type.
 */
export function historyKind(transaction) {
	const event = transaction.event ?? 'countChange';
	if (event === 'stockTransfer' || transaction.historicalTransfer) return 'transfer';
	if (event === 'vendorMovement') return 'vendor';
	if (event === 'itemMerged') return 'merge';
	if (event === 'itemCreated') return 'created';
	if (event === 'itemDeleted') return 'deleted';
	return Number(transaction.newCount) - Number(transaction.previousCount) >= 0 ? 'add' : 'remove';
}

/**
 * The words shown in the Type column.
 * @param {Transaction & { historicalTransfer?: boolean }} transaction - A ledger row.
 * @returns {string} Its label.
 */
export function historyLabel(transaction) {
	switch (historyKind(transaction)) {
		case 'transfer':
			return transaction.historicalTransfer ? 'Historical transfer' : 'Transfer';
		case 'vendor':
			return vendorMovementLabel(transaction);
		case 'merge':
			return 'Item merged';
		case 'created':
			return 'New item';
		case 'deleted':
			return 'Item deleted';
		case 'add':
			return 'Stock added';
		default:
			return 'Stock removed';
	}
}

/**
 * A signed whole number with a real minus sign: +4, −4, 0.
 * @param {number} value - The number.
 * @returns {string} The signed text.
 */
export function formatSigned(value) {
	if (value > 0) return `+${value}`;
	if (value < 0) return `−${Math.abs(value)}`;
	return '0';
}

/**
 * The Change column: the signed amount, "4 moved" for a transfer (the total is
 * unchanged), and a dash for a deletion or a row with no counts.
 * @param {Transaction & { historicalTransfer?: boolean }} transaction - A ledger row.
 * @returns {{ text: string, tone: 'pos' | 'neg' | 'muted' }} What to show and how to colour it.
 */
export function historyChange(transaction) {
	const kind = historyKind(transaction);
	if (kind === 'transfer') {
		const quantity = Number(transaction.quantity);
		return {
			text: Number.isFinite(quantity) && quantity > 0 ? `${quantity} moved` : '—',
			tone: 'muted'
		};
	}
	if (kind === 'deleted') return { text: '—', tone: 'muted' };
	const previous = Number(transaction.previousCount ?? 0);
	const next = Number(transaction.newCount);
	if (!Number.isFinite(next)) return { text: '—', tone: 'muted' };
	const delta = next - previous;
	if (kind === 'merge') return { text: delta === 0 ? '—' : formatSigned(delta), tone: 'muted' };
	return { text: formatSigned(delta), tone: delta > 0 ? 'pos' : delta < 0 ? 'neg' : 'muted' };
}

/**
 * The Stock after column: the item's total once the change was made, or null
 * when the row doesn't record one (a combined historical transfer).
 * @param {Transaction} transaction - A ledger row.
 * @returns {number | null} The total afterwards.
 */
export function historyStockAfter(transaction) {
	if (transaction.newCount === null || transaction.newCount === undefined) return null;
	const next = Number(transaction.newCount);
	return Number.isFinite(next) ? next : null;
}
