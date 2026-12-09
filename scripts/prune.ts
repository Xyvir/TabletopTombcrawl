/**
 * Trims the moves a stored line does not need.
 *
 * A hand-played transcript records what a player did and a solver's line records what a search did; neither
 * is a shortest proof. An arm that is never spent, a card parked and taken back, a dig that waits three moves
 * for its reason — each one is legal, each prints back as itself, and none of them is needed.
 *
 * So the trim is an experiment, not a reading of the log: take one move out, replay the rest through the
 * rules, and keep the shorter line only when it still wins the goal it claims. Anything the removed move was
 * holding up makes a later step illegal and the trial is thrown away, which is why an armed glyph, a burn or
 * a dig only goes when nothing behind it leans on it.
 *
 * A line that keeps `actions` is trimmed the same way, and its printed `lines` are rebuilt from the surviving
 * actions with `describeStep`, so the text still says what the line plays.
 *
 *   node scripts/run.mjs scripts/prune.ts                 every file in solutions/, dry run
 *   FILES=solutions/2000872.json node scripts/run.mjs scripts/prune.ts    just one
 *   WRITE=1 ...                                          rewrite the files that shortened
 *   PASSES=4 ...                                         how many passes over each line (it stops early)
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { FREE_CELL_COUNT, createTombState } from '../src/tombcrawl';
import { applyAction, type SolverAction } from '../src/solver';
import { describeStep } from '../src/notation';
import { replayLine, type Solution } from './replay';

const DIR = process.env.DIR ?? 'solutions';

/**
 * The printed text of a run of actions, in the same click notation the app logs. Null when a step cannot be
 * printed, which is the signal to leave that file alone rather than write text nobody can check.
 */
function print(solution: Solution, actions: SolverAction[]): string[] | null {
	let state = createTombState(solution.seed, FREE_CELL_COUNT[solution.difficulty] ?? FREE_CELL_COUNT.med);
	const lines: string[] = [];
	for (const action of actions) {
		const next = applyAction(state, action);
		if (!next) return null;
		const text = describeStep(state, next);
		if (!text) return null;
		lines.push(text.replace(/\s+/g, ' ').trim());
		state = next;
	}
	return lines;
}

/** The line made of these moves, in this order: a subset is a trim, a permutation is a shuffle. */
export function rebuild(solution: Solution, order: number[]): Solution | null {
	const lines = order.map((index) => solution.lines[index]);
	if (!solution.actions?.length) return { ...solution, lines, moves: lines.length };
	const actions = order.map((index) => solution.actions![index]);
	const text = print(solution, actions);
	if (!text) return null;
	return { ...solution, lines: text, moves: text.length, actions };
}

export interface Trimmed {
	solution: Solution;
	removed: number;
}

/**
 * One greedy pass walks the line from its end backwards, because the last moves are the ones whose removal
 * costs the fewest trials: drop the move, replay, keep it out if the line still wins. A later pass can find
 * more, since a move that would not go on the first walk may go once another one is gone.
 */
export function pruneSolution(solution: Solution, passes = 1): Trimmed {
	let current: Solution = {
		...solution,
		lines: [...solution.lines],
		...(solution.actions ? { actions: [...solution.actions] } : {}),
	};
	let removed = 0;
	for (let pass = 0; pass < Math.max(1, passes); pass++) {
		let shortened = false;
		for (let index = current.lines.length - 1; index >= 0; index--) {
			const order = current.lines.map((_, at) => at).filter((at) => at !== index);
			const trial = rebuild(current, order);
			if (!trial || replayLine(trial).problems.length) continue;
			current = trial;
			removed += 1;
			shortened = true;
		}
		if (!shortened) break;
	}
	return { solution: current, removed };
}

/**
 * The note this pass leaves, without stacking one per run. The strip is global and the marker goes on the end, so
 * a note that already carries a splice or a refine keeps it and the newer trim reads last: the file was changed
 * in that order.
 */
const PRUNED = / ?· pruned \d+ no-op moves?/g;

/**
 * Trims one file and, with `write`, puts the shorter line back. Returns how many moves came out.
 * The rest of the file — seed, party, note, date — is left as it was.
 */
export function pruneFile(path: string, { write, passes }: { write: boolean; passes: number }): number {
	const raw = JSON.parse(readFileSync(path, 'utf8')) as Solution & { note?: string; actions?: SolverAction[] };
	const { solution, removed } = pruneSolution(raw, passes);
	if (!removed) return 0;
	if (write) {
		raw.lines = solution.lines;
		raw.moves = solution.lines.length;
		if (raw.actions) raw.actions = solution.actions;
		raw.note = `${(raw.note ?? '').replace(PRUNED, '')} · pruned ${removed} no-op move${removed === 1 ? '' : 's'}`;
		writeFileSync(path, `${JSON.stringify(raw, null, '\t')}\n`);
	}
	return removed;
}

// The runner only runs as the entry: the merge imports `pruneSolution` from here.
if ((process.argv[1] ?? '').replace(/\\/g, '/').endsWith('scripts/prune.ts')) {
	const write = process.env.WRITE === '1';
	// One pass is not enough: a move that would not go leaves a board the moves after it still stand on, so
	// pulling one out can free a later move that was already tried. Four passes drain that, and a clean pass
	// stops the walk early.
	const passes = Number(process.env.PASSES ?? 4);
	const files = (process.env.FILES ?? '').split(',').filter(Boolean);
	const paths = files.length
		? files.map((path) => (path.includes('/') ? path : `${DIR}/${path}`))
		: readdirSync(DIR)
				.filter((name) => name.endsWith('.json'))
				.map((name) => `${DIR}/${name}`);
	let trimmed = 0;
	let total = 0;
	for (const path of paths) {
		try {
			const removed = pruneFile(path, { write, passes });
			if (!removed) continue;
			trimmed += 1;
			total += removed;
			const after = replayLine(JSON.parse(readFileSync(path, 'utf8')) as Solution);
			console.log(
				`${write ? 'trim' : 'want'} ${path} · ${removed} out · ${after.problems.length ? 'NO LONGER WINS' : 'still wins'}`
			);
		} catch (error) {
			console.log(`skip ${path} · ${(error as Error).message}`);
		}
	}
	console.log(`${trimmed} of ${paths.length} files shortened · ${total} moves out${write ? '' : ' · dry run, WRITE=1 to keep'}`);
}
