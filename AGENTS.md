# Working notes

## Overlapping windows are the design, not a bug

DD and FreeCell both run on many small, overlapping windows of opportunity, and that is the shape this game
wants. A power that has nothing to do on a particular crawl is not a broken rule: the Burn Counter is
what turns a quiet slot into a decision, so an ability going idle is one more thing to weigh when the counter
moves, and the choice of when to spend it is the interesting part.

So do not retune a power, or reject a rule, because it can be inert on some seeds — including a Thief whose
bounty goes quiet once a grave fills. Argue a change from the windows it opens and closes, and measure it,
never from the fact that a given crawl never needed it. "This ability did nothing here" is not evidence.

## The app is allowed to make the table's free choices

The tabletop rules stay loose where loose is what a player can remember, and the app narrows those corners to keep
the desktop game un-fiddly. That is a deliberate split, not a drift: the two are the same game, and the concession
is only ever in *who makes a choice the rules leave open*.

- **Bane** may fog any three cards at a table. The app fogs the bottom three of one hallway, because a scatter
  across hallways is three aims for a card the player rarely wants.
- **A wound in a two-card PISORF pocket** may be put on either card at a table. The app always turns the bottom
  card first, which is the choice a player would reach for anyway: the top card is the only one that can be
  touched, so wounding the bottom keeps the pocket’s top card liftable and the stack no more locked than the
  wound has to make it.

Two rules make a simplification like this safe. It picks among options the rules already allow, so it can never
make a move legal that the table would refuse. And the rule sheet keeps the loose wording, so a player moving from
the app to the mat is never taught a narrower rule than the one they will play. A concession that changes *what is
legal* rather than *which of the legal things happens* is a rules question first, not a UX one.

## Long moves stay explicit (no supermoves)

A run moves one hop at a time, through pockets and hallways a hand could really stage it through —
never by a Microsoft-style supermove that counts open tableau columns as extra carrying capacity. That
formula was built and reverted on 2026-12-01: it would teach the app a shortcut the table refuses, and the
explicit hops are the point, not the friction. BYSSEPS already carries the run the pockets cannot, which is
the game's own answer to the long move. Do not reimplement column-counting capacity, with or without a
staging animation, without settling the rules question first: a player moving from the app to the mat must
never have learned a move the mat will not let them make.

## Corpus status board

When the corpus status board is wanted, launch it in its own PowerShell window with
`Start-Process powershell -NoExit -Command '...'`. `node scripts/status.ts` prints one frame and exits;
`scripts\watch-corpus.cmd` is the live board, redrawn by a Clear-Host loop because the Windows console
host ignores the ANSI clear a long-lived painter would use. Do not run it in Freebuff's integrated
terminal, and do not leave a chat-owned PTY copy of it running.

## Every push ships the rebuilt site

The live site is served from `docs/` on master, and `vite build` writes there (`outDir: 'docs'`). So on any
push request: run `npx vite build`, verify the new bundle mentions the change, and commit `docs/` alongside
the source in the push. Source without the rebuilt `docs/` leaves the live site on the old bundle.

The print-and-play set is a build artefact too: `playmat/rules.pdf` comes from `playmat/rules.tex` with
`cd playmat && latexmk -pdf rules.tex`. Copy added to the rules sheet once pushed its three columns onto a
fifth page, which nobody sees until the sheets are printed, so `src/playmat.test.ts` counts the built PDF and
fails unless it is four pages: the intro, the rulesheet, and the two mat halves.

Both long lists on that page carry `itemsep=4pt plus 1fill`, and the section headers carry `2.5pt plus 1fill`
above them, so LaTeX spends whatever column space is left as gaps instead of needing a hand-tuned number:
the fixed part is the minimum gap and the fill takes the rest, which leaves no blank tail under a column and
starts every note on its own line below its header. If copy grows past the page the fill shrinks back to its
minimum and the rules spill to a fifth page, which the page-count test catches.

## Sweeps run under three quarters of the machine

`scripts/sweep.sh` puts a memory lid on a batch: `MEM_MB` defaults to **three quarters (75%) of physical RAM**,
split evenly between `WORKERS` as `--max-old-space-size`, so four workers on an 8GB machine take 1.5GB apiece and a
worker that overruns its share dies with an out-of-memory error instead of dragging the desktop down. The lid is per
batch, so two sweeps running at once have to split the budget by hand (`MEM_MB=3012` each on an 8GB box) rather than
each taking three quarters. Lower it while working beside the sweep; leave the default for an overnight run.

## A solution found by hand goes into the corpus

When the user plays out a crawl themselves and pastes the move log, record it: it is a proof the solver
has not produced, which makes it a baseline to refine the solver against, not just another row.

**A boss kill is a win.** A square asks for the crawl to be beaten, and sending the boss home beats it: the row's
`goal` is `boss`, the line stops at the boss's own home, and the clear is the same square won the harder way — a
clear outranks a boss kill when the square chooses what to show, but either one fills the key. A log that homed
the boss and then played on into a death is still a boss win: record it up to and including the home, and say in
the note where the crawl went afterwards. Seed 205723's `cdhs` row is that case — KD home at 180, death on the last
card at 188.

1. Read the seed, track, goal and move count off the log's header and footer (`seed 737 · med`, ending
   `par 0 100.0% · 136 moves`), and the party from the `draft`/party line — the loadout is one letter per
   role in draw order (kin, class, glyph, consumable).
2. Check the seed really deals that party before recording anything:
   `createTombState(seed, FREE_CELL_COUNT.med)` and read the four drafted suits. A log played under
   older rules may deal a different board now, and the corpus is keyed by what the seed deals today.
   The header's `free cells` is `cells.length - DRAFT_CELL_COUNT`, and a **Dwarf kin** opens the crawl one
   pocket wider than the track allows (Constitution), so a med Dwarf log prints **4 free cells over 8
   pockets** instead of 3 over 7. That is the deal being right, not a rule mismatch: `createTombState(seed,
   FREE_CELL_COUNT.med)` adds the pocket itself, so replay at 3 and expect the wider
   board. Seed 519's Dwarf clear is the case that raised it — a 4-free-cell header, 8 pockets in the deal,
   every move replayed at `FREE_CELL_COUNT.med` — and reading the count as 3 would have called a correct
   line broken.
3. Add the row to `corpus/shard-human.json` — the merge reads every `scan-*`/`shard-*` file in `corpus/`,
   so one array holds every hand-played win. Give it the full row (`loadout`, `boss`, `seed`, `moves`,
   `difficulty`, `goal`, `party`, `at`) plus `"source": "human"`.
4. `MODE=merge node scripts/run.mjs scripts/corpus.ts`, then `npx vite build` and commit both
   `public/corpus.json` and `docs/`. A win on a placeholder square deletes that placeholder by itself, and
   the key leaves `missing`.
5. Say plainly what the solver does on that seed at the budgets tried. A human clear the solver cannot
   reach is the interesting case: it is the one thing that tells us where the search is blind, so report
   it as such rather than quietly recording the row.

`corpus/` is gitignored, so `shard-human.json` is a local working file like the scan shards: the published
`public/corpus.json` and its entry in `docs/` are what is kept in the repository.

Both live hand-played lines replay on the current rules (154116: par 0, hp 0, 131 moves; 2769: par 0, hp 0, 145).
The two archived ones (737, 1984) still do not, and they fail early and plainly — 737 at step 27, 1984 at step 18 —
which is what the two-heart ceiling left behind them; they stay in `solutions/archive/` and their rows keep their
seeds on their squares as placeholders.

A third hand-played clear is seed 205255 (`cshh`, med, diamonds king): 149 moves as played, 145 after the trim, par 0, hp 0,
level 12. Its opening is the case the section below describes — four parks and digs before the first home, the Thief's cache
of JS filling the ration slot for a second Remedy — and the search does no better here than on the other two. At 200k states
a pass on `clear`/med: flat and fallback stall at par 435 with 1 heart, two-phase at par 497, and the plan arm quits at par
497 without spending a thousand states. The human's own order is what the arms cannot see.

**Neither human line is reachable by the search, and the reason is scoring, not legality.** 154116's 131 moves were
checked against `generateMoves` at each of the human's own boards: every single one is generated, none missing. But 81
of the 131 land outside the search's own top three by `scoreOf`, some of them last of twenty at a negative score —
the human's opening is setup (dig, stack, park) which changes nothing about par, the term that pays 10 a point, and a
best-first frontier spends its budget on boards that already look better. At 1M states the clear-goal search reaches
par 434 at ply 118 on 154116 while the human finishes at par 0 in 131; on 2769 it stalls at par 160.

Weight and strategy sweeps were tried and none is worth taking: `fog: 8`, `buried: 4`, `clear: 6` and `hearts: 8` all
lose deals the search already wins (seed 12 and/or seed 4 at 150k), `level: 45` changes nothing on the targets, and
beam/dfs/hybrid all do worse on the targets while beam loses the controls. A fix has to change the *plan* — dig the
fog out first, then cash in — not the price of a board.

## Hand-played lines live in `solutions/`

A corpus row keeps only the seed. When a player pastes the move log as well, the line itself goes into
`solutions/<seed>.json`: the seed, track, goal, move count, loadout, party, the date, and `lines` — one action
string per move, copied from the log without its columns (`home AS -> spades foundation`, `dig 8D col 8 row 5`,
`park 9H col 8 -> cell 5`, `move TD JS col 3 -> col 2`, `swap AS col 4 <-> 8D col 4`, `arm PISORF (cell 3)`,
`drop PISORF (cell 3)`). Columns, rows and cells in a log are 1-based; a run reads top card first, and the card
a hand takes hold of is the bottom one listed.

A solver line lives there too, as `<track>-<seed>.json` with `"source": "solver"`: both producers of rows write one
whenever a search wins — the re-prover in `scripts/verify.ts` and the scanner in `scripts/corpus.ts` — so the corpus
keeps the proof and not just the claim. Only wins are written; an unsolved search has no line to keep. That is the cache that
answers a question like *did this row need the damage cap* by replaying a stored line instead of paying for
another search. Those files carry `actions` beside `lines` — the solver's own moves — and `replay.ts` applies the
actions when they are present, because the printed vocabulary reaches past the transcript grammar (`range 2D col 5
row 4`, `arm PISORF (cell 3) · col 4 with col 6`) and a text-only cache could not be checked against the rules.

A line played under rules that no longer exist goes to `solutions/archive/` rather than out of the repository: it
stays readable, and the replay run only looks in `solutions/`, so a cap-era transcript can no longer be mistaken for a
live baseline. Both of the two-heart-ceiling crawls (737, 1984) live there.

`node scripts/run.mjs scripts/replay.ts` replays every file through the real rules and reports the first illegal
step. `FILES=solutions/737.json` checks one, `DEBUG=1` prints the board before each move. A line that no longer
replays is not a bug in the tool: it records a crawl played under rules that have since changed, which is worth
knowing before the line is used as a baseline.

### The per-seed corpus (`public/seeds.json`)

Beside the 256 party squares, the merge writes a per-seed corpus: one entry per proved seed and track, with
the seed, goal, move count, loadout, boss, party, source and date. It is keyed by seed, so a win on any seed
— a hand-played clear of seed 0 from the By Seed tab, say — has a place to live without owning a party square.
The entries are read straight from `solutions/`: any line that replays is listed, a clear outranks a boss kill,
and the shorter line wins a tie. To add one, drop the line in `solutions/<seed>.json` (with `"source": "human"`
for a hand-played crawl), add its row to `corpus/shard-human.json`, and run the merge; it trims and splices the
line, rewrites `public/seeds.json` and `public/corpus.json`, and `npx vite build` copies both into `docs/`.
The By Seed tab draws those seeds in pale blue and names the picked seed's result beside its number.

## A stored line is trimmed of the moves it does not need (adopted 2026-12-09)

A transcript records what a player did, not a shortest proof: an arm that is never spent, a card parked and taken
back, a dig that waits three moves for its reason all replay and all are unnecessary. `scripts/prune.ts` takes one
move out, replays the rest through the rules, and keeps the shorter line only when it still wins the goal it
claims. A move that matters makes a later step illegal and the trial is dropped, which is why an armed glyph, a
burn or a dig only goes when nothing behind it leans on it.

One pass is not enough: pulling a move out leaves a board the moves behind it stand on, so a move already tried
can go on the next walk. The walk runs four passes and stops on a clean one. A line that keeps `actions` is
trimmed on the actions, and its printed `lines` are rebuilt with `describeStep` so the text still says what it
plays. The merge and the re-prover both run the trim (`PRUNE=0` turns it off), and a shortened file takes a
` · pruned N no-op moves` note so a reader knows why the move numbers beside it moved.

Measured once over the whole store: **187 of the 236 files lost 529 moves between them** — 3816 from 176 to 165,
2000872 from 158 to 152 — and all 236 still replay. No key was lost or gained; the corpus counts follow the files.

`scripts/refine.ts` is the stochastic half: it also sets a move down later in the line and trades two
neighbours, because a line that still wins in another order may allow a removal the plain walk cannot see.
Nothing is kept without a replay that still wins, so `TRIES=600 WRITE=1` can only shorten a line or leave it
alone. On the four hand-played lines tried (2000872, 3816, 1006587, 205723) at 200 tries apiece it found nothing
the trim had missed, which is the shape to expect while the losses are blocked by dependencies rather than by
order.

## A line is cut and re-finished, not rewound (tried 2026-12-09)

A rewind would ask the natural question — could this card have gone home sooner — and it cannot be built: `home`
takes the card off the board for good, `dig` turns a card up, a burn spends a draft slot and the tracker only
walks one way, so a board has no previous state to step back to.

The workable version keeps the line as the spine and cuts it: `scripts/splice.ts` takes the board after move i,
hands it to the search for a finish, prints the whole candidate back into transcript text and keeps it only when
`replayLine` agrees and it is shorter. `START`/`STEP` pick the cuts and `BUDGET`/`TIME` the search; the engine
follows the goal (the release planner for a clear, flat for a boss kill).

A sweep over the whole store at the cheap setting (`START=0.8 STEP=5 BUDGET=5000 TIME=8`) shortened **52 of the 236
files, 117 moves between them**, and the trim behind it found 36 more; all 236 still replay. Even at 5k states a
cut, the last fifth of a line has slack in it — the 184 files it left alone are the ones whose endgame is already
the search's own answer. A second pass at **20k a cut** found only 3 more files and 5 moves (the trim 4 more),
so the cheap setting left 9 moves behind on the whole store: what survives is not a budget shortfall but an
endgame the search has already shortened — except on 2000872, where the merge's own cut took it 141 to 139.

The merge runs it on hand-played lines only (`source: 'human'`, `from: 0.7`, 4k states a cut, `SPLICE=0` turns it
off): a person's line is not a shortest proof and the waste in one sits in its last twenty moves, while a solver
line is already the search's answer for its budget. That took 2000872 from 151 to **141** (a cut at 102) and
med-155187 from 126 to **112**, with the trim finding one more move after each.

Measured on the longest lines — 205723 (173 moves, boss), 1006587 (170, clear), med-254 (155, boss) and 2000872
(152, clear) — the endgame is where it pays: 205723 lost 2 moves from a cut at 140 (31 to finish) and 2000872
lost 1 from a cut at 140 (11 to finish), both kept. Nothing was found on 1006587 or med-254, including a deeper
run over 1006587 from move 90 at 60k states a cut. The wasted work in these lines sits in the last twenty moves,
not the middle: a mid-line board is setup a small search cannot finish from, which is the diagnosis the trim
reached from the other side.

### A window of progress is not progress (tested 2026-12-09)

`WINDOW=20` walks twenty moves of plain best-first from the cut and starts the finish from wherever that lands; a
window that banks no home is skipped. The point of the test was the user's question — is the midgame where the
search is blind? — and the answer is no.

Measured on 205723 and 1006587, cuts every twenty moves: the window banked homes at **all 14 cuts**, and on
205723 it was far ahead of the human line at the same move count — the line holds 16 homes at move 120, the
window holds 35 by 140 (par 459 to 317, level 4 to 9). Yet no splice was kept, and a deeper finish from those
boards (200k states, 120 seconds) failed too. The reason is in the boards: the window board at 205723's cut of
120 has **2 hearts and no free pocket**, and 1006587's at 100 has **no legal home at all and three legal moves**.
The window is greedy for homes and pays for them with the two things a finish needs, room and health, so it walks
into a dead end that looks better on every count that prices homes. One window did finish the tomb outright —
1006587's cut at 160, 45 to 52 homes in 12 moves — but 160 + 12 is past the line's 170. A windowed splice did
pay once on 2000872: `START=0.85 WINDOW=10` cut at 133 and finished in 6 more, 151 to 149.

So the midgame is not the blind spot, and a "sorted mid" or "more homes" target would make the search worse, not
better. A window is worth taking only behind a resource gate (a minimum of free pockets and hearts on the board it
lands on), which has not been built.

## Two engines, and the driver that takes both (adopted)

`solveTomb` takes an `engine`, so a second way of searching can sit beside the shipped one instead of replacing it:
the whole point is that the two can be run over the same deal at the same budget and the table decides. There are
three arms.

- **`flat`** (the default, and what every existing shard was built with): one objective, `scoreOf`, which prices a
  board by par and what is ready to go home.
- **`two-phase`**: an organizing pass scored on `organizeScore` — fog lifted, runs joined, hearts, levels, room, with
  par kept at a token weight — followed by a cash-in pass from the best board it reached, scored on par as usual. The
  first pass has *no* target of its own, deliberately: a "stop when the fog is gone" target fires on seed 154116 after
  56 moves and a thousand states, with the level at 1 and the par at 496, and that handoff board is worse than useless.
- **`fallback`**: the flat search with four tenths of the budget, then the phases with whatever is left. A deal the
  flat search cracks costs two thousand states and never reaches the phases; a deal it grinds on does.

`SEEDS=… BUDGET=… node scripts/run.mjs scripts/compare-engines.ts` runs the arms side by side (one line a seed,
then wins, mean moves, states and seconds); `ENGINE=two-phase` (or `fallback`) makes `scripts/fill.ts` fill a shard
with a different arm, which is how the comparison is done at corpus scale rather than over a handful of deals.

What it measured, at 150k states a pass on `clear`/med: over seeds 4, 12, 3054 and 150250 the flat search takes the
short two (2k and 1k states) and fails the long two at par 357 and 434; the phases lose the short two and win the long
two (121 and 119 moves); fallback takes all four for 215k states in all, and finds seed 3054 in 117 moves rather than
121. Over seeds 2, 4, 12, 3181, 2769, 154116, 3054, 150250 it is flat 2/8 and phases 2/8 on disjoint deals. So the
phases are a real engine — a couple of corpus deals only it cracks — and `fallback` is the arm to reach for when one
budget has to cover both kinds of deal.

### The ration: a decaying dig price (a knob, off by default)

`organizeScoreFor(hiddenAtStart)` prices a dig by a weight that **decays** with the tomb — `ORGANIZE_WEIGHTS.decay` is how
much of the price is given back by the time every card is read, and `ORGANIZE_WEIGHTS.cash` is what a par point is worth
at that same moment (0 = token, 7 = nearly the cash-in price). Both at 0 is the unrationed phase and the default, because
that is what measured best; `DECAY=1 CASH=3` on either runner turns the ration on.

A ration is not a free improvement, and the table says why: the deals the phases were uniquely good at are the ones it
hurts. Two-phase alone at 150k, four seeds: unrationed takes 3054 (121) and 150250 (119) and loses 4 and 12; `decay 1,
cash 7` wins 4 and 12 and loses 3054 and 150250 (par 327, 55); `decay 1, cash 3` takes 150250 in **83 moves**, 36 shorter
than the unrationed line, and nothing else; `decay 1, cash 7, hearts 18` wins 4 and 12 with 150250 at par 182 and 3054 at
par 297. Through `fallback` the unrationed phase is the only configuration that takes all four.

Where the ration does pay is the handoff. On 154116 the unrationed phase hands over a dug tomb at level 6 and par 427 that
a million states cannot move off par 427 — every card is read, the arrangement is gone, and there is no finish in it —
while the rationed phase hands over fog 6 at seven hearts with par 492 and reaches **par 386** through the cash-in pass,
the furthest any arm has taken that deal (flat's best is 434 at a million). That is the shape to build on: the handoff
has to stay *finishable*, and par parity with the human's board is not enough to be finishable.

### The finishability test (a knob, off by default)

The handoff can be gated: `handoff: 'finishable'` walks the organizing line back to the deepest board that still has a home
on it (`foundationPull(...).reach > 0`) instead of handing over the pass's best board regardless. The failure it is aimed
at is real — on 154116 at a 1M cash-in the unrationed handoff is a board with no home on it, and a million states off it
move par by nothing — and the gate does move off it. But it buys less than it gives up: gated, that run ends at par 449
against the dead board's own 427, because the earlier board it walks back to is further from home. So the default is the
plain handoff (`handoff: 'best'`).

Pricing the same idea into the phase instead — `ORGANIZE_WEIGHTS.ready`, which pays for a wanted card late in the pass —
is worse still: at 12 the phases lose the two deals they are uniquely good at (3054 falls from a 121-move win to par 370,
150250 from 119 to par 301) and gain only seed 12, which the flat arm takes in a thousand states. `ready` therefore ships
at 0. Both remain knobs for a later attempt that can afford to be selective about which handoff it wants.

### Chasing stragglers with the other arm

`node scripts/run.mjs scripts/stragglers.ts` writes a `MODE=solve` plan from the squares that have no win — one seed per
missing key, the seed its placeholder is offering, read as the deal reads today (a placeholder whose seed no longer deals
its own party is dropped, not counted). Then:

```
MODE=solve ENGINE=two-phase PLAN=corpus/plan-stragglers.json OUT=corpus/shard-twophase.json \
  BUDGET=200000 GOAL=boss node scripts/run.mjs scripts/corpus.ts
```

The runner skips every key the corpus already publishes, so this is a straggler hunt and nothing else. First hunt, 200k a
candidate, all 176 missing keys: **5 won** — `hchd` 2261 in 136 moves, `hdsh` 243 in 140, `hsds` 1532 in 119, `ddhd` 1706
in 120, `ddds` 153579 in 105 — every one a deal the flat arm never cracked at any budget tried. All five lines replay
(`med-2261.json`, `med-243.json`, `med-1532.json`, `med-1706.json`, `med-153579.json`), and the merge took the corpus from
80 keys to **85 of 256** with 171 placeholders left. That is the whole argument for keeping two arms: the second one is
finding squares, not just reading them differently.

A later double sweep ran all three methods over the stragglers and over fresh seeds above the walked ranges
(`scripts/fresh-plan.ts` buckets untried seeds per missing key, because `MODE=plan` buckets the lowest seeds,
which the fills already tried): flat and two-phase on boss goal, plan on clear, 200k apiece. It took the sheet from
88 to **142 of 256** with 114 placeholders left — plan won 48 of the 54 new squares (44 it alone cracks), flat 6,
two-phase 4. Every arm found squares the other two lost, which is the argument for sweeping all three. A later
plan-only sweep over the 114 stragglers and 221 fresh seeds with the freshness price took it to **149 of 256** —
7 new squares plus solver proofs on the two hand-played deals, one of them re-proving a retired seed. A second
plan-only sweep over 202 fresh seeds (400001–600000) for the 107 keys still missing took it to **168 of 256**. A third plan-only sweep over 174 fresh seeds
(600001–800000) for the 88 keys still missing took it to **186 of 256**. A fourth plan-only sweep over 134 fresh seeds
(800001–1000000) for the 70 keys still missing took it to **190 of 256** — only 4 wins, so the easy keys are thinning.

A fifth round re-read the sheet after Muggify's wound rule ("Muggify wounds the card it cannot shove") demoted 44
spades keys, 209 to 165 of 256. Plan over the 91 placeholder seeds won **23**, two-phase 1 (`ddds` 153579) and flat
none; fresh deals from 2500001 on plan won **7**, from 2600001 won 2, and plan on clear over 2700001+ won none —
**198 of 256**, 58 placeholders left, 42 of them in loadouts holding a spade. The survivors are a rule-aware search's
problem, not a bigger budget on the same seeds.

**Neither arm reaches the two hand-played lines.** At 600k states: 154116 par 457 (phases) and 440 (fallback), 2769
par 407 and 160, against a human par 0 in 131 and 145 moves. The diagnostic is the handoff, not the search: a search
left to organize buys a dug tomb and nothing else — fog 0 at 69 moves with the level at 3 and the par still at 491 —
while the human reached fog 0 around ply 96 with the level at 6 and the par already down to 428, having spent the
first ninety moves interleaving homes with digs. Digging is cheap for a search and foundations are not, which is
exactly the rationing a phase boundary gets wrong.

## A third arm: the release-order planner (adopted as an arm, not a replacement)

`solveTomb` takes `engine: 'plan'`: short best-first phases chained toward the next foundation card, each scored on
release cost (cover, fog, parking room, what the home itself costs) instead of par. A clear is 48 gated releases and
par cannot see the setup for them; the planner prices every dig and parked card as moves toward a home. A phase ends
on a needed home, a boss kill, a level, or a banked heal; three phaseless misses stop the driver. It runs beside the
other two in `compare-engines.ts` (`ENGINES=plan`) and changes nothing about them — one added export (`immobileBoss`)
aside, the flat and phase drivers are byte-identical, which is the condition for keeping it.

What it measured, 200k states a pass on `clear`/med over 4, 12, 1518, 328, 3054, 150250, 2769, 154116: wins 4 (93),
12 (132), 1518 (107), 328 (102), 2769 (120), and 154116 (115) — the last two no other arm has ever won, and the
154116 win beats the human's 131-move line. It loses 3054-med (par 226, never won by anyone) and 150250 (par 460).
The fixes that moved it there, each tied to a stall it sat in: phases end only on lagging-grave homes (climbing high
graves at level 3 is how a track bleeds out wounded); the boss prices per card it sits on (the human lifts KH on ply
11; every planner stall was a needed card under an unmoved boss); cover behind an immovable top prices as unreachable
rather than as moves; needs see through drafted phantoms to the rank the skip rule opens; an empty due ends the phase
on any home (twelve one-movers the flat score will not cross the tomb for); and unready CYDSTEPPS price twelve a head
while the boss is unsafe (see below). Priced and reverted along the way: room above a whisper, per-phase tool-keeping,
join rewards — the last actively fights homes, which is what ends a release, so it will not come back as a price —
and absolute tool-counting, a ban on playing tools out, and a last-glyph penalty, all of which the midgame routed
around into worse tombs. The tools are load-bearing builds; nothing that forbids spending them survives contact.

The endgame fix, from the human's own tips (bank in rank bands, level-heals cover wounds, park high cards in free
cells): arming a glyph for routine cover spends the freshness the re-lift needs, and exhaustion only refreshes on a
level — so a CYDSTEPP that cannot lift right now prices twelve a head while the boss sits on unhomed cards. The price
comes off on a level by itself, so lines that lift after levelling pay nothing and lines that bury before levelling pay
for the risk. On 154116 the search answers by parking the boss itself in a free cell at move 4 — the user's Q/K-cell
tip, executed by the search — and JH digs out normally; on 2769 by running tight arm-use-level cycles that never let
a draft slot clog. A dedicated royalty-unblock phase (boss on a jack or better, a fresh glyph home) stands by for
tombs where the lift is the play, but it has yet to fire on a measured seed — the freshness price keeps the glyph
ready so the normal phases find the lift themselves. Watch item: 150250 (lone glyph) reroutes worse with the price on
(par 214 to 460, still lost) while 2769 (lone glyph) reroutes better — no glyph count carves that difference, so the
price stays unconditional and the next sweep adjudicates it by squares, not pars. Two open stalls are the next leg:
3054 and 150250 die in the midgame with the release priced but unreachable. Diagnosed both at 200k with a board probe
(`corpus/diag-*.ts`, gitignored): neither is a pricing failure — both are endgame deadlocks the planner cannot see.
3054 reaches level 12 with 39 homes and quits with 120k of 200k unspent: its last two needs (6H, QS) sit face-up
in plain cells, priced payable, but both are wounded and med forbids homing a wound — while the party is spent
down to one Human, so no heal is coming; the level that would heal them needs a home, and the homes need the
heal. 150250 sits at level 3 with 13 homes: H3/C3 lie under 8-deep cover in one column with zero free cells to
park the dig-out, 5D is wounded in a cell, and the one legal home (8S, exposed) costs 5 hearts against 4. The
common blind spot: releaseCost/`affordable` treat a wounded-parked need as a payable home, so phases burn
doubled budget chasing an illegal home and the miss counter quits with budget unspent. Fix directions: exclude
wound-locked needs from `due` when no heal is available, prefer freeing a cell when the due's cover has nowhere
to go, and count par improvement against the miss counter. All three were tried on 2026-11-17 and reverted:
excluding wound-locked needs (Potion/dig/Elixir-for-glyph heal check) plus par-against-misses kept the six baseline
wins move-identical but moved 3054 par 226 to 246 with 150250 and 150309 unchanged, and pricing room at 6/cell under
a cover deficit lost 1518 and 2769 outright. The stalls are true deadlocks — no heal left anywhere in the tomb — not
targeting errors, so there is nothing for the planner to aim at instead. A 1M plan sweep over all 66 placeholders' own seeds
won nothing — these deals are difficult, not under-searched. The engine's test replays its line
move by move without asserting a win, so the arm can change the line without changing the test.

The heal gate stays wound-only: a need leaves `actionable` only while its pocket is wounded, so a phase
stuck behind one banks a dig or park instead of missing with the heal on the board. A broader *workable*
gate (`needUnworkable`: buried under an immovable top, buried with nowhere for its cover, fogged where
no dig reaches) was tried and reverted: the immovable-top clause lets phases end early on a banked heal
and sidetracks 3054/150677/150738 into wound-gridlock stalemates the wound-only gate walks past
(3054: 59-move win in 543 states with it off, dead at 72 plies with it on), while its only reproduced
win is 822-clear rerouting 121 to 113 — wins beat pars, so the clause goes. Tried and reverted beside it:
a heal-end reachability check (`canHeal`: dig/level/convert listed, parking not) that strands 205510's
mint-then-home path — the phase must end on the park-minted heart to walk it, so the heal end stays
unconditional (123-move win unreachable in 22k states with the check, found in 15k without it); a convert
ban at full hearts (kills 822 outright and quits 2769 at ply 30 — the clogged board's only path goes
through the chip, so a ban just moves the quit earlier); a re-sweep of the 165 still-missing keys with the
restored gate at boss/200k (four workers, fixed code throughout) adds exactly one win — the remainder is
difficult for the plan arm, not under-searched (1200155 burns 200k on plan/two-phase/fallback and 852k of 1M
plan without solving); a full-pocket cliff in `planScore` (−25 wins
2769 in 115 but breaks 822/12/154116 — the cap endgame legitimately fills pockets with wound banks, so
a room price cannot tell gridlock from banking); and broadening the due past wound-locked needs (bleeds
tracks out climbing high graves, exactly the failure the lagging-only rule was built to stop). `allow`
now also takes the board the move leaves from, so a future gate can price what a move costs; nothing
passes one yet.

### The miss that banks nothing (adopted 2026-11-23)

A miss whose best line banks no home leaves the next phase exactly where the last one started, so three
of them quit a tomb that still has homes on it. On a miss with no home anywhere in the walked line, the
driver now takes the single best-scoring home move instead of walking: homes never come back out, so it is
certain progress, and the next phase re-plans from the richer board rather than grinding the same
unreachable due again. It fires only when the walk banks nothing, so a phase that homes its way forward
walks exactly as before. Measured, recovery-only (no weight change), 200k: 154116-clear par 144 at 20k
states to par 29 alive (the furthest any arm has taken it — flat's best is 434 at a million), 2769-clear
from a par-35 dead end to 48 of 52 foundations before the endgame strand, 822-clear still 121, 3054-boss
still 59, 150250-boss still won; suite green at 2530. The wound term tried beside it — 8 per wound on draft
cells — bought 2769's early game (par 35 to par 175) but tripled seed-12's search past the solver test's
timeout and changed nothing on 154116, so it was reverted: pars on unwon deals do not buy a red suite.

What the two human deals now show is the endgame, not the release: 2769 reaches 48 foundations with its
four party hearts wounded-locked in draft slots and zero moves, and 154116 strands two wounded parked cards
(H9, SK) with no heal and no hearts. Both need one mend past the last wounding home and neither has any fog,
potion, level-up or convert left to make it — the same true-deadlock class as 3054/150250, and the human
lines (which drank the potion midgame and levelled past 12) cannot be replayed under the cap for the same
reason. The next fix is a mend budget — remaining fog/potion/level-ups/converts against wounds outstanding —
not another release price.

Sweeps with the recovery in, 200k a deal over all 173 missing placeholders: plan-clear wins none (the
November-16 plan sweep's 22 wins date from before the Mug rework, and none of its seeds re-solve now —
1038 sits at par 270–290 with the recovery on or off, so that drift is rules, not search); plan-boss wins 9
— hdsh 243 in 140, hshs 137 in 106, hsch 81319 in 81, chdd 800079 in 112, hhds 1000799 in 116, csdc 205184
in 104, sscc 23 in 104, sshd 1446 in 115, shsd 600213 in 121 — and the merge promotes all nine. 1518/328's
documented plan wins (107/102) no longer re-solve under the tree either, identically with the recovery on
and off; they are drift from the in-progress rule rework, not a regression.

Alternates sweep, 200k a deal, plan-boss: the 174 placeholder seeds gave nothing, but two fresh-or-archived
seeds per key (`corpus/alt-plan.ts`: archived woundlock-era winning seeds that still deal a missing key,
then fresh deals from 2000001 up, skipping tried seeds) won **28 new squares** — 20 fresh deals plus 8
archived seeds. All 28 lines replay under the current tree. Eight of the archived seeds sat in
`corpus/retired.json` from the ability re-sweep ("a 400k pass and then a 1M best-first pass both find
nothing"); the current planner re-proves them, so those eight rows were removed from the retired list and
the merge published all 28. Corpus: 82 → **110 of 256**, 146 missing. Convert-seeking in the driver is now
gated to clear-goal runs (`!bossRun`), so it cannot trade boss tempo for endgame fuel; boss baselines
3054/150250/243/81319 unchanged and the suite green.

## The Potion proposal, kept on file (not adopted)

The Potion is left exactly as it is — drink it, every wound heals, it turns face down — and it is being playtested
before anything moves. The alternative below is written down so it can be picked up later without re-deriving it.

Why it came up: wounds land from the rightmost cell inward, and the flask sits in the fourth drafted cell, the
nearer of the party's cards to that edge. Since a wounded card cannot be armed or used, the flask is knocked out
of hand before most of the party is, so its usable range is really "whatever is parked in the pockets to its
right" — three or four on med. It is the item that dies first and is needed last.

The proposal: **arm the Potion; the next successful slay drinks it** — every wound heals after the blow lands,
including a wound that same blow deals to the flask itself. Three amendments, if it is ever built:

1. Say *every wound*, not five. The track holds at most six or seven wounds and the one-to-spare rule means a
   delayed heal can never arrive as a resurrection, so a number is either meaningless or re-creates the ceiling
   problem the change exists to fix.
2. Keep it honest about fatality: the one-to-spare check happens on the kill, so an armed flask can never make
   an illegal slay legal. It is insurance after a blow, not the Revive that was removed.
3. Bound the "still fires if wounded" clause to the blow that drinks it, or the arm becomes unkillable insurance
   banked from turn one — and because `armed` is a single slot, it would also sit there blocking the glyph. Read
   it as: the drinking slay resolves its heal before `dropKnockedArm` can spill the flask; any other action that
   wounds it still knocks it out of hand.

What it buys and costs, on the five review questions: fun and synergy go up (Bloodthirsty makes the trigger free, a
ranged kill counts, a Burden hit becomes survivable, and the flask competes with the glyph for the arm), while
intuitive-to-remember goes down a point or so (it becomes the fourth armed item, needs a two-object table state,
and carries one exception). Today's card is the easiest in the game and the least interesting to time.

Measurement, if it is tried: a `potionOnSlay` clause, a variant file switching it on, then `scripts/ab.ts` over the
rows whose party holds a Potion — 51 of the 204 published entries, and 17 of the 67 missing squares are the hearts
item — comparing wins, move counts, and "wounds healed per use" read off the lines. Watch the Orc/Potion pair
specifically: Bloodthirsty makes the trigger cost nothing.

## The ability rename (adopted)

The four kin traits and four class skills were renamed as one symmetric set: each is a single noun, with the
kin side naming the delver's nature and the class side naming their craft. Orc **Aggression** (was
Bloodthirsty), Elf **Perception** (Hawkeyed), Dwarf **Constitution** (Stout), Human **Intuition** (Adept),
Fighter **Powerstrike** (Strength), Wizard **Dualcast** (Arcana), Priest **Bloodgift** (Vigil), Thief
**Pickpocket** (unchanged). Nothing mechanical moved: the same eight abilities sit on the same suits in the
same roles, so no card's behaviour changed and no line was re-measured. The rename supersedes the
noun/adjective split the Fighter/Human swap leaned on — both halves are nouns now — and the clause keys
follow the new names (`orcAggression`, `wizardDualcast`, `dwarfConstitution`).

## The Fighter/Human swap (adopted)

The two class/kin passives traded places, because each was doing the other's job. A Fighter who ignores his
weakest grave now carries **Strength** (a skill: send a card home skipping one missing rank), and the Human who
reads his level off three graves carries **Adept** (a trait: ignore your lowest grave). Nothing about the
mechanics changed — only who holds which, and the names, so a class skill stays a noun and a kin trait stays an
adjective. See `lingo.md` for that convention.

The cost was measured before it was taken and again after: of the 155 corpus rows with a live proof, 75 kept one.
Every party holding exactly one of the two lost every line (Human-only 33 of 33, Fighter-only 44 of 44), because
the line's opening play was the ability it no longer has; the 16 rows holding both kept 13, and the 62 rows
holding neither were untouched. The 359 dead lines went to `solutions/archive/`, not out of the repository.

## The affliction swap (adopted)

The four monster powers now price four different things, where two of them used to price the same thing in
different slots. **Mug** (spades, Bandit) forces the conversion a step early — the chip walks one slot left
with no heal — on a slay or a park: the ability is spent, the card stays plain where it lies, and nothing
waits to remake the item. (Superseded by "Mug shoves and stones", below.) **Petrify** (clubs, Gorgon) turns one card face down, the leftmost of the
party's kin and class that is still face up, and stops at the class — its window is the party's own two passives, one
per affliction, and a cell already wounded has nothing left to give, so the kin answers the first gorgon and the
class the second. Fear (hearts) prices the level and Mana Burn (diamonds) the glyphs, so no two afflictions price the same
thing: Mug prices the conversion itself — the ability early, and the heal it would have mended — instead of two
of them being the item and two being the glyph.

The monsters are the Bandit, the Zombie, the Gorgon and the Wraith. The status bar names the tombs they fill
rather than the bosses: Barrow of Bandits (♠), Ziggurat of Zombies (♥), Grotto of Gorgons (♣), Warren of Wraiths
(♦), Dungeon of Darkness (?) before the suit is known. A
boss's own name is a phrase long enough to crowd out the level, hearts, moves and gold either side of it, and it
still has its card's tooltip.

Three rules were settled while building it. Mug fires on a park as well as a kill: otherwise stashing a bandit is a
free way to switch its affliction off. An Arcana glyph is mugged exactly like a flask — the slot is the item slot
whatever it holds, which is why the Wizard's text now says the slot holds a glyph *in place of an item*. And a
wounded slot cannot be mugged: a wound turns the card face down and locks it, and a bandit has nothing to
convert in a locked pocket — the same bargain a Wraith offers, where a slot already paid for has nothing left
to take. That makes fighting while damaged a little cheaper in a spades tomb, which is the shape we want: the
way Mug is dodged is arriving wounded. A full row is no defence, because nothing moves — and neither is a manual
conversion, which the same lock refuses.

The board warns on what an affliction is aimed at: `afflictionTargets()` names the cards, and the interface draws a
see-through purple `!` on each while a carrier is under the pointer — the card Fear would turn, the card in the
slot a Bandit would convert, the cards a Gorgon would petrify, the glyphs a Wraith would spend. The Gorgon's one
target is the leftmost passive still standing, read in draw order until the class, and it is the only warning a
stashed gorgon gets: a park has no attack preview to show the heart it costs. The gaze's card wears the purple `!`
and the blow's own wounds keep the red glow, so the two prices read as the two different things they are. A fogged
target gets a violet rim light around the card instead of a wash over the back, because the back is a drawing of
its own and swallows a tint. The mark itself is a dark purple outline with a faint white halo — pale violet
disappeared on a card already wearing the boss suit's lavender. An armed Remedy switches the aura off, so the
warnings go out with it: the preview only ever shows what would actually happen.

What it cost, measured before it was committed: every stored line was walked back through the rules, and 92 of
178 no longer replayed (spades 31 of 34, clubs 49 of 49, hearts 5 of 37, diamonds none). Those lines went to
`solutions/archive/` with a `-mug` suffix, not out of the repository, and the merge gate demoted the corpus from
138 proved keys to 73 — 183 placeholder squares for a sweep to win back.

### Venom is a choice (adopted 2026-11-25)

Venom reads as a choice now: **dig any face-down card without the heal, or take 1 extra damage.** At a table the
player picks. The app picks for them — the deepest fog, the rightmost hallway breaking a tie — and pays the wound
only once there is no fog left (`venomTarget`, `venomWounds`), which is the concession set out in "The app is allowed
to make the table's free choices", not a second rule.

What the tax costs, because it is charged per carrier: a dry hearts tomb takes a heart on every court card and every
king, the boss included. `attackPreview` now counts that wound on the bill, so the red glow and the fatal gate tell
the truth about it, and `attackWith` ends the crawl whenever the settled board has no hearts left rather than only
when the preview called the blow fatal. The cap's endgame tightens to match: four kings cost eight hearts, not four,
and the pinned Dwarf clear no longer clears on a board with no fog — each parked carrier pays a heart on the way into
the pocket, so the fourth pocket is a flat bank rather than the four hearts the old line counted on. The four tests
under "the level cap" state the new arithmetic instead of the old one, and a clear now has to carry fog into the
finish, which is the shape the rule was adopted for: the boss kill stays the road out, and the bare tomb is the difficult
second win.

Measured on the stored lines the first time the rule went in: 95 of 150 transcripts still replay, and every one of
the 50 that died is a hearts tomb — 48 boss kills and 2 clears, stopping at the first dig or move the new venom
target no longer left open (median move 24, earliest 3). They went to `solutions/archive/` with a `-venom` suffix
and the merge gate demoted their squares: 126 entries with a win to 85, 145 proved rows to 97. No other suit moved,
which is what pinned the second bug — ending a crawl on any zero-heart board also killed every clear whose last
party card went home, so the death guard is back to `preview.fatal && hp === 0`, with the venom heart priced into
`attackPreview` where that gate can see it.

### Fear replaces Venom (adopted 2026-11-26)

The heart affliction is **Fear** now, on the Zombie (the Viper is gone), and the four tombs are Barrow of
Bandits, Ziggurat of Zombies, Grotto of Gorgons, Warren of Wraiths, and Dungeon of Darkness before the suit is
known. Fear reads: **a slay or a stash of a carrier deals 1 extra wound while the carrier's rank is higher than
the delver's level.** A card's rank is the monster's level, so a king bites everywhere under the cap and a minion
goes quiet the moment the delver climbs past it: the power prices tempo instead of fog.

`fearApplies()` is the predicate, `attackPreview` counts its heart on the bill so the red glow and the fatal gate
are truthful, `bossAura` lands it on the park route, and `afflictionTargets` marks the track card it would turn.
The level read is the one the fight opened on — `attackWith` passes `levelBefore` into the aura — so a kill that
completes a rank lifts the delver *after* Fear has been paid. The app-only Venom dig went with it: fog is dug by
hand again, and the violet arrow that marked a covered fog target is gone from the board.

The stored hearts lines were solved under the dig, so they need a re-solve before the corpus can claim them again;
no other suit's lines are touched by the change.

### Hazards, and the four verbs (adopted 2026-11-27)

The category is a **hazard** now, not an affliction, and the four read as punchy symmetric verbs: **mug**
(Bandit, spades), **terrify** (Zombie, hearts), **petrify** (Gorgon, clubs), **silence** (Wraith, diamonds). Two of
the four are unchanged in name; Fear became terrify and Mana Burn became silence. Nothing mechanical moved — the
same clause keys, suits, carrier rules and prices — so no stored line was re-measured and the corpus is untouched.
Mug and silence were renamed once more, in *Burglarize and nullify*, below.

Copy reads *Hazard: <verb> — what it costs* with the verb lowercase after the label, and a rat now reads
*No hazard.* rather than *Affliction: None*. `fearApplies`/`afterTerrify`/`terrifyLocks` follow the power's new
name; `aura` and `affliction` stay the code's words for the category, the way the glossary sets out.

### Mug shoves and stones (adopted 2026-11-27)

Mug no longer forces a burn and never moves the Burn Counter. A bandit's slay or stash **shoves the hero
aspect nearest the counter into the first free pocket to its right, and the slot it leaves turns to stone**. The
card is not spent: it is a plain card in a pocket now, still a heart, and it goes home like any other. The
counter stays where it stands, so the price is the ability alone.

Two things whiff: the aspect itself wounded, and a track with no free pocket to its right. Those are the
player's two counterplays, and the wound one is the same bargain a wraith offers. The level-up exception is
gone — the level up arrives with the kill, but the bandit reaches the slot on the same blow.

A stone pocket is the Dwarf's pocket's cousin, not the same thing, and it has its own code: `stoneCell` is
Constitution's (it reopens when his wound heals and keys off the drafted Dwarf), while `banditStone` is
permanent and per-cell (`TombState.stone`). Both are shut to builds, PISORF and `emptyCells`, through
`stonePocket`. A bandit's stone is always empty, so the Dwarf's card-in-pocket rules are never tested for it.
It still pays the counter: `canConvert` accepts a stone slot and `convertChip` spends it for the mend with no
ability to take, so one eviction never costs an ability *and* the heal.

`TombState.chip` is stored now, because the counter's mark can no longer be derived from the draft: an eviction
empties an aspect slot without moving the counter. The deal sets it to `DRAFT_CELL_COUNT`, only a burn
decrements it, and `chipBoundary` falls back to the draft's own reading under the legacy clause. A boardstring
writes a shut pocket as `@` — an empty token could not say it — and rebuilds the counter as one past the
furthest aspect or stone. The warning moved with the card: `afflictionTargets` marks the aspect a bandit would
shove, since the card is what moves, and the counter's `!` is the burn hover alone. Notation ignores the
shoved card, so a player's park still records as the park.

### Burglarize and nullify: the four verbs again (adopted 2026-11-27)

The four hazards read **burglarize** (Bandit, spades), **terrify** (Zombie, hearts), **petrify** (Gorgon,
clubs) and **nullify** (Mana Wraith, diamonds). Mug became burglarize and silence became nullify, and the
Wraith is a **Mana Wraith** now. The tomb keeps its name — *Warren of Wraiths* — because a place is named for
the kind of thing that fills it, and a mana wraith is still a wraith; only the monster card and its hazard
carry the longer name. Nothing mechanical moved: `banditMug` is `banditBurglarize`, `mugPocket`/`mugTarget`/
`mugSlot` are `burglarizePocket`/`burglarizeTarget`/`burglarizeSlot`, and the hazard flash kind is
`burglarize`. No stored line was re-measured and the corpus is untouched.

### Dupify: the bandit hazard renamed (adopted 2026-12-01)

Burglarize became **dupify** — to make someone a dupe: con, swindle. Only the display name moved: `MONSTERS.spades.power`, the playmat, `lingo.md` and the synergy rows. The code keeps its identifiers (`burglarizePocket`/`burglarizeTarget`/`burglarizeSlot`, `banditBurglarize`, the hazard flash kind `burglarize`), and dated notes, corpus lines and solution notes keep the old name as the record of what it was called then.

### Muggify: the bandit hazard renamed again (adopted 2026-12-01)

Dupify became **muggify** — visceral, silly, symmetric (-ify with terrify/petrify/nullify), and truer to the mechanic than burglarize (bandits mug on the track; they never enter a domicile). Only the display name moved, same files as the dupify pass. The code keeps its identifiers, and dated notes keep burglarize/dupify as history.

### Muggify wounds the card it cannot shove (adopted 2026-12-03)

Muggify has one target and two prices: the card in the hero slot nearest the tracker. If there is a free pocket
to its right the bandit **shoves it**, exactly as it shipped. If there is nowhere to shove, it **wounds the card
instead** — one wound, in place, no move and no tracker step. A wound over that card is the only out, since
nothing is left to shove or cut, and it leaves the next mug dormant on that slot until the wound is mended.

Every other hazard does something to a specific spot on the board; this one now does too — evict or wound, never
nothing. It also puts the full-track dodge on the endgame's own currency. Filling every pocket used to make the
bandit whiff, so a player could kill all four kings with the track full and keep every burn for the finish; now
that plan takes a wound on the nearest aspect, which then sits dormant until mended — one wound, not one per
carrier — and that single wound is exactly the heal a clear is short of. The two burn
shapes were built and measured first and dropped: the narrow one (burn a shut slot) still left the full track
free — 37 of 68 solved spades squares priced — and the wide one (burn with no room) closed it but priced 54 of
68, because it charges every carrier, not just the kings.

The mark stays on the card either way (`afflictionTargets` -> `burglarizeTarget`), because the card is what is
touched; the chip's `!` is the hand burn alone again. A wounded aspect marks nothing, so the preview and the
rule agree about the out.

Measured: with the rule on, 215 of 304 stored transcripts replay — **84 lines** (all spades tombs) no longer
play, while five fail either way (2707, 3289, 4205, 4502, 507). On the five spades puzzle boards at 150k it keeps
four at their old lengths (1571 12, 2176 24, 4268 10, 153314 13) and loses 2000872 to the extra wound; that board
does not clear at 600k on flat, plan or fallback, and fogging one top card rescues it (QS fogged, 23 moves; 7S,
8S, KC and 9S also clear at 22), so `2000872-first-king-fogged` is the pinned board and the unfogged one retires.

### Muggify may not shove into the pocket the bandit leaves (adopted 2026-12-09)

A bandit slain in a pocket used to evict the aspect into the hole its own body made: the kill empties the pocket
first, so the shove found room that was not there when the blow opened. The rule now reads: **the shove may only
use a pocket the tomb already had**, so a bandit that dies in a pocket wounds the card nearest the tracker
instead. A bandit slain in a hallway, or one stashed, still shoves when there is room to its right.

`burglarizePocket` takes the pocket a kill just emptied and walks past it, and `bossAura` is handed that pocket
from `attackWith`. The wound is the price a packed track pays, and it lands on the slot beside the tracker, which
cannot be burned until it mends — that is where most of the cost below comes from. The sheet's Muggify row now
says so (`playmat/rules.tex`), the card's tooltip says so, and the mat's one-line summary still holds.

Measured: **18 of the 254 stored transcripts no longer replay** — all spades tombs, the hand-played 205105 and
17 solver lines — and they went to `solutions/archive/` with a `-pocket` suffix. The merge took the corpus from
202 to **191 of 256** keys, with 65 placeholders left (54 before); a sweep on the 65 is the way back up.

### Skeleton replaces Zombie on clubs (adopted 2026-12-07)

The Attack suit's monster is a **Skeleton**, its boss **Xylo**, its tomb the **Sepulcher of Skeletons**; the hazard
keeps its name and its clause (Terrify, +1 wound until a General is slain). Only display copy moved —
`MONSTERS.clubs` (name, boss, blurb), `TOMBS.clubs`, the two playmat hazard reminders, `synergies.md` and
`lingo.md` — so no stored line was re-measured and the corpus is untouched.

Why the zombie went: a shambling corpse does not read as Attack, and the aspect was being carried by its clause
alone. A skeleton is the corpse that *keeps fighting*, which is what the clause already says, and it is not a
second person in a bestiary that already holds one bandit. The four tomb initials stay distinct: Barrow of
Bandits, Sepulcher of Skeletons, Grotto of Gorgons, Warren of Wraiths.

Rejected on the way: **Cultist** (DD's own cultist — Cowardly, revives into a zombie, boss Anoobis — the best
fiction for a courage clause, but it makes two of four monsters human), **Hobgoblin** (best leadership fiction,
but D&D's name rather than DD's), **Gnoll** (D&D coinage), **Troll** (its regeneration is a Defense price, and
hearts is taken by the gorgon), **Moblin** (Zelda's own), and the hazard name **Mob**, which broke the `-ify`
family the other four keep.

### Imp and Golem replace Skeleton and Gorgon (adopted 2026-12-16)

The clubs monster is an **Imp**, its hazard **Ignify**, its boss **Aphelion**, its tomb the **Inferno of Imps**;
the hearts monster is a **Golem**, its hazard **Petrify** (unchanged), its boss **The Iron Man**, its tomb the
**Grotto of Golems**. The names were picked to match the suit themes (Attack/Fire, Defense/Stone). Display copy
only: `MONSTERS` (name, boss, blurb, power), `TOMBS`, the rules sheet and half mat, `lingo.md`, `synergies.md`,
the sprite credits and the tests. The code keeps its identifiers (`terrifyApplies`, `terrifyLocks`), so no
stored line was re-measured and the corpus is untouched. The tile art moved with the names: the Imp is drawn
with Crawl's `crimson_imp.png` and the Golem with `iron_golem.png`, both from the same curated release, and
the old `skeleton.png` and `gorgon.png` files were removed. The Golem blurb reads "A stone golem who burdens
the living."

### Speed, not Agility, and ATK/DEF/SPD/MAG (adopted 2026-12-07)

The spades aspect is **Speed** again. Agility and Attack both open on A, so the four aspects
read as initials gave two A's and no way to tell them apart, and the stat family the game borrows
— attack, defense, speed, magic — spells it Speed anyway.

The four take a three-letter capitals shortform wherever copy needs one: **ATK** (clubs), **DEF**
(hearts), **SPD** (spades), **MAG** (diamonds). The rules sheet prints each above its word in the
suit chart, and `lingo.md`'s pip-order line is the canonical list. Only display copy moved, so no
stored line was re-measured and the corpus is untouched.

### The crawl opens with a locked pocket (adopted 2026-11-29)

The deal opens its first free pocket **locked**: `CLAUSES.lockedPocket` sets `stone[DRAFT_CELL_COUNT]` and puts the
counter one step right of the party, so the slot beside the counter is shut rather than an aspect. Nothing can be stashed in
it, it is not a heart, and only the counter opens it — `lockedCell` reads the permanent shut, `dealLock` names the deal's
own pocket (cell 4, the one a burglarize can never leave), and `shutPocket` is the union with Constitution's. The
price is the track's third stow pocket, and the HUD's `+N` while it stands.

What it buys is the **fifth burn**: four aspects plus the lock, one more mend than the cap's endgame arithmetic
is short by (see “The cap's endgame arithmetic”). It can be spent on any turn, so the mend is banked at the player's
discretion rather than burned by the opening.

The stored lines were not re-solved. Every file in `solutions/` got a **turn-one burn** — `burn locked
pocket (cell 5)`, and `{ kind: 'convert' }` in `actions` where a line keeps them — which spends the lock on the healthy
opening board and leaves exactly the old starting position (chip 4, four aspects intact, stone clear). All 260
transcripts replay (`scripts/replay.ts`), and the merge re-published 220/256 keys with the same squares.

The solver needed one fix to see the new position at all: `hashBoard` never mixed `stone` or `chip`, so the burned
board hashed as its parent and the search pruned it as already seen. Both are in the key now, and the burn is a real
branch the flat search takes for itself.

Copy calls the slot a **locked pocket** everywhere: `@` in a boardstring, a padlock drawn on the slot instead of the old
thatching, and the transcript prints `burn locked pocket (cell N)`.

### Double-arming (adopted 2026-11-28)

Two abilities can be armed at once — one per slot, at most one of them an aiming spell. A Remedy
cover waits while a PISORF, WEYTWUT, CYDSTEPP, Miasma or Pickpocket aim is taken up, so a
parked pair (or a moved king) pays no hazard; and BYSSEPS carries while CYDSTEPP buries, so an
overfull run can be laid on the fog. The cover spends on the action it covers and the carry spends on the move, each leaving the other's exhaustion alone. `armed` is a list, and `abilityUsable` refuses a
second aim or a third arm. Suite green at 2550, all 258 transcripts replay, and three pinning tests
cover the two pairs and the gate.

### Pickpocket stashes a second flask (adopted 2026-11-30)

The level-up swap is gone: once per game the Thief stashes an exposed card — hallway or pocket, never
the party itself — in the deal's locked pocket, where it becomes a second flask of its own suit. The lock itself is the once-per-game record —
spending it by stash or by burning ends the offer — so no new state tracks it, and the boardstring
carries nothing extra: a pocket left of the counter past the four draw roles reads as a consumable on decode.
The stash opens with no mend (the mend is the burn's bonus), sets no aura off (the card becomes the
item the way a fed restock does), and nothing refreshes it — one extra item, not a refill every level. The
new flask burns through the counter like any aspect beside it, and a bandit can shove it like one too.

**The Thief gets both, not one or the other.** The stash spends the *lock*, not the slot's claim on the
tracker: afterwards `chipBoundary` still reads 5, so the ration is an ordinary aspect slot left of the
tracker whose card happens to be a flask. Burning it later pays the usual mend and turns it into a pocket,
leaving the stashed card lying there as a plain card free to go home — and the flask can be drunk first,
because `canConvert` reads the slot either way. So the line is stash → drink or hold → burn, and the Thief
ends the crawl with the second item *and* the fifth mend; the only thing the burn costs is the item, and
only if it was held that long. Never describe Pickpocket as trading the extra flask against the ration's
mend, and never call that fork an either/or: the rules do not have one. (Probed 2026-12-07 on a wounded
board — `cachePickpocket`, then `canConvert` true, `convertChip` clears the wound, the draft entry leaves
and one card stays in the pocket; the same holds after the flask is drunk.)

PISORF cannot join them there: a stashed ration is not empty, so `pisorfCanStack` refuses it, and a burned
one has no stash offer left — the pair can only land in the ration if the lock was burned first, which is
the spend that ends Pickpocket. Stacked cards are plain cards and hearts, never items.

What it cost: the 5 stored lines that won through the swap no longer replay (all Thief squares), so they
went to `solutions/archive/` with a `-pickpocket` suffix and the merge demoted the corpus from 220 proved
keys to 215. Two hand-played lines also named the old flask and needed its new name (`arm Purity` prints
`arm Miasma` now); their transcripts were updated, not archived. Flat at 200k stalls the first of the five
squares at par 469 and plan at 200k reaches par 283 — a real sweep wins them back, not a bigger budget alone.

No king goes in (adopted 2026-11-30): the stash refuses the whole rank, not just the boss. The boss himself
was already out — `isBoss` held even with a movement glyph armed — but a General is no king the item pocket
should mint into a spare flask, so `cachePickpocket` refuses `rank === 'king'` and the solver and the drag
targets read the same gate. Pinned both ends: a General standing beside the boss, and the boss with WEYTWUT
armed (Indomitable genuinely lifted, `immobileBoss` false) and still refused.

### The chip is the Burn Counter (adopted 2026-11-30)

Copy renamed the Hero Chip to the **Burn Counter** and the convert action to **burn**: tooltips, the transcript
(`burn NAME (cell N)`), the rules sheet and the glossary all say burn. The code keeps its names — `convertChip`,
`canConvert`, `chipBoundary`, `kind: 'convert'`, `TombState.chip` — per the lingo rule that code stays while copy
moves, and `scripts/replay.ts` reads both verbs so archived lines keep the old one. The 252 stored lines were
migrated to `burn`. BURNDAYRAZ is retired outright: no ability ever dealt it, so the arm kind, the through-cover
slay, the drag branches, the solver's burn branch and its tests all went with it. The playmat's Burn titles keep
`(convert aspect to pocket)` as a gloss, and the Desktop Dungeons lineage lives only in a comment on
`convertChip` — never in player-facing copy.

## Gold is a flat table (adopted)

The bar counts gold, and gold is arithmetic a player can do in their head: **a rat one, a boss-suit minion two, a
General five, and the boss twenty-five**. Thirty-six rats, twelve minions, three Generals and the boss are
fifty-two cards and exactly a hundred gold, so a bare tomb reads 100 and the number is already a percentage — the
separate `(14.4%)` reading that used to sit beside it is gone rather than repeated. Each card's tooltip says what
it pays ("Drops 2 gold on slay"), so the price of a card can be known before the blow.

Par survives, and it is the legacy *negative* reading: `tombPar`/`PAR_TOTAL`/`parValue` still score a card by how
deep it lay in the deck as well as whether it came home, because that is what the solver is guided by and what the
corpus proves lines against. Nothing on the board shows it; the one place it surfaces is the layout sheet's "best
par N" on a square the solver has reached but not won, because those scan numbers are par and cannot be converted
to gold. A deal that opens with no boss cannot reach 100 either way — four
kings at five and forty-eight rats at one is 68 — and that was already true of par, which opened every tomb on 500
and could only ever be paid 420 before a boss was revealed.

## A seed is never thrown away

The merge keeps **every** proved seed in the artifact's `proved` array: one row per `track|seed`, with its
party, goal, length and date. A solution file whose shard row is gone is still a solvable seed, and a retired
seed keeps its line in `solutions/` regardless. Nothing that is solvable gets deleted to tidy the sheet — a row
that is not on a square today is what lets a preference be reviewed, or reversed, later.

`found` carries every party's proof per goal (`found[key].med.clear`), which is where the trellis pane finds
a party's second goal.

Seed choice: a party's row is picked by goal (a clear beats a boss kill), then by the **longest** line.

Longest, not shortest, is the whole point of the square: a short line says the solver happened to find the cheap
route, while a long one says the deal kept paying out for another fifty moves. That is the harder board and the more
interesting one to hand a player, so the sheet shows the longest proof it has and the solver's own best line per goal
stays in `found` where the pane can still read it.

A row's length and goal are not its own: where a seed has a line, the row takes both from the file, because a shard
text written months ago is a guess about a line that has since been replaced — and preferring long lines would
otherwise pick the stalest guess in the pile. Three seeds were published at 38–67 moves against proofs of 71–92 before
this landed.

For a square with **no** win, the placeholder keeps the seed a search got furthest on, measured as
`PAR_TOTAL - tombPar` out of 500 (higher is further in), so the deal offered to a human is the one a machine got
closest to cracking. The pane prints that as "N/500 reached", never as par — the two run in opposite directions.

## A published win carries its line

`MODE=merge` publishes a row only when `solutions/` holds a line for that seed (same track), and it **replays that
line through the rules before publishing it** — `replayLine` in `scripts/replay.ts`, the same check the replay run
prints. A rule change leaves transcripts behind that no longer play, and the file's word kept five of them in the
corpus for days; a line whose first illegal step is found proves nothing, so its row stays a placeholder and the
merge names the file and the step at the end of its run. A row whose line is gone — archived by a rule change, or
never written — becomes a placeholder on the same terms: the square keeps its seed, so the party is still dealt and
playable, but the trellis stops listing it as a win. That makes the demotion automatic
rather than a list to maintain: a sweep that wins the square writes a line, and the next merge promotes it back.
The corpus stands at 111 proved keys and 145 placeholder squares: the swap cost 119 rows their lines, and making the
boss's Indomitable shield outlast his Generals cost 37 more, since those lines moved him by hand once a king was
home. A re-solve of those squares won 18 of them back — 13 at 400k, 5 at 1M best-first — and a plan-driven sweep
that tried each stubborn loadout's *other* dealt seeds won 16 more at 200k, which is the cheaper lever: a new seed
is a different deal, so it does not have to carry the plan the old line did.

## The level cap (adopted)

The delver's level tops out at **12** (`TOMB_RULES.levelCap`), so the last eight cards of a crawl are paid
in hearts rather than waved through: at 12 a queen costs nothing and a king one, the boss included, and the
level-up at the 48th card is gone along with the two above it. Nothing in the midgame moves — level 12 needs
all four jacks home — and the only rule a table has to remember is "the level stops at twelve". Damage
arithmetic, level-up heals and glyph refreshes are unchanged; a capped level simply stops supplying them.

Measured before it shipped, over the 112 published lines that still replay at all: 54 still win, and every
one of the 58 that break does so within ten moves of the end, holding 0.81 hearts on average. The change is
entirely the finish. A boss kill stays cheap (87% of the old boss lines survive; the General and the boss are
two hearts), while a clear now has to carry four hearts — or a dig — into the last four kings. Cap 11 prices
the court at two a card, which makes the boss and its General four hearts and a clear eleven more; it was
held back as the next notch if the finish still reads as light.

The banner says the number it reached, and MAX on the capped one, so the endgame reads as a progress bar
with a last rung rather than an open-ended climb.

### The cap's endgame arithmetic (measured)

A clear ends with the track empty of cards and of wounds, so the hearts a crawl spends are gone for good — and a
card killed *out of a pocket* costs two, not one: it leaves the track and the blow wounds what is left. A park
hands one back, so a parked card is worth nothing across the run. Rearranged, the healing a clear still needs is

    needed = Σ damage(remaining) + (0-damage cards in pockets) − hp

The last four kings at cap 12 are four damage against the four party cards that are the track's only hearts, so
the endgame is short by exactly four heals. Uncapped the same board is level 13 and a formality: twelve moves
(queens home, then the kings, then the party) run par 0 to bare, and capped the same twelve refuse move 8 — the
boss, holding one heart. Park-and-kill loops do not rescue it, because the park is exactly what the kill takes back.

Measured over custom boards (`corpus/state-probe.ts`, gitignored — one card per column, everything else home):

- **kings only, no potion, shipped track:** no clear. The search finds none in 200k states, and it cannot: four
  are owed and the endgame has no heal at all (the Elixir mends its glyph for one, the Miasma has no fog).
- **kings only with a Potion:** still none, off by exactly one. The flask is the rightmost party card, so it can
  only bank the wounds that land in the pockets to its right — three — and it locks the moment a wound reaches it.
- **clubs (Petrify), diamonds (Mana Burn), spades (Mug):** no better. Petrify and the Burn add hearts to the
  bill; Mug shoves the flask out of its slot before it can be drunk.
- **the one window that wins:** a Dwarf (fourth pocket), a Fighter (so a king is homeable while its queen still
  sits in a pocket) and a Potion. Seventeen moves: park the four queens as a wound bank, kill the four kings into
  them, drink, then walk everything home against an empty bill. A clubs tomb closes it — the Gaze stones the Dwarf
  and the fourth pocket goes with him. Both ends of this are pinned in `src/tombcrawl.test.ts` under "the level
  cap": the four-heart bill, and the Dwarf's clear.

Neither engine finds any of these lines (`flat` and `plan`, 200k–400k states, including the trivially winnable
uncapped board): they cannot see "clear the queens first to lift the level" or "park as a wound bank". The clear
above is a hand-built line the rules verified, which is the same blind spot the two human lines show.

### Terrify breaks at the first General (adopted 2026-11-29, simplified 2026-11-30)

**Terrify stops once a General is home.** Every carrier deals its extra wound while `kingsHome(state) === 0`, so the
*first* General of a run pays the fear and every king after it is a plain kill. The rank read is gone: a low carrier
frightens as much as a high one, so the rule is one clause and the zombie endgame is never ignorable. The
Boss is Invulnerable until a General falls, so in a deal with a boss the first king home is always a General; the
Depths has no Boss, so there every king home breaks it. That is the window the other three hazards have in their own currencies: a target with
nothing left to take. Here the target is the tomb's nerve, and the first General takes it, which is also the only out
in the set that costs a heart.

Fog was tried in this slot first and dropped. It is thematic — the fear lives in the unread dark — but a *clear*
must dig every card, so the read tomb faced four kings at one heart each: exactly the base clear's bill, no tax at
all on the tomb that is meant to be the hardest. Keeping both is softer still, because fog shuts the fear off
before any king and the king gate never bites for a careful party. The king gate is the harder version: the first
king still bites whether the tomb is read or not.

The arithmetic. Boss kill: the first General 2, the other three 1 each = **5** against the four burns and the deal's
lock — payable, with heals to spare, but not free. Clear: 5 + the four party cards leaving their pockets (4) − the
track's four hearts = **9 damage against 4 hearts and 4 mends**, one heart more than the four burns hold.
That is the band this was asked for: all four burns plus the deal's locked pocket (opened on a wound rather
than burned on turn one) or a fog dug for its mend. The wound gate is untouched and is still the ordering puzzle —
the first General's second heart lands on the aspect beside the counter, so a burn made after it is locked until a
heal lifts the card.

An Orc gets the cleanest out in the game: Aggression prices a kill into the leading grave at nothing, so the first
General costs him one heart (the fear) and the rest of the kings come free. No other hazard can be deleted by a
class.

Copy names the window in the game's own words: *until a General has been slain, slaying or stashing this deals 1
extra wound.*

The simplification demoted three lines (`1000999` step 105, `1139` step 43, `med-5000405` action 45), archived with a
`-terrify` suffix; their squares keep their seeds as placeholders until a sweep or a hand-played line wins them back.

Both ends are pinned in `src/tombcrawl.test.ts` under "the level cap": the first General costing two hearts and the
next one costing one, and the Dwarf's fourth pocket carrying a dry hearts endgame once the fear is spent. No stored
line was lost — the rule adds no wound to a line that the fog version did not already charge, and every line gets
fewer after the first General, so all 260 transcripts replay and the merge publishes the same 220 keys. The corpus
still shows why the tomb needed a window: four hearts rows of 220, none of them a clear.

### Boardstrings carry the counter and the status track (adopted 2026-11-30)

    [seed:]<columns>/<cells>~<chip>

The Burn Counter is written now, because it is the one boundary no card can imply: a burn moves the counter
without moving a card, so nothing on the board remembers where the aspect/pocket line fell. `~` closes the
string with the counter's index (`~-1` is the counter off the left edge), and everything left of it is still a hero
aspect. That is what the loadout is read from: one role per pocket left of the counter, in draw order, so a
burned pocket behind the counter is plain for good — a card parked back into it no longer reads as the item
again, which was the one fidelity hole a pinned board had.

The rest of the status track was already there and is now complete: `*` before a card is fog in a column or a
wound in a pocket, `@` alone is a locked pocket, and `!` closes a pocket token as spent — including a `!`
alone, a slot whose button card has already gone home. Constitution is read off the cell count rather than the
drafted kin, so a Dwarf who has converted still carries the pocket he opened.

Old strings have no `~` and decode the old way (counter inferred one past the furthest aspect or stone), so
nothing written down before this broke. Cut against the 18 stored clear lines, every first-king and
first-queen board now round-trips with nothing lost and the rest of its own line replays to par 0 — 35 of 36
cuts; the one that still diverges (seed 1010359, its first-queen cut) loses something not carried at all, most
likely an armed ability. `armed`, `itemWindow` and `pickpocket` are still transient state a boardstring does not
hold.

### Puzzles are cut from the proved clears (adopted 2026-11-30)

`node scripts/run.mjs scripts/puzzle-cuts.ts` walks every `goal: clear` line in `solutions/`, takes the board the
move before its first queen goes home and again before its first king, decodes each cut and replays the rest of
that line to a bare tomb, then writes `src/puzzles.ts` with the survivors — tightest endgame first. A party card
sent home is a burn walking out, so it never counts as the cut. 43 of 44 cuts verify across 22 clears; the
miss is seed 1010359's first-queen cut, which lands with an ability in hand and an `armed` mark a boardstring does
not carry. The module is generated: edit the cutter, not the layouts.

A puzzle plays on the move count like any crawl: the proved line's length is a reference, not a budget. It was
first built as a countdown that collapsed the tomb when it ran out (with **Undo**, **Restart** and **Continue
anyway**), and that read as a nag rather than a game, so it was removed: nothing is gated, and a clear past the
line is still a clear. The line shows on the puzzle's own solve card, which lands a beat after the tomb banner (2.45s, and
at once under reduced motion): "you cleared it in 14 moves — the line that clears this board takes 12 —
2 moves past it", with **Next puzzle**, **Play it again** and **Puzzle sheet**. Undo hands a move back to the count, and restart puts the same board back from the
start (never a redeal). Marks live in their own IndexedDB store, one per puzzle id: `solved` with the moves the
clear took, and a slower clear never overwrites a faster one. The sheet shows the player's own result under the
pinned line's time.

Every puzzle is a **clear**; a board that cannot be cleared does not go in. The hearts tomb has no proved clear to
cut, so its boards come from `puzzles/extras.json` instead: the hearts boss lines' queen and king cuts with one of
their own court cards fogged. A dig pays a mend, and the endgame was short by exactly that — fog one court card
and all six hearts cut boards clear at 150k inside a tenth of a second (a second fog is needed where one is not
enough, e.g. seed 1000999's king cut). The extras carry the search's own action list and the generator replays it
to a bare tomb, so they are pinned on the same proof as a cut. The softer terrify alone did not do it: uncut, all
four hearts boss lines' queen and king boards fail at 200k flat and 2M plan, because they arrive with the counter spent
and no fog.

### Mend is the verb (adopted 2026-12-02)

A wound is **mended**. "Heal" is gone from copy — app tooltips, both mats and the printed rules — and the glossary's rule reads "Mend, never heal": the game already says wounds and never HP, and *mend* is what the Burn Counter copy (the lines read most often) already said. `heal()`, `levelUpHeal`, `healingIds` and the `'heal'` flash kind stay the code's names. Both PDFs were rebuilt and counted: 0 heal-family words in `rules.pdf` and in `half.pdf`.

### Restock is retired (adopted 2026-12-02)

`CLAUSES.explicitConversion` is on, so a drafted card is never picked up, parked, played out or sent home: the refill window never opens, `itemWindow` is never set in play, and its "play a card here to restock it" hint was deleted from `App.svelte`. A slot becomes a pocket exactly once — when the tracker burns it. The legacy clause, its branch in the engine and its tests stay; no copy describes the window, and `lingo.md` now says burning is the only way out.

### Five slots, a ration, and a burn tracker (adopted 2026-12-02)

The party's five positions are **slots** — kin, class, glyph, item, ration — and "hero aspect" is retired from copy. "Aspect" survives only in code (`aspectLetterFor`, `suitForAspectLetter`, the boardstring code). The deal's locked pocket is the **ration slot**: the fifth slot, holding no card, and the **first** burn the tracker reaches, because it is the one pocket the deal opens shut; every later burn is the player's own party. The Wizard's Dualcast and the Thief's Pickpocket read as twins — one puts a glyph in the item slot, the other a second flask in the ration.

The chip is the **burn tracker**, not the Burn Counter: a counter reads as a pileable token (+1/+1 counters) or as a tally, while this is one marker whose *position* is the state — slots to its left, pockets to its right, one step left per burn and never back. The "status track" / "burn tracker" echo is accepted on purpose: the tracker is furniture of the status track, and copy never shortens the chip to "the track". This supersedes "The chip is the Burn Counter (adopted 2026-11-30)".

One sentence is true of every burn, and both mats print it: **burn a slot to turn it into a pocket — the card in it is unblocked, the tracker steps one space left, and you mend a wound.** The ration slot pays the pocket and the mend and nothing else, because it never held a card. The fourth slot is the **flask** slot — the name the app's own role word has always used (`ROLE_WORD.consumable`), so the mats' FLASK label was right all along; this pass briefly printed ITEM and was put back to FLASK the same day. `item` survives only in identifiers (`itemWindow`), and the role key is `consumable`.

Code keeps `chip`, `chipAt`, `convertibleCell`, `dealLock`, `chipWarning` and the `@` boardstring. Only copy moved — including the transcript label, where the deal's empty-slot burn now prints `burn ration slot (cell N)`.

### A fatal blow is not a kill (adopted 2026-12-06)

A blow the track cannot pay no longer sends its card home. Confirming it (the app's "you will die" question) spends every heart the party has left where the card lies, ends the crawl there, and records the card it fell to — `fellTo`, printed in the transcript as `fall to KC`. Par and score are read off that board, so a fatal blow leaves the par it was taken at instead of crediting a slay that never landed: falling on the last heart of a bare tomb is not an all-clear, it is the boss kill the crawl already had. Seed 155187's line ended on `home KC -> clubs foundation`; it now ends `fall to KC` and replays at par 20, hp 0. Every stored transcript still replays (249/249), and the `csch` square stays a boss row at 136 moves.

### Bane replaces Miasma on the clubs flask (adopted 2026-12-16)

The Attack flask is **Bane** (was Miasma): one word, one syllable, and the sort of name other games give a
thing monsters hate, like wolfsbane. Only the display name moved — `CONSUMABLES.clubs.name`, the playmat's
two cue lines and power row, the dig note, `lingo.md`, `synergies.md`, the flask credits and the app's
suit-voice check (`usedMiasma` is now true for a flask named Bane). The code keeps `MIASMA_REFOG_CARDS`,
the `miasma` tile, the `miasma` sound key and the `'purity'` ability kind, and the name readers still
accept `Miasma` and `Purity` beside `Bane`, so stored lines replay unchanged. No rule text changed and the
corpus is untouched.
