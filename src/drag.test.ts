import { describe, expect, test } from 'vitest';
import { tombDragRun, tombDragTargets } from './drag';
import { initializeDeckOfCards, shorthandCard, type Card, type CardLocation } from './game/card/card';
import { FreeCell } from './game/game';
import type { DraftCard, TombState } from './tombcrawl';

const cascade = (column: number, row = 0): CardLocation => ({ fixture: 'cascade', data: [column, row] });
const cell = (index: number): CardLocation => ({ fixture: 'cell', data: [index] });

/**
 * A Thief party with the deal's lock still shut and one exposed card in each of two hallways:
 * everything the Pickpocket stash needs, and nothing else that would answer a drag.
 */
const PARTY: DraftCard[] = [
	{ cell: 0, role: 'kin', id: '9D', suit: 'diamonds', name: 'Elf', text: '' },
	{ cell: 1, role: 'class', id: 'TD', suit: 'diamonds', name: 'Thief', text: '' },
	{ cell: 2, role: 'glyph', id: '7C', suit: 'clubs', name: 'PISORF', text: '' },
	{ cell: 3, role: 'consumable', id: '5C', suit: 'clubs', name: 'Elixir', text: '' },
];

interface Setup {
	columns?: string[][];
	hidden?: string[];
	boss?: string;
	/** Slots shut: the deal's lock at 4 unless the test names another. */
	stone?: number[];
	wounded?: number[];
	/** Parked cards: [cell, id] pairs lying in free pockets. */
	cells?: [number, string][];
}

function makeState({
	columns = [['7H'], ['8H']],
	hidden = [],
	boss,
	stone = [4],
	wounded = [],
	cells = [],
}: Setup = {}): TombState {
	const cards: Card[] = initializeDeckOfCards();
	const byId = new Map<string, Card>(cards.map((card) => [shorthandCard(card), card]));
	const used = new Set<string>();
	const place = (id: string, location: CardLocation) => {
		const card = byId.get(id);
		if (!card) throw new Error(`unknown card ${id}`);
		card.location = location;
		used.add(id);
	};
	columns.forEach((column, c) => column.forEach((id, i) => place(id, cascade(c, i))));
	PARTY.forEach((entry) => place(entry.id, cell(entry.cell)));
	cells.forEach(([at, id]) => place(id, cell(at)));
	let deck = 0;
	for (const card of cards) if (!used.has(shorthandCard(card))) card.location = { fixture: 'deck', data: [deck++] };

	const game = new FreeCell({ cellCount: 7, cascadeCount: 8, cards });
	return {
		game,
		seed: 1,
		hidden,
		draft: PARTY,
		bossId: boss ?? null,
		bossSuit: boss ? 'hearts' : null,
		depthsOrder: null,
		constitution: false,
		stone: Array.from({ length: 7 }, (_, index) => stone.includes(index)),
		chip: Math.max(...PARTY.map((entry) => entry.cell), ...stone) + 1,
		exhausted: Array.from({ length: 7 }, () => false),
		wounded: Array.from({ length: 7 }, (_, index) => (wounded.includes(index) ? 1 : 0)),
		won: false,
		died: false,
		fellTo: null,
		score: null,
		armed: [],
		itemWindow: null,
		synthetic: null,
	};
}

describe('the Pickpocket drag', () => {
	test('a drafted aspect is not a hand to take, lock or no lock', () => {
		const state = makeState();
		expect(tombDragRun(state, cell(3))).toBeNull();
	});

	test('lights the deal lock for an exposed hallway top', () => {
		const state = makeState();
		expect(tombDragTargets(state, cascade(0))).toContain('cell:4');
		expect(tombDragTargets(state, cascade(1))).toContain('cell:4');
	});

	test('lights nothing deeper than the one exposed card the stash takes', () => {
		const state = makeState({ columns: [['7H'], ['8H', '7S']] });
		expect(tombDragRun(state, cascade(1))?.cards).toHaveLength(2);
		expect(tombDragTargets(state, cascade(1))).not.toContain('cell:4');
		expect(tombDragTargets(state, cascade(0))).toContain('cell:4');
	});

	test('leaves the boss and a fogged top out of the stash', () => {
		const bossed = makeState({ columns: [['KH'], ['8H']], boss: 'KH' });
		expect(tombDragTargets(bossed, cascade(0))).not.toContain('cell:4');
		expect(tombDragTargets(bossed, cascade(1))).toContain('cell:4');

		const fogged = makeState({ columns: [['7H'], ['8H']], hidden: ['7H'] });
		expect(tombDragTargets(fogged, cascade(0))).not.toContain('cell:4');
		expect(tombDragTargets(fogged, cascade(1))).toContain('cell:4');
	});

	test('lights the deal lock for a parked pocket card', () => {
		const state = makeState({ cells: [[5, '9C']] });
		expect(tombDragRun(state, cell(5))?.cards.map(shorthandCard)).toEqual(['9C']);
		expect(tombDragTargets(state, cell(5))).toContain('cell:4');
	});

	test('leaves a parked king and the party itself out of the stash', () => {
		const royal = makeState({ cells: [[5, 'KS']] });
		expect(tombDragTargets(royal, cell(5))).not.toContain('cell:4');

		// a drafted pocket is not a hand at all: the drag never starts, lock or no lock
		const state = makeState({ cells: [[5, '9C']] });
		expect(tombDragRun(state, cell(1))).toBeNull();
		expect(tombDragTargets(state, cell(1))).toEqual([]);
	});

	test('offers no lock once the stash is spent or the Thief is down', () => {
		// the lock open is a plain pocket: the slot is still a drop, but a park, not the stash
		const spent = { ...makeState(), stone: Array.from({ length: 7 }, () => false) };
		expect(tombDragTargets(spent, cascade(0))).toContain('cell:4');

		// a wounded Thief is no Thief: his passive is face down with him
		const down = makeState({ wounded: [1] });
		expect(tombDragTargets(down, cascade(0))).not.toContain('cell:4');
	});
});
