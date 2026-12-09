/**
 * Cuts a stored line and asks the search to finish it sooner.
 *
 * A rewind is the natural way to ask "could this card have gone home earlier?", and it cannot be built: `home`
 * takes the card off the board for good, `dig` turns a face-down card up, a burn consumes a draft slot, and the
 * tracker only walks one way. The board has no previous state to step back to.
 *
 * So the line is kept as the spine and cut instead: take the board after move i, hand it to the search, and
 * ask for a finish from there. If the search returns one, the stretch it skipped is wasted work — the moves
 * that set up a home the search could reach anyway — and the splice is a shorter line for the same seed. A cut
 * also fails honestly: most boards on a long line are mid-setup, and from them a small search finds nothing,
 * which is why the walk starts at `START` and moves in `STEP`s rather than trying every move.
 *
 *   FILES=solutions/205723.json node scripts/run.mjs scripts/splice.ts       one line, dry run
 *   FILES=… STEP=5 BUDGET=30000 ENGINE=plan …                               more cuts, a wider search
 *   WRITE=1 …                                                               keep the shorter lines
 *
 * No `FILES` walks every file in `solutions/`, longest first, which is the slow way to use it.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { FREE_CELL_COUNT, createTombState, type TombState } from '../src/tombcrawl';
import { applyAction, solveTomb, type SolverAction, type SolverEngine } from '../src/solver';
import { describeStep } from '../src/notation';
import { replayLine, tryStep, type Solution } from './replay';

const DIR = process.env.DIR ?? 'solutions';
const norm = (text: string) => text.replace(/\s+/g, ' ').trim();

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

interface Splice {
	cut: number;
	finish: number;
	total: number;
	solution: Solution;
}

function spliceFile(path: string): Splice | null {
	const raw = JSON.parse(readFileSync(path, 'utf8')) as Solution;
	const walked = stepsOf(raw);
	if (!walked) return null;
	const { start, steps } = walked;
	const total = steps.length;

	// The engine that wins clears is the release planner; a boss kill is the flat search's kind of deal.
	const engine = (process.env.ENGINE ?? (raw.goal === 'clear' ? 'plan' : 'flat')) as SolverEngine;
	const budget = Number(process.env.BUDGET ?? 30_000);
	const timeBudgetMs = Number(process.env.TIME ?? 60) * 1000;
	const from = Number(process.env.START ?? Math.floor(total * 0.25));
	const every = Math.max(1, Number(process.env.STEP ?? 5));

	let best: Splice | null = null;
	for (let cut = from; cut < total; cut += every) {
		const board = cut === 0 ? start : steps[cut - 1].after;
		const result = solveTomb({
			state: board,
			goal: raw.goal,
			engine,
			strategy: 'best',
			nodes: budget,
			timeBudgetMs,
		});
		if (!result.solved) continue;
		const tail: Step[] = [];
		let state = board;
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
		console.log(`  ${path} · cut ${cut} + finish ${tail.length} = ${candidate.lines.length}, was ${total}`);
		if (!best || candidate.lines.length < best.total) best = { cut, finish: tail.length, total: candidate.lines.length, solution: candidate };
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
	let shortened = 0;
	let moves = 0;
	for (const path of paths) {
		try {
			const before = (JSON.parse(readFileSync(path, 'utf8')) as Solution).lines.length;
			const best = spliceFile(path);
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
