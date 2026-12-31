<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { fade, scale } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { FreeCell } from './game/game';
import { PREVIOUS_ACTION_TYPE_IS_START_OF_GAME } from './game/move/history';
	import {
		getRankForCompare,
		shorthandCard,
		SuitList,
		type Card,
		type CardLocation,
		type Suit,
	} from './game/card/card';
	import {
		canDoubleTap,
		doubleTapCell,
		doubleTapTableau,
		dragMoves,
		draggableRun,
		foundationSchedule,
		ghostClick,
		moveRun,
		rewindTo,
		tapCell,
		tapTableau,
		type TapResult,
	} from './interaction';
	import { describeStep, transcript } from './notation';
	import { playMoveSfx, playSfx, setSfxEnabled } from './sfx';
	import { readPreference, writePreference } from './prefs';
	import type { SolverReply } from './solver.worker';
	import {
		markBossWin,
		markLayout,
		markPuzzle,
		markSeed,
		readBossWins,
		readLayouts,
		readPuzzles,
		readSeedMarks,
		type LayoutRecord,
		type LayoutStatus,
		type PuzzleRecord,
		type SeedRecord
	} from './progress';
	import {
		GRID_SIDE,
		MAX_PAGE,
		SEEDS_PER_PAGE,
		clampCell,
		clampPage,
		formatSeed,
		pageRange,
		partsOf,
		seedOf,
		stepInPage
	} from './seedmap';
	import { clearSession, loadSession, restoreState, saveSession, snapshotState, type SavedSession } from './session';
	import './trellis.css';
	import titleMark from './assets/title.svg?raw';
	import {
		MONSTERS,
		TOMBS,
		ROLE_LABEL,
		ROLE_WORD,
				abilityFor,
		displayCodeForLoadout,
		suitLoadoutForDisplayCode,
		abilityUsable,
		pickpocketUsable,
		pickpocketCacheable,
		afflictionFired,
		afflictionSuit,
		afflictionTargets,
		armedClick,
		tombDrop,
		attackPreview,
		attackWith,
		healPreview,
		auraActive,
		auraItemOf,
		dealLock,
		lockedCell,
		carriesPower,
		canRevealFaceDown,
		cellCardMovable,
		cellCards,
		cardAt,
		cardSprite,
		canConvert,
		chipBoundary,
		conversionHeals,
		conversionTarget,
		convertChip,
		CLAUSES,
		convertibleCell,
		newlyHealed,
		newlyWounded,
		createTombState,
		currentLevel,
		DRAFT_CELL_COUNT,
		FREE_CELL_COUNT,
		TOMB_RULES,
		GOLD_TOTAL,
		goldValue,
		goldTotal,
		tombGold,
		draftAbility,
		isDualcastItem,
		stoneCell,
		disarm,
		hp,
		draftAt,
		elfSight,
		emptyCells,
		unpick,
		hasPassive,
		foundationTopRank,
		phantomRank,
		isBoss,
		levelUpGraves,
		isBossMinion,
		isFaceDown,
		bossSlain,
		bossProtected,
		kingsHome,
					revealFaceDown,
			refuseArmed,
			refuseArmedClick,
			refuseCell,
			refuseDig,
			refuseHome,
			refuseMove,
			tombExit,
		tombFirstCell,
		tombMove,
		tombPar,
		tombTapTargets,
		useAbility,
		woundedCanGoHome,
		type Difficulty,
		type TombState,
	} from './tombcrawl';
	import { decodeBoard } from './boardstate';
	import { PUZZLES, type Puzzle } from './puzzles';
	import { tombDragRun, tombDragTargets } from './drag';

	const CELL_COUNT = 4;
	const CASCADE_COUNT = 8;
	/**
	 * One crawl, one track. The tomb is designed around the med board — four drafted items, three free
	 * pockets and no damage cap — so there is no difficulty to choose and nothing to slide.
	 */
	const TRACK: Difficulty = 'med';
	const BASE = import.meta.env.BASE_URL;
	/**
	 * The range arrow is drawn as a mask, and a `url()` inside a custom property resolves against the
	 * stylesheet that reads it — in the build that is a file in assets/, so a relative path pointed at
	 * assets/images/ and the arrow silently vanished from the published site. Pinning it to the document
	 * gives the stylesheet an absolute URL to resolve.
	 */
	/**
	 * The printed rules, straight from the repo: the pill under the wordmark opens this rather than the
	 * bundle carrying a second copy of the PDF.
	 */
	const RULES_URL = 'https://raw.githubusercontent.com/Xyvir/TabletopTombcrawl/master/playmat/rules.pdf';
	/**
	 * Every face plus the two backs. A card coming out of the fog shows its face for the first time
	 * mid-turn, so the picture has to be fetched and decoded before the animation needs it.
	 */
	const CARD_IMAGES = [
		'back',
		'blank',
		...[...'A23456789TJQK'].flatMap((rank) => [...'shdc'].map((suit) => `${rank}${suit}`)),
	];
	/** How long a move is held so a double click can still be recognised. */
	const DOUBLE_TAP_MS = 150;
	/** How long after that a second click can still rewind an applied move into a double click. */
	const DOUBLE_CLICK_MS = 500;
	/**
	 * After the card flies, its old box still answers clicks for this long (the ghost clickbox). It
	 * has to last as long as the double-click window: a shorter box means the second click lands on
	 * felt the game has already forgotten, and the double is simply missed.
	 */
	const GHOST_MS = DOUBLE_CLICK_MS;
	/** The ghost box is padded, because a second click rarely lands on the same pixel. */
	const GHOST_PAD = 14;
	/** Pixels a pointer must travel before a press becomes a drag. */
	const DRAG_THRESHOLD = 6;
	/**
	 * How far past a legal target's own box a drag may be released and still count, as a fraction of
	 * that target's width. A drop used to need the pointer to land on the card itself, so a release a
	 * fingertip short of a king was read as a miss; a quarter of a card is the difference between
	 * "I meant that column" and not.
	 */
	const DROP_GIVE = 0.25;
	/** Normal card flight. */
	const FLIGHT_MS = 190;
	/** The automatic home chain gets a beat before it starts, then takes turns card by card. */
	const FOUNDATION_WARMUP_MS = 240;
	const FOUNDATION_GAP_MS = 40;
	const FOUNDATION_FLIGHT_MS = 250;
	/** A card coming out of the fog squashes, shows its face, then opens back out. */
	const FLIP_MS = 210;
	/** Miasma turns the mouth of a hallway over, so each card waits this long for the one before it. */
	const TURN_STAGGER_MS = 70;
	/**
	 * A restart puts the fog back on cards that were dug out, and they turn over in the air on the way home.
	 * The turn waits until the flight is under way so the card leaves as a face, and a hallway starts a beat
	 * after the one to its left: the fog sweeps across the board instead of eight cards blinking at once.
	 */
	const REFOG_DELAY_MS = 60;
	const REFOG_STAGGER_MS = 14;
	/** How long a banner holds the screen before it clears. */
	const FANFARE_MS = 2200;
	/** A level up is the smallest banner and clears quickly, so a run of levels can each be read. */
	const LESSER_FANFARE_MS = 1300;
/**
 * A puzzle's end card lands a beat after the tomb banner: the banner is the news, the card is the
 * reckoning. The banner holds the screen for FANFARE_MS, so this is that beat plus one more.
 */
const SOLVE_CARD_MS = FANFARE_MS + 250;
/**
 * The tomb clear's finish: the graveyard's cards leave a beat after the last one home, a card at a
 * time from each pile, and each one bounces along the bottom of the screen before falling through.
 */
const TOMB_BOUNCE_DELAY_MS = 320;
const TOMB_BOUNCE_STAGGER_MS = 95;
const TOMB_BOUNCE_WAVES = 3;

	/** Tabletop Tombcrawl is the table the app opens on; the toggle falls back to plain FreeCell. */
	const opening = createTombState();
	let variant = $state<'tomb' | 'vanilla'>('tomb');
	let tomb = $state<TombState | null>(opening);
	let tombHistory = $state<TombState[]>([]);
	/** The reset pill waiting on a yes or no: `new` deals a fresh crawl, `restart` the same one again. */
	let pendingReset = $state<'new' | 'restart' | null>(null);
	/** The fatal blow waiting on a yes or no: the card the player double-clicked, if taking it ends the crawl. */
	let pendingDeath = $state<CardLocation | null>(null);
	/** The end-crawl pill waiting on a yes or no: leaving is a decision, and one tap should not make it. */
	let pendingExit = $state(false);
	/**
	 * The session so far, read back off the undo history: one printed line per move, in the solver's
	 * vocabulary, so a playtest transcript can be set next to a simulated one. Undo rewinds both.
	 */
	const recordedSteps = $derived.by(() => {
		if (!tomb) return [];
		const states = [...tombHistory, tomb];
		const steps: { label: string; state: TombState }[] = [];
		for (let index = 1; index < states.length; index++) {
			const label = describeStep(states[index - 1], states[index]);
			if (label) steps.push({ label, state: states[index] });
		}
		return steps;
	});
	/** Cards that just came out of the fog, drawn flipping face-up for one animation. */
	let flippingIds = $state<string[]>([]);
	/** Cards that just took a wound, turning face-down for one animation. */
	let woundingIds = $state<string[]>([]);
	/** Cards that just came back from a wound, turning face-up for one animation. */
	let healingIds = $state<string[]>([]);
	/**
	 * Cards whose mend is still in the air: the game has healed them, but the board keeps them face down
	 * until the wisp sent for them arrives, so the wound is seen closing rather than found closed.
	 */
	let pendingHealIds = $state<string[]>([]);
	/** Every timer still waiting on a wisp, so a click can end the wait the way it ends a deal. */
	const mendTimers = new Set<number>();
	/**
	 * Cards a spell just turned face down, and how long each waits before it turns. A fogged hallway
	 * turns over from the unburied card downwards, so the sweep reads as one gesture rather than a shuffle.
	 */
	let turningDelays = $state<Record<string, number>>({});
	let tombSelected = $state<CardLocation | null>(null);
	/** The card under the pointer: a kill you are aiming at shows what it would cost first. */
	let tombHover = $state<CardLocation | null>(null);
	/**
	 * The note a card's tooltip would show, pinned where the shape can spare the room: a finger has no
	 * hover to ask with and a mouse's title only lands after a wait, so the card the player presses (or
	 * lifts) says what it is. A wide board stands the note in the air left of the field; every narrower
	 * shape pins it over the wordmark, in the corner the logo and the Rules pill leave free. An empty
	 * press on the felt takes it away again.
	 */
	let infoNote = $state<string | null>(null);
	/** The art the note carries, when it carries any: a path under `images/` with no extension. */
	let infoSprite = $state<string | null>(null);
	/** Set while the note is a refusal rather than a card's own text, so a move can take it away. */
	let refusalNote: string | null = null;
	let tombLast: { id: string; time: number } | null = null;
	/**
	 * The ability the last click took in hand, so the second click of a double can take it back: a glyph or
	 * item answers a single click by arming (or drinking), and a quick pair would otherwise only arm and
	 * then disarm. The record is kept even for a Potion, which resolves without ever setting `armed`, so
	 * every card in hand can answer a double the way a tableau card does.
	 */
	let tombArmed: { id: string; location: CardLocation; before: TombState; after: TombState } | null = null;
	/** The last card a tomb tap moved, so a second click at the same spot can rewind it. */
	let tombMoved: { id: string; from: CardLocation; before: TombState; rect: DOMRect; time: number } | null = null;
	/** A whole-screen flash: gold for a level up, red for damage, a colour for each monster power. */
	type FlashKind = 'level' | 'damage' | 'heal' | 'mana' | 'burglarize';
	let flash = $state<{ kind: FlashKind; id: number } | null>(null);
	/**
	 * The three moments that change what a run is: the tomb finds its boss, the boss dies, and the tomb is
	 * emptied. A deal can open with no boss — a king under the fog is not the boss until the fog lifts off
	 * it — so the first of the three is the one that can catch a crawl by surprise.
	 *
	 * Two lesser beats take the same banner at a smaller size: the first General (the kill that opens the
	 * boss to the blade) and a level up, which is frequent enough to read as punctuation rather than news.
	 */
	type FanfareKind = 'reveal' | 'boss' | 'tomb' | 'general' | 'level';
	const FANFARE_TEXT: Record<FanfareKind, string> = {
		reveal: 'Boss Revealed!',
		boss: 'Boss Slain!',
		tomb: 'Tomb Cleared!',
		general: 'General Slain!',
		level: 'Level Up!',
	};
	let fanfare = $state<{ kind: FanfareKind; id: number; level?: number } | null>(null);
	/** The boss note joins the status bar once its banner has cleared, so the two never talk at once. */
	let bossNoted = $state(false);
	let game = $state<FreeCell>(opening.game);
	let seedInput = $state('');
	let mode = $state<'auto' | 'pick'>('auto');
	const difficulty: Difficulty = TRACK;
	let board = $state<HTMLElement>();

	/**
	 * The background solvability check for the deal on the table. It runs in a worker once the player has
	 * made a move, so a fresh page is not quietly burning a core, and the answer is only ever a lower
	 * bound: a line proves the deal is winnable, no line proves nothing.
	 */
	type Probe = { seed: number; difficulty: Difficulty; status: 'searching' } | ({ status: 'done' } & SolverReply);
	const PROBE_NODES = 800_000;
	// The clock has to outlast the node budget: a search cut off by time reports its silence as an answer
	// about the deal, so it is set to let eight hundred thousand nodes finish on a laptop core.
	const PROBE_MS = 60_000;
	let probe = $state<Probe | null>(null);
	let probeWorker: Worker | null = null;
	/** The deal already being looked at, so a move does not restart the search. */
	let probedKey = '';
	/** The deal whose last answer has already been retired from the bar. */
	let clearedKey = '';

	/** Retire the last answer: its deal is gone, so its line or its silence says nothing about this one. */
	function clearProbe() {
		probeWorker?.terminate();
		probeWorker = null;
		probe = null;
		probedKey = '';
		clearedKey = '';
	}

	/** A phone's core is worth more than this answer: the search runs on a pointer with a mouse. */
	function probesAtAll() {
		return typeof Worker !== 'undefined' && !window.matchMedia('(pointer: coarse)').matches;
	}

	function startProbe(seed: number, level: Difficulty) {
		probeWorker?.terminate();
		probeWorker = null;
		if (!probesAtAll()) {
			probe = null;
			return;
		}
		probe = { seed, difficulty: level, status: 'searching' };
		const worker = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' });
		worker.onmessage = (event: MessageEvent<SolverReply>) => {
			worker.terminate();
			if (probeWorker === worker) probeWorker = null;
			const reply = event.data;
			// The deal may have changed while the search ran: a late answer for another seed is dropped.
			if (probe && probe.seed === reply.seed && probe.difficulty === reply.difficulty) probe = { ...reply, status: 'done' };
		};
		worker.postMessage({ seed, difficulty: level, nodes: PROBE_NODES, timeBudgetMs: PROBE_MS });
		probeWorker = worker;
	}

	$effect(() => {
		const deal = tomb;
		if (!deal || variant !== 'tomb') {
			clearProbe();
			return;
		}
		// The Depths are dealt off-seed: the worker only reads a seed, so it would answer about a
		// different tomb. No probe runs down there.
		if (deal.depthsOrder) {
			clearProbe();
			return;
		}
		const key = `${deal.seed}:${difficulty}`;
		if (key !== clearedKey) {
			// A new deal retires the old answer straight away, before anyone has moved: the board that
			// answer described is gone, so leaving it up would be a reading of a different game.
			clearedKey = key;
			probedKey = '';
			probeWorker?.terminate();
			probeWorker = null;
			probe = null;
		}
		// Only a run that has started: the opening deal is a seed nobody chose to play yet.
		if (!recordedSteps.length) return;
		// A pasted board without a crawl number is a puzzle: there is no deal behind it for the search
		// to read, and an answer about seed 0 would be an answer about a different board.
		if (!deal.seed) return;
		if (key === probedKey) return;
		probedKey = key;
		// The seed list already holds the proof for its own deals, solved to their par: re-deriving a
		// published seed would spend a core answering a question the corpus answers already.
		if (entriesByLayout.get(loadoutOf(deal))?.seed === deal.seed) {
			probe = null;
			return;
		}
		startProbe(deal.seed, difficulty);
	});

	const probeLabel = $derived.by(() => {
		if (!probe) return '';
		if (probe.status === 'searching') return 'Looking for a line';
		if (!probe.solved) return `No line found`;
		return `Winnable in ${probe.moves}`;
	});

	/* ---------- the layout trellis ---------- */
	type CorpusEntry = {
		loadout: string;
		boss: string | null;
		seed: number;
		moves: number;
		difficulty: string;
		goal: string;
		party: { role: string; name: string; suit: string }[];
		/** When the solver proved this deal; entries older than the column itself carry null. */
		at?: string | null;
	};
	type CorpusFile = {
		difficulty: string;
		goal: string;
		rules: string;
		keys: number;
		entries: CorpusEntry[];
		/**
		 * The shortest line the solver found for each goal a party has been solved for, on the only
		 * track there is. Artifacts written before proofs were split by goal hold one flat record per
		 * party, read as med.
		 */
		found?: Record<
			string,
			Partial<Record<Difficulty, { boss?: { seed: number; moves: number }; clear?: { seed: number; moves: number } }>> & {
				boss?: { seed: number; moves: number };
				clear?: { seed: number; moves: number };
			}
		>;
		/**
		 * Parties whose best crawl has no win yet: the furthest a search got on a seed that does match
		 * the loadout. Dropped the moment a win lands on that square.
		 */
		placeholders?: Record<
			string,
			Partial<Record<Difficulty, { seed: number; score: number | null; at?: string | null }>>
		>;
		missing: string[];
	};
	/**
	 * One proved seed from the per-seed corpus (`seeds.json`), keyed by seed rather than by loadout: a win
	 * on any seed, not only the 256 party squares, recorded with the line kept in `solutions/`.
	 */
	type SeedCorpusEntry = {
		seed: number;
		difficulty: string;
		goal: string;
		moves: number;
		loadout: string;
		boss: string | null;
		party: { role: string; name: string; suit: string }[];
		source?: string;
		at?: string | null;
	};
	/** Draw order: the corpus keys a party the same way, one letter per role. */
	const SUITS = ['clubs', 'hearts', 'spades', 'diamonds'] as const;
	const SUIT_GLYPH: Record<string, string> = { hearts: '♥', clubs: '♣', diamonds: '♦', spades: '♠' };
	/** The stash reminder's list: every suit's flask, down the line in pip order. */
	const PICKPOCKET_CYCLE = ['clubs', 'hearts', 'spades', 'diamonds'] as Suit[];
	let layoutOpen = $state(false);
	/**
	 * Which sheet is open: the recommended crawls, the seed map, the pinned puzzles, or the Depths and its 24
	 * king orders.
	 */
	let sheetTab = $state<'loadouts' | 'seeds' | 'puzzles' | 'depths'>('loadouts');
	/**
	 * The Depths are an easter egg: the tab is not on the sheet until a tilde has been pressed somewhere
	 * that is not a text field. Nothing persists it — a reload puts the sheet back to its two tabs.
	 */
	let depthsUnlocked = $state(false);
	/** The Depths order under the pointer, so the readout names its party. */
	let depthsHover = $state<string | null>(null);
	/** The 24 king orders the Depths can open with: kin, class, glyph, flask, one king each. */
	const DEPTHS_ORDERS: [SuitName, SuitName, SuitName, SuitName][] = (() => {
		const orders: [SuitName, SuitName, SuitName, SuitName][] = [];
		for (const a of SUITS)
			for (const b of SUITS)
				if (b !== a)
					for (const c of SUITS)
						if (c !== a && c !== b) {
							const d = SUITS.find((suit) => suit !== a && suit !== b && suit !== c)!;
							orders.push([a, b, c, d]);
						}
		return orders;
	})();
	/** The boardstring being pasted into the Puzzles panel. */
	let puzzleDraft = $state('');
	/** The position that pasted layout names, or null while it is not one yet. */
	const puzzleBoard = $derived(puzzleDraft.trim() ? decodeBoard(puzzleDraft.trim()) : null);
	/** The Depths party being read out: the hovered order, or the first one. */
	const depthsSuits = $derived.by(() => {
		const key = depthsHover ?? DEPTHS_ORDERS[0].map((suit) => suit[0]).join('');
		return ROLE_ORDER.map((_, index) => SUIT_BY_LETTER[key[index] ?? 'h'] ?? 'hearts');
	});
	let sheetEl = $state<HTMLElement>();
	let sheetCardEl = $state<HTMLElement>();
	let corpus = $state<CorpusFile | null>(null);
	/** Proved seeds from the per-seed corpus, so the By Seed map names what is already known on a seed. */
	let seedWins = $state<Map<number, SeedCorpusEntry>>(new Map());
	// Opening the sheet moves the focus onto it, so Escape and the arrow-free grid work from the keyboard.
	$effect(() => {
		if (!layoutOpen) return;
		void tick().then(() => sheetEl?.focus());
	});
	let progress = $state<Map<string, LayoutRecord>>(new Map());
	/** Boss kills this browser has landed, ever, or null while the count is still being read. */
	let bossWins = $state<number | null>(null);
	/** Puzzle results, kept the same way and read back into the sheet beside their boards. */
	let puzzleMarks = $state<Map<string, PuzzleRecord>>(new Map());
	/**
	 * The puzzle on the board, when the crawl is one. `limit` is the moves the proved line that clears
	 * it needed, and `used` counts the moves spent; the line is a reference the solved screen reads, not
	 * a budget — nothing is gated on it, and any clear is a solve.
	 */
	let puzzleRun = $state<{ id: string; layout: string; limit: number; used: number } | null>(null);
	/**
	 * Undos taken in the crawl on the board. The move recorder cannot count them — an undo empties it
	 * rather than filling it — so the session keeps its own tally, cleared with the crawl that earned it.
	 */
	let undoCount = $state(0);
	/** The puzzle's own end card: it waits out the tomb banner, then takes the screen. */
	let solveCard = $state(false);
	let solveTimer: ReturnType<typeof setTimeout> | null = null;
	/** The pinned board on the table, so the card can name it and offer the next one. */
	const solvedPuzzle = $derived(PUZZLES.find((puzzle) => puzzle.id === puzzleRun?.id) ?? null);
	const nextPuzzleEntry = $derived.by(() => {
		const at = solvedPuzzle ? PUZZLES.indexOf(solvedPuzzle) : -1;
		return at >= 0 ? (PUZZLES[at + 1] ?? null) : null;
	});
	/** How the clear sat against the proved line: on it, inside it, or past it. */
	const solveNote = $derived.by(() => {
		const run = puzzleRun;
		if (!run) return '';
		const gap = run.used - run.limit;
		if (gap === 0) return 'right on it';
		const count = `${Math.abs(gap)} ${Math.abs(gap) === 1 ? 'move' : 'moves'}`;
		return gap < 0 ? `${count} inside it` : `${count} past it`;
	});
	/**
	 * The trellis square this deal belongs to, when the sheet holds its seed: a random deal of the same
	 * party is not the corpus deal, so a rolled or typed seed the corpus does not hold names no square.
	 */
	let dealLayout = $state('');
	/**
	 * The party the deal was dealt, keyed letter for letter as the trellis is. It cannot be read off
	 * `tomb` when a result lands: a cleared tomb has sent every drafted card home, and a converted card
	 * leaves the draft for good, so the endgame's own chip work would shorten the key — seed 2165's
	 * `chcc` reads `ch` once two converts have gone, and the mark lands on no square at all.
	 */
	let dealParty = $state(loadoutOf(opening));
	/** The sheet reads the med corpus: one track means one claim per party, and no tier to tab through. */
	const layoutDifficulty: Difficulty = TRACK;
	const difficultyOfEntry = (entry: CorpusEntry) => (entry.difficulty as Difficulty) ?? 'med';
	/** Where a track's rows are kept. The sheet reads the med corpus: one baseline, one claim per party. */
	const entriesByLayout = $derived(
		new Map(
			(corpus?.entries ?? [])
				.filter((entry) => difficultyOfEntry(entry) === layoutDifficulty)
				.map((entry) => [entry.loadout, entry])
		)
	);
	/** The square's best no-win crawl. */
	const placeholderFor = (key: string) => corpus?.placeholders?.[key]?.[layoutDifficulty];
	// A typed seed belongs to a square only on the seed it was solved on.
	const entriesBySeed = $derived(
		new Map(
			(corpus?.entries ?? [])
				.filter((entry) => difficultyOfEntry(entry) === difficulty)
				.map((entry) => [entry.seed, entry])
		)
	);
	/**
	 * The trellis square this deal belongs to, if any. A layout is not enough: a random deal of the same
	 * party is not the corpus deal, so selecting it would leave the sheet pointing at a run it cannot
	 * describe. Only the seed says which square a board belongs to, and a fresh deal has none.
	 */
	const layoutForSeed = (seed: number | undefined) => (seed === undefined ? '' : (entriesBySeed.get(seed)?.loadout ?? ''));
	/**
	 * The gate on a new player's deals: until this browser has killed a boss a few times, a fresh crawl
	 * comes from the corpus's own proved seeds — squares somebody has already won — instead of a random
	 * deal, because a first descent that cannot be finished teaches nothing. A shuffle bag keeps those
	 * crawls apart and never serves the seed already on the table; once the gate lifts, or while the
	 * count or the corpus is still loading, the deal is random exactly as it was.
	 */
	const NEW_PLAYER_BOSS_WINS = 5;
	let provedBag: number[] = [];
	function newCrawlSeed(): number | undefined {
		if (bossWins === null || bossWins >= NEW_PLAYER_BOSS_WINS) return undefined;
		const seeds = [...entriesByLayout.values()]
			.map((entry) => entry.seed)
			.filter((seed) => seed !== tomb?.seed);
		if (!seeds.length) return undefined;
		if (!provedBag.length) {
			provedBag = [...new Set(seeds)];
			for (let index = provedBag.length - 1; index > 0; index--) {
				const swap = Math.floor(Math.random() * (index + 1));
				[provedBag[index], provedBag[swap]] = [provedBag[swap], provedBag[index]];
			}
		}
		return provedBag.pop();
	}
	const currentLayout = $derived(dealLayout);
	const ROLE_ORDER = ['kin', 'class', 'glyph', 'consumable'] as const;
	type SuitName = (typeof SUITS)[number];
	const SUIT_BY_LETTER: Record<string, SuitName> = { h: 'hearts', c: 'clubs', d: 'diamonds', s: 'spades' };
	/** The square the pointer or the keyboard is on, so the panel can read its party out. */
	let hovered = $state<string | null>(null);
	/** Typed-code entry: double-click the preview code to type a loadout like `hsds`. */
	let codeEditing = $state(false);
	let codeDraft = $state('');
	let codeInputEl = $state<HTMLInputElement | null>(null);

	function openCodeEdit() {
		codeDraft = displayCodeForLoadout(inspectedKey);
		codeEditing = true;
		void tick().then(() => codeInputEl?.select());
	}

	function confirmCodeEdit(start: boolean) {
		const clean = codeDraft.replace(/[^A-Za-z]/g, '').slice(0, 4);
		const key = suitLoadoutForDisplayCode(clean) ?? '';
		if (key) hovered = key;
		codeEditing = false;
		if (start && key) {
		const entry = entriesByLayout.get(key);
		if (entry) startLayout(entry);
		else if (placeholderFor(key)) startPlaceholder(key);
		else hovered = key;
		}
	}
	const inspectedKey = $derived(hovered || currentLayout || 'hhhh');
	const inspected = $derived.by(() => {
		if (inspectedKey.length !== 4) return null;
		const suits = {} as Record<(typeof ROLE_ORDER)[number], SuitName>;
		ROLE_ORDER.forEach((role, index) => {
			suits[role] = SUIT_BY_LETTER[inspectedKey[index] ?? 'h'] ?? 'hearts';
		});
		return suits;
	});
	/** What the solver has proved for the square being read out, per goal, with its shortest line. */
	const inspectedProof = $derived.by(() => {
		const entry = entriesByLayout.get(inspectedKey);
		// Proofs are kept per party. Artifacts written before that was true hold one flat record, so it
		// is read as med rather than as a party with no proofs at all.
		const proofs = corpus?.found?.[inspectedKey] as
			| (Partial<Record<'boss' | 'clear', { seed: number; moves: number }>> & Record<string, unknown>)
			| undefined;
		const known = (proofs?.[layoutDifficulty] ?? proofs) as
			| Partial<Record<'boss' | 'clear', { seed: number; moves: number }>>
			| undefined;
		const boss = known?.boss ?? (entry?.goal === 'boss' ? { seed: entry.seed, moves: entry.moves } : undefined);
		const clear = known?.clear ?? (entry?.goal === 'clear' ? { seed: entry.seed, moves: entry.moves } : undefined);
		return { boss, clear };
	});
	/** The entry behind the readout, so the panel can date the seed it shows. */
	const inspectedEntry = $derived(entriesByLayout.get(inspectedKey));
	/** The best no-win crawl on the square being read out, if it has one. */
	const inspectedPlaceholder = $derived(placeholderFor(inspectedKey));
	/** The seed the pane is reading: the corpus winner's, or the placeholder's. A square with neither has no tomb. */
	const inspectedSeed = $derived(inspectedEntry?.seed ?? inspectedPlaceholder?.seed ?? null);
	/** The monster a boss suit fills a tomb with, and the hazard that suit's cards carry. */
	function monsterOfSuit(suit: string | null | undefined) {
		if (!suit || !(suit in MONSTERS)) return null;
		const known = suit as SuitName;
		return { suit: known, name: MONSTERS[known].name, power: MONSTERS[known].power };
	}
	/**
	 * The boss suit a seed deals face up in a hallway, kept per seed: the pane re-reads it on every hover,
	 * and a deal is only worth doing once. Null when every king starts in a hero slot, where the boss is
	 * whichever slot is burnt first.
	 */
	const bossBySeed = new Map<number, SuitName | null>();
	function dealtBoss(seed: number) {
		if (!bossBySeed.has(seed)) bossBySeed.set(seed, createTombState(seed, FREE_CELL_COUNT[layoutDifficulty]).bossSuit);
		return bossBySeed.get(seed) ?? null;
	}
	/**
	 * The monster this square's tomb holds. A solved row knows the boss it was played against — a king
	 * burnt out of a hero slot counts, and one seed in the corpus deals none face up — so the record wins;
	 * a placeholder has only its seed, read from the deal.
	 */
	const inspectedMonster = $derived.by(() => {
		if (inspectedEntry) return monsterOfSuit(inspectedEntry.boss);
		return inspectedSeed === null ? null : monsterOfSuit(dealtBoss(inspectedSeed));
	});

	/** A party's four drafted suits in role order, letters only, e.g. `hcds`. */
	function loadoutOf(state: TombState | null): string {
		if (!state) return '';
		return [...state.draft]
			.sort((a, b) => a.cell - b.cell)
			.map((entry) => entry.suit[0])
			.join('');
	}

	/**
	 * A square is cleared, boss-killed, playable (a win is known), a placeholder (a seed matches but no
	 * win yet), or missing entirely. The placeholder is the light grey: the party is dealt, the crawl is
	 * real, and nobody has beaten it.
	 */
	function layoutStatus(key: string): 'cleared' | 'boss' | 'playable' | 'placeholder' | 'missing' {
		const held = progress.get(`${layoutDifficulty}:${key}`)?.status;
		if (held === 'clear') return 'cleared';
		if (held === 'boss') return 'boss';
		if (entriesByLayout.has(key)) return 'playable';
		return placeholderFor(key) ? 'placeholder' : 'missing';
	}

	/** The square's state in words, for the screen reader and the readout. */
	function statusWord(key: string) {
		const status = layoutStatus(key);
		return status === 'placeholder' ? 'seed only, no win yet' : status;
	}

	/** A puzzle's tomb suit, read off its note (`diamonds tomb`) or the board when the suit is hidden. */
	function puzzleSuit(puzzle: Puzzle): string {
		const noted = /([a-z]+) tomb/.exec(puzzle.note)?.[1];
		if (noted && noted !== 'suit still hidden') return noted;
		const board = decodeBoard(puzzle.layout);
		return board?.bossSuit ?? 'unknown';
	}

	/** A puzzle's party as the aspect code the trellis shows, e.g. `OFbe`. */
	function puzzleCode(puzzle: Puzzle): string {
		const board = decodeBoard(puzzle.layout);
		return board ? displayCodeForLoadout(loadoutOf(board)) : '';
	}

	/** King-cut puzzles grouped by dungeon, Inferno first in pip order, unknown suits last. */
	const puzzlesByTomb = $derived.by(() => {
		const order = ['clubs', 'hearts', 'spades', 'diamonds', 'unknown'];
		const groups = new Map<string, Puzzle[]>();
		for (const puzzle of PUZZLES) {
		const suit = puzzleSuit(puzzle);
		const list = groups.get(suit) ?? [];
		list.push(puzzle);
		groups.set(suit, list);
		}
		// Easiest first inside a tomb, so the sheet reads as a ramp rather than a list of ids.
		const reach = { easy: 0, med: 1, hard: 2, 'very hard': 3 };
		for (const list of groups.values())
			list.sort((a, b) => reach[a.difficulty] - reach[b.difficulty] || a.id.localeCompare(b.id));
		return [...groups.entries()].sort(
			(a, b) => order.indexOf(a[0]) - order.indexOf(b[0])
		);
	});

	function openLayout() {
		codeEditing = false;
		layoutOpen = true;
	}

	/**
	 * Only the card's height follows the active tab (its width is the widest tab's), so a scroll
	 * left over from another tab would open the next one mid-page: switching tabs starts back
	 * at the top.
	 */
	function switchSheet(tab: 'loadouts' | 'seeds' | 'puzzles' | 'depths') {
		sheetTab = tab;
		sheetCardEl?.scrollTo({ top: 0 });
	}

	function closeLayout() {
		codeEditing = false;
		layoutOpen = false;
	}

	/**
	 * Start a placeholder's crawl: a seed is known and the party matches, so the square is a real board
	 * even though nobody has beaten it. The trellis reads it as unfilled until a win lands on it.
	 */
	function startPlaceholder(key: string) {
		const filler = placeholderFor(key);
		if (!filler) return;
		layoutOpen = false;
		seedInput = String(filler.seed);
		clearClickMemory();
		puzzleRun = null;
		resetSolveCard();
		forgetSavedCrawl();
		tombHistory = [];
		tombSelected = null;
		tombLast = null;
					tomb = createTombState(filler.seed, FREE_CELL_COUNT[layoutDifficulty]);
		dealLayout = loadoutOf(tomb);
		dealParty = loadoutOf(tomb);
		game = tomb.game;
		void tick().then(() => startDeal());
	}

	/* ---------- the By Seed map ---------- */

	/**
	 * A page is one million seeds, picked on a single 1000 x 1000 grid with one cell per seed; the page
	 * arrows carry the rest of the range. Nothing here is a proved deal — the map is a place to name a seed
	 * and to keep the marks of the crawls won on it.
	 */
	let seedPage = $state(0);
	/** The grid's cell: the seed inside the page. */
	let seedOnes = $state(0);
	let seedMarks = $state<Map<number, SeedRecord>>(new Map());
	/** The page whose marks are in hand; a page of a million seeds leaves the rest in the store. */
	let seedPageLoaded = $state<number | null>(null);
	let seedDrag = $state<{ start: number; moved: boolean } | null>(null);
	/** The seed this crawl was descended to from the map, so a win can mark the cell it came from. */
	let seedPickSeed: number | null = null;
	let seedRightCanvas = $state<HTMLCanvasElement | null>(null);
	let seedLensRight = $state<HTMLCanvasElement | null>(null);
	/** The glass follows the pointer over the grid, so a pick can be made without zooming in first. */
	let seedLensOn = $state(false);
	let seedLensPos = $state({ x: 0, y: 0 });

	const seedValue = $derived(seedOf(seedPage, seedOnes));
	/** The per-seed corpus entry for the picked seed, when one is proved on it. */
	const seedKnown = $derived(seedWins.get(seedValue));

	/**
	 * The grid: flat felt, a ten-by-ten guide over it, then a cell per mark on the page being picked.
	 */
	function drawSeedGrid(canvas: HTMLCanvasElement | null) {
		if (!canvas) return;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		const size = canvas.width;
		const span = GRID_SIDE;
		const center = seedOnes;
		const cell = size / span;
		// Lighter than the felt the sheet is laid on, so the grid's own edge reads through the glass.
		ctx.fillStyle = '#1a3f27';
		ctx.fillRect(0, 0, size, size);
		// A faint checker under everything: two cells a side once they are big enough to see, and a coarser one
		// on the whole map, so the eye has a scale at every zoom.
		const checker = Math.max(cell * 2, 6);
		ctx.fillStyle = 'rgba(241, 232, 212, 0.07)';
		for (let y = 0; y < size; y += checker * 2) {
			for (let x = 0; x < size; x += checker * 2) {
				ctx.fillRect(x, y, checker, checker);
				ctx.fillRect(x + checker, y + checker, checker, checker);
			}
		}
		ctx.strokeStyle = 'rgba(241, 232, 212, 0.16)';
		ctx.lineWidth = 1;
		for (let step = 1; step < 10; step++) {
			const at = Math.round((size * step) / 10) + 0.5;
			ctx.beginPath();
			ctx.moveTo(at, 0);
			ctx.lineTo(at, size);
			ctx.moveTo(0, at);
			ctx.lineTo(size, at);
			ctx.stroke();
		}
		const base = seedPage * SEEDS_PER_PAGE;
		// Proved seeds from the published per-seed corpus: pale blue here, under the player's own marks.
		ctx.fillStyle = '#8fc7e8';
		for (const seed of seedWins.keys()) {
			const inside = seed - base;
			if (inside < 0 || inside >= SEEDS_PER_PAGE) continue;
			const row = Math.floor(inside / GRID_SIDE);
			const col = inside % GRID_SIDE;
			const dot = Math.max(2, Math.round(cell));
			ctx.fillRect(Math.round(col * cell), Math.round(row * cell), dot, dot);
		}
		for (const [seed, mark] of seedMarks) {
			const inside = seed - base;
			if (inside < 0 || inside >= SEEDS_PER_PAGE) continue;
			const index = inside;
			const row = Math.floor(index / GRID_SIDE);
			const col = index % GRID_SIDE;
			if (row < 0 || col < 0 || row >= span || col >= span) continue;
			ctx.fillStyle = mark.status === 'clear' ? '#f4c96b' : '#7fd3b5';
			// A dot at least two pixels wide: on the whole map a cell is under one pixel, and a mark nobody can
			// see is a mark the map does not have.
			const dot = Math.max(2, Math.round(cell));
			ctx.fillRect(Math.round(col * cell), Math.round(row * cell), dot, dot);
		}
		// The pick's own cell: a cream ring, kept at least a pixel wide so it reads on the whole map.
		const row = Math.floor(center / GRID_SIDE);
		const col = center % GRID_SIDE;
		const edge = Math.max(2, cell);
		ctx.strokeStyle = 'rgba(241, 232, 212, 0.95)';
		ctx.lineWidth = Math.max(1, Math.min(2, size / 300));
		ctx.strokeRect(col * cell + 0.5, row * cell + 0.5, edge - 1, edge - 1);
	}

	$effect(() => {
		drawSeedGrid(seedRightCanvas);
	});

	$effect(() => {
		if (!layoutOpen || sheetTab !== 'seeds') return;
		const page = seedPage;
		const base = page * SEEDS_PER_PAGE;
		if (seedPageLoaded === base) return;
		void (async () => {
			const { lo, hi } = pageRange(page);
			const held = await readSeedMarks(lo, hi);
			// A page that moved on while the read was out keeps the marks of the page it moved to.
			if (seedPage === page) {
				seedPageLoaded = base;
				seedMarks = held;
			}
		})();
	});

	/** The cell under a pointer on the grid, in its own 0 to 999,999. */
	function seedCellAt(event: PointerEvent): number {
		const canvas = event.currentTarget as HTMLCanvasElement;
		const box = canvas.getBoundingClientRect();
		const col = Math.min(GRID_SIDE - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * GRID_SIDE)));
		const row = Math.min(GRID_SIDE - 1, Math.max(0, Math.floor(((event.clientY - box.top) / box.height) * GRID_SIDE)));
		return clampCell(row * GRID_SIDE + col);
	}

	function seedPickAt(event: PointerEvent) {
		seedOnes = seedCellAt(event);
	}

	function seedPointerDown(event: PointerEvent) {
		// A capture the browser refuses (a pointer it no longer has) is not a reason to drop the pick.
		try {
			(event.currentTarget as HTMLCanvasElement).setPointerCapture(event.pointerId);
		} catch {
			// the drag still tracks through the canvas's own pointermove
		}
		seedDrag = { start: seedOnes, moved: false };
		seedPickAt(event);
		// The glass is for a drag, not for a hover: it comes up with the press and goes with the release.
		showSeedLens(event);
	}

	function seedPointerMove(event: PointerEvent) {
		if (!seedDrag) return;
		showSeedLens(event);
		seedPickAt(event);
		if (seedOnes !== seedDrag.start) seedDrag.moved = true;
	}

	/** The release puts the glass away. A click is just a drag of no distance: it picks the cell it lands on. */
	function seedPointerUp() {
		seedDrag = null;
		seedLensOn = false;
	}

	/**
	 * The glass: the map at four times the size, cut in a circle under the pointer, with a crosshair on the cell it
	 * would pick. It is drawn from the grid's own canvas, so a mark and the pick ring show in it too.
	 */
	function showSeedLens(event: PointerEvent) {
		const canvas = event.currentTarget as HTMLCanvasElement;
		const lens = seedLensRight;
		if (!lens) return;
		const box = canvas.getBoundingClientRect();
		const size = canvas.width;
		// A pointer that has left the grid is held on its edge: the glass stays over the view and shows the
		// edge cell it would pick, rather than following the pointer off the map.
		const px = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
		const py = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
		// The glass is held by its centre, so it may hang half off the grid: at a corner only a quarter of the
		// circle sits over the map, which is where the edge cell is.
		// Held in page coordinates and fixed on the page, so a glass that hangs off the grid cannot widen the
		// sheet's own scroll area.
		const half = 66;
		seedLensPos = { x: box.left + px * box.width - half, y: box.top + py * box.height - half };
		seedLensOn = true;
		const ctx = lens.getContext('2d');
		if (!ctx) return;
		const aperture = Math.max(8, size / 4);
		ctx.clearRect(0, 0, lens.width, lens.height);
		ctx.save();
		ctx.beginPath();
		ctx.arc(lens.width / 2, lens.height / 2, lens.width / 2, 0, Math.PI * 2);
		ctx.clip();
		ctx.fillStyle = '#1a3f27';
		ctx.fillRect(0, 0, lens.width, lens.height);
		ctx.imageSmoothingEnabled = false;
		ctx.drawImage(canvas, px * size - aperture / 2, py * size - aperture / 2, aperture, aperture, 0, 0, lens.width, lens.height);
		ctx.strokeStyle = 'rgba(241, 232, 212, 0.85)';
		ctx.lineWidth = 1;
		ctx.beginPath();
		ctx.moveTo(lens.width / 2, 0);
		ctx.lineTo(lens.width / 2, lens.height);
		ctx.moveTo(0, lens.height / 2);
		ctx.lineTo(lens.width, lens.height / 2);
		ctx.stroke();
		ctx.restore();
	}

	/** One cell along the grid, in single seeds. */
	function seedNudge(down: number, across: number) {
		const step = down * GRID_SIDE + across;
		const parts = partsOf(stepInPage(seedValue, step));
		seedPage = parts.page;
		seedOnes = parts.ones;
	}

	function seedTurnPage(delta: number) {
		seedPage = clampPage(seedPage + delta);
	}

	/** Open the crawl the map's page and cell name. The party is the deal's own, read off the tomb as always. */
	function startSeedPick() {
		const seed = seedValue;
		layoutOpen = false;
		seedInput = '';
		clearClickMemory();
		puzzleRun = null;
		resetSolveCard();
		forgetSavedCrawl();
		pendingDeath = null;
		pendingExit = false;
		tombHistory = [];
		tombSelected = null;
		tombLast = null;
		tomb = createTombState(seed, FREE_CELL_COUNT[layoutDifficulty]);
		dealLayout = layoutForSeed(seed);
		dealParty = loadoutOf(tomb);
		seedPickSeed = seed;
		game = tomb.game;
		void tick().then(() => startDeal());
	}

	/** A seed's best mark: a clear is never taken away by a later boss kill. */
	async function recordSeedMark(seed: number, status: LayoutStatus) {
		const held = seedMarks.get(seed)?.status;
		if (held === 'clear' || (held === 'boss' && status === 'boss')) return;
		const record: SeedRecord = { seed, status, at: Date.now() };
		seedMarks = new Map(seedMarks).set(seed, record);
		await markSeed(record);
	}

	/**
	 * Descend into the Darkest Depths with a chosen king order: four kings open the party in that
	 * order and the rest of the tomb is a fresh shuffle, so every descent is its own deal. The mark
	 * is `!`-prefixed, so a Depths crawl never lands on a corpus square it shares letters with.
	 */
	function startDepths(order: [SuitName, SuitName, SuitName, SuitName]) {
		layoutOpen = false;
		seedInput = '';
		clearClickMemory();
		puzzleRun = null;
		resetSolveCard();
		forgetSavedCrawl();
		tombHistory = [];
		tombSelected = null;
		tombLast = null;
		tomb = createTombState(undefined, FREE_CELL_COUNT[layoutDifficulty], order);
		const party = loadoutOf(tomb);
		dealLayout = `!${party}`;
		dealParty = `!${party}`;
		game = tomb.game;
		void tick().then(() => startDeal());
	}

	/**
	 * Start a pinned puzzle from its boardstring. It is a position rather than a deal — somebody set the
	 * board up — so the crawl lands on no square of the sheet and no seed is claimed for it.
	 */
	function startPuzzle(puzzle: Pick<Puzzle, 'id' | 'layout' | 'time'>) {
		const board = variant === 'tomb' ? decodeBoard(puzzle.layout.trim()) : null;
		if (!board) return;
		layoutOpen = false;
		resetSolveCard();
		puzzleDraft = '';
		seedInput = '';
		clearClickMemory();
		forgetSavedCrawl();
		pendingDeath = null;
		pendingExit = false;
		endMendFlight();
		healingIds = [];
		clearProbe();
		tombHistory = [];
		tombSelected = null;
		tombLast = null;
		tomb = board;
		dealLayout = '';
		dealParty = '';
		game = board.game;
		// A pasted position has no proved line behind it, so its clear has no line to be set against.
		puzzleRun = puzzle.time > 0 ? { id: puzzle.id, layout: puzzle.layout, limit: puzzle.time, used: 0 } : null;
	}

	/**
	 * Put a pinned puzzle back on its own board from the start: a restart is the same position, not a
	 * redeal, so it can only come from the layout the run carries.
	 */
	function restartPuzzle() {
		const run = puzzleRun;
		if (run) startPuzzle({ id: run.id, layout: run.layout, time: run.limit });
	}

	/**
	 * One move counted against the puzzle's line. The count is kept so the solved screen can set the clear
	 * beside the moves the proved line took; it gates nothing, and a clear past the line is still a clear.
	 */
	function spendPuzzleTime(state: TombState) {
		const run = puzzleRun;
		if (!run) return;
		const used = run.used + 1;
		puzzleRun = { ...run, used };
		if (state.game.cards.every((card) => card.location.fixture === 'foundation')) {
			void recordPuzzle(run.id, used);
			queueSolveCard();
		}
	}

	/** A puzzle keeps its best clear: a faster solve is never overwritten by a slower one. */
	async function recordPuzzle(id: string, time: number) {
		const held = puzzleMarks.get(id);
		if (held && held.time <= time) return;
		const record: PuzzleRecord = { id, status: 'solved', time, at: Date.now() };
		puzzleMarks = new Map(puzzleMarks).set(id, record);
		await markPuzzle(record);
	}

	/** Any new board takes the end card with it, and the timer that was waiting for it. */
	function resetSolveCard() {
		if (solveTimer) clearTimeout(solveTimer);
		solveTimer = null;
		solveCard = false;
	}

	/**
	 * The puzzle's end card, one beat after the tomb banner clears. Reduced motion has no banner to wait
	 * for, so the card lands at once.
	 */
	function queueSolveCard() {
		resetSolveCard();
		if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
			solveCard = true;
			return;
		}
		solveTimer = setTimeout(() => {
			solveTimer = null;
			solveCard = true;
		}, SOLVE_CARD_MS);
	}

	/** The pinned sheet, opened on its Puzzles tab, so a solve can walk back to the next board. */
	function openPuzzleSheet() {
		resetSolveCard();
		sheetTab = 'puzzles';
		layoutOpen = true;
	}

	/** Start the corpus deal for a party: the same rules the corpus was solved under. */
	function startLayout(entry: CorpusEntry) {
		layoutOpen = false;
		seedInput = '';
		clearClickMemory();
		puzzleRun = null;
		resetSolveCard();
		forgetSavedCrawl();
		tombHistory = [];
		tombSelected = null;
		tombLast = null;
		tomb = createTombState(entry.seed, FREE_CELL_COUNT[layoutDifficulty]);
		dealLayout = loadoutOf(tomb);
		dealParty = loadoutOf(tomb);
		game = tomb.game;
		void tick().then(() => startDeal());
	}

	/**
	 * Remember what this run has achieved for its party. Only two moments count: the boss going home,
	 * and the tomb coming bare. A layout keeps its best mark, so a replay that does worse changes
	 * nothing.
	 */
	/** One more boss kill for the new-player gate. A store that refuses the write leaves the count alone. */
	async function noteBossWin() {
		const total = await markBossWin();
		if (total !== null) bossWins = total;
	}

	async function recordRun(state: TombState) {
		// A puzzle is a position, not a deal: clearing it says nothing about the square its seed names.
		if (puzzleRun) return;
		// A Depths crawl is marked under its own `!`-prefixed order (set when it was dealt), never on
		// a corpus square it happens to share letters with: four kings are a different deal than the
		// party those suits name.
		const key = dealParty || loadoutOf(state);
		const status: LayoutRecord['status'] | null = tombPar(state) === 0 ? 'clear' : bossSlain(state) ? 'boss' : null;
		if (!status) return;
		// There is only one track, so the mark is keyed by it directly: reading the size off the
		// board miskeys Dwarf crawls, whose extra pocket looks like a wider deal.
		const level: Difficulty = layoutDifficulty;
		const id = `${level}:${key}`;
		const held = progress.get(id)?.status;
		if (held === 'clear' || (held === 'boss' && status === 'boss')) return;
		const record: LayoutRecord = { id, loadout: key, difficulty: level, status, seed: state.seed, at: Date.now() };
		progress = new Map(progress).set(id, record);
		await markLayout(record);
		// A crawl descended from the seed map marks the cell it came from as well as the party's square, so a
		// page fills in as its seeds are won.
		if (seedPickSeed === state.seed) void recordSeedMark(state.seed, status);
	}

	/* ---------- the saved crawl ---------- */

	/**
	 * The board is written a beat after the last move rather than on every one: a fast run of clicks is one
	 * write, and closing the tab inside that beat still lands on the board the player was looking at.
	 */
	let saveTimer: ReturnType<typeof setTimeout> | null = null;
	const SAVE_DELAY_MS = 400;

	function saveNow() {
		if (saveTimer) {
			clearTimeout(saveTimer);
			saveTimer = null;
		}
		if (!tomb || variant !== 'tomb') return;
		void saveSession({
			version: 1,
			at: Date.now(),
			difficulty,
			party: dealParty,
			layout: dealLayout,
			undos: undoCount,
			history: tombHistory.map(snapshotState),
			current: snapshotState(tomb),
		});
	}

	function queueSave() {
		if (!tomb || variant !== 'tomb') return;
		if (saveTimer) clearTimeout(saveTimer);
		saveTimer = setTimeout(saveNow, SAVE_DELAY_MS);
	}

	/** A crawl being replaced takes its saved board with it, so only one is ever waiting in the store. */
	function forgetSavedCrawl() {
		if (saveTimer) {
			clearTimeout(saveTimer);
			saveTimer = null;
		}
		// Every caller here is replacing the crawl, so the undo tally of the one being left goes with it.
		undoCount = 0;
		void clearSession();
	}

	/**
	 * Pick the crawl back up: the board, the recorder behind it, and the square its seed belongs to. The
	 * opening deal is not replayed — this is a session resuming, not a deal starting.
	 */
	function resumeCrawl(saved: SavedSession) {
		const held = restoreState(saved.current);
		variant = 'tomb';
		// A kept crawl is a board, not a clock: a puzzle resumed after a reload plays on untimed.
		puzzleRun = null;
		// The tally kept beside the recorder, not inside it; a record from before it existed reads as none.
		undoCount = saved.undos ?? 0;
		resetSolveCard();
		tomb = held;
		game = held.game;
		tombHistory = saved.history.map(restoreState);
		tombSelected = null;
		tombLast = null;
		// The square comes back as it was lit: the seed only names a corpus deal, so re-deriving it
		// here would leave a placeholder's square dark even though the session knew it. A record from
		// before the square was kept carries none, and falls back to the seed the way it always has.
		dealLayout = saved.layout ?? layoutForSeed(held.seed);
		// The party is not on the board once a conversion has emptied a slot, so a saved crawl carries it;
		// an older record without it still names the deal off the opening board at the front of its log.
		dealParty = saved.party ?? (saved.history[0] ? loadoutOf(restoreState(saved.history[0])) : loadoutOf(held));
		endDeal();
	}

	onMount(() => {
		let alive = true;
		void (async () => {
			const saved = await loadSession();
			if (!alive) return;
			if (saved) {
				try {
					resumeCrawl(saved);
				} catch (error) {
					// A record the rules can no longer rebuild is a fresh deal, said out loud.
					console.warn('[tombcrawl] the kept crawl could not be rebuilt:', error);
					void tick().then(() => startDeal());
				}
				return;
			}
			void tick().then(() => startDeal());
		})();
		// A tab going away is the one write that has no next move to wait for.
		const flush = () => saveNow();
		const onHide = () => {
			if (document.visibilityState === 'hidden') flush();
		};
		window.addEventListener('pagehide', flush);
		document.addEventListener('visibilitychange', onHide);
		return () => {
			alive = false;
			window.removeEventListener('pagehide', flush);
			document.removeEventListener('visibilitychange', onHide);
			endDeal();
		};
	});

	onMount(() => {
		let alive = true;
		void (async () => {
			try {
				const response = await fetch(`${BASE}corpus.json`);
				if (response.ok && alive) corpus = (await response.json()) as CorpusFile;
			} catch {
				// no corpus file simply leaves every square without a seed to play
			}
			try {
				const response = await fetch(`${BASE}seeds.json`);
				if (response.ok && alive) {
					const held = (await response.json()) as { entries?: SeedCorpusEntry[] };
					seedWins = new Map((held.entries ?? []).map((entry) => [entry.seed, entry]));
				}
			} catch {
				// no per-seed corpus leaves the map with its own marks alone
			}
			const saved = await readLayouts();
			if (alive) progress = saved;
			const marks = await readPuzzles();
			if (alive) puzzleMarks = marks;
			const wins = await readBossWins();
			if (alive) bossWins = wins;
			// A crawl resumed before the sheet arrived has no square to name yet: with the seeds in hand,
			// the board can say which party it belongs to. A pasted board keeps its empty square.
			if (alive && tomb && !dealLayout) dealLayout = layoutForSeed(tomb.seed);
		})();
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				layoutOpen = false;
				pendingReset = null;
				pendingDeath = null;
				pendingExit = false;
			}
			// Tilde (or a bare backtick) opens the Depths tab. A field being typed into keeps its own key.
			if (event.key === '~' || event.key === '`') {
				const target = event.target as HTMLElement | null;
				const typing =
					!!target &&
					(target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
				if (!typing) depthsUnlocked = true;
			}
		};
		window.addEventListener('keydown', onKey);
		return () => {
			alive = false;
			window.removeEventListener('keydown', onKey);
		};
	});

	type PendingTap = {
		id: string;
		el: HTMLElement;
		location: CardLocation;
		rect: DOMRect;
		result: TapResult;
		timer: ReturnType<typeof setTimeout>;
	};
	type Press = { card: Card; x: number; y: number; dragged: boolean; refused: boolean };

	let pending: PendingTap | null = null;
	/** Last click that shook or selected, so a quick second click can still act as a double. */
	let lastTap: { id: string; time: number } | null = null;
	/** A single click that already moved a card; a second click rewinds it into a double click. */
	let lastMove: {
		id: string;
		time: number;
		location: CardLocation;
		rect: DOMRect;	} | null = null;
	/** The card the user actually moved, so it flies before the automatic chain. */
	let primaryId: string | null = null;

	let press: Press | null = null;
	let suppressClickUntil = 0;

	/** Live drag: which cards are under the pointer, where they came from, and legal piles. */
	let drag = $state<{
		cards: string[];
		from: CardLocation;
		dx: number;
		dy: number;
		angle: number;
		lastX: number;
		targets: string[];
	} | null>(null);

	const seed = $derived(tomb ? tomb.seed : dealSeed(game));
	const atStart = $derived(
		tomb ? tombHistory.length === 0 : PREVIOUS_ACTION_TYPE_IS_START_OF_GAME.has(game.previousAction.type)
	);
	/** The card being aimed at: a dragged run first, then the hovered card, then the picked one. */
	const aim = $derived(tomb ? (drag?.from ?? tombHover ?? tombSelected) : null);
	const preview = $derived(tomb && aim ? attackPreview(tomb, aim) : null);
	/** The track cards an aimed kill would turn face-down, marked red before the blow lands. */
	const woundPreview = $derived(new Set(preview?.wounds ?? []));
	/** The track cards digging the hovered fog would turn back up, marked green before it is spent. */
	/** The chip is hovered: its pending mending is drawn on the track. */
	let chipHover = $state(false);
	const healNext = $derived(
		new Set([
			...(tomb && tombHover ? healPreview(tomb, tombHover) : []),
			// Hovering the chip prices the conversion the same way hovering the fog prices a dig.
			...(tomb && chipHover && canConvert(tomb) ? conversionHeals(tomb) : []),
		])
	);
	/**
	 * The cards the hazard of the hovered monster is aimed at: the card an Imp's ignify would turn, the
	 * card a Bandit would shove, the cards a Golem would petrify, the glyphs a Mana Wraith would drain. An
	 * armed Remedy turns the whole aura off, and the warning goes with it, since the move it covers would
	 * not do any of it.
	 */
	const afflictionIds = $derived.by(() => {
		if (!tomb || !tombHover) return new Set<string>();
		const card = cardAt(tomb.game, tombHover);
		return new Set(card ? afflictionTargets(tomb, card) : []);
	});
	/** The card an aim would slay outright: it wears crossed swords until the pointer leaves. */
	const slayAt = $derived(!drag && preview?.legal ? aim : null);
	/** Touch sheets have no hover to ask with, so the tomb names its own kills: every legally
	 * slayable card wears its mark without being aimed at — in a hallway or in a pocket, since a
	 * parked monster is a legal kill too and touch has no hover to say so. */
	let coarsePointer = $state(false);
	const slayableIds = $derived.by(() => {
		if (!tomb || drag || !coarsePointer) return new Set<string>();
		const ids = new Set<string>();
		for (const card of tomb.game.cards) {
			if (card.location.fixture !== 'cascade') continue;
			if (attackPreview(tomb, card.location).legal) ids.add(key(card.location));
		}
		// A pocket's mark hangs on the slot rather than on a card in it, so it keys the bare cell the way
		// an aim at a pocket does; `cardAt` reads the top card, which is the one a blow can reach.
		for (const [i, card] of tomb.game.cells.entries()) {
			if (!card) continue;
			const at = { fixture: 'cell' as const, data: [i] };
			if (attackPreview(tomb, at).legal) ids.add(key(at));
		}
		return ids;
	});
	/**
	 * An aim the delver would not survive: `fatal` is exactly "the track cannot pay this bill", whether or
	 * not filling an empty cell first would make change. The card being hit keeps its swords, because the
	 * blow itself is on offer; the bill is written across the pockets it would take instead.
	 */
	const fatalAim = $derived(!drag && !!preview?.fatal);
	/** The graves where the next card home takes the level up, lit yellow before it is played. */
	const levelUp = $derived(new Set(tomb ? levelUpGraves(tomb) : []));
	const tombHp = $derived(tomb ? hp(tomb) : 0);
	/**
	 * The track read as pockets rather than as hearts: every pocket holding a card, wounded or not. A
	 * wound turns a filled pocket face-down, so `tombHp` over this is the hearts left over the pockets
	 * they were dealt in — four drafted ones to begin with — and empty cells are counted apart.
	 */
	const filledPockets = $derived(tomb ? tomb.game.cells.filter((card) => !!card).length : 0);
	/** Empty free cells: each one is a single card away from being another heart. */
	const openSlots = $derived(tomb ? emptyCells(tomb).length : 0);
	/** Where the Burn Counter sits: the boundary between hero slots and plain pockets. */
	const chipAt = $derived(tomb ? chipBoundary(tomb) : 0);
	/**
	 * The conversion a drag would spend, marked on the chip itself: a card in hand with no grave open to it
	 * has only one way out of its aspect, and that way is a conversion — the aspect goes plain and the chip walks
	 * a step left. Only the aspect the chip has reached can leave at all, so the ones behind it (locked by the
	 * conversion order) say nothing at all.
	 */
	const conversionPreview = $derived.by(() => {
		if (!tomb || !aim || aim.fixture !== 'cell') return false;
		const cell = aim.data[0];
		const entry = draftAt(tomb, cell);
		if (!entry || cell !== convertibleCell(tomb)) return false;
		// a card with no gap over it can neither be picked up nor played out: there is no price to warn about
		if ((tomb.wounded[cell] ?? 0) > 0) return false;
		// a card with a grave open to it is a home, not a slot spent
		if (attackPreview(tomb, aim).legal) return false;
		return true;
	});
	/**
	 * The chip's own `!`, mounted on the token and nowhere else. Hovering the chip is the whole question —
	 * what would a conversion spend, and what does it mend — so the mark answers on the hover and the mend
	 * lights up on the track beside it. A bandit never puts it there: Muggify reaches a card, so the card
	 * wears the hazard's mark and the chip stays quiet. A wounded aspect locks the conversion, and there is
	 * nothing to warn about then.
	 */
	const chipWarning = $derived.by(() => !!tomb && chipHover && canConvert(tomb));
	const tombLevel = $derived(tomb ? currentLevel(tomb) : 0);
	/** What the dungeon has yielded, out of the hundred a bare tomb pays. */
	const tombGoldNow = $derived(tomb ? tombGold(tomb) : 0);
	/** What this deal can pay: a hundred, or two a card in the Depths, where every card carries a hazard. */
	const tombGoldCap = $derived(tomb ? goldTotal(tomb) : GOLD_TOTAL);
	/**
	 * The gold on the bar. While the boss king is still under the fog the tomb's suit is unknown, so no card has a fixed
	 * price and the count is a guess — the bar owns up to that and reads ? of the deal's total. The Depths know every
	 * price from the deal, so they never guess.
	 */
	const tombGoldShown = $derived(tomb && !tomb.bossId && !tomb.depthsOrder ? '?' : `${tombGoldNow}`);
	const dragIds = $derived(new Set(drag?.cards ?? []));
	/**
	 * The end-of-crawl reckoning. A finished crawl is read back as four numbers (moves, gold, and whether the
	 * boss or the whole tomb fell) and set beside whatever a machine managed on the same party, so a human
	 * line is never just a score in a vacuum.
	 */
	const endMoves = $derived(recordedSteps.length);
	/** How many moves were taken back: read beside the count, because the two never cancel out. */
	const undoNote = $derived(undoCount === 0 ? 'with no undos' : undoCount === 1 ? 'with 1 undo' : `with ${undoCount} undos`);
	const endGold = $derived(tomb ? tombGoldNow : 0);
	const endCleared = $derived(tomb ? tombPar(tomb) === 0 : false);
	const endBoss = $derived(tomb ? bossSlain(tomb) : false);
	/** The crawl ended on a blow the party could not afford: the reckoning says how the delver went. */
	const endDied = $derived(tomb ? tomb.died : false);
	// There is only one track: reading it off the board miskeys Dwarf crawls the same way the
	// progress mark did, and the end panel would compare against the wrong square.
	const endTrack: Difficulty = layoutDifficulty;
	/** The corpus row for this party on this track, if the seed sheet has one. */
	const endCorpus = $derived(
		(corpus?.entries ?? []).find((entry) => entry.loadout === (dealLayout || loadoutOf(tomb)) && difficultyOfEntry(entry) === endTrack) ??
			null
	);
	const endProbe = $derived(probe && probe.status === 'done' ? probe : null);
	/** How a machine's line sits against the delver's: shorter is the only comparison that means anything. */
	function againstTheirs(moves: number, mine = endMoves) {
		const gap = mine - moves;
		if (gap === 0) return 'the same count';
		return gap > 0 ? `${gap} shorter` : `${-gap} longer`;
	}
	/**
	 * The reference count the status bar sets the move count beside, when the board has one: a
	 * puzzle's proved line, or the corpus row's moves when this crawl is the row's own seed. A
	 * placeholder square, a rolled seed, or a crawl on a different seed has no reference, so the
	 * count stands alone.
	 */
	const moveIdeal = $derived.by(() => {
		if (puzzleRun) return puzzleRun.limit > 0 ? puzzleRun.limit : null;
		if (!tomb) return null;
		const entry = entriesByLayout.get(dealParty || loadoutOf(tomb));
		return entry && entry.seed === tomb.seed ? entry.moves : null;
	});
	/** The count the bar shows: a puzzle's own counter, so it can never disagree with its solved card. */
	const moveCount = $derived(puzzleRun ? puzzleRun.used : recordedSteps.length);

	/**
	 * Whether a kill on this card is a shot rather than a swing. The Elf shoots over cover, so an
	 * exposed card is still a card he can walk up to: it keeps the crossed swords, and the bolt is for
	 * the card under a lane of number cards that no hand can reach yet.
	 */
	function shotAt(state: TombState | null, at: CardLocation | null): boolean {
		if (!state || !at || at.fixture !== 'cascade') return false;
		const column = state.game.tableau[at.data[0]] ?? [];
		if (at.data[1] >= column.length - 1) return false;
		return elfSight(state, at);
	}

	function deal(requested?: number): FreeCell {
		return new FreeCell({ cellCount: CELL_COUNT, cascadeCount: CASCADE_COUNT })
			.shuffle32(requested)
			.dealAll();
	}

	function dealSeed(g: FreeCell): number | undefined {
		const line = g.history.find((h) => h.startsWith('shuffle deck'));
		const match = line?.match(/\((\d+)\)/);
		return match ? Number(match[1]) : undefined;
	}

	/* ---------- animation: FLIP between game states ---------- */

	function visualRect(el: HTMLElement) {
		return (el.querySelector('img') ?? el).getBoundingClientRect();
	}

	/**
	 * The cards already sitting at home when a board was measured. Keyed by that measurement, so a
	 * drop can keep the shot it took at the start of its drag.
	 */
	const homeAt = new WeakMap<Map<string, DOMRect>, Set<string>>();

	/**
	 * Where each cascade card sits, keyed by the same measurement as its rect: its column and its
	 * place in that column's stack. A card that stays in its column can only move by whole steps.
	 */
	const placeAt = new WeakMap<Map<string, DOMRect>, Map<string, { col: number; index: number }>>();

	function columnPlace(el: HTMLElement) {
		const cascade = el.closest<HTMLElement>('.cascade');
		if (!cascade) return undefined;
		const col = Number(cascade.dataset.drop?.split(':')[1]);
		const index = Number(el.style.getPropertyValue('--i'));
		return Number.isFinite(col) && Number.isFinite(index) ? { col, index } : undefined;
	}

	/**
	 * The step a stack is actually drawn with, read from the board rather than assumed. The stylesheet
	 * shortens the step once a column runs out of box, so a flight between two cards in the same
	 * column has to ask where the neighbours sit or it would land past its place.
	 */
	function stackStep(el: HTMLElement): number {
		const column = el.closest<HTMLElement>('.cascade');
		const cards = column?.querySelectorAll<HTMLElement>('.card');
		if (cards && cards.length > 1) return cards[1].offsetTop - cards[0].offsetTop;
		return el.offsetHeight * 0.26;
	}

	function cardRects() {
		const rects = new Map<string, DOMRect>();
		const home = new Set<string>();
		const places = new Map<string, { col: number; index: number }>();
		board?.querySelectorAll<HTMLElement>('[data-card]').forEach((el) => {
			const id = el.dataset.card;
			// measure the picture, not the slot: a dragged cell card is translated inside its slot
			if (id) rects.set(id, visualRect(el));
			if (id && el.closest('.foundations')) home.add(id);
			const place = id ? columnPlace(el) : undefined;
			if (id && place) places.set(id, place);
		});
		homeAt.set(rects, home);
		placeAt.set(rects, places);
		return rects;
	}

	/* ---------- wisps: where a mend came from, drawn on the way to the wound it closes ---------- */

	/** A mend wanders for a beat; the gold that marks a reset is a bookmark and travels lighter. */
	const WISP_MS = 640;
	const WISP_GOLD_MS = 520;
	/**
	 * The tail is not a trail of copies: it is one short stroke of ink, and this is its length in pixels.
	 * A dash of this length slides along the wisps own road, so the mark is always that long and always
	 * on the same curve — the line the mend actually took rather than a row of dots behind it.
	 */
	const WISP_TAIL_PX = 65;
	/** One layer for the whole page, made on first use: wisps are placed in viewport coordinates. */
	let wispLayer: SVGSVGElement | null = null;
	const SVG_NS = 'http://www.w3.org/2000/svg';

	function wispLayerFor(): SVGSVGElement {
		if (!wispLayer || !wispLayer.isConnected) {
			const svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
			svg.setAttribute('class', 'wisp-layer');
			svg.setAttribute('aria-hidden', 'true');
			document.body.appendChild(svg);
			wispLayer = svg;
		}
		return wispLayer;
	}

	/** The middle of what the board is drawing there, in the same coordinates the wisps fly in. */
	function wispPoint(el: Element | null | undefined) {
		if (!el) return null;
		const rect = visualRect(el as HTMLElement);
		return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
	}

	/**
	 * One wisp: a short stroke of ink laid on the road it takes, where the road is the straight chord
	 * between the two points with a wave across it:
	 *
	 *   across(t) = reach * sin(pi t) * (sin(w1 t + phase) + 0.45 * sin(w2 t + swell))
	 *
	 * The leading sine is the envelope — zero at both ends, so however far the wisp strays it still lands
	 * exactly on the wound — and the pair inside it is the "variable magnitude": one wave sets the sway,
	 * the slower, weaker one swells and thins it, so the drift wanders rather than ticking like a metronome.
	 *
	 * The stroke is not chased by copies of itself: the whole curve is one path, and a dash exactly
	 * `WISP_TAIL_PX` long slides along it, so the tail is that length at every moment and always lies on
	 * the line the mend took. Returns when the ink arrives, which is what the wound's flip waits on.
	 */
	function spawnWisp(from: { x: number; y: number }, to: { x: number; y: number }, kind: 'mend' | 'gold', delay = 0) {
		const duration = kind === 'gold' ? WISP_GOLD_MS : WISP_MS;
		if (reducedMotion()) return 0;
		const dx = to.x - from.x;
		const dy = to.y - from.y;
		const span = Math.hypot(dx, dy);
		const across = span ? { x: -dy / span, y: dx / span } : { x: 0, y: 0 };
		const reach = Math.min(span * 0.24, 52);
		const phase = Math.random() * Math.PI * 2;
		const swell = Math.random() * Math.PI * 2;
		const drift = (t: number) =>
			reach *
			Math.sin(Math.PI * t) *
			(Math.sin(2 * Math.PI * 1.4 * t + phase) + 0.45 * Math.sin(2 * Math.PI * 2.7 * t + swell));
		const ease = (t: number) => t * t * (3 - 2 * t);
		// The road itself, sampled finely enough that the sway reads as a curve and not as corners.
		const steps = 24;
		let d = '';
		for (let step = 0; step <= steps; step++) {
			const t = step / steps;
			const out = drift(t);
			const x = from.x + dx * ease(t) + across.x * out;
			const y = from.y + dy * ease(t) + across.y * out;
			d += `${step ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
		}
		const path = document.createElementNS(SVG_NS, 'path') as SVGPathElement;
		path.setAttribute('class', `wisp ${kind}`);
		path.setAttribute('d', d);
		wispLayerFor().append(path);
		const length = path.getTotalLength();
		// One dash, a gap longer than the whole road: nothing is ever drawn twice, and the ink never
		// smears over a stretch it has already passed.
		// A short road keeps a little travel of its own: a tail the whole length of the path would sit
		// still rather than be drawn along it.
		const tail = Math.min(WISP_TAIL_PX, length * 0.6);
		path.style.strokeDasharray = `${tail} ${length + tail}`;
		const travel = Math.max(0, length - tail);
		const frames: Keyframe[] = [];
		for (let step = 0; step <= 12; step++) {
			const t = step / 12;
			// It condenses at the source and is drunk by the wound rather than blinking out on it.
			const fade = t < 0.1 ? t / 0.1 : t > 0.88 ? (1 - t) / 0.12 : 1;
			frames.push({ offset: t, strokeDashoffset: String(-t * travel), opacity: fade });
		}
		const flight = path.animate(frames, { duration, delay, easing: 'linear', fill: 'both' });
		flight.finished.catch(() => undefined).then(() => path.remove());
		// When the ink lands, counted from now: a waiter starts later, so its quiet first frame holds
		// the ink at the source until it is its turn to leave.
		return delay + duration;
	}

	/** Ends whatever mend is in the air: its timers, the faces still waiting on it, and the ink itself. */
	function endMendFlight() {
		for (const timer of mendTimers) clearTimeout(timer);
		mendTimers.clear();
		pendingHealIds = [];
		wispLayer?.replaceChildren();
	}

	/**
	 * A click while a mend is in the air brings it in instead of waiting it out: the wound turns now and the
	 * ink goes. The same bargain the deal's overlay offers — one click, and the board is the player's again.
	 */
	function skipMend() {
		const ids = pendingHealIds;
		endMendFlight();
		if (!ids.length) return;
		healingIds = [...new Set([...healingIds, ...ids])];
		setTimeout(() => (healingIds = healingIds.filter((id) => !ids.includes(id))), FLIP_MS);
	}

	function animateFrom(before: Map<string, DOMRect>, next?: FreeCell, primary?: string | null) {
		if (!board) return;
		if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

		// Only chained auto-foundation waits; a deliberate move to a foundation stays snappy.
		const autoHome =
			next?.previousAction.type === 'move-foundation' ||
			next?.previousAction.type === 'auto-foundation';
		const home = autoHome
			? foundationSchedule(
					next!.cards
						.filter((card) => card.location.fixture === 'foundation')
						.map((card) => shorthandCard(card)),
					primary,
					{
						warmup: FOUNDATION_WARMUP_MS,
						gap: FOUNDATION_GAP_MS,
						flight: FLIGHT_MS,
						homeFlight: FOUNDATION_FLIGHT_MS,
					}
				)
			: new Map<string, { delay: number; duration: number }>();

		board.querySelectorAll<HTMLElement>('[data-card]').forEach((el) => {
			if (typeof el.animate !== 'function') return;
			const now = visualRect(el);
			const prev = el.dataset.card ? before.get(el.dataset.card) : undefined;
			// A card that was already home has nowhere to fly from: only the trip that just happened
			// earns the flight, or every later action would fly it in again from the pile it left.
			if (el.dataset.card && el.closest('.foundations') && homeAt.get(before)?.has(el.dataset.card)) return;

			if (!prev) {
				el.animate(
					[
						{ opacity: 0, transform: 'translateY(-10px)' },
						{ opacity: 1, transform: 'none' },
					],
					{ duration: 160, easing: 'ease-out' }
				);
				return;
			}

			let dx = prev.left - now.left;
			let dy = prev.top - now.top;
			// A card that stayed in its column only ever moves by whole stack steps, so take that flight
			// from the step count. The measured rect is where the card was *drawn*, which is still the
			// middle of an earlier flight when a move lands on top of one — starting from that stale spot
			// threw the card off the bottom of the screen before letting it climb back into place.
			const was = el.dataset.card ? placeAt.get(before)?.get(el.dataset.card) : undefined;
			const sits = columnPlace(el);
			if (was && sits && was.col === sits.col) {
				dx = 0;
				dy = (was.index - sits.index) * stackStep(el);
			}
			if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;

			el.getAnimations().forEach((animation) => animation.cancel());
			el.style.zIndex = '30';

			const schedule = el.dataset.card ? home.get(el.dataset.card) : undefined;
			const delay = schedule?.delay ?? 0;
			const duration = schedule?.duration ?? FLIGHT_MS;
			// a bit of sideways tilt mid-flight, guaranteed to land perfectly vertical
			const tilt = Math.max(-6, Math.min(6, dx * 0.07));
			const flight = el.animate(
				[
					{ transform: `translate(${dx}px, ${dy}px) rotate(${tilt}deg)` },
					{
						transform: `translate(${dx * 0.3}px, ${dy * 0.3}px) rotate(${-tilt * 0.45}deg)`,
						offset: 0.6,
					},
					{ transform: 'none' },
				],
				{
					duration,
					delay,
					// hold the card at its old spot during the warmup instead of snapping home
					fill: 'backwards',
					easing: 'cubic-bezier(.2,.8,.2,1)',
				}
			);
			flight.finished
				.then(() => {
					el.style.zIndex = '';
				})
				.catch(() => {
					el.style.zIndex = '';
				});
		});
	}

	function startFlash(kind: FlashKind) {
		if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
		flash = { kind, id: (flash?.id ?? 0) + 1 };
		setTimeout(
			() => {
				if (flash?.kind === kind) flash = null;
			},
			kind === 'level' ? 700 : 500
		);
	}

	function startFanfare(kind: FanfareKind, noteBoss = kind === 'boss', level?: number) {
		const done = () => {
			if (fanfare?.kind === kind) fanfare = null;
			if (noteBoss) bossNoted = true;
		};
		if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
			// With no banner to wait for, the note is simply information and lands at once.
			if (noteBoss) bossNoted = true;
			return;
		}
		fanfare = { kind, id: (fanfare?.id ?? 0) + 1, level };
		setTimeout(done, kind === 'level' ? LESSER_FANFARE_MS : FANFARE_MS);
	}

	/* ---------- tomb clear: the cards bounce out of the home rows and fall through ---------- */

	/** The fixed layer the clearing cards fly in, while one is running. */
	let bounceLayer: HTMLElement | null = null;

	/** Drop a bounce still in the air, so a new finish never doubles up on an old one. */
	function endTombBounce() {
		bounceLayer?.remove();
		bounceLayer = null;
	}

	/**
	 * The old card-game finish: the graveyard piles let their cards go a card at a time, and each one
	 * drops out of its pile, bounces along the floor of the screen a few times and falls through the
	 * bottom edge. The cards are copies in a fixed layer over the board (the board clips its own
	 * overflow), so the real cards stay home. Reduced motion skips the show.
	 */
	function startTombBounce(state: TombState) {
		if (reducedMotion() || !board) return;
		endTombBounce();
		const slots = [...board.querySelectorAll<HTMLElement>('.foundations .slot')];
		if (!slots.length) return;
		const pad = 8;
		const viewW = window.innerWidth;
		const viewH = window.innerHeight;
		// Each pile's cards, top of the pile first: the top card leaves first, the ones under it follow.
		const piles = slots.map((slot, index) => {
			const rect = visualRect(slot);
			const cards = state.game.cards
				.filter((card) => card.location.fixture === 'foundation' && card.location.data[0] === index)
				.sort((a, b) => getRankForCompare(a.rank) - getRankForCompare(b.rank));
			return cards
				.reverse()
				.slice(0, TOMB_BOUNCE_WAVES)
				.map((card) => ({ src: img(card), rect }));
		});
		const flights: { src: string; rect: DOMRect }[] = [];
		for (let wave = 0; wave < TOMB_BOUNCE_WAVES; wave++) {
			for (const pile of piles) if (pile[wave]) flights.push(pile[wave]);
		}
		if (!flights.length) return;
		const layer = document.createElement('div');
		layer.className = 'bounce-layer';
		layer.setAttribute('aria-hidden', 'true');
		document.body.appendChild(layer);
		bounceLayer = layer;
		let air = 0;
		const launch = (src: string, rect: DOMRect, order: number) => {
			const w = rect.width;
			const h = rect.height;
			const floor = viewH - pad - h - rect.top;
			if (floor <= 0) return;
			const card = new Image();
			card.className = 'bounce-card';
			card.src = src;
			card.alt = '';
			card.draggable = false;
			card.style.left = `${rect.left}px`;
			card.style.top = `${rect.top}px`;
			card.style.width = `${w}px`;
			card.style.height = `${h}px`;
			card.style.opacity = '0';
			layer.appendChild(card);
			// Fall, bounce with a fixed loss of height, then drop through the bottom edge.
			const fallMs = 300;
			const gravity = (2 * floor) / (fallMs * fallMs);
			const impact = gravity * fallMs;
			const bounce = 0.56;
			const up = [bounce, bounce ** 3, bounce ** 5].map((speed) => 2 * speed * fallMs);
			const peaks = [bounce ** 2, bounce ** 4, bounce ** 6].map((share) => floor * share);
			const bounced = up.reduce((sum, time) => sum + time, 0);
			// Horizontal travel: the card moves away from the nearer edge of the screen.
			const roomRight = Math.max(0, viewW - pad - w - rect.left);
			const roomLeft = Math.max(0, rect.left - pad);
			const dir = roomRight >= roomLeft ? 1 : -1;
			const travel = (dir > 0 ? roomRight : roomLeft) * 0.9;
			const vx = (dir * travel) / (fallMs + bounced);
			const dx = (t: number) => Math.max(-roomLeft, Math.min(roomRight, vx * t));
			// The drop through the bottom edge: from the floor until the card is fully off screen.
			const out = h + pad + 24;
			const speed = bounce ** 6 * impact;
			const dropMs = (-speed + Math.sqrt(speed * speed + 2 * gravity * out)) / gravity;
			const total = fallMs + bounced + dropMs;
			const frames: Keyframe[] = [];
			const push = (t: number, y: number, easing: string) => {
				const d = dx(t);
				const tilt = Math.max(-12, Math.min(12, d * 0.03));
				frames.push({
					offset: Math.min(1, t / total),
					opacity: 1,
					transform: `translate(${d}px, ${y}px) rotate(${tilt}deg)`,
					easing,
				});
			};
			push(0, 0, 'cubic-bezier(0.5, 0, 0.85, 0.4)');
			let at = fallMs;
			push(at, floor, 'cubic-bezier(0.2, 0.55, 0.5, 1)');
			for (let i = 0; i < up.length; i++) {
				at += up[i] / 2;
				push(at, floor - peaks[i], 'cubic-bezier(0.5, 0, 0.85, 0.4)');
				at += up[i] / 2;
				push(at, floor, i === up.length - 1 ? 'cubic-bezier(0.45, 0, 0.8, 0.45)' : 'cubic-bezier(0.2, 0.55, 0.5, 1)');
			}
			push(total, floor + out, 'linear');
			air++;
			const flight = card.animate(frames, { duration: total, delay: order * TOMB_BOUNCE_STAGGER_MS, fill: 'forwards' });
			flight.finished
				.catch(() => undefined)
				.then(() => {
					card.remove();
					air--;
					if (!air && bounceLayer === layer) endTombBounce();
				});
		};
		flights.forEach(({ src, rect }, order) => launch(src, rect, order));
	}

	function shake(el?: HTMLElement | null) {
		if (!el || typeof el.animate !== 'function') return;
		el.getAnimations().forEach((animation) => animation.cancel());
		el.animate(
			[
				{ transform: 'translateX(0)' },
				{ transform: 'translateX(-6px)' },
				{ transform: 'translateX(6px)' },
				{ transform: 'translateX(-4px)' },
				{ transform: 'translateX(3px)' },
				{ transform: 'translateX(-1px)' },
				{ transform: 'translateX(0)' },
			],
			// ease-out so displacement is felt on the first frame, not eased into
			{ duration: 150, easing: 'ease-out' }
		);
	}

	/**
	 * A refused gesture answers twice: the card shakes, and the note pane says the rule that turned the
	 * gesture away. A shake on its own teaches nothing — the player is left guessing which of the tomb's
	 * rules they broke — so every refusal passes through here with its reason beside it.
	 */
	function refuse(el: HTMLElement | null | undefined, reason: string | null) {
		shake(el);
		if (!reason || !infoOn) return;
		infoNote = reason;
		infoSprite = null;
		refusalNote = reason;
	}

	/** Every state change goes through here, so the old positions are captured first. */
	function apply(next: FreeCell) {
		const before = cardRects();
		const primary = primaryId;
		// any state change invalidates a rewindable click
		primaryId = null;
		lastMove = null;
		game = next;
		void tick().then(() => animateFrom(before, next, primary));
	}

	/** After a drop, animate from where the cards were released, not from their old pile. */
	function applyFromDrag(next: FreeCell, before: Map<string, DOMRect>) {
		const primary = primaryId;
		primaryId = null;
		lastMove = null;
		game = next;
		void tick().then(() => animateFrom(before, next, primary));
	}

	/* ---------- click / double click ---------- */

	function applyResult(result: TapResult, el?: HTMLElement | null, primary?: string | null) {
		primaryId = primary ?? null;
		if (result.outcome === 'moved' || result.outcome === 'selected') apply(result.game);
		else {
			primaryId = null;
			if (result.outcome === 'shook')
				refuse(
					el,
					'No move for that card: it needs its own grave, a free pocket, an empty column, or a card one rank up in the other colour.'
				);
		}
	}

	function computeSingle(card: Card): TapResult {
		return card.location.fixture === 'cell' ? tapCell(game, card.location) : tapTableau(game, card.location);
	}

	function clearClickMemory() {
		if (pending) clearTimeout(pending.timer);
		pending = null;
		lastTap = null;
		lastMove = null;
		tombMoved = null;
		tombArmed = null;
	}

	function flushPending() {
		if (!pending) return;
		clearTimeout(pending.timer);
		const click = pending;
		pending = null;
		applyResult(click.result, click.el);
	}

	function doubleFrom(location: CardLocation, before: FreeCell): TapResult {
		return location.fixture === 'cell'
			? doubleTapCell(before, location)
			: doubleTapTableau(before, location);
	}

	/**
	 * The card has left the click point, so a second click can land on empty felt. Credit it to the
	 * card that just flew (ghost clickbox) and route it to the free cell / double-click action.
	 */
	/** A click on the felt where a card used to sit still belongs to that card (ghost clickbox). */
	function tombGhostHit(event: PointerEvent) {
		const moved = tombMoved;
		if (!moved || Date.now() - moved.time > GHOST_MS) return null;
		const r = moved.rect;
		const inX = event.clientX >= r.left - GHOST_PAD && event.clientX <= r.right + GHOST_PAD;
		const inY = event.clientY >= r.top - GHOST_PAD && event.clientY <= r.bottom + GHOST_PAD;
		return inX && inY ? moved : null;
	}

	function onBoardPointerDown(event: PointerEvent) {
		// the footer is not felt: a press on a control never counts as a card or ghost click
		if ((event.target as HTMLElement | null)?.closest('.controls')) return;
		// An empty press takes the pinned note away; a press on a card or the note itself leaves it to
		// the card's own handler, which answers with the new card's text.
		if (infoNote && !(event.target as HTMLElement | null)?.closest('.infopane, [data-card]')) {
			infoNote = null;
			infoSprite = null;
		}
		if (tomb) {
			const moved = tombGhostHit(event);
			if (!moved) return;
			// The card below slides up into the box the moved card just left, so testing the pointer
			// against cards made the ghost box answer only on the exposed strip: a double click landed
			// on the card underneath and read as a single click. Claim the press whenever it is really
			// the second click on the card that moved; a fresh click on any other card is still its own.
			const onCard = (event.target as HTMLElement | null)?.closest('[data-card]');
			if (onCard && tombLast?.id !== moved.id) return;
			event.preventDefault();
			event.stopPropagation();
			tombMoved = null;
			tombLast = null;
			tombSelected = null;
			suppressClickUntil = Date.now() + 120;
			// the hop the first click made was a guess: send the card home instead
			const home = attackWith(moved.before, moved.from);
			if (home) {
				commit(home);
				// and take the hop out of history, so undo goes back before it
				tombHistory = tombHistory.slice(0, -1);
			}
			return;
		}

		if (pending) return;
		const move = lastMove;
		if (!move || !ghostClick(move, event.clientX, event.clientY, Date.now(), GHOST_MS)) return;
		if ((event.target as HTMLElement | null)?.closest('[data-card]')) return;

		event.preventDefault();
		event.stopPropagation();
		lastMove = null;
		lastTap = null;
		suppressClickUntil = Date.now() + 120;
		applyResult(doubleFrom(move.location, rewindTo(game, move.id, move.location)), undefined, move.id);
	}

	function tapCard(event: MouseEvent, card: Card) {
		event.stopPropagation();
		if (Date.now() < suppressClickUntil) return;

		const el = event.currentTarget as HTMLElement;

		if (tomb) {
			tombClick(event, card);
			return;
		}

		if (mode === 'pick') {
			apply(game.setCursor(card.location).touch());
			return;
		}

		const id = shorthandCard(card);
		const location = { ...card.location };
		const rect = el.getBoundingClientRect();

		// second click while the single move is still held: cancel it and take the double action
		if (pending?.id === id) {
			clearTimeout(pending.timer);
			const click = pending;
			pending = null;
			lastTap = null;
			lastMove = null;
			applyResult(doubleFrom(click.location, game), el, id);
			return;
		}
		// second click after the single move landed: rewind it, then take the double action
		if (lastMove?.id === id && Date.now() - lastMove.time < DOUBLE_CLICK_MS) {
			const move = lastMove;
			lastMove = null;
			lastTap = null;
			applyResult(doubleFrom(move.location, rewindTo(game, move.id, move.location)), el, id);
			return;
		}
		if (lastTap?.id === id && Date.now() - lastTap.time < DOUBLE_CLICK_MS) {
			lastTap = null;
			applyResult(doubleFrom(location, game), el, id);
			return;
		}
		if (pending) flushPending();

		const result = computeSingle(card);

		// A move that could still be a double click waits out the window, so the card stays under
		// the cursor and the second click can reach it. Everything else answers immediately.
		if (result.outcome === 'moved' && canDoubleTap(game, card)) {
			lastTap = null;
			pending = {
				id,
				el,
				location,
				rect,
				result,
				timer: setTimeout(() => {
					pending = null;
					applyResult(result, el, id);
					lastMove = { id, time: Date.now(), location, rect };
				}, DOUBLE_TAP_MS),
			};
			return;
		}

		applyResult(result, el, result.outcome === 'moved' ? id : null);
		lastMove = result.outcome === 'moved' ? { id, time: Date.now(), location, rect } : null;
		lastTap = result.outcome === 'shook' || result.outcome === 'selected' ? { id, time: Date.now() } : null;
	}

	function tap(location: CardLocation) {
		if (Date.now() < suppressClickUntil) return;
		flushPending();
		if (tomb) {
			tombSelected = null;
			// Clicking the empty felt puts a two-click spell's first pick down before it puts the spell away.
			const dropped = unpick(tomb);
			if (dropped) commit(dropped);
			else if (tomb.armed.length) commit(disarm(tomb));
			return;
		}
		apply(game.setCursor(location).touch());
	}

	/* ---------- tabletop tombcrawl ---------- */

	/**
	 * The boss reads as its name, its monster and the suit it lives in: "The Iron Man, Golem Boss of Hearts". The word is
	 * the post, not the card: a boss is not a king, and the off-suit kings answer to it as Generals of their suits,
	 * so the tomb's own king is the same rank of title one step up rather than a king among generals.
	 */
	function bossTitle(state: TombState): string {
		if (state.depthsOrder) return 'No boss. Every hazard is live.';
		const suit = state.bossSuit;
		if (!suit) return 'not revealed';
		const monster = MONSTERS[suit];
		return `${monster.boss}, ${monster.name} Boss of ${suit[0].toUpperCase()}${suit.slice(1)}`;
	}

	/** The tomb's full name, for a status line with the room for it: "Grotto of Golems (♥)". */
	function tombFullTitle(state: TombState): string {
		if (state.depthsOrder) return 'The Darkest Depths (!)';
		const suit = state.bossSuit;
		if (!suit) return 'Dungeon (?)';
		return `${TOMBS[suit]} (${SUIT_GLYPH[suit]})`;
	}

	/**
	 * The same name by its monster alone, "Golem (♥)": a phone's status line is a third of the width and the
	 * full name is a phrase, so the stylesheet swaps to this one on the narrow screens. Both carry the boss's
	 * own title in the tooltip.
	 */
	function tombTitle(state: TombState): string {
		if (state.depthsOrder) return 'Depths (!)';
		const suit = state.bossSuit;
		if (!suit) return 'Dungeon (?)';
		return `${MONSTERS[suit].name} (${SUIT_GLYPH[suit]})`;
	}

	/**
	 * Every card that carries no power is the tomb's ordinary filler, and its suit names its colour.
	 * Deliberately not named after the deal's monster: a rat is a rat in every tomb.
	 */
	const FODDER: Record<Suit, string> = {
		spades: 'Black Rat',
		hearts: 'Brown Rat',
		clubs: 'Grey Rat',
		diamonds: 'Red Rat',
	};

	/** A monster's level is its card's rank: an ace is 1, a ten is 10, a king is 13. */
	const cardLevel = (card: Card) => getRankForCompare(card.rank) + 1;


	/**
	 * Who a carrier answers to, and how far up the monster's own ranks it sits. Rank colours the flavour
	 * only — ace to five is a lesser monster, six to nine carries no prefix, ten to queen a greater one,
	 * and a king of any other suit is the boss's General. None of it changes a rule.
	 *
	 * The level leads the name because the rank *is* the monster's level — it is the number ignify weighs
	 * the delver against — and the face already shows it. The boss and its Generals keep their post
	 * instead: a title is not a stat line.
	 */
	function carrierName(state: TombState, card: Card) {
		// In the Depths every suit answers to its own monster rather than to one boss.
		const suit = state.depthsOrder ? card.suit : state.bossSuit;
		if (!suit) return '';
		const monster = MONSTERS[suit].name;
		if (card.rank === 'king')
			return `${MONSTERS[suit].boss}'s General of ${card.suit[0].toUpperCase()}${card.suit.slice(1)}`;
		const rank = getRankForCompare(card.rank);
		if (rank <= 4) return `Lvl ${cardLevel(card)} Lesser ${monster}`;
		if (rank >= 9) return `Lvl ${cardLevel(card)} Greater ${monster}`;
		return `Lvl ${cardLevel(card)} ${monster}`;
	}

	/**
	 * How big a rat is. The plain cards share the court's three ranges but not its words: a filler is
	 * graded the way a rat is measured, so it is small, medium or large and never lesser or greater.
	 */
	function ratName(card: Card) {
		const name = FODDER[card.suit];
		const rank = getRankForCompare(card.rank);
		if (rank <= 4) return `Lvl ${cardLevel(card)} Small ${name}`;
		if (rank >= 9) return `Lvl ${cardLevel(card)} Large ${name}`;
		return `Lvl ${cardLevel(card)} Medium ${name}`;
	}

	/**
	 * The deal's one monster hazard, e.g. "Hazard: Muggify — slaying or stashing this shoves the aspect nearest the
	 * chip into the first free pocket, and locks the slot it leaves." The court and every other king wear it, so it is always read from the boss suit. A court card
	 * also carries the monster's one-line description; a General and the boss speak for themselves. The verb is
	 * set capitalized where it follows the label, because a lowercase verb after the label read as a mistake.
	 */
	function auraTitle(state: TombState, card: Card | null, withName = true) {
		const suit = state.depthsOrder ? (card?.suit ?? null) : state.bossSuit;
		if (!suit) return '';
		const monster = MONSTERS[suit];
		const power = monster.power;
		const line = `Hazard: ${power.charAt(0).toUpperCase()}${power.slice(1).toLowerCase()} — ${monster.text}`;
		if (!withName) return line;
		const name = card ? carrierName(state, card) : monster.name;
		const blurb = card && card.rank !== 'king' ? `${monster.blurb}\n` : '';
		return `${name}\n${blurb}${line}`;
	}

	/**
	 * The last line of a card's tooltip: what the card pays when it is slain. Flat numbers, read off the deal, so
	 * the price of a card can be known before the blow rather than inferred from the bar afterwards.
	 */
	function goldNote(state: TombState, card: Card) {
		return `Drops ${goldValue(state, card)} gold on slay`;
	}

	/** The monster power this move set off, if it killed a card that carries one. */
	function powerFlash(before: TombState, after: TombState): FlashKind | null {
		if ((!after.bossSuit && !after.depthsOrder) || !auraActive(before)) return null;
		const slain = after.game.cards.find((card) => {
			if (card.location.fixture !== 'foundation' || !carriesPower(after, card)) return false;
			const was = before.game.cards.find((other) => shorthandCard(other) === shorthandCard(card));
			return !!was && was.location.fixture !== 'foundation';
		});
		if (!slain) return null;
		// Muggify shows when the bandit emptied a slot: the aspect moved to a pocket, so the draft shrinks.
		if (slain.suit === 'spades') return after.draft.length < before.draft.length ? 'burglarize' : null;
		// Ignify and Petrify are wounds, and the wound flash already answers for them; Nullify needs a glyph
		// to drain.
		if (auraItemOf(after, slain) === null) return null;
		return 'mana';
	}

	/** The counter, clicked: the one burn in the game, once the explicit rule is switched on. */
	function convertChipClick() {
		if (!tomb) return;
		const next = convertChip(tomb);
		if (next) commit(next);
	}

	function commit(next: TombState, before?: Map<string, DOMRect>) {
		if (!tomb) return;
		// A refusal's words go with the gesture that was refused: once a move lands, the note is the
		// card's own again (or gone), rather than a rule the player has already satisfied.
		if (refusalNote && infoNote === refusalNote) {
			infoNote = null;
			infoSprite = null;
		}
		refusalNote = null;
		const wasHidden = new Set(tomb.hidden);
		const revealed = tomb.hidden.filter((id) => !next.hidden.includes(id));
		// Cards a spell fogged. A card already face down is not a card turning: only the newly hidden
		// ones get an animation, which is also why a hallway that is half fog turns half as long.
		const fogged = next.hidden.filter((id) => !wasHidden.has(id));
		const rects = before ?? cardRects();
		const power = powerFlash(tomb, next);
		// The track only flashes red when one of its cards turns face-down. A card leaving the track
		// (played to the board, converted home) costs a heart without costing a wound.
		const wounding = newlyWounded(tomb, next);
		const healing = newlyHealed(tomb, next);
		const leveled = currentLevel(next) > currentLevel(tomb);
		if (power) startFlash(power);
		else if (leveled) startFlash('level');
		else if (wounding.length) startFlash('damage');
		// A heal that comes with a level up is already gold: green is for the quiet repairs.
		else if (healing.length) startFlash('heal');
		// The boss appearing, the boss dying and the tomb emptying are the moments worth a banner. One move
		// can do two of them — the boss king is a card like any other — and then the bigger banner wins
		// while the kill is still noted once it clears.
		const foundBoss = !tomb.bossId && !!next.bossId;
		const killedBoss = !bossSlain(tomb) && bossSlain(next);
		// The first General is the kill that opens the boss to the blade, so it is worth a banner of its own;
		// the ones after it are ordinary kings going home.
		const slainGeneral = kingsHome(tomb) === 0 && kingsHome(next) > 0;
		const emptiedTomb = tombPar(next) === 0 && tombPar(tomb) > 0;
		if (killedBoss) bossNoted = false;
		// The new-player gate counts boss kills, so the count moves with the kill itself rather than with
		// the square a crawl lands on: a second kill on a square already marked still counts.
		if (killedBoss) void noteBossWin();
		if (emptiedTomb) startFanfare('tomb', killedBoss);
		else if (killedBoss) startFanfare('boss');
		else if (slainGeneral) startFanfare('general');
		else if (foundBoss) startFanfare('reveal');
		else if (leveled) startFanfare('level', false, currentLevel(next));
		// Sound, read off the same two boards as the flashes and banners above. Every true flag
		// plays, because a move that does two things should sound like two.
		const prev = tomb;
		const label = describeStep(prev, next);
		const wasLoc = new Map(prev.game.cards.map((card) => [shorthandCard(card), card.location]));
		const homedPrev = next.game.cards.filter(
			(card) => card.location.fixture === 'foundation' && wasLoc.get(shorthandCard(card))?.fixture !== 'foundation'
		);
		const spent = next.draft.find((entry) => next.exhausted[entry.cell] && !prev.exhausted[entry.cell]);
		// A glyph is exhausted the moment it is taken in hand, so its own arm move is not a use: arm.ogg is
		// the whole of that moment, for an item and a glyph alike. What a use sounds like is the ability
		// leaving the hand — a cast that resolved, a Potion or Elixir drunk, a Remedy spent on the action it
		// covered — and it sounds in the role's own voice.
		const armedNow = label?.startsWith('arm') ?? false;
		const removed = prev.armed.filter((arm) => !next.armed.some((other) => other.kind === arm.kind && other.cell === arm.cell));
		const resolved = removed.length === 1 && next.exhausted[removed[0].cell] ? removed[0] : null;
		// A drop that spends nothing is the click putting the ability back, and it sounds like the arm run backwards.
		// A glyph aimed and spent also prints as a drop, so the ability has to still be unspent to count as one.
		const disarmed = (label?.startsWith('drop') ?? false) && !resolved;
		const usedCell = resolved?.cell ?? (armedNow ? undefined : spent?.cell);
		const usedEntry = usedCell === undefined ? null : (prev.draft.find((entry) => entry.cell === usedCell) ?? null);
		/*
		 * A Wizard's item pocket holds a second glyph while Dualcast is live, so the sound has to follow the
		 * ability the slot is holding rather than the role the deal gave it: a cast out of that pocket is a glyph
		 * use, and the same pocket answers as an item again the moment the Wizard is stoned or wounded out.
		 */
		const usedIsGlyph = !!usedEntry && (usedEntry.role === 'glyph' || isDualcastItem(prev, usedEntry));
		// Nullify spends the glyph itself: a slay or stash of a carrier exhausts the slot as the hazard,
		// not as a cast, so the spent-fallback cell must not sound as a glyph use. A genuine armed cast
		// that also sets the hazard off keeps its sound — `resolved` marks the hand leaving, not the drain.
		const fired = afflictionFired(prev, next);
		const nullifyDrain = !resolved && afflictionSuit(prev, next) === 'diamonds';
		// Take_damage counts the kill's clean bill only, read back off the board it was previewed on:
		// wounds the aura deals — Nullify on the glyph, a stashed Golem's gaze on the first passive
		// class — sound as hazard and nothing else, even when they land mid-slash.
		const killDamage = homedPrev.reduce((n, card) => {
			const at = wasLoc.get(shorthandCard(card));
			if (!at) return n;
			return n + attackPreview(prev, at).damage;
		}, 0);
		// Elf range sounds only off the mouth: a buried kill is his bow, a buried dig is his look.
		// Digging is the only thing that lifts fog, so a dig under the bolt is always his shot.
		// Mouth kills and digs are in reach, so they keep the plain slash and step. shotAt already
		// refuses the mouth, which is what keeps both defaults quiet there.
		const rangedDig =
			(label?.startsWith('dig') ?? false) &&
			revealed.some((id) => {
				const target = prev.game.cards.find((card) => shorthandCard(card) === id);
				return !!target && shotAt(prev, target.location);
			});
		playMoveSfx({
			homed: homedPrev.length > 0,
			// Generals are kings too: every king home, not just the boss, dies out loud.
			kingKilled: homedPrev.some((card) => card.rank === 'king'),
			ranged: homedPrev.some((card) => shotAt(prev, wasLoc.get(shorthandCard(card)) ?? null)),
			elfDig: rangedDig,
			dug: label?.startsWith('dig') ?? false,
			// The Thief's stash prints as a cache, not a park, but it is a card going into a pocket all the same.
			parked: (label?.startsWith('park') ?? false) || (label?.startsWith('cache') ?? false),
			stepped: (label?.startsWith('move') ?? false) || (label?.startsWith('swap') ?? false),
			armed: armedNow,
			disarmed,
			usedGlyph: usedIsGlyph && !nullifyDrain,
							usedItem: !!usedEntry && !usedIsGlyph,
				usedMiasma: (usedEntry?.name === 'Bane') && !usedIsGlyph,
			// A conversion the chip makes is a sound of its own; a bandit forcing the step is the hazard and
			// nothing else. Muggify empties the slot without mending anything, so convert.ogg must not layer over it.
			converted: next.draft.length < prev.draft.length && power !== 'burglarize',
			leveled,
			bossFound: foundBoss,
			bossKilled: killedBoss,
			tombEmptied: emptiedTomb,
			damage: killDamage,
			// Any wound mended, from any source: the flash only answers the quiet repairs, the sound answers all.
			mended: healing.length > 0,
			// Sound wants every power the aura priced, not just the ones worth a flash:
			// a Golem kill doubles up with the slash, and a stash sets its power off too.
			afflicted: fired,
		});
		void recordRun(next);
		if (puzzleRun) spendPuzzleTime(next);
		tombHistory = [...tombHistory, tomb];
		tomb = next;
		game = next.game;
		if (emptiedTomb)
			setTimeout(() => {
				if (tomb === next) startTombBounce(next);
			}, TOMB_BOUNCE_DELAY_MS);
		queueSave();
		tombSelected = null;
		tombHover = null;
		primaryId = null;
		lastMove = null;
		if (revealed.length) {
			flippingIds = [...new Set([...flippingIds, ...revealed])];
			setTimeout(() => {
				flippingIds = flippingIds.filter((id) => !revealed.includes(id));
			}, FLIP_MS);
		}
		if (fogged.length) {
			// Order by hallway, then from the unburied card down: rows count upwards from the floor, so
			// the highest row of a hallway is the card with nothing on it.
			const ids = new Set(fogged);
			const turning = next.game.cards
				.filter((card) => card.location.fixture === 'cascade' && ids.has(shorthandCard(card)))
				.sort((a, b) => a.location.data[0] - b.location.data[0] || b.location.data[1] - a.location.data[1]);
			const delays: Record<string, number> = {};
			const turned = new Map<number, number>();
			for (const card of turning) {
				const hallway = card.location.data[0];
				const order = turned.get(hallway) ?? 0;
				turned.set(hallway, order + 1);
				delays[shorthandCard(card)] = order * TURN_STAGGER_MS;
			}
			if (Object.keys(delays).length) {
				turningDelays = { ...turningDelays, ...delays };
				const life = FLIP_MS + Math.max(...Object.values(delays));
				setTimeout(() => {
					turningDelays = Object.fromEntries(
						Object.entries(turningDelays).filter(([id]) => !(id in delays))
					);
				}, life);
			}
		}
		// a card that just took a wound turns face-down with the same animation, run backwards
		if (wounding.length) {
			woundingIds = [...new Set([...woundingIds, ...wounding])];
			setTimeout(() => {
				woundingIds = woundingIds.filter((id) => !wounding.includes(id));
			}, FLIP_MS);
		}
		/*
		 * The mend, drawn from where it came: a wisp leaves the fog that was dug, the aspect the chip spent
		 * or the grave that paid the level, and the wounded card stays face down until the head arrives —
		 * hence `pendingHealIds`, set here before the board is drawn. The repair should be watched, not
		 * discovered already done.
		 */
		{
			const pocketAt = (cell: number) => board?.querySelector(`[data-drop="cell:${cell}"]`) ?? null;
			const sentHome = homedPrev.find((card) => card.location.fixture === 'foundation');
			const homeSlot = sentHome ? (sentHome.location.data[0] as number) : null;
			// The grave the level now reads off is the one this move just raised.
			const levelGrave =
				leveled && homedPrev.length
					? [...homedPrev].sort((a, b) => foundationTopRank(next, a.suit) - foundationTopRank(next, b.suit))[0]
					: null;
			const graveEl =
				levelGrave && levelGrave.location.fixture === 'foundation'
					? (board?.querySelector(`[data-drop="foundation:${levelGrave.location.data[0]}"]`) ?? null)
					: null;
			const converted = prev.draft.find((entry) => !next.draft.some((other) => other.cell === entry.cell));
			const dugCard = revealed[0] ? (board?.querySelector(`[data-card="${revealed[0]}"]`) ?? null) : null;
			const mendFrom = wispPoint(graveEl ?? (converted ? pocketAt(converted.cell) : null) ?? dugCard);
			if (healing.length) {
				healing.forEach((id, index) => {
					const at = next.game.cards.find((card) => shorthandCard(card) === id)?.location;
					const to = at && at.fixture === 'cell' ? wispPoint(pocketAt(at.data[0])) : null;
					// Bloodgift mends twice, so the second wisp leaves the same card a beat after the first:
					// each wound then waits on the ink sent for it, and not on its neighbour's.
					const arrival = mendFrom && to ? spawnWisp(mendFrom, to, 'mend', index * 90) : 0;
					// Nothing to watch means nothing to wait for: a reduced-motion board turns at once.
					if (arrival > 0) pendingHealIds = [...pendingHealIds, id];
					const handle = window.setTimeout(() => {
						mendTimers.delete(handle);
						pendingHealIds = pendingHealIds.filter((other) => other !== id);
						healingIds = [...new Set([...healingIds, id])];
						setTimeout(() => (healingIds = healingIds.filter((other) => other !== id)), FLIP_MS);
					}, arrival);
					mendTimers.add(handle);
				});
			}
			// Gold rides the same road on a level up: the grave that paid it brushes the dust off the glyphs,
			// one wisp a glyph, so a Wizard's two slots are marked one after the other.
			if (leveled && graveEl) {
				const from = wispPoint(graveEl);
				const revived = next.draft.filter(
					(entry) =>
						prev.exhausted[entry.cell] &&
						!next.exhausted[entry.cell] &&
						(entry.role === 'glyph' || isDualcastItem(next, entry))
				);
				revived.forEach((entry, index) => {
					const to = wispPoint(pocketAt(entry.cell));
					if (from && to) setTimeout(() => spawnWisp(from, to, 'gold'), index * 90);
				});
			}
		}
		void tick().then(() => animateFrom(rects, next.game, null));
	}

	/**
	 * An empty free cell is only ever a target: for an armed PISORF it takes the whole pair — and the
	 * deal's lock is the Thief's button: clicking it arms the stash, then an exposed card fills it.
	 */
	function emptyCellClick(event: MouseEvent, location: CardLocation) {
		const state = tomb;
		if (!state) return;
		if (!state.armed.length) {
			if (location.fixture === 'cell' && pickpocketUsable(state, location.data[0])) {
				const armed = useAbility(state, location.data[0]);
				if (armed) return void commit(armed);
			}
			return tap(location);
		}
		event.stopPropagation();
		const next = armedClick(state, location);
		if (next) return void commit(next);
		// An empty cell cannot partner a swap: the click puts the first card down and keeps the spell armed.
		const dropped = unpick(state);
		if (dropped) return void commit(dropped);
		refuse(event.currentTarget as HTMLElement, refuseArmedClick(state, location));
	}

	/** Pin the note the pointer would have shown, wherever the shape has room to keep it: a card's own. */
	function showInfo(event: Event) {
		// With the boxes off the pane never opens: the card's own `title` is the tooltip again.
		if (!infoOn) return;
		const node = event.currentTarget as HTMLElement | null;
		const title = node?.getAttribute('title');
		if (!title) return;
		infoNote = title;
		refusalNote = null;
		// A card's note carries its monster as an illustration. Everything else with a title — the gold
		// count, the moves button — has no `data-sprite`, and its note stays words alone.
		infoSprite = node?.getAttribute('data-sprite') ?? null;
	}

	/**
	 * The note keeps one footprint, the way a phone's band does: the pane's width is the room the shape
	 * gives it and its height is five lines, the longest note there is, both set in CSS. A note that
	 * runs past the fifth line gives up its type instead of the box — stepped down until the whole
	 * tooltip is inside it, which keeps a long card readable in one look rather than as a box to scroll.
	 * Seven is the floor — under it the words stop being worth the space they save, and only the boss's
	 * own text gets that far; anything still over scrolls inside the pane.
	 */
	function fitNote(node: HTMLElement) {
		node.style.fontSize = '11px';
		for (let size = 11; size >= 7; size -= 0.5) {
			node.style.fontSize = `${size}px`;
			if (node.scrollHeight <= node.clientHeight + 1) return;
		}
	}

	function tombClick(event: MouseEvent, card: Card) {
		const state = tomb;
		if (!state || state.won) return;
		showInfo(event);
		const el = event.currentTarget as HTMLElement;
		const id = shorthandCard(card);

		const now = Date.now();
		const double = tombLast?.id === id && now - tombLast.time < DOUBLE_CLICK_MS;
		tombLast = double ? null : { id, time: now };

		// A card in hand answers a quick pair with the send-home a tableau card's double is: the first
		// click armed the glyph or drank the item, and this takes that click back, so the pair reads as one
		// action and the card goes home unspent. A card with no home keeps the click it already spent: the
		// second falls through to the ordinary armed click, which disarms.
		if (double && tombArmed?.id === id && state === tombArmed.after) {
			const arm = tombArmed;
			tombArmed = null;
			const home = attackWith(arm.before, arm.location);
			if (home) {
				commit(home);
				// the arm was never a move: undo goes back past the pair, not to its first click
				tombHistory = tombHistory.slice(0, -1);
				return;
			}
		}

		if (state.armed.length) {
			const armed = armedClick(state, card.location);
			if (armed) {
				commit(armed);
				return;
			}
			// A card that cannot partner the pick is a click off: put the first one down, spell still armed.
			const dropped = unpick(state);
			if (dropped) {
				commit(dropped);
				return;
			}
			// A Remedy or BYSSEPS holds no target: it waits for the action it covers, so the click still
			// has to do its ordinary job (dig the fog, select, move) — otherwise the item in hand locks
			// the whole board, including the dig that heals it.
			const waits = state.armed.every((arm) => arm.kind === 'remedy' || arm.kind === 'sack');
			if (!waits) {
				refuse(el, refuseArmedClick(state, card.location));
				return;
			}
		}

		if (card.location.fixture === 'cell') {
			const index = card.location.data[0];
			if (double) {
				if (attackPreview(state, card.location).fatal) return void askDeath(card.location);
				const home = attackWith(state, card.location);
				if (home) return void commit(home);
				// The mirror of a tableau card falling back to a free cell: a plain cell's card goes to the
				// first column that will take it, so the double click can always answer on the way out.
				// An item is the exception: playing it out spends it for good, so that price is only ever
				// paid by a drag, where the player has already seen the card leave their hand.
				const column = draftAt(state, index)
					? undefined
					: tombDragTargets(state, card.location).find((key) => key.startsWith('cascade:'));
				const landed = column
					? tombMove(state, card.location, { fixture: 'cascade', data: [Number(column.split(':')[1])] })
					: null;
				if (landed) return void commit(landed);
				refuse(el, refuseHome(state, card.location));
				return;
			}
			if (abilityUsable(state, index)) {
				const used = useAbility(state, index);
				if (used) {
					commit(used);
					// `$state` hands back a proxy, so the board the next click reads is not the object built
					// here: record the proxy the component will see, or the double's identity check can never
					// match and a target spell only ever disarms itself.
					tombArmed = { id, location: card.location, before: state, after: tomb ?? used };
					return;
				}
			}
			if (!cellCardMovable(state, index)) {
				// A press on a hero card is a question, not a lift: its note is already pinned above, and
				// the rule waits to answer a hand that actually tries to take it (see onPointerMove).
				if (draftAt(state, index)) return;
				refuse(el, refuseCell(state, index));
				return;
			}
			tombSelected = card.location;
			return;
		}

		if (isFaceDown(state, card)) {
			// Digging is a click and nothing else: exposed cards for anyone, and anything an Elf's
			// lane of number cards reaches.
			const revealed = revealFaceDown(state, card.location);
			if (revealed) return void commit(revealed);
			refuse(el, refuseDig(state, card.location));
			return;
		}

		if (double) {
			// A kill the party cannot afford is offered rather than refused: the confirm is the last move.
			if (attackPreview(state, card.location).fatal) return void askDeath(card.location);
			const home = attackWith(state, card.location);
			if (home) return void commit(home);
			const target = tombFirstCell(state);
			if (target) {
				const parked = tombMove(state, card.location, target);
				if (parked) return void commit(parked);
			}
			refuse(el, refuseHome(state, card.location));
			return;
		}

		const targets = tombTapTargets(state, card.location);
		if (targets.length) {
			const moved = tombMove(state, card.location, targets[0]);
			if (moved) {
				tombMoved = {
					id,
					from: card.location,
					before: state,
					rect: el.getBoundingClientRect(),
					time: Date.now(),
				};
				return void commit(moved);
			}
		}
		tombSelected = card.location;
	}

	/** Eyes on the panel before the tomb is given up: the pill is one tap on a board holding a whole crawl. */
	function askExit() {
		if (!tomb || tomb.won) return;
		// A bare tomb has nothing left to give up: every card is home, so the pill banks the crawl on one
		// tap rather than asking about a board that no longer holds a decision.
		if (tombPar(tomb) === 0) return void exitTomb();
		pendingExit = true;
	}

	function takeExit() {
		pendingExit = false;
		exitTomb();
	}

	function exitTomb() {
		if (!tomb) return;
		const exited = tombExit(tomb);
		if (exited) {
			commit(exited);
			playSfx('exit');
		}
	}

	/** Copy the session, so it can be pasted beside a solver run on the same seed. */
	async function copyRecording() {
		if (!tomb) return;
		const text = transcript(tombHistory[0] ?? tomb, recordedSteps);
		// The background search's line rides along when it has one for this very deal, so the copy is
		// the session and the answer to it rather than the session alone.
		const found =
			probe && probe.status === 'done' && probe.solved && probe.seed === tomb.seed && probe.difficulty === difficulty
				? probe
				: null;
		const answer = found
			? [
					'',
					`solver  winnable in ${found.moves} moves  ·  ${found.nodes.toLocaleString()} states  ·  ${(found.elapsedMs / 1000).toFixed(1)}s`,
					...found.line.map((label: string, index: number) => `${String(index + 1).padStart(3)}  ${label}`),
				]
			: [];
		try {
			await navigator.clipboard.writeText([text, ...answer].join('\n'));
		} catch {
			// Clipboard needs a secure context: the panel text stays selectable by hand.
		}
	}

	function setVariant(next: 'tomb' | 'vanilla') {
		if (variant === next) return;
		resetSolveCard();
		clearClickMemory();
		forgetSavedCrawl();
		tombHistory = [];
		tombSelected = null;
		tombLast = null;
		variant = next;
		if (next === 'tomb') {
							tomb = createTombState(newCrawlSeed(), FREE_CELL_COUNT[difficulty]);
			dealLayout = layoutForSeed(tomb.seed);
			dealParty = loadoutOf(tomb);
			game = tomb.game;
		} else {
			tomb = null;
			dealLayout = '';
			dealParty = '';
			game = deal();
		}
	}

	/* ---------- drag ---------- */

	function pileKey(location: CardLocation) {
		return `${location.fixture}:${location.data[0]}`;
	}

	let angleFrame = 0;

	function reducedMotion() {
		return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
	}

	/**
	 * Drag inertia: pointer movement pushes a tilt, and every frame pulls it back to zero.
	 * Pointer stops, card settles dead vertical — no residual rotation at rest, ever.
	 */
	function startAngleLoop() {
		cancelAnimationFrame(angleFrame);
		const step = () => {
			if (!drag) return;
			drag.angle *= 0.9;
			if (Math.abs(drag.angle) < 0.05) drag.angle = 0;
			angleFrame = requestAnimationFrame(step);
		};
		angleFrame = requestAnimationFrame(step);
	}

	function stopAngleLoop() {
		cancelAnimationFrame(angleFrame);
		angleFrame = 0;
	}

	function onCardPointerDown(event: PointerEvent, card: Card) {
		if (card.location.fixture === 'foundation') return;
		if (event.pointerType === 'mouse' && event.button !== 0) return;
		// a lift reads the card's note before the run is even picked up
		showInfo(event);

		press = { card, x: event.clientX, y: event.clientY, dragged: false, refused: false };
		window.addEventListener('pointermove', onPointerMove);
		window.addEventListener('pointerup', onPointerUp);
		window.addEventListener('pointercancel', onPointerUp);
	}

	function onPointerMove(event: PointerEvent) {
		if (!press || press.refused) return;
		const dx = event.clientX - press.x;
		const dy = event.clientY - press.y;

		if (!press.dragged) {
			if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
			const location = press.card.location;
			// A hero card is never lifted by hand: a drag is a move the rules refuse, so the card snaps
			// back where it lies and says which rule it broke — it does not lift and drop for nothing.
			if (tomb && location.fixture === 'cell' && draftAt(tomb, location.data[0])) {
				press.refused = true;
				// The release still counts as a click on the card, and that click is the card's own note:
				// swallow it so the rule the drag broke stays on screen.
				suppressClickUntil = Date.now() + 350;
				const held = board?.querySelector<HTMLElement>(`[data-card="${shorthandCard(press.card)}"]`);
				refuse(held, refuseCell(tomb, location.data[0]));
				return;
			}
			const run = tomb ? tombDragRun(tomb, press.card.location) : draggableRun(game, press.card.location);
			if (!run) return;
			clearClickMemory();
			press.dragged = true;
			drag = {
				cards: run.cards.map((card) => shorthandCard(card)),
				from: run.location,
				dx,
				dy,
				angle: 0,
				lastX: event.clientX,
				targets: tomb
					? tombDragTargets(tomb, run.location)
					: dragMoves(game, run.location).map((move) => pileKey(move.location)),
			};
			startAngleLoop();
			return;
		}

		if (drag) {
			drag.dx = dx;
			drag.dy = dy;
			if (!reducedMotion()) {
				const swing = Math.max(-9, Math.min(9, (event.clientX - drag.lastX) * 0.9));
				drag.lastX = event.clientX;
				drag.angle += (swing - drag.angle) * 0.5;
			}
		}
	}

	/** The location a `data-drop` key names, in the shape the rules take. */
	function locationFromDrop(drop: string | undefined): CardLocation | null {
		if (!drop) return null;
		const [fixture, index] = drop.split(':');
		if (fixture !== 'cell' && fixture !== 'foundation' && fixture !== 'cascade') return null;
		const i = Number(index);
		if (fixture === 'cascade') {
			return { fixture, data: [i, Math.max(0, (game.tableau[i]?.length ?? 1) - 1)] };
		}
		return { fixture, data: [i] };
	}

	function dropTargetAt(x: number, y: number): CardLocation | null {
		return locationFromDrop(document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]')?.dataset.drop);
	}

	/**
	 * The legal drop nearest a release that missed every card. Each target's own box is grown by
	 * `DROP_GIVE` of its width, the closest one wins — so two columns either side of a gap resolve by
	 * which is nearer the pointer rather than by which gap the pointer happened to be over — and the
	 * nearest legal target must beat that margin, or the drop is a miss and the cards go back. Only the
	 * targets the move is legal on are weighed, so this can forgive the aim but never the rule.
	 */
	function forgivingDropAt(x: number, y: number, legal: string[]): CardLocation | null {
		if (!board || !legal.length) return null;
		let best: { location: CardLocation; distance: number } | null = null;
		for (const key of legal) {
			const el = board.querySelector<HTMLElement>(`[data-drop="${key}"]`);
			if (!el) continue;
			const rect = el.getBoundingClientRect();
			// How far outside the target's own box the release is, zero in either axis when it is inside.
			const distance = Math.hypot(
				Math.max(rect.left - x, 0, x - rect.right),
				Math.max(rect.top - y, 0, y - rect.bottom)
			);
			if (distance > rect.width * DROP_GIVE) continue;
			if (best && distance >= best.distance) continue;
			const location = locationFromDrop(key);
			if (location) best = { location, distance };
		}
		return best?.location ?? null;
	}

	function onPointerUp(event: PointerEvent) {
		window.removeEventListener('pointermove', onPointerMove);
		window.removeEventListener('pointerup', onPointerUp);
		window.removeEventListener('pointercancel', onPointerUp);

		const finished = press;
		press = null;
		stopAngleLoop();
		// A press that was refused never lifted, so there is no card to put back.
		if (!finished?.dragged || finished.refused) return;

		suppressClickUntil = Date.now() + 350;
		const from = drag?.from;
		const legal = drag?.targets ?? [];
		const hit = dropTargetAt(event.clientX, event.clientY);
		// A release on a target the move is legal on is the drop; anything else gets one forgiving pass
		// over the legal targets before the gesture is called a miss.
		const to =
			hit && legal.includes(pileKey(hit))
				? hit
				: (forgivingDropAt(event.clientX, event.clientY, legal) ?? hit);
		// where the cards sit under the pointer, captured before the drag transform clears
		const before = cardRects();
		drag = null;

		if (from && to) {
			if (tomb) {
				// An armed ability answers the drop instead of moving the cards.
				const next = tombDrop(tomb, from, to);
				if (next) {
					commit(next, before);
					return;
				}
			} else {
				const next = moveRun(game, from, to);
				if (next) {
					primaryId = shorthandCard(finished.card);
					applyFromDrag(next, before);
					return;
				}
			}
			// illegal drop: put it back and shake, so the gesture always answers — and say which rule it was
			const id = shorthandCard(finished.card);
			const reason = tomb
				? tomb.armed.length
					? refuseArmed(tomb, from, to)
					: refuseMove(tomb, from, to)
				: 'That is not a legal drop: a card needs its grave, a free pocket, an empty column, or a card one rank up in the other colour.';
			void tick().then(() => refuse(board?.querySelector<HTMLElement>(`[data-card="${id}"]`), reason));
			return;
		}

		// dropped on empty felt: snap back silently
		const id = shorthandCard(finished.card);
		void tick().then(() => shake(board?.querySelector<HTMLElement>(`[data-card="${id}"]`)));
	}

	/** The column holding the locked boss: its stacking context keeps the lean inside the column. */
	function bossColumn(cards: Card[]): boolean {
		const state = tomb;
		if (!state || !bossProtected(state)) return false;
		if (!cards.some((card) => isBoss(state, card))) return false;
		// Only the column a drag is coming from loses its stacking context, so the moving card can ride
		// over the board; every other column keeps the frozen king's lean contained to itself.
		return !cards.some((card) => dragIds.has(shorthandCard(card)));
	}

	function cardStyle(card: Card, i: number) {
		const base = `--i:${i};`;
		if (!drag || !dragIds.has(shorthandCard(card))) return base;
		return `${base}transform:translate(${drag.dx}px,${drag.dy}px) rotate(${drag.angle}deg);z-index:40;`;
	}

	function cellImageStyle(card: Card) {
		if (!drag || !dragIds.has(shorthandCard(card))) return '';
		// `animation:none` because a dragged card must follow the pointer: a float animation outranks an
		// inline transform in the cascade, so the card would drift where it stands instead.
		return `transform:translate(${drag.dx}px,${drag.dy}px) rotate(${drag.angle}deg);animation:none;z-index:40;pointer-events:none;`;
	}

	/* ---------- controls ---------- */

	/**
	 * Sound effects, off until the speaker pill says otherwise. The setting is kept in IndexedDB so it survives
	 * a reload, and written to localStorage as well, purely to seed the first paint: a database read is async,
	 * and a speaker that flips on a frame after the page opens reads as a setting the page had lost. The
	 * database wins when the two disagree, because it is the copy that outlives a cleared localStorage.
	 */
	function storedSfx(): boolean {
		try {
			return localStorage.getItem('tombcrawl.sfx') === '1';
		} catch {
			return false;
		}
	}
	function rememberSfx(on: boolean) {
		try {
			localStorage.setItem('tombcrawl.sfx', on ? '1' : '0');
		} catch {
			// A browser that forgets is still a browser that plays.
		}
		void writePreference('sfx', on);
	}
	let sfxOn = $state(storedSfx());
	$effect(() => {
		setSfxEnabled(sfxOn);
	});
	onMount(() => {
		void readPreference('sfx').then((stored) => {
			if (typeof stored !== 'boolean' || stored === sfxOn) return;
			sfxOn = stored;
			try {
				localStorage.setItem('tombcrawl.sfx', stored ? '1' : '0');
			} catch {
				// the database already has it
			}
		});
	});
	function toggleSfx() {
		sfxOn = !sfxOn;
		rememberSfx(sfxOn);
		// The tap that turns it on is the gesture, so the blip always lands.
		if (sfxOn) playSfx('arm');
	}

	/**
	 * Info boxes: the note pane a click pins beside the board. They ship on — the pane is how the tomb
	 * explains a card and how a shake says which rule it broke — and this switch turns every one of them
	 * off, leaving the browser's own title tooltip on hover, which is what the board did before the pane
	 * existed. Stored the same way as the speaker: localStorage seeds the first paint, the preferences
	 * database holds the copy that outlives it.
	 */
	function storedInfo(): boolean {
		try {
			return localStorage.getItem('tombcrawl.info') !== '0';
		} catch {
			return true;
		}
	}
	function rememberInfo(on: boolean) {
		try {
			localStorage.setItem('tombcrawl.info', on ? '1' : '0');
		} catch {
			// A browser that forgets is still a browser.
		}
		void writePreference('info', on);
	}
	let infoOn = $state(storedInfo());
	onMount(() => {
		void readPreference('info').then((stored) => {
			if (typeof stored !== 'boolean' || stored === infoOn) return;
			infoOn = stored;
			try {
				localStorage.setItem('tombcrawl.info', stored ? '1' : '0');
			} catch {
				// the database already has it
			}
		});
	});
	function toggleInfo() {
		infoOn = !infoOn;
		rememberInfo(infoOn);
		// Nothing pinned survives the switch: the pane is the thing that was turned off.
		infoNote = null;
		infoSprite = null;
		refusalNote = null;
	}

	function undoMove() {
		flushPending();
		if (tomb) {
			const previous = tombHistory.at(-1);
			if (!previous) return;
			const before = cardRects();
			tombHistory = tombHistory.slice(0, -1);
			// A move taken back is still an undo spent: the count reads the player's line, not the board's.
			undoCount += 1;
			tomb = previous;
			game = previous.game;
			// Undo gives the move back to the puzzle's count too: a move returned is a move unspent.
			if (puzzleRun) puzzleRun = { ...puzzleRun, used: Math.max(0, puzzleRun.used - 1) };
			queueSave();
			tombSelected = null;
			void tick().then(() => animateFrom(before, previous.game, null));
			return;
		}
		// the deal itself is a history entry; undoing it would empty the board
		if (PREVIOUS_ACTION_TYPE_IS_START_OF_GAME.has(game.previousAction.type)) return;
		const undone = game.undo({ toggleCursor: true });
		// A game with nothing to take back hands itself back unchanged, which is not an undo taken.
		if (undone === game) return;
		undoCount += 1;
		apply(undone);
	}

	/**
	 * Starting over throws a run away, so the two pills ask first once a move has been made. A board still
	 * on its first position has nothing to lose and goes straight through, which is what makes the pills
	 * quick at the start of a crawl and deliberate once there is a line to lose.
	 */
	function askReset(kind: 'new' | 'restart') {
		// A queued tap is a move too: settle it before counting, or a fast second tap skips the question.
		flushPending();
		const moves = tomb ? tombHistory.length : 0;
		if (!moves) {
			if (kind === 'restart') replay();
			else newDeal();
			return;
		}
		pendingReset = kind;
	}

	function takeReset() {
		const kind = pendingReset;
		pendingReset = null;
		if (kind === 'restart') replay();
		else if (kind === 'new') newDeal();
	}

	/**
	 * A blow the party cannot afford is not simply refused: double-clicking it offers the last move of
	 * the crawl behind a yes or no, and taking it spends the last hearts where the card lies.
	 */
	function askDeath(location: CardLocation) {
		if (!tomb || tomb.won) return;
		if (!attackPreview(tomb, location).fatal) return;
		pendingDeath = location;
	}

	function takeDeath() {
		const at = pendingDeath;
		pendingDeath = null;
		if (!tomb || !at) return;
		const next = attackWith(tomb, at, false, true);
		if (next) commit(next);
	}

	/*
	 * The deal. Every card in the crawl starts as a back stacked on the title mark and is flung to the square
	 * it will occupy, which is the one moment the whole board can be read at once: four party cards, eight
	 * hallways, and how deep the fog runs. It is a flourish, not a reader — the board underneath is laid out
	 * and only hidden, so the flight lands on the exact rectangles the cards will keep, and a click anywhere
	 * ends it on the spot.
	 *
	 * The cards are dealt on a running stagger rather than one at a time: the next card leaves the mark while
	 * the one before it is still in the air, which is what makes fifty-two of them read as a deal and not as a
	 * queue. A card that will be known at the end of it — a hallway's bottom card, a party aspect — turns over
	 * as it lands, with the same turn the fogger uses when it puts a back on a card, run backwards.
	 */
	/*
	 * The pace is set to the sound. `deal.ogg` runs 1.49 s, and a deal that outlasts it reads as two things
	 * happening rather than one, so the whole schedule is sized to land the last card and hand the board over
	 * as the shuffle finishes: 45 card-slots of stagger, six row gaps and one flight come to about 1.43 s.
	 */
	/** Card to card inside a row: one hallway's cards follow each other into the air. */
	const DEAL_STAGGER_MS = 16;
	/**
	 * Row to row: a beat after the last card of a row has been dealt before the next row starts. Short enough that
	 * the rows still overlap in the air (a row's last card is barely off the mark when the next row opens), long
	 * enough that the rows are read as rows instead of one continuous diagonal stream of cards.
	 */
	const DEAL_ROW_GAP_MS = 64;
	const DEAL_FLIGHT_MS = 330;
	const DEAL_TURN_MS = 120;
	/** The beat between the last card landing and the layer dissolving: just enough to see the board arrive. */
	const DEAL_HANDOVER_MS = 60;
	/**
	 * Where in the flight a readable card starts to turn. Placed by the distance still to go rather than by clock
	 * time: the flight speeds up through its middle, so a turn timed at the halfway mark finds the card almost
	 * home already — at 0.6 it was 97% of the way in and read as a flip after landing. Measured at 0.2, the turn
	 * covers the last few percent of the mark to nine tenths of the trip and the face appears around three
	 * quarters of the way, so the card is plainly in the air while it turns.
	 */
	const DEAL_TURN_AT = 0.2;
	let dealing = $state(false);
	/** Bumped by every end and every start, so an awaited deal knows it has been superseded. */
	let dealRun = 0;
	let dealLayer: HTMLDivElement | null = null;
	let dealAnimations: Animation[] = [];
	let dealTimers: number[] = [];

	/** Ends the deal wherever it stands: every card snaps to the square it was flying to. */
	function endDeal() {
		// a deal that is still waiting on the deck sees this and gives up instead of starting over the top
		dealRun++;
		for (const timer of dealTimers) clearTimeout(timer);
		dealTimers = [];
		for (const animation of dealAnimations) animation.cancel();
		dealAnimations = [];
		dealLayer?.remove();
		dealLayer = null;
		dealing = false;
	}

	/**
	 * Hands the board over. The dealt cards are the same pictures the board's own cards are about to show, so
	 * the layer is not taken away but dissolved over the top of them: the labels, the chip and the boss-suit
	 * stains come up underneath while the flights still cover them, and what the player sees is the deal
	 * settling rather than a second board being switched on.
	 */
	function settleDeal() {
		const layer = dealLayer;
		if (!layer) {
			endDeal();
			return;
		}
		for (const timer of dealTimers) clearTimeout(timer);
		dealTimers = [];
		// the board is allowed to draw a frame before the layer goes translucent over it
		dealing = false;
		layer.style.pointerEvents = 'none';
		layer.removeEventListener('pointerdown', endDeal);
		for (const el of document.querySelectorAll<HTMLElement>(
			'.board .slot .kind, .board .slot .sash, .board .cells .chip'
		)) {
			el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' });
		}
		const fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: 'ease-out' });
		fade.finished.then(
			() => dealLayer === layer && endDeal(),
			() => undefined // a cancelled fade was a dismissal, which has already cleared the layer
		);
	}

	async function startDeal() {
		endDeal();
		if (!board || !tomb) return;
		if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
		const run = dealRun;
		// the table is covered while the deck decodes, so the wait shows an empty board rather than a laid-out
		// one that then hides itself
		dealing = true;
		await (deckReady ?? warmCardImages());
		if (run !== dealRun) return;
		// the logo itself, not the button it sits in: the title card is a grid cell as wide as the header,
		// so measuring it would start every card from the middle of the page
		const mark =
			document.querySelector<HTMLElement>('.titlecard .titlemark svg') ??
			document.querySelector<HTMLElement>('.titlecard svg') ??
			document.querySelector<HTMLElement>('.titlecard .titlemark') ??
			document.querySelector<HTMLElement>('.titlecard');
		if (!mark) return endDeal();
		const origin = mark.getBoundingClientRect();
		const fogged = new Set(tomb.hidden);
		// measured before the board is hidden, on the rects the cards will actually keep
		const measured = [...board.querySelectorAll<HTMLElement>('[data-card]')]
			.map((el) => {
				const rect = visualRect(el);
				/*
				 * Dealt at the size the tableau lays a card out, not the size it happens to be drawn at: the boss
				 * king wears a 10% upsize, and a blow-up that only one card in the deck has would fly larger than
				 * the rest and settle back down as it lands. The layout box ignores the transform; the centre of
				 * the drawn rect keeps the card landing where the board will hold it.
				 */
				const width = el.offsetWidth || rect.width;
				const height = el.offsetHeight || rect.height;
				return {
					id: el.dataset.card ?? '',
					rect: {
						left: rect.left + (rect.width - width) / 2,
						top: rect.top + (rect.height - height) / 2,
						width,
						height,
					},
				};
			})
			.filter((spot) => spot.id && spot.rect.width > 0)
			.sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);
		if (!measured.length) return endDeal();
		/*
		 * Dealt across rows, not down columns. A row of the layout is not a row of the screen: the pockets,
		 * the party and each hallway open at their own height, so the cards are banded by their top first —
		 * anything within a third of a card's height of the band's first card belongs to that band — and read
		 * left to right inside it. A fan is dealt along the hallway rather than one hallway at a time, and the
		 * deal sweeps the table the way the eye reads it.
		 */
		/*
		 * How far apart two cards can sit in height and still be the same row. It is read off the board rather than
		 * fixed in pixels: the step from one rank of a fan to the next is the smallest gap between two cards that
		 * share a left, and a row may never be wider than a bit more than half of it — otherwise a wide screen
		 * folds two ranks of every hallway into one row and the deal stops reading as rows at all.
		 */
		const topsByLeft = new Map<number, number[]>();
		for (const spot of measured) {
			const key = Math.round(spot.rect.left);
			const tops = topsByLeft.get(key);
			if (tops) tops.push(spot.rect.top);
			else topsByLeft.set(key, [spot.rect.top]);
		}
		let fanStep = Number.POSITIVE_INFINITY;
		for (const tops of topsByLeft.values()) {
			tops.sort((a, b) => a - b);
			for (let i = 1; i < tops.length; i++) {
				const gap = tops[i] - tops[i - 1];
				if (gap > 1 && gap < fanStep) fanStep = gap;
			}
		}
		const bandTolerance = Number.isFinite(fanStep) ? fanStep * 0.6 : measured[0].rect.width * 0.35;
		const banded: { spot: (typeof measured)[number]; band: number }[] = [];
		let band = Number.NEGATIVE_INFINITY;
		for (const spot of measured) {
			if (spot.rect.top - band > bandTolerance) band = spot.rect.top;
			banded.push({ spot, band });
		}
		banded.sort((a, b) => a.band - b.band || a.spot.rect.left - b.spot.rect.left);
		const spots = banded.map((entry) => entry.spot);
		/*
		 * Rows are dealt one at a time: the cards of a row follow each other by the card stagger, and the next row
		 * only opens once the last card of this one is on its way, plus the gap. The delay is therefore not a card
		 * count but a time per row, which is what keeps the rows separate even though they are all in the air at once.
		 */
		const rowDelays: number[] = [];
		let clock = 0;
		for (let start = 0; start < banded.length; ) {
			let end = start;
			while (end + 1 < banded.length && banded[end + 1].band === banded[start].band) end++;
			for (let index = start; index <= end; index++) rowDelays[index] = clock + (index - start) * DEAL_STAGGER_MS;
			clock += (end - start) * DEAL_STAGGER_MS + DEAL_ROW_GAP_MS;
			start = end + 1;
		}

		const layer = document.createElement('div');
		layer.className = 'deal';
		layer.addEventListener('pointerdown', endDeal);
		const middle = [origin.left + origin.width / 2, origin.top + origin.height / 2];
		const started = performance.now();
		// the shuffle and the fling, once per deal, on the frame the first card leaves the mark
		playSfx('deal');
		spots.forEach((spot, index) => {
			const item = document.createElement('div');
			item.className = 'deal-card';
			item.style.left = `${spot.rect.left}px`;
			item.style.top = `${spot.rect.top}px`;
			item.style.width = `${spot.rect.width}px`;
			item.style.height = `${spot.rect.height}px`;
			const picture = document.createElement('img');
			picture.src = `${BASE}images/back.svg`;
			picture.alt = '';
			picture.draggable = false;
			item.appendChild(picture);
			layer.appendChild(item);

			const dx = middle[0] - (spot.rect.left + spot.rect.width / 2);
			const dy = middle[1] - (spot.rect.top + spot.rect.height / 2);
			const delay = rowDelays[index];
			dealAnimations.push(
				item.animate(
					[
						// no scaling anywhere: a card leaves the mark at the size it will be played at, so the
						// flight is a move and not a grow
						{ transform: `translate(${dx}px, ${dy}px) rotate(-9deg)`, opacity: 0.3 },
						{
							transform: `translate(${dx * 0.45}px, ${dy * 0.32}px) rotate(5deg)`,
							opacity: 1,
							offset: 0.45,
						},
						{ transform: 'none', opacity: 1 },
					],
					// a steadier curve than the drag flights use: those snap to a slot the player is aiming at, while
					// a dealt card has to stay in the air long enough to be seen turning over on the way
					{ duration: DEAL_FLIGHT_MS, delay, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' }
				)
			);

			/*
			 * A card that will be readable when the dust settles turns over on the way in, not after it has
			 * landed: the turn starts around the last three fifths of the flight and is finished before the
			 * card settles, so it arrives face-up rather than sitting still and then flipping. The turn is
			 * scaled on the picture inside the flying card, because the card itself is already using its own
			 * transform for the flight and a second transform animation there would fight it.
			 */
			const face = `${BASE}images/${spot.id[0]}${spot.id[1].toLowerCase()}.png`;
			if (!fogged.has(spot.id)) {
				dealTimers.push(
					window.setTimeout(() => {
						dealAnimations.push(
							picture.animate(
								[
									{ transform: 'none' },
									{ transform: 'scaleX(0.04)', offset: 0.5 },
									{ transform: 'none' },
								],
								{ duration: DEAL_TURN_MS, easing: 'ease-in-out' }
							)
						);
						// the face is swapped at the edge-on frame, where a card would show neither side
						dealTimers.push(window.setTimeout(() => (picture.src = face), DEAL_TURN_MS / 2));
					}, delay + DEAL_FLIGHT_MS * DEAL_TURN_AT)
				);
			}
		});

		dealLayer = layer;
		document.body.appendChild(layer);
		dealing = true;
		// the last card's flight, its turn, and a beat to look at the board before it is handed over
		const total = performance.now() - started + rowDelays[rowDelays.length - 1] + DEAL_FLIGHT_MS + DEAL_HANDOVER_MS;
		dealTimers.push(window.setTimeout(settleDeal, total));
	}

			function newDeal() {
		clearClickMemory();
		puzzleRun = null;
		resetSolveCard();
		forgetSavedCrawl();
		pendingDeath = null;
		pendingExit = false;
		// A mend still in the air belongs to the crawl being left behind.
		endMendFlight();
		healingIds = [];
		const requested = Number.parseInt(seedInput, 10);
		const valid = Number.isFinite(requested) && requested >= 1 && requested <= 32000;
		// A boardstring is a position rather than a deal: pasting one sets the crawl down on a board
		// somebody already reached, which is how a debug state or a hand-played line is continued.
		const pasted = variant === 'tomb' ? decodeBoard(seedInput) : null;
		seedInput = '';
		if (variant === 'tomb') {
			// New crawl clears the solver reading even when the same deal comes back: the player has
			// started again, and the bar should start again with them.
			clearProbe();
			tombHistory = [];
			tombSelected = null;
			tombLast = null;
			if (pasted) {
				// Nobody dealt this board, so no square on the sheet is its own.
				tomb = pasted;
				dealLayout = '';
				dealParty = '';
				game = pasted.game;
				return;
			}
			tomb = createTombState(valid ? requested : newCrawlSeed(), FREE_CELL_COUNT[difficulty]);
			// A new deal leaves the sheet alone: a random seed is nobody's corpus square, and a typed one is
			// only a square if the corpus actually holds that deal. The party is the deal's own either way,
			// so a win is keyed by the cards it was dealt rather than the ones left after the converts.
			dealLayout = layoutForSeed(tomb.seed);
			dealParty = loadoutOf(tomb);
			game = tomb.game;
			void tick().then(() => startDeal());
			return;
		}
		apply(deal(valid ? requested : undefined));
	}

	/**
	 * A restart deals the same tomb, fog included, and every card flies back to the square it started on. A
	 * card that had been dug out leaves as a face and has a back to put on again, so it turns over in the air
	 * with the fogger's own animation (`turningDelays`): held off until the flight has started, and staggered
	 * by hallway so the cover reads as a wave. A card that was already face down keeps its back and never
	 * turns, and a card that goes back face down where it stood still turns, because the deal put its back on.
	 */
	function refogOnRestart(state: TombState, wasHidden: Set<string>) {
		if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
		const fogging = new Set(state.hidden);
		const delays: Record<string, number> = {};
		for (const card of state.game.cards) {
			if (card.location.fixture !== 'cascade') continue;
			const id = shorthandCard(card);
			if (!fogging.has(id) || wasHidden.has(id)) continue;
			delays[id] = REFOG_DELAY_MS + card.location.data[0] * REFOG_STAGGER_MS;
		}
		if (!Object.keys(delays).length) return;
		turningDelays = { ...turningDelays, ...delays };
		const life = FLIP_MS + Math.max(...Object.values(delays));
		setTimeout(() => {
			// By delay rather than by key: a move made while these are still turning re-fogs a card with
			// the fogger's own turn, and that later one must not be cut short by this timer.
			turningDelays = Object.fromEntries(Object.entries(turningDelays).filter(([id, ms]) => delays[id] !== ms));
		}, life);
	}

			function replay() {
		flushPending();
		// A puzzle restarts from its own boardstring with a fresh clock; its seed is only a label.
		if (puzzleRun) {
			restartPuzzle();
			return;
		}
		forgetSavedCrawl();
		pendingDeath = null;
		pendingExit = false;
		endMendFlight();
		healingIds = [];
		if (tomb) {
			// Measured before the deal is put back, so every card has somewhere to fly home from.
			const before = cardRects();
			// Which cards were still in the fog: those are the ones that fly home wearing a back already.
			const wasHidden = new Set(tomb.hidden);
			tombHistory = [];
			tombSelected = null;
			// The same deal again, so the square it belongs to is unchanged.
							tomb = createTombState(tomb.seed, FREE_CELL_COUNT[difficulty], tomb.depthsOrder ?? undefined);
			dealParty = loadoutOf(tomb);
			game = tomb.game;
			const redealt = game;
			refogOnRestart(tomb, wasHidden);
			void tick().then(() => animateFrom(before, redealt, null));
			return;
		}
		apply(deal(seed));
	}

	function key(location: CardLocation) {
		return `${location.fixture}:${location.data.join('-')}`;
	}

	function img(card: Card) {
		const short = shorthandCard(card);
		return `${BASE}images/${short[0]}${short[1].toLowerCase()}.png`;
	}

	/** Warm every picture once, so a flip never waits on a fetch or a decode. */
	/**
	 * The deck's pictures, decoded once per page. `decode()` is the real gate and not a guess at a loading
	 * time: it resolves when the browser has the bitmap ready to paint, which is the thing a dealt card needs
	 * — downloading the bytes is not enough, and a card whose face is still being decoded lands blank while
	 * its flight goes on. The wait is capped so a picture that never decodes cannot hold the board hostage.
	 */
	let deckReady: Promise<void> | null = null;
	const DECK_WAIT_CAP_MS = 3000;

	function warmCardImages(): Promise<void> {
		if (deckReady) return deckReady;
		const decoded = CARD_IMAGES.map((name) => {
			const image = new Image();
			// the back is its own drawing rather than a face, and it is a vector: warm the file the board
			// actually asks for, or the deal's first frame is a broken picture waiting on a 404
			image.src = name === 'back' ? `${BASE}images/back.svg` : `${BASE}images/${name}.png`;
			return image.decode?.().catch(() => undefined) ?? Promise.resolve();
		});
		const cap = new Promise<void>((resolve) => {
			window.setTimeout(resolve, DECK_WAIT_CAP_MS);
		});
		deckReady = Promise.race([Promise.all(decoded).then(() => undefined), cap]);
		return deckReady;
	}

	onMount(warmCardImages);
	// the opening deal: the board is already laid out under the flight, so this only has to look at it
	onMount(() => {
		void tick().then(() => startDeal());
		return endDeal;
	});
	onMount(() => {
		const mq = window.matchMedia?.('(pointer: coarse)');
		if (!mq) return;
		const sync = () => (coarsePointer = mq.matches);
		sync();
		mq.addEventListener('change', sync);
		return () => mq.removeEventListener('change', sync);
	});

	/**
	 * Every card on one foundation, bottom to top. Rendering only the top card meant the pile was
	 * unmounted as soon as the next card left, so the foundation sat empty while that card flew
	 * and the arriving card had no card to land on.
	 */
	function foundationStack(index: number): Card[] {
		return game.cards
			.filter((card) => card.location.fixture === 'foundation' && card.location.data[0] === index)
			.sort((a, b) => getRankForCompare(a.rank) - getRankForCompare(b.rank));
	}

	const selected = $derived(
		tomb
			? new Set(tombSelected ? [key(tombSelected)] : [])
			: new Set(game.selection?.cards.map((card) => key(card.location)) ?? [])
	);
</script>

{#snippet swords()}
	<svg viewBox="0 0 24 24" aria-hidden="true">
		<g transform="rotate(45 12 12)">
			<path d="M12 1.6 14.1 5.2V13h-4.2V5.2z" fill="#e9f1f6" stroke="#3d4a55" stroke-width="0.55" />
			<rect x="8.2" y="13" width="7.6" height="1.9" rx="0.95" fill="#f4c96b" />
			<rect x="10.9" y="14.9" width="2.2" height="4.2" fill="#e5926f" />
			<circle cx="12" cy="20.4" r="1.4" fill="#f4c96b" />
		</g>
		<g transform="rotate(-45 12 12)">
			<path d="M12 1.6 14.1 5.2V13h-4.2V5.2z" fill="#e9f1f6" stroke="#3d4a55" stroke-width="0.55" />
			<rect x="8.2" y="13" width="7.6" height="1.9" rx="0.95" fill="#f4c96b" />
			<rect x="10.9" y="14.9" width="2.2" height="4.2" fill="#e5926f" />
			<circle cx="12" cy="20.4" r="1.4" fill="#f4c96b" />
		</g>
	</svg>
{/snippet}

{#snippet skull()}
	<!-- The bill, not the blow: this kill costs more hearts than the track holds. -->
	<img class="skull" src={`${BASE}images/skull.png`} alt="" draggable="false" />
{/snippet}

{#snippet bolt()}
	<!-- The archer's mark: the same kill, told as a shot down a lane instead of a swing. -->
	<img class="bolt" src={`${BASE}images/range-arrow.png`} alt="" draggable="false" />
{/snippet}

<div
	class="board"
	class:tomb={!!tomb}
	class:dealing
	bind:this={board}
	role="application"
	aria-label="Inventory board"
	onpointerdown={onBoardPointerDown}
>
	<!--
		The deck's faces, painted once and kept. A flip mounts its face image mid-animation, and a
		face whose bitmap is not already live in the document paints a frame late — the first-flip
		blink. The strip is laid out but never visible, so every face decodes on page load and stays
		decoded; display:none would skip the decode entirely.
	-->
	<div class="deck-preload" aria-hidden="true">
		{#each CARD_IMAGES as name (name)}
			<img
				src={name === 'back' ? `${BASE}images/back.svg` : `${BASE}images/${name}.png`}
				alt=""
				draggable="false"
			/>
		{/each}
	</div>
	<!--
		Boss and minion cards are tinted with a colour matrix applied to their own face image, not with
		a translucent layer stacked over the card. Both define the same blend the old overlay drew
		(alpha x purple), so the artwork carries the stain through flips, leans and any motion to come.
	-->
	<svg class="tints" aria-hidden="true" focusable="false">
		<defs>
			<filter id="tombMinion" color-interpolation-filters="sRGB">
				<feColorMatrix
					type="matrix"
					values="0.78 0 0 0 0.1035 0 0.78 0 0 0.0414 0 0 0.78 0 0.1639 0 0 0 1 0"
				/>
			</filter>
			<filter id="tombBoss" color-interpolation-filters="sRGB">
				<feColorMatrix
					type="matrix"
					values="0.58 0 0 0 0.2471 0 0.58 0 0 0.0988 0 0 0.58 0 0.42 0 0 0 1 0"
				/>
			</filter>
					</defs>
	</svg>

	<header class="top" class:tomb={!!tomb}>
		{#if tomb}
			<div class="titleblock">
				<button
					type="button"
					class="titlecard"
					onclick={openLayout}
					title="Choose a Hero: every arrangement the four roles can make, how far you have got with it, and the pinned puzzles"
					aria-label="Tabletop Tombcrawl — choose a crawl"
				>
					<span class="titlemark">{@html titleMark}</span>
				</button>
				<!--
					The menu and the rules sit under the name they belong to, in the footer's own pill rather than a
					second kind of button. Menu is the sheet's own way in, for a player who has not found the name.
				-->
				<div class="titlepills">
					<button
						type="button"
						class="btn rules"
						onclick={openLayout}
						title="Choose a Hero: every arrangement the four roles can make, how far you have got with it, and the pinned puzzles"
					>
						Menu
					</button>
					<a class="btn rules" href={RULES_URL} target="_blank" rel="noopener noreferrer" title="The printed rules, as a PDF">
						Rules
					</a>
				</div>
				<!--
					A finger has no hover to ask a card what it is with, so the note the pointer would have shown is
					pinned where the shape has room for it: in the air left of a wide field, and over the wordmark
					in every narrower one — the corner the logo and the Rules pill leave free on a phone. An empty
					press on the felt takes it away.
				-->
				{#if infoNote && infoOn}
					<!-- Keyed so a second card's note is re-measured rather than keeping the first one's size. -->
					{#key infoNote}
						<div class="infopane" role="status" use:fitNote>
							<span class="note-text">{infoNote}</span>
							{#if infoSprite}
								<img
									class="note-sprite"
									src={`${BASE}images/${infoSprite}.png`}
									alt=""
									draggable="false"
								/>
							{/if}
						</div>
					{/key}
				{/if}
			</div>
		{/if}

		<div class="foundations" class:tomb={!!tomb}>
			{#each game.foundations as card, i}
				{@const location = { fixture: 'foundation' as const, data: [i] }}
				{@const stack = foundationStack(i)}
				<!-- Foundations are indexed in suit order, so an empty grave still knows which suit it will hold. -->
				{@const suit = card?.suit ?? SuitList[i]}
				<!-- thirteen cards is every rank of the suit: the pile has no gaps and nothing can follow -->
				{@const full = stack.length === 13}
				<!--
					An empty grave waits on its ace, and that ace lifts the level exactly as a pile's next rank
					does, so the mark cannot hang on a card being there — it rides the slot, which is what lets a
					blank stone glow as clearly as a full pile. The completing card need not be out in the open
					either: an Elf's Perception slays or digs a card under number cover, so the grave that card would
					lift has to light while it is still buried, or the one party that can take it is the one party
					told nothing about it. A full pile has nothing left to bring home.
				-->
				{@const lifts = !full && levelUp.has(suit)}
				<!--
					The ranks this pile has passed over because the party holds them: a drafted card never comes
					home, so the grave builds above it, and the pile is further along than its face says. An empty
					grave reads the same way, so a held ace lifts a blank pile's first card to the two.
				-->
				{@const skips = tomb && !full ? phantomRank(tomb, suit) - foundationTopRank(tomb, suit) : 0}
				<button
					class="slot"
					class:empty={!stack.length}
					class:levelup={lifts}
					class:full
					data-drop={`foundation:${i}`}
					title={[
						full ? 'This grave is full: every rank of this suit is home' : null,
						!full && lifts ? 'A card home here takes you to the next level' : null,
						!full && skips
							? `${skips === 1 ? 'The next rank is' : `The next ${skips} ranks are`} held by the party, so this grave builds above ${skips === 1 ? 'it' : 'them'}`
							: null,
					]
						.filter(Boolean)
						.join('. ') || undefined}
					aria-label={`grave ${i + 1}${card ? `, ${card.rank} of ${card.suit}` : `, empty ${suit} grave`}${
						full ? ', full' : lifts ? ', the next card here levels you up' : ''
					}${skips ? `, skipping ${skips} rank${skips === 1 ? '' : 's'} the party holds` : ''}`}
					onclick={() => tap(location)}
				>
					{#if stack.length}
						<!--
							The boss suit's grave is turned: at a table the slain monsters are laid sideways so the boss suit
							can be read off the graveyard, and the app lays every card that comes home to that pile the same
							way. The boss itself is the exception. Laid upright on top of its own pile, its K stays in the
							corner the way the other three graves keep theirs — a king peeking out from under the back — and
							because it is the king it is always the last card in, so the turn ends with the pile.
							Purely a reading of the pile — no rule looks at which way a card lies.
						-->
						{@const turned = !!tomb?.bossSuit && suit === tomb.bossSuit}
						<!-- the boss is the king, so it heads the pile whenever it is in it at all -->
						{@const top = stack[stack.length - 1]}
						{@const bossHome = turned && !!tomb && !!top && isBoss(tomb, top)}
						{@const lies = turned && !bossHome}
						{#each stack as stacked (shorthandCard(stacked))}
							<img
								class:turned={lies}
								src={img(stacked)}
								alt=""
								draggable="false"
								data-card={shorthandCard(stacked)}
							/>
						{/each}
						{#if full}
							<!-- the back that says the pile is done leans the same way it always has, sideways too -->
							<img class:turned={lies} class="grave-back" src={`${BASE}images/back.svg`} alt="" draggable="false" />
						{/if}
					{:else}
						<img class="blank" src={`${BASE}images/blank.png`} alt="" draggable="false" />
						<!--
							The suit the grave is waiting for, engraved on the blank. The piles are indexed by suit, so
							the position alone used to say which was which — but the chevrons for the ranks the party holds
							read as a climb with no way to tell what was climbing when there was no card face to name it.
						-->
						{#if tomb}
							<span class="grave-suit" data-suit={suit} aria-hidden="true">{SUIT_GLYPH[suit]}</span>
						{/if}
					{/if}
					<!--
						Chevrons, not the level-up arrow: this grave is not about to lift you a level, it has climbed
						past ranks the party is holding. One chevron more than the ranks skipped, so the mark counts
						the landing it opens: two chevrons is one skipped rank, three is two, up to the five a party
						can hold of one suit's low end. Drawn on the slot rather than on the card, so no boss-suit wash
						can tint it, the way the hazard marks sit over the face and not in it.
					-->
					{#if skips}
						{@const rungs = skips + 1}
						<!-- one rung is 7.6 tall in the drawing's own units, with 2.8 of air below the lowest -->
						{@const height = 7.6 * rungs + 2.8}
						<span class="phantoms" style={`aspect-ratio: 14 / ${height}`} aria-hidden="true">
							<svg
								viewBox={`0 0 14 ${height}`}
								fill="none"
								stroke="#7cc0ff"
								stroke-width="2.1"
								stroke-linecap="round"
								stroke-linejoin="round"
							>
								{#each Array.from({ length: rungs }, (_, row) => 7.6 * (rungs - row)) as y}
									<path d={`M2 ${y} 7 ${y - 5} 12 ${y}`} />
								{/each}
							</svg>
						</span>
					{/if}
				</button>
			{/each}
		</div>

		<span class="gravesplit" aria-hidden="true"></span>

		<div class="cells" class:tomb={!!tomb} style={`--cell-count:${game.cells.length}`}>
			{#each game.cells as card, i}
				{@const location = { fixture: 'cell' as const, data: [i] }}
				{@const entry = tomb ? draftAt(tomb, i) : undefined}
				{@const bandit = !!tomb && lockedCell(tomb, i) && !dealLock(tomb, i)}
				{@const opening = !!tomb && dealLock(tomb, i)}
				{@const shut = !!tomb && (bandit || opening || stoneCell(tomb, i))}
				{@const live = tomb && entry ? draftAbility(tomb, entry) : undefined}
				{@const pending = tomb?.itemWindow && tomb.itemWindow.cell === i ? tomb.itemWindow : undefined}
				{@const stack = tomb ? cellCards(tomb, i) : card ? [card] : []}
				{@const down = tomb ? Math.min(stack.length, tomb.wounded[i]) : 0}
				{@const wounded = down > 0 ? stack[down - 1] : null}
										{@const slaying = !!slayAt && key(slayAt) === key(location)}
						{@const passiveSlay = slayableIds.has(key(location))}
						<!-- Every face-up pocket goes down when the track cannot pay, so each one wears the skull. -->
						{@const doomed = fatalAim && !wounded && stack.length > 0}
				<button
					class="slot"
					class:selected={!!card && selected.has(key(location))}
					class:aimed={!!card && !!tomb?.armed.some((arm) => arm.first === shorthandCard(card))}
					class:draft={!!entry}
					class:pending={!!pending}
					// Red is for a spent item still sitting in its slot: an empty slot is the restock window's
					// gold, and once that window closes the chip stepping down says the item is gone.
					class:exhausted={!!tomb && tomb.exhausted[i] && !!entry}
								class:stacked={stack.length > 1}
					class:shut={shut}
					class:wounded={!!wounded}
					// The stain marks what a blow can reach: it follows a boss-suit card into a free cell as well as
					// down its column. A hero slot is none of that — it cannot be slain, and the chip is the only
					// thing that can spend it — so the party wears no shade at all, the boss king's included. A
					// lavender aspect said "this one pays the tomb" about a card that never can.
					class:boss={!entry && !!card && !!tomb && isBoss(tomb, card)}
					class:aura={!entry && !!card && !!tomb && carriesPower(tomb, card) && !isBoss(tomb, card) && !down}
					class:armed={!!tomb?.armed.some((arm) => arm.cell === i)}
					class:locked={!!card && !!tomb && isBoss(tomb, card) && bossProtected(tomb)}
					// The Thief's open lock: the deal's locked pocket is a button while the stash is on offer.
					class:pickpocket={!!tomb && dealLock(tomb, i) && pickpocketCacheable(tomb)}
					// The pocket the Burn Counter is wedged against: its ribbon has to keep clear of the token.
					class:beside-chip={!!tomb && chipAt > 0 && i === chipAt - 1}
					class:locking={!!preview?.locks.includes(i)}
					class:need={!!preview?.need.includes(i)}
					class:empty={!card}
					data-drop={`cell:${i}`}
					data-card={card ? shorthandCard(card) : undefined}
					data-role={entry ? entry.role : undefined}
					data-sprite={card && tomb ? cardSprite(tomb, card, down > 0) : opening ? 'party/ration' : undefined}
					title={opening
							? `Ration slot — the fifth slot, and the only one with no card. It opens shut: nothing can move in until the burn tracker burns it, and that burn opens the pocket and mends a wound.${tomb && pickpocketCacheable(tomb) ? '\nOr the Thief claims it first: click to arm the stash, then click an exposed card, hallway or pocket. No king goes in. It becomes a second flask of its own suit.' : ''}`
							: bandit
							? `Locked pocket — a bandit shoved this card into the pocket to its right and shut the slot. Nothing can move in, and the tracker still spends it for a mend.`
							: shut
						// Constitution is off, so the pocket is shut for as long as he is face down. A card in it is still a
						// heart and still plays out; nothing new moves in until the wound heals.
						? `Locked pocket — Constitution is off while the Dwarf is face down.${
								card ? ' The card in it still plays out, but nothing can move into the pocket.' : ''
							}`
						: wounded
							? `Wounded ${wounded.rank} of ${wounded.suit} — face down. ${
									tomb && woundedCanGoHome(tomb)
										? 'Mend it face up, or slay it straight to its grave, before you can use it.'
										: 'Mend it face up before you can use it.'
								}${tomb ? `\n${goldNote(tomb, wounded)}` : ''}`
						: entry
							? `${(live ?? entry).name} — ${ROLE_LABEL[entry.role]}.\n${(live ?? entry).text}${
									tomb?.armed.some((arm) => arm.cell === i) ? '\nClick to disarm.' : ''
								}`
							: undefined}
					aria-label={`pocket ${i + 1}${card ? `, ${card.rank} of ${card.suit}` : ', empty'}${entry ? `, ${ROLE_WORD[entry.role]}: ${(live ?? entry).name}` : ''}${shut ? (tomb && dealLock(tomb, i) ? ', the ration slot, locked' : ', locked') : ''}`}
					onclick={(event) => (card ? tapCard(event, card) : emptyCellClick(event, location))}
					// The ration slot has no card to answer for it, so the press that pins a card's note pins the
					// slot's own: its title is what says how the pocket opens.
					onpointerdown={(event) => (card ? onCardPointerDown(event, card) : opening && showInfo(event))}
					onpointerenter={() => {
						if (tomb) tombHover = card ? location : null;
					}}
					onpointerleave={() => {
						tombHover = null;
					}}
				>
					{#if shut}
						<!--
							The shut pocket's granite and padlock, on their own layer so they can fade: burning a
							shut slot turns it into a plain pocket, and the slab should lift off the face rather than
							blink out. It is the first child, and every image in a slot is positioned after it, so a
							card left shut in a pocket still reads on top of its granite.
						-->
						<span
							class="lock-wash"
							out:fade={{ duration: reducedMotion() ? 0 : 260, easing: cubicOut }}
							aria-hidden="true"
						></span>
					{/if}
					{#if stack.length}
						{#each stack as stacked, depth (shorthandCard(stacked))}
							{@const faceDown = depth < down || pendingHealIds.includes(shorthandCard(stacked))}
							{@const deeper = depth < stack.length - 1}
							{@const turning = faceDown && woundingIds.includes(shorthandCard(stacked))}
							{@const mending = !faceDown && healingIds.includes(shorthandCard(stacked))}
							{#if turning}
								<span class="held flip down" class:deep={deeper} style={cellImageStyle(stacked)}>
									<img class="flip-front" src={img(stacked)} alt="" draggable="false" />
									<img class="flip-back" src={`${BASE}images/back.svg`} alt="" draggable="false" />
								</span>
							{:else if mending}
								<span class="held flip up" class:deep={deeper} style={cellImageStyle(stacked)}>
									<img class="flip-front" src={img(stacked)} alt="" draggable="false" />
									<img class="flip-back" src={`${BASE}images/back.svg`} alt="" draggable="false" />
								</span>
							{:else}
								<img
									class="held"
									class:poked={faceDown}
									class:deep={deeper}
									class:wound-next={woundPreview.has(shorthandCard(stacked))} class:heal-next={healNext.has(shorthandCard(stacked))}
									src={faceDown ? `${BASE}images/back.svg` : img(stacked)}
									alt=""
									draggable="false"
									style={cellImageStyle(stacked)}
								/>
								{#if faceDown}
									<img class="held peek" class:deep={deeper} src={img(stacked)} alt="" draggable="false" />
								{/if}
							{/if}
							<!-- The hazard mark hangs on the card it is aimed at, not on the pocket: in a
							     PISORF stack only the card the power would take wears the bang, the way the
							     red wound preview already lights one card at a time. It stays mounted so it
							     can fade in and out the way the swords do. -->
							<span
								class="afflict held"
								class:deep={deeper}
								class:on={afflictionIds.has(shorthandCard(stacked))}
								aria-hidden="true">!</span
							>
						{/each}
					{:else}
						<img class="blank" src={`${BASE}images/blank.png`} alt="" draggable="false" />
						{#if pending}
							<!-- Which card would make an item here: the suit the slot lost, or the fan of four for a Thief's
							     Pickpocket. A pocket he emptied into the crypt keeps the same fan with the suit that left
							     hidden, so the reminder reads as three suits rather than being redrawn short. -->
							{#if pending.takes === 'same'}
								<span class="pips" aria-hidden="true">
									<span>{SUIT_GLYPH[pending.suit]}</span>
								</span>
							{:else}
								<span class="pips any" aria-hidden="true">
									{#each SUITS as suit (suit)}
										<span class:barred={pending.takes === 'other' && suit === pending.suit}
											>{SUIT_GLYPH[suit]}</span
										>
									{/each}
								</span>
															{/if}
							{/if}
						{/if}
						{#if tomb && dealLock(tomb, i) && pickpocketCacheable(tomb)}
							<!-- The stash reminder: what each suit becomes, listed down the line from hearts. -->
							<span class="pp-cycle" aria-hidden="true">
								{#each PICKPOCKET_CYCLE as suit (suit)}
									<span>{SUIT_GLYPH[suit]} {abilityFor('consumable', suit).name} {SUIT_GLYPH[suit]}</span>
								{/each}
							</span>
						{/if}
						{#if doomed}
						<!-- The bill, drawn on the pocket it would take rather than over the whole track. -->
						<span class="doom" aria-hidden="true">{@render skull()}</span>
					{/if}
					<span
						class="slay"
						class:on={slaying || passiveSlay}
						class:ranged={slaying && shotAt(tomb, location)}
						aria-hidden="true"
					>
						{#if slaying && shotAt(tomb, location)}{@render bolt()}{:else}{@render swords()}{/if}
					</span>
					{#if opening && !entry && !(tomb && pickpocketCacheable(tomb))}
						<!--
							The ration's banner: the deal's shut pocket is the one slot with no card, so it has no
							name to tie a ribbon round. It wears the party's band anyway, in the shut pocket's own
							granite and with no pips — there is no suit in it — laid over the padlock, so the slot
							still says which one it is.
						-->
						<span
							class="sash"
							out:scale={{ start: 0.55, opacity: 0, duration: reducedMotion() ? 0 : 260, easing: cubicOut }}
						>
							<span class="role ration" aria-hidden="true">RATION</span>
						</span>
					{/if}
					{#if entry}
						<!--
							A spent aspect leaves the way it arrived, in reverse: the label fades and the ribbon
							shrinks back into the face it was tied round, so a conversion reads as the party's card
							being taken rather than a name blinking off. Only the label fades on its own; a ribbon
							that merely dimmed would still be lying across the card.
						-->
						<span class="kind" out:fade={{ duration: reducedMotion() ? 0 : 200, easing: cubicOut }}>
							{ROLE_WORD[entry.role]}
						</span>
						<!--
							The party's name is a ribbon tied round the card: the band is drawn wider than the face
							and the wrapper clips it, so its ends run into the card's own edges instead of past them.
						-->
						<span
							class="sash"
							out:scale={{ start: 0.55, opacity: 0, duration: reducedMotion() ? 0 : 260, easing: cubicOut }}
																									><span class="role" data-suit={entry.suit}><span class="rpip" aria-hidden="true">{SUIT_GLYPH[entry.suit]}</span> {(live ?? entry).name} <span class="rpip" aria-hidden="true">{SUIT_GLYPH[entry.suit]}</span></span></span
											>
					{/if}
				</button>
			{/each}
			<!--
				The chip keeps its place on the board after the last conversion: it comes to rest at the left
				edge of the party's first slot (index 0 is that edge) and stays there, inert, rather than
									vanishing — the board keeps saying which side of the track is still hero slots.
			-->
			{#if tomb}
				{@const ready = canConvert(tomb)}
				{@const chipCard = conversionTarget(tomb)}
				{@const chipLocked = !!tomb && convertibleCell(tomb) >= 0 && lockedCell(tomb, convertibleCell(tomb))}
				<button
					type="button"
					class="chip"
					class:ready
					style={`--chip-index:${chipAt}`}
					disabled={!ready}
					title={chipLocked
						? dealLock(tomb, convertibleCell(tomb))
							? 'Burn tracker: the pocket beside it is the ration slot — click to burn it: the pocket opens, and a wound mends. There is one ration per crawl.'
							: 'Burn tracker: the slot beside it is a stone a bandit left — click to spend it for a mend. Its ability is gone, but the slot still pays.'
						: !chipCard
						? 'Burn tracker: no slots are left. Every slot on the track is a plain pocket now, so there is nothing left to burn — the tracker rests at the left edge.'
						: ready
							? `Burn tracker: hero slots to the left, pockets to the right.\nClick to burn '${chipCard.name}': turn it into a pocket — its ability is gone for good — and mend one wound as a bonus. The card stays where it lies as a plain card, free to go home. A wounded slot cannot be burned.`
							: conversionPreview
								? 'Playing this card out burns its slot: the tracker walks one step left.'
								: 'Burn tracker: the hero slots to its left are your live abilities, and the pockets to its right are plain — they only hold a card. Each burn turns one slot into a pocket.'}
					onclick={convertChipClick}
					onpointerenter={() => (chipHover = true)}
					onpointerleave={() => (chipHover = false)}
				>
										<!-- The chip's own warning: on its hover, and while a bandit under the pointer would spend the
				     hero slot beside it. Mounted always, so it fades like an hazard's mark rather than popping in. -->
					<span class="alert" class:on={chipWarning} aria-hidden="true">!</span>
				</button>
			{/if}
		</div>

	</header>

	{#if tomb}
		<div class="tombhud">
			<span>Level {tombLevel}</span>
			<span
				class="hearts"
				title={`${tombHp} hearts left over ${filledPockets} filled pocket${filledPockets === 1 ? '' : 's'}${openSlots ? ` · ${openSlots} empty pocket${openSlots === 1 ? '' : 's'} worth a heart each` : ''}`}
			>HP {tombHp}/{filledPockets}{#if openSlots}<sup class="open"> +{openSlots}</sup>{/if}</span
			>
			<span class="tombstag" class:fallen={bossNoted && bossSlain(tomb)} title={bossTitle(tomb)}><span class="tomb-full">{tombFullTitle(tomb)}</span><span
					class="tomb-short"
				>{tombTitle(tomb)}</span
				></span
			>
			<!-- Status in dress, a button in fact: the count is still the copy shortcut. A board with a
			     reference line reads its moves against it here, not only on the solved screen. -->
			<button
				class="moves"
				type="button"
				title={puzzleRun
					? 'Click to copy your move history to the clipboard'
					: 'Click to copy your move history to the clipboard'}
				onclick={copyRecording}
			>
				Moves ({moveCount}{moveIdeal ? `/${moveIdeal}` : ''})
			</button>
			<span
									class="score"
					title={`Gold: every card that goes home pays a flat price — a rat one, a boss-suit minion two, a General five, and the boss twenty-five whether or not it has been uncovered.${tomb?.depthsOrder ? ' In the Darkest Depths every suit\'s hazard is live, so every card is a monster and pays two: a bare tomb is 104.' : ' A bare tomb is exactly a hundred.'}${tomb && !tomb.bossId && !tomb.depthsOrder ? ' The boss king is still under the fog, so the tomb\'s suit is unknown and no card is priced yet: the count reads ? until it is uncovered.' : ''}`}
				>Gold {tombGoldShown}<span class="out-of">/{tombGoldCap}</span></span
				>
			{#if probe}
				<span
					class="solve"
					class:searching={probe.status === 'searching'}
					title={probe.status === 'searching'
						? `A solver is looking for a line from this crawl in the background.`
						: probe.solved
							? `Line found in ${probe.moves} moves.`
							: `No line found.`}
				>{probeLabel}</span
				>
			{/if}
		</div>
	{/if}

	<div class="tableau">
		{#each game.tableau as cascade, col}
			<div
				class="cascade"
				class:empty={cascade.length === 0}
				class:bossColumn={bossColumn(cascade)}
				data-drop={`cascade:${col}`}
				style={`--n:${Math.max(0, cascade.length - 1)}`}
			>
				<button
					class="cascade-hit"
					aria-label={`hallway ${col + 1}, ${cascade.length} cards`}
					onclick={() => tap({ fixture: 'cascade', data: [col, Math.max(0, cascade.length - 1)] })}
				></button>
				{#each cascade as card, i}
					{@const down = !!tomb && isFaceDown(tomb, card)}
					{@const boss = !!tomb && isBoss(tomb, card)}
					{@const minion = !!tomb && isBossMinion(tomb, card)}
					{@const power = !!tomb && carriesPower(tomb, card)}
					{@const flipping = flippingIds.includes(shorthandCard(card))}
					{@const turning = turningDelays[shorthandCard(card)]}
					{@const slaying = !!slayAt && key(slayAt) === key(card.location)}
						{@const passiveSlay = slayableIds.has(key(card.location))}
						{@const marked = slaying || passiveSlay}
						{@const bolted = marked && shotAt(tomb, card.location)}
						{@const afflicted = afflictionIds.has(shorthandCard(card))}
						<!--
							An hazard aimed at this card stains it and bangs it, so the mark is findable on a
							face-down back that has a drawing of its own. A covered fogged card cannot show the bang
							— all but its top strip is behind the card above — so it wears the archer's arrow there
							instead, in the hazard's violet: that strip is exactly where a shot is drawn anyway.
						-->
						<button
							class="card"
						class:selected={selected.has(key(card.location))}
						class:aimed={!!tomb?.armed.some((arm) => arm.first === shorthandCard(card))}
						class:dragging={dragIds.has(shorthandCard(card))}
						class:boss
						class:aura={power && !down && !boss}
						class:afflicted
						class:locked={!!tomb && isBoss(tomb, card) && bossProtected(tomb)}
						class:down
						class:flipping
						style={cardStyle(card, i)}
						data-card={shorthandCard(card)}
						data-sprite={tomb ? cardSprite(tomb, card, down) : undefined}
													title={tomb && boss
								? `${bossTitle(tomb)}\n${
										// Once a General falls the shield is simply gone: naming its absence would describe an
										// ability the boss no longer has.
										bossProtected(tomb)
											? 'Invulnerable — cannot be slain until one of their Generals falls first.\n'
											: ''
									}Indomitable — cannot be moved except by a glyph.\n${auraTitle(tomb, null, false)}\n${goldNote(tomb, card)}`
							: power && !down && tomb
								? `${auraTitle(tomb, card)}\n${goldNote(tomb, card)}`
								: down && tomb
									? canRevealFaceDown(tomb, card.location)
										? 'Unexplored Room — dig it to mend a wound.'
										: 'Unexplored Room — buried. Dig the cards above it off first; the dig mends a wound.'
									: tomb
										? `${ratName(card)}\nA nondescript tomb rat.\nNo hazard.\n${goldNote(tomb, card)}`
										: undefined}
						aria-label={`${down ? 'fogged card' : `${card.rank} of ${card.suit}`}, hallway ${col + 1}, card ${i + 1} of ${cascade.length}`}
						onpointerdown={(event) => !down && onCardPointerDown(event, card)}
						onpointerenter={() => {
							if (tomb) tombHover = card.location;
						}}
						onpointerleave={() => {
							tombHover = null;
						}}
						onclick={(event) => tapCard(event, card)}
					>
						{#if flipping}
							<span class="flip">
								<img class="flip-front" src={img(card)} alt="" draggable="false" />
								<img class="flip-back" src={`${BASE}images/back.svg`} alt="" draggable="false" />
							</span>
						{:else if turning !== undefined}
							<span class="flip down" style={`--flip-delay: ${turning}ms`}>
								<img class="flip-front" src={img(card)} alt="" draggable="false" />
								<img class="flip-back" src={`${BASE}images/back.svg`} alt="" draggable="false" />
							</span>
						{:else}
							<img src={down ? `${BASE}images/back.svg` : img(card)} alt="" draggable="false" />
						{/if}
						<!-- The card an hazard is aimed at, mounted so the mark can fade rather than pop. -->
						<span class="afflict" class:on={afflicted} aria-hidden="true">!</span>
						<span
							class="slay"
							class:on={marked}
							class:ranged={bolted}
							aria-hidden="true"
						>
							{#if bolted}{@render bolt()}{:else}{@render swords()}{/if}
						</span>
					</button>
				{/each}
			</div>
		{/each}
	</div>

	<footer class="controls">
		<!-- Undo leads the whole row: playtesting puts it far ahead of every other pill in clicks. -->
		<button class="btn" disabled={atStart} onclick={undoMove}>Undo</button>
		<!-- The plain FreeCell switch is parked until an easter egg brings it back: wired, just hidden. -->
		<button
			class="btn"
			hidden
			aria-pressed={variant === 'tomb'}
			onclick={() => setVariant(variant === 'tomb' ? 'vanilla' : 'tomb')}
		>
			TT Variant: {variant === 'tomb' ? 'on' : 'off'}
		</button>
		<label class="seed">
			<span>Crawl #</span>
			<input
				type="text"
				title="A crawl number, or a pasted position to set the board"
				autocapitalize="off"
				spellcheck="false"
				placeholder={seed === undefined ? 'random' : String(seed)}
				bind:value={seedInput}
			/>
		</label>
		<button class="btn primary" onclick={() => askReset('new')}>New crawl</button>
		<button class="btn" onclick={() => askReset('restart')}>Restart crawl</button>
		<!-- Leaving is the player's call at any point: the panel is the reckoning of the crawl so far, boss or no boss. -->
		<button class="btn" disabled={!tomb || tomb.won} onclick={askExit}>End crawl</button>
		<!-- The speaker pill: sound effects, off until this says otherwise. -->
		<button
			class="btn"
			aria-pressed={sfxOn}
			onclick={toggleSfx}
			title={`Sound effects are ${sfxOn ? 'on' : 'off'}`}
			aria-label="Toggle sound effects"
		>
			{#if sfxOn}🔊{:else}🔇{/if}<span class="sfx-label"> SFX</span>
		</button>
		<!--
			The info switch beside the speaker, the same size: pressed, the note pane and every refusal
			reminder are off, and a card's title is the browser's own tooltip again.
		-->
		<button
			class="btn info-toggle"
			aria-pressed={!infoOn}
			onclick={toggleInfo}
			title={infoOn ? 'Info boxes are on — click a card to pin its note' : 'Info boxes are off — hover tooltips only'}
			aria-label="Toggle the info boxes"
		>
			<svg class="info-icon" viewBox="0 0 16 16" aria-hidden="true">
				<circle cx="8" cy="8" r="6.1" />
				<circle class="dot" cx="8" cy="4.85" r="0.95" />
				<rect class="dot" x="7.2" y="6.6" width="1.6" height="5" rx="0.8" />
				<line x1="3.5" y1="12.5" x2="12.5" y2="3.5" />
			</svg>
		</button>
	</footer>

		{#if flash}
		{#key flash.id}
			<div class="flash {flash.kind}" aria-hidden="true"></div>
		{/key}
	{/if}

	{#if fanfare}
		{#key fanfare.id}
			<div class="fanfare {fanfare.kind}" role="status">
				<span>{FANFARE_TEXT[fanfare.kind]}</span>
				{#if fanfare.kind === 'level' && fanfare.level}
					<strong class="lvl">
						{TOMB_RULES.levelCap > 0 && fanfare.level >= TOMB_RULES.levelCap ? 'MAX' : fanfare.level}
					</strong>
				{/if}
			</div>
		{/key}
	{/if}

	{#if layoutOpen}
		<!-- Suppressed here; a click on the felt around the sheet closes it. -->
		<div
			class="layout-sheet"
			role="dialog"
			aria-modal="true"
								aria-label="Choose a Hero"
					tabindex="-1"
			bind:this={sheetEl}
			onkeydown={(event) => {
				if (event.key === 'Escape') closeLayout();
			}}
			onclick={(event) => {
				if (event.target === event.currentTarget) closeLayout();
			}}
		>
			<div class="layout-card" bind:this={sheetCardEl}>
				<header>
					<h2>
						{sheetTab === 'depths'
							? 'The Darkest Depths (!)'
							: sheetTab === 'puzzles'
								? 'Clear Puzzles'
								: sheetTab === 'seeds'
									? 'By Seed'
									: 'Choose a Hero'}
					</h2>
				</header>
				<div class="tiers" role="tablist" aria-label="Sheet">
					<button
						type="button"
						class="btn"
						role="tab"
						aria-selected={sheetTab === 'loadouts'}
						onclick={() => switchSheet('loadouts')}
					>
						By Hero
					</button>
					<button
						type="button"
						class="btn"
						role="tab"
						aria-selected={sheetTab === 'seeds'}
						onclick={() => switchSheet('seeds')}
					>
						By Seed
					</button>
					<button
						type="button"
						class="btn"
						role="tab"
						aria-selected={sheetTab === 'puzzles'}
						onclick={() => switchSheet('puzzles')}
					>
						Clear Puzzles
					</button>
					{#if depthsUnlocked}
						<button
							type="button"
							class="btn"
							role="tab"
							aria-selected={sheetTab === 'depths'}
							onclick={() => switchSheet('depths')}
						>
							Darkest Depths (!)
						</button>
					{/if}
				</div>
				<div class="sheet-panels">
					<div
						class="sheet-panel depths-body"
						class:sheet-hidden={sheetTab !== 'depths'}
						role="tabpanel"
						tabindex="0"
						aria-label="The Darkest Depths"
						onmouseleave={() => (depthsHover = null)}
					>
						<p class="depths-intro">
							Four kings open the party, so there is no boss — and every hazard is live. Pick the
							kings' order; the rest of the tomb is a fresh shuffle, a new descent every time.
						</p>
						<div class="depths-orders">
							{#each DEPTHS_ORDERS as order (order.join(''))}
								{@const key = order.map((suit) => suit[0]).join('')}
								{@const names = order.map((suit, i) =>
									abilityFor(ROLE_ORDER[i] === 'consumable' && order[1] === 'diamonds' ? 'glyph' : ROLE_ORDER[i], suit).name
								)}
								<button
									type="button"
									class="depths-order"
									class:hovered={depthsHover === key}
									onmouseenter={() => (depthsHover = key)}
									onfocus={() => (depthsHover = key)}
									onclick={() => startDepths(order)}
									title={`kin ${names[0]} · class ${names[1]} · glyph ${names[2]} · flask ${names[3]}`}
									aria-label={`Descend with kings ${names[0]}, ${names[1]}, ${names[2]}, ${names[3]}`}
								>
									{#each order as suit (suit)}
										<span class="dglyph" data-suit={suit}>{SUIT_GLYPH[suit]}</span>
									{/each}
									<span class="dkey">{key.toUpperCase()}</span>
								</button>
							{/each}
						</div>
						<aside class="layout-preview depths-readout" aria-live="polite">
							<h3>{(depthsHover ?? DEPTHS_ORDERS[0].map((suit) => suit[0]).join('')).toUpperCase()}</h3>
							<ul>
								{#each ROLE_ORDER as role, i (role)}
									{@const suit = depthsSuits[i]}
									{@const shown = abilityFor(role === 'consumable' && depthsSuits[1] === 'diamonds' ? 'glyph' : role, suit)}
									<li>
										<span class="role">{ROLE_WORD[role]}</span>
										<span class="glyph" data-suit={suit}>{SUIT_GLYPH[suit]}</span>
										<span class="ability">{shown.name}</span>
									</li>
								{/each}
							</ul>
							<p class="preview-goals">
								<span class="goal">
									<span class="label">the tomb</span>
									<span>fresh shuffle, every descent</span>
								</span>
								<span class="goal">
									<span class="label">the prize</span>
									<span>all four hazards, no boss</span>
								</span>
							</p>
						</aside>
					</div>
				<!--
						Pinned layouts: the board is the puzzle, so a start drops the crawl onto the exact position
					the boardstring names. Nothing in the sheet picks a seed here.
					-->
					<!--
						The seed map: one grid over a page. Its cells are single seeds, so a page is one million seeds,
						and the page arrows carry the rest of the range. Pale blue dots are the proved seeds from the
						per-seed corpus (`seeds.json`); gold and mint dots are the crawls won in this browser.
					-->
					<div
						class="sheet-panel seeds-body"
						class:sheet-hidden={sheetTab !== 'seeds'}
						role="tabpanel"
						tabindex="0"
						aria-label="By Seed"
					>
						<div class="seed-page">
							<button
								type="button"
								class="btn seed-turn"
								aria-label="Previous page"
								disabled={seedPage === 0}
								onclick={() => seedTurnPage(-1)}
							>
								◀
							</button>
							<label>
								<span>Page</span>
								<span class="seed-page-field">
									<input
										type="number"
										min="0"
										max={MAX_PAGE}
										value={seedPage}
										onchange={(event) => (seedPage = clampPage(Number(event.currentTarget.value)))}
									/>
									<span class="seed-page-e">e6</span>
								</span>
							</label>
							<button
								type="button"
								class="btn seed-turn"
								aria-label="Next page"
								disabled={seedPage === MAX_PAGE}
								onclick={() => seedTurnPage(1)}
							>
								▶
							</button>
						</div>
						<div class="seed-grids">
							<div class="seed-grid">
								<span class="seed-side">single seeds</span>
								<div class="seed-wrap">
									<button type="button" class="seed-arrow up" aria-label="Up one seed" onclick={() => seedNudge(-1, 0)}>▲</button>
									<button type="button" class="seed-arrow right" aria-label="Right one seed" onclick={() => seedNudge(0, 1)}>▶</button>
									<button type="button" class="seed-arrow down" aria-label="Down one seed" onclick={() => seedNudge(1, 0)}>▼</button>
									<button type="button" class="seed-arrow left" aria-label="Left one seed" onclick={() => seedNudge(0, -1)}>◀</button>
									<canvas
										class="seed-canvas"
										class:dragging={!!seedDrag}
										width="600"
										height="600"
										bind:this={seedRightCanvas}
										aria-label="The seed grid: each cell is one seed"
										onpointerdown={(event) => seedPointerDown(event)}
										onpointermove={(event) => seedPointerMove(event)}
										onpointerup={() => seedPointerUp()}
										onpointerleave={() => {
											if (!seedDrag) seedLensOn = false;
										}}
										onpointercancel={() => (seedDrag = null)}
									></canvas>
									<canvas
										class="seed-lens"
										class:on={seedLensOn}
										width="132"
										height="132"
										bind:this={seedLensRight}
										style:left={`${seedLensPos.x}px`}
										style:top={`${seedLensPos.y}px`}
										aria-hidden="true"
									></canvas>
								</div>
							</div>
						</div>
						<div class="seed-readout">
							<span class="seed-place">
								<span class="seed-label">page</span>
								<span class="seed-e">{seedPage}e6</span>
							</span>
							<span class="seed-plus">+</span>
							<span class="seed-place">
								<span class="seed-value">{formatSeed(seedOnes)}</span>
							</span>
							{#if seedKnown}
								<span class="seed-known" title={seedKnown.party.map((member) => member.name).join(' · ')}>
									{seedKnown.goal === 'clear' ? 'clear' : 'boss'} · {seedKnown.moves} moves{seedKnown.source === 'human' ? ' · by hand' : ''}
								</span>
							{/if}
							<button type="button" class="btn primary" onclick={startSeedPick}>Descend</button>
						</div>
					</div>
					<div
						class="sheet-panel puzzles-body"
						class:sheet-hidden={sheetTab !== 'puzzles'}
						role="tabpanel"
						tabindex="0"
						aria-label="Clear Puzzles"
					>
						<p class="puzzles-intro">
							Fixed layouts rather than deals. A puzzle opens straight onto the board it names — an
							endgame to study with no crawl in front of it — and every layout is a boardstring. {PUZZLES.length} are pinned, one king-cut board a deal, grouped by dungeon.
						</p>
						{#if PUZZLES.length}
							<table class="puzzle-table">
								<thead>
									<tr>
										<th scope="col">Puzzle</th>
										<th scope="col">Board</th>
										<th scope="col">Play</th>
									</tr>
								</thead>
								<tbody>
									{#each puzzlesByTomb as [suit, list] (suit)}
										<tr class="ptomb"><th colspan="3" scope="colgroup">{suit === 'unknown' ? 'Dungeon (?)' : (TOMBS as Record<string, string>)[suit]}</th></tr>
										{#each list as puzzle (puzzle.id)}
										{@const mark = puzzleMarks.get(puzzle.id)}
										<tr>
											<th scope="row">
												<span class="pname">{puzzle.name} <span class="pcode">{puzzleCode(puzzle)}</span> <span class="pdiff pdiff-{puzzle.difficulty.replace(' ', '-')}">{puzzle.difficulty}</span></span>
												<span class="pnote">{puzzle.note}</span>
												{#if mark}
													<span class="presult">you: cleared in {mark.time}</span>
												{/if}
											</th>
												<td><code>{puzzle.layout.slice(0, 12)}…</code></td>
											<td class="pstart">
												<button class="btn" type="button" onclick={() => startPuzzle(puzzle)}>Start</button>
											</td>
										</tr>
									{/each}
								{/each}
							</tbody>
							</table>
						{:else}
							<p class="puzzle-empty">
								No layouts pinned yet — the builder is the next leg. Any position can be played now by
								pasting its boardstring below.
							</p>
						{/if}
						<form
							class="puzzle-load"
							onsubmit={(event) => {
								event.preventDefault();
								if (puzzleBoard) {
									// A pasted position has no proved line behind it, so it carries no clock.
									puzzleRun = null;
									resetSolveCard();
									startPuzzle({ id: '', layout: puzzleDraft, time: 0 });
								}
							}}
						>
							<label>
								<span>Boardstring</span>
								<input
									type="text"
									bind:value={puzzleDraft}
									placeholder="paste a position"
									autocapitalize="off"
									spellcheck="false"
								/>
							</label>
							<button class="btn primary" type="submit" disabled={!puzzleBoard}>Start</button>
						</form>
						{#if puzzleDraft.trim() && !puzzleBoard}
							<p class="puzzle-error" role="alert">That is not a boardstring.</p>
						{/if}
					</div>
				<div class="sheet-panel" class:sheet-hidden={sheetTab !== 'loadouts'}>
					<div class="layout-body" role="group" aria-label="The recommended crawls" onmouseleave={() => (hovered = null)}>
					<div class="trellis">
						<span class="corner" style="grid-area: 1 / 1"></span>
						<!-- The diagonal the sheet gets harder along, said at both ends of it. -->
						<span class="axis-hint easier" aria-hidden="true">Easier</span>
						{#each SUITS as suit, suitIndex (suit)}
							<span
								class="tick top"
								data-suit={suit}
								title={`Class skill — ${abilityFor('class', suit).text}`}
								style={`grid-area: 1 / ${2 + suitIndex}`}
							>
								<span class="glyph">{SUIT_GLYPH[suit]}</span>
								<span class="name">{abilityFor('class', suit).name}</span>
							</span>
						{/each}
						{#each SUITS as kin, kinIndex (kin)}
							<span
								class="tick side"
								data-suit={kin}
								title={`Kin trait — ${abilityFor('kin', kin).text}`}
								style={`grid-area: ${2 + kinIndex} / 1`}
							>
								<span class="name">{abilityFor('kin', kin).name}</span>
								<span class="glyph">{SUIT_GLYPH[kin]}</span>
							</span>
							{#each SUITS as cls, clsIndex (cls)}
								<div
									class="block"
									aria-label={`kin ${kin}, class ${cls}`}
									style={`grid-area: ${2 + kinIndex} / ${2 + clsIndex}`}
								>
									{#each SUITS as glyph (glyph)}
										{#each SUITS as item (item)}
											{@const key = `${kin[0]}${cls[0]}${glyph[0]}${item[0]}`}
											{@const entry = entriesByLayout.get(key)}
											{@const filler = placeholderFor(key)}
											<button
												type="button"
												class="pip {layoutStatus(key)}"
												class:mine={key === currentLayout}
												disabled={!entry && !filler}
												onmouseenter={() => {
											if (!codeEditing) hovered = key;
										}}
												onfocus={() => {
											if (!codeEditing) hovered = key;
										}}
												onclick={() => (entry ? startLayout(entry) : startPlaceholder(key))}
																																					title={`${displayCodeForLoadout(key)} — ${abilityFor('kin', kin).name} · ${abilityFor('class', cls).name} · ${abilityFor('glyph', glyph).name} · ${abilityFor(cls === 'diamonds' ? 'glyph' : 'consumable', item).name}: ${
															entry
																? `seed ${entry.seed}, boss slain in ${entry.moves} moves${entry.at ? `, found ${entry.at.slice(0, 10)}` : ''}`
																: filler
																																			? `seed ${filler.seed}${filler.score === null ? '' : `, ${filler.score}/500 reached`} — no win yet`
																	: 'no seed found yet'
														}`}
												aria-label={`${displayCodeForLoadout(key)} ${statusWord(key)}`}
											></button>
										{/each}
									{/each}
								</div>
							{/each}
							<span class="margin side" style={`grid-column: 6; grid-row: ${2 + kinIndex}`}>
								{#each SUITS as glyph (glyph)}
									<span data-suit={glyph} title={abilityFor('glyph', glyph).text}>{abilityFor('glyph', glyph).name}</span>
								{/each}
							</span>
						{/each}
						<span class="axis-hint harder" aria-hidden="true">harder</span>
						{#each SUITS as cls, clsIndex (cls)}
							<!--
								A Wizard's Dualcast makes the item aspect a second glyph, spelling from the suit of the card in it, so
								his block's four columns are four glyphs rather than four items: the bottom margin says what they are
								in his column, the way the side margin already names the first one.
							-->
							<span class="margin bottom" style={`grid-column: ${2 + clsIndex}; grid-row: 6`}>
								{#each SUITS as item (item)}
									{@const label = abilityFor(cls === 'diamonds' ? 'glyph' : 'consumable', item)}
									<span data-suit={item} title={label.text}>{label.name}</span>
								{/each}
							</span>
						{/each}
					</div>
					<aside class="layout-preview" aria-live="polite">
						{#if inspected}
							{#if codeEditing}
								<input
									class="code-edit"
									aria-label="Type a loadout code"
									bind:this={codeInputEl}
									bind:value={codeDraft}
									maxlength={4}
									autocapitalize="characters"
									autocomplete="off"
									spellcheck={false}
									oninput={() => {
										const clean = codeDraft.replace(/[^A-Za-z]/g, '').slice(0, 4);
										codeDraft = clean;
										const key = suitLoadoutForDisplayCode(clean);
										if (key) hovered = key;
									}}
									onkeydown={(event) => {
										event.stopPropagation();
										if (event.key === 'Enter') confirmCodeEdit(true);
										else if (event.key === 'Escape') codeEditing = false;
										else if (event.key === 'Tab') codeEditing = false;
									}}
									onblur={() => confirmCodeEdit(false)}
								/>
							{:else}
								<h3
									title="Double-click to type a loadout code"
									ondblclick={openCodeEdit}
								>{displayCodeForLoadout(inspectedKey)}</h3>
							{/if}
							<ul>
								{#each ROLE_ORDER as role (role)}
									{@const suit = inspected[role]}
									<!--
										The pane reads the party back the way the board deals it, so a Wizard's item aspect spells
										rather than carrying a potion: the role is still the item pocket, the ability is the glyph.
								-->
									{@const shown = abilityFor(role === 'consumable' && inspected.class === 'diamonds' ? 'glyph' : role, suit)}
									<li>
										<span class="role">{ROLE_WORD[role]}</span>
										<span class="glyph" data-suit={suit}>{SUIT_GLYPH[suit]}</span>
										<span class="ability">{shown.name}</span>
									</li>
								{/each}
							</ul>
							<p class="preview-goals">
								<span class="goal">
									<span class="label">seed number</span>
									{#if inspectedEntry}
										{inspectedEntry.seed}
									{:else if inspectedPlaceholder}
										{inspectedPlaceholder.seed}{#if inspectedPlaceholder.score !== null}<span class="aside">{inspectedPlaceholder.score}/500</span>{/if}
									{:else}
										<span class="none">no seed yet</span>
									{/if}
								</span>
								<!-- Which monster fills this seed's tomb, and the hazard its cards carry: the seed number alone
								     does not say it, and the trellis is otherwise silent about the deal behind a square. -->
								<span class="goal">
									<span class="label">the tomb</span>
									{#if inspectedMonster}
										<span class="glyph" data-suit={inspectedMonster.suit}>{SUIT_GLYPH[inspectedMonster.suit]}</span>
										{inspectedMonster.name}
									{:else}
										<span class="none">{inspectedSeed === null ? 'no seed yet' : 'no king in a hallway'}</span>
									{/if}
								</span>
								<span class="goal">
									<span class="label">hazard</span>
									{#if inspectedMonster}
										{inspectedMonster.power}
									{:else}
										<span class="none">none</span>
									{/if}
								</span>
								<span class="goal">
									<span class="label">date found</span>
									{#if inspectedEntry?.at}
										{inspectedEntry.at.slice(0, 10)}
									{:else if inspectedEntry}
										<span class="none">before dates were kept</span>
									{:else if inspectedPlaceholder}
										<span class="none">N/A</span>
									{:else}
										<span class="none">no seed yet</span>
									{/if}
								</span>
								<span class="goal">
									<span class="label">boss kill</span>
									{#if inspectedProof.boss}
										{inspectedProof.boss.moves} turns{#if inspectedEntry && inspectedProof.boss.seed !== inspectedEntry.seed}<span class="aside">seed {inspectedProof.boss.seed}</span>{/if}
									{:else}
										<span class="none">not found</span>
									{/if}
								</span>
								<span class="goal">
									<span class="label">tomb clear</span>
									{#if inspectedProof.clear}
										{inspectedProof.clear.moves} turns{#if inspectedEntry && inspectedProof.clear.seed !== inspectedEntry.seed}<span class="aside">seed {inspectedProof.clear.seed}</span>{/if}
									{:else}
										<span class="none">not found</span>
									{/if}
								</span>
							</p>
						{/if}
					</aside>
				</div>
				<div class="legend">
					<span><i class="cleared"></i>tomb cleared</span>
					<span><i class="boss"></i>boss killed</span>
					<span><i class="playable"></i>playable</span>
					<span><i class="placeholder"></i>seed, no win yet</span>
					</div>
					</div>
				</div>
			</div>
		</div>
	{/if}

	{#if pendingReset && tomb}
		<!-- The run being given up is worth one question: both pills are a single tap on a board holding a layer
		     of play. The row says how much is at stake rather than asking in the abstract. -->
		<div class="win confirm" role="dialog" aria-modal="true" aria-labelledby="confirm-ask">
			<p id="confirm-ask">{pendingReset === 'restart' ? 'Restart this crawl?' : 'Start a new crawl?'}</p>
			<p class="confirm-note">
				You will lose your current progress of {tombHistory.length}
				{tombHistory.length === 1 ? 'move' : 'moves'}.
			</p>
			<div class="confirm-row">
				<button class="btn primary" onclick={takeReset}>Yes</button>
				<button class="btn" onclick={() => (pendingReset = null)}>No</button>
			</div>
		</div>
	{/if}

	{#if pendingDeath && tomb}
		<!-- The one move that ends the crawl on purpose: the blow does not land, and the reckoning says how. -->
		<div class="win confirm" role="dialog" aria-modal="true" aria-labelledby="death-ask">
			<p id="death-ask">You will die, are you sure?</p>
			<p class="confirm-note">
				You will lose your current progress of {tombHistory.length}
				{tombHistory.length === 1 ? 'move' : 'moves'}.
			</p>
			<div class="confirm-row">
				<button class="btn primary" onclick={takeDeath}>Yes</button>
				<button class="btn" onclick={() => (pendingDeath = null)}>No</button>
			</div>
		</div>
	{/if}

	{#if pendingExit && tomb}
		<!-- Leaving early is a decision like the fatal blow: the reckoning is whatever the crawl earned. -->
		<div class="win confirm" role="dialog" aria-modal="true" aria-labelledby="exit-ask">
			<p id="exit-ask">End this crawl?</p>
			<p class="confirm-note">
				You will lose your current progress of {tombHistory.length}
				{tombHistory.length === 1 ? 'move' : 'moves'}.
			</p>
			<div class="confirm-row">
				<button class="btn primary" onclick={takeExit}>Yes</button>
				<button class="btn" onclick={() => (pendingExit = false)}>No</button>
			</div>
		</div>
	{/if}

	{#if solveCard && puzzleRun && endCleared}
		<!--
			The puzzle's own reckoning. The tomb banner has had its beat, so the clear can be read: the
			board's name, the moves it took, and the proved line set beside them.
		-->
		<div class="win solved" role="dialog" aria-modal="true" aria-labelledby="solve-say">
			<p id="solve-say">Solved!</p>
			<p class="solve-name">{solvedPuzzle?.name}</p>
			<div class="win-earned">
				<span class="said">you cleared it in</span>
				<span class="fig steps"><span class="n">{puzzleRun.used}</span><span class="k">moves</span></span>
			</div>
			<p class="win-note">the line that clears this board takes {puzzleRun.limit} — {solveNote}</p>
			<p class="win-note undo-note">{undoNote}</p>
			<div class="confirm-row">
				{#if nextPuzzleEntry}
					<button class="btn primary" type="button" onclick={() => nextPuzzleEntry && startPuzzle(nextPuzzleEntry)}
						>Next puzzle</button
					>
				{/if}
				<button class="btn" type="button" onclick={restartPuzzle}>Play it again</button>
				<button class="btn" type="button" onclick={openPuzzleSheet}>Puzzle sheet</button>
			</div>
		</div>
	{/if}

	{#if ((tomb && tomb.won) || (!tomb && game.win)) && !(puzzleRun && endCleared)}
		<div class="win">
			{#if tomb}
				<p>{endDied ? 'You Died Fighting' : endCleared ? 'All Gold Retrieved!' : 'You Escape Alive.'}</p>
				<!-- The reckoning: the two numbers are the headline, their words sit underneath, and the
				     sentence around them stays small. -->
				<div class="win-earned">
					<span class="said">you earned</span>
					<span class="fig gold"><span class="n">{endGold}</span><span class="k">gold</span></span>
					<span class="said">in</span>
					<span class="fig steps"><span class="n">{endMoves}</span><span class="k">moves</span></span>
				</div>
				<!-- Undos are part of the reckoning even on a death: they are how the line was played, not what it earned. -->
				<p class="win-note undo-note">{undoNote}</p>
				{#if !endDied}
					<!-- A death has no result to label and no line to compare: the numbers above are the reckoning. -->
					<p class="win-note">{endCleared ? 'tomb cleared' : endBoss ? 'boss slain' : 'no boss kill'}</p>
					{#if endCorpus || endProbe}
						<!-- One benchmark line only: a recorded crawl outranks the live search, which is not even run
						     when the seed sheet already holds an answer. -->
						<p class="win-bench">
							<span class="who">benchmark</span>
							{#if endCorpus}
								{#if endCorpus.seed !== tomb.seed}seed {endCorpus.seed} · {/if}{endCorpus.moves} steps, {endCorpus.goal ===
								'clear'
									? 'tomb cleared'
									: 'boss slain'} — {againstTheirs(endCorpus.moves)}
							{:else if endProbe}
								{endProbe.solved
									? `${endProbe.moves} steps, tomb cleared — ${againstTheirs(endProbe.moves)}`
									: `no line found`}
							{/if}
						</p>
					{/if}
				{/if}
			{:else}
				<p>You won!</p>
			{/if}
			<button class="btn primary" onclick={newDeal}>New crawl</button>
		</div>
	{/if}
</div>

{#if pendingHealIds.length}
	<!--
		A mend is watched, not waited on: while the wisp is in the air a click anywhere brings it in, the way
		a click anywhere ends the deal. The layer is under the ink (the wisps draw at 55) and above the board,
		so the click that skips cannot also play a card.
	-->
	<button type="button" class="mend-skip" aria-label="Finish the mend" onclick={skipMend}></button>
{/if}
