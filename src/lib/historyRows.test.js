import { describe, expect, it } from 'vitest';
import {
	formatSigned,
	historyChange,
	historyKind,
	historyLabel,
	historyStockAfter
} from './historyRows.js';

describe('historyKind', () => {
	it('types legacy rows without an event by the sign of the change', () => {
		expect(historyKind({ previousCount: 5, newCount: 9 })).toBe('add');
		expect(historyKind({ previousCount: 5, newCount: 1 })).toBe('remove');
	});

	it('reads lifecycle, transfer, vendor and merge events', () => {
		expect(historyKind({ event: 'itemCreated', previousCount: 0, newCount: 4 })).toBe('created');
		expect(historyKind({ event: 'itemDeleted', previousCount: 3, newCount: 0 })).toBe('deleted');
		expect(historyKind({ event: 'stockTransfer', previousCount: 8, newCount: 8 })).toBe('transfer');
		expect(historyKind({ event: 'vendorMovement', previousCount: 8, newCount: 6 })).toBe('vendor');
		expect(historyKind({ event: 'itemMerged', previousCount: 2, newCount: 5 })).toBe('merge');
	});

	it('treats a combined historical transfer as a transfer', () => {
		expect(historyKind({ historicalTransfer: true, previousCount: null, newCount: null })).toBe(
			'transfer'
		);
	});
});

describe('historyLabel', () => {
	it('names each type', () => {
		expect(historyLabel({ previousCount: 1, newCount: 3 })).toBe('Stock added');
		expect(historyLabel({ previousCount: 3, newCount: 1 })).toBe('Stock removed');
		expect(historyLabel({ event: 'stockTransfer' })).toBe('Transfer');
		expect(historyLabel({ event: 'stockTransfer', historicalTransfer: true })).toBe(
			'Historical transfer'
		);
		expect(
			historyLabel({ event: 'vendorMovement', vendorAction: 'lend', vendorName: 'Jakes' })
		).toBe('Lent to Jakes');
	});
});

describe('historyChange', () => {
	it('signs count changes and colours them by direction', () => {
		expect(historyChange({ previousCount: 5, newCount: 19 })).toEqual({ text: '+14', tone: 'pos' });
		expect(historyChange({ previousCount: 14, newCount: 10 })).toEqual({
			text: '−4',
			tone: 'neg'
		});
	});

	it('counts a new item from zero', () => {
		expect(historyChange({ event: 'itemCreated', previousCount: null, newCount: 12 })).toEqual({
			text: '+12',
			tone: 'pos'
		});
	});

	it('shows how many moved for a transfer and a dash for a deletion', () => {
		expect(historyChange({ event: 'stockTransfer', quantity: 4 })).toEqual({
			text: '4 moved',
			tone: 'muted'
		});
		expect(historyChange({ event: 'itemDeleted', previousCount: 3, newCount: 0 }).text).toBe('—');
	});
});

describe('historyStockAfter', () => {
	it('is the new total, or null when the row has none', () => {
		expect(historyStockAfter({ newCount: 7 })).toBe(7);
		expect(historyStockAfter({ newCount: null })).toBeNull();
	});
});

describe('formatSigned', () => {
	it('uses a real minus sign', () => {
		expect(formatSigned(3)).toBe('+3');
		expect(formatSigned(-3)).toBe('−3');
		expect(formatSigned(0)).toBe('0');
	});
});
