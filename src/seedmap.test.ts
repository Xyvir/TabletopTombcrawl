import { describe, expect, test } from 'vitest';
import {
	GRID_SIDE,
	MAX_PAGE,
	SEEDS_PER_MILLION,
	SEEDS_PER_PAGE,
	clampCell,
	clampPage,
	eNotation,
	formatSeed,
	pageRange,
	partsOf,
	placeValues,
	seedOf,
	stepInPage,
} from './seedmap';

describe('the by-seed map', () => {
	test('two grids and a page name one seed, and the page starts at zero', () => {
		expect(seedOf(0, 0, 0)).toBe(0);
		expect(seedOf(0, 0, 1)).toBe(1);
		expect(seedOf(0, 1, 0)).toBe(SEEDS_PER_MILLION);
		expect(seedOf(1, 0, 0)).toBe(SEEDS_PER_PAGE);
		// The last cell of the second grid on the first page is the page's last seed.
		expect(seedOf(0, GRID_SIDE * GRID_SIDE - 1, GRID_SIDE * GRID_SIDE - 1)).toBe(SEEDS_PER_PAGE - 1);
	});

	test('splitting a seed gives back the cells it was built from', () => {
		for (const [page, millions, ones] of [
			[0, 0, 0],
			[0, 999_999, 999_999],
			[3, 12_345, 678_901],
			[MAX_PAGE, 999_999, 999_999],
		] as const) {
			expect(partsOf(seedOf(page, millions, ones))).toEqual({ page, millions, ones });
		}
	});

	test('every seed of the last page is still a whole number', () => {
		const last = seedOf(MAX_PAGE, 999_999, 999_999);
		expect(Number.isSafeInteger(last)).toBe(true);
		expect(partsOf(last + 1).page).toBe(MAX_PAGE);
	});

	test('a nudge steps one cell and carries between the grids', () => {
		// Off the end of a million, the step lands on the first seed of the next one.
		expect(partsOf(stepInPage(seedOf(0, 4, 999_999), 0, 1))).toEqual({ page: 0, millions: 5, ones: 0 });
		// A whole grid row is a thousand cells on the second grid: a thousand seeds.
		expect(partsOf(stepInPage(seedOf(0, 4, 0), 0, GRID_SIDE))).toEqual({ page: 0, millions: 4, ones: GRID_SIDE });
		// One cell of the first grid is a million seeds.
		expect(partsOf(stepInPage(seedOf(0, 4, 0), 1, 0))).toEqual({ page: 0, millions: 5, ones: 0 });
	});

	test('a nudge stops at the page rather than rolling into the next one', () => {
		const first = seedOf(2, 0, 0);
		const last = seedOf(2, 999_999, 999_999);
		expect(stepInPage(first, 0, -1)).toBe(first);
		expect(stepInPage(first, -1, 0)).toBe(first);
		expect(stepInPage(last, 0, 1)).toBe(last);
		expect(stepInPage(last, 1, 0)).toBe(last);
	});

	test('a page is held inside the map, and its range is its own seeds', () => {
		expect(clampPage(-4)).toBe(0);
		expect(clampPage(MAX_PAGE + 40)).toBe(MAX_PAGE);
		expect(clampCell(-1)).toBe(0);
		expect(clampCell(1_000_000)).toBe(999_999);
		expect(pageRange(2)).toEqual({ lo: 2 * SEEDS_PER_PAGE, hi: 3 * SEEDS_PER_PAGE - 1 });
	});

	test('a seed is printed with its thousands grouped', () => {
		expect(formatSeed(SEEDS_PER_PAGE)).toBe('1,000,000,000,000');
		expect(formatSeed(SEEDS_PER_PAGE + SEEDS_PER_MILLION + 7)).toBe('1,000,001,000,007');
		expect(formatSeed(1234)).toBe('1,234');
	});

	test('a seed also reads as a page and a power of ten', () => {
		expect(eNotation(0)).toBe('0');
		expect(eNotation(1234)).toBe('1.234e3');
		expect(eNotation(SEEDS_PER_PAGE)).toBe('1e12');
		expect(eNotation(33_023_000_000)).toBe('3.3023e10');
		// A value that rounds up to ten moves to the next power rather than printing as 10e5.
		expect(eNotation(999_999)).toBe('1e6');
		expect(eNotation(999_999_999_999)).toBe('1e12');
		// The three places add up to the seed, and only the singles place is printed as digits.
		const places = placeValues(3 * SEEDS_PER_PAGE + 12_345 * SEEDS_PER_MILLION + 678_901);
		expect(places).toEqual({ singles: 678_901, millions: 12_345 * SEEDS_PER_MILLION, page: 3 * SEEDS_PER_PAGE });
		expect(places.singles + places.millions + places.page).toBe(3 * SEEDS_PER_PAGE + 12_345 * SEEDS_PER_MILLION + 678_901);
		expect(eNotation(places.millions)).toBe('1.2345e10');
		expect(eNotation(places.page)).toBe('3e12');
	});
});
