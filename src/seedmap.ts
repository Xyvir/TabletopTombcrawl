/**
 * The By Seed map's arithmetic.
 *
 * A page is a million million seeds — 10^12 — and a player picks one on two 1000 x 1000 grids. The first grid
 * chooses which million inside the page, the second the seed inside that million. Each grid holds exactly one
 * million cells, which is why a page is that size: one cell per seed on the second grid, one cell per million on
 * the first.
 *
 * The number is kept well inside what a double holds exactly: 9000 pages of 10^12 is 9 x 10^15, under 2^53, so
 * every seed is a whole number here and every arithmetic step is exact.
 */
export const GRID_SIDE = 1000;
export const SEEDS_PER_MILLION = 1_000_000;
export const SEEDS_PER_PAGE = 1_000_000_000_000;
/** The last page whose seeds still fit a double exactly. */
export const MAX_PAGE = 9000;

const CELLS = GRID_SIDE * GRID_SIDE;
const LAST_SEED = SEEDS_PER_PAGE * (MAX_PAGE + 1) - 1;

/** A cell index on either grid: 0 to 999,999, and never off the grid. */
export const clampCell = (cell: number) => Math.min(CELLS - 1, Math.max(0, Math.floor(Number.isFinite(cell) ? cell : 0)));
export const clampPage = (page: number) => Math.min(MAX_PAGE, Math.max(0, Math.floor(Number.isFinite(page) ? page : 0)));

/** The seed a pair of cells names on a page. */
export function seedOf(page: number, millions: number, ones: number): number {
	return clampPage(page) * SEEDS_PER_PAGE + clampCell(millions) * SEEDS_PER_MILLION + clampCell(ones);
}

export interface SeedParts {
	page: number;
	/** Which million of the page: the first grid's cell. */
	millions: number;
	/** The seed inside that million: the second grid's cell. */
	ones: number;
}

/** The three cells a seed sits in, which is the inverse of `seedOf`. */
export function partsOf(seed: number): SeedParts {
	const held = Math.min(LAST_SEED, Math.max(0, Math.floor(Number.isFinite(seed) ? seed : 0)));
	const page = Math.floor(held / SEEDS_PER_PAGE);
	const inside = held - page * SEEDS_PER_PAGE;
	return { page, millions: Math.floor(inside / SEEDS_PER_MILLION), ones: inside % SEEDS_PER_MILLION };
}

/**
 * One nudge of a selection. `millions` counts whole millions — one cell on the first grid — and `ones` single
 * seeds on the second. The step is held inside the page: a nudge off the end of it stops at the page's last seed
 * rather than rolling into the next page, where the grids would be showing a different million.
 */
export function stepInPage(seed: number, millions: number, ones: number): number {
	const { page } = partsOf(seed);
	const low = page * SEEDS_PER_PAGE;
	const high = low + SEEDS_PER_PAGE - 1;
	const moved = seed + millions * SEEDS_PER_MILLION + ones;
	return Math.min(high, Math.max(low, moved));
}

/** First and last seed of a page, for the range read that loads its marks. */
export function pageRange(page: number): { lo: number; hi: number } {
	const lo = clampPage(page) * SEEDS_PER_PAGE;
	return { lo, hi: lo + SEEDS_PER_PAGE - 1 };
}

/** `1,234,567` — the seed printed the way the two grids read it. */
export const formatSeed = (seed: number) => Math.floor(seed).toLocaleString('en-US');

/**
 * `3.3023e10` — the same number with its scale on show. A page is 10^12, so a seed is always a page number
 * times 10^12 plus a page-relative seed, and the exponent says which power of ten the whole number sits on.
 */
export function eNotation(value: number, digits = 4): string {
	const whole = Math.floor(Math.abs(value));
	if (!whole) return '0';
	let exponent = Math.floor(Math.log10(whole));
	let mantissa = value / 10 ** exponent;
	// A value that rounds up to ten belongs on the next power: 999,999 is 1e6, not 10e5.
	if (Number(mantissa.toFixed(digits)) >= 10) {
		mantissa /= 10;
		exponent += 1;
	}
	const trimmed = mantissa.toFixed(exponent === 0 ? 0 : digits).replace(/\.?0+$/, '');
	return `${trimmed}e${exponent}`;
}

/**
 * The three place values a seed is made of, each as the number it contributes: the seed inside the million,
 * the million's own value, and the page's. The readout prints the first in full and the other two as powers
 * of ten, because only the singles place is small enough to read as digits.
 */
export function placeValues(seed: number): { singles: number; millions: number; page: number } {
	const { page, millions, ones } = partsOf(seed);
	return { singles: ones, millions: millions * SEEDS_PER_MILLION, page: page * SEEDS_PER_PAGE };
}
