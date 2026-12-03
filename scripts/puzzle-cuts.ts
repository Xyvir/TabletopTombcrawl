/**
 * Pins the puzzle boards and writes `src/puzzles.ts`.
 *
 * A puzzle is a board, and a board is only a puzzle if it can be cleared from where it stands. So the
 * proof is a search from the decoded board, not a replay of the line the cut came from: the stored
 * lines are written under whatever rules were in force that day, and a rule change leaves their tails
 * unplayable while the board in front of the player is still a real endgame. Every candidate is
 * decoded and handed to the solver; the ones it wins are pinned with the length of its own line as
 * the puzzle's time, and the ones it cannot win go to `puzzles/retired.json` rather than out of the
 * repository — a board a later rule change makes clearable again is read back out of that file.
 *
 * Boards come from three places:
 *  - a cut of a live `goal: clear` line, taken the move before its first king went home;
 *  - `puzzles/extras.json`, boards no stored line reaches, which is how the hearts tombs with a
 *    court card fogged appear at all;
 *  - the pins already in `src/puzzles.ts` and the boards retired in `puzzles/retired.json`, so a run
 *    re-proves the set it has rather than only the deals a fresh clear line happens to touch.
 *
 *   node scripts/run.mjs scripts/puzzle-cuts.ts
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { applyAction, solveTomb, type SolverAction } from '../src/solver';
import { shorthandCard } from '../src/game/card/card';
import { createTombState, FREE_CELL_COUNT, type TombState } from '../src/tombcrawl';
import { decodeBoard, encodeBoard } from '../src/boardstate';
import { PUZZLES } from '../src/puzzles';
import { tryStep } from './replay';
import { difficultyFor, openings, type PuzzleDifficulty } from './puzzle-metric';

interface Solution {
	seed: number;
	difficulty: string;
	goal: string;
	loadout: string;
	moves: number;
	lines: string[];
	actions?: SolverAction[];
}

interface Extra {
	id: string;
	name: string;
	note: string;
	layout: string;
}

interface Cut {
	rank: 'queen' | 'king';
	index: number;
	board: string;
	remaining: number;
	suit: string;
}

interface Candidate {
	id: string;
	name: string;
	note: string;
	layout: string;
	seed: number;
}

interface Pin extends Candidate {
	/** The moves the proving line needed: the tomb's patience while the puzzle is played. */
	time: number;
	/** How hard it reads, from how many of its openings still win — see `puzzle-metric.ts`. */
	difficulty: PuzzleDifficulty;
}

const DIR = 'solutions';
const EXTRAS = 'puzzles/extras.json';
const RETIRED = 'puzzles/retired.json';
/** States the flat arm may spend on a board, then the plan arm's, then the arm that runs both halves. */
const BUDGET = Number(process.env.BUDGET ?? 50_000);
const PLAN_BUDGET = Number(process.env.PLAN_BUDGET ?? 200_000);
const FALLBACK_BUDGET = Number(process.env.FALLBACK_BUDGET ?? 300_000);
/** States one opening may spend proving it still wins, when the difficulty is measured. */
const OPEN_BUDGET = Number(process.env.OPEN_BUDGET ?? 20_000);

/** The cards sitting on a foundation, so a move's home is read off the board rather than its text. */
function home(state: TombState): Set<string> {
	return new Set(
		state.game.cards.filter((card) => card.location.fixture === 'foundation').map((card) => shorthandCard(card))
	);
}

function start(solution: Solution): TombState {
	return createTombState(solution.seed, FREE_CELL_COUNT[solution.difficulty as 'med'] ?? FREE_CELL_COUNT.med);
}

/**
 * Walks a stored line, which is only how the king cuts are found: the boards themselves are proved
 * later, by a search from the board, so a line that stops replaying late only costs its own cuts.
 */
function move(solution: Solution, state: TombState, index: number): TombState | null {
	return solution.actions?.length
		? applyAction(state, solution.actions[index])
		: tryStep(state, solution.lines[index]);
}

function total(solution: Solution): number {
	return solution.actions?.length ? solution.actions.length : solution.lines.length;
}

/** The board the move before the first king goes home. */
function cutsFor(solution: Solution, file: string, skipped: string[]): Cut[] {
	let state = start(solution);
	// A party card sent home is a conversion walking out, not a monster slain: it never counts as a cut.
	const party = new Set(state.draft.map((entry) => entry.id));
	const cuts: Cut[] = [];
	const taken = new Set<string>();

	for (let index = 0; index < total(solution); index++) {
		const next = move(solution, state, index);
		if (!next) {
			skipped.push(`${file}: step ${index + 1} does not replay`);
			return cuts;
		}
		const before = home(state);
		const after = home(next);
		for (const card of next.game.cards) {
			const id = shorthandCard(card);
			if (before.has(id) || !after.has(id) || party.has(id)) continue;
			if (card.rank !== 'king') continue;
			if (taken.has(card.rank)) continue;
			taken.add(card.rank);
			cuts.push({
				rank: card.rank,
				index,
				board: encodeBoard(state),
				remaining: total(solution) - index,
				suit: state.bossSuit ?? 'unknown'
			});
		}
		state = next;
	}
	return cuts;
}

/**
 * The proof: can the board in the string be cleared as it stands? The arms are tried in the order the corpus
 * learned to trust: flat, which takes the shallow endgames in a few hundred states; plan, which reads a
 * release; and fallback, the arm that runs both halves and is the one that covers a board neither of the
 * others can finish on its own. A line from any of them is the puzzle's own, and its length is the time.
 */
function prove(layout: string): number | null {
	const state = decodeBoard(layout);
	if (!state) return null;
	for (const [engine, nodes] of [
		['flat', BUDGET],
		['plan', PLAN_BUDGET],
		['fallback', FALLBACK_BUDGET]
	] as const) {
		const result = solveTomb({ state, goal: 'clear', engine, nodes, timeBudgetMs: 120_000 });
		if (result.solved) return result.steps.length;
	}
	return null;
}

/** The note's own time, rewritten to the line that actually clears the board today. */
function renote(note: string, time: number): string {
	return /^time \d+/.test(note) ? note.replace(/^time \d+/, `time ${time}`) : `time ${time} · ${note}`;
}

const skipped: string[] = [];
const candidates = new Map<string, Candidate>();

const add = (candidate: Candidate) => {
	if (!candidates.has(candidate.layout)) candidates.set(candidate.layout, candidate);
};

// The pins already on the sheet, then the boards a rule change retired, then anything new.
for (const puzzle of PUZZLES) add({ ...puzzle, seed: Number(puzzle.id.split('-')[0]) });
if (existsSync(RETIRED)) {
	for (const retired of JSON.parse(readFileSync(RETIRED, 'utf8')) as Candidate[]) {
		add({ ...retired, seed: retired.seed ?? Number(retired.id.split('-')[0]) });
	}
}

const files = readdirSync(DIR).filter((name) => name.endsWith('.json')).sort();
for (const file of files) {
	const solution = JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8')) as Solution;
	if (solution.goal !== 'clear' || !solution.lines?.length) continue;
	for (const cut of cutsFor(solution, file, skipped)) {
		add({
			id: `${solution.seed}-first-${cut.rank}`,
			name: `${solution.seed} · first ${cut.rank}`,
			note: `time ${cut.remaining} · ${cut.suit === 'unknown' ? 'suit still hidden' : `${cut.suit} tomb`}`,
			layout: cut.board,
			seed: solution.seed
		});
	}
}

// Hand-pinned boards: not a cut of any stored line, so the search is the only proof they get.
if (existsSync(EXTRAS)) {
	for (const extra of JSON.parse(readFileSync(EXTRAS, 'utf8')) as Extra[]) {
		if (extra.id.includes('first-queen')) continue;
		add({ ...extra, seed: Number(extra.id.split('-')[0]) });
	}
}

const pins: Pin[] = [];
const retired: Candidate[] = [];
for (const candidate of candidates.values()) {
	const time = prove(candidate.layout);
	if (time === null) {
		skipped.push(`${candidate.id}: no clear found from the board itself`);
		retired.push(candidate);
		continue;
	}
	const board = decodeBoard(candidate.layout);
	const score = board ? openings(board, time, { window: 0, nodes: OPEN_BUDGET }) : { count: 0, tried: 0, best: time };
	pins.push({ ...candidate, note: renote(candidate.note, time), time, difficulty: difficultyFor(score) });
}

// One board a deal, earliest first.
pins.sort((a, b) => a.seed - b.seed || a.id.localeCompare(b.id));

const body = pins
	.map(
		(pin) =>
			`\t{\n\t\tid: '${pin.id}',\n\t\tname: '${pin.name}',\n\t\tnote: '${pin.note}',\n\t\ttime: ${pin.time},\n\t\tdifficulty: '${pin.difficulty}',\n\t\tlayout: '${pin.layout}'\n\t}`
	)
	.join(',\n');

const out = `/**
 * Pinned puzzles: real boards, every one proved clearable.
 *
 * Generated by \`node scripts/run.mjs scripts/puzzle-cuts.ts\` — do not hand-edit a layout. The proof is a
 * search from the decoded board, so the line this file's \`time\` counts is the solver's own from the
 * position the player is handed rather than a tail of the clear line the board was cut from. Boards that
 * no longer clear under the current rules are kept in \`puzzles/retired.json\` and re-proved on the next run.
 */
export type Puzzle = {
	id: string;
	name: string;
	note: string;
	time: number;
	/** A rough guess from the share of openings that still win, not a promise. */
	difficulty: 'easy' | 'med' | 'hard' | 'very hard';
	layout: string;
};

export const PUZZLES: Puzzle[] = [
${body}
];
`;

writeFileSync('src/puzzles.ts', out);

const retiredSorted = retired.sort((a, b) => a.seed - b.seed || a.id.localeCompare(b.id));

writeFileSync(RETIRED, `${JSON.stringify(retiredSorted, null, '\t')}\n`);

console.log(`${pins.length} puzzles pinned · ${retired.length} retired · ${skipped.length} notes`);
for (const line of skipped) console.log(`  ${line}`);
