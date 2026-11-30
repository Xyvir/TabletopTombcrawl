/**
 * What a finger can pick up on the tomb, and where it may put it down. The board is the rules' own, so
 * the drag asks `tombcrawl` what is legal rather than keeping a second copy: every target here is a
 * question put to the same gate the click path uses, which is what keeps the two gestures in step.
 */
import type { CardLocation, CardSequence } from './game/card/card';
import {
	attackPreview,
	canBuildOn,
	cardAt,
	cellCards,
	cellCardMovable,
	cydsteppCanBury,
	emptyCells,
	isFaceDown,
	moveCapacity,
	cachePickpocket,
	pickpocketCacheable,
	DRAFT_CELL_COUNT,
	tombRun,
	type TombState,
} from './tombcrawl';

export function tombDragRun(state: TombState, location: CardLocation): CardSequence | null {
	if (location.fixture === 'foundation') return null;
	if (location.fixture === 'cell') {
		// A plain scratch cell hands its card back; a drafted item waits for the chip to reach it.
		const index = location.data[0];
		const card = state.game.cells[index];
		if (!card) return null;
		// An armed CYDSTEPP can pick up a wounded card that would otherwise be locked.
		const cydsteppLift = state.armed.some((arm) => arm.kind === 'cydstepp');
		const parked = !cellCardMovable(state, index) && !cydsteppLift;
		if (parked && !attackPreview(state, location).legal) return null;
		return { location, cards: [card], peekOnly: false };
	}
	// BURNDAYRAZ hands you a single card however deeply it lies: reaching under cover is the
	// spell's whole point, and the spell only ever burns the one card it was given.
	if (state.armed.some((arm) => arm.kind === 'burndayraz')) {
		const held = tombRun(state, location);
		return held.length ? { location, cards: [held[0]], peekOnly: false } : null;
	}
	const run = tombRun(state, location);
	const column = state.game.tableau[location.data[0]] ?? [];
	if (!run.length || run[run.length - 1] !== column[column.length - 1]) return null;
	return { location, cards: run, peekOnly: false };
}

export function tombDragTargets(state: TombState, location: CardLocation): string[] {
	const run = tombDragRun(state, location);
	if (!run) return [];
	const arm = state.armed.find((entry) => entry.kind === 'pisorf' || entry.kind === 'weytwut') ?? state.armed[0];
	if (arm && arm.kind === 'pisorf') {
		// the whole pair goes into one open free cell
		return emptyCells(state).map((index) => `cell:${index}`);
	}
	if (arm && arm.kind === 'weytwut') {
		// a swap can take a card from any other column
		const fromColumn = location.fixture === 'cascade' ? location.data[0] : -1;
		return state.game.tableau
			.map((_, index) => index)
			.filter((index) => index !== fromColumn && (state.game.tableau[index]?.length ?? 0) > 0)
			.map((index) => `cascade:${index}`);
	}
	// Pickpocket: the deal's lock takes one exposed card — a hallway top or a pocket top — which
	// becomes a second flask. The lock lights beside the ordinary targets whenever the stash is legal
	// — aimed or not, since a hand already holding the card skips the aim — and asking
	// `cachePickpocket` itself is what keeps the lit target and the rule that answers it in step:
	// a king, a face-down or covered card, or a drafted aspect simply lights nothing.
	const cache: string[] = [];
	if (run.cards.length === 1 && pickpocketCacheable(state)) {
		if (location.fixture === 'cascade') {
			const pile = state.game.tableau[location.data[0]] ?? [];
			const top = pile[pile.length - 1];
			if (top && cardAt(state.game, location) === top && cachePickpocket(state, location)) {
				cache.push(`cell:${DRAFT_CELL_COUNT}`);
			}
		} else if (location.fixture === 'cell') {
			const stack = cellCards(state, location.data[0]);
			const top = stack[stack.length - 1];
			if (top && cardAt(state.game, location) === top && cachePickpocket(state, location)) {
				cache.push(`cell:${DRAFT_CELL_COUNT}`);
			}
		}
	}
	const keys: string[] = [];
	// A drafted item left of the chip, or a wounded cell, has no board targets.
	const parked = location.fixture === 'cell' && !cellCardMovable(state, location.data[0]);
	// A run longer than the free cells can hold only moves with the sack open.
	const overfull = run.cards.length > moveCapacity(state) && !state.armed.some((entry) => entry.kind === 'sack');
	state.game.tableau.forEach((column, index) => {
		const target = { fixture: 'cascade' as const, data: [index, Math.max(0, column.length - 1)] };
		if ((!parked && !overfull && canBuildOn(state, run.cards, target)) || cydsteppCanBury(state, run.cards, target))
			keys.push(`cascade:${index}`);
	});
	if (!parked && !overfull && run.cards.length === 1) emptyCells(state).forEach((index) => keys.push(`cell:${index}`));
	if (attackPreview(state, location).legal) {
		state.game.foundations.forEach((_, index) => keys.push(`foundation:${index}`));
	}
	return [...cache, ...keys];
}
