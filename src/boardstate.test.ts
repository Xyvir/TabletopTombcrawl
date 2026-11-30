import { describe, expect, test } from 'vitest';
import {
	attackPreview,
	attackWith,
	cachePickpocket,
	cellCards,
	convertChip,
	createTombState,
	currentLevel,
	FREE_CELL_COUNT,
	foundationTopRank,
	hasPassive,
	hp,
	isFaceDown,
	revealFaceDown,
	tombPar,
	withSyntheticLoadout,
	type TombState,
} from './tombcrawl';
import { decodeBoard, encodeBoard } from './boardstate';
import { shorthandCard } from './game/card/card';

/** The cards still in the tomb, with a pocket's missing depth read as 0, so both boards compare. */
function board(state: TombState) {
	return state.game.cards
		.filter((card) => card.location.fixture !== 'foundation')
		.map(
			(card) =>
				`${shorthandCard(card)} ${card.location.fixture} ${card.location.data[0]} ${
					card.location.data[1] ?? 0
				}`
		)
		.sort();
}

/** The home row as a set: a boardstring implies which cards are home, but not which slot they sit in. */
function home(state: TombState) {
	return state.game.cards
		.filter((card) => card.location.fixture === 'foundation')
		.map((card) => shorthandCard(card))
		.sort();
}

/** The first legal home play from a column, which also shortens that column by one. */
function homeFromCascade(state: TombState): TombState | null {
	for (const card of state.game.cards) {
		if (card.location.fixture !== 'cascade') continue;
		if (!attackPreview(state, card.location).legal) continue;
		return attackWith(state, card.location);
	}
	return null;
}

function firstDig(state: TombState) {
	for (const card of state.game.cards) {
		if (!isFaceDown(state, card) || !revealFaceDown(state, card.location)) continue;
		return card.location;
	}
	return null;
}

describe('boardstring', () => {
	test('a dealt board round-trips with its party read off the pockets', () => {
		const dealt = createTombState(1803, FREE_CELL_COUNT.med);
		const text = encodeBoard(dealt);
		const back = decodeBoard(text);
		expect(back).not.toBeNull();
		expect(board(back!)).toEqual(board(dealt));
		expect(home(back!)).toEqual(home(dealt));
		expect(back!.hidden.slice().sort()).toEqual(dealt.hidden.slice().sort());
		expect(back!.draft.map((entry) => entry.id)).toEqual(
			dealt.game.cells.slice(0, 4).map((card) => shorthandCard(card!))
		);
		expect(back!.draft.map((entry) => entry.name)).toEqual(dealt.draft.map((entry) => entry.name));
		expect(back!.seed).toBe(1803);
		expect(hp(back!)).toBe(hp(dealt));
		expect(currentLevel(back!)).toBe(currentLevel(dealt));
		expect(tombPar(back!)).toBe(tombPar(dealt));
	});

	test('writes the deal’s locked pocket, and reads the chip back beside it', () => {
		const dealt = createTombState(1803, FREE_CELL_COUNT.med);
		const text = encodeBoard(dealt);
		expect(text).toContain('@');
		const back = decodeBoard(text)!;
		expect(back.chip).toBe(5);
		expect(back.stone[4]).toBe(true);
	});

	test('a played board keeps its fog, its homes, its wounds and its level', () => {
		const dealt = createTombState(4, FREE_CELL_COUNT.med);
		const homePlay = homeFromCascade(dealt);
		expect(homePlay).not.toBeNull();
		const at = firstDig(homePlay!);
		expect(at).not.toBeNull();
		const played = revealFaceDown(homePlay!, at!)!;

		const text = encodeBoard(played);
		const back = decodeBoard(text)!;
		expect(board(back)).toEqual(board(played));
		expect(home(back)).toEqual(home(played));
		expect(back.hidden.slice().sort()).toEqual(played.hidden.slice().sort());
		expect(hp(back)).toBe(hp(played));
		expect(currentLevel(back)).toBe(currentLevel(played));
		expect(tombPar(back)).toBe(tombPar(played));
		for (const suit of ['spades', 'hearts', 'clubs', 'diamonds'] as const)
			expect(foundationTopRank(back, suit)).toBe(foundationTopRank(played, suit));
		// The same board prints the same line every time, so two transcripts can be diffed.
		expect(encodeBoard(back)).toBe(text);
	});

	test('reads a spent pocket and a wounded one', () => {
		const dealt = createTombState(12, FREE_CELL_COUNT.med);
		const marked: TombState = {
			...dealt,
			exhausted: dealt.exhausted.map((_, cell) => cell === 1),
			wounded: dealt.wounded.map((_, cell) => (cell === 0 ? 1 : 0)),
		};
		const text = encodeBoard(marked);
		expect(text).toContain('*');
		expect(text).toContain('!');
		const back = decodeBoard(text)!;
		expect(back.exhausted[1]).toBe(true);
		expect(back.wounded[0]).toBe(1);
		expect(cellCards(back, 0)).toHaveLength(1);
		expect(hp(back)).toBe(hp(marked));
	});

	test('carries the chip, so a converted pocket stays plain', () => {
		const dealt = createTombState(1803, FREE_CELL_COUNT.med);
		// The deal's own locked pocket goes first, then the flask's aspect: the chip walks left each time.
		const once = convertChip(dealt)!;
		const twice = convertChip(once)!;
		expect(twice.chip).toBe(3);
		expect(twice.draft).toHaveLength(3);

		const text = encodeBoard(twice);
		expect(text.endsWith('~3')).toBe(true);
		const back = decodeBoard(text)!;
		expect(back.chip).toBe(3);
		// Three aspects, not four: the card still lying in the converted pocket is a plain card now.
		expect(back.draft.map((entry) => entry.cell)).toEqual([0, 1, 2]);
		expect(back.draft.map((entry) => entry.id)).toEqual(twice.draft.map((entry) => entry.id));
		expect(board(back)).toEqual(board(twice));
		expect(encodeBoard(back)).toBe(text);
	});

	test('a spent pocket with no card left in it still says so', () => {
		const dealt = createTombState(1803, FREE_CELL_COUNT.med);
		const spent: TombState = { ...dealt, exhausted: dealt.exhausted.map((_, cell) => cell === 5) };
		const text = encodeBoard(spent);
		const back = decodeBoard(text)!;
		expect(back.exhausted[5]).toBe(true);
		expect(cellCards(back, 5)).toHaveLength(0);
		expect(encodeBoard(back)).toBe(text);
	});

	test('a board written before the chip was carried is read by inference', () => {
		const dealt = createTombState(1803, FREE_CELL_COUNT.med);
		const legacy = encodeBoard(dealt).replace(/~-?\d+$/, '');
		expect(legacy).not.toContain('~');
		const back = decodeBoard(legacy)!;
		expect(back.chip).toBe(dealt.chip);
		expect(back.draft.map((entry) => entry.cell)).toEqual(dealt.draft.map((entry) => entry.cell));
		// The old text is not what the board prints now: it gains its mark on the way out.
		expect(encodeBoard(back)).not.toBe(legacy);
	});

	test('marks the boss king where it stands', () => {
		const found = Array.from({ length: 40 }, (_, index) => index + 1)
			.map((seed) => createTombState(seed, FREE_CELL_COUNT.med))
			.find((state) => state.bossId);
		expect(found).toBeDefined();
		const text = encodeBoard(found!);
		expect(text).toContain('^');
		const back = decodeBoard(text)!;
		expect(back.bossId).toBe(found!.bossId);
		expect(back.bossSuit).toBe(found!.bossSuit);
	});

	test('a seedless board is a puzzle, and stays one', () => {
		const dealt = createTombState(1803, FREE_CELL_COUNT.med);
		const text = encodeBoard(dealt, false);
		expect(text).not.toContain(':');
		const back = decodeBoard(text)!;
		expect(back.seed).toBe(0);
		expect(board(back)).toEqual(board(dealt));
		// A board with no crawl behind it never grows one.
		expect(encodeBoard(back)).toBe(text);
		// The seeded form still carries its number through.
		expect(decodeBoard(encodeBoard(dealt))!.seed).toBe(1803);
	});

	test("the Thief's stashed flask round-trips as a fifth draft entry", () => {
		const dealt = createTombState(1803, FREE_CELL_COUNT.med);
		const thief = withSyntheticLoadout(dealt, '*d**');
		expect(hasPassive(thief, 'Thief')).toBe(true);
		// an exposed non-king hallway top: kings are the boss's business, never the stash's
		const top = thief.game.tableau
			.map((pile, column) => ({ top: pile[pile.length - 1], column, row: pile.length - 1 }))
			.find(({ top }) => !!top && top.rank !== 'king' && !isFaceDown(thief, top));
		expect(top).toBeDefined();
		const stashed = cachePickpocket(thief, { fixture: 'cascade', data: [top!.column, top!.row] })!;
		const text = encodeBoard(stashed);
		const back = decodeBoard(text)!;
		expect(back.chip).toBe(5);
		expect(back.draft.map((entry) => entry.cell)).toEqual([0, 1, 2, 3, 4]);
		expect(back.draft[4]).toMatchObject({
			role: 'consumable',
			suit: top!.top.suit,
			id: shorthandCard(top!.top),
		});
		expect(board(back)).toEqual(board(stashed));
		expect(encodeBoard(back)).toBe(text);
	});

	test('refuses text that is not a board', () => {
		expect(decodeBoard('')).toBeNull();
		expect(decodeBoard('1803')).toBeNull();
		expect(decodeBoard('crawl #1803')).toBeNull();
		// A card named twice: eight columns all holding the same card.
		expect(decodeBoard(`E.E.E.E.E.E.E.E/ABCD`)).toBeNull();
		// A column went missing, so the board no longer holds eight piles.
		const dealt = createTombState(1803, FREE_CELL_COUNT.med);
		expect(decodeBoard(encodeBoard(dealt).replace('.', ''))).toBeNull();
	});
});
