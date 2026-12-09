/**
 * Tries to shorten a stored line by chance.
 *
 * The trim in `scripts/prune.ts` removes one move at a time and stops where it stops: a move that matters
 * blocks the removal behind it. This one also makes changes that cost nothing and gain nothing — set a move
 * down later in the line, trade two neighbouring moves — because the line still wins afterwards, and a line
 * in a different order may allow a removal the plain walk could not see. Nothing is kept without a replay
 * that still wins, so a bad change is refused, not measured.
 *
 *   node scripts/run.mjs scripts/refine.ts                 every file in solutions/, dry run
 *   FILES=solutions/2000872.json node scripts/run.mjs scripts/refine.ts
 *   TRIES=600 WRITE=1 ...                                  more attempts, and keep the shorter lines
 *   SEED=7 ...                                             repeat the same run of luck
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { replayLine, type Solution } from './replay';
import { pruneSolution, rebuild } from './prune';

const DIR = process.env.DIR ?? 'solutions';
const TRIES = Number(process.env.TRIES ?? 300);
const WRITE = process.env.WRITE === '1';
/** The note this script leaves, without stacking one per run. See the same rule in `scripts/prune.ts`. */
const REFINED = / ?· refined by \+\d+ moves?/g;

/** A plain linear generator, so `SEED=…` repeats a run of luck exactly. */
function luck(seed: number): () => number {
	let value = seed >>> 0;
	return () => {
		value = (value * 1664525 + 1013904223) >>> 0;
		return value / 2 ** 32;
	};
}

function order(length: number): number[] {
	return Array.from({ length }, (_, index) => index);
}

/** One random change to the move order: a deletion, a swap of neighbours, or a move set down elsewhere. */
function shuffle(current: Solution, rand: () => number): number[] | null {
	const moves = order(current.lines.length);
	if (moves.length < 3) return null;
	const pick = (limit: number) => Math.floor(rand() * limit) % limit;
	const roll = rand();
	if (roll < 0.5) {
		const out = pick(moves.length);
		return moves.filter((index) => index !== out);
	}
	if (roll < 0.75) {
		const at = pick(moves.length - 1);
		[moves[at], moves[at + 1]] = [moves[at + 1], moves[at]];
		return moves;
	}
	const from = pick(moves.length);
	const [held] = moves.splice(from, 1);
	const to = pick(moves.length);
	moves.splice(to, 0, held);
	return moves;
}

function refineFile(path: string): { before: number; after: number; gained: number } | null {
	const raw = JSON.parse(readFileSync(path, 'utf8')) as Solution & { note?: string };
	const start = raw.lines.length;
	// The free trim first: it is the half that always pays, and it leaves a shorter board to shuffle.
	let current = pruneSolution(raw).solution;
	let best = current;
	const rand = luck(Number(process.env.SEED ?? 1) + raw.seed);
	for (let trial = 0; trial < TRIES; trial++) {
		if (current.lines.length < 3) break;
		const trialOrder = shuffle(current, rand);
		if (!trialOrder) continue;
		const candidate = rebuild(current, trialOrder);
		if (!candidate || replayLine(candidate).problems.length) continue;
		current = candidate;
		if (current.lines.length < best.lines.length) best = current;
	}
	if (best.lines.length >= start) return null;
	if (WRITE) {
		raw.lines = best.lines;
		raw.moves = best.lines.length;
		if (raw.actions) raw.actions = best.actions;
		raw.note = `${(raw.note ?? '').replace(REFINED, '')} · refined by +${start - best.lines.length} moves`;
		writeFileSync(path, `${JSON.stringify(raw, null, '\t')}\n`);
	}
	return { before: start, after: best.lines.length, gained: start - best.lines.length };
}

if ((process.argv[1] ?? '').replace(/\\/g, '/').endsWith('scripts/refine.ts')) {
	const files = (process.env.FILES ?? '').split(',').filter(Boolean);
	const paths = files.length
		? files.map((path) => (path.includes('/') ? path : `${DIR}/${path}`))
		: readdirSync(DIR)
				.filter((name) => name.endsWith('.json'))
				.map((name) => `${DIR}/${name}`);
	let shortened = 0;
	let moves = 0;
	for (const path of paths) {
		try {
			const result = refineFile(path);
			if (!result) continue;
			shortened += 1;
			moves += result.gained;
			console.log(
				`${WRITE ? 'refine' : 'want'} ${path} · ${result.before} → ${result.after} · ${result.gained} out · still wins`
			);
		} catch (error) {
			console.log(`skip ${path} · ${(error as Error).message}`);
		}
	}
	console.log(
		`${shortened} of ${paths.length} files shortened · ${moves} moves out${WRITE ? '' : ' · dry run, WRITE=1 to keep'}`
	);
}
