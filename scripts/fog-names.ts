/**
 * What each slice's fog actually turned over, read back from the boards this time — and what the harvest
 * ledger would need to say to make this unnecessary next time.
 */
import { readFileSync } from 'node:fs';
import { decodeBoard } from '../src/boardstate';

const ranked = JSON.parse(readFileSync('corpus/ranked.json', 'utf8')) as {
	seed: number; suit: string; kind: string; cards: number; count: number; tried: number; board: string;
}[];
const slices = JSON.parse(readFileSync('corpus/slices.json', 'utf8')) as {
	file: string; seed: number; suit: string | null; cards: number; cut: string;
	fog1Board: string | null; fog2Board: string | null;
}[];

const PICKS = [2176, 242, 4268, 3699, 4502, 656, 1139];
for (const seed of PICKS) {
	const row = ranked.find((entry) => entry.seed === seed);
	const slice = slices.find((entry) => entry.seed === seed);
	if (!row || !slice) { console.log(seed, 'missing'); continue; }
	const cut = decodeBoard(slice.cut)!;
	const board = decodeBoard(row.board)!;
	const added = board.hidden.filter((card) => !cut.hidden.includes(card));
	console.log(
		`${String(seed).padEnd(8)} ${row.suit.padEnd(8)} ${row.kind.padEnd(7)} ${String(row.count)}/${row.tried}`.padEnd(42) +
		`from ${slice.file.padEnd(14)} fogged ${added.length ? added.join(' ') : '—'}`
	);
}
