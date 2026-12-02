/**
 * How many ways can a pinned puzzle be solved?
 *
 * A board is worth pinning as a puzzle only if there is one way through it, so this counts the ways in rather
 * than stopping at the first win. It has two measures, because the exact one does not close at these sizes.
 *
 * **The key.** `canonicalKey` is what makes two boards that are the same game count as one:
 *
 *  - the eight hallways are sorted, because nothing in the rules tells the cascades apart — a position whose
 *    columns are permuted has the same moves and the same finish;
 *  - the pockets are written in order but with the empty ones taken out, because damage and healing walk the
 *    track by relative order and skip the gaps. Where a gap sits changes nothing; the order of the pockets
 *    that hold something changes everything. The chip's index, the cell count and the deal's own locked
 *    pocket are kept explicitly, because those three do read an index rather than an order.
 *
 * `AUDIT=1` checks the claim directly: three plies of every pinned board, grouped by key, and any group whose
 * boards disagree on how many moves they have. All twenty come back with no disagreement.
 *
 * **The exact measure** (`EXACT=1`) is a local tablebase: breadth-first by ply, every board deduped by its
 * canonical key, every count carried forward from its parents, stopping the first level a bare tomb appears.
 * It answers "shortest" and "how many" in one pass — and it does not finish. Eight cards is five million
 * positions at twelve plies with the gaps folded, so a board this size cannot be counted by exhaustion; the
 * gap folding is worth about 1.8x (19,680 boards kept at ply 7 against 35,470 with the gaps left in).
 *
 * **The measured default** is the window count: take the solver's best line, then hand every distinct opening
 * board to the solver once and count the ones whose own line, plus the ply that reached it, lands within
 * `WINDOW` plies of the best. An opening that parks a card for nothing costs a ply, so it falls outside a
 * window of 0 and cannot inflate the count. On the twenty pinned boards that takes seconds a board: at window
 * 0 exactly one is single-solution (2000872, one opening of ten tried); at window 1 none, because every board
 * has three or more openings within a ply of its best.
 *
 *   ID=1571-first-king node scripts/run.mjs scripts/puzzle-unique.ts
 *   ALL=1 node scripts/run.mjs scripts/puzzle-unique.ts
 *   ALL=1 WINDOW=1 node scripts/run.mjs scripts/puzzle-unique.ts
 *   ALL=1 EXACT=1 MAXMS=30000 node scripts/run.mjs scripts/puzzle-unique.ts
 */
import { PUZZLES } from '../src/puzzles';
import { decodeBoard, encodeBoard } from '../src/boardstate';
import { generateMoves } from '../src/solver';
import { bare, canonicalKey, difficultyFor, openings, solveAny, type Board } from './puzzle-metric';

const ALL = !!process.env.ALL;
const MAX_MS = Number(process.env.MAXMS ?? 60_000);
/** Stop counting at this many: the only question is one-or-more, and two is already not a puzzle. */
const LINES = Number(process.env.LINES ?? 3);

type Position = { state: Board; key: string };

/**
 * A local tablebase, to the depth of the shortest win: breadth-first, one level a ply, every board deduped by
 * its canonical key and every count summed from its parents. Depth-first was the wrong shape — it re-asked the
 * same board at every budget it could be reached with — while a level walk answers "shortest" and "how many"
 * in the same pass, and stops the moment a bare tomb appears.
 */
function tablebase(root: Board, rootKey: string, deadline: number): {
	plies: number;
	lines: number;
	states: number;
	timedOut: boolean;
} {
	const counts = new Map<string, { depth: number; count: number }>([[rootKey, { depth: 0, count: 1 }]]);
	let frontier: Position[] = [{ state: root, key: rootKey }];
	let states = 0;
	for (let depth = 1; ; depth++) {
		const next: Position[] = [];
		let won = 0;
		for (const position of frontier) {
			const parent = counts.get(position.key)!;
			for (const move of generateMoves(position.state)) {
				states++;
				if (Date.now() > deadline) return { plies: depth, lines: 0, states, timedOut: true };
				const child = move.next;
				if (bare(child)) {
					won += parent.count;
					continue;
				}
				const key = canonicalKey(child);
				const seen = counts.get(key);
				if (!seen) {
					counts.set(key, { depth, count: parent.count });
					next.push({ state: child, key });
				} else if (seen.depth === depth) seen.count += parent.count;
			}
		}
		if (process.env.LEVELS) console.error(`  level ${depth}: ${counts.size} boards kept`);
		if (won) return { plies: depth, lines: won, states, timedOut: false };
		if (!next.length) return { plies: depth, lines: 0, states, timedOut: false };
		frontier = next;
	}
}

/**
 * Soundness check for the key: two boards that share it must have the same moves. Walks three plies of one
 * board, groups the boards by key and reports any group whose boards disagree on how many moves they have.
 */
function audit(root: Board): { groups: number; bad: number; sample: string } {
	const byKey = new Map<string, { moves: number; layout: string }[]>();
	let frontier: Board[] = [root];
	for (let depth = 0; depth < 3; depth++) {
		const next: Board[] = [];
		for (const state of frontier) {
			const key = canonicalKey(state);
			const list = byKey.get(key) ?? [];
			list.push({ moves: generateMoves(state).length, layout: encodeBoard(state) });
			byKey.set(key, list);
			for (const move of generateMoves(state)) next.push(move.next);
		}
		frontier = next.slice(0, 400);
	}
	let bad = 0;
	let sample = '';
	for (const list of byKey.values()) {
		if (list.length < 2) continue;
		const counts = new Set(list.map((entry) => entry.moves));
		if (counts.size > 1) {
			bad++;
			if (!sample) sample = list.map((entry) => `${entry.moves} ${entry.layout}`).join(' | ');
		}
	}
	return { groups: byKey.size, bad, sample };
}

const targets = ALL ? PUZZLES : PUZZLES.filter((puzzle) => puzzle.id === (process.env.ID ?? PUZZLES[0].id));
/** The exact level walk is behind a flag: it is the measure of record, and it does not close at these sizes. */
const EXACT = !!process.env.EXACT;
/** Plies either side of the solver's own line that still count as "a way to solve it". */
const WINDOW = Number(process.env.WINDOW ?? 0);
/** States a single opening may spend proving it still wins. */
const OPEN_BUDGET = Number(process.env.OPEN_BUDGET ?? 20_000);

let singles = 0;
let multis = 0;
let capped = 0;
let failed = 0;
const singleIds: string[] = [];

for (const puzzle of targets) {
	const root = decodeBoard(puzzle.layout);
	if (!root) {
		failed++;
		console.log(`${puzzle.id.padEnd(28)} does not decode`);
		continue;
	}
	const cards = root.game.cards.filter((card) => card.location.fixture !== 'foundation').length;
	const began = Date.now();

	if (process.env.AUDIT) {
		const report = audit(root);
		console.log(`${puzzle.id}: ${report.groups} keys, ${report.bad} disagree on legal moves`);
		if (report.sample) console.log(`  ${report.sample}`);
		continue;
	}

	if (EXACT) {
		const outcome = tablebase(root, canonicalKey(root), began + MAX_MS);
		const lines = Math.min(outcome.lines, LINES);
		const status = outcome.timedOut
			? 'capped'
			: lines === 1
				? 'single'
				: lines === 0
					? 'no line'
					: `${lines >= LINES ? `${LINES}+` : lines} lines`;
		if (status === 'single') {
			singles++;
			singleIds.push(puzzle.id);
		} else if (status === 'capped') capped++;
		else multis++;
		console.log(
			`${puzzle.id.padEnd(28)} ${String(cards).padStart(2)} cards  ${String(outcome.plies).padStart(3)} plies  ${status.padEnd(9)} ${String(outcome.states).padStart(8)} states  ${((Date.now() - began) / 1000).toFixed(1)}s`
		);
		continue;
	}

	const best = solveAny(root, 200_000);
	if (!best.solved) {
		failed++;
		console.log(`${puzzle.id.padEnd(28)} ${String(cards).padStart(2)} cards  no solution found`);
		continue;
	}
	const score = openings(root, best.steps.length, { window: WINDOW, nodes: OPEN_BUDGET });
	const status = score.count === 1 ? 'single' : `${score.count} openings`;
	if (score.count === 1) {
		singles++;
		singleIds.push(puzzle.id);
	} else multis++;
	console.log(
		`${puzzle.id.padEnd(28)} ${String(cards).padStart(2)} cards  best ${String(best.steps.length).padStart(3)}  ${status.padEnd(12)} of ${String(score.tried).padStart(2)} tried  ${difficultyFor(score).padEnd(5)} ${((Date.now() - began) / 1000).toFixed(1)}s`
	);
}

console.log(
	`
${targets.length} boards · ${singles} single-solution · ${multis} with more than one way in · ${capped} capped · ${failed} unsolved`
);
if (singleIds.length) console.log(`single: ${singleIds.join(', ')}`);
