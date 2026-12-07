# Ideas

Rule and feature ideas kept for later. Nothing in this file is wired up; it is a place to hold a
change until its windows have been argued and it has been measured.

## 20 gold per unburnt slot on an all-clear

On a fully cleared crawl, pay **20 gold for each slot still unburnt** — a possible maximum of
**200 gold**.

The thought came out of a hand-played clear of seed 153314 (`dhhc`, med): 159 moves to par 0 with two
slots still unburnt at the finish. Under the gold table that finish pays 100 for the bare tomb, so the
slots a player refuses to spend currently cost them nothing at all — the Burn Counter's heal is the only
thing weighing on the decision, and once the hearts are comfortable there is no reason to hold a slot.
Paying for what is left would put a price on the burn at the end of a run instead of only at the start.

Settled: the payout is **on a clear only** — a boss kill leaves cards in the tomb, so it is not the same
finish — and it is **flat**, 20 gold for every slot still unburnt. No discount for a slot that only
survived into the endgame, and no bonus for one held from turn one; a slot that got burned pays nothing,
which is the whole price.

## PISORF stacks a pair into the ration (kept closed)

Raised 2026-12-07 as a three-item Thief: PISORF puts its pair into the ration slot too, so the party
fields the drafted flask, the Pickpocket flask and whatever the pair would add there. The rules do not
have that shape, and the line has nothing in it to buy.

- The Thief already gets both halves of the ration — the second flask at the stash, and the fifth mend
  when that same slot is burned later (`chipBoundary` stays 5, so it is still a slot; see AGENTS.md).
  A third card is not what is missing from the line.
- PISORF cannot reach the slot in either order. While the lock stands the ration is a shut pocket, and
  a shut pocket is not an open cell; once a flask is stashed in it the pocket is occupied, and PISORF
  only sets a pair down in an empty one. Burning the lock first is the one way in, and that burn is the
  spend that ends the Pickpocket offer.
- A pocket holds at most two cards: the pair keeps its own order at `[cell, 0]` and `[cell, 1]`, and a
  second PISORF at the same pocket is refused. A "third" card would be a stack of three, which is new
  arithmetic for `maxHp`, the heart bar and the bottom-up wound fill — not a copy tweak — and stacked
  cards are plain cards and hearts, never items.

So opening it means choosing which rule to break: shut pockets taking a pair (the opening lock stops
costing anything, and the deal's first turn gains a legal cast), or occupied pockets taking a build (a
three-card pocket, with the work above). Kept closed as a decided absence rather than an unexamined
corner; the Thief's own line is stash → drink or hold → burn, and it already pays both ways. Probed
2026-12-07 (`corpus/probe-pisorf-ration.ts`, `corpus/probe-thief-both.ts`).
