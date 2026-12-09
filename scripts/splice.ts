/**
 * Cuts a stored line and asks the search to finish it sooner.
 *
 * A rewind is the natural way to ask "could this card have gone home earlier?", and it cannot be built: `home`
 * takes the card off the board for good, `dig` turns a face-down card up, a burn consumes a draft slot, and the
 * tracker only walks one way. The board has no previous state to step back to.
 *
 * So the line is kept as the spine and cut instead: take the board after move i, hand it to the search, and
 * ask for a finish from there. If the search returns one, the stretch it skipped is wasted work, and the splice
 * is a shorter line for the same seed. A cut also fails honestly: most boards on a long line are mid-setup, and
 * from them a small search finds nothing, which is why the walk starts near the end and moves in `STEP`s rather
 * than trying every move.
 *
 *   FILES=solutions/205723.json node scripts/run.mjs scripts/splice.ts       one line, dry run
 *   FILES=… STEP=5 BUDGET=30000 ENGINE=plan …                               more cuts, a wider search
 *   WINDOW=20 …                                                             search 20 moves of progress first
 *   WRITE=1 …                                                               keep the shorter lines
 *
 * `START` is a move count, or a fraction of the line when it is below 1 (`START=0.8` is the last fifth), which is
 * what a sweep over the whole store wants.
 *
 * `WINDOW` is the midgame test. A cut straight to the end asks one search to finish a whole tomb from a board that
 * is still setup, and that usually fails. With a window the cut is walked forward first — twenty moves of plain
 * best-first, no goal — and the finish starts from wherever that got to. A window that banks no home is skipped.
 * Measured on the two longest lines, windows bank homes at every cut and still dead-end: the search pays for homes
 * with the room and health the finish needs, so the window is only worth taking behind a resource gate.
 *
 * No `FILES` walks every file in `solutions/`, longest first, which is the slow way to use it.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { FREE_CELL_COUNT, createTombState, tombPar, type TombState } from '../src/tombcrawl';
import { applyAction, solveTomb, type SolverAction, type SolverEngine } from '../src/solver';
import { describeStep } from '../src/notation';
import { replayLine, tryStep, type Solution } from './replay';

const DIR = process.env.DIR ?? 'solutions';
const norm = (text: string) => text.replace(/\s+/g, ' ').trim();
const homes = (state: TombState) =>
	state.game.cards.filter((card) => card.location.fixture === 'foundation').length;

export interface SpliceOptions {
	engine?: SolverEngine;
	/** States the finishing search may spend, and how long it may take. */
	budget?: number;
	timeMs?: number;
	/** Where to start cutting: a move count, or a fraction of the line when below 1. */
	from?: number;
	/** Moves between cuts. */
	every?: number;
	/** Walk this many moves of plain search before each finish. 0 cuts straight to the finish. */
	window?: number;
	windowNodes?: number;
	windowMs?: number;
	/** Keep the per-cut report to the lines that changed something. */
	quiet?: boolean;
}

export interface Splice {
	/** The move the new line departs from the old one. */
	cut: number;
	/** The kept line's length. */
	total: number;
	solution: Solution;
}

interface Step {
	action?: SolverAction;
	before: TombState;
	after: TombState;
}

/** The line as boards, so a cut has a board to hand the search. */
function stepsOf(solution: Solution): { start: TombState; steps: Step[] } | null {
	const start = createTombState(solution.seed, FREE_CELL_COUNT[solution.difficulty] ?? FREE_CELL_COUNT.med);
	let state = start;
	const steps: Step[] = [];
	if (solution.actions?.length) {
		for (const action of solution.actions) {
			const next = applyAction(state, action);
			if (!next) return null;
			steps.push({ action, before: state, after: next });
			state = next;
		}
		return { start, steps };
	}
	for (const line of solution.lines) {
		const next = tryStep(state, line);
		if (!next) return null;
		steps.push({ before: state, after: next });
		state = next;
	}
	return { start, steps };
}

/** The line as printed text, and the actions behind it when it keeps any. */
function printed(steps: Step[]): { lines: string[]; actions?: SolverAction[] } | null {
	const lines: string[] = [];
	const actions: SolverAction[] = [];
	for (const step of steps) {
		const text = describeStep(step.before, step.after);
		if (!text) return null;
		lines.push(norm(text));
		if (step.action) actions.push(step.action);
	}
	return actions.length === steps.length ? { lines, actions } : { lines };
}

/**
 * The shortest line this cut-and-finish walk finds, or null when every cut is already at most what it found.
 * Every candidate is printed back into transcript text and replayed through the rules before it counts, so a
 * returned line wins the goal it claims by construction.
 */
export function spliceSolution(raw: Solution, options: SpliceOptions = {}): Splice | null {
	const walked = stepsOf(raw);
	if (!walked) return null;
	const { start, steps } = walked;
	const total = steps.length;
	const window = options.window ?? 0;
	const windowNodes = options.windowNodes ?? 20_000;
	const windowMs = options.windowMs ?? 20_000;
	const budget = options.budget ?? 30_000;
	const timeMs = options.timeMs ?? 60_000;
	// The engine that wins clears is the release planner; a boss kill is the flat search's kind of deal.
	const engine = options.engine ?? (raw.goal === 'clear' ? 'plan' : 'flat');
	const asked = options.from ?? Math.floor(total * 0.25);
	const from = Math.max(0, Math.floor(asked < 1 ? total * asked : asked));
	const every = Math.max(1, options.every ?? 5);

	let best: Splice | null = null;
	for (let cut = from; cut < total; cut += every) {
		const board = cut === 0 ? start : steps[cut - 1]!.after;
		// The window: a fixed number of moves of ordinary search, priced as usual, stopping on a win if it gets one.
		const head: Step[] = [];
		let begin = board;
		if (window > 0) {
			const peek = solveTomb({
				state: board,
				goal: raw.goal,
				strategy: 'best',
				depth: window,
				nodes: windowNodes,
				timeBudgetMs: windowMs,
			});
			const walk = peek.solved ? peek.steps : peek.bestSteps;
			const end = walk.length ? walk[walk.length - 1]!.state : board;
			if (!options.quiet)
				console.log(
					`  ${raw.seed} · window at ${cut} · homes ${homes(board)} → ${homes(end)}` +
						` · par ${tombPar(board)} → ${tombPar(end)} · ${walk.length} moves`
				);
			// No home banked in the window means the midgame gave the search nothing; the cut is not worth a finish.
			if (homes(end) <= homes(board)) continue;
			let state = board;
			for (const step of walk) {
				head.push({ action: step.action, before: state, after: step.state });
				state = step.state;
			}
			begin = state;
		}
		const result = solveTomb({
			state: begin,
			goal: raw.goal,
			engine,
			strategy: 'best',
			nodes: budget,
			timeBudgetMs: timeMs,
		});
		if (!result.solved) continue;
		const tail: Step[] = [...head];
		let state = begin;
		for (const step of result.steps) {
			tail.push({ action: step.action, before: state, after: step.state });
			state = step.state;
		}
		const joined = printed([...steps.slice(0, cut), ...tail]);
		if (!joined) continue;
		const candidate: Solution = {
			...raw,
			lines: joined.lines,
			moves: joined.lines.length,
			...(raw.actions ? { actions: joined.actions } : {}),
		};
		if (candidate.lines.length >= total) continue;
		if (replayLine(candidate).problems.length) continue;
		if (!options.quiet)
			console.log(
				`  ${raw.seed} · cut ${cut} + ${window > 0 ? `window ${head.length} + ` : ''}finish ${tail.length - head.length}` +
					` = ${candidate.lines.length}, was ${total}`
			);
		if (!best || candidate.lines.length < best.total) best = { cut, total: candidate.lines.length, solution: candidate };
	}
	return best;
}

if ((process.argv[1] ?? '').replace(/\\/g, '/').endsWith('scripts/splice.ts')) {
	const write = process.env.WRITE === '1';
	const files = (process.env.FILES ?? '').split(',').filter(Boolean);
	const paths = files.length
		? files.map((path) => (path.includes('/') ? path : `${DIR}/${path}`))
		: readdirSync(DIR)
				.filter((name) => name.endsWith('.json'))
				.map((name) => `${DIR}/${name}`)
				.sort((a, b) => {
					const moves = (path: string) => (JSON.parse(readFileSync(path, 'utf8')) as Solution).lines.length;
					return moves(b) - moves(a);
				});
	const options: SpliceOptions = {
		engine: process.env.ENGINE as SolverEngine | undefined,
		budget: process.env.BUDGET ? Number(process.env.BUDGET) : undefined,
		timeMs: process.env.TIME ? Number(process.env.TIME) * 1000 : undefined,
		from: process.env.START ? Number(process.env.START) : undefined,
		every: process.env.STEP ? Number(process.env.STEP) : undefined,
		window: process.env.WINDOW ? Number(process.env.WINDOW) : undefined,
		windowNodes: process.env.WINDOW_NODES ? Number(process.env.WINDOW_NODES) : undefined,
		windowMs: process.env.WINDOW_TIME ? Number(process.env.WINDOW_TIME) * 1000 : undefined,
		quiet: process.env.QUIET === '1',
	};
	let shortened = 0;
	let moves = 0;
	for (const path of paths) {
		try {
			const before = (JSON.parse(readFileSync(path, 'utf8')) as Solution).lines.length;
			const best = spliceSolution(JSON.parse(readFileSync(path, 'utf8')) as Solution, options);
			if (!best) continue;
			shortened += 1;
			moves += before - best.total;
			if (write) {
				const raw = JSON.parse(readFileSync(path, 'utf8')) as Solution & { note?: string; actions?: SolverAction[] };
				raw.lines = best.solution.lines;
				raw.moves = best.total;
				if (raw.actions) raw.actions = best.solution.actions;
				raw.note = `${(raw.note ?? '').replace(/ ?· spliced from move \d+/g, '')} · spliced from move ${best.cut}`;
				writeFileSync(path, `${JSON.stringify(raw, null, '\t')}\n`);
			}
			console.log(
				`${write ? 'splice' : 'want'} ${path} · ${before} → ${best.total} · ${before - best.total} out · still wins`
			);
		} catch (error) {
			console.log(`skip ${path} · ${(error as Error).message}`);
		}
	}
	console.log(
		`${shortened} of ${paths.length} files shortened · ${moves} moves out${write ? '' : ' · dry run, WRITE=1 to keep'}`
	);
}
