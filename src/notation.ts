import { shorthandCard, type Card, type CardLocation } from './game/card/card';
import {
	DRAFT_CELL_COUNT,
	ROLE_WORD,
	TOMB_RULES,
	currentLevel,
	dealLock,
	hp,
	maxHp,
	parCleared,
	tombPar,
	type ArmedAbility,
	type TombState,
} from './tombcrawl';

/**
 * One vocabulary for reading a move, shared by the solver's printed lines and the playtest recorder,
 * so a human transcript can be compared with a simulated one line for line.
 */

/** Where a pile sits, the way a printed line reads it. */
export function where(location: CardLocation): string {
	if (location.fixture === 'cascade') return `col ${location.data[0] + 1}`;
	if (location.fixture === 'cell') return `cell ${location.data[0] + 1}`;
	return location.fixture;
}

export const cardName = (card: Card) => shorthandCard(card);

export const digLabel = (card: Card, at: CardLocation) =>
	`dig   ${cardName(card)} ${where(at)} row ${(at.data[1] ?? 0) + 1}`;
export const homeLabel = (card: Card) => `home  ${cardName(card)} -> ${card.suit} foundation`;
export const parkLabel = (card: Card, from: CardLocation, to: CardLocation) =>
	`park  ${cardName(card)} ${where(from)} -> ${where(to)}`;
export const armLabel = (name: string, slot: number) => `arm   ${name} (cell ${slot + 1})`;
export const disarmLabel = (name: string, slot: number) => `drop  ${name} (cell ${slot + 1})`;
export const useLabel = (name: string, slot: number) => `use   ${name} (cell ${slot + 1})`;
export const burnLabel = (name: string, slot: number) => `burn ${name} (cell ${slot + 1})`;
export const pickpocketLabel = (card: Card, at: CardLocation) =>
	`cache ${cardName(card)} ${where(at)} -> cell ${DRAFT_CELL_COUNT + 1}`;

export function moveLabel(cards: Card[], from: CardLocation, to: CardLocation, buried: boolean): string {
	const what = cards.map(cardName).join(' ');
	return `move  ${what} ${where(from)} -> ${where(to)}${buried ? ' (onto fog)' : ''}`;
}

/** fog, hearts, level and par: the trailing columns every printed step ends with. */
export function boardSummary(state: TombState): string {
	return `fog ${state.hidden.length}  hp ${hp(state)}/${maxHp(state)}  lvl ${currentLevel(state)}  par ${tombPar(state)}  ${parCleared(state).toFixed(1)}%`;
}

const sameLocation = (a: CardLocation, b: CardLocation) =>
	a.fixture === b.fixture && a.data.join('.') === b.data.join('.');

/**
 * Read one committed change as a single line, the way the solver would print the same move. It works
 * from the two boards rather than from the action, so the recorder never needs to be told what the
 * player did: a click that hops a card and then sends it home reads as the home play it turned into.
 */
export function describeStep(before: TombState, after: TombState): string | null {
	const was = new Map(before.game.cards.map((card) => [shorthandCard(card), card]));
	const now = new Map(after.game.cards.map((card) => [shorthandCard(card), card]));
	const old = (card: Card) => was.get(shorthandCard(card));

	// A fatal blow sends nothing home, so the only trace of it on the board is the fall itself. It is
	// read before the move branches because nothing moved.
	if (after.died && !before.died && after.fellTo) return `fall to ${after.fellTo}`;

	// A card that reached a foundation: the loudest thing that can happen in a move.
	const homed = [...now.values()].filter(
		(card) => card.location.fixture === 'foundation' && old(card)?.location.fixture !== 'foundation'
	);
	if (homed.length === 1) return homeLabel(homed[0]);
	if (homed.length > 1) return `home  ${homed.map(cardName).join(' ')} -> ${homed[0].suit} foundations`;

	// Cards that changed pile: a park into a cell, a build, a bury, a swap. This comes before the
	// armed slot, because a move made under an armed item changes that slot too: the Remedy covering
	// a park is spent by the park, and a bury spends the IMAWAL that allowed it. The line has to say
	// what actually moved, or the move disappears from the transcript entirely.
	// A bandit's shove is the hazard's move, not the player's: the card it takes leaves a locked slot now, and
	// the line has to record what the player did.
	const shut = new Set(after.stone.flatMap((stone, cell) => (stone ? [cell] : [])));
	const moved = [...now.values()].filter((card) => {
		const previous = old(card);
		if (!previous || sameLocation(previous.location, card.location)) return false;
		return !(previous.location.fixture === 'cell' && shut.has(previous.location.data[0]));
	});
	if (moved.length === 2) {
		const [a, b] = moved;
		const fromA = old(a)?.location;
		const fromB = old(b)?.location;
		if (fromA && fromB && sameLocation(fromA, b.location) && sameLocation(fromB, a.location))
			return `swap  ${cardName(a)} ${where(fromA)} <-> ${cardName(b)} ${where(fromB)}`;
	}
	if (!moved.length) {
		// A conversion: a hero slot leaves the draft without moving anywhere, and the chip steps. Nothing
		// else on the board changes, so this is the only line that can describe it.
		const converted = before.draft.find((entry) => !after.draft.some((now) => now.cell === entry.cell));
		if (converted) return burnLabel(converted.name, converted.cell);
		// A locked pocket: the chip spends an empty slot for its mend, so nothing on the board changes but the
		// chip's own mark. The deal's own lock prints the same way — it is the first thing a burned line does.
		if (after.chip !== before.chip) return burnLabel('ration slot', before.chip - 1);
	}
	if (moved.length) {
		const first = moved[0];
		const from = old(first)?.location ?? first.location;
		const under =
			first.location.fixture === 'cascade' && first.location.data[1] > 0
				? (after.game.tableau[first.location.data[0]]?.[first.location.data[1] - 1] ?? null)
				: null;
		const buried = !!under && before.hidden.includes(shorthandCard(under));
		// A card put into the deal's still-locked pocket is the Thief's stash, not a park: a park into a
		// shut slot is refused, so the lock standing in the board before is what tells the two apart.
		if (first.location.fixture === 'cell' && dealLock(before, first.location.data[0]))
			return pickpocketLabel(first, from);
		if (first.location.fixture === 'cell' && from.fixture === 'cascade')
			return parkLabel(first, from, first.location);
		return moveLabel(moved, from, first.location, buried);
	}

	// Fog lifting off a card with nothing else on the board changing is a dig. It is read after the move
	// branches because a tomb's hazard can lift fog on a park or a build too: printing that as a dig
	// dropped the card that actually moved, and the transcript then could not be replayed.
	const dug = [...now.values()].filter(
		(card) => before.hidden.includes(shorthandCard(card)) && !after.hidden.includes(shorthandCard(card))
	);
	if (dug.length) {
		const card = dug[0];
		const at = old(card)?.location ?? card.location;
		return digLabel(card, at);
	}

	// Aiming Miasma at a hallway turns its mouth cards to fog: nothing moves and the spell is spent, so
	// without its own print the cast would read as putting the spell away unspent.
	const arm = before.armed.find((entry) => entry.kind === 'purity');
	const fogged = after.hidden.filter((id) => !before.hidden.includes(id));
	if (arm && fogged.length) {
		const landed = fogged.map((id) => (now as Map<string, Card>).get(id)).find((card) => card?.location.fixture === 'cascade');
		const entry = before.draft.find((candidate) => candidate.cell === arm.cell);
		if (landed?.location.fixture === 'cascade' && entry) {
			return `drop  ${entry.name} (cell ${arm.cell + 1}) -> col ${landed.location.data[0] + 1}`;
		}
	}

	// Arming or dropping a spell: no card moves, so this is the whole of the step.
	const beforeArm = before.armed;
	const afterArm = after.armed;
	const key = (arm: ArmedAbility) => arm.kind + ':' + arm.cell;
	const added = afterArm.filter((arm) => !beforeArm.some((other) => key(other) === key(arm)));
	const removed = beforeArm.filter((arm) => !afterArm.some((other) => key(other) === key(arm)));
	if (added.length + removed.length === 1) {
		const arm = (added[0] ?? removed[0]);
		const entry =
			after.draft.find((candidate) => candidate.cell === arm.cell) ??
			before.draft.find((candidate) => candidate.cell === arm.cell);
		if (entry) return added.length ? armLabel(entry.name, arm.cell) : disarmLabel(entry.name, arm.cell);
	}

	// An item spent without moving anything: a Potion drunk, an Elixir taken.
	const spent = after.draft.find((entry) => after.exhausted[entry.cell] && !before.exhausted[entry.cell]);
	if (spent) return useLabel(spent.name, spent.cell);

	return null;
}

/** A recorded step: the line to print and the board it arrived at. */
export interface RecordedStep {
	label: string;
	state: TombState;
}

const pad = (text: string, width: number) => (text.length >= width ? text : text + ' '.repeat(width - text.length));
const left = (text: string, width: number) => (text.length >= width ? text.slice(0, width) : ' '.repeat(width - text.length) + text);

function party(state: TombState): string {
	return state.draft
		.slice()
		.sort((a, b) => a.cell - b.cell)
		.map((entry) => `${ROLE_WORD[entry.role]} ${entry.name}`)
		.join(' · ');
}

/**
 * A pasteable session: the seed, the party, then one numbered line per move with the board it left,
 * in the same shape as `npm run solve` prints. Two transcripts of the same seed can be diffed.
 */
export function transcript(start: TombState, steps: RecordedStep[]): string {
	const free = start.game.cells.length - DRAFT_CELL_COUNT;
	const lines = [
		`seed ${start.seed}  ·  ${free} free cells  ·  level up heals ${TOMB_RULES.levelUpHeal}`,
		`boss  ${start.depthsOrder ? 'darkest depths, every hazard live' : start.bossSuit ? `${start.bossSuit} king` : 'not yet revealed'}  ·  party  ${party(start) || '(none)'}`,
		`fog ${start.hidden.length} cards face down · starting ${boardSummary(start)}`,
		'',
		'  #  action                                            fog  hp     lvl  par   cleared',
	];
	steps.forEach((step, index) => {
		lines.push(`${left(String(index + 1), 3)}  ${pad(step.label, 50)} ${boardSummary(step.state)}`);
	});
	lines.push('');
	const last = steps.length ? steps[steps.length - 1].state : start;
	lines.push(`final ${boardSummary(last)} · ${steps.length} moves`);
	return lines.join('\n');
}
