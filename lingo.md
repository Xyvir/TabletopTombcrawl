# Tombcrawl lingo

One word per concept, everywhere a player can read it. This is a working glossary, not a spec: it says
what copy should call a thing, so tooltips, the HUD, the loadout sheet and the rules text stop inventing
synonyms. Code may keep its own names (`cell`, `cascade`, `foundation`, `park`) — copy never shows them.

Two rules for this file:

- **A term is settled only when it is in copy.** Everything under *Proposals* is a candidate, not a decision.
- **One idea, one word.** If a second word is tempting, it goes in *Rejected* with the reason, so it does
  not come back in six months.

---

## Nouns

| Term | Means | Standard / FreeCell name |
| --- | --- | --- |
| **Status track** | The whole row of pockets: health, party and storage in one line. Directional — wounds fill from the right, the party sits at the left. | free cells + cells |
| **Pocket** | One spot on the status track. Holds one card. The five party positions are **slots**; a slot becomes a pocket once it is burned, and the plain cells always were one. | one free cell |
| **Slot** | One of the five party positions: kin, class, glyph, flask, ration. Carries one ability and holds a card — except the ration, which holds none. Burning it makes it a pocket. Collectively the five are the **hero slots**. | a draft position |
| **Ration** | The fifth slot: the pocket the deal opens 🔒 locked, and the first burn the tracker reaches. It holds no card; burning it opens the pocket where it sits and pays the usual mend. | the locked pocket |
| **Burn tracker** | The poker chip that divides slots from pockets. Its position is the state — one burn per step left, never back — so it tracks where the line is rather than counting burns. Copy never says counter. | the chip / the marker |
| **Tomb** | The eight hallways where the cards lie, face-up and under fog. The play area. | the tableau |
| **Hallway** | One column of the tomb, dug from its mouth downwards. Eight per deal. | one column / cascade |
| **Crawl** | One whole board: the tomb, the status track and the graveyard. The run, start to finish. "Restart crawl", "Crawl #12345". | the deal / the game |
| **Graveyard** | The four piles a card goes to when it is slain. Where the dead lie. | foundations |
| **Grave** | One suit's pile in the graveyard. Four graves, one per suit, filling in rank order. | one foundation |
| **Boss** | The king that ends the run when slain, titled *<Name>, <Monster> Boss of <Suit>* — "Medusa, Gorgon Boss of Hearts". Boss is the post, not the card: the off-suit kings rank below her as Generals of theirs, and Medusa is never called a king. | the protected king |
| **Court** | The boss suit's ace through queen. Carries the deal's hazard. | boss-suit minions |
| **General** | A king of any other suit, named *<Boss>'s General of <Suit>* — "JORMUNGANDR's General of Clubs". Carries the deal's hazard too. | off-suit king |
| **Rat** | Any card with no power: outside the boss suit and off the king's rank. The suit names its colour: **Grey Rat** (clubs), **Brown Rat** (hearts), **Black Rat** (spades), **Red Rat** (diamonds). Its rank measures it *Small* (ace–5), *Medium* (6–9) or *Large* (10–Q). A tooltip reads *A nondescript tomb rat.* and **No hazard.** | plain card |
| **Hazard** | The deal's one monster power — muggify, terrify, petrify or nullify — worn by the court and the kings. Copy introduces it as *Hazard: <verb> — …*, with the verb capitalized after the label. `aura` and `affliction` stay the code's words. | monster power |
| **Wound** | The unit of damage: one face-down card on the status track. Copy says wounds, never HP. The board marks it with a band-aid. | lost HP |
| **Dig** | Turning over a face-down card in the tomb. Mends a wound. | reveal / flip |
| **Unexplored room** | A face-down card in the tomb, before it is dug. | fogged card |
| **Delver** | The player. Not "you" in rules text, "the delver" where a subject is needed. | player |
| **Steps** | One move of the crawl; the track metaphor makes a move a step. Copy counts steps, never moves. | moves |

A **crawl** is the whole board; the **tomb** is only the part you play in. Copy that means everything on the
table says crawl, and copy that means the eight hallways says tomb — "a card in the tomb", "the tomb empties".

One crawl *is* the whole game, which is why the word works as both the sit-down and the board. "New crawl" drafts a fresh party and a fresh seed,
"Restart crawl" replays the one you have, and "End crawl" is how a crawl is left once the boss is down.

The track is two things with the **burn tracker** between them: **hero slots** to its left, **pockets** to its
right. Five hero slots — kin, class, glyph, flask, and the **ration**, which holds no card. Burning a slot turns it
into a pocket like any other, which is why the two words split: the slot is the party's claim, the pocket is
what is left once it is spent. The tracker is a poker chip, and it only ever walks left, never back, so it
tracks where the line is rather than counting how many burns there have been.

Every ability in the game names both where it comes from and what kind of thing it is, and those two words
are fixed. Copy says **trait** only of a kin, **skill** only of a class, **hazard** only of a monster,
**spell** only of a glyph, **effect** only of a flask — so the source is never in doubt, and a phrase like
"the flask's spell" cannot happen.

| Source | The thing it gives | When it works | Example |
| --- | --- | --- | --- |
| Kin | **trait** | always on, while the card is unwounded | Intuition |
| Class | **skill** | always on, while the card is unwounded | Powerstrike |
| Monster | **hazard** | the deal's one, worn by the court and the kings | Nullify |
| Glyph | **spell** | armed, spent by the action it is armed for, refreshed on a level up | PISORF |
| Flask | **effect** | spent once, and the slot stays spent until it is burned | Potion |

The role labels on the pockets carry the same four words, so a hover teaches the pairing without a rules
page: *Kin trait*, *Class skill*, *Glyph spell*, *Flask effect*.

The passive words are symmetrical, which keeps the convention from having to be rehearsed every time. A
**kin trait** is one noun naming the delver's nature — Aggression, Perception, Constitution, Intuition — and
a **class skill** is one noun naming their craft — Powerstrike, Dualcast, Bloodgift, Pickpocket. Every ability
word is a single noun, one per suit, so there is no exception to remember.

**The boss** wears two shields, and they lift separately. *Invulnerable* keeps it out of any grave until one of
its Generals falls first; once one does, a blade reaches it. *Indomitable* never lifts: no hand moves it for the
whole crawl, and only a glyph does — a run that would carry it is refused the same way. Every glyph that moves a
card can move it, and CYDSTEPP alone can set it down in an empty hallway, which spends it.

The word is *the boss*, never *the boss king*: the throne is dealt as a king of the tomb's suit whatever monster sits
on it, and Medusa is a woman — the rank is the card's, the word is the post. Generals keep their rank: they are kings,
and they say so.

Monster names are per suit and never per card: Skeleton (clubs, terrify), Gorgon (hearts, petrify),
Bandit (spades, muggify), Mana Wraith (diamonds, nullify). The four hazards are punchy symmetric verbs, and the ones
that name a rule are written as the verb it performs: a skeleton terrifies, a gorgon petrifies, a bandit muggifies and a
mana wraith nullifies. Where one is named on its own — a status line, a heading — it keeps its capital.

The tooltip leads a card's name with its own level — *Lvl 1 Small Black Rat*, *Lvl 9 Greater Skeleton* — because the
rank is the monster's level, an ace reading 1 and a king 13, and the face already shows it. The boss and its Generals
keep their titles instead: *Lvl 13 Xylo's General of Spades* reads as a stat line, not a post.

The tomb you are in is named for its type and its monster, never for its boss: Sepulcher of Skeletons (clubs), Grotto of Gorgons (hearts),
Barrow of Bandits (spades), Warren of Wraiths (diamonds), and Dungeon of Darkness (?) for a
deal whose suit is not known yet. The status bar carries that name; the boss keeps its own name in the tooltip
on its card. Each one has a single descriptive line above its
hazard — *A scallywag looking to loot the tomb.* — which is flavour and never a rule; the hazard
line below it is the rule. A General and the boss carry no description, because they answer to the monster
rather than being one. Their courts are graded *Lesser* (ace–5), bare
(6–9) and *Greater* (10–Q). The rats take those same three ranges and give them their own words — *Small*,
*Medium*, *Large* — so the two ladders never borrow from each other. Both are flavour only.

---

## Verbs

Three verbs cover every way a card moves, and copy uses only these.

| Verb | Means | Standard / FreeCell name | In code |
| --- | --- | --- | --- |
| **Slay** | Send a card to its grave. Every route is a slay: the attack that pays HP, the plain play straight to the graveyard, and a glyph that carries a card there. | send home / auto-foundation | `attackWith`, `canSendHome` |
| **Stash** | Send a card from the tomb into a pocket, to wait there. | move to a free cell | `tombMove` to a cell, "park" |
| **Burn** | Give up a slot's claim on the tracker: the ability is spent, the card stays lying there as a plain card and is free to move, the tracker walks one step left and the track mends one wound. The **ration slot** holds no card — burning it is the first burn the tracker reaches, and it opens the pocket where it sits for the same mend. A wounded slot cannot be burned. | lose the drafted card | `convertibleCell`, consumed draft |

Notes that follow from those:

- **Burning is the only way out.** The refill window is retired (`explicitConversion`): a party card is never
  picked up, parked, played out or sent home, so nothing is ever waiting to be fed and nothing is restocked.
  A slot becomes a pocket exactly once, when the tracker burns it.
- **A wound locks the pocket it lies on.** A wounded card cannot be burned, and a bandit shoves a
  wounded aspect nowhere — arriving wounded is the counterplay, the same bargain a wraith offers. A locked
  ration slot is not a wound: it locks nothing, and the tracker still mends when it burns it.
- **Stash is the code's "park".** The hazard still fires on it: a stashed carrier sets off its power where it
  lies. Copy says stash; nothing in copy says park.

### Slay vs kill

**Kill** is reserved for one event: a monster ending the delver. No card is ever killed — cards are slain.

- Today a kill cannot happen. A slay whose HP bill would take the delver to zero is refused, and the board
  says so with the skull instead of the crossed swords: the icon means *this would kill you*, not *this is
  a kill*.
- The word stays reserved on purpose. Dying to a monster is the natural end of a run, so kill is kept free
  for the death that ends one; spending it on cards now would leave the game with no word for it.

---

### Queued for the copy pass

Copy that still uses the standard name, each a one-line change:

- `aria-label="free cell 2"` — becomes `pocket 2`; `foundation 2` becomes `grave 2`; `column 3, 5 cards`
  becomes `hallway 3, 5 cards`.
- Elf's Perception and the Viper's power still say `column` — become hallway.
- The frozen boss: "the foundation stays shut until one other king is home" — becomes "the graveyard stays
  shut until another king lies in it".
- Every "send home" and "played home" — becomes slay. Every "free cell" — becomes pocket.

---

## Rejected

- **Expedition / excursion / scenario / campaign** for a crawl — expedition and excursion are a mouthful for
  something restarted forty times an hour, scenario promises authored content, and campaign promises a
  sequence of boards the game does not have.
- **Delve** for a crawl — collides with **delver**, the player: "the delve's delver" is clumsy, and the two
  words would be one root doing two jobs.
- **Kill** for a card — reserved for the delver's death. Cards are slain; the skull marks a slay refused for
  being a kill.
- **Shaft** for a hallway — a shaft is only the hole; a hallway is the corridor you dig along, and it matches
  the tomb's architecture: eight corridors off one burial hall.
- **Tomb floor** for the tomb — superseded the moment the tomb became the tableau itself.
- **Lane** for a hallway (an Elf's lane) — one more word for the same strip. An Elf digs down a hallway.
- **Vault / crypt** for the graveyard — a card is *slain* to get there, so the destination sounds like
  burial, not storage. The board's own CSS already called that row the graveyard and counted four graves.
- **Slot / cell / pouch / socket / station** for a *plain* pocket — slot now names the party's five positions,
  so it no longer means a plain cell; cell is the FreeCell word and means prison, pouch implies bulk, socket
  only fits the party mode, station says where a card sits rather than that it holds something.
- **Burn Counter** for the chip — a counter reads as a pileable token (+1/+1 counters) or as a tally, but this
  is one marker whose position is the state. It is the **burn tracker**.
- **Lay to rest** for a slay — superseded: slay is one verb for kill and burial, and two words for it was the
  synonym problem this file exists to fix.
- **Goon / Grunt / Mook** for plain cards — Rat won: a creature in a tomb, not a soldier. Soldiers collide
  with King and General.
- **Minion** for plain cards — already means "carries the hazard" in the code and in the tint's explanation.
- **One ladder of words for both families** — a court and a rat sharing *Small* / *Medium* / *Large* read as a
  rule (is a small Gorgon as weak as a small rat?) and left a rat "large" next to a "lesser" Gorgon. Two
  ladders over the same three ranges: the court is *Lesser* / bare / *Greater*, the rats are *Small* /
  *Medium* / *Large*.
- Listing exceptions in per-card copy (Priest's Bloodgift on every fogged card, the Remedy clause on every hazard
  line) — the tooltip answers one question, not every edge case.

---

## Copy rules

1. A tooltip answers the question the player is asking at that moment. For a plain card that is *will this
   hurt me*; for fog it is *what does digging buy*; for a carrier it is *what will this cost*.
2. Short beats complete. One clause of exception is already too much.
3. Never name a rank, suit or role the card face does not show.
4. Fantasy words carry the mechanic; mechanical words (HP, level) stay mechanical because the HUD is a
   scoreboard — except the purse, which is **gold**.
5. Say **wounds**, not HP. HP belongs to the HUD readout alone, because the status track is health, party and
   storage at once and "HP" flattens all three.
6. Anything in copy that is not in this file is a bug in this file — add it, or cut it.

### The five name families

Every name a card carries comes from a closed family, one per slot. A new ability is not free to be called
anything it likes: it has to sound like its slot, or a party reads as four unrelated lists instead of one
delver's kit.

| Slot | Shape | The four now |
| --- | --- | --- |
| Kin trait | a `-tion` noun: the delver's nature, stated as a quality | Aggression, Perception, Constitution, Intuition |
| Class skill | a compound of verb and noun, welded into one word: the craft | Powerstrike, Dualcast, Bloodgift, Pickpocket |
| Glyph spell | Desktop Dungeons' pun-renamed spell, in caps | PISORF, WEYTWUT, CYDSTEPP, BYSSEPS |
| Flask | a plain item noun, the sort that comes out of a rogue's pack | Potion, Elixir, Remedy, Miasma |
| Hazard | an `-ify` verb: to make someone into the thing | Terrify, Petrify, Muggify, Nullify |

- The kin/class split is what keeps the two apart: a trait is what the delver *is*, a skill is what the delver
  *does*. Both halves are nouns since the Fighter/Human swap, but the class side is the one with the verb in it.
- The glyph names are borrowed, not invented: keeping Desktop Dungeons' spell names is the lineage showing, and
  the shouting caps are the joke. Do not smooth them into readable words.
- The flask names are deliberately the plainest words in the game. The flask is the card a new player already
  understands, so its name should not be the thing that needs explaining.
- The hazard family is the one with a hard morphological rule: the suffix is part of the set, so a monster can be
  renamed freely (dupify became muggify and cost no rule and no line), but a hazard that does not end in `-ify`
  breaks the four. A goblin's hazard, for instance, would have to be a word like *Raidify* — never *Mob*.

---

## Settled by argument

- **Dig** is the verb; *unexplored* survives only in the name of the card, "Unexplored Room".
- **Fog** is a card not yet dug; **buried** is a card under another. "Face-down" is code; copy says fog.
- **Exhaust** is the verb, **spent** is the status, **refresh** is what a glyph does when it comes back.
  Three words, three jobs — using a flask exhausts it, the flask then lies there spent for the rest of the
  deal, and a glyph comes back upright on a level up. The one hazard that exhausts is the Wraith's nullify,
  and it takes glyphs alone: petrify turns Kin, then Class, and stops there, so a Gorgon never reaches a
  glyph or flask slot.
- **Mend**, never heal: a wound is mended, and the game already says wounds rather than HP. `heal()` and
  `levelUpHeal` stay the code's names.
- **Level** and "level up" stay. Depth was rejected: it is another dungeon-crawler's word, not this tomb's.
- **Status track**, always, never "the track".
- **Slot** for the party's five positions (kin, class, glyph, flask, ration) — the fourth is the **flask**
  slot, the app's own role word, never the item slot; **pocket** for every other spot on the track, including
  what a burned slot becomes. **Ration** is the fifth slot — never a pocket. The code's role key is `consumable`;
  `item` survives only in identifiers (`itemWindow`).
- **Burn tracker** for the chip, never burn counter: it tracks where the line is, it does not count tokens.
- **Crawl** for a playthrough, always; "run" is banned in that sense. A *run of cards* stays a run — that is
  the sequence, not the game.
- **Loadout** is the configuration: the four party spots plus the crawl seed that proves them. The sheet's
  first tab says "By Hero"; a **puzzle** is the other kind of board — a pinned layout, not a deal.
- **Pip order** is Clubs, Hearts, Spades, Diamonds — Attack, Defense, Speed, Magic. That is the JRPG stat feel (attack, defense, speed, magic) with intentionally alternating suit colors (black, red, black, red: clubs, hearts, spades, diamonds). It governs the playmat chart, mat reminders, trellis axes and any other suit listing. The four wear a three-letter capitals shortform wherever copy needs one — **ATK**, **DEF**, **SPD**, **MAG** — printed above the word on the playmat chart. Speed is not Agility because Agility and Attack share their first letter, so a list of initials would give the reader two A's and no way to tell them apart.
- **Gold** is what the tomb pays, and it is a flat price per card: a rat one, a boss-suit minion two, a General
  five, and the boss twenty-five. A bare tomb is exactly a hundred, so the gold is read as a percentage
  without a percent sign beside it. Until the boss king is uncovered the tomb's suit is unknown and no card is
  priced, so the bar reads **?/100** rather than a number that is about to change. "Score" was the code's word for it. The end of a crawl reads back its gold,
  its moves and whether the boss or the whole tomb fell, beside whatever the corpus and the solver managed on the
  same party. *Par* is the legacy "negative" reading the solver works in — a card is worth its rank, court fifteen,
  a king twenty, and the boss a hundred, so the number goes down as the tomb empties. It appears to the player in
  one place only: "N/500 reached" on a layout square the solver has reached but not won — a search's progress, not
  par, because the number kept is `PAR_TOTAL - tombPar`, where higher is further in.

### Kept as is

- LEVEL, HP and GOLD in the HUD.
- Kin, Class, Glyph, Flask, and their passive / active labels.
- The reference board's "FreeCell" name. It is an homage to the game this one is built from, not a leak.
