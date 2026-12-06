import {
	getRankForCompare,
	getSuitForCompare,
	initializeDeckOfCards,
	RankList,
	shorthandCard,
	SuitList,
	type Card,
	type CardLocation,
} from './game/card/card';
import { FreeCell } from './game/game';
import {
	bossSlain,
	CLAUSES,
	cellCards,
	depthsOrderOfDraft,
	DRAFT_CELL_COUNT,
	FREE_CELL_COUNT,
	ROLES_BY_DRAW_ORDER,
	TOMB_CASCADE_COUNT,
	abilityFor,
	type DraftCard,
	type TombState,
} from './tombcrawl';

/**
 * A whole board in one line of text, every character a card: the 52 letters of the base64 alphabet,
 * in the deck's own order (`A` is the ace of clubs, `z` the king of spades). No digits, no `+` or `/`,
 * so a boardstring survives a URL, a chat message and a paste box unchanged.
 *
 *     [seed:]<columns>/<cells>~<chip>
 *
 * The seed is provenance and nothing else: it names the crawl the board came from, so the layout sheet
 * and the solver probe have something to read. A puzzle is just a board with no crawl behind it, so
 * the prefix is optional — a string without one decodes to `seed 0`, and encodes back the same way.
 *
 * A pocket left of the chip past the four draw roles is the Thief's second flask: the deal's locked
 * pocket, opened as a consumable of the stashed card's suit. The lock itself is the once-per-game
 * record, so the string carries nothing extra for it.
 *
 * - `columns` is eight pile tokens, bottom card first; `cells` is one token per pocket, left to right.
 * - `*` before a card turns it face down: fog in a column, a wound in a pocket. `!` closes a pocket token
 *   and says the ability there is spent — a pocket with no cards may be `!` alone, a spent slot whose card
 *   has already gone home. `@` alone is a pocket that is locked: the deal opens with one shut and a
 *   bandit shuts more, and a locked slot holds nothing an empty token could say.
 * - `^` before a card marks the boss king. It is the one thing a board cannot imply: the dungeon's
 *   boss is whichever king the deal revealed first, and nothing about where the kings now stand
 *   remembers which one it was.
 * - `~` closes the string with the Burn Counter's mark — every cell left of it is still a hero slot, every
 *   cell to its right is a plain pocket. It has to be written: a conversion moves the chip without moving a
 *   card, so nothing on the board remembers where the boundary fell. `~-1` is the chip off the left edge.
 *
 * Everything else is implied. A card that is not written down has gone home, so the home row is the
 * rest of the deck; the party is read off the pockets left of the chip, one role per pocket in draw
 * order with the ability its suit brings. That leaves the interesting cards — the ones still in the tomb
 * — and nothing else, which is what keeps a mid-crawl board around a hundred characters:
 *
 *     1803:.Qa.zuomjdb.^yvpkifZURM.wtrlgeYWT.N.X.xsqnh/P.V.L.c!...*S.~5
 *
 * A pocket whose card has converted is behind the chip, so it is read as a plain pocket and the role is
 * gone for good; a party card parked back into a converted slot stays plain, which is the fact that used
 * to be lost. A string written before the chip was carried has no `~` and is read the old way: the chip is
 * one past the furthest aspect or stone, and every card it finds there is drafted.
 */

/** One card per letter, in the order `initializeDeckOfCards` lays the deck out. */
export const BOARD_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

const DOWN = '*';
const BOSS = '^';
const SPENT = '!';
const STONE = '@';
const CHIP = '~';
const PILE_SEPARATOR = '.';
const SECTION_SEPARATOR = '/';

function letterFor(card: Card): string {
	return BOARD_ALPHABET[getRankForCompare(card.rank) * 4 + getSuitForCompare(card.suit)];
}

function cardFor(letter: string | undefined): Card | null {
	if (!letter) return null;
	const index = BOARD_ALPHABET.indexOf(letter);
	if (index < 0) return null;
	return {
		rank: RankList[Math.floor(index / 4)],
		suit: SuitList[index % 4],
		location: { fixture: 'deck', data: [0] },
	};
}

/** A pile token: each card with the markers that stick to it. */
const pileText = (cards: { card: Card; down: boolean; boss: boolean }[]): string =>
	cards
		.map(({ card, down, boss }) => `${down ? DOWN : ''}${boss ? BOSS : ''}${letterFor(card)}`)
		.join('');

/**
 * The board as one line, in the grammar above. `withSeed` prints the crawl number when the board has
 * one; pass false for a puzzle that is not tied to a deal.
 */
export function encodeBoard(state: TombState, withSeed = true): string {
	// A boss already home has no card left to mark, and a string cannot name one that is implied;
	// the crawl is won by then, so it is the one thing that is not carried.
	const bossId = state.bossId;
	const mark = (card: Card, down: boolean) => ({
		card,
		down,
		boss: !!bossId && shorthandCard(card) === bossId,
	});
	const columns = state.game.tableau.map((pile) =>
		pileText(pile.map((card) => mark(card, state.hidden.includes(shorthandCard(card)))))
	);
	const cells = state.game.cells.map((_, index) => {
		// A locked pocket: emptied and shut, and the one board fact no card can imply.
		if (state.stone[index]) return STONE;
		const stack = cellCards(state, index);
		const wounded = state.wounded[index] ?? 0;
		const text = pileText(stack.map((card, depth) => mark(card, depth < wounded)));
		return state.exhausted[index] ? text + SPENT : text;
	});
	const head = withSeed && state.seed ? `${state.seed}:` : '';
	// The chip's mark is the one boundary no card can imply: a conversion moves it without moving a card.
	return `${head}${columns.join(PILE_SEPARATOR)}${SECTION_SEPARATOR}${cells.join(PILE_SEPARATOR)}${CHIP}${state.chip}`;
}

/** One pile's cards and flags, before they are placed on a board. */
interface ReadPile {
	cards: { card: Card; down: boolean; boss: boolean }[];
	exhausted: boolean;
}

/**
 * Read one pile token. `*` and `^` mark the card after them face down and boss; in a pocket the
 * wounds are the bottom of the stack, so a face-down card may not sit above a face-up one. `!`
 * closes a pocket token only.
 */
function readPile(text: string, pocket: boolean): ReadPile | null {
	const cards: { card: Card; down: boolean; boss: boolean }[] = [];
	let exhausted = false;
	let faceUp = false;
	for (let index = 0; index < text.length; index += 1) {
		const char = text[index];
		if (char === SPENT) {
			if (!pocket || exhausted || index !== text.length - 1) return null;
			exhausted = true;
			continue;
		}
		let down = false;
		let boss = false;
		while (text[index] === DOWN || text[index] === BOSS) {
			if (text[index] === DOWN) down = true;
			else boss = true;
			index += 1;
		}
		const card = cardFor(text[index]);
		if (!card) return null;
		if (pocket) {
			if (faceUp && down) return null;
			if (!down) faceUp = true;
			if (cards.length === 2) return null;
		}
		cards.push({ card, down, boss });
	}
	// A lone `!` is a spent slot whose card has already gone home: the ability is spent even though there is
	// nothing left lying on its side to show it.
	return { cards, exhausted };
}

/**
 * Read a boardstring back into a position, or null if the text is not one: a bad letter, a repeated
 * card, a column short — the named cards are checked, so a typo is refused rather than played.
 */
export function decodeBoard(text: string): TombState | null {
	const body = text.trim();
	if (!body) return null;

	// A crawl number is the one thing written before the board, and a puzzle simply has none.
	let seed = 0;
	let boardText = body;
	const colon = body.indexOf(':');
	if (colon >= 0) {
		const head = body.slice(0, colon);
		if (!/^\d{1,7}$/.test(head)) return null;
		seed = Number(head);
		boardText = body.slice(colon + 1);
	}

	const parts = boardText.split(SECTION_SEPARATOR);
	if (parts.length !== 2) return null;
	const columnTexts = parts[0].split(PILE_SEPARATOR);
	// The chip closes the string. A board written before it was carried has no mark and is read the old way.
	let cellsText = parts[1];
	let chipMark: number | null = null;
	const mark = cellsText.lastIndexOf(CHIP);
	if (mark >= 0) {
		const tail = cellsText.slice(mark + 1);
		if (!/^-?\d{1,2}$/.test(tail)) return null;
		chipMark = Number(tail);
		cellsText = cellsText.slice(0, mark);
	}
	const cellTexts = cellsText.split(PILE_SEPARATOR);
	if (columnTexts.length !== TOMB_CASCADE_COUNT) return null;
	if (cellTexts.length < DRAFT_CELL_COUNT || cellTexts.length > 9) return null;
	if (chipMark !== null && (chipMark < -1 || chipMark > cellTexts.length)) return null;

	const cards: Card[] = [];
	const seen = new Set<string>();
	let boss: Card | null = null;
	const place = (card: Card, location: CardLocation): boolean => {
		const id = shorthandCard(card);
		if (seen.has(id)) return false;
		seen.add(id);
		cards.push({ ...card, location });
		return true;
	};

	const hidden: string[] = [];
	for (let column = 0; column < columnTexts.length; column += 1) {
		const pile = readPile(columnTexts[column], false);
		if (!pile) return null;
		for (let row = 0; row < pile.cards.length; row += 1) {
			const { card, down, boss: marked } = pile.cards[row];
			if (down) hidden.push(shorthandCard(card));
			if (!place(card, { fixture: 'cascade', data: [column, row] })) return null;
			// One `^` in the whole string, on a card named once.
			if (marked) {
				if (boss) return null;
				boss = card;
			}
		}
	}

	const wounded: number[] = [];
	const exhausted: boolean[] = [];
	const stone: boolean[] = [];
	const pocketTops: (Card | null)[] = [];
	for (let cell = 0; cell < cellTexts.length; cell += 1) {
		if (cellTexts[cell] === STONE) {
			wounded.push(0);
			exhausted.push(false);
			stone.push(true);
			pocketTops.push(null);
			continue;
		}
		stone.push(false);
		const pile = readPile(cellTexts[cell], true);
		if (!pile) return null;
		wounded.push(pile.cards.filter((entry) => entry.down).length);
		exhausted.push(pile.exhausted);
		pocketTops.push(pile.cards.length ? pile.cards[pile.cards.length - 1].card : null);
		// The stack is written bottom first, so the last card is the one the pocket shows.
		for (let depth = 0; depth < pile.cards.length; depth += 1) {
			const { card, boss: marked } = pile.cards[depth];
			if (!place(card, { fixture: 'cell', data: [cell, depth] })) return null;
			if (marked) {
				if (boss) return null;
				boss = card;
			}
		}
	}

	// Every card the string did not name is home, dealt to the foundation its suit owns.
	for (const card of initializeDeckOfCards()) {
		if (seen.has(shorthandCard(card))) continue;
		if (!place(card, { fixture: 'foundation', data: [SuitList.indexOf(card.suit)] })) return null;
	}

	const game = new FreeCell({
		cellCount: cellTexts.length,
		cascadeCount: TOMB_CASCADE_COUNT,
		cards,
	});
	// A pocket shows its top card, and a PISORF stack seats two: the slot reads the deepest one.
	for (let cell = 0; cell < cellTexts.length; cell += 1) {
		let top: Card | null = null;
		for (const card of game.cards) {
			if (card.location.fixture !== 'cell' || card.location.data[0] !== cell) continue;
			if (!top || (top.location.data[1] ?? 0) < (card.location.data[1] ?? 0)) top = card;
		}
		game.cells[cell] = top;
	}

	// The party is the pockets left of the chip: a role per pocket in draw order, its ability from the
	// suit of the card still sitting there. A pocket behind the chip has converted, so its role is gone —
	// and a plain card parked there stays plain rather than reading as the item again.
	const draft: DraftCard[] = [];
	const aspects = chipMark === null ? DRAFT_CELL_COUNT : Math.min(chipMark, cellTexts.length);
	pocketTops.slice(0, aspects).forEach((card, cell) => {
		if (!card) return;
		// A pocket past the four draw roles holds the Thief's second flask: the lock opens as a
		// consumable the moment a card is stashed in it, and no conversion has moved the chip past it.
		const role = ROLES_BY_DRAW_ORDER[cell] ?? 'consumable';
		const ability = abilityFor(role, card.suit);
		draft.push({
			cell,
			role,
			id: shorthandCard(card),
			suit: card.suit,
			name: ability.name,
			text: ability.text,
		});
	});
	// A Wizard's Dualcast gives the item slot a glyph's name at the deal, so a rebuilt board says the same.
	if (CLAUSES.wizardDualcast && draft.some((entry) => entry.role === 'class' && entry.name === 'Wizard')) {
		const item = draft.find((entry) => entry.role === 'consumable');
		if (item) {
			const glyph = abilityFor('glyph', item.suit);
			item.name = glyph.name;
			item.text = glyph.text;
		}
	}

	// Constitution is a property of the deal, and the pocket it opened is one thing a board does not lose: a
	// track's own row is the med cell count, so a wider board is a Dwarf's even after his card has converted.
	const constitution = CLAUSES.dwarfConstitution && game.cells.length > DRAFT_CELL_COUNT + FREE_CELL_COUNT.med;
	// A board written without a chip mark is read the old way: the deal set the chip right of the party, and
	// only a conversion moves it, so it is one past the furthest slot that is still an aspect or a stone.
	const shut = stone.flatMap((shut, cell) => (shut ? [cell] : []));
	const chip = chipMark ?? Math.max(-1, ...draft.map((entry) => entry.cell), ...shut) + 1;

	const state: TombState = {
		game,
		seed,
		hidden,
		draft,
		bossId: boss ? shorthandCard(boss) : null,
		bossSuit: boss ? boss.suit : null,
		// A pasted Depths board still reads its order off four drafted kings, while a converted
		// slot has spent the party it names — same bargain as the roles the string implies.
		depthsOrder: depthsOrderOfDraft(draft),
		constitution,
		stone,
		chip,
		exhausted,
		wounded,
		won: false,
		died: false,
		fellTo: null,
		score: null,
		armed: [],
		itemWindow: null,
		synthetic: null,
	};
	return state;
}
