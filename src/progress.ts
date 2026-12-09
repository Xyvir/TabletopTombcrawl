/**
 * What the player has done with a layout, kept in IndexedDB so the trellis still knows it after a
 * reload. Two results matter: the boss died, or the whole tomb came home. A layout keeps its best
 * result, so a later worse attempt never takes the mark away.
 *
 * Puzzle marks are the same idea on a pinned board: the tomb came bare, and the moves it took are kept
 * beside the moves the proved line needed. There is no boss result — a puzzle is always a clear.
 */
import { LAYOUT_STORE, PUZZLE_STORE, STATS_STORE, openTombcrawlDb } from './db';

export type LayoutStatus = 'boss' | 'clear';

export interface LayoutRecord {
	/** `difficulty:loadout`, so a mark read back still names the track and party it was earned on. */
	id: string;
	/** The four drafted suits in role order, e.g. `hcds` — the same key the corpus uses. */
	loadout: string;
	/** The track the result was earned on: always med, kept so an old mark still reads. */
	difficulty: string;
	status: LayoutStatus;
	seed: number;
	at: number;
}

/**
 * Run one request and answer when its transaction has actually committed: a write resolved on its
 * own success event can still be lost if the database is closed before the transaction settles.
 */
const withStore = async <T>(
	name: string,
	mode: IDBTransactionMode,
	run: (store: IDBObjectStore) => IDBRequest
): Promise<T> => {
	const db = await openTombcrawlDb();
	return new Promise<T>((resolve, reject) => {
		const transaction = db.transaction(name, mode);
		const request = run(transaction.objectStore(name));
		let result: T;
		request.onsuccess = () => {
			result = request.result as T;
		};
		request.onerror = () => reject(request.error ?? new Error('the progress store refused a request'));
		transaction.oncomplete = () => {
			db.close();
			resolve(result);
		};
		transaction.onerror = () => {
			db.close();
			reject(transaction.error ?? new Error('the progress store transaction failed'));
		};
		transaction.onabort = () => {
			db.close();
			reject(transaction.error ?? new Error('the progress store transaction aborted'));
		};
	});
};

/** Every layout the player has a result on. Storage being unavailable simply reads as no results. */
export async function readLayouts(): Promise<Map<string, LayoutRecord>> {
	try {
		const rows = await withStore<LayoutRecord[]>(LAYOUT_STORE, 'readonly', (store) => store.getAll());
		return new Map(rows.map((row) => [row.id, row]));
	} catch (error) {
		// Storage being unavailable is not an error the player can act on, but a silent one is a bug report
		// waiting to happen: the trellis then only knows this session's marks, and that should be in the log.
		console.warn('tombcrawl: saved results could not be read', error);
		return new Map();
	}
}

/**
 * How a pinned puzzle went. A puzzle is always a clear, so there is one result: `solved`, with the moves
 * it took. The `collapsed` mark an older timed build wrote is no longer written or shown.
 */
export type PuzzleStatus = 'solved';

export interface PuzzleRecord {
	/** The puzzle's own id, e.g. `2165-first-king-fogged`. */
	id: string;
	status: PuzzleStatus;
	/** Moves spent clearing the tomb, set beside the moves the proved line took. */
	time: number;
	at: number;
}

/** Every puzzle the player has a result on. Storage being unavailable simply reads as no results. */
export async function readPuzzles(): Promise<Map<string, PuzzleRecord>> {
	try {
		// A `collapsed` row from the timed build is a run that never cleared: it has no mark to show.
		const rows = await withStore<PuzzleRecord[]>(PUZZLE_STORE, 'readonly', (store) => store.getAll());
		return new Map(rows.filter((row) => row.status === 'solved').map((row) => [row.id, row]));
	} catch (error) {
		console.warn('tombcrawl: saved puzzle results could not be read', error);
		return new Map();
	}
}

/** Remember a puzzle's result. Private browsing and switched-off storage are not an error. */
export async function markPuzzle(record: PuzzleRecord): Promise<void> {
	try {
		await withStore(PUZZLE_STORE, 'readwrite', (store) => store.put(record));
	} catch (error) {
		console.warn('tombcrawl: a puzzle result could not be saved', error);
	}
}

/** The lifetime counters the stats store keeps, one record each. */
const BOSS_WINS_KEY = 'bossWins';

/**
 * Boss kills this browser has landed, ever: the new-player deal gate serves proved seeds until
 * this count is high enough. Storage being unavailable reads as none, which only makes the gate
 * kinder rather than breaking a crawl.
 */
export async function readBossWins(): Promise<number> {
	try {
		const held = await withStore<number | undefined>(STATS_STORE, 'readonly', (store) =>
			store.get(BOSS_WINS_KEY)
		);
		return typeof held === 'number' && held > 0 ? held : 0;
	} catch (error) {
		console.warn('tombcrawl: the boss-kill count could not be read', error);
		return 0;
	}
}

/**
 * Count one more boss kill, and answer the new total. The read and the write share one transaction,
 * so two crawls finishing together cannot both read the old number and write back the same one.
 * A store that refuses the write answers null: the count stays where it was, and the gate stays on.
 */
export async function markBossWin(): Promise<number | null> {
	try {
		const db = await openTombcrawlDb();
		return await new Promise<number>((resolve, reject) => {
			const transaction = db.transaction(STATS_STORE, 'readwrite');
			const store = transaction.objectStore(STATS_STORE);
			let total = 1;
			const request = store.get(BOSS_WINS_KEY);
			request.onsuccess = () => {
				const held = request.result as number | undefined;
				total = (typeof held === 'number' ? held : 0) + 1;
				store.put(total, BOSS_WINS_KEY);
			};
			transaction.oncomplete = () => {
				db.close();
				resolve(total);
			};
			transaction.onerror = () => {
				db.close();
				reject(transaction.error ?? new Error('the stats store transaction failed'));
			};
			transaction.onabort = () => {
				db.close();
				reject(transaction.error ?? new Error('the stats store transaction aborted'));
			};
		});
	} catch (error) {
		console.warn('tombcrawl: a boss kill could not be counted', error);
		return null;
	}
}

/** Remember a layout's best result. Private browsing and switched-off storage are not an error. */
export async function markLayout(record: LayoutRecord): Promise<void> {
	try {
		await withStore(LAYOUT_STORE, 'readwrite', (store) => store.put(record));
	} catch (error) {
		// the trellis still shows this session's marks; they just do not survive a reload
		console.warn('tombcrawl: a result could not be saved', error);
	}
}
