/**
 * The pieces of the puzzle measurement that more than one script needs: the canonical board key, the opening
 * count, and the difficulty it implies.
 *
 * Kept apart from `puzzle-unique.ts` (which is a command line tool and runs its own loop) so the generator can
 * ask the same questions without starting a census of the sheet first.
 */
import { encodeBoard } from '../src/boardstate';
import { generateMoves, solveTomb } from '../src/solver';
import type { TombState } from '../src/tombcrawl';

export type Board = TombState;
export type PuzzleDifficulty = 'easy' | 'med' | 'hard' | 'very hard';

export const bare = (state: Board) =>
	state.game.cards.every((card) => card.location.fixture === 'foundation');

/**
 * The board as the rules see it, with the two real symmetries folded in.
 *
 * The boardstring is already a full description of the position — cards, fog, wounds, exhaustion, stone and
 * the chip — so the key is built from it rather than from the state:
 *
 *  - the eight columns are sorted, because nothing in the rules tells the cascades apart;
 *  - the pockets keep their order but lose their gaps, because damage and healing walk the track by relative
 *    order and skip the empty cells. The chip's index, the cell count and the deal's own locked pocket are
 *    written out explicitly, because those three read an index rather than an order.
 *
 * Armed abilities and the restock window are part of the position but not of the board, so they are appended.
 */
export function canonicalKey(state: Board): string {
	const text = encodeBoard(state);
	const body = text.includes(':') ? text.slice(text.indexOf(':') + 1) : text;
	const slash = body.indexOf('/');
	const columns = slash < 0 ? body : body.slice(0, slash);
	const sorted = columns.split('.').sort().join('.');

	const cells = slash < 0 ? '' : body.slice(slash + 1);
	const tilde = cells.lastIndexOf('~');
	const cellText = tilde < 0 ? cells : cells.slice(0, tilde);
	const chipText = tilde < 0 ? '' : cells.slice(tilde + 1);
	const tokens = cellText.split('.');
	const chip = Number(chipText);
	const cut = Number.isFinite(chip) && chip >= 0 ? Math.min(chip, tokens.length) : tokens.length;
	const kept = (list: string[]) => list.filter((token) => token !== '').join('.');
	const pockets = `${tokens.length}:${kept(tokens.slice(0, cut))}#${kept(tokens.slice(cut))}~${chipText}${
		state.stone[4] ? 'L' : ''
	}`;

	const arms = [...state.armed]
		.sort((a, b) => a.cell - b.cell)
		.map((arm) => `${arm.kind}@${arm.cell}${arm.first ? `|${arm.first}` : ''}`)
		.join(',');
	const window = state.itemWindow
		? `${state.itemWindow.cell}:${state.itemWindow.takes}:${state.itemWindow.suit}`
		: '';
	return `${sorted}/${pockets}&${arms}&${window}`;
}

/**
 * A win from a board, by the arms in the order the corpus trusts them: flat first, then plan, then the arm that
 * runs both halves. Only the boards flat gives up on pay the extra, which keeps a clean board cheap.
 */
export function solveAny(state: Board, nodes: number) {
	const flat = solveTomb({ state, goal: 'clear', nodes, timeBudgetMs: 60_000 });
	if (flat.solved) return flat;
	for (const engine of ['plan', 'fallback'] as const) {
		const result = solveTomb({ state, goal: 'clear', engine, nodes: Math.max(nodes, 60_000), timeBudgetMs: 30_000 });
		if (result.solved) return result;
	}
	return flat;
}

export interface Openings {
	/** Openings whose own line, plus the ply that reached it, is within the window of the best. */
	count: number;
	/** Distinct opening boards tried: the room a brute-force player has to get it wrong in. */
	tried: number;
	/** Plies the best line takes. */
	best: number;
}

/**
 * How many ways in, within a window of the best line.
 *
 * Every distinct opening board is handed to the solver once and counts only if its own line, plus the ply that
 * reached it, lands inside the window. An opening that parks a card for nothing costs a ply, so at window 0 it
 * falls out and cannot inflate the count. `best` must be the solver's own line length from the root.
 */
export function openings(
	root: Board,
	best: number,
	options: { window?: number; nodes?: number } = {}
): Openings {
	const window = options.window ?? 0;
	const nodes = options.nodes ?? 20_000;
	const seen = new Map<string, Board>();
	for (const move of generateMoves(root)) {
		if (bare(move.next)) return { count: 1, tried: 1, best };
		const key = canonicalKey(move.next);
		if (!seen.has(key)) seen.set(key, move.next);
	}
	let count = 0;
	for (const child of seen.values()) {
		const result = solveAny(child, nodes);
		if (!result.solved) continue;
		if (1 + result.steps.length <= best + window) count++;
	}
	return { count, tried: seen.size, best };
}

/**
 * How hard a puzzle is, as a rough guess a player can be told.
 *
 * The share of openings that still win is the chance a player poking at the board falls into a solution, so a
 * board where most openings win is easy and a board where one in ten does is hard. Length is the second term: a
 * short line is easy even when it is narrow, and a line long enough to demand a plan is never easy, however many
 * ways in it has. The breakpoints are read off the pinned sheet, where the share runs from 0.10 to 0.82 and the
 * best line from 12 plies to 44.
 *
 * `very hard` is the one-way-in board: exactly one opening still wins. That is narrower than the 0.25 share the
 * hard band allows, and it is a different promise — a hard board can be ground out by poking at it, a very hard
 * one has to be found. A board proved in a single move also reports one win, so the six-opening floor keeps a
 * trivial board out of the band.
 */
export function difficultyFor({ count, tried, best }: Openings): PuzzleDifficulty {
	const share = tried ? count / tried : 0;
	if (count === 1 && tried >= 6) return 'very hard';
	if (share <= 0.25 || best >= 32) return 'hard';
	if (share >= 0.5 && best <= 24) return 'easy';
	return 'med';
}
