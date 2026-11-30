import { describe, expect, test } from 'vitest';
import { decodeBoard } from './boardstate';
import { PUZZLES } from './puzzles';

describe('pinned puzzles', () => {
	test('every pinned board decodes, carries its seed, and stands on a chip', () => {
		expect(PUZZLES.length).toBeGreaterThan(0);
		// One mark per square: a duplicate id would collide in the sheet's keyed each.
		expect(new Set(PUZZLES.map((puzzle) => puzzle.id)).size).toBe(PUZZLES.length);
		for (const puzzle of PUZZLES) {
			const board = decodeBoard(puzzle.layout);
			expect(board, puzzle.id).not.toBeNull();
			expect(board!.seed, puzzle.id).toBe(Number(puzzle.id.split('-')[0]));
			expect(board!.chip, puzzle.id).toBeGreaterThanOrEqual(-1);
			expect(board!.chip, puzzle.id).toBeLessThanOrEqual(board!.game.cells.length);
			// A puzzle is a board to play, not a finished crawl: something is still in the tomb.
			expect(board!.game.cards.some((card) => card.location.fixture !== 'foundation'), puzzle.id).toBe(true);
			// Every pinned board is a clear: nothing goes in that the search could not take to a bare tomb.
			// The proved line is the board's reference time: the note names it, and the solved screen reads it.
			expect(puzzle.time, puzzle.id).toBeGreaterThan(0);
			expect(puzzle.note, puzzle.id).toMatch(new RegExp(`^time ${puzzle.time} · `));
		}
	});
});
