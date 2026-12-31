/**
 * Builds the reference corpus: one winnable deal for each of the 256 loadouts under the current
 * rules, where a loadout is the suit of each drafted role in draw order (kin, class, glyph,
 * consumable — 4^4 assignments, because the roles are independent and suits may repeat).
 *
 * The corpus is boss-agnostic for now: the boss a deal happens to show is recorded, but it is not
 * part of the key, so whichever boss appears makes that loadout covered.
 *
 * MODE=plan  scan deals, bucket candidate seeds per key (no solving)
 * MODE=solve take every SHARDSth key, try its candidates until one clears
 * MODE=merge fold the shard files into one corpus
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { DRAFT_CELL_COUNT, FREE_CELL_COUNT, createTombState, type Difficulty, type TombState } from '../src/tombcrawl';
import { ORGANIZE_WEIGHTS, solveTomb, type SolverEngine } from '../src/solver';
import { writeSolution } from './solution';
import { replayLine, type Solution as Line } from './replay';
import { pruneSolution } from './prune';
import { spliceSolution } from './splice';

type Boss = string | null;
interface Candidate { key: string; loadout: string; boss: Boss; seeds: number[] }
interface Entry {
	loadout: string;
	boss: Boss;
	seed: number;
	moves: number;
	difficulty: string;
	goal: string;
	party: { role: string; name: string; suit: string }[];
	/**
	 * When the solver proved this deal, so a rule change can be told apart from an old result. Entries
	 * recorded before the corpus kept dates carry null rather than a guess.
	 */
	at: string | null;
	/**
	 * Where the line came from, when that is worth knowing: `human` marks a crawl a player beat by hand,
	 * kept as a baseline the solver can be measured against rather than a result it produced.
	 */
	source?: 'human' | 'solver';
}

const mode = process.env.MODE ?? 'plan';
const difficulty: Difficulty = 'med';
/** A boss kill is the bar for the first corpus; a full clear is a bonus it may turn up on the way. */
const goal = (process.env.GOAL ?? 'boss') as 'boss' | 'clear';
/**
 * Best-first is the cheaper policy under a state budget: the hybrid's beam spends 60% of the budget
 * before best-first starts, and a boss kill is usually found by the grind, not the survey.
 */
const strategy = (process.env.STRATEGY ?? 'best') as 'best' | 'beam' | 'dfs' | 'hybrid';
/**
 * Which solver engine chases the rows. The default is the flat one every shard so far was built with; `ENGINE=two-phase`
 * or `fallback` runs the same candidates through another arm, which is how a straggler hunt is done without either arm
 * being the one that always gets to look.
 */
const engine = (process.env.ENGINE ?? 'flat') as SolverEngine;
// The organising pass's ration (see ORGANIZE_WEIGHTS): off by default, switched on to hunt with a rationed phase.
if (process.env.DECAY) ORGANIZE_WEIGHTS.decay = Number(process.env.DECAY);
if (process.env.CASH) ORGANIZE_WEIGHTS.cash = Number(process.env.CASH);
const planPath = process.env.PLAN ?? 'corpus/plan.json';
/** Shard files sit beside the plan, so a merge is one directory read and no path can go astray. */
const shardDir = process.env.DIR ?? 'corpus';
if (mode !== 'merge') mkdirSync(shardDir, { recursive: true });

const loadoutOf = (state: TombState) =>
	[...state.draft]
		.sort((a, b) => a.cell - b.cell)
		.map((entry) => entry.suit[0])
		.join('');
const keyOf = (state: TombState) => loadoutOf(state);
/** The party as the deal reads today: the label a row carries is a reading, not a fact about its shard. */
const partyOf = (state: TombState) =>
	[...state.draft]
		.sort((a, b) => a.cell - b.cell)
		.map((entry) => ({ role: entry.role, name: entry.name, suit: entry.suit }));

/** Every key the corpus is meant to cover: a suit for each of the four roles, repeats allowed. */
const ALL_KEYS = (() => {
	const suits = ['hearts', 'clubs', 'diamonds', 'spades'];
	let keys = [''];
	for (let i = 0; i < DRAFT_CELL_COUNT; i++) {
		keys = keys.flatMap((prefix) => suits.map((suit) => prefix + suit[0]));
	}
	return keys;
})();

/** A shard may be missing, empty, half-written or written by an older schema: none of those break a run. */
const readEntries = (path: string): Entry[] => {
	if (!existsSync(path)) return [];
	try {
		const parsed = JSON.parse(readFileSync(path, 'utf8'));
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
};

/**
 * The rows a rule change has demoted, as `track|loadout|seed`.
 *
 * Retirement is a claim about a *seed*, not about a party: the old seed's line needed a rule that no longer
 * exists, but another seed may still deal that party and win honestly. Keying it by party alone went wrong
 * twice in one night — a fresh scan skipped the very parties it existed to refill (242 of 256 deals skipped,
 * 14 searched), and the first merge threw away 113 new wins because their party was on the list.
 */
const demotedRows = (() => {
	const path = process.env.RETIRED ?? 'corpus/retired.json';
	if (!existsSync(path)) return [] as { difficulty?: string; loadout: string; seed?: number }[];
	try {
		const parsed = JSON.parse(readFileSync(path, 'utf8'));
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
})();
const demotedSeed = (row: { difficulty?: string; loadout: string; seed?: number }) =>
	`${row.difficulty ?? 'med'}|${row.loadout}|${row.seed}`;
const demotedSeeds = new Set(demotedRows.filter((row) => typeof row.seed === 'number').map(demotedSeed));

/**
 * Every party any worker has already won, across the published corpus and every shard on disk. A seed
 * whose party is in here costs a deal scan and no search at all.
 */
/**
 * Seeds with a line on disk, on the same `track|seed` key the merge uses. A row in a shard file is a claim: the
 * claim is worth publishing only while its line still replays, and a worker that counts claims as wins skips the
 * squares the corpus is actually short of. That happened — the scan walked 20,000 seeds apiece and searched only
 * the ~1,400 deals whose keys had no shard row at all, never once trying an open loadout.
 */
const provedSeeds = new Set<string>();
/**
 * Lines that no longer play. A rule change leaves transcripts behind that the rules would refuse today, and a row
 * published on one of them advertises a win nobody can repeat, so they are listed here instead of counted.
 */
const staleLines: { name: string; problem: string }[] = [];
/**
 * The rows the line files alone can speak for. A solution is a claim and the strongest kind — it says how the
 * deal was won, not merely that it was — so a seed whose line is on disk is published even when the shard that
 * produced it is gone, or when it was found on a track the sweeps no longer write rows for. It is also the only
 * record of those deals: dropping them would put a solvable seed back in the "no seed found yet" pile.
 */
const solutionRows: Entry[] = [];
/**
 * Every proved line, one row per seed and track, for the per-seed corpus (`public/seeds.json`). It is keyed
 * by seed rather than by loadout, so a win on any seed — a hand-played clear of seed 0, say — has a place
 * to live beside the 256 party squares.
 */
const seedRows: Entry[] = [];
{
	const solutionsDir = process.env.SOLUTIONS ?? 'solutions';
	if (existsSync(solutionsDir)) {
		for (const name of readdirSync(solutionsDir)) {
			if (!name.endsWith('.json')) continue;
			try {
				const line = JSON.parse(readFileSync(`${solutionsDir}/${name}`, 'utf8')) as Partial<Line>;
				if (typeof line?.seed !== 'number' || !Array.isArray(line.lines)) continue;
				const level = (line.difficulty ?? 'med') as Difficulty;
				// The line is replayed through the rules before it counts for anything. Publishing on the file's word
				// alone kept five stale lines in the corpus: they had been played under the deep-Venom target's
				// predecessor, and every merge since re-advertised the squares they own.
				const transcript = {
					...line,
					difficulty: level,
					goal: line.goal ?? 'boss',
					moves: typeof line.moves === 'number' ? line.moves : line.lines.length,
				} as Line;
				const { problems } = replayLine(transcript, name);
				if (problems.length) {
					staleLines.push({ name, problem: problems[0] });
					continue;
				}
				// A hand-played line is not a shortest proof either, and the waste in one sits in its last twenty
				// moves: a cut near the end with a fresh finish can be shorter than the moves it replaces (see
				// scripts/splice.ts). Only a person's line is cut — a solver line is already the search's own
				// answer — and only a finished candidate that replays is kept. SPLICE=0 turns it off.
				if (process.env.SPLICE !== '0' && line.source === 'human') {
					const spliced = spliceSolution(transcript, { from: 0.7, every: 5, budget: 4000, timeMs: 5000, quiet: true });
					if (spliced) {
						transcript.lines = spliced.solution.lines;
						transcript.moves = spliced.total;
						line.lines = transcript.lines;
						line.moves = spliced.total;
						line.note = `${(line.note ?? '').replace(/ ?· spliced from move \d+/g, '')} · spliced from move ${spliced.cut}`;
						writeFileSync(`${solutionsDir}/${name}`, `${JSON.stringify(line, null, '\t')}\n`);
						console.log(`  ${name}: spliced from move ${spliced.cut}, ${spliced.total} left`);
					}
				}
				// A line is a proof, and a shorter proof is the better one: the moves it does not need come out
				// before the row takes its count (see scripts/prune.ts). Only a line that still wins is kept, so a
				// file that cannot be shortened is left exactly as it was. PRUNE=0 turns it off.
				if (process.env.PRUNE !== '0') {
					const trimmed = pruneSolution(transcript);
					if (trimmed.removed) {
						line.lines = trimmed.solution.lines;
						line.moves = trimmed.solution.lines.length;
						if (line.actions) line.actions = trimmed.solution.actions as typeof line.actions;
						line.note = `${(line.note ?? '').replace(/ ?· pruned \d+ no-op moves?/g, '')} · pruned ${trimmed.removed} no-op move${trimmed.removed === 1 ? '' : 's'}`;
						writeFileSync(`${solutionsDir}/${name}`, `${JSON.stringify(line, null, '\t')}\n`);
						console.log(`  ${name}: ${trimmed.removed} no-op moves out, ${line.moves} left`);
					}
				}
				provedSeeds.add(`${level}|${line.seed}`);
				if (typeof line.loadout !== 'string' || typeof line.moves !== 'number') continue;
				const dealt = createTombState(line.seed, FREE_CELL_COUNT[level] ?? FREE_CELL_COUNT.med);
				const seedRow: Entry = {
					loadout: line.loadout,
					boss: dealt.bossSuit ?? line.boss ?? null,
					seed: line.seed,
					moves: line.moves,
					difficulty: level,
					goal: line.goal ?? 'boss',
					party: partyOf(dealt),
					at: line.at ?? line.found ?? null,
					source: line.source === 'human' ? 'human' : 'solver',
				};
				seedRows.push(seedRow);
				solutionRows.push({ ...seedRow, party: [] });
			} catch {
				// an unreadable line proves nothing
			}
		}
	}
}
const proved = (entry: { difficulty?: string; seed?: number }) =>
	typeof entry.seed === 'number' && provedSeeds.has(`${entry.difficulty ?? 'med'}|${entry.seed}`);

const foundAnywhere = (): string[] => {
	const found = new Set(publishedLoadouts());
	if (existsSync(shardDir)) {
		for (const name of readdirSync(shardDir)) {
			if (!name.endsWith('.json')) continue;
			// Only real shards. The plan file sits in the same directory and holds a row for every key it
			// scanned, so reading it as a shard made every deal look already won and each range skipped
			// itself in silence.
			if (!name.startsWith('scan-') && !name.startsWith('shard-')) continue;
			for (const entry of readEntries(`${shardDir}/${name}`)) {
				if (typeof entry.loadout !== 'string') continue;
				// A demoted seed is not a win; a win on another seed of the same party is.
				if (demotedSeeds.has(demotedSeed(entry))) continue;
				// ...and a row whose line is gone is a claim, not a win: the merge already refuses to publish it.
				if (!proved(entry)) continue;
				found.add(entry.loadout);
			}
		}
	}
	return [...found];
};

/** Parties the published corpus already has a seed for, so parallel workers do not chase them twice. */
const publishedLoadouts = (): string[] => {
	if (!existsSync('public/corpus.json')) return [];
	try {
		const parsed = JSON.parse(readFileSync('public/corpus.json', 'utf8'));
		return Array.isArray(parsed?.entries) ? parsed.entries.map((entry: Entry) => entry.loadout) : [];
	} catch {
		return [];
	}
};

if (mode === 'plan') {
	const to = Number(process.env.TO ?? 20_000);
	const perKey = Number(process.env.PER_KEY ?? 6);
	const buckets = new Map<string, Candidate>();
	for (let seed = 1; seed <= to; seed++) {
		const state = createTombState(seed, FREE_CELL_COUNT[difficulty]);
		const key = keyOf(state);
		const bucket = buckets.get(key) ?? { key, loadout: loadoutOf(state), boss: state.bossSuit, seeds: [] };
		if (bucket.seeds.length < perKey) bucket.seeds.push(seed);
		buckets.set(key, bucket);
	}
	const plan = [...buckets.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
	writeFileSync(planPath, JSON.stringify(plan));
	console.log(`scanned ${to} seeds · ${plan.length} keys · ${plan.filter((c) => c.boss === null).length} with a hidden boss`);
	for (const candidate of plan) console.log(`  ${candidate.key.padEnd(8)} ${candidate.seeds.join(',')}`);
}

if (mode === 'solve') {
	const plan: Candidate[] = JSON.parse(readFileSync(planPath, 'utf8'));
	const shard = Number(process.env.SHARD ?? 0);
	const shards = Number(process.env.SHARDS ?? 1);
	// A state gate, not a clock: two workers fighting over one CPU must not change what counts as
	// winnable, and the same seed has to read the same on any machine. TIME is only a stuck-job guard.
	const budget = Number(process.env.BUDGET ?? 200_000);
	const seconds = Number(process.env.TIME ?? 0);
	const out = process.env.OUT ?? `${shardDir}/shard-${shard}.json`;
	const entries = readEntries(out);
	// The published corpus counts as done too: a rerun of the plan has to chase the squares still empty
	// rather than spend its budget re-solving the ones it filled last time.
	const done = new Set([...entries.map((entry) => entry.loadout), ...publishedLoadouts()]);
	const mine = plan.filter((_, index) => index % shards === shard);
	for (const candidate of mine) {
		if (done.has(candidate.key)) continue;
		for (const seed of candidate.seeds) {
			const state = createTombState(seed, FREE_CELL_COUNT[difficulty]);
			const result = solveTomb({
				state,
				goal,
				strategy,
				engine,
				beamWidth: 300,
				depth: 300,
				nodes: budget,
				timeBudgetMs: seconds > 0 ? seconds * 1000 : Number.POSITIVE_INFINITY,
			});
			if (!result.solved) {
				console.log(`${candidate.key} ${seed} none`);
				continue;
			}
			entries.push({
				loadout: candidate.loadout,
				boss: candidate.boss,
				seed,
				moves: result.steps.length,
				difficulty,
				goal,
				party: [...state.draft]
					.sort((a, b) => a.cell - b.cell)
					.map((entry) => ({ role: entry.role, name: entry.name, suit: entry.suit })),
				at: new Date().toISOString(),
			});
			// A win is a proof, so it keeps its line: the same rule the scan follows, for the same reason —
			// a claim whose line was never written costs a later run the whole search again.
			writeSolution({
				seed,
				difficulty,
				goal,
				loadout: candidate.loadout,
				moves: result.steps.length,
				party: [...state.draft]
					.sort((a, b) => a.cell - b.cell)
					.map((entry) => ({ role: entry.role, name: entry.name, suit: entry.suit })),
				lines: result.steps.map((step) => step.label.replace(/\s+/g, ' ').trim()),
				actions: result.steps.map((step) => step.action),
				nodes: result.nodes,
				note: `plan fill, ${strategy}${engine === 'flat' ? '' : `, ${engine}`}`,
			});
			done.add(candidate.key);
			writeFileSync(out, JSON.stringify(entries, null, '\t'));
			console.log(`${candidate.key} ${seed} solved ${result.steps.length}`);
			break;
		}
	}
	console.log(`shard ${shard}: ${entries.length} entries`);
}

/**
 * The cheap way to fill the corpus: walk a seed range once, solve each deal at a real budget, and keep
 * the first win for each key. A key already filled is skipped, so a rerun only costs the scan.
 */
if (mode === 'scan') {
	const from = Number(process.env.FROM ?? 1);
	const to = Number(process.env.TO ?? 50);
	const budget = Number(process.env.BUDGET ?? 200_000);
	/**
	 * Target a subset of kin by suit initial, e.g. `KIN=s,c` for the Orc and Elf alone. A run over
	 * freshly changed abilities wants its whole budget on those parties rather than two thirds of it on
	 * the kin that were never in doubt; every other deal costs a scan and no search.
	 */
	const kin = (process.env.KIN ?? '')
		.split(',')
		.map((letter) => letter.trim())
		.filter(Boolean);
	// No clock by default: the corpus has to read the same on any machine, and across rule variants.
	const seconds = Number(process.env.TIME ?? 0);
	const out = process.env.OUT ?? `${shardDir}/scan-${from}.json`;
	const heartbeat = `${shardDir}/heartbeat-${from}.json`;
	const entries = readEntries(out);
	// Parallel workers share no shard file, so each also skips whatever the published corpus has
	// already found: without this, six workers chase the same parties and six times the seeds.
	const done = new Set([...entries.map((entry) => entry.loadout), ...publishedLoadouts()]);
	// Counted so the log says how much searching a range actually did: a run that skipped every deal
	// and a run that searched them all and found nothing otherwise read exactly the same.
	let searched = 0;
	for (let seed = from; seed <= to; seed++) {
		if ((seed - from) % 5 === 0) {
			// Workers win parties while this one is running, so the skip list is refreshed as it goes:
			// without this, each worker only skips what was covered when it started. A long deal writes
			// nothing either, so this same beat is what tells the status board a worker is still alive.
			for (const loadout of foundAnywhere()) done.add(loadout);
			writeFileSync(heartbeat, JSON.stringify({ from, to, seed, finds: entries.length, at: Date.now() }));
		}
		const state = createTombState(seed, FREE_CELL_COUNT[difficulty]);
		const key = keyOf(state);
		if (done.has(key)) continue;
		if (kin.length && !kin.includes(key[0])) continue;
		searched += 1;
		const result = solveTomb({
			state,
			goal,
			strategy,
			engine,
			beamWidth: 300,
			depth: 300,
			nodes: budget,
			timeBudgetMs: seconds > 0 ? seconds * 1000 : Number.POSITIVE_INFINITY,
		});
		if (!result.solved) continue;
		const party = partyOf(state);
		entries.push({
			loadout: loadoutOf(state),
			boss: state.bossSuit,
			seed,
			moves: result.steps.length,
			difficulty,
			goal,
			party,
			at: new Date().toISOString(),
		});
		// Only a win is worth a file, and only a win for a party nothing had won yet gets here at all: a
		// corpus row without its line is what cost this sweep a night of search to answer a later question.
		writeSolution({
			seed,
			difficulty,
			goal,
			loadout: key,
			moves: result.steps.length,
			party,
			lines: result.steps.map((step) => step.label.replace(/\s+/g, ' ').trim()),
			actions: result.steps.map((step) => step.action),
			nodes: result.nodes,
			note: `scan ${from}-${to}, ${strategy}`,
		});
		done.add(key);
		writeFileSync(out, JSON.stringify(entries, null, '\t'));
		console.log(`seed ${seed} ${key} solved ${result.steps.length} · ${done.size} keys`);
	}
	console.log(
		`scan ${from}-${to}: ${entries.length} entries · ${searched} deals searched${kin.length ? ` · kin ${kin.join('')}` : ''}`
	);
}

if (mode === 'merge') {
	// `proved` is the module-level test above, the same one the skip list uses: a published win has to come
	// with the line that proves it, so a row on a seed with no `solutions/` file keeps its square as a
	// placeholder and waits for a sweep to win it again.
	const all: Entry[] = [];
	if (existsSync(shardDir)) {
		for (const name of readdirSync(shardDir)) {
			if (!name.endsWith('.json')) continue;
			// Only real shards, for the same reason the skip list reads only real shards: the plan and
			// the verification rows sit in this directory too, and a row with a seed but no move count
			// would be published as an entry — and as a `clear` one, which outbids the real entry for
			// the key it landed on.
			if (!name.startsWith('scan-') && !name.startsWith('shard-')) continue;
			try {
				const parsed = JSON.parse(readFileSync(`${shardDir}/${name}`, 'utf8'));
				if (!Array.isArray(parsed)) continue;
				// the plan sits in here too and its rows are not entries: only entries carry a seed
				for (const entry of parsed) {
					if (typeof entry?.seed !== 'number') continue;
					// rows written before the corpus recorded its goal came from clear-goal runs, and rows
					// written before it kept a date stay undated rather than being given a guessed one
					all.push({ ...entry, goal: entry.goal ?? 'clear', at: entry.at ?? null });
				}
			} catch {
				// a half-written shard is skipped, and the next merge picks it up
			}
		}
	}
	for (const name of (process.env.EXTRA ?? '').split(',').filter(Boolean)) {
		if (existsSync(name)) all.push(...JSON.parse(readFileSync(name, 'utf8')));
	}
	// The published artifact is a source too: a merge with no shards to hand must not throw away what
	// the last merge published.
	if (existsSync('public/corpus.json')) {
		try {
			const parsed = JSON.parse(readFileSync('public/corpus.json', 'utf8'));
			// Same normalising as the shards: an artifact written before a column existed has to gain
			// it here, or the published entries stay the odd ones out in their own file.
			if (Array.isArray(parsed?.entries))
				all.push(...parsed.entries.map((entry: Entry) => ({ ...entry, goal: entry.goal ?? 'clear', at: entry.at ?? null })));
		} catch {
			// an unreadable artifact simply contributes nothing
		}
	}
	// A seed whose line is on disk but whose shard row is gone is still a solvable deal: the line is the claim.
	{
		const known = new Set(all.map((entry) => `${entry.difficulty ?? 'med'}|${entry.seed}`));
		for (const row of solutionRows) {
			const key = `${row.difficulty ?? 'med'}|${row.seed}`;
			if (known.has(key)) continue;
			all.push(row);
			known.add(key);
		}
	}
	// A row's length is a claim as well, and the line is the thing that was actually played. Where a seed has a line,
	// the row takes its move count and its goal from the file: without this the sheet advertises whatever number the
	// oldest shard happened to write, and preferring long lines actively picks the stalest claim in the pile.
	const lineFacts = new Map<string, { moves: number; goal: string; at: string | null }>();
	for (const row of solutionRows) {
		// Two lines can share a seed — a hand-played line and a solver's shorter one. The square shows the
		// longer line (see `unique` below), so the row takes the longer line's facts, or the sheet advertises
		// one line's count beside the other's seed.
		const key = `${row.difficulty ?? 'med'}|${row.seed}`;
		const held = lineFacts.get(key);
		// A clear outranks a boss kill whatever the lengths (see `rank`); among equals the longer line
		// is the one the square shows.
		const rankGoal = (goal: string) => (goal === 'clear' ? 0 : 1);
		const better =
			!held ||
			rankGoal(row.goal) < rankGoal(held.goal) ||
			(rankGoal(row.goal) === rankGoal(held.goal) && row.moves > held.moves);
		if (better) lineFacts.set(key, { moves: row.moves, goal: row.goal, at: row.at });
	}
	// The move counts any line on the seed actually played: a row already matching one of them is accurate
	// and keeps its own numbers, so a solver's shorter line on a hand-won seed does not rewrite the hand's
	// row (nor the reverse). Only a stale guess — a count no line on disk plays — takes the facts.
	//
	// The count alone is not enough: a row also has to agree with the *goal* that line was played for, or a
	// retired clear label rides along on a number some other line happens to share (seed 12 advertised a
	// 69-move clear when the 69-move line on disk is a boss kill).
	const lineClaims = new Set(solutionRows.map((row) => `${row.difficulty ?? 'med'}|${row.seed}|${row.moves}|${row.goal}`));
	for (const entry of all) {
		const key = `${entry.difficulty ?? 'med'}|${entry.seed}`;
		const facts = lineFacts.get(key);
		if (!facts) continue;
		if (lineClaims.has(`${key}|${entry.moves}|${entry.goal}`)) continue;
		const moved = entry.moves !== facts.moves || entry.goal !== facts.goal;
		entry.moves = facts.moves;
		entry.goal = facts.goal;
		// The date only moves when the claim does: a clear played by hand today must not keep the date a solver's
		// boss kill was found on the same seed, and a row whose numbers already match keeps its own date.
		if (moved) entry.at = facts.at ?? entry.at;
	}
	// One entry per key, and the stronger claim wins: a 100% clear is also a boss kill, so it beats a boss-only
	// entry for the same key. Among equals the *longer* line is preferred, not the shorter one.
	//
	// A short line says the solver happened to find the cheap route; a long one says the deal kept paying out for
	// another fifty moves, which is the harder board and the one worth putting in front of a player. The solver's
	// own best line per goal still lives in `found`, so nothing is lost by showing the longer seed on the square.
	const rank = (entry: Entry) => (entry.goal === 'clear' ? 0 : 1);
	// One entry per party: a single claim per loadout.
	const keyOf = (entry: Entry) => `${entry.difficulty ?? 'med'}|${entry.loadout}`;
	/**
	 * Rows a rule change has retired. A sweep that cannot re-prove a win has not proved it lost, so the seed
	 * stays on the square as a placeholder — the party is dealt and playable — while the claim goes away. The
	 * list lives in `corpus/retired.json` so the shard files that produced those rows stay untouched.
	 */
	const retiredRows = (() => {
		const path = process.env.RETIRED ?? 'corpus/retired.json';
		if (!existsSync(path)) return [] as { difficulty?: string; loadout: string }[];
		try {
			const parsed = JSON.parse(readFileSync(path, 'utf8'));
			return Array.isArray(parsed) ? parsed : [];
		} catch {
			return [];
		}
	})();
	const retired = new Map(
		retiredRows
			.filter((row) => (row.difficulty ?? 'med') === difficulty)
			.map((row) => [`${row.difficulty ?? 'med'}|${row.loadout}`, row])
	);
	// Only rows on the only track count: a shard written under retired rules may name another cell
	// count, so the squares stay med whatever a shard left on disk says.
	// Only the demoted seed goes: a win on any other seed of that party is fresh evidence and stays live.
	const liveAny = all.filter((entry) => !demotedSeeds.has(demotedSeed(entry)) && proved(entry));
	const live = liveAny.filter((entry) => (entry.difficulty ?? 'med') === difficulty);
	// A demoted square keeps the seed it was demoted on, so the placeholder is the same deal with no claim.
	const retiredSeeds = new Map<string, Entry>();
	for (const entry of all)
		if ((entry.difficulty ?? 'med') === difficulty && (!proved(entry) || demotedSeeds.has(demotedSeed(entry))))
			retiredSeeds.set(keyOf(entry), entry);
	const unique = new Map<string, Entry>();
	for (const entry of live) {
		const key = keyOf(entry);
		const held = unique.get(key);
		if (!held || rank(entry) < rank(held) || (rank(entry) === rank(held) && entry.moves > held.moves)) {
			unique.set(key, entry);
		}
	}
	// What the solver has proved for each party, and the shortest line it found for each goal. A boss
	// kill and a bare tomb are different claims, so the trellis keeps both rather than one per party.
	type Proofs = Partial<Record<'boss' | 'clear', { seed: number; moves: number }>>;
	const found: Record<string, Partial<Record<string, Proofs>>> = {};
	for (const entry of live) {
		const level = entry.difficulty ?? 'med';
		const achieved = entry.goal === 'clear' ? 'clear' : 'boss';
		const held = found[entry.loadout]?.[level]?.[achieved];
		if (held && held.moves <= entry.moves) continue;
		found[entry.loadout] = {
			...found[entry.loadout],
			[level]: { ...found[entry.loadout]?.[level], [achieved]: { seed: entry.seed, moves: entry.moves } },
		};
	}
	/**
	 * Every win on disk, so nothing solvable is dropped: a seed whose shard row is gone is still a
	 * solvable deal worth keeping.
	 */
	const provedRows = (() => {
		const best = new Map<string, Entry>();
		for (const entry of live) {
			const key = `${entry.difficulty ?? 'med'}|${entry.seed}`;
			const held = best.get(key);
			if (!held || rank(entry) < rank(held) || (rank(entry) === rank(held) && entry.moves < held.moves)) {
				best.set(key, entry);
			}
		}
		return [...best.values()]
			.map((entry) => ({
				loadout: entry.loadout,
				difficulty: entry.difficulty ?? 'med',
				seed: entry.seed,
				moves: entry.moves,
				goal: entry.goal,
				at: entry.at ?? null,
			}))
			.sort((a, b) =>
				a.loadout === b.loadout
					? a.difficulty === b.difficulty
						? a.seed - b.seed
						: a.difficulty < b.difficulty
							? -1
							: 1
					: a.loadout < b.loadout
						? -1
						: 1
			);
	})();
	/**
	 * The per-seed corpus: one entry per proved seed on its track, clear outranking a boss kill and the
	 * shorter line winning a tie. The party and boss come from the deal as it reads today, the same
	 * reading the party squares get, and the line behind each entry sits in `solutions/`.
	 */
	const seedEntries = (() => {
		const best = new Map<string, Entry>();
		for (const row of seedRows) {
			const key = `${row.difficulty ?? 'med'}|${row.seed}`;
			const held = best.get(key);
			if (!held || rank(row) < rank(held) || (rank(row) === rank(held) && row.moves < held.moves)) best.set(key, row);
		}
		return [...best.values()]
			.map((entry) => ({
				seed: entry.seed,
				difficulty: entry.difficulty ?? 'med',
				goal: entry.goal,
				moves: entry.moves,
				loadout: entry.loadout,
				boss: entry.boss ?? null,
				party: entry.party,
				source: entry.source ?? 'solver',
				at: entry.at ?? null,
			}))
			.sort((a, b) =>
				a.difficulty === b.difficulty ? a.seed - b.seed : a.difficulty < b.difficulty ? -1 : 1
			);
	})();
	const seedsTarget = existsSync('public') ? 'public/seeds.json' : `${shardDir}/seeds.json`;
	writeFileSync(seedsTarget, JSON.stringify({ entries: seedEntries }, null, '\t'));
	// Placeholders: a square whose crawl matches the loadout but has no win, held by the best score
	// reached on it. Same rule as a proof — the best result holds the square — and a win on that track
	// deletes the placeholder outright, since a square with a win is not waiting for one.
	type Placeholder = { seed: number; score: number | null; at: string | null };
	const placeholders: Record<string, Partial<Record<string, Placeholder>>> = {};
	/** A retired row has no score to show: nobody has filed one since the claim went. */
	const scoreOf = (row: Placeholder) => row.score ?? -1;
	const hold = (loadout: string, level: string, row: Placeholder) => {
		if (found[loadout]?.[level]) return;
		const known = placeholders[loadout]?.[level];
		if (known && scoreOf(known) >= scoreOf(row)) return;
		placeholders[loadout] = { ...placeholders[loadout], [level]: row };
	};
	const artifact = (() => {
		if (!existsSync('public/corpus.json')) return null;
		try {
			return JSON.parse(readFileSync('public/corpus.json', 'utf8'));
		} catch {
			return null;
		}
	})();
	for (const [loadout, tracks] of Object.entries<any>(artifact?.placeholders ?? {})) {
		for (const [level, row] of Object.entries<any>(tracks ?? {})) {
			if (level !== difficulty) continue;
			if (typeof row?.seed !== 'number') continue;
			hold(loadout, level, { seed: row.seed, score: typeof row.score === 'number' ? row.score : null, at: row.at ?? null });
		}
	}
	// Retired rows come last of the seeds: a real score from a sweep outbids the unknown one they carry.
	for (const [key, entry] of retiredSeeds) {
		const level = key.slice(0, key.indexOf('|'));
		hold(entry.loadout, level, { seed: entry.seed, score: null, at: entry.at ?? null });
	}
	if (existsSync(shardDir)) {
		for (const name of readdirSync(shardDir)) {
			if (!name.startsWith('fill-') && !name.startsWith('shard-fill-')) continue;
			try {
				const rows = JSON.parse(readFileSync(`${shardDir}/${name}`, 'utf8'));
				if (!Array.isArray(rows)) continue;
				for (const row of rows) {
					if (typeof row?.loadout !== 'string' || typeof row?.score !== 'number') continue;
					if ((row.difficulty ?? 'med') !== difficulty) continue;
					hold(row.loadout, row.difficulty ?? 'med', { seed: row.seed, score: row.score, at: row.at ?? null });
				}
			} catch {
				// a half-written fill file is skipped, and the next merge picks it up
			}
		}
	}
	// A row's party is a reading of the deal, so an ability that has been replaced or renamed would
	// otherwise keep the name it had when the row was found — a shard written before Revive became Miasma
	// still says Revive. The label and the boss are refreshed from the seed as it deals today, and a seed
	// whose deal no longer answers to the row's key is dropped rather than shown on the wrong square.
	const refreshed = new Map<string, Entry>();
	for (const [key, entry] of unique) {
		const level = (entry.difficulty ?? 'med') as Difficulty;
		const state = createTombState(entry.seed, FREE_CELL_COUNT[level] ?? FREE_CELL_COUNT.med);
		if (loadoutOf(state) !== entry.loadout) {
			console.log(`  seed ${entry.seed} now deals ${loadoutOf(state)}, not ${entry.loadout}: row dropped`);
			continue;
		}
		refreshed.set(key, { ...entry, boss: state.bossSuit ?? entry.boss, party: partyOf(state) });
	}
	const entries = [...refreshed.values()].sort((a, b) =>
		`${a.loadout}${a.difficulty ?? 'med'}` < `${b.loadout}${b.difficulty ?? 'med'}` ? -1 : 1
	);
	const missing = ALL_KEYS.filter((key) => !refreshed.has(`${difficulty}|${key}`));
	const target = existsSync('public') ? 'public/corpus.json' : `${shardDir}/corpus.json`;
	writeFileSync(
		target,
		JSON.stringify(
			{ difficulty, goal, rules: 'draft-any-suit', keys: ALL_KEYS.length, entries, proved: provedRows, found, placeholders, missing },
			null,
			'\t'
		)
	);
	console.log(
		`${staleLines.length ? `  ${staleLines.length} lines no longer replay, so their rows stay placeholders:\n` : ''}` +
			staleLines.map(({ name, problem }) => `    ${name} · ${problem}`).join('\n') +
			`${staleLines.length ? '\n' : ''}${entries.length}/${ALL_KEYS.length} keys covered at ${difficulty} · ${Object.keys(placeholders).length} placeholders · ${missing.length} still to find · ${seedEntries.length} proved seeds → ${target}`
	);
}
