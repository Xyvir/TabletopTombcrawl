# Party sprites

The sixteen illustrations in this folder are 32×32 pixel tiles from **Dungeon Crawl Stone Soup**,
released under **CC0 1.0** (public-domain dedication) by Crawl's artists. No attribution is required;
this note exists so the provenance can be checked.

As with the monster sprites beside them, every file is taken from Crawl's curated release
(`releases/Nov-2015/`), which leaves out the tiles whose ownership could not be established
(`TILES_UNDER_UNKNOWN_LICENSE.md` in the `crawl/tiles` repository). None of the source paths below
appears on that list.

## The four kin — the species' own sprite

| File here | Crawl source tile | Used for |
| --- | --- | --- |
| `human.png` | `player/base/human_m.png` | **Human** (spades) |
| `dwarf.png` | `player/base/dwarf_m.png` | **Dwarf** (hearts) |
| `orc.png` | `player/base/lorc_m0.png` | **Orc** (clubs) — the orc's first animation frame |
| `elf.png` | `player/base/elf_m.png` | **Elf** (diamonds) |

## The four classes — their starting weapon

Crawl draws no single sprite for a background; its look comes from the species tile plus the gear
the background starts with. The starting weapon is the readable half of that, so each class wears its
own: a Fighter's sword, a Wizard's staff, a Priest's mace, a Thief's dagger.

| File here | Crawl source tile | Used for |
| --- | --- | --- |
| `fighter.png` | `item/weapon/long_sword1.png` | **Fighter** (clubs) |
| `wizard.png` | `item/staff/i-staff_wizardry.png` | **Wizard** (diamonds) |
| `priest.png` | `item/weapon/mace1.png` | **Priest** (hearts) |
| `thief.png` | `item/weapon/dagger.png` | **Thief** (spades) |

## The four glyphs — the Crawl spell nearest the effect

The glyph names are Desktop Dungeons' own, so no Crawl spell has the same name; each tile is the
spell whose effect is the closest match.

| File here | Crawl source tile | Used for |
| --- | --- | --- |
| `cydstepp.png` | `gui/spells/translocation/passage_of_golubria.png` | **CYDSTEPP** (spades) — opens a passage, as the spell lays a run on fog or sets the boss down |
| `pisorf.png` | `gui/spells/translocation/apportation.png` | **PISORF** (hearts) — pulls something to a new place, as the spell sends a pair into a pocket |
| `weytwut.png` | `gui/spells/translocation/dispersal.png` | **WEYTWUT** (diamonds) — rearranges two things, as the spell swaps two cards |
| `bysseps.png` | `gui/spells/transmutation/beastly_appendage.png` | **BYSSEPS** (clubs) — monstrous strength, as the spell carries a run no pockets could hold |

## The ration slot — the bread ration

The pocket the crawl opens locked is the party's ration: nothing new goes in, and the Burn Counter spends it for a mend. Its note carries Crawl's bread ration, the food that stands for a ration everywhere else.

| File here | Crawl source tile | Used for |
| --- | --- | --- |
| `ration.png` | `item/food/bread_ration.png` | the **ration slot** (the deal's locked pocket) |

## The four flasks — read by colour: red Potion, blue Elixir, green Miasma, gold Remedy

| File here | Crawl source tile | Used for |
| --- | --- | --- |
| `remedy.png` | `item/potion/golden.png` | **Remedy** (spades) — the gold flask, curing what a hazard would do |
| `potion.png` | `item/potion/i-curing.png` | **Potion** (hearts) — the red flask, mending every wound at once |
| `miasma.png` | `item/potion/i-poison.png` | **Miasma** (clubs) — the green flask, a poison cloud over a hallway's mouth |
| `elixir.png` | `item/potion/i-heal-wounds.png` | **Elixir** (diamonds) — the blue flask, for the mana it restores |

The four are read by colour before they are read by name, so each wears the colour a player already
calls it: red for the Potion, blue for the Elixir's mana, green for Miasma, gold for the Remedy. Three of
the four therefore wear a Crawl potion whose own effect is not the match — only Miasma's poison is both
the right colour and the right effect — and the Remedy wears a corked bottle rather than a shaped icon,
because the icon flasks grey out to a speck at the note's three-em size where a bottle still reads as a
bottle.

- Source: <https://github.com/crawl/tiles/tree/master/releases/Nov-2015>
- Licence: <https://creativecommons.org/publicdomain/zero/1.0/>
- Upstream art: <https://github.com/crawl/crawl/tree/master/crawl-ref/source/rltiles>

The tiles are drawn at three times their pixels beside the info note with `image-rendering: pixelated`,
so they keep their grid and scale with the note's own type size. They are not recoloured per suit.
