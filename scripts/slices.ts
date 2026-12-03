/**
 * First-king slices of the whole corpus, and the same slice with a little more fog.
 *
 * A slice is the board the move before the first king goes home: the proof's own crawl, stopped at the moment
 * the tomb is about to start paying out. Proved slices are candidate puzzles; a slice that cannot be cleared is
 * re-cut with one and then two cards turned face down, because a board the search cannot finish is not a puzzle
 * but the fog can give it a different, narrow finish.
 *
 * Writes `corpus/slices.json` and prints one line a slice. Run it from the project root:
 *
 *   node scripts/run.mjs scripts/slices.ts
 *
 * It reads `solutions/` and `corpus/slices.json` by relative path, so both are the working folder's —
 * `solutions/` is in the repository but `corpus/` is gitignored, which is why `scripts/harvest.ts` turns this
 * file's output into the committed `puzzles/harvest.json`. `RESUME=1` re-cuts every line but keeps the
 * proofs already in `corpus/slices.json`.
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createTombState, FREE_CELL_COUNT, type TombState } from '../src/tombcrawl';
import { decodeBoard, encodeBoard } from '../src/boardstate';
import { applyAction, solveTomb } from '../src/solver';
import { shorthandCard } from '../src/game/card/card';
import { tryStep } from './replay';

interface Solution {
	seed: number;
	difficulty: string;
	goal: string;
	lines: string[];
	actions?: unknown[];
}

const FLAT = Number(process.env.FLAT ?? 50_000);
const PLAN = Number(process.env.PLAN ?? 150_000);
const SKIP = new Set((process.env.SKIP ?? '').split(',').filter(Boolean).map(Number));

const foundation = (state: TombState) =>
	new Set(state.game.cards.filter((card) => card.location.fixture === 'foundation').map(shorthandCard));

/**
 * The board the first king leaves from, and how many moves were played to reach it; null when the line
 * never sends one home. The ply is the row's provenance: it says where in `solutions/<seed>.json` the slice
 * sits, so a later harvest can walk back to the same board instead of scanning the line again.
 */
function firstKing(solution: Solution): { board: string; ply: number } | null {
	let state = createTombState(solution.seed, FREE_CELL_COUNT[solution.difficulty as 'med'] ?? FREE_CELL_COUNT.med);
	const moves = solution.actions?.length ?? solution.lines.length;
	for (let index = 0; index < moves; index++) {
		const before = foundation(state);
		const next = solution.actions?.length
			? applyAction(state, solution.actions[index] as Parameters<typeof applyAction>[1])
			: tryStep(state, solution.lines[index]);
		if (!next) return null;
		const landed = [...foundation(next)].filter((name) => !before.has(name));
		if (landed.some((name) => name.startsWith('K'))) return { board: encodeBoard(state), ply: index };
		state = next;
	}
	return null;
}

const prove = (state: TombState): number | null => {
	const arms = [
		{ engine: 'flat' as const, nodes: FLAT },
		{ engine: 'plan' as const, nodes: PLAN }
	];
	for (const arm of arms) {
		const result = solveTomb({ state, goal: 'clear', engine: arm.engine, nodes: arm.nodes, timeBudgetMs: 60_000 });
		if (result.solved) return result.steps.length;
	}
	return null;
};

/**
 * Turns the `count` deepest hallway bottoms face down: the stack a player has to dig out. Returns the board
 * and the cards it turned, because the cards are the interesting half of a fogged candidate — a later harvest
 * should read which court card bought the finish, not decode two boards to find out.
 */
function fogged(board: string, count: number): { board: string; cards: string[] } | null {
	const state = decodeBoard(board);
	if (!state) return null;
	const faceUp = (pile: TombState['game']['tableau'][number]) =>
		[...pile].reverse().filter((card) => !state.hidden.includes(shorthandCard(card)));
	const piles = state.game.tableau
		.map((pile, index) => ({ index, depth: pile.length, open: faceUp(pile).length }))
		.filter((pile) => pile.open >= count)
		.sort((a, b) => b.depth - a.depth || a.index - b.index);
	if (!piles.length) return null;
	const chosen = faceUp(state.game.tableau[piles[0].index]).slice(0, count);
	if (chosen.length < count) return null;
	const cards = chosen.map(shorthandCard);
	state.hidden.push(...cards);
	return { board: encodeBoard(state), cards };
}

const files = readdirSync('solutions')
	.filter((name) => name.endsWith('.json'))
	.sort();


const rows: any[] =
	process.env.RESUME && existsSync('corpus/slices.json')
		? (JSON.parse(readFileSync('corpus/slices.json', 'utf8')) as any[])
		: [];
const seen = new Set<string>(rows.map((row) => row.cut as string));
let noCut = 0;
let dead = 0;
for (const file of files) {
	const solution = JSON.parse(readFileSync(`solutions/${file}`, 'utf8')) as Solution;
	if (SKIP.has(solution.seed)) continue;
	const cut = firstKing(solution);
	if (!cut) {
		noCut++;
		continue;
	}
	if (seen.has(cut.board)) continue;
	seen.add(cut.board);
	const state = decodeBoard(cut.board);
	if (!state) {
		dead++;
		continue;
	}
	const cards = state.game.cards.filter((card) => card.location.fixture !== 'foundation').length;
	const suit = state.bossSuit;
	const direct = prove(state);
	let one: number | null = null;
	let two: number | null = null;
	let foggedOne: { board: string; cards: string[] } | null = null;
	let foggedTwo: { board: string; cards: string[] } | null = null;
	if (direct === null) {
		foggedOne = fogged(cut.board, 1);
		if (foggedOne) {
			const variant = decodeBoard(foggedOne.board);
			one = variant ? prove(variant) : null;
		}
		if (one === null) {
			foggedTwo = fogged(cut.board, 2);
			if (foggedTwo) {
				const variant = decodeBoard(foggedTwo.board);
				two = variant ? prove(variant) : null;
			}
		}
	}
	rows.push({
		file,
		seed: solution.seed,
		goal: solution.goal,
		suit,
		cards,
		/** Moves played before the cut: where in `solutions/<file>` this board stands. */
		ply: cut.ply,
		cut: cut.board,
		best: direct,
		fog1: one,
		fog2: two,
		/** The cards each extra fog turned, recorded even when the variant did not prove. */
		fog1Cards: foggedOne?.cards ?? null,
		fog2Cards: foggedTwo?.cards ?? null,
		fog1Board: one !== null ? foggedOne!.board : null,
		fog2Board: two !== null ? foggedTwo!.board : null
	});
	console.log(
		`${String(solution.seed).padEnd(8)} ${String(suit ?? 'none').padEnd(8)} ${String(cards).padStart(2)} cards  ${
			direct !== null ? `direct ${direct}` : `direct -  1 fog ${one ?? '-'}  2 fog ${two ?? '-'}`
		}`
	);
	writeFileSync('corpus/slices.json', `${JSON.stringify(rows, null, '\t')}\n`);
}
console.log(`${rows.length} slices · ${noCut} lines with no king home · ${dead} undecodable`);
