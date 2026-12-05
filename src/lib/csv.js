/**
 * Format one CSV cell. Text that a spreadsheet would run as a formula is
 * prefixed with an apostrophe; numbers are left alone.
 * @param {unknown} value - Cell value
 * @returns {string} Escaped cell
 */
export function csvCell(value) {
	let str = String(value ?? '');
	if (typeof value === 'string' && /^[=+\-@\t\r]/.test(str)) str = `'${str}`;
	return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}
