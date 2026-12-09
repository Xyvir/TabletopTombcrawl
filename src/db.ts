/**
 * One database for the things the app keeps across a reload: the crawl in progress, the marks on the
 * trellis, and what the player has done with each pinned puzzle.
 *
 * IndexedDB versions a whole database, not a store, so both stores have to be opened at the same version
 * and created by the same upgrade. They were not: `session.ts` opened `tombcrawl` at version 1 and
 * `progress.ts` opened it at version 2, and whichever opened second was refused. After the first visit the
 * database was always at 2, so `open(1)` threw a VersionError on every later load: a kept crawl could not
 * be read back, and on a browser whose progress store had already made the database, it could not be
 * written either.
 */
const DB_NAME = 'tombcrawl';
/**
 * 1: the layouts store keyed by loadout, plus the crawl.
 * 2: layouts keyed by `difficulty:loadout`.
 * 3: one upgrade that owns both stores, so either module can open first.
 * 4: the puzzles store, keyed by puzzle id.
 * 5: the stats store, so the new-player deal gate can count boss kills without a layout square
 *    standing in for them (a second kill on a marked square is still a kill).
 * 6: the seeds store, keyed by seed number, for the marks on the By Seed map's two grids.
 */
const DB_VERSION = 6;

export const CRAWL_STORE = 'session';
export const LAYOUT_STORE = 'layouts';
export const PUZZLE_STORE = 'puzzles';
export const STATS_STORE = 'stats';
export const SEED_STORE = 'seeds';

export function openTombcrawlDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		if (typeof indexedDB === 'undefined') {
			reject(new Error('this browser has no IndexedDB'));
			return;
		}
		const request = indexedDB.open(DB_NAME, DB_VERSION);
		// A refused upgrade leaves the database on its old version, and every later open fails the same way.
		request.onblocked = () => reject(new Error('another tab is holding the tomb crawl store open'));
		request.onupgradeneeded = (event) => {
			const db = request.result;
			const transaction = request.transaction as IDBTransaction;
			// The crawl is one record under a fixed key, so its store has none of its own.
			if (!db.objectStoreNames.contains(CRAWL_STORE)) db.createObjectStore(CRAWL_STORE);
			// Lifetime counters, one record under a fixed key: `bossWins` is the only one so far.
			if (!db.objectStoreNames.contains(STATS_STORE)) db.createObjectStore(STATS_STORE);
			// A puzzle result is keyed by the puzzle's own id, and created before the layouts branch below
			// returns: an upgrade that skipped it would leave every puzzle mark unwritable.
			if (!db.objectStoreNames.contains(PUZZLE_STORE)) db.createObjectStore(PUZZLE_STORE, { keyPath: 'id' });
			// A seed mark is keyed by its seed, so one page's marks come back as a key range instead of a scan
			// of the whole store.
			if (!db.objectStoreNames.contains(SEED_STORE)) db.createObjectStore(SEED_STORE, { keyPath: 'seed' });
			if (!db.objectStoreNames.contains(LAYOUT_STORE)) {
				db.createObjectStore(LAYOUT_STORE, { keyPath: 'id' });
				return;
			}
			if (event.oldVersion >= 2) return;
			// Version 1 keyed a result by its party alone. The store is rebuilt around `id` and every
			// old row is carried over as a med result, since that is the only track the app has played.
			//
			// The rows are read first and written back only once the old store is gone: a handle to a
			// deleted store throws on `openCursor`, and an exception in here aborts the whole upgrade —
			// which left every later read and write failing silently, so marks never survived a reload.
			const old = transaction.objectStore(LAYOUT_STORE);
			const carried: unknown[] = [];
			const cursor = old.openCursor();
			cursor.onsuccess = () => {
				const row = cursor.result;
				if (row) {
					const value = row.value as { loadout?: string; difficulty?: string };
					if (value.loadout) {
						const difficulty = value.difficulty ?? 'med';
						carried.push({ ...(value as object), difficulty, id: `${difficulty}:${value.loadout}` });
					}
					row.continue();
					return;
				}
				db.deleteObjectStore(LAYOUT_STORE);
				const store = db.createObjectStore(LAYOUT_STORE, { keyPath: 'id' });
				for (const record of carried) store.put(record);
			};
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error ?? new Error('could not open the tomb crawl store'));
	});
}
