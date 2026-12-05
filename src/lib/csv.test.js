import { describe, it, expect } from 'vitest';
import { csvCell } from './csv';

describe('csvCell', () => {
	it.each(['=1+1', '+1', '-1', '@x', '\tx'])('neutralizes the formula-like text %j', (text) => {
		expect(csvCell(text)).toBe(`'${text}`);
	});

	it('leaves numbers, including negative ones, alone', () => {
		expect(csvCell(-3)).toBe('-3');
	});

	it('quotes commas and quotes after neutralizing', () => {
		expect(csvCell('=A1,b')).toBe('"\'=A1,b"');
		expect(csvCell(null)).toBe('');
	});
});
