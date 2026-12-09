import {
	Card,
	CardLocation,
	getRankForCompare,
	initializeDeckOfCards,
	isRed,
	Rank,
	shorthandCard,
	Suit,
	SuitList,
} from './game/card/card';
import { FreeCell } from './game/game';

/**
 * Tabletop Tombcrawl: a roguelike variant bolted onto the FreeCell board.
 *
 * Freecells double as the HP pool, eight columns are dealt under fog of war, and the first king
 * dealt becomes a boss you can only kill once the other three kings are home. Everything here is
 * pure: every action returns a new state, so the UI can keep a snapshot per move for undo.
 */

/** The drafted party always fills the first four cells, one per role. */
export const DRAFT_CELL_COUNT = 4;
/** Free pockets beside the four drafted ones: three on the only track, and the size of the HP track. */
export const FREE_CELL_COUNT: Record<Difficulty, number> = { med: 3 };
/** The only track; the Dwarf's Constitution opens the crawl one pocket wider. */
export type Difficulty = 'med';
/** The default track: four drafted items and three free cells. */
export const TOMB_CELL_COUNT = DRAFT_CELL_COUNT + FREE_CELL_COUNT.med;
export const TOMB_CASCADE_COUNT = 8;

/**
 * Tunable rules, so a balance experiment can be run without forking the engine. The shipped game runs
 * these defaults; only a tuning run in the solver changes them, and only for that process.
 */
export const TOMB_RULES = {
	/** Hearts a level up mends. The card game this borrows from healed fully. */
	levelUpHeal: 1,
	/**
	 * Wounds one conversion mends. One is the whole of the endgame's supply: four hero slots and the deal's
	 * locked pocket, against the four kings' four hearts of bill. The locked pocket can be opened on any turn,
	 * so the spare is a heal the player chooses when to take rather than one the opening throws away.
	 */
	conversionHeal: 1,
	/**
	 * The most hearts one kill may cost, or 0 for no ceiling. Damage is rank minus level, so the
	 * ceiling only ever bites at low levels, where a single high card would otherwise end the run.
	 *
	 * Zero on the baseline: a card over a lagging level costs its whole rank, so a king you cannot
	 * afford is a wall rather than a bill, and some crawls may simply be unsolvable. Experiments may
	 * set a cap for a gentler table.
	 */
	levelDamageCap: 0,
	/**
	 * The highest level the delver can read, or 0 for no ceiling. A cap stops the level-ups above it (and
	 * the heals and glyph refreshes they carry), so the cards ranked over the cap keep charging damage.
	 *
	 * Twelve ships: level 12 needs all four jacks home, so the cap prices only the last eight cards of a
	 * crawl — a queen is free, a king costs one — and the endgame stops being a formality without moving
	 * a single midgame blow. Set 0 to play the old uncapped game.
	 */
	levelCap: 12,
	/**
	 * The highest level a blow reads, or 0 for no ceiling. Unlike `levelCap`, the delver keeps levelling:
	 * the heals and glyph refreshes are untouched, and only the damage reduction stops here.
	 */
	damageLevelCap: 0,
	/**
	 * Minimum damage a court card (jack, queen, king) deals however high the level climbs, or 0 for none.
	 * Applied before Aggression, so a free kill stays free.
	 */
	courtFloor: 0,
	/**
	 * Whether a movement glyph may carry the boss king: no hand ever shifts him, but a spell can lift him
	 * out of the way, which frees the column he was sitting on. Killing him is a separate gate (his
	 * Generals), so a fallen General opens the blade and leaves the hand shut.
	 */
	glyphMoveBoss: true,
};

/**
 * Clause switches: every ability that does more than one thing is split into named clauses here, so a
 * simplification can be proposed, measured and only then implemented. The shipped game runs with all
 * of them on and nothing in the app ever turns one off; a harness process flips them for a run, which
 * is the difference between "this rule is too fiddly" and "this rule is too fiddly *and* we can afford
 * to lose it" — the answer only ever comes from seeds that were already winnable.
 */
export const CLAUSES = {
	/** Human: ignore the lowest grave when reading your level. */
	humanLevel: true,
	/**
	 * Thief: a spent item slot restocked after its card was slain into a grave takes any card, while one
	 * restocked after its card was played into the crypt takes another suit — never the suit that left.
	 * Retired with the explicit conversion: the level-up swap below is the ability now. The clause stays
	 * so the old window can still be switched back on in a test, and nothing in the shipped game reads it.
	 */
	thiefPickpocket: false,
	/** A boss-suit minion sets its power off when it is parked in a free cell, not only when slain. */
	bossAuraPark: true,
	/** Petrify: a boss-suit minion wounds the party's kin and class instead of adding a rank. */
	stoneGaze: true,
	/**
	 * Muggify: a bandit shoves the aspect nearest the counter into the first free pocket to its right and locks the slot
	 * it leaves, closed to everything but the chip. The card is not spent and the chip does not
	 * move, so the price is the ability, not the heart. A wound over the aspect calls it off, and there is
	 * no level-up exception: the level up arrives with the kill, but the bandit reaches the slot on the same blow.
	 * The pocket the bandit itself leaves is no room to shove into: a bandit slain in a pocket wounds instead,
	 * because the shove may only use a pocket the tomb already had when the blow opened.
	 */
	banditBurglarize: true,
	/**
	 * Muggify's second price, adopted 2026-12-03: the hazard reaches the card nearest the counter whether or not
	 * the track has a pocket to put it in. With nowhere to shove, the bandit **wounds that card instead** — one
	 * wound, in place, no move and no chip. So a full track stops being a free way to switch the hazard off: it
	 * spends the endgame's heals, which is the currency that finish is short of. A wound over the card is still
	 * the out — there is nothing left to shove or cut — and the next mug is dormant until that wound is mended.
	 */
	banditWoundWhenFull: true,
	/**
	 * The deal opens with the first free pocket locked: the chip stands one step right of the party, beside a
	 * shut slot, and its first spend opens that slot for the mend alone. It costs one of the track's free
	 * pockets until it is opened and buys a fifth conversion — the one spare mend the cap's endgame is short
	 * by, banked rather than spent. Nothing moves into a locked pocket, exactly as with a bandit's stone.
	 */
	lockedPocket: true,
	/**
	 * Every king is a lesser king of the boss: it carries the boss suit's power, whatever its own suit is,
	 * the way a euchre bower answers to the trump. That keeps one aura per deal to learn, felt by the
	 * court and by all four kings rather than by a quarter of the deck.
	 */
	kingPowers: true,
	/**
	 * Orc: a kill into the leading grave is free. A finished grave still leads — nothing out-ranks a
	 * king — so the first suit to go all the way home ends Aggression for the rest of the run.
	 */
	orcAggression: true,
	/** Wizard: the item slot becomes a second glyph slot, spelling from its own suit. */
	wizardDualcast: true,
	/** Dwarf: the crawl opens one pocket wider than the track allows. */
	dwarfConstitution: true,
	/** A free cell holding two cards is worth two hearts rather than one. */
	pisorfStack: true,
	/**
	 * The search drops a board reached with an item spent when the same board was already reached with that item
	 * in hand. Exhaustion gates the ability and nothing else — a spent card is still playable out of its slot — so
	 * the unspent twin has every move the spent one has and the branch below it is wasted budget. Sound, and it
	 * fired zero times in a 40k-node A/B over 16 proved seeds: positions differing only in the spent bits are not
	 * being reached twice at that scale. Off until a deeper sweep says otherwise.
	 */
	spentDominance: false,
	/**
	 * The search drops a board that has dug a card when the same board (fog aside) was reached with that card
	 * still face down. Not a rule: a dug card is a heal taken and a clogged hallway avoided, while the fog is a
	 * heal still banked. It is a bet that fog kept is worth more than fog spent, and it is
	 * off until a sweep measures it.
	 */
	fogDominance: false,
	/**
	 * Mana Wraith: Nullify drains the glyph slot rather than the Glyph item, so a slot the chip has stepped
	 * past is still bitten instead of going quiet.
	 */
	wraithSlot: false,
	/**
	 * The burn is explicit: clicking the Burn Counter is the only way a hero slot ever leaves its slot. It
	 * spends the ability for good, leaves the card lying in the pocket as a plain card, walks the counter one
	 * step left and mends a wound as a bonus. A drafted card is never picked up, parked, played out or sent
	 * home, and no refill window opens — the counter is the burn, not a tracker for one made somewhere else.
	 * Switched off, the old rules come back: a card beside the chip could be played out for free.
	 */
	explicitConversion: true,
	/**
	 * Pickpocket, retooled for the locked pocket: once per game the Thief stashes an exposed card —
	 * hallway or pocket, never the party itself — in the deal's locked pocket, where it becomes a
	 * second flask of its own suit. The lock
	 * itself is the once-per-game record — spending it, by stash or by conversion, ends the offer —
	 * so no new state tracks it. It replaces the level-up swap, so the two are switched together.
	 */
	pickpocketCache: true,
};

export type ClauseName = keyof typeof CLAUSES;

export type DraftRole = 'kin' | 'class' | 'glyph' | 'consumable';

export const ROLE_LABEL: Record<DraftRole, string> = {
	kin: 'Kin trait · always on',
	class: 'Class skill · always on',
	glyph: 'Glyph spell · armed, spends on use, refreshes on level up',
	consumable: 'Flask · spent once; the slot stays spent until it is burned',
};

/**
 * The one-word reminder printed over each draft slot: four unfamiliar names tell a new player
 * nothing, but "kin, class, glyph, flask" says which slot is which at a glance.
 */
export const ROLE_WORD: Record<DraftRole, string> = {
	kin: 'kin',
	class: 'class',
	glyph: 'glyph',
	consumable: 'flask',
};

export interface Ability {
	name: string;
	text: string;
	/**
	 * The art that goes with it: a file name under `images/party/` with no extension. Optional because a
	 * promise-built card can name an ability the table never dealt; the slot's own role and suit still
	 * have a tile even then.
	 */
	tile?: string;
}

/**
 * Who the four kin are, by the suit of the kin card. The pairing is thematic before it is mechanical:
 * orcs swing clubs, elves have the pointed diamonds on their ears, humans scheme with a spade,
 * and dwarves hold the line with a heart. Behaviour is keyed on the kin's name, not on the suit,
 * so a kin and its card can be re-paired without touching a single rule.
 */
const KIN: Record<Suit, Ability> = {
	spades: {
		name: 'Human',
		tile: 'human',
		text: 'Intuition: ignore your lowest grave when calculating your level.',
	},
	hearts: {
		name: 'Dwarf',
		tile: 'dwarf',
		text: 'Constitution: the crawl opens with one pocket more than the track allows.',
	},
	clubs: {
		name: 'Orc',
		tile: 'orc',
		text: 'Aggression: slaying into the fullest grave inflicts no wounds.',
	},
	diamonds: {
		name: 'Elf',
		tile: 'elf',
		text: 'Perception: slay or reveal any card in a hallway whose cover is nothing but exposed number cards. Fog and face cards turn the shot aside.',
	},
};

const CLASSES: Record<Suit, Ability> = {
	spades: {
		name: 'Thief',
		tile: 'thief',
		text: "Pickpocket: once per game, stash an exposed hallway card in the ration slot — it becomes a second flask of its own suit. No king goes in. Click the ration slot, then the card, or drag the card straight onto it.",
	},
	hearts: {
		name: 'Priest',
		tile: 'priest',
		text: 'Bloodgift: every dig and every level up mends two wounds instead of one.',
	},
	clubs: {
		name: 'Fighter',
		tile: 'fighter',
		text: 'Powerstrike: send a card home skipping one missing rank.',
	},
	diamonds: {
		name: 'Wizard',
		tile: 'wizard',
		text: 'Dualcast: your flask slot holds a second glyph instead of a flask, spelling from its own suit. Both refresh on a level up, and a Mana Wraith drains them both.',
	},
};

const GLYPHS: Record<Suit, Ability> = {
	spades: {
		name: 'CYDSTEPP',
		tile: 'cydstepp',
		text: 'Arm to play a run your pockets could carry on top of a fogged card, as if it were an empty hallway. Also sets the boss down in an empty hallway, which spends it.',
	},
	hearts: {
		name: 'PISORF',
		tile: 'pisorf',
		text: 'Arm, then send a proper stack of two cards into one open pocket: two cards, two hearts.',
	},
	clubs: {
		name: 'BYSSEPS',
		tile: 'bysseps',
		text: 'Arm, then move a valid stack of any size, even one your pockets could not carry. Spent by that move.',
	},
	diamonds: {
		name: 'WEYTWUT',
		tile: 'weytwut',
		text: 'Arm, then choose two exposed cards: they trade places.',
	},
};

/** Miasma buries the mouth of a hallway rather than the whole lane: three heals, not a hallway's bank. */
export const MIASMA_REFOG_CARDS = 3;

const CONSUMABLES: Record<Suit, Ability> = {
	spades: {
		name: 'Remedy',
		tile: 'remedy',
		text: 'Arm, spent after your next action. Ignore the boss-suit power for that action: a slay, or a card stashed in a pocket.',
	},
	hearts: {
		name: 'Potion',
		tile: 'potion',
		text: 'Drink to mend every wound on the status track at once.',
	},
	clubs: {
		name: 'Miasma',
		tile: 'miasma',
		text: 'Arm, then turn the three bottommost unfogged cards of a hallway to fog. Fog already there does not count against the three, and the boss is not a card the spell can touch.',
	},
	diamonds: {
		name: 'Elixir',
		tile: 'elixir',
		text: "Spend to refresh and mend your glyph — the glyph's own wound, not another card's.",
	},
};

const ABILITY_TABLE: Record<DraftRole, Record<Suit, Ability>> = {
	kin: KIN,
	class: CLASSES,
	glyph: GLYPHS,
	consumable: CONSUMABLES,
};

/** The ability a role brings when its card is a given suit: the layout trellis reads all 256 parties. */
export function abilityFor(role: DraftRole, suit: Suit): Ability {
	return ABILITY_TABLE[role][suit];
}

/** The four roles in draw order: the party's cells, left to right. */
export const ROLES_BY_DRAW_ORDER: DraftRole[] = ['kin', 'class', 'glyph', 'consumable'];

/**
 * Loadout codes name the aspect, not the suit: the first letter of the drafted ability, so every
 * party reads distinctly. Kin and class read uppercase, glyph and item lowercase, e.g. `OFbe` for
 * Orc Fighter BYSSEPS Elixir. Within a role the letter is unique, so matching is case-insensitive.
 */
const ASPECT_LETTER: Record<DraftRole, Record<Suit, string>> = {
	kin: { spades: 'H', hearts: 'D', clubs: 'O', diamonds: 'E' },
	class: { spades: 'T', hearts: 'P', clubs: 'F', diamonds: 'W' },
	glyph: { spades: 'c', hearts: 'p', clubs: 'b', diamonds: 'w' },
	consumable: { spades: 'r', hearts: 'p', clubs: 'm', diamonds: 'e' },
};

/** The aspect letter a role brings when its card is a given suit. */
export function aspectLetterFor(role: DraftRole, suit: Suit): string {
	return ASPECT_LETTER[role][suit];
}

/** The suit an aspect letter names in a role, case-insensitive so typed codes need no shift key. */
export function suitForAspectLetter(role: DraftRole, letter: string): Suit | null {
	const upper = letter.toUpperCase();
	const table = ASPECT_LETTER[role];
	for (const suit of Object.keys(table) as Suit[]) {
		if (table[suit].toUpperCase() === upper) return suit;
	}
	return null;
}

/** A suit-key loadout like `cccd` read as the aspect code the trellis shows, e.g. `OFbe`. */
export function displayCodeForLoadout(loadout: string): string {
	const letters = [...loadout];
	return letters
		.map((letter, index) => {
			const role = ROLES_BY_DRAW_ORDER[index];
		if (!role) return letter;
		const suits: Record<string, Suit> = { h: 'hearts', c: 'clubs', d: 'diamonds', s: 'spades' };
		const suit = suits[letter.toLowerCase()];
		return suit ? ASPECT_LETTER[role][suit] : letter;
	})
		.join('');
}

/** An aspect code like `OFbe` read back as the suit-key loadout the corpus uses, e.g. `cssc`. */
export function suitLoadoutForDisplayCode(code: string): string | null {
	const letters = [...code];
	if (letters.length !== ROLES_BY_DRAW_ORDER.length) return null;
	const suits = letters.map((letter, index) => suitForAspectLetter(ROLES_BY_DRAW_ORDER[index]!, letter));
	if (suits.some((suit) => !suit)) return null;
	const bySuit: Record<Suit, string> = { hearts: 'h', clubs: 'c', diamonds: 'd', spades: 's' };
	return (suits as Suit[]).map((suit) => bySuit[suit]).join('');
}

export interface DraftCard {
	/** Free cell index, 0-3 by draw order. */
	cell: number;
	role: DraftRole;
	id: string;
	suit: Suit;
	name: string;
	text: string;
}

export type ArmedAbility = {
	kind: 'cydstepp' | 'pisorf' | 'weytwut' | 'remedy' | 'purity' | 'sack' | 'pickpocket';
	cell: number;
	first?: string;
};

/**
 * What a spent item slot will take on the action after the item leaves. `same` waits for the suit it lost,
 * `any` takes any card at all, and `other` takes any suit but the one that left.
 */
export type RestockTakes = 'same' | 'any' | 'other';

export interface TombState {
	game: FreeCell;
	seed: number;
	/** Card ids still face-down on the tableau. */
	hidden: string[];
	draft: DraftCard[];
	bossId: string | null;
	bossSuit: Suit | null;
	/**
	 * The Darkest Depths: the deal opened with all four kings in the party, so there is no boss and
	 * every suit's hazard is live. The order is the drafted suits in draw order (kin, class, glyph,
	 * flask) — both what the trellis tab dealt and what a replay needs to re-deal the same tomb.
	 */
	depthsOrder: [Suit, Suit, Suit, Suit] | null;
	/**
	 * The deal opened the Dwarf's extra pocket: the right-most free cell. It stands only while the Dwarf is
	 * face up, so a wound on him shuts it (see `stoneCell`) and healing him opens it again — the one
	 * pocket an hazard can take off the track.
	 */
	constitution: boolean;
	/**
	 * A locked pocket: a slot the deal opened shut, or one a bandit emptied, shut for the rest of the deal.
	 * The card the bandit took was shoved into a pocket rather than spent, so the slot is not a wound and not
	 * a conversion — nothing moves into it, and the chip still spends the slot itself for its mend.
	 */
	stone: boolean[];
	/**
	 * Where the Burn Counter stands: hero slots lie to its left, plain pockets to its right. The deal sets it
	 * just right of the party, or one step further when the deal's own pocket is locked, and only a conversion
	 * moves it — a bandit never does.
	 */
	chip: number;
	/** An exhausted cell: its ability is spent and the card lies on its side. Still counts as HP. */
	exhausted: boolean[];
	/**
	 * Wounds per free cell: how many of its cards lie face-down. A stack fills from the bottom up,
	 * and it is worth two hearts, so it takes two wounds and each needs a heal of its own.
	 */
	wounded: number[];
	won: boolean;
	/** The crawl ended on a blow the party could not afford: the card stays where it lies and the delver falls. */
	died: boolean;
	/** The card a fatal blow was aimed at — the one that stayed in the tomb, because the blow never landed. */
	fellTo: string | null;
	/** Golf total, set when the player leaves through the exit. */
	score: number | null;
	/** Armed abilities, one per slot: at most two, with at most one aiming spell. */
	armed: ArmedAbility[];
	/**
	 * A spent slot: feed it a card on the very next action to remake the item. The suit is the one
	 * that left, and `takes` is how wide the window is — a Thief's Pickpocket opened one that takes any
	 * card when the item was slain into a grave, or any other suit when it was played into the crypt. It
	 * is held on the window rather than read from the party, so the permission outlives even the class
	 * card itself being replaced.
	 */
	itemWindow: { cell: number; role: DraftRole; suit: Suit; takes: RestockTakes } | null;
	/**
	 * A balance harness pin, set only by `withSyntheticLoadout`: the suits the party is pinned to, for
	 * whatever roles were named. Null in every real game, and never read by the deal itself.
	 */
	synthetic: Partial<Record<DraftRole, Suit>> | null;
}

const rankOf = (rank: Rank) => getRankForCompare(rank) + 1;

function cardId(card: Card | null | undefined): string {
	return card ? shorthandCard(card) : '';
}

export function cardAt(game: FreeCell, location: CardLocation): Card | null {
	switch (location.fixture) {
		case 'cell':
			return game.cells[location.data[0]] ?? null;
		case 'foundation':
			return game.foundations[location.data[0]] ?? null;
		case 'cascade':
			return game.tableau[location.data[0]]?.[location.data[1]] ?? null;
		default:
			return null;
	}
}

/* ------------------------------------------------------------------ setup */

/** Small deterministic PRNG so a deal number always produces the same tomb. */
function seededShuffle<T>(items: T[], seed: number): T[] {
	let state = (seed || 1) >>> 0;
	const next = () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const out = [...items];
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(next() * (i + 1));
		[out[i], out[j]] = [out[j], out[i]];
	}
	return out;
}

export function randomTombSeed(): number {
	return 1 + Math.floor(Math.random() * 32000);
}

/**
 * The first king the dungeon shows: face-down kings (and undealt cards) are not revealed, and a king
 * still held by a hero slot is the party's rather than the dungeon's boss. The burn is its own moment
 * (`convertChip`): the first king it sets loose can take the throne where it lies, because a boss may
 * stand in a pocket as readily as a hallway.
 */
function firstRevealedKing(cards: Card[], hidden: string[]): Card | null {
	return (
		cards.find(
			(card) =>
				card.rank === 'king' &&
				card.location.fixture === 'cascade' &&
				!hidden.includes(cardId(card))
		) ?? null
	);
}

/** Whether the deal opened in the Darkest Depths: four kings drafted, no boss, every hazard live. */
export function isDarkestDepths(state: TombState): boolean {
	return state.depthsOrder !== null;
}

/**
 * Read the Depths order back off a draft of four kings, in draw order. A conversion empties a slot
 * for good, so this only answers while the party is whole — it is the backfill for records written
 * before the deal carried the flag, not the flag itself.
 */
export function depthsOrderOfDraft(draft: DraftCard[]): [Suit, Suit, Suit, Suit] | null {
	if (draft.length !== DRAFT_CELL_COUNT) return null;
	const sorted = [...draft].sort((a, b) => a.cell - b.cell);
	if (!sorted.every((entry) => entry.id[0] === 'K')) return null;
	return sorted.map((entry) => entry.suit) as [Suit, Suit, Suit, Suit];
}

/**
 * Deal the Darkest Depths on purpose: the four kings open the party in the chosen draw order and
 * everything else is a fresh shuffle, so each descent is its own tomb.
 */
export function dealDarkestDepths(
	order: [Suit, Suit, Suit, Suit],
	freeCells = FREE_CELL_COUNT.med,
	seed = randomTombSeed()
): TombState {
	return createTombState(seed, freeCells, order);
}

/**
 * A deal whose party is drafted into the first four cells and leaves `freeCells` cells open. The
 * seed alone decides the cards, so the same seed always deals the same board — with an
 * order given, the four kings open the party in that order instead, wherever the shuffle put them.
 */
export function createTombState(
	seed = randomTombSeed(),
	freeCells = FREE_CELL_COUNT.med,
	depthsOrder?: [Suit, Suit, Suit, Suit]
): TombState {
	let deck = seededShuffle(initializeDeckOfCards(), seed).map((card) => ({ ...card }));

	// The Depths, forced: lift the four kings out of the shuffle in the chosen order and deal them first.
	if (depthsOrder) {
		const royals: typeof deck = [];
		for (const suit of depthsOrder) {
			const at = deck.findIndex((card) => card.rank === 'king' && card.suit === suit);
			royals.push(...deck.splice(at, 1));
		}
		deck = [...royals, ...deck];
	}

	// Draft: the top four cards of the shuffled deck, in draw order. The roles are independent, so
	// suits may repeat — all 256 suit assignments are legal parties, and a physical deal is simply the
	// first four cards off the deck.
	const picks = deck.slice(0, DRAFT_CELL_COUNT);
	const rest = deck.slice(DRAFT_CELL_COUNT);

	// Four kings on top is the Darkest Depths, forced or dealt: no boss, and every hazard is live.
	const dealOrder =
		depthsOrder ??
		(picks.every((card) => card.rank === 'king')
			? (picks.map((card) => card.suit) as [Suit, Suit, Suit, Suit])
			: null);

	// The rest of the deck fills eight columns, row by row.
	const columns: Card[][] = Array.from({ length: TOMB_CASCADE_COUNT }, () => []);
	rest.forEach((card, index) => {
		const col = index % TOMB_CASCADE_COUNT;
		card.location = { fixture: 'cascade', data: [col, columns[col].length] };
		columns[col].push(card);
	});
	picks.forEach((card, index) => {
		card.location = { fixture: 'cell', data: [index] };
	});

	const cards = [...picks, ...rest];
	// A Dwarf's Constitution opens the crawl one pocket wider than the track allows.
	const constitution = CLAUSES.dwarfConstitution && ABILITY_TABLE.kin[picks[0].suit].name === 'Dwarf';
	const cellCount = DRAFT_CELL_COUNT + freeCells + (constitution ? 1 : 0);
	const game = new FreeCell({ cellCount, cascadeCount: TOMB_CASCADE_COUNT, cards });

	// The deal's own locked pocket: the first free cell, shut until the chip spends it. The chip stands one
	// step right of the party so that pocket is the one beside it, which is where a conversion reaches.
	const stone = new Array<boolean>(cellCount).fill(false);
	if (CLAUSES.lockedPocket && cellCount > DRAFT_CELL_COUNT) stone[DRAFT_CELL_COUNT] = true;
	const chip = DRAFT_CELL_COUNT + (stone[DRAFT_CELL_COUNT] ? 1 : 0);

	// Fog of war: row 1 (the bottom of each column, the row you can actually touch) is face up.
	const hidden: string[] = [];
	columns.forEach((column) => {
		column.forEach((card, i) => {
			if ((column.length - 1 - i) % 2 === 1) hidden.push(cardId(card));
		});
	});

	// The boss is the first king the tableau reveals: a king dealt under the fog does not count
	// until the fog lifts off it, and a drafted king is a party member rather than the dungeon's
	// boss, so a deal can start with no boss at all.
	const bossCard = firstRevealedKing(cards, hidden);

	const draft: DraftCard[] = picks.map((card, i) => {
		const role = ROLES_BY_DRAW_ORDER[i];
		const ability = abilityFor(role, card.suit);
		return { cell: i, role, id: cardId(card), suit: card.suit, name: ability.name, text: ability.text };
	});
	// A Wizard's Dualcast makes the item slot a second glyph: it spells from its own suit, so it wears
	// the glyph's name on the board rather than an item's.
	if (CLAUSES.wizardDualcast && draft.some((entry) => entry.role === 'class' && entry.name === 'Wizard')) {
		const item = draft.find((entry) => entry.role === 'consumable');
		if (item) {
			const glyph = GLYPHS[item.suit];
			item.name = glyph.name;
			item.text = glyph.text;
		}
	}

	return {
		game,
		seed,
		hidden,
		depthsOrder: dealOrder,
		draft,
		bossId: bossCard ? cardId(bossCard) : null,
		bossSuit: bossCard ? bossCard.suit : null,
		exhausted: new Array(cellCount).fill(false),
		wounded: new Array(cellCount).fill(0),
		won: false,
		died: false,
		fellTo: null,
		score: null,
		constitution,
		stone,
		chip,
																				armed: [],
			itemWindow: null,
			synthetic: null,
	};
}

const SUIT_BY_LETTER: Record<string, Suit> = { h: 'hearts', c: 'clubs', d: 'diamonds', s: 'spades' };
/** A role left as `*` keeps whatever the deal drafted there, so a pin can name just one slot. */
const PIN_WILDCARDS = ['*', '-'];

/**
 * A balance harness, never used by the game: pin any of the party's four suits so one deal can be
 * played by different parties.
 *
 * `ssss` pins all four roles; `s***` pins the kin and leaves the class, glyph and item exactly as the
 * deal drafted them, which is the usual mode — it compares kin on one board without also comparing
 * four other abilities at the same time. A wildcard role keeps its dealt card and its dealt ability.
 *
 * The cards never move. The same four sit in the same cells with the same ranks, and the tableau, the
 * fog and the boss are the deal's — only the abilities the named cells confer change. Two runs over
 * one seed therefore differ in exactly the roles that were pinned. A slot restocked later keeps its
 * pinned suit rather than taking the fed card's, so a long line does not drift off the pin mid-run.
 */
export function withSyntheticLoadout(state: TombState, loadout: string): TombState {
	const letters = [...loadout.trim().toLowerCase()];
	if (letters.length !== DRAFT_CELL_COUNT)
		throw new Error(`a loadout is ${DRAFT_CELL_COUNT} letters, got "${loadout}"`);
	const synthetic: Partial<Record<DraftRole, Suit>> = {};
	letters.forEach((letter, index) => {
		if (PIN_WILDCARDS.includes(letter)) return;
		const suit = SUIT_BY_LETTER[letter];
		if (!suit) throw new Error(`unknown suit "${letter}" in loadout "${loadout}"`);
		synthetic[ROLES_BY_DRAW_ORDER[index]] = suit;
	});
	const draft = state.draft.map((entry) => {
		const suit = synthetic[entry.role];
		if (!suit) return entry;
		const ability = ABILITY_TABLE[entry.role][suit];
		return { ...entry, suit, name: ability.name, text: ability.text };
	});
	// Pinning a Wizard's class makes the item slot a glyph, and pinning it away makes it an item again.
	const settled = draft.map((entry) => {
		if (entry.role !== 'consumable') return entry;
		const spell = CLAUSES.wizardDualcast && draft.some((other) => other.role === 'class' && other.name === 'Wizard');
		const ability = spell ? GLYPHS[entry.suit] : ABILITY_TABLE.consumable[entry.suit];
		return { ...entry, name: ability.name, text: ability.text };
	});
	return cloneWith(state, { synthetic, draft: settled });
}

/* --------------------------------------------------------------- reading */

export function isFaceDown(state: TombState, card: Card): boolean {
	return state.hidden.includes(cardId(card));
}

export function draftAt(state: TombState, cell: number): DraftCard | undefined {
	return state.draft.find((entry) => entry.cell === cell);
}

export function hasPassive(state: TombState, name: string): boolean {
	// A wounded passive is face-down and locked: it does nothing until it is healed.
	return state.draft.some(
		(entry) => entry.name === name && (entry.role === 'kin' || entry.role === 'class') && !state.wounded[entry.cell]
	);
}

/**
 * A Wizard's Dualcast: the item slot is a second glyph, holding the spell of the card's own suit. Both
 * refresh on a level up and both are drained by a Mana Wraith, so everything that reads "the glyph" reads
 * this pair of slots.
 */
export function isDualcastItem(state: TombState, entry: DraftCard): boolean {
	return CLAUSES.wizardDualcast && entry.role === 'consumable' && hasPassive(state, 'Wizard');
}

/**
 * What a drafted slot answers to right now. Dualcast is a live reading of the party rather than something
 * baked into the draft when it was dealt: the moment the Wizard is stoned his pocket is an item again,
 * carrying whatever exhaustion it already had, and it spells again the moment his wound is healed. Every
 * reader of a slot's ability — the board, the arm, the glyph checks — goes through here, so the name and
 * the rules cannot disagree.
 */
export function draftAbility(state: TombState, entry: DraftCard): Ability {
	if (entry.role !== 'consumable' || !CLAUSES.wizardDualcast) return entry;
	const item = CONSUMABLES[entry.suit];
	const glyph = GLYPHS[entry.suit];
	// A slot is stored under the name the deal gave it — the glyph's while a Wizard stood, the item's
	// otherwise — so those two names are the pair this pocket can answer to, and Dualcast says which of
	// them it is right now. A party built by hand may name any item on any suit; that name is what it is.
	if (entry.name !== item.name && entry.name !== glyph.name) return entry;
	return isDualcastItem(state, entry) ? glyph : item;
}

export function hasGlyph(state: TombState, name: string): boolean {
	return state.draft.some(
		(entry) =>
			(entry.role === 'glyph' || isDualcastItem(state, entry)) &&
			!state.wounded[entry.cell] &&
			draftAbility(state, entry).name === name
	);
}

/** The level the rules allow: a cap keeps the high cards biting, and 0 means no ceiling at all. */
function cappedLevel(level: number): number {
	return TOMB_RULES.levelCap > 0 ? Math.min(level, TOMB_RULES.levelCap) : level;
}

export function playerLevel(game: FreeCell): number {
	// The delver starts at level 1, and the level is one above the rank every suit has reached. A pile
	// is read by its highest card, since any delver can slide a lower one underneath, and an empty pile
	// has reached nothing at all: the four aces together are the first level up, and every rank all
	// four piles complete after that is another.
	const ranks = (['spades', 'hearts', 'clubs', 'diamonds'] as Suit[]).map((suit) =>
		game.cards
			.filter((card) => card.location.fixture === 'foundation' && card.suit === suit)
			.reduce((top, card) => Math.max(top, rankOf(card.rank)), 0)
	);
	return cappedLevel(1 + Math.min(...ranks));
}

export function currentLevel(state: TombState): number {
	const level = playerLevel(state.game);
	if (!CLAUSES.humanLevel || !hasPassive(state, 'Human')) return level;
	// A Human ignores the lowest grave, so one lagging suit stops holding him back: with three suits
	// ahead of the slowest one, he is a level higher than anyone else would be.
	const ranks = (['spades', 'hearts', 'clubs', 'diamonds'] as Suit[]).map((suit) => foundationTopRank(state, suit));
	const sorted = ranks.sort((a, b) => a - b);
	return cappedLevel(1 + (sorted[1] ?? 0));
}

/**
 * The graves where the next card home is a level up. The level is read off the lowest grave — or the
 * second lowest, for a Human, who ignores the first — so only the grave holding that number back can
 * lift it: put a card on any other and the same grave counts next time. A tie at the bottom lifts
 * nothing, and a grave already at its king can take no card at all. The next card home is the highest
 * rank the grave can take, which is not always the one right above it (see `graveReach`).
 */
const GRAVE_SUITS: Suit[] = ['spades', 'hearts', 'clubs', 'diamonds'];

/** The level a set of grave tops reads in this party's hands: the lowest of the four, the second for a Human. */
function levelOfRanks(state: TombState, ranks: number[]): number {
	const sorted = [...ranks].sort((a, b) => a - b);
	const human = CLAUSES.humanLevel && hasPassive(state, 'Human');
	return cappedLevel(1 + (human ? (sorted[1] ?? 0) : (sorted[0] ?? 0)));
}

export function levelUpGraves(state: TombState): Suit[] {
	const ranks = GRAVE_SUITS.map((suit) => foundationTopRank(state, suit));
	const level = levelOfRanks(state, ranks);
	return GRAVE_SUITS.filter((suit, index) => {
		const reach = graveReach(state, suit);
		if (reach <= ranks[index]) return false;
		const raised = [...ranks];
		raised[index] = reach;
		return levelOfRanks(state, raised) > level;
	});
}

/**
 * Whether sending this one card home completes a rank, which is the blow a bandit cannot answer. A pile reads
 * by its highest card, so a card slid under a higher one lifts nothing. Asked about the card in hand rather
 * than about the next card each grave could take, which is the question `levelUpGraves` answers.
 */
export function levelsUpOnSlay(state: TombState, card: Card): boolean {
	const index = GRAVE_SUITS.indexOf(card.suit);
	if (index < 0) return false;
	const ranks = GRAVE_SUITS.map((suit) => foundationTopRank(state, suit));
	const raised = [...ranks];
	raised[index] = Math.max(raised[index], rankOf(card.rank));
	return levelOfRanks(state, raised) > levelOfRanks(state, ranks);
}

export function isBoss(state: TombState, card: Card): boolean {
	return !!state.bossId && cardId(card) === state.bossId;
}

/**
 * Boss minions: the boss suit, ace through queen, excluding the boss king itself. In the Darkest
 * Depths there is no boss, so every ace through queen is a minion of its own suit instead.
 */
export function isBossMinion(state: TombState, card: Card): boolean {
	return (
		!!(state.bossSuit || state.depthsOrder) &&
		(state.depthsOrder ? true : card.suit === state.bossSuit) &&
		!isBoss(state, card) &&
		getRankForCompare(card.rank) <= getRankForCompare('queen')
	);
}

/**
 * Cards that carry a monster power. The boss suit's court always does, and with `kingPowers` every king
 * does too, whatever suit the run dealt — a spade king in a club tomb is a Skeleton's king, and terrifies too.
 * The power always comes from the boss suit: one aura per deal, worn by the court and the lesser kings.
 */
export function carriesPower(state: TombState, card: Card): boolean {
	if (isBossMinion(state, card)) return true;
	return CLAUSES.kingPowers && card.rank === 'king';
}

/**
 * The suit whose hazard a card carries: its own in the Darkest Depths, the boss's everywhere else.
 * Null when the card carries no power at all.
 */
export function hazardSuit(state: TombState, card: Card): Suit | null {
	if (!carriesPower(state, card)) return null;
	return state.depthsOrder ? card.suit : state.bossSuit;
}

/**
 * The art a card's note carries, as a path under `images/` with no extension — or nothing for a card
 * whose face is down. A drafted card wears the party's own art (the kin's species, the class's weapon,
 * the glyph's spell, the flask); a card that carries the tomb's hazard wears its monster; plain filler
 * wears a rat. An off-suit king takes the tomb's monster and not its own suit's: a spade General in a
 * clubs tomb is a Skeleton's General, so it wears the Skeleton.
 *
 * The paths name their folder because the art lives in two: a card's own ability under `party/`, the
 * tomb's creatures under `monsters/`. The note builds `images/<sprite>.png` from this string, so it is
 * the one place the pane's art has to be kept in step with the files (see the info-pane art test).
 */
export function cardSprite(state: TombState, card: Card, down = false): string | undefined {
	if (down) return undefined;
	// A drafted card is the party, not the board: its slot's ability names the art it wears.
	const entry = card.location.fixture === 'cell' ? draftAt(state, card.location.data[0]) : undefined;
	if (entry && entry.id === cardId(card)) {
		const ability = draftAbility(state, entry);
		return `party/${ability.tile ?? abilityFor(entry.role, entry.suit).tile}`;
	}
	if (!carriesPower(state, card)) return 'monsters/rat';
	// The suit is not the file name: a Mana Wraith is drawn with `wraith.png`, so the monster names
	// its own tile rather than the note deriving one from the suit.
	const suit = state.depthsOrder ? card.suit : state.bossSuit;
	return suit ? `monsters/${MONSTERS[suit].tile}` : undefined;
}

/**
 * Monster types: the flavour behind each boss suit, the power that suit's cards carry, and the boss who
 * wears it. The names are the ones the monsters answer to, borrowed rather than invented. `tile` is the
 * art that goes with each of them, a file name under `images/monsters/` with no extension.
 */
export const MONSTERS: Record<
	Suit,
	{ name: string; tile: string; boss: string; blurb: string; power: string; text: string }
> = {
	clubs: {
		name: 'Skeleton',
		tile: 'skeleton',
		boss: 'Xylo',
		blurb: 'A corpse-soldier that keeps fighting after death.',
		power: 'Terrify',
		text: 'until a General has been slain, slaying or stashing this deals 1 extra wound.',
	},
		hearts: {
		name: 'Gorgon',
		tile: 'gorgon',
		boss: 'Medusa',
		blurb: 'A gorgon whose gaze weighs down the living.',
		power: 'Petrify',
		text: 'slaying or stashing this wounds your kin and class, one card each from the left, and stops at the class.',
	},
	spades: {
		name: 'Bandit',
		tile: 'bandit',
		boss: 'Tomithy Longdall',
		blurb: 'A scallywag looking to loot the tomb.',
		power: 'Muggify',
		text: 'slaying or stashing this shoves the card nearest the tracker into the first free pocket to its right, and locks the slot it leaves. With nowhere to shove, it wounds that card instead, and the pocket the bandit itself leaves is no room: the shove needs a pocket the tomb already had. Whiffed by a wound over that card.',
	},
	diamonds: {
		name: 'Mana Wraith',
		tile: 'wraith',
		boss: 'Tormented One',
		blurb: 'A mana wraith that drinks the spells out of your hand.',
		power: 'Nullify',
		text: 'slaying this nullifies your spell slot: the Glyph is exhausted and wounded.',
	},
};

/**
 * What the status bar calls the place you are in: the type of tomb and the monsters that fill it, rather
 * than the boss's name, which is a phrase too long for a bar that is already reading out a level, hearts,
 * moves and gold. The boss keeps its own name in the tooltip on its card.
 */
export const TOMBS: Record<Suit, string> = {
	clubs: 'Sepulcher of Skeletons',
	hearts: 'Grotto of Gorgons',
	spades: 'Barrow of Bandits',
	diamonds: 'Warren of Wraiths',
};

/** The aura is off while a Remedy is armed: the action it covers ignores the power, kill or park. */
export function auraActive(state: TombState): boolean {
	return !state.armed.some((arm) => arm.kind === 'remedy');
}

/** Whether an armed ability of this kind is waiting. */
export function hasArm(state: TombState, kind: ArmedAbility['kind']): boolean {
	return state.armed.some((arm) => arm.kind === kind);
}

/** The armed ability in this cell, if any. */
export function armInCell(state: TombState, cell: number): ArmedAbility | undefined {
	return state.armed.find((arm) => arm.cell === cell);
}

/** The armed kind an ability name casts, if it arms at all. */
export function kindForAbilityName(name: string): ArmedAbility['kind'] | null {
	switch (name) {
		case 'Remedy':
			return 'remedy';
		case 'CYDSTEPP':
			return 'cydstepp';
		case 'Sack':
		case 'BYSSEPS':
			return 'sack';
		case 'Miasma':
		case 'Purity':
			return 'purity';
		case 'PISORF':
			return 'pisorf';
		case 'WEYTWUT':
			return 'weytwut';
		default:
			return null;
	}
}

/** Spells that need aiming clicks; remedy and sack wait for the action instead. */
export function isAimingKind(kind: ArmedAbility['kind']): boolean {
	return kind !== 'remedy' && kind !== 'sack';
}

/** Cards in one free cell, bottom first: a PISORF stack puts two cards in the same cell. */
export function cellCards(state: TombState, cell: number): Card[] {
	return state.game.cards
		.filter((card) => card.location.fixture === 'cell' && card.location.data[0] === cell)
		.sort((a, b) => (a.location.data[1] ?? 0) - (b.location.data[1] ?? 0));
}

/** Face-up cards in a cell: the heart bar is made of cards, not slots. */
export function faceUp(state: TombState, cell: number): number {
	const cards = CLAUSES.pisorfStack ? cellCards(state, cell).length : Math.min(1, cellCards(state, cell).length);
	return Math.max(0, cards - Math.min(state.wounded[cell], cards));
}

/** The face-down cards of a cell: wounds fill a stack from the bottom up. */
export function woundedCards(state: TombState, cell: number): Card[] {
	const cards = cellCards(state, cell);
	return cards.slice(0, Math.min(cards.length, state.wounded[cell]));
}

/** Only the card on top can be touched, so only its wound locks the cell. */
/**
 * The cards that just turned face-down, so the board can turn them over with the same animation
 * the fog uses. Wounds are paid from the right edge of the track, one card per point.
 */
export function newlyWounded(before: TombState, after: TombState): string[] {
	return before.wounded.flatMap((count, i) => {
		const stack = cellCards(after, i);
		const down = Math.min(stack.length, after.wounded[i] ?? 0);
		if (down <= count) return [];
		const card = stack[down - 1];
		return card ? [shorthandCard(card)] : [];
	});
}

/**
 * The cards that just came back face-up, so the board can turn them over with the same animation a
 * wound uses, run the other way. Healing runs left to right, one card per point healed.
 */
export function newlyHealed(before: TombState, after: TombState): string[] {
	return before.wounded.flatMap((count, i) => {
		const stack = cellCards(after, i);
		const down = Math.min(stack.length, after.wounded[i] ?? 0);
		if (down >= count) return [];
		return stack.slice(down, Math.min(count, stack.length)).map((card) => shorthandCard(card));
	});
}

/**
 * The track cards exploring a fogged card would turn back face up. Hovering the fog reads this out
 * the way hovering a kill reads out its wounds: the dig's mending is known before the action is spent.
 */
export function healPreview(state: TombState, from: CardLocation): string[] {
	if (!canRevealFaceDown(state, from)) return [];
	// A Priest's Bloodgift mends two cells a dig; anyone else mends one.
	const { wounded } = heal(state, hasPassive(state, 'Priest') ? 2 : 1);
	return newlyHealed(state, cloneWith(state, { wounded }));
}

export function cellTopWounded(state: TombState, cell: number): boolean {
	const cards = cellCards(state, cell).length;
	return cards > 0 && state.wounded[cell] >= cards;
}

export function verticalCells(state: TombState): number[] {
	return state.game.cells
		.map((card, index) => ({ card, index }))
		.filter(({ card, index }) => !!card && faceUp(state, index) > 0)
		.map(({ index }) => index);
}

/** A cell holding a stack of two cards is worth two hearts while it lasts. */
export function stackedCells(state: TombState): number {
	if (!CLAUSES.pisorfStack) return 0;
	return state.game.cells.filter((_, index) => cellCards(state, index).length > 1).length;
}

export function maxHp(state: TombState): number {
	return state.game.cells.length + stackedCells(state);
}

export function emptyCells(state: TombState): number[] {
	return state.game.cells
		.map((card, index) => (card ? -1 : index))
		.filter((index) => index >= 0 && !shutPocket(state, index));
}

export function hp(state: TombState): number {
	return state.game.cells.reduce((total, _, index) => total + faceUp(state, index), 0);
}

/** Kings other than the boss that are already home. */
export function kingsHome(state: TombState): number {
	return state.game.cards.filter(
		(card) => card.location.fixture === 'foundation' && card.rank === 'king' && cardId(card) !== state.bossId
	).length;
}

/** Every king on a foundation, boss included. */
export function kingsOnFoundation(state: TombState): number {
	return state.game.cards.filter((card) => card.location.fixture === 'foundation' && card.rank === 'king').length;
}

/** The boss is frozen until at least one other king has been killed. */
export function bossUnlocked(state: TombState): boolean {
	return kingsHome(state) >= 1;
}

export function bossSlain(state: TombState): boolean {
	const boss = state.bossId ? state.game.cards.find((card) => cardId(card) === state.bossId) : undefined;
	return boss?.location.fixture === 'foundation';
}


/**
 * The track a state was dealt on: med, always, whatever cell count an old board was dealt with.
 */
/**
 * The ceiling on one blow: whatever the table is set to, which is nothing on the baseline. A capped
 * blow still zeroes under Bounty after the cap, so a free kill stays free.
 */
export function damageCapOf(state: TombState): number {
	return TOMB_RULES.levelDamageCap;
}

export function difficultyOf(_state: TombState): Difficulty {
	// One track: anything dealt reads med, whatever its cell count.
	return 'med';
}

/**
 	 * Whether a wounded card may still be slain straight to its foundation. Never: the wound has to be
	 * healed face up first.
 */
export function woundedCanGoHome(state: TombState): boolean {
	return false;
}

/** The boss stands behind its Generals: no party reaches it until another king is home. */
export function bossProtected(state: TombState): boolean {
	return !bossUnlocked(state);
}

function frozenBoss(state: TombState, card: Card): boolean {
	return isBoss(state, card) && bossProtected(state);
}

/** The four glyphs that move a card rather than wound, heal or arm something else. */
const MOVING_GLYPHS = new Set(['sack', 'cydstepp', 'pisorf', 'weytwut']);

/**
 * Indomitable: no hand ever moves the boss, not even after a General falls — that lifts only his
 * invulnerability. A movement glyph is the one thing that shifts him. A run can carry him, so every
 * card of a run is checked rather than just its top.
 */
export function immobileBoss(state: TombState, card: Card): boolean {
	if (!isBoss(state, card)) return false;
	const kind: string | undefined = state.armed.find((arm) => MOVING_GLYPHS.has(arm.kind))?.kind;
	return !(TOMB_RULES.glyphMoveBoss && kind !== undefined && MOVING_GLYPHS.has(kind));
}

/**
 * The grave a suit owns. Each grave is engraved with its suit, so the card has to come home to the pile its
 * pip names rather than to whichever grave happens to be empty: a heart ace landing on the clubs grave left
 * the pip naming a suit the pile would never hold, and the skip chevrons over an empty grave then read as a
 * climb with nothing to say which suit was climbing. Foundations are kept in suit order everywhere the board
 * is read (`boardstate` seeds an already-home deck the same way), so this is the index they were always drawn
 * in — the piles simply hold the suit they advertise.
 */
export function foundationIndexOf(suit: Suit): number {
	return SuitList.indexOf(suit);
}	export function foundationTopRank(state: TombState, suit: Suit): number {
		// A pile can hold more than one card (any delver slides low cards underneath): the top is the highest.
		return state.game.cards
			.filter((card) => card.location.fixture === 'foundation' && card.suit === suit)
			.reduce((top, card) => Math.max(top, rankOf(card.rank)), 0);
	}/**
 * The one pile Aggression pays for: it has to be the outright highest, so a tie is not a lead. A
 * finished pile (a king on top) still leads, so the first suit home ends the passive for the run:
 * there is no exception for a grave that is already full.
 */
export function leadingFoundation(state: TombState, suit: Suit): boolean {
	const top = foundationTopRank(state, suit);
	return state.game.foundations.every((card) => {
		// its own pile is the measure, not a rival
		if (!card || card.suit === suit) return true;
		return foundationTopRank(state, card.suit) < top;
	});
}

/**
 * Phantom rank: a drafted card still sitting in a free cell counts as already home, so the next
 * rank of that suit may be built even though the drafted card never touched the foundation. A
 * drafted card never comes home, so the pile has to pass over it, and it passes over a *run* of
 * them: with a drafted three and a drafted four above a two, it is waiting for the five. Two
 * drafted cards that are not consecutive are not a run — above a two, a drafted three and five
 * still leave the four as the card the pile waits for.
 */
export function phantomRank(state: TombState, suit: Suit, ignore?: string): number {
	const drafted = state.draft.flatMap((entry) => {
		if (entry.suit !== suit || entry.id === ignore) return [];
		const card = state.game.cards.find((candidate) => cardId(candidate) === entry.id);
		return card ? [rankOf(card.rank)] : [];
	});
	let rank = foundationTopRank(state, suit);
	while (drafted.includes(rank + 1)) rank += 1;
	return rank;
}

export function phantomCard(state: TombState, suit: Suit, ignore?: string): Card | null {
	const rank = phantomRank(state, suit, ignore);
	if (rank <= foundationTopRank(state, suit)) return null;
	return state.game.cards.find((card) => card.suit === suit && rankOf(card.rank) === rank) ?? null;
}

/**
 * How high this grave can be landed on in one card. Anyone may slide a lower card under a pile, and a
 * Fighter may open the rank above a gap, so a landing can come as high as `top + gap`; the run of
 * drafted cards the pile has passed over moves the landing up with it, because those ranks can never
 * come home. The pile reads its highest card, so this is also the rank it would be read at.
 */
export function graveReach(state: TombState, suit: Suit, ignore?: string): number {
	const top = foundationTopRank(state, suit);
	const passed = phantomRank(state, suit, ignore) - top;
	const gap = hasPassive(state, 'Fighter') ? 2 : 1;
	return Math.min(13, top + passed + gap);
}

/* ------------------------------------------------------------ move rules */

export function tombRun(state: TombState, from: CardLocation): Card[] {
	if (from.fixture !== 'cascade') {
		const card = cardAt(state.game, from);
		return card ? [card] : [];
	}
	const column = state.game.tableau[from.data[0]] ?? [];
	const card = column[from.data[1]];
	if (!card || isFaceDown(state, card)) return [];
	const run = [card];
	for (let i = from.data[1]; i < column.length - 1; i++) {
		const lower = column[i];
		const next = column[i + 1];
		if (isFaceDown(state, next)) break;
		if (getRankForCompare(next.rank) !== getRankForCompare(lower.rank) - 1) break;
		if (isRed(next.suit) === isRed(lower.suit)) break;
		run.push(next);
	}
	return run;
}

function runReachesBottom(state: TombState, from: CardLocation, run: Card[]): boolean {
	if (from.fixture !== 'cascade' || !run.length) return false;
	const column = state.game.tableau[from.data[0]] ?? [];
	return run[run.length - 1] === column[column.length - 1];
}

/**
     * The Burn Counter's boundary: hero slots sit to its left, plain pockets to its right. Under the explicit
 * burn the counter keeps its own mark and only a burn moves it — the deal sets it beside the party
	 * (one step further when the first free pocket opens locked), and a bandit that empties a slot leaves it
	 * where it stands. The legacy path derives it from the draft, since nothing else moved it.
	 */
export function chipBoundary(state: TombState): number {
	if (CLAUSES.explicitConversion) return state.chip;
	const drafted = state.draft.reduce((highest, entry) => Math.max(highest, entry.cell), -1) + 1;
	const pending = state.itemWindow ? state.itemWindow.cell + 1 : 0;
	return Math.max(drafted, pending);
}

	/**
	 * The one slot that may leave play: the one the chip has reached. It holds an aspect, or a locked pocket the
	 * deal or a bandit left behind — the chip spends either. Under the legacy rules it is simply the furthest
	 * aspect left.
	 */
export function convertibleCell(state: TombState): number {
	if (CLAUSES.explicitConversion) return chipBoundary(state) - 1;
	return state.draft.reduce((highest, entry) => Math.max(highest, entry.cell), -1);
}

/** The hero slot the chip has reached: the one a conversion would spend. */
export function conversionTarget(state: TombState): DraftCard | undefined {
	const cell = convertibleCell(state);
	return cell >= 0 ? draftAt(state, cell) : undefined;
}

	/**
	 * The first pocket a bandit could shove an aspect into: the nearest empty one to its right. A locked pocket
	 * takes nothing in, the same as the Dwarf's, so the search walks past one.
	 *
	 * `vacated` is the pocket a slain carrier just left. It is empty by the time the hazard is paid, but the
	 * bandit did not have it when the blow opened, so the shove may not use it: a bandit slain in a pocket
	 * wounds the aspect instead of evicting it into the hole its own body made.
	 */
export function burglarizePocket(state: TombState, slot: number, vacated?: number): number | null {
	for (let cell = slot + 1; cell < state.game.cells.length; cell++) {
		if (cell === vacated) continue;
		if (!state.game.cells[cell] && !shutPocket(state, cell)) return cell;
	}
	return null;
}

/**
 	 * The hero slot Muggify reaches: the one nearest the counter that still holds an unwounded card. What happens
 * to that card depends on the track — shoved into the first free pocket to its right, or, with nowhere to put
 * it, wounded where it stands — so the card is the target either way. Shared with the interface, which marks
 * the card itself: unlike a conversion, the card is what is touched.
 */
export function burglarizeTarget(state: TombState): DraftCard | undefined {
	const slot = state.draft.reduce((highest, entry) => Math.max(highest, entry.cell), -1);
	if (slot < 0 || !state.game.cells[slot] || cellTopWounded(state, slot)) return undefined;
	return draftAt(state, slot);
}

/**
   * Whether the Burn Counter itself can be clicked: a live, unwounded hero slot beside it, under the explicit rule.
 * A wound locks the aspect — the conversion cannot spend a face-down card, and neither can a bandit.
 */
export function canConvert(state: TombState): boolean {
	if (!CLAUSES.explicitConversion || state.won || state.itemWindow) return false;
	const cell = convertibleCell(state);
	if (cell < 0) return false;
	// A locked pocket has no aspect in it to lock: the chip still spends the slot, for the mend alone. A wound
	// is the one thing that locks a conversion.
	if (lockedCell(state, cell)) return true;
	if (!state.game.cells[cell]) return false;
	return !cellTopWounded(state, cell);
}

/**
   * The burn, made by hand: click the Burn Counter and the hero slot beside it is spent for good. Its
 * ability is gone, the slot turns into a plain pocket, the counter walks one step left and the track mends one
 * wound as a bonus. The card stays where it lies — a plain card in the pocket, free to go home like any
 * other — so the price is always an ability, never a heart.
 */
/**
 * The cards a conversion would turn face up, so the board can price the chip before it is clicked —
 * the same courtesy a dig's hover gets.
 */
export function conversionHeals(state: TombState): string[] {
	if (!canConvert(state)) return [];
	const { wounded } = heal(state, TOMB_RULES.conversionHeal);
	return newlyHealed(state, cloneWith(state, { wounded }));
}

// Lineage, for maintainers only: this is Desktop Dungeons' item conversion — an item spent for the
// crawl's good, here a wound mended. Player-facing copy never says so; it just says burn.
export function convertChip(state: TombState, mend = true): TombState | null {
	if (!canConvert(state)) return null;
	const cell = convertibleCell(state);
	const entry = draftAt(state, cell);
	const exhausted = [...state.exhausted];
	exhausted[cell] = false;
	// A locked pocket is spent with the slot: it is plain from here on, whether the deal or a bandit shut it.
	const stone = [...state.stone];
	stone[cell] = false;
	// A hazard's own burn is paid without the mend: it is a price, not a trade.
	const wounded = mend ? heal(state, TOMB_RULES.conversionHeal).wounded : state.wounded;
	// Nothing goes home, so no level can lift here; settle still runs because it is where the party's own
	// state is read once the slot is gone — a converted Dwarf closes the pocket his Constitution opened.
	const next = settle(
		cloneWith(state, {
			draft: entry ? consumeDraft(state, cell) : state.draft,
			exhausted,
			stone,
			wounded,
			chip: state.chip - 1,
			armed: state.armed.filter((arm) => arm.cell !== cell),
			itemWindow: null,
		}),
		currentLevel(state)
	);
	// The burn sets a king loose: with no boss shown yet, the first one out of a hero slot takes the
	// throne where it lies. A boss may stand in a pocket as readily as a hallway — a glyph can set it
	// there — so the card is not made to reach the board first. Read the card, not the aspect: a
	// synthetic loadout pins the ability's suit, while the boss is the card's own suit.
	const released = cardAt(next.game, { fixture: 'cell', data: [cell] });
	const crowned =
		released?.rank === 'king' && !next.bossId && !next.depthsOrder
			? cloneWith(next, { bossId: cardId(released), bossSuit: released.suit })
			: next;
	return spendArmedItem(crowned);
}

/**
 * A plain pocket (to the right of the chip) hands its card back like FreeCell does: it builds
   * onto a column, waits in another pocket, or goes home. A hero slot may leave only once the chip
 * reaches it, because conversions run in order — and a card played out that way is spent for good.
 * A wound locks either kind until it is healed.
 */
export function cellCardMovable(state: TombState, cell: number): boolean {
	const card = state.game.cells[cell];
	// Constitution's pocket is one-way while the Dwarf is down: the card in it still plays out like any other —
	// a build, another pocket, a restock, its grave — and only the pocket itself is shut. What refuses
	// new cards is `canBuildOn` and `emptyCells`, not this.
	// Only a wound locks a cell: a spent card can still be picked up and played.
	if (!card || cellTopWounded(state, cell)) return false;
	if (!draftAt(state, cell)) return true;
	// The explicit conversion: a hero slot is not a card you can pick up at all. Click the chip, and the
	// plain card it leaves behind moves like every other card on the track.
	if (CLAUSES.explicitConversion) return false;
	return cell === convertibleCell(state);
}

/** The column a click lands on whose top card is still fog. */
function foggedColumn(state: TombState, location: CardLocation): number | null {
	if (location.fixture !== 'cascade') return null;
	const column = state.game.tableau[location.data[0]] ?? [];
	const top = column[column.length - 1];
	return top && isFaceDown(state, top) ? location.data[0] : null;
}

/**
 * CYDSTEPP buys one illegal play: an exposed run may be laid on top of a face-down card, which
 * normally blocks its whole column. The fog then stays face-down, buried for good. The run is a
 * normal supermove, so the free cells still have to carry it — the spell buys the fog, not a longer arm.
 */
export function cydsteppCanBury(state: TombState, cards: Card[], to: CardLocation): boolean {
	if (!hasArm(state, 'cydstepp') || to.fixture !== 'cascade' || !cards.length) return false;
	if (cards.length > (hasArm(state, 'sack') ? Number.POSITIVE_INFINITY : moveCapacity(state))) return false;
	if (isFaceDown(state, cards[0])) return false;
	return foggedColumn(state, { fixture: 'cascade', data: [to.data[0], 0] }) !== null;
}

/**
 * The tomb's version of FreeCell's move limit: every card past the first in a run needs a free
 * cell to wait in, and the track's cells are the only ones there are. The Sack is the
 * one thing that ignores it.
 */
export function moveCapacity(state: TombState): number {
	return emptyCells(state).length + 1;
}

/** A proper stack: exactly two exposed cards, descending and alternating, at the bottom of a column. */
export function pisorfPair(state: TombState, from: CardLocation): Card[] | null {
	if (from.fixture !== 'cascade') return null;
	const run = tombRun(state, from);
	if (run.length !== 2 || !runReachesBottom(state, from, run)) return null;
	if (run.some((card) => isFaceDown(state, card) || immobileBoss(state, card))) return null;
	return run;
}

/** PISORF needs a proper pair and an open free cell to put it in — a locked pocket is not an open cell. */
export function pisorfCanStack(state: TombState, from: CardLocation, cell: number): boolean {
	return !!pisorfPair(state, from) && !state.game.cells[cell] && !shutPocket(state, cell);
}

export function canBuildOn(state: TombState, cards: Card[], to: CardLocation): boolean {
	if (!cards.length) return false;
	if (to.fixture === 'cell') {
		// A locked pocket takes nothing in: it is not a free cell while the Dwarf is face down, nor ever
		// once a bandit has shut it.
		return cards.length === 1 && !state.game.cells[to.data[0]] && !shutPocket(state, to.data[0]);
	}
	if (to.fixture !== 'cascade') return false;
	const column = state.game.tableau[to.data[0]] ?? [];
	if (!column.length) return true;
	const top = column[column.length - 1];
	if (isFaceDown(state, top)) return false;
	const bottom = cards[0];
	return (
		getRankForCompare(top.rank) === getRankForCompare(bottom.rank) + 1 && isRed(top.suit) !== isRed(bottom.suit)
	);
}

export interface FoundationCheck {
	legal: boolean;
	reason: string;
}

export function canSendHome(state: TombState, from: CardLocation, ignoreCover = false): FoundationCheck {
	const card = cardAt(state.game, from);
	if (!card) return { legal: false, reason: 'no card' };
			if (card.location.fixture === 'foundation') return { legal: false, reason: 'already in its grave' };

	if (from.fixture === 'cell') {
		// A wound locks a card against building, spells and passives, and the foundation is no way
		// out: the wound has to be healed face up first.
		if (cellTopWounded(state, from.data[0]) && !woundedCanGoHome(state)) {
			return { legal: false, reason: 'wounded' };
		}
		// The party leaves only through the chip: a drafted card cannot reach its grave on its own.
		if (draftAt(state, from.data[0]) && CLAUSES.explicitConversion) {
			return { legal: false, reason: 'burn it on the tracker first' };
		}
		// Conversion runs in order: only the drafted item beside the chip may leave its slot.
		if (draftAt(state, from.data[0]) && from.data[0] !== convertibleCell(state)) {
			return { legal: false, reason: 'burn the flask slot beside the tracker first' };
		}
	} else {
		const column = state.game.tableau[from.data[0]] ?? [];
		const index = from.data[1];
		if (!ignoreCover && index !== column.length - 1) return { legal: false, reason: 'covered by another card' };
		if (isFaceDown(state, card)) return { legal: false, reason: 'face down' };
	}

	if (frozenBoss(state, card)) {
		return { legal: false, reason: 'boss: one of its Generals has to fall first' };
	}

	const rank = rankOf(card.rank);
	const home = foundationTopRank(state, card.suit);
	// Anyone may slide a lower card in under a pile: the pile keeps its higher card on top, so a rank
	// that was skipped stays available for the rest of the run. `graveReach` is how high this landing
	// can come: only a Fighter may open the rank above a gap, and a card the tomb drafted counts as
	// already home, so the rank above it comes home instead. A drafted three does not open the four
	// while the two is still buried, so no kill (or wound preview) is offered for a card out of reach.
	if (rank === home) {
		return { legal: false, reason: 'that grave is past this rank' };
	}
	if (rank > graveReach(state, card.suit, cardId(card))) {
		return {
			legal: false,
			reason: home ? `the grave needs the ${home + 1 <= 13 ? home + 1 : 'next'} of this suit` : 'needs an ace',
		};
	}
	return { legal: true, reason: '' };
}

/**
 * Whether Petrify is live: a carrier slain or stashed while the clubs aura is up. Petrify no longer
 * prices a rank onto the blow; it stones the party instead, so this is the predicate the aura and the
 * warning both read rather than a number the bill adds.
 */
export function stoneGazeApplies(state: TombState, card: Card): boolean {
	return CLAUSES.stoneGaze && hazardSuit(state, card) === 'hearts' && auraActive(state);
}

export interface AttackPreview {
	legal: boolean;
	reason: string;
	damage: number;
	/** Free cells this kill would lock (rightmost first). */
	locks: number[];
	/** Empty cells that would have to be filled first — the kill is one HP short. */
	need: number[];
	/**
	 * The track itself refuses this kill: it costs more hearts than you can spare at all, so no
	 * arrangement of the board pays it. The whole track reads as the blocker, empty cells included.
	 */
	fatal: boolean;
	/** The track cards that would turn face-down, in the order the wounds land. */
	wounds: string[];
}

export function attackPreview(state: TombState, from: CardLocation, reachThroughCover = false): AttackPreview {
	const card = cardAt(state.game, from);
	// The aim is passed in explicitly too, because the spell is spent before the attack lands.
	// An Elf's shot ignores cover, but only down a lane his sight reaches.
	const ignoreCover = reachThroughCover || elfSight(state, from);
	const check = canSendHome(state, from, ignoreCover);
	if (!card) return { legal: false, reason: check.reason, damage: 0, locks: [], need: [], fatal: false, wounds: [] };
	if (!check.legal)
		return { legal: false, reason: check.reason, damage: 0, locks: [], need: [], fatal: false, wounds: [] };

	const level = currentLevel(state);
	// A damage floor on the level keeps the court priced while the level keeps healing.
	const blowLevel = TOMB_RULES.damageLevelCap > 0 ? Math.min(level, TOMB_RULES.damageLevelCap) : level;
	let damage = Math.max(0, rankOf(card.rank) - blowLevel);
	// The ceiling is applied before Bounty, so a free kill stays free.
	const ceiling = damageCapOf(state);
	if (ceiling > 0) damage = Math.min(damage, ceiling);
	// A court floor is applied before Bounty too, so an Aggression kill is still free.
	if (TOMB_RULES.courtFloor > 0 && getRankForCompare(card.rank) >= getRankForCompare('jack')) {
		damage = Math.max(damage, TOMB_RULES.courtFloor);
	}
	// Aggression only pays for the pile you have pushed furthest: dumping a high card into a suit you
	// never touched still costs its full damage.
	if (CLAUSES.orcAggression && hasPassive(state, 'Orc') && leadingFoundation(state, card.suit)) damage = 0;
	// The power spends the item's card before the kill's own wounds, so that wound is owed on top.
	const itemCells = auraItemWound(state, card, from);
	const afterItem = itemCells.reduce((next, cell) => woundCell(next, cell), state);
	// Terrify: a carrier lands one wound more, and that one lands before the blow's own. It is a heart
	// the kill costs, so it belongs on the bill the preview reads out.
	const afterTerrify = terrifyApplies(state, card)
		? cloneWith(afterItem, { wounded: wound(afterItem, 1).wounded })
		: afterItem;
	const terrifyLocks = afterTerrify.wounded.flatMap((count, cell) =>
		count > (afterItem.wounded[cell] ?? 0) ? [cell] : []
	);
	const afterWounds = wound(afterTerrify, damage);
	const struck = cloneWith(state, { wounded: afterWounds.wounded });
	// Petrify is paid by the party, not the blow: one passive turns face down after the kill's own
	// wounds, and that heart is on the bill. The card it turns is an hazard, not a wound, so the
	// preview leaves it off `wounds` (the board's ! mark) rather than painting it as damage.
	const afterGaze = stoneGaze(struck, card);
	const gazes = afterGaze.wounded.flatMap((count, cell) =>
		count > (afterWounds.wounded[cell] ?? 0) ? [cell] : []
	);
	const total = damage + itemCells.length + terrifyLocks.length + gazes.length;
	const free = hp(state);
	// One heart has to be left standing, so a kill can spend every heart but the last. An empty free
	// cell is not a heart until a card sits in it: it is where the track grows by one to absorb more.
	// Only a bill can spend a heart: a kill that costs nothing spends nothing, so it never owes the
	// spare heart.
	const short = Math.max(0, total - free + (total > 0 ? 1 : 0));
	const legal = short === 0;
	const need = short ? emptyCells(state).slice(0, short) : [];
	const locks = legal
		? Array.from(new Set([...itemCells, ...terrifyLocks, ...afterWounds.locks, ...gazes]))
		: [];
	return {
		legal,
		reason: legal ? '' : `needs ${total} wounds and one to spare, you have ${free}`,
		damage,
		locks,
		need,
		fatal: short > 0,
		wounds: legal ? woundCardIds(state, afterItem, itemCells, afterWounds.wounded) : [],
	};
}

/* ------------------------------------------------------------- mechanics */

function cloneWith(state: TombState, patch: Partial<TombState>): TombState {
	return { ...state, ...patch };
}

function relocate(state: TombState, moves: { id: string; to: CardLocation }[]): FreeCell {
	const targets = new Map(moves.map((move) => [move.id, move.to]));
	const moved = state.game.cards.map((card) => {
		const to = targets.get(cardId(card));
		return to ? { ...card, location: to } : card;
	});
	const cards = closeColumns(moved);
	const game = new FreeCell({ cellCount: state.game.cells.length, cascadeCount: state.game.tableau.length, cards });
	// Two cards can share a free cell, and the slot shows the top of the stack. This used to ask
	// `cellCards` for each cell in turn, which filtered and sorted all 52 cards per cell and cloned a
	// state to do it — eight full deck scans for information one pass over the moved cards already
	// has.
	const top: (Card | null)[] = new Array(game.cells.length).fill(null);
	for (const card of cards) {
		if (card.location.fixture !== 'cell') continue;
		const [cell, depth = 0] = card.location.data;
		const held = top[cell];
		if (!held || (held.location.data[1] ?? 0) < depth) top[cell] = card;
	}
	for (let cell = 0; cell < top.length; cell++) game.cells[cell] = top[cell];
	return game;
}

/**
 * An Elf's ranged slay can take a card from the middle of a column — and the base game seats
 * its columns by index, so the hole would be left behind as a gap with nothing in it (and render as
 * an undefined card). Re-seat every column from the bottom up instead: the run that sat above the
 * gap closes it and keeps the order it already had.
 */
function closeColumns(cards: Card[]): Card[] {
	const columns = new Map<number, Card[]>();
	for (const card of cards) {
		if (card.location.fixture !== 'cascade') continue;
		const column = columns.get(card.location.data[0]) ?? [];
		column.push(card);
		columns.set(card.location.data[0], column);
	}
	const reseated = new Map<string, CardLocation>();
	for (const [index, column] of columns) {
		column
			.sort((a, b) => a.location.data[1] - b.location.data[1])
			.forEach((card, order) => {
				if (card.location.data[1] !== order) {
					reseated.set(cardId(card), { fixture: 'cascade', data: [index, order] });
				}
			});
	}
	if (!reseated.size) return cards;
	return cards.map((card) => {
		const to = reseated.get(cardId(card));
		return to ? { ...card, location: to } : card;
	});
}

/**
 * Damage wounds the rightmost face-up cards; inside a stack it fills from the bottom up, so the
 * first point turns over the card underneath and the next one turns over the top card.
 */
function wound(state: TombState, damage: number): { wounded: number[]; locks: number[] } {
	const wounded = [...state.wounded];
	const locks: number[] = [];
	let left = damage;
	for (let cell = wounded.length - 1; cell >= 0 && left > 0; cell--) {
		const held = cellCards(state, cell).length;
		const cards = CLAUSES.pisorfStack ? held : Math.min(1, held);
		while (left > 0 && wounded[cell] < cards) {
			wounded[cell] += 1;
			left -= 1;
			if (!locks.includes(cell)) locks.push(cell);
		}
	}
	return { wounded, locks };
}

/**
 * The exact cards a blow would turn face-down: the aura item first, then the track right edge
 * inward. Inside a stack the bottom card turns before the one on top of it.
 */
function woundCardIds(state: TombState, afterItem: TombState, itemCells: number[], after: number[]): string[] {
	const drained = itemCells.flatMap((cell) =>
		cellCards(state, cell)
			.slice(state.wounded[cell] ?? 0, (state.wounded[cell] ?? 0) + 1)
			.map((card) => shorthandCard(card))
	);
	const turned = after.flatMap((count, cell) => {
		const stack = cellCards(afterItem, cell);
		const was = Math.min(stack.length, afterItem.wounded[cell] ?? 0);
		const now = Math.min(stack.length, count);
		return stack.slice(was, now).map((card) => shorthandCard(card));
	});
	return [...drained, ...turned];
}

/**
 * Healing flips wounds face-up again from the left edge inward, the reverse of the way a blow pays
 * them, so the wounded cards stay bunched against the right edge of the track. Every wounded card
 * needs its own heal.
 */
function heal(state: TombState, count: number): { wounded: number[]; healed: number } {
	const wounded = [...state.wounded];
	let healed = 0;
	for (let cell = 0; cell < wounded.length && healed < count; cell++) {
		while (wounded[cell] > 0 && healed < count) {
			wounded[cell] -= 1;
			healed += 1;
		}
	}
	return { wounded, healed };
}

/** The Elixir mends its own glyph: one of its wounds turns face-up and the spell un-exhausts. */
function healGlyph(state: TombState): TombState {
	const entry = state.draft.find((candidate) => candidate.role === 'glyph');
	if (!entry) return state;
	const wounded = [...state.wounded];
	if ((wounded[entry.cell] ?? 0) > 0) wounded[entry.cell] -= 1;
	return refreshGlyphs(cloneWith(state, { wounded }));
}

function refreshGlyphs(state: TombState): TombState {
	// Dualcast puts a spell in the item slot, so a level up brings both back.
	const glyphs = state.draft.filter((entry) => entry.role === 'glyph' || isDualcastItem(state, entry));
	if (!glyphs.length) return state;
	const exhausted = [...state.exhausted];
	glyphs.forEach((entry) => {
		if (!state.game.cells[entry.cell]) return;
		exhausted[entry.cell] = false;
	});
	return cloneWith(state, { exhausted });
}

/**
 * What a full tomb is worth before a single card goes home: the whole deck at its values, with the
 * boss king priced at a hundred. Every deal opens on this number, because the boss is in there
 * whether or not the fog has lifted off him yet. It is a round five hundred so the run reads as a
 * percentage: (500 - par) / 5 is how much of the tomb is clear.
 */
/**
 * The whole of a tomb, for par: the solver is scored by how deep a card was in the deck as well as by whether it
 * came home, and that reading lives here and in the corpus. The bar counts gold instead (GOLD_TOTAL below); par is
 * no longer shown to the player anywhere.
 */
export const PAR_TOTAL = 500;

/**
 * The whole of a tomb in gold: a flat price per card, so a bare tomb reads exactly a hundred and the gold on the bar
 * is also the percentage cleared. Thirty-six rats, twelve boss-suit minions, three Generals and the boss are 52.
 */
export const GOLD_TOTAL = 100;

/**
 * What one card pays when it is slain: a rat one, a boss-suit minion two, a General five, and the boss king
 * twenty-five. The deal decides the last three — the boss's suit is the tomb's, and the kings off it answer to him.
 * The Depths are the exception: every suit's hazard is live there, so every card in play is a monster and pays two.
 */
export function goldValue(state: TombState, card: Card): number {
	if (isDarkestDepths(state)) return 2;
	if (state.bossId && cardId(card) === state.bossId) return 25;
	if (card.rank === 'king') return 5;
	return state.bossSuit && card.suit === state.bossSuit ? 2 : 1;
}

/**
 * The whole of this deal in gold: a hundred in a normal tomb, and two a card in the Depths — their hazards are all
 * live, so nothing there is a plain rat.
 */
export function goldTotal(state: TombState): number {
	if (isDarkestDepths(state)) return 2 * state.game.cards.length;
	return GOLD_TOTAL;
}

/** The gold a crawl has banked: every card that has gone home, at its own price. */
export function tombGold(state: TombState): number {
	return state.game.cards
		.filter((card) => card.location.fixture === 'foundation')
		.reduce((sum, card) => sum + goldValue(state, card), 0);
}

/** What one card is worth in par: ace one, numbers at face, court fifteen, king twenty. */
function parValue(card: Card): number {
	if (card.rank === 'king') return 20;
	if (card.rank === 'queen' || card.rank === 'jack') return 15;
	return Math.min(rankOf(card.rank), 10);
}

/**
 * Par: the score, counted down from a full tomb. A card going home takes its own value off the
 * whole — aces one, court fifteen, kings twenty, the boss king a hundred — so par only ever falls,
 * and a fresh deal always opens on 500 even while the boss still lies under the fog. Lower is
 * better, and zero is a tomb stripped bare.
 */
export function tombPar(state: TombState): number {
	const home = state.game.cards.filter((card) => card.location.fixture === 'foundation');
	const taken = home.reduce((sum, card) => sum + parValue(card), 0);
	// His extra eighty is only paid out for the card the dungeon actually made the boss.
	const bossHome = !!state.bossId && home.some((card) => cardId(card) === state.bossId);
	return PAR_TOTAL - taken - (bossHome ? 80 : 0);
}

/**
 * How much of the tomb is clear, to one decimal place: nothing sent home yet reads 0, and an empty
 * tomb reads 100. A single card is worth only a fraction of a percent, so the decimal is what lets
 * the first few cards show on the way up instead of sitting at zero.
 */
export function parCleared(state: TombState): number {
	return Math.round((((PAR_TOTAL - tombPar(state)) / PAR_TOTAL) * 1000)) / 10;
}

/** Golf score: every card still off the foundation counts against you, court cards as ten. */
export function tombScore(state: TombState): number {
	return -state.game.cards
		.filter((card) => card.location.fixture === 'cascade' || card.location.fixture === 'cell')
		.reduce((sum, card) => sum + Math.min(rankOf(card.rank), 10), 0);
}

/**
 * Leave the dungeon: available at any time, boss or no boss. The score is whatever the tomb still
 * owes, so an early exit reads as the crawl it was rather than as a lost run.
 */
export function tombExit(state: TombState): TombState | null {
	if (state.won) return null;
	return cloneWith(state, { won: true, score: tombScore(state) });
}

/**
 * After any move: check for a level up (a free heal plus a glyph refresh) and a boss kill. Cards
 * are never turned over here — digging is the player's click, and a card they leave face down is
 * a heal kept in reserve.
 */
function settle(state: TombState, levelBefore: number): TombState {
	// A card leaving a stacked cell must not leave a wound behind on an empty slot.
	let next = closeItemWindow(
		cloneWith(state, {
			wounded: state.wounded.map((count, cell) => Math.min(count, cellCards(state, cell).length)),
		})
	);

	// A king that reaches a hallway crowns the boss while none has shown. The Depths never crown a
	// boss: every king in the tomb is already in the party.
	if (!next.bossId && !next.depthsOrder) {
		const boss = firstRevealedKing(next.game.cards, next.hidden);
		if (boss) {
			next = cloneWith(next, {
				bossId: cardId(boss),
				bossSuit: boss.suit,
			});
		}
	}

	const level = currentLevel(next);
	if (level > levelBefore) {
		// Bloodgift mends two at a time, a dig and a level up alike.
		const result = heal(next, TOMB_RULES.levelUpHeal + (hasPassive(next, 'Priest') ? 1 : 0));
		next = cloneWith(next, {
			wounded: result.wounded,
		});
		next = refreshGlyphs(next);
	}

	// Nothing ends a run on its own any more: once the boss king is down the exit is on offer,
	// and the dungeon is only left when the player takes it.
	return next;
}

	/**
	 * A pocket Constitution opened and a wound has closed: locked for as long as the Dwarf is face down. It is
	 * the right-most cell of a deal that opened one wider than the track, so the crawl is the track's own size
	 * again while he is down. Nothing else reopens his pocket — a bandit's lock never opens at all — which is
	 * what makes this the Dwarf's whole off-switch.
	 *
 * The stone only shuts the pocket: nothing is ever moved out of it. A card already lying there stays, is
 * still a heart and is still played out like any other, and the pocket stands empty and shut only once the
 * player has moved that card on by hand — nothing can enter it again until his wound heals.
 */
export function stoneCell(state: TombState, cell: number): boolean {
	return state.constitution && cell === state.game.cells.length - 1 && !hasPassive(state, 'Dwarf');
}

/**
 * A locked pocket: the slot the deal opened shut, or one an eviction emptied, shut for the rest of the deal.
 * It is the Dwarf's pocket's cousin — nothing moves in, and a card left lying in it would still be a heart —
 * but the two arrive from opposite ends: Constitution's opens again when the Dwarf's wound heals, and this one
 * never opens at all. The chip can still spend it (see `canConvert`), which is what keeps a locked slot from
 * costing a mend too.
 */
export function lockedCell(state: TombState, cell: number): boolean {
	return state.stone[cell] ?? false;
}

/**
 * The deal's own locked pocket: the first free cell, shut by the deal rather than by a bandit. A shove always
 * leaves a drafted slot (0-3), so the index tells the two apart for the copy: only cell 4 is the deal's.
 */
export function dealLock(state: TombState, cell: number): boolean {
	return CLAUSES.lockedPocket && cell === DRAFT_CELL_COUNT && lockedCell(state, cell);
}

/** Any shut pocket: the Dwarf's while he is face down, or a locked one for good. Nothing moves into either. */
export function shutPocket(state: TombState, cell: number): boolean {
	return stoneCell(state, cell) || lockedCell(state, cell);
}

/** A court card: the face cards, which a ranged shot cannot see past. */
function isFaceCard(card: Card): boolean {
	return card.rank === 'jack' || card.rank === 'queen' || card.rank === 'king';
}

/**
 * The Elf's line of sight down a column: every card standing above the target has to be an exposed
 * number card. Unrevealed cards are walls, and a face card turns the shot aside, so a column of pips
 * is a firing lane and one court card closes it for everything beneath.
 */
export function elfSight(state: TombState, location: CardLocation): boolean {
	if (location.fixture !== 'cascade' || !hasPassive(state, 'Elf')) return false;
	const column = state.game.tableau[location.data[0]] ?? [];
	for (let index = location.data[1] + 1; index < column.length; index++) {
		const cover = column[index];
		if (!cover || isFaceDown(state, cover) || isFaceCard(cover)) return false;
	}
	return true;
}

/**
 * Digging is always the player's click: a face-down card is only turned over when asked for, so
 * it can be kept face-down as a heal for later. An ordinary dig needs the card exposed at the
 * bottom of its column; an Elf shoots down the column and turns over whatever his lane reaches.
 */
export function canRevealFaceDown(state: TombState, location: CardLocation): boolean {
	if (state.won || location.fixture !== 'cascade') return false;
	const card = cardAt(state.game, location);
	if (!card || !isFaceDown(state, card)) return false;
	if (hasPassive(state, 'Elf')) return elfSight(state, location);
	const column = state.game.tableau[location.data[0]] ?? [];
	return column[column.length - 1] === card;
}

/** Reveal one face-down card as an exploration: it heals from the left edge of the track. */
export function revealFaceDown(state: TombState, location: CardLocation): TombState | null {
	if (!canRevealFaceDown(state, location)) return null;
	const card = cardAt(state.game, location)!;

	const hidden = state.hidden.filter((id) => id !== cardId(card));
	const perFlip = hasPassive(state, 'Priest') ? 2 : 1;
	const result = heal(state, perFlip);
	let next = cloneWith(state, { hidden, wounded: result.wounded });

	// The Depths never crown a boss: every king in the tomb is already in the party.
	if (!next.bossId && !next.depthsOrder) {
		const boss = firstRevealedKing(next.game.cards, hidden);
		if (boss) {
			next = cloneWith(next, {
				bossId: cardId(boss),
				bossSuit: boss.suit,
			});
		}
	}

	return spendArmedItem(closeItemWindow(next));
}

/**
 * What a spent item slot will take. An ordinary slot waits for the suit it lost. A Thief's Pickpocket widens
 * the window as far as the item's own exit allows: an item slain into a grave leaves a slot any card can fill,
 * while one played into the crypt only takes another suit — the same suit coming straight back is the loop the
 * allowance is meant to price, so it has to be rebuilt from a different card instead. The permission rides on
 * the window, so it outlives the item that opened it.
 */
function restockTakes(card: Card, window: { suit: Suit; takes: RestockTakes }): boolean {
	if (window.takes === 'any') return true;
	if (window.takes === 'other') return card.suit !== window.suit;
	return card.suit === window.suit;
}

/** The suits that would refill a spent slot, for the search to price a window by and the tests to read it through. */
export function restockSuits(window: { suit: Suit; takes: RestockTakes }): Suit[] {
	const suits: Suit[] = ['spades', 'hearts', 'clubs', 'diamonds'];
	if (window.takes === 'any') return suits;
	if (window.takes === 'other') return suits.filter((suit) => suit !== window.suit);
	return [window.suit];
}

/** Any action other than the feed closes a spent item slot for good. */
function closeItemWindow(state: TombState): TombState {
	return state.itemWindow ? cloneWith(state, { itemWindow: null }) : state;
}

/** A Remedy is spent by the action it covers: the arm clears and the item exhausts. */
function spendArmedItem(state: TombState): TombState {
	const covered = state.armed.filter((arm) => arm.kind === 'remedy');
	if (!covered.length) return state;
	const exhausted = [...state.exhausted];
	for (const arm of covered) exhausted[arm.cell] = true;
	return cloneWith(state, { exhausted, armed: state.armed.filter((arm) => arm.kind !== 'remedy') });
}

function consumeDraft(state: TombState, cell: number): DraftCard[] {
	return state.draft.filter((entry) => entry.cell !== cell);
}

/**
 	 * The cells a monster power drains: the Glyph under a Mana Wraith — and with a
 	 * Wizard's Dualcast the item aspect spells too, so a Mana Wraith bites both glyphs.
 */
/**
 	 * The cells Nullify drains. The item used to share this list — one hazard for each spent slot — but the
 	 * item is Muggify's now: a bandit forces its conversion without a heal rather than spending it, so this list is
 	 * the Mana Wraith's alone. The glyphs are its own, and a Wizard's Dualcast makes the item slot one of them.
 */
function auraCells(state: TombState): number[] {
	if (!state.depthsOrder && state.bossSuit !== 'diamonds') return [];
	// The Mana Wraith on the slot clause drains the place rather than the item, so a converted one still bites.
	if (CLAUSES.wraithSlot) {
		const slot = ROLES_BY_DRAW_ORDER.indexOf('glyph');
		return slot >= 0 && slot < state.game.cells.length ? [slot] : [];
	}
	return state.draft
		.filter((entry) => entry.role === 'glyph' || isDualcastItem(state, entry))
		.map((entry) => entry.cell);
}

/** The first cell a monster power would drain: what the interface points the arrow at. */
function auraItem(state: TombState): number | null {
	return auraCells(state)[0] ?? null;
}

/** The item cell a card's power would drain, for the interface to point at. */
export function auraItemOf(state: TombState, card: Card): number | null {
	return hazardSuit(state, card) === 'diamonds' ? auraItem(state) : null;
}

/** Turn one card of an item cell face-down, if it still has a face-up card to give. */
function woundCell(state: TombState, cell: number): TombState {
	const wounded = [...state.wounded];
	if ((wounded[cell] ?? 0) >= cellCards(state, cell).length) return state;
	wounded[cell] += 1;
	return cloneWith(state, { wounded });
}

/**
 * The item cell a kill drains before its own wounds, or null when there is nothing left to drain.
 * The aura exhausts that item (one already spent simply stays spent) and wounds it.
 */
export function auraItemWound(state: TombState, card: Card, from: CardLocation): number[] {
	if (hazardSuit(state, card) !== 'diamonds' || !auraActive(state)) return [];
	return auraCells(state).filter((cell) => {
		// a card leaving that very cell takes the item with it: there is nothing left behind to drain
		if (from.fixture === 'cell' && from.data[0] === cell) return false;
		return (state.wounded[cell] ?? 0) < cellCards(state, cell).length;
	});
}

/**
 	 * Muggify: the bandit shoves the aspect nearest the counter into the first free pocket to its right, and the slot it
 * leaves turns locked. The card is not spent — it is a plain card in a pocket now, a heart that can go home
 * like any other — so the price is the ability, and the chip does not move. A wound over the aspect locks it,
 * and a track with nowhere to shove it takes nothing either: those are the two whiffs. Once the slot is stone
 * the chip can still spend it for the mend (`canConvert`), which is what keeps an eviction from costing two.
 */
function burglarizeSlot(state: TombState, vacated?: number): TombState {
	const entry = burglarizeTarget(state);
	if (!entry) return state;
	const slot = entry.cell;
	const to = burglarizePocket(state, slot, vacated);
	if (to === null) return state;
	const exhausted = [...state.exhausted];
	exhausted[slot] = false;
	const stone = [...state.stone];
	stone[slot] = true;
	// Settle still runs, because it is where the party's own state is read once the slot is gone — a
	// converted Dwarf closes the pocket his Constitution opened.
	const next = settle(
		cloneWith(state, {
			game: relocate(state, [{ id: entry.id, to: { fixture: 'cell' as const, data: [to] } }]),
			draft: consumeDraft(state, slot),
			exhausted,
			stone,
			armed: state.armed.filter((arm) => arm.cell !== slot),
			itemWindow: null,
		}),
		currentLevel(state)
	);
	return dropKnockedArm(spendArmedItem(next));
}

/**
 * Muggify, on a kill or a stash: shove the card nearest the counter into the first free pocket to its right and
 * lock the slot it leaves. With nowhere to shove, wound the card instead (`banditWoundWhenFull`) — the hazard
 * reaches that slot either way. A wound over the card is the one out, since there is nothing left to shove or
 * cut; a mob that has already cut that card leaves the next mug dormant until the wound is mended.
 */
function banditHazard(state: TombState, vacated?: number): TombState {
	const entry = burglarizeTarget(state);
	if (!entry) return state;
	if (burglarizePocket(state, entry.cell, vacated) !== null) return burglarizeSlot(state, vacated);
	if (!CLAUSES.banditWoundWhenFull) return state;
	return dropKnockedArm(woundCell(state, entry.cell));
}

/**
 * Terrify: the blow a carrier dies to lands one wound more. The fear breaks when the tomb loses its
 * first General: the blow that takes it pays, and every king after is a plain kill. (The Boss is
 * Invulnerable until a General falls, so in a deal with a boss the first king home is always a
 * General.) That is the window the other three hazards have in their own currencies — a target with
 * nothing left to take, here the tomb's nerve — and it is the one out that costs a heart.
 */
export function terrifyApplies(
	state: TombState,
	card: Card,
	/** Generals already home as the blow opens: a kill hands its own card to the grave before the aura is paid. */
	generalsHome = kingsHome(state)
): boolean {
	if (hazardSuit(state, card) !== 'clubs' || !auraActive(state)) return false;
	// The first General home breaks the tomb's fear for good — the blow that takes it still pays. An Orc gets the
	// cleanest out in the game: Aggression can make that first General free, so the fear costs him one heart and
	// the rest of the kings come free. The Depths has no Boss, so there every king counts as a General here.
	return generalsHome === 0;
}

/**
 * The card a single point of damage would turn face down. The track pays from the right edge inward, so
 * this is the card the next wound costs, and the same one the red glow marks for a blow's own price.
 */
export function woundTarget(state: TombState): Card | null {
	for (let cell = state.game.cells.length - 1; cell >= 0; cell--) {
		const cards = cellCards(state, cell);
		// A stack pays one card at a time from its bottom up; every other pocket is worth one card.
		const pay = CLAUSES.pisorfStack ? cards.length : Math.min(1, cards.length);
		const down = state.wounded[cell] ?? 0;
		if (down < pay) return cards[down] ?? null;
	}
	return null;
}

/**
 * The one card a single Petrify turns: the leftmost of the party's kin and class that is still face
 * up. An hazard takes one card, so the kin turns first and the class is what the next gorgon finds;
 * Petrify stops at the class, so the glyph and the item to its right never turn. A cell already face
 * down has nothing left to take, which is the window the party can play around by converting a passive
 * away or leaving one wounded before the next gorgon falls.
 */
function gazeCell(state: TombState): number | null {
	const entry = [...state.draft]
		.sort((a, b) => a.cell - b.cell)
		.find(
			(row) =>
				(row.role === 'kin' || row.role === 'class') &&
				(state.wounded[row.cell] ?? 0) < cellCards(state, row.cell).length
		);
	return entry ? entry.cell : null;
}

/** Petrify: one card turns face down, the leftmost passive still standing. */
function stoneGaze(state: TombState, card: Card): TombState {
	if (!stoneGazeApplies(state, card)) return state;
	const cell = gazeCell(state);
	if (cell === null) return state;
	const wounded = [...state.wounded];
	wounded[cell] += 1;
	return cloneWith(state, { wounded });
}

/**
 * The cards an hazard is aimed at right now, for the board to warn on while the carrier is under the
 	 * pointer: the card Terrify would turn down, the kin and class Petrify would wound, the glyphs Nullify
 	 * would drain. Muggify marks the card it reaches (`burglarizeTarget`), whether that card is about to be
 * shoved or cut. An armed Remedy turns the whole aura off, so it warns on nothing at all: nothing would happen.
 */
export function afflictionTargets(state: TombState, card: Card): string[] {
	if (!carriesPower(state, card) || !auraActive(state)) return [];
	// A card locked in a hero slot cannot be slain or stashed, so hovering it warns on nothing —
	// even when it wears the boss suit. Only plain tomb and pocket cards can set a hazard off.
	if (state.draft.some((entry) => entry.id === cardId(card))) return [];
	switch (hazardSuit(state, card)) {
		case 'clubs': {
			// Terrify marks the card it would turn face down, the same one a blow's own damage points at.
			const hit = terrifyApplies(state, card) ? woundTarget(state) : null;
			return hit ? [cardId(hit)] : [];
		}
		case 'spades': {
			// Muggify reaches the card nearest the counter whether it shoves it or cuts it: the card is what is
			// touched, so the card is what the warning marks.
			const entry = burglarizeTarget(state);
			return entry ? [entry.id] : [];
		}
		case 'hearts': {
			// Petrify turns one card, the leftmost passive still face up: the kin first, then the class
			// once the kin is wounded. A stashed gorgon has no attack preview to show its heart, so this is
			// the only warning that route gets.
			const cell = gazeCell(state);
			const hit = cell === null ? undefined : cellCards(state, cell)[state.wounded[cell] ?? 0];
			return hit ? [cardId(hit)] : [];
		}
		case 'diamonds':
			return auraCells(state).flatMap((cell) => {
				const up = faceUp(state, cell);
				if (up <= 0) return [];
				const cards = cellCards(state, cell);
				const top = cards[(state.wounded[cell] ?? 0) + up - 1];
				return top ? [cardId(top)] : [];
			});
		default:
			return [];
	}
}

/**
 * A boss-suit minion carries its power wherever it leaves the board: sending one home kills it,
 * and parking one in a free cell sets the power off just the same. An armed Remedy covers either.
  * `by` says which of the two it was, because Petrify is the one power already priced into the kill.
 */
function bossAura(
	state: TombState,
	card: Card,
	by: 'kill' | 'park',
	/** The pocket a slain carrier just left: Muggify cannot shove into it. */
	vacated?: number
): TombState {
	if (!carriesPower(state, card) || !auraActive(state)) return state;
	switch (hazardSuit(state, card)) {
		case 'clubs': {
			// Terrify lands on the party rather than on the carrier: a stash has no blow to price, so the wound
			// is taken here, and a kill pays its own wounds after it (see `attackWith`). A kill has already sent
			// the carrier home, so a king must not count as the king that broke its own tomb's fear.
			const home = kingsHome(state) - (by === 'kill' && card.rank === 'king' && !isBoss(state, card) ? 1 : 0);
			return terrifyApplies(state, card, home) ? cloneWith(state, { wounded: wound(state, 1).wounded }) : state;
		}
		case 'spades':
			// Muggify reaches the aspect nearest the counter whether the bandit went down to a blade or was only
			// stashed: it shoves the card if there is a pocket, and cuts it if there is not. Nothing is priced
			// into the kill's bill for this, so the hazard lands before it, like the other auras. A bandit slain
			// from a pocket leaves a hole the shove may not use, so a packed track cuts the card instead.
			return CLAUSES.banditBurglarize ? banditHazard(state, vacated) : state;
		case 'hearts':
			// Petrify turns the party's kin and class face down, left to right, and stops at the class.
			// A kill pays its own wounds first and then gazes (see `attackWith`); a park has no bill to
			// pay first, so it petrifies here.
			return by === 'park' ? stoneGaze(state, card) : state;
		case 'diamonds': {
			// Nullify takes the glyphs themselves: spent, and turned face-down as a wound. A Wizard's
			// Dualcast leaves two glyphs standing, and a Mana Wraith takes them both.
			const cells = auraCells(state);
			if (!cells.length) return state;
			return dropKnockedArm(
				cells.reduce((next, cell) => {
					const exhausted = [...next.exhausted];
					exhausted[cell] = true;
					return woundCell(cloneWith(next, { exhausted }), cell);
				}, state)
			);
		}
		default:
			return state;
	}
}

/**
 * Whether a monster power went off on the move from `before` to `after`, for the speaker.
 * The flash cannot answer this: it only fires on kills, and Petrify leaves no card on the
 * foundation to see. Sound wants every slay or stash of a carrier the aura actually priced —
 * including a Gorgon kill, which should double up with the slash.
 */
/**
 * The hazard a move set off, by the suit that dealt it: the carrier's own in the Darkest Depths,
 * the boss's everywhere else. Null when the move set nothing off.
 */
export function afflictionSuit(before: TombState, after: TombState): Suit | null {
	if ((!before.bossSuit && !before.depthsOrder) || !auraActive(before)) return null;
	const wasLoc = new Map(before.game.cards.map((card) => [cardId(card), card.location]));
	const inDraft = new Set(after.draft.map((entry) => entry.id));
	const moved = after.game.cards.find((card) => {
		const id = cardId(card);
		const was = wasLoc.get(id);
		if (!was || was.fixture !== 'cascade') return null;
		const now = card.location.fixture;
		if (now !== 'foundation' && now !== 'cell') return null;
		// A card fed into a spent item slot becomes that item, which the aura skips.
		if (inDraft.has(id)) return null;
		const prior = before.game.cards.find((other) => cardId(other) === id);
		return !!prior && carriesPower(before, prior);
	});
	if (!moved) return null;
	const prior = before.game.cards.find((other) => cardId(other) === cardId(moved));
	const suit = prior ? hazardSuit(before, prior) : null;
	if (!suit) return null;
	switch (suit) {
		// Terrify and Muggify leave evidence: a wound on top of the blow's own bill, or a slot turned locked.
		case 'clubs':
			return terrifyApplies(before, prior!) && newlyWounded(before, after).length > 0 ? suit : null;
		case 'spades':
			return after.draft.length < before.draft.length ? suit : null;
		// Petrify leaves a passive face down when it has one left to stone.
		case 'hearts':
			return gazeCell(before) !== null ? suit : null;
		// Nullify needs a glyph standing to drain.
		case 'diamonds':
			return auraItemOf(before, prior!) !== null ? suit : null;
		default:
			return null;
	}
}

/** Whether a move set any hazard off at all, whatever the suit that dealt it. */
export function afflictionFired(before: TombState, after: TombState): boolean {
	return afflictionSuit(before, after) !== null;
}

/* --------------------------------------------------------------- actions */

export function tombMove(state: TombState, from: CardLocation, to: CardLocation): TombState | null {
	if (state.won) return null;
	const cards = tombRun(state, from);
	if (!cards.length) return null;
	if (from.fixture === 'cascade' && !runReachesBottom(state, from, cards)) return null;
	// "Frozen" means no hand can shift it: not a build, not a cell, not the foundation. A movement
	// glyph may still carry it when the rules allow that, which is the only way past a stuck column.
	if (cards.some((card) => immobileBoss(state, card))) return null;

	const source = from.fixture === 'cell' ? from.data[0] : -1;
	const entry = source >= 0 ? draftAt(state, source) : undefined;
	// An item only leaves its slot when it is the one beside the chip: conversions run in order.
	if (entry && source !== convertibleCell(state)) return null;
	// The explicit conversion: a drafted card is not played out, parked or buried on the fog — the chip
	// is the only door, and it is one click rather than a drag.
	if (entry && CLAUSES.explicitConversion) return null;
	// An item may still be played out of its slot — a card is a card — and the play spends it. Played
	// into a free cell it is the conversion the chip counts: the slot turns plain and the chip steps
	// past it. Played into a hallway it has gone to the crypt, which is the one trip a Thief's
	// Pickpocket leaves the empty slot waiting on (see the window at the end of the move) — unless
	// the hallway stands empty, in which case the item is set down in the open and the slot converts
	// like a cell-park, with no restock waiting.

	// A spent item slot claims exactly one card on the very next action, and that card becomes the
	// new item. It need not be the suit that left: an Orc's Scavenger takes any card at all.
	const window = state.itemWindow;
	// The slot must stand empty for a restock: a window opens where an item was played out, so a card
	// landing on a slot that still holds one would bury it and leave two items claiming the same cell.
	const feed =
		window &&
		!entry &&
		to.fixture === 'cell' &&
		to.data[0] === window.cell &&
		!state.game.cells[window.cell] &&
		cards.length === 1 &&			restockTakes(cards[0], window)
			? window
			: null;
	// Only a run the free cells could not carry spends the sack; a normal stack move leaves it armed.
	const overfull = cards.length > moveCapacity(state);
	// The boss is the other card no hand can carry, so shifting him is a use of the spell rather than a
	// stack move that happened to go through: otherwise he is the one card the sack moves for free.
	const carriesBoss = cards.some((card) => isBoss(state, card));
	const sack = hasArm(state, 'sack') && (overfull || carriesBoss);
	const bury = cydsteppCanBury(state, cards, to);
	// CYDSTEPP is the spell that sets the boss down somewhere new, and carrying him is what spends it:
	// an empty hallway is a plain build, so no hand could ever have reached him for that move.
	const lift = hasArm(state, 'cydstepp') && carriesBoss;

	if (source >= 0 && to.fixture === 'foundation') {
		// Home is always an option, wounded or not: the chip's conversion order only governs leaving
		// the cell for the board, and canSendHome enforces it there.
		if (to.data[0] !== foundationIndexOf(cards[0].suit)) return null;
		return attackWith(state, from);
	}

	if (source >= 0) {
		if (!cellCardMovable(state, source)) {
			// The two exceptions to a plain cell card staying put: feeding a spent item slot, and
			// laying it on fog with IMAWAL armed.
			if ((!feed && !bury) || cellTopWounded(state, source)) return null;
		}
	}

	// The grave a card names is the grave it goes home to, in either direction: a drop on another suit's
	// pile is a miss rather than a shot that lands in the pile the pip was always promising.
	if (to.fixture === 'foundation')
		return to.data[0] === foundationIndexOf(cards[0].suit) ? attackWith(state, from) : null;
	if (!bury && !canBuildOn(state, cards, to)) return null;
	// A run longer than the free cells can hold only moves with the sack open.
	if (overfull && !sack) return null;

	const moves = cards.map((card, offset) => ({
		id: cardId(card),
		to:
			to.fixture === 'cell'
				? { fixture: 'cell' as const, data: [to.data[0]] }
				: { fixture: 'cascade' as const, data: [to.data[0], (state.game.tableau[to.data[0]]?.length ?? 0) + offset] },
	}));
	// Every action closes an older window unless this one claims it (or opens a fresh one below).
	// A run the sack carried, or a card buried on the fog, spends the arm; the item stays exhausted.
	let next = cloneWith(state, {
		game: relocate(state, moves),
		itemWindow: null,
		armed: state.armed.filter((arm) => (sack && arm.kind === 'sack') || ((bury || lift) && arm.kind === 'cydstepp') ? false : true),
	});

	// The item left its slot the other way: it is spent, and nothing waits to remake it.
	if (entry && source >= 0) {
		next = cloneWith(next, {
			draft: consumeDraft(next, source),
			armed: next.armed.filter((arm) => arm.cell !== source),
		});
	}

	if (feed) {
		// A pinned party keeps its suit even when a card of another one fills the slot.
					const suit = state.synthetic?.[feed.role] ?? cards[0].suit;
			const ability = abilityFor(feed.role, suit);
		const exhausted = [...next.exhausted];
		exhausted[feed.cell] = false;
		next = cloneWith(next, {
			exhausted,
			// One item per slot: whatever the cell claimed before is replaced, never added to.
			draft: [
				...next.draft.filter((existing) => existing.cell !== feed.cell),
				{ cell: feed.cell, role: feed.role, id: cardId(cards[0]), suit, name: ability.name, text: ability.text },
			],
		});
	}

	// A boss-suit minion parked in a free cell still sets off its power, and a Remedy covers that
	// park exactly as it covers a kill: the arm is checked here, not just inside the aura. A card
	// fed into a spent item slot becomes that item, so it is no longer a monster either way.
	if (CLAUSES.bossAuraPark && from.fixture === 'cascade' && to.fixture === 'cell' && !feed && auraActive(next)) {
		for (const card of cards) next = bossAura(next, card, 'park');
	}

				// Pickpocket: an item played out of its slot into a lived-in hallway has gone to the crypt, so the
		// pocket it emptied waits one action — but only for another suit. The item that just left is the one
		// card that cannot come straight back: a pocket refilled with its own suit is a free refresh, and the
		// whole point of the window is that a second item has to be found and spent first. The chip holds
		// where it is while that window is open, which is what lets a Thief work through a pocket's worth of
		// flasks. An empty hallway is set down in the open instead: no window opens, and the slot converts
		// like a cell-park. It is the item pocket only: the glyph, class and kin pockets keep their own suit,
		// because a card that could re-roll a Thief's class mid-crawl is a different character every three
		// moves rather than a thief. A free cell is the other thing entirely; there the slot is filled by a
		// kill, which Pickpocket leaves wide open (see attackWith).
	const pickpocketed =
		entry &&
		source >= 0 &&
		entry.role === 'consumable' &&
		to.fixture === 'cascade' &&
		(state.game.tableau[to.data[0]]?.length ?? 0) > 0 &&
		!next.game.cells[source] &&
		CLAUSES.thiefPickpocket &&
		hasPassive(state, 'Thief')
		? { cell: source, role: entry.role, suit: entry.suit, takes: 'other' as const }
		: null;

	next = settle(next, currentLevel(state));
	if (pickpocketed) next = cloneWith(next, { itemWindow: pickpocketed });

	return spendArmedItem(next);
}

/**
 * Send a card home, paying the HP cost and applying the boss aura.
 *
 * `allowFatal` is the confirm behind a blow the party cannot afford: the card does not go home, the
 * party spends every heart it has left on the attempt, and the crawl ends on the board it stood on. It
 * never opens any other refused kill — the boss gate, a face-down card and a grave out of reach are
 * still refused outright.
 */
export function attackWith(
	state: TombState,
	from: CardLocation,
	reachThroughCover = false,
	allowFatal = false
): TombState | null {
	const preview = attackPreview(state, from, reachThroughCover);
	const card = cardAt(state.game, from);
	if (!card) return null;
	if (!preview.legal) {
		if (!(allowFatal && preview.fatal)) return null;
		// A bill the track cannot pay is not a kill: the card stays where it lies and the party spends
		// every heart it has left on the attempt. Nothing goes home, so the board — and the par read off
		// it — is the one the delver stood on when the monster won.
		const spent = cloneWith(state, { wounded: wound(state, hp(state)).wounded });
		return cloneWith(spent, { won: true, died: true, fellTo: cardId(card), score: tombScore(spent) });
	}

	const levelBefore = currentLevel(state);
	const wasCell = from.fixture === 'cell';
	const cellIndex = wasCell ? from.data[0] : -1;
	const entry = wasCell ? draftAt(state, cellIndex) : undefined;
	// Only the item's own card carries the item with it. A plain card can lie on top of an item slot,
	// and sending that one home leaves the item, its exhaustion and its restock window untouched.
	// Pickpocket's any-suit restock is the item pocket's alone: slaying a glyph, class or kin card still
	// leaves a window that wants that pocket's own suit, for a Thief as much as for anyone else.
	const pickpocket = CLAUSES.thiefPickpocket && entry?.role === 'consumable' && hasPassive(state, 'Thief');
	const itemCard = !!entry && entry.id === cardId(card);

	let next = state;

	const foundation = foundationIndexOf(card.suit);
	next = cloneWith(next, {
		game: relocate(next, [{ id: cardId(card), to: { fixture: 'foundation', data: [foundation] } }]),
	});

	// Cell conversion: a draft card sent home is gone for good and the cell becomes plain, so any
	// exhaustion it was carrying goes with it — an empty slot has no item left to be spent.
	if (itemCard) {
		const exhausted = [...next.exhausted];
		exhausted[cellIndex] = false;
		next = cloneWith(next, {
			exhausted,
			draft: consumeDraft(next, cellIndex),
			armed: next.armed.filter((arm) => arm.cell !== cellIndex),
		});
	}

	// A power card that was itself the item is already converting its own slot on the way home, so there is no
	// aspect left to force: the bandit takes the slot as it stands, not the next pocket's worth after one.
	next = itemCard ? next : bossAura(next, card, 'kill', wasCell ? cellIndex : undefined);

	// The kill's own wounds are paid last, so a drained item is already face-down when they land.
	next = cloneWith(next, { wounded: wound(next, preview.damage).wounded });

	// Petrify follows the blow: the kin and the class turn face down, left to right, stopping at the
	// class. Anything the kill's own wounds already turned over is left as it is.
	next = stoneGaze(next, card);

	// A spent item going home leaves its slot empty and waiting: the restock is the player's pick on the
	// very next action, and nothing is pulled off the board for them. Miss that action and the window
	// closes — the slot is plain from then on, which is what the chip counting it as converted means.

	const settled = dropKnockedArm(spendArmedItem(settle(next, levelBefore)));
	// Every fatal bill was turned away above: a blow the track can pay leaves the delver standing, even
	// when the last heart of a clear goes home with the card.
	// An item sent home leaves its slot waiting for one action: a card of its suit (any card at all, with a
	// Thief's Pickpocket) restocks the item and the chip stays put. A kill is the exit that earns the wide
	// window: the item was spent on a blow, so the pocket may be rebuilt from anything. Any other action
	// drops the window, so the chip steps left and the cell is ordinary from then on.
	// The explicit conversion retired the refill window: a party card leaves its slot through the chip,
	// so nothing is ever waiting to be fed and the chip never holds for one action.
	if (CLAUSES.explicitConversion) return settled;
	if (!entry || !itemCard || settled.game.cells[cellIndex]) return settled;
	return cloneWith(settled, {
		itemWindow: { cell: cellIndex, role: entry.role, suit: entry.suit, takes: pickpocket ? 'any' : 'same' },
	});
}

/** Single click movement affordance: the best tableau build, if there is one. */
export function tombTapTargets(state: TombState, from: CardLocation): CardLocation[] {
	const cards = tombRun(state, from);
	if (!cards.length) return [];
	if (from.fixture === 'cascade' && !runReachesBottom(state, from, cards)) return [];
	// An ability card is never one click away from the board: playing it out spends it for good, so
	// that price is only paid by a drag. A wounded cell is not one click away from anywhere.
	if (from.fixture === 'cell' && (draftAt(state, from.data[0]) || !cellCardMovable(state, from.data[0]))) return [];
	// A run the free cells cannot hold is not a single click away, sack or no sack.
	if (cards.length > moveCapacity(state) && !hasArm(state, 'sack')) return [];
	const targets: CardLocation[] = [];
	state.game.tableau.forEach((column, index) => {
		const location: CardLocation = { fixture: 'cascade', data: [index, Math.max(0, column.length - 1)] };
		if (canBuildOn(state, cards, location)) targets.push(location);
	});
	return targets;
}

/**
 * The rule that turned a card's move away, in the player's words. The shake is the gesture's own "no";
 * this is the sentence that goes with it, because a shake alone leaves the player guessing which of the
 * tomb's rules they broke. It is only asked after `tombMove` has already refused, so it reads the first
 * gate that fails rather than proving the move legal.
 */
export function refuseMove(state: TombState, from: CardLocation, to: CardLocation): string {
	if (state.won) return 'The crawl is over — start a new one from the Menu.';
	const card = cardAt(state.game, from);
	if (!card) return 'There is nothing to move there.';
	const source = from.fixture === 'cell' ? from.data[0] : -1;
	const entry = source >= 0 ? draftAt(state, source) : undefined;
	const cards = tombRun(state, from);
	if (isFaceDown(state, card)) return 'That card is still fog — dig it before it can move.';
	if (!cards.length) return 'Only an exposed card at the bottom of a hallway can be lifted.';
	if (from.fixture === 'cascade' && !runReachesBottom(state, from, cards))
		return 'Take the run from the bottom of the hallway — the cards below it hold the rest.';
	if (cards.some((other) => immobileBoss(state, other)))
		return 'The boss is Indomitable: no hand moves him. Arm a movement glyph (CYDSTEPP, PISORF, WEYTWUT or the Sack) to shift him.';
	if (entry && CLAUSES.explicitConversion)
		return 'Hero cards are locked until the Burn Counter is advanced to their pocket.';
	if (entry && source !== convertibleCell(state))
		return 'Only the aspect beside the Burn Counter can leave its pocket — burn the ones ahead of it first.';
	if (to.fixture === 'foundation') {
		if (to.data[0] !== foundationIndexOf(card.suit))
			return `That is another suit's grave — this card goes home to the ${card.suit}.`;
		return `That card cannot go home yet — ${homeReason(attackPreview(state, from).reason)}.`;
	}
	if (source >= 0 && cellTopWounded(state, source))
		return 'A wound locks that card — mend it (dig, kill, burn or the Potion) before lifting it.';
	if (to.fixture === 'cell') {
		const cell = to.data[0];
		if (cards.length > 1) return 'A pocket holds one card — a run has to go into a hallway.';
		if (state.game.cells[cell]) return 'That pocket already holds a card.';
		if (stoneCell(state, cell)) return 'Constitution keeps the last pocket shut while the Dwarf is face down.';
		if (dealLock(state, cell) && pickpocketCacheable(state) && card.rank === 'king')
			return 'No king goes in the stash — the locked pocket takes a card below the court.';
		if (dealLock(state, cell))
			return 'The locked pocket only opens to a burn, or to the Thief\u2019s stash.';
		if (lockedCell(state, cell)) return 'That pocket is locked — leave it, or burn it.';
		return 'That card cannot go into that pocket.';
	}
	// A hallway: carrying capacity first, because a run it cannot hold has no legal target anywhere.
	const capacity = moveCapacity(state);
	if (cards.length > capacity)
		return `Not enough open pockets for that run: ${cards.length} cards need ${cards.length - 1} free pockets, and only ${capacity - 1} are open.`;
	const column = state.game.tableau[to.data[0]] ?? [];
	const top = column[column.length - 1];
	if (top && isFaceDown(state, top)) return 'That hallway is still fogged at the bottom — dig it before building on it.';
	return 'Not a valid destination: runs are built in descending rank, alternating red and black.';
}

/** A card in a pocket that will not come out, and the rule holding it. */
export function refuseCell(state: TombState, cell: number): string {
	if (cellTopWounded(state, cell)) return 'A wound locks the card in place — mend it (dig, kill, burn or the Potion) before lifting it.';
	if (draftAt(state, cell) && CLAUSES.explicitConversion)
		return 'Hero cards are locked until the Burn Counter is advanced to their pocket.';
	if (draftAt(state, cell))
		return 'Only the aspect beside the Burn Counter can leave its pocket — burn the ones ahead of it first.';
	return 'That card cannot be lifted right now.';
}

/** Fog that a click could not turn over, and the sight rule that blocked it. */
export function refuseDig(state: TombState, location: CardLocation): string {
	const card = cardAt(state.game, location);
	if (!card) return 'There is nothing to dig there.';
	if (!isFaceDown(state, card)) return 'That card is already face up.';
	if (hasPassive(state, 'Elf'))
		return 'The Elf digs down a lane of exposed number cards — a face card or fog above it closes the lane.';
	return 'Only the bottom card of a hallway can be dug.';
}

/** A card that can neither go home nor find a pocket, and the grave's own reason for refusing it. */
export function refuseHome(state: TombState, location: CardLocation): string {
	const preview = attackPreview(state, location);
	if (!preview.legal) return `That card cannot go home yet — ${homeReason(preview.reason)}.`;
	return 'No hallway will take that card, and no open pocket is left to park it.';
}

/** The grave's refusal in the player's words rather than `canSendHome`'s shorthand. */
function homeReason(reason: string): string {
	switch (reason) {
		case 'no card':
			return 'there is no card there';
		case 'already in its grave':
			return 'it is already home';
		case 'wounded':
			return 'a wound has it locked';
		case 'burn it on the tracker first':
			return 'hero cards leave through the Burn Counter';
		case 'burn the flask slot beside the tracker first':
			return 'the Burn Counter has not reached its pocket yet';
		case 'covered by another card':
			return 'another card covers it';
		case 'face down':
			return 'it is still fog';
		case 'boss: one of its Generals has to fall first':
			return 'one of its Generals has to fall first';
		default:
			return reason;
	}
}

/** An armed spell that a click could not aim: the spell says what it is waiting for. */
export function refuseArmedClick(state: TombState, location: CardLocation): string {
	const aim = state.armed.find((arm) => isAimingKind(arm.kind));
	if (!aim) return 'Nothing in hand needs a target there.';
	switch (aim.kind) {
		case 'pisorf':
			return 'PISORF takes a proper pair first: two exposed, descending cards of alternate colours at the bottom of a hallway.';
		case 'weytwut':
			return 'WEYTWUT swaps two cards — pick the card it should trade with.';
		case 'cydstepp':
			return 'CYDSTEPP needs a card in hand before it can lay it on fog.';
		case 'purity':
			return 'Miasma names a hallway, not a pocket.';
		case 'pickpocket':
			return 'Pickpocket needs an exposed card to stash in the locked pocket.';
		default:
			return 'That target does not work for the spell in hand.';
	}
}

/** An armed spell that a drop could not answer: the one thing that spell is waiting for. */
export function refuseArmed(state: TombState, from: CardLocation, to: CardLocation): string | null {
	if (!state.armed.length) return null;
	const pair = state.armed.find((arm) => arm.kind === 'pisorf' || arm.kind === 'weytwut');
	if (pair?.kind === 'pisorf') {
		if (!pisorfPair(state, from))
			return 'PISORF needs a proper pair: two exposed, descending cards of alternate colours at the bottom of a hallway.';
		if (to.fixture !== 'cell' || state.game.cells[to.data[0]] || shutPocket(state, to.data[0]))
			return 'PISORF sets the pair down in an open pocket — that one is not open.';
		return null;
	}
	if (pair?.kind === 'weytwut') return 'WEYTWUT swaps with the top card of another hallway — not that one.';
	if (state.armed.some((arm) => arm.kind === 'pickpocket'))
		return 'The stash fills only the locked pocket: drop an exposed card there.';
	if (state.armed.some((arm) => arm.kind === 'cydstepp'))
		return 'CYDSTEPP lays the card on fog, or sets it down in an empty hallway.';
	return null;
}

export function tombFirstCell(state: TombState): CardLocation | null {
	const cell = emptyCells(state)[0];
	return cell === undefined ? null : { fixture: 'cell', data: [cell] };
}

/* -------------------------------------------------------------- abilities */

export function abilityUsable(state: TombState, cell: number): boolean {
	const entry = draftAt(state, cell);
	if (
		!entry ||
		state.exhausted[cell] ||
		state.wounded[cell] ||
		(entry.role !== 'glyph' && entry.role !== 'consumable') ||
		state.won ||
		armInCell(state, cell) ||
		state.armed.length >= 2
	)
		return false;
	const kind = kindForAbilityName(draftAbility(state, entry).name);
	if (!kind) return state.armed.length < 2;
	if (!isAimingKind(kind)) return true;
	return !state.armed.some((arm) => isAimingKind(arm.kind));
}

/**
 * Whether the Thief can still claim the deal's locked pocket: it stands shut, he stands unwounded,
 * and no conversion has spent the slot. The lock itself is the once-per-game record — spending it,
 * by stash or by conversion, ends the offer — so there is no window to open and nothing to close.
 */
export function pickpocketCacheable(state: TombState): boolean {
	if (!CLAUSES.pickpocketCache || state.won) return false;
	if (!hasPassive(state, 'Thief')) return false;
	return dealLock(state, DRAFT_CELL_COUNT);
}

/** Whether the deal's lock can be armed for the stash right now. */
export function pickpocketUsable(state: TombState, cell: number): boolean {
	if (cell !== DRAFT_CELL_COUNT || !pickpocketCacheable(state)) return false;
	return (
		!armInCell(state, cell) &&
		state.armed.length < 2 &&
		!state.armed.some((arm) => isAimingKind(arm.kind))
	);
}

/**
 * The stash itself: an exposed card — a hallway top or a pocket top — moves into the deal's locked
 * pocket, which opens as a second flask of the card's own suit. The card becomes the item the way a fed restock does, so it
 * is no longer a monster and sets no aura off; the slot opens with no mend, because the mend is the
 * conversion's bonus and this is the spend that replaces it. The new flask starts fresh, and nothing
 * refreshes it — the one extra item is the whole of the ability, not a refill every level.
 */
export function cachePickpocket(state: TombState, at: CardLocation): TombState | null {
	if (!pickpocketCacheable(state)) return null;
	if (at.fixture !== 'cascade' && at.fixture !== 'cell') return null;
	const card = cardAt(state.game, at);
	if (!card || isFaceDown(state, card)) return null;
	if (at.fixture === 'cascade') {
		const pile = state.game.tableau[at.data[0]] ?? [];
		if (pile[pile.length - 1] !== card) return null;
	} else {
		// A pocket offers its exposed top card only — the hand takes what is uncovered — and never
		// the party itself: a drafted aspect is a heart, not loot.
		const stack = cellCards(state, at.data[0]);
		const top = stack[stack.length - 1];
		if (!top || stack[at.data[1] ?? stack.length - 1] !== top) return null;
		if (draftAt(state, at.data[0])) return null;
	}
	// No king goes in: the boss the way the fog rule names him, and the generals with him — a king
	// is never item material, and the stash must not lift one off the board past Indomitable either.
	if (card.rank === 'king') return null;
	const cell = DRAFT_CELL_COUNT;
	const game = relocate(state, [{ id: cardId(card), to: { fixture: 'cell', data: [cell] } }]);
	const stone = [...state.stone];
	stone[cell] = false;
	const exhausted = [...state.exhausted];
	exhausted[cell] = false;
	const ability = abilityFor('consumable', card.suit);
	return spendArmedItem(
		settle(
			cloneWith(state, {
				game,
				armed: state.armed.filter((arm) => arm.kind !== 'pickpocket'),
				exhausted,
				stone,
				draft: [
					...state.draft,
					{ cell, role: 'consumable', id: cardId(card), suit: card.suit, name: ability.name, text: ability.text },
				],
			}),
			currentLevel(state)
		)
	);
}

export function useAbility(state: TombState, cell: number): TombState | null {
	if (pickpocketUsable(state, cell)) {
		// Arming lights the lock: the stash is the click that spends it, so putting the arm down again
		// (the disarm every other ability allows) costs nothing — arming the lock spends nothing either.
		return cloneWith(state, { armed: [...state.armed, { kind: 'pickpocket', cell }] });
	}
	if (!abilityUsable(state, cell)) return null;
	const entry = draftAt(state, cell)!;
	// Dualcast is read live rather than off the draft: a stoned Wizard's pocket is an item again, so the
	// name that decides what this cast does is the one the party reads right now.
	const ability = draftAbility(state, entry);
	const exhausted = [...state.exhausted];
	// A Remedy is not spent by arming it: the action it covers is what exhausts it.
	if (ability.name !== 'Remedy') exhausted[cell] = true;

	let next = cloneWith(state, { exhausted });
	switch (ability.name) {
		case 'Potion':
			// The Potion drinks for the whole track at once instead of being aimed at one wound.
			next = cloneWith(next, { wounded: next.wounded.map(() => 0) });
			break;
		case 'Elixir':
			next = healGlyph(next);
			break;
		case 'Remedy':
			next = cloneWith(next, { armed: [...next.armed, { kind: 'remedy', cell }] });
			break;
		case 'CYDSTEPP':
			next = cloneWith(next, { armed: [...next.armed, { kind: 'cydstepp', cell }] });
			break;
		case 'Sack':
		case 'BYSSEPS':
			next = cloneWith(next, { armed: [...next.armed, { kind: 'sack', cell }] });
			break;
		case 'Miasma':
		case 'Purity':
			next = cloneWith(next, { armed: [...next.armed, { kind: 'purity', cell }] });
			break;
		case 'PISORF':
		case 'WEYTWUT': {
			const kind = ability.name === 'PISORF' ? 'pisorf' : 'weytwut';
			next = cloneWith(next, { armed: [...next.armed, { kind, cell }] });
			break;
		}
		default:
			break;
	}
	return closeItemWindow(next);
}

/**
 * Drag-and-drop version of an armed ability. A swap always takes the grabbed card and the card it
 * is dropped on, ignoring an earlier click, while a single-target ability just aims at the drop.
 */
export function armedDrop(state: TombState, from: CardLocation, to: CardLocation): TombState | null {
	if (!state.armed.length) return null;
	const pair = state.armed.find((arm) => arm.kind === 'pisorf' || arm.kind === 'weytwut');
	if (pair) {
		const cleared = pair.first
			? cloneWith(state, { armed: state.armed.map((arm) => (arm === pair ? { ...arm, first: undefined } : arm)) })
			: state;
		const picked = armedClick(cleared, from);
		return picked ? armedClick(picked, to) : null;
	}
	const pocket = state.armed.find((arm) => arm.kind === 'pickpocket');
	if (pocket) {
		// The lock is the target and the card is the aim, the reverse of every other armed drop: dragging
		// an exposed card onto the lit lock is the stash, so the drop has to land on that slot and
		// the fill is aimed at the card in hand. The lock holds nothing to take hold of, so the trade has
		// only the one end — the click path's own gate answers it: a covered or face-down card, a
		// drafted aspect or a king still refuses.
		const grabbed = cardAt(state.game, from);
		if (grabbed && to.fixture === 'cell' && to.data[0] === pocket.cell) return armedClick(state, grabbed.location);
		return null;
	}
	// The sack answers the drop itself: the grabbed run is the one it carries.
	// CYDSTEPP answers the drop with the grabbed card laid on the fog.
	// A Remedy covers whatever action comes next, so a drop is just the action it covers.
	return tombMove(state, from, to);
}

export function tombDrop(state: TombState, from: CardLocation, to: CardLocation): TombState | null {
	if (state.armed.length) return armedDrop(state, from, to);
	// An exposed card dropped straight onto the deal's lock is the stash with no arming first: the
	// click path arms the lock and then aims, while a hand already holding the card skips the aim.
	if (
		to.fixture === 'cell' &&
		to.data[0] === DRAFT_CELL_COUNT &&
		(from.fixture === 'cascade' || from.fixture === 'cell') &&
		pickpocketCacheable(state)
	) {
		return cachePickpocket(state, from);
	}
	return tombMove(state, from, to);
}

/** Put an armed ability away unspent: the cell it came from is released again. */
export function disarm(state: TombState, cell?: number): TombState {
	return releaseArm(state, cell);
}

/**
 * A spell whose own card is turned over is knocked out of hand. An arm sits on a face-up card, so it
 * cannot outlive that card: the board would go on offering a cast `abilityUsable` has already
 * refused. It is put down exactly as a disarm puts it down — the cell released and the spell unspent —
 * because losing the spell to a wound reads as a misclick, not as a lost cast.
 * This runs where the injury lands, after the arm that paid for the action has been spent, so an item
 * that pays for the very action is never knocked out of hand by its own bill.
 * Exhaustion needs no rule of its own: casting exhausts a glyph as it arms it, so an armed glyph is
 * already spent, and the only powers that exhaust an unspent item (Burden, Nullify) wound it too.
 */
function dropKnockedArm(state: TombState): TombState {
	if (!state.armed.length) return state;
	const knocked = state.armed.filter(
		(arm) => arm.kind !== 'remedy' && (state.wounded[arm.cell] ?? 0) > 0
	);
	if (!knocked.length) return state;
	// The wound stays: the arm is released, the blow that knocked it out of hand is not undone.
	// A Remedy is spent by the action it covers, so while that action is being resolved the item is in
	// hand: a power that drains it does not knock it out of hand first.
	let next = state;
	for (const arm of knocked) next = releaseArm(next, arm.cell);
	return next;
}

/** Putting a spell down, whether by hand or by having it knocked out of hand. */
function releaseArm(state: TombState, cell?: number): TombState {
	if (!state.armed.length) return state;
	const targets =
		cell === undefined ? state.armed : state.armed.filter((arm) => arm.cell === cell);
	if (!targets.length) return state;
	const cells = new Set(targets.map((arm) => arm.cell));
	const exhausted = [...state.exhausted];
	// Casting spends a glyph or item as it arms it, so putting the cast down hands that one back. A
	// Pickpocket arm spends nothing — the lock is lit, not an item — and releasing it must not touch
	// any slot's exhaustion.
	for (const arm of targets) {
		if (arm.kind !== 'pickpocket') exhausted[arm.cell] = false;
	}
	return closeItemWindow(
		cloneWith(state, { armed: state.armed.filter((arm) => !cells.has(arm.cell)), exhausted })
	);
}

/**
 * Put the first card of a two-click spell down without spending it: the spell stays armed, so a click
 * that cannot use the pick costs a click rather than the cast.
 */
export function unpick(state: TombState): TombState | null {
	const armed = state.armed.find((arm) => arm.first);
	if (!armed) return null;
	return cloneWith(state, {
		armed: state.armed.map((arm) => (arm === armed ? { ...arm, first: undefined } : arm)),
	});
}

/** The one armed spell asking for aim, if any: at most one aiming spell arms at a time. */
function aimingArm(state: TombState): ArmedAbility | undefined {
	return state.armed.find((arm) => isAimingKind(arm.kind));
}

/**
 * Resolve a click while an ability is armed. CYDSTEPP lays a card on the fog, PISORF moves an exposed
 * card anywhere, WEYTWUT swaps two.
 */
export function armedClick(state: TombState, location: CardLocation): TombState | null {
	state = closeItemWindow(state);
	if (!state.armed.length) return null;
	const cell = location.fixture === 'cell' ? location.data[0] : -1;
	const own = cell >= 0 ? armInCell(state, cell) : undefined;

	// Clicking the card that armed the ability puts it away unspent instead of aiming it at itself.
	if (own) return disarm(state, own.cell);

	const armed = aimingArm(state);
	if (!armed) return null;

	const setFirst = (id: string | undefined) =>
		cloneWith(state, {
			armed: state.armed.map((arm) => (arm === armed ? { ...arm, first: id } : arm)),
		});
	const without = (kind: ArmedAbility['kind']) =>
		state.armed.filter((arm) => arm !== armed || arm.kind !== kind);

	// Miasma names a hallway rather than a card: its three bottommost unfogged cards turn to fog, the boss aside.
	if (armed.kind === 'purity') {
		if (location.fixture !== 'cascade') return null;
		const column = state.game.tableau[location.data[0]] ?? [];
		const hidden = [...state.hidden];
		let turned = 0;
		// The mouth is the last card of the pile, so the sweep starts there and walks into the deep
		// end only as far as the spell reaches.
		for (let index = column.length - 1; index >= 0 && turned < MIASMA_REFOG_CARDS; index--) {
			const id = cardId(column[index]!);
			// The boss is not a card the spell can touch, and fog already there is already fog.
			if (id === state.bossId || hidden.includes(id)) continue;
			hidden.push(id);
			turned += 1;
			if (turned === MIASMA_REFOG_CARDS) break;
		}
		if (!turned) return null;
		return spendArmedItem(cloneWith(state, { hidden, armed: state.armed.filter((arm) => arm !== armed) }));
	}

	const held = armed.first ? state.game.cards.find((candidate) => cardId(candidate) === armed.first) : undefined;

	// CYDSTEPP takes a card first, then the fog it is laid on — or an empty hallway, which is the one
	// square a hand can put the boss on and the reason every spell has a way to shift him.
	if (armed.kind === 'cydstepp') {
		const column = foggedColumn(state, location);
		if (column !== null) {
			if (!held) return null;
			return tombMove(state, held.location, { fixture: 'cascade', data: [column] });
		}
		const card = cardAt(state.game, location);
		if (!card || isFaceDown(state, card)) {
			const empty = location.fixture === 'cascade' && !(state.game.tableau[location.data[0]]?.length ?? 0);
			if (empty && held && isBoss(state, held))
				return tombMove(state, held.location, { fixture: 'cascade', data: [location.data[0]] });
			return null;
		}
		if (location.fixture === 'cell' && draftAt(state, location.data[0])) return null;
		return setFirst(cardId(card));
	}

	if (armed.kind === 'pisorf') {
		// Second click: an open free cell takes the whole pair, two cards and two hearts.
		if (armed.first) {
			if (location.fixture !== 'cell') return null;
			const to = location.data[0];
			const upper = state.game.cards.find((candidate) => cardId(candidate) === armed.first);
			// The landing has to be an open free cell: the deal's ration slot is empty but shut, and a
			// bandit's or Constitution's pocket is the same kind of no. `pisorfCanStack` is that gate.
			if (!upper || to === armed.cell || !pisorfCanStack(state, upper.location, to)) return null;
			const pair = pisorfPair(state, upper.location);
			if (!pair) return null;
			// The pair lands in the order it stood: the card that was on top of the column stays on top of
			// the cell. Laid the other way up, the slot offers the card that was *under* it — and if that
			// card is a frozen boss, the cell is dead to the touch and the card above it can never be taken.
			const rest = state.armed.filter((arm) => arm !== armed);
			const game = relocate(cloneWith(state, { armed: rest }), [
				{ id: cardId(pair[0]), to: { fixture: 'cell', data: [to, 0] } },
				{ id: cardId(pair[1]), to: { fixture: 'cell', data: [to, 1] } },
			]);
			let landed = cloneWith(state, { game, armed: rest });
			// A stashed monster sets its power off however it reached the pocket, so the pair PISORF
			// parks pays it as a one-card park would. The cast is one action, so it owes one trigger:
			// a lesser king lying on a boss-suit minion is two carriers and still one park.
			const carrier = CLAUSES.bossAuraPark ? pair.find((member) => carriesPower(landed, member)) : undefined;
			if (carrier) landed = bossAura(landed, carrier, 'park');
			return spendArmedItem(settle(landed, currentLevel(state)));
		}
		// First click: the head of a proper two-card stack.
		const pair = pisorfPair(state, location);
		const head = cardAt(state.game, location);
		if (!pair || !head) return null;
		return setFirst(cardId(head));
	}

	if (armed.kind === 'pickpocket') {
		// The two targets a stashed card can be: a hallway top or a pocket top, never the party
		// itself. The boss is no hand's to take.
		if (location.fixture !== 'cascade' && location.fixture !== 'cell') return null;
		return cachePickpocket(state, location);
	}

	// A draft card in its cell is never a target: an ability only aims at the board.
	if (location.fixture === 'cell') return null;

	// WEYTWUT: two exposed cards trade physical places.
	const card = cardAt(state.game, location);
	if (!card) return null;
	if (!armed.first) return setFirst(cardId(card));
	if (armed.first === cardId(card)) return setFirst(undefined);
	const first = state.game.cards.find((candidate) => cardId(candidate) === armed.first);
	if (!first || isFaceDown(state, first) || isFaceDown(state, card)) return null;
	if (immobileBoss(state, first) || immobileBoss(state, card)) return null;
	const rest = state.armed.filter((arm) => arm !== armed);
	const game = relocate(cloneWith(state, { armed: rest }), [
		{ id: armed.first, to: card.location },
		{ id: cardId(card), to: first.location },
	]);
	return spendArmedItem(settle(cloneWith(state, { game, armed: rest }), currentLevel(state)));
}
