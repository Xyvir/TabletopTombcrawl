import { describe, expect, test } from 'vitest';
import {
	GRID_SIDE,
	MAX_PAGE,
	SEEDS_PER_PAGE,
	clampCell,
	clampPage,
	formatSeed,
	pageRange,
	partsOf,
	seedOf,
	stepInPage,
} from './seedmap';

describe('the by-seed map', () => {
	test('a page and a cell name one seed, and the page starts at zero', () => {
		expect(seedOf(0, 0)).toBe(0);
		expect(seedOf(0, 1)).toBe(1);
		expect(seedOf(0, GRID_SIDE * GRID_SIDE - 1)).toBe(SEEDS_PER_PAGE - 1);
		expect(seedOf(1, 0)).toBe(SEEDS_PER_PAGE);
		// A page is one million seeds: the grid's last cell is the page's last seed.
		expect(SEEDS_PER_PAGE).toBe(GRID_SIDE * GRID_SIDE);
	});

	test('splitting a seed gives back the page and cell it was built from', () => {
		for (const [page, ones] of [
			[0, 0],
			[0, 999_999],
			[3, 678_901],
			[MAX_PAGE, 999_999],
		] as const) {
			expect(partsOf(seedOf(page, ones))).toEqual({ page, ones });
		}
	});

	test('every seed of the last page is still a whole number', () => {
		const last = seedOf(MAX_PAGE, 999_999);
		expect(Number.isSafeInteger(last)).toBe(true);
		expect(partsOf(last + 1).page).toBe(MAX_PAGE);
	});

	test('a nudge steps one seed and a grid row is a thousand seeds', () => {
		expect(partsOf(stepInPage(seedOf(0, 9), 1))).toEqual({ page: 0, ones: 10 });
		expect(partsOf(stepInPage(seedOf(0, 0), GRID_SIDE))).toEqual({ page: 0, ones: GRID_SIDE });
	});

	test('a nudge stops at the page rather than rolling into the next one', () => {
		const first = seedOf(2, 0);
		const last = seedOf(2, 999_999);
		expect(stepInPage(first, -1)).toBe(first);
		expect(stepInPage(last, 1)).toBe(last);
	});

	test('a page is held inside the map, and its range is its own seeds', () => {
		expect(clampPage(-4)).toBe(0);
		expect(clampPage(MAX_PAGE + 40)).toBe(MAX_PAGE);
		expect(clampCell(-1)).toBe(0);
		expect(clampCell(1_000_000)).toBe(999_999);
		expect(pageRange(2)).toEqual({ lo: 2 * SEEDS_PER_PAGE, hi: 3 * SEEDS_PER_PAGE - 1 });
	});

	test('a seed is printed with its thousands grouped', () => {
		expect(formatSeed(SEEDS_PER_PAGE)).toBe('1,000,000');
		expect(formatSeed(SEEDS_PER_PAGE + 7)).toBe('1,000,007');
		expect(formatSeed(1234)).toBe('1,234');
	});
});
