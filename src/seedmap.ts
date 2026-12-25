/**
 * The By Seed map's arithmetic.
 *
 * A page is one million seeds — 10^6 — picked on a single 1000 x 1000 grid with one cell per seed. Pages
 * carry the rest of the range.
 *
 * The number is kept well inside what a double holds exactly: 9,000,000,000 pages of 10^6 is 9 x 10^15,
 * under 2^53, so every seed is a whole number here and every arithmetic step is exact.
 */
export const GRID_SIDE = 1000;
export const SEEDS_PER_PAGE = 1_000_000;
/** The last page whose seeds still fit a double exactly. */
export const MAX_PAGE = 9_000_000_000;

const CELLS = GRID_SIDE * GRID_SIDE;
const LAST_SEED = SEEDS_PER_PAGE * (MAX_PAGE + 1) - 1;

/** A cell index on the grid: 0 to 999,999, and never off the grid. */
export const clampCell = (cell: number) => Math.min(CELLS - 1, Math.max(0, Math.floor(Number.isFinite(cell) ? cell : 0)));
export const clampPage = (page: number) => Math.min(MAX_PAGE, Math.max(0, Math.floor(Number.isFinite(page) ? page : 0)));

/** The seed a page and a cell name. */
export function seedOf(page: number, ones: number): number {
	return clampPage(page) * SEEDS_PER_PAGE + clampCell(ones);
}

export interface SeedParts {
	page: number;
	/** The seed inside the page: the grid's cell. */
	ones: number;
}

/** The page and cell a seed sits in, which is the inverse of `seedOf`. */
export function partsOf(seed: number): SeedParts {
	const held = Math.min(LAST_SEED, Math.max(0, Math.floor(Number.isFinite(seed) ? seed : 0)));
	const page = Math.floor(held / SEEDS_PER_PAGE);
	return { page, ones: held - page * SEEDS_PER_PAGE };
}

/**
 * One nudge of a selection, in single seeds. The step is held inside the page: a nudge off the end of it
 * stops at the page's last seed rather than rolling into the next page, where the grid would be showing
 * different seeds.
 */
export function stepInPage(seed: number, ones: number): number {
	const { page } = partsOf(seed);
	const low = page * SEEDS_PER_PAGE;
	const high = low + SEEDS_PER_PAGE - 1;
	return Math.min(high, Math.max(low, seed + ones));
}

/** First and last seed of a page, for the range read that loads its marks. */
export function pageRange(page: number): { lo: number; hi: number } {
	const lo = clampPage(page) * SEEDS_PER_PAGE;
	return { lo, hi: lo + SEEDS_PER_PAGE - 1 };
}

/** `1,234,567` — the seed printed the way its digits read. */
export const formatSeed = (seed: number) => Math.floor(seed).toLocaleString('en-US');
