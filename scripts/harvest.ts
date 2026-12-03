/**
 * The harvest ledger: every board the puzzle sweep has considered, not only the ones that became puzzles.
 *
 * `corpus/` is a working folder — it is gitignored, so the slice sweep, its proofs and its rankings vanish from
 * any other checkout. That is fine for a run and useless six months later, when the question is "has 2176 already
 * been tried with one fog?" and the only way to answer it is to re-slice 301 lines and re-prove 295 boards.
 * This file is the part worth keeping: one row per board, with where it came from, what fog it needed, how it read,
 * and what became of it. A `no proof` row is as useful as a pin — it says the board was searched and lost.
 *
 *   node scripts/run.mjs scripts/harvest.ts
 *
 * Reads the sweep's own files (`corpus/slices.json`, `corpus/ranked.json`) and writes `puzzles/harvest.json`;
 * boards that were pinned without coming from the sweep are added from `solutions/<seed>.json`, whose cut ply is
 * read off the line rather than guessed.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createTombState, FREE_CELL_COUNT } from '../src/tombcrawl';
import { decodeBoard, encodeBoard } from '../src/boardstate';
import { applyAction } from '../src/solver';
import { tryStep } from './replay';
import { PUZZLES } from '../src/puzzles';

type Verdict = 'pinned' | 'retired' | 'considered' | 'no proof';

interface SliceRow {
	file: string;
	seed: number;
	goal: string;
	suit: string | null;
	cards: number;
	ply: number | null;
	cut: string;
	best: number | null;
	fog1: number | null;
	fog2: number | null;
	fog1Cards: string[] | null;
	fog2Cards: string[] | null;
	fog1Board: string | null;
	fog2Board: string | null;
}

interface RankedRow {
	seed: number;
	suit: string;
	kind: string;
	cards: number;
	best: number;
	count: number;
	tried: number;
	share: number;
	difficulty: string;
	board: string;
}

interface Board {
	id: string;
	name: string;
	note: string;
	layout: string;
	/** A pin carries the moves its proving line took; a retired board is a bare candidate. */
	time?: number;
	seed?: number;
}

interface HarvestRow {
	/** The deal the board came out of. */
	seed: number;
	/** The line it was cut from: a stored clear, hand-played or solved. */
	source: string;
	/** `slice` is the first-king sweep; `cut` is a board pinned straight off a line. */
	via: 'slice' | 'cut';
	/** Moves played before the cut; null when the source line is gone. */
	ply: number | null;
	/** Extra cards turned face down over the slice: 0, 1 or 2. */
	fog: number;
	/** The cards that fog turned, so the finish can be read without decoding two boards. */
	fogged: string[];
	/** Cards still on the board at the cut. */
	cards: number | null;
	/** Winning openings out of the openings tried; null when the board never proved. */
	openings: { count: number; tried: number } | null;
	/** Moves the proving line took; null when nothing proved it. */
	time: number | null;
	verdict: Verdict;
	/** The board itself, so the row survives its source line being archived. */
	layout: string | null;
}

const holes = (layout: string | null) => {
	const state = layout ? decodeBoard(layout) : null;
	return state ? state.game.cards.filter((card) => card.location.fixture !== 'foundation').length : null;
};

const slices = JSON.parse(readFileSync('corpus/slices.json', 'utf8')) as SliceRow[];
const ranked = new Map(
	(JSON.parse(readFileSync('corpus/ranked.json', 'utf8')) as RankedRow[]).map((row) => [
		row.board,
		{ count: row.count, tried: row.tried }
	])
);

const pins = new Map(PUZZLES.map((puzzle) => [puzzle.layout, puzzle]));
const retiredFile = 'puzzles/retired.json';
const retired = new Map(
	(existsSync(retiredFile) ? (JSON.parse(readFileSync(retiredFile, 'utf8')) as Board[]) : []).map((board) => [
		board.layout,
		board
	])
);

const rows: HarvestRow[] = [];
const taken = new Set<string>();

function add(row: HarvestRow) {
	if (row.layout) {
		if (taken.has(row.layout)) return;
		taken.add(row.layout);
	}
	rows.push(row);
}

function verdictOf(layout: string | null, time: number | null): Verdict {
	if (layout && pins.has(layout)) return 'pinned';
	if (layout && retired.has(layout)) return 'retired';
	return time !== null ? 'considered' : 'no proof';
}

for (const slice of slices) {
	const direct = slice.best;
	add({
		seed: slice.seed,
		source: slice.file,
		via: 'slice',
		ply: slice.ply ?? null,
		fog: 0,
		fogged: [],
		cards: slice.cards,
		openings: ranked.get(slice.cut) ?? null,
		time: direct,
		verdict: verdictOf(slice.cut, direct),
		layout: slice.cut
	});
	// The fog variants were only tried when the board in front of them did not prove, and the second only
	// when the first did not either — so a row here is a record of an attempt, missing board and all.
	if (direct === null && slice.fog1Cards) {
		add({
			seed: slice.seed,
			source: slice.file,
			via: 'slice',
			ply: slice.ply ?? null,
			fog: 1,
			fogged: slice.fog1Cards,
			cards: slice.cards,
			openings: slice.fog1Board ? (ranked.get(slice.fog1Board) ?? null) : null,
			time: slice.fog1,
			verdict: verdictOf(slice.fog1Board, slice.fog1),
			layout: slice.fog1Board
		});
	}
	if (direct === null && slice.fog1 === null && slice.fog2Cards) {
		add({
			seed: slice.seed,
			source: slice.file,
			via: 'slice',
			ply: slice.ply ?? null,
			fog: 2,
			fogged: slice.fog2Cards,
			cards: slice.cards,
			openings: slice.fog2Board ? (ranked.get(slice.fog2Board) ?? null) : null,
			time: slice.fog2,
			verdict: verdictOf(slice.fog2Board, slice.fog2),
			layout: slice.fog2Board
		});
	}
}

/** The ply whose board is this layout, read off the line the pin was cut from. */
function plyOf(seed: number, layout: string): number | null {
	const file = `solutions/${seed}.json`;
	if (!existsSync(file)) return null;
	const solution = JSON.parse(readFileSync(file, 'utf8')) as {
		seed: number;
		difficulty: string;
		lines: string[];
		actions?: unknown[];
	};
	let state = createTombState(solution.seed, FREE_CELL_COUNT[solution.difficulty as 'med'] ?? FREE_CELL_COUNT.med);
	const moves = solution.actions?.length ?? solution.lines.length;
	for (let index = 0; index < moves; index++) {
		if (encodeBoard(state) === layout) return index;
		const next = solution.actions?.length
			? applyAction(state, solution.actions[index] as Parameters<typeof applyAction>[1])
			: tryStep(state, solution.lines[index]);
		if (!next) return null;
		state = next;
	}
	return null;
}

// Every pin and retired board the sweep never saw: they were cut straight off a clear line, so their ply has
// to come from the line itself.
const unharvested: Board[] = [...pins.values(), ...retired.values()];
for (const puzzle of unharvested) {
	const layout = puzzle.layout;
	if (taken.has(layout)) continue;
	const seed = puzzle.seed ?? Number(puzzle.id.split('-')[0]);
	add({
		seed,
		source: `solutions/${seed}.json`,
		via: 'cut',
		ply: plyOf(seed, layout),
		fog: 0,
		fogged: [],
		cards: holes(layout),
		openings: ranked.get(layout) ?? null,
		time: puzzle.time ?? null,
		verdict: pins.has(layout) ? 'pinned' : 'retired',
		layout
	});
}

rows.sort((a, b) => a.seed - b.seed || a.fog - b.fog || (a.ply ?? 0) - (b.ply ?? 0));

writeFileSync('puzzles/harvest.json', `${JSON.stringify(rows, null, '\t')}\n`);

const tally = rows.reduce<Record<string, number>>((all, row) => {
	all[row.verdict] = (all[row.verdict] ?? 0) + 1;
	return all;
}, {});
console.log(
	`${rows.length} boards harvested · ${Object.entries(tally)
		.map(([verdict, count]) => `${count} ${verdict}`)
		.join(' · ')}`
);
