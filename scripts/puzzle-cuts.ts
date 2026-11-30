/**
 * Cuts the stored clear lines into puzzles and writes `src/puzzles.ts`.
 *
 * Every `goal: clear` line is walked through the rules and the board is taken twice: the move before the first
 * queen goes home, and the move before the first king does. A card going home is a slay unless it is one of the
 * four party cards — a converted aspect is not a monster. Each cut is decoded from its boardstring and the rest
 * of that line is replayed from it, so a pinned board is one already proved winnable.
 *
 * `puzzles/extras.json` adds boards that are not a cut of any line — the fogged hearts endgames, say, where one
 * court card is turned face down so its dig pays the mend the tomb was short by. Those are pinned by the action
 * list the search found, and the generator replays that list before writing the entry, so they carry the same
 * proof as a cut.
 *
 * Every puzzle is goal: clear. A board that cannot be cleared does not go in.
 *
 *   node scripts/run.mjs scripts/puzzle-cuts.ts
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { applyAction, type SolverAction } from '../src/solver';
import { shorthandCard } from '../src/game/card/card';
import { createTombState, FREE_CELL_COUNT, type TombState } from '../src/tombcrawl';
import { decodeBoard, encodeBoard } from '../src/boardstate';
import { tryStep } from './replay';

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
	actions: SolverAction[];
}

interface Cut {
	rank: 'queen' | 'king';
	index: number;
	board: string;
	remaining: number;
	suit: string;
}

interface Pin {
	id: string;
	name: string;
	note: string;
	layout: string;
	seed: number;
	order: number;
	/** The moves a proved line needed from this board: the tomb's patience while it is played. */
	time: number;
}

const DIR = 'solutions';
const EXTRAS = 'puzzles/extras.json';

/** The cards sitting on a foundation, so a move's home is read off the board rather than its text. */
function home(state: TombState): Set<string> {
	return new Set(
		state.game.cards
			.filter((card) => card.location.fixture === 'foundation')
			.map((card) => shorthandCard(card))
	);
}

function start(solution: Solution): TombState {
	return createTombState(solution.seed, FREE_CELL_COUNT[solution.difficulty as 'med'] ?? FREE_CELL_COUNT.med);
}

function move(solution: Solution, state: TombState, index: number): TombState | null {
	return solution.actions?.length
		? applyAction(state, solution.actions[index])
		: tryStep(state, solution.lines[index]);
}

function total(solution: Solution): number {
	return solution.actions?.length ? solution.actions.length : solution.lines.length;
}

/** The board the move before the first queen (or king) goes home. */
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
			if (card.rank !== 'queen' && card.rank !== 'king') continue;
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

/** The cut is only worth pinning if its own line leaves a bare tomb from the decoded board. */
function winsFrom(cut: Cut, solution: Solution): boolean {
	const decoded = decodeBoard(cut.board);
	if (!decoded) return false;
	let state = decoded;
	for (let index = cut.index; index < total(solution); index++) {
		const next = move(solution, state, index);
		if (!next) return false;
		state = next;
	}
	return state.game.cards.every((card) => card.location.fixture === 'foundation');
}

const skipped: string[] = [];
const pins: Pin[] = [];

const files = readdirSync(DIR).filter((name) => name.endsWith('.json')).sort();
for (const file of files) {
	const solution = JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8')) as Solution;
	if (solution.goal !== 'clear') continue;
	for (const cut of cutsFor(solution, file, skipped).filter((cut) => cut.rank === 'king')) {
		if (!winsFrom(cut, solution)) {
			skipped.push(`${file}: the first-${cut.rank} cut does not win from its own board`);
			continue;
		}
		pins.push({
			id: `${solution.seed}-first-${cut.rank}`,
			name: `${solution.seed} · first ${cut.rank}`,
			note: `time ${cut.remaining} · ${cut.suit === 'unknown' ? 'suit still hidden' : `${cut.suit} tomb`}`,
			layout: cut.board,
			seed: solution.seed,
			order: cut.rank === 'queen' ? 0 : 1,
			time: cut.remaining
		});
	}
}

// Hand-pinned boards: not a cut of any stored line, so their own action list is the proof.
if (existsSync(EXTRAS)) {
	const extras = JSON.parse(readFileSync(EXTRAS, 'utf8')) as Extra[];
	for (const extra of extras.filter((extra) => !extra.id.includes('first-queen'))) {
		let state = decodeBoard(extra.layout);
		if (!state) {
			skipped.push(`${extra.id}: the board does not decode`);
			continue;
		}
		let legal = true;
		for (const action of extra.actions) {
			const next = applyAction(state, action);
			if (!next) {
				legal = false;
				break;
			}
			state = next;
		}
		const bare = state.game.cards.every((card) => card.location.fixture === 'foundation');
		if (!legal || !bare) {
			skipped.push(`${extra.id}: its own line does not leave a bare tomb`);
			continue;
		}
		pins.push({
			id: extra.id,
			name: extra.name,
			note: `time ${extra.actions.length} · ${extra.note}`,
			layout: extra.layout,
			seed: Number(extra.id.split('-')[0]),
			time: extra.actions.length,
			order: extra.id.includes('first-queen') ? 2 : 3
		});
	}
}

// King cuts only: one board a deal, earliest first, then the fogged king endgames.
pins.sort((a, b) => a.seed - b.seed || a.order - b.order || a.id.localeCompare(b.id));

const body = pins
	.map(
		(pin) =>
			`\t{\n\t\tid: '${pin.id}',\n\t\tname: '${pin.name}',\n\t\tnote: '${pin.note}',\n\t\ttime: ${pin.time},\n\t\tlayout: '${pin.layout}'\n\t}`
	)
	.join(',\n');

const out = `/**
 * Pinned puzzles: real boards, every one proved clearable.
 *
 * Generated by \`node scripts/run.mjs scripts/puzzle-cuts.ts\` — do not hand-edit a layout. Most entries are the
 * board a proved clear line stood on, taken the move before its first king went home; the
 * generator decodes every cut and replays the rest of that line to a bare tomb before writing it here. The rest
 * come from \`puzzles/extras.json\` — boards no stored line reaches, pinned by the action list that clears them —
 * which is how the hearts tombs appear at all: fog one of their court cards and the dig pays the mend the
 * endgame was short by.
 */
export type Puzzle = { id: string; name: string; note: string; time: number; layout: string };

export const PUZZLES: Puzzle[] = [
${body}
];
`;

writeFileSync('src/puzzles.ts', out);
const suits = new Map<string, number>();
for (const pin of pins) {
	const suit = pin.note.split('· ')[1]?.replace(' tomb', '') ?? 'unknown';
	suits.set(suit, (suits.get(suit) ?? 0) + 1);
}
console.log(
	`${pins.length} puzzles pinned · ${[...suits.entries()].sort().map(([suit, count]) => `${suit} ${count}`).join(' · ')}`
);
for (const line of skipped) console.log(`  skipped ${line}`);
