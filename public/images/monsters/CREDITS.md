# Monster sprites

The five illustrations in this folder are 32×32 pixel tiles from **Dungeon Crawl Stone Soup**,
released under **CC0 1.0** (public-domain dedication) by Crawl's artists. No attribution is required;
this note exists so the provenance can be checked.

Crawl's `LICENSE` says the majority of its tiles are CC0, and its `crawl/tiles` repository curates a
release that leaves out the few tiles whose ownership could not be established (the list is
`TILES_UNDER_UNKNOWN_LICENSE.md`). Every file below is taken from that curated release
(`releases/Nov-2015/`), and none of their source paths appears on the unknown-licence list.

| File here | Crawl source tile | Used for |
| --- | --- | --- |
| `skeleton.png` | `mon/undead/skeletal_warrior.png` | **Imp** (clubs) — the tile came over with the skeleton it first drew |
| `gorgon.png` | `mon/naga.png` | **Golem** (hearts) — Crawl has no golem tile; the serpent-bodied naga is the stand-in |
| `bandit.png` | `mon/human.png` | **Bandit** (spades) |
| `wraith.png` | `mon/undead/shadow_wraith.png` | **Mana Wraith** (diamonds) — plain `wraith.png` is on the unknown-licence list, so the shadow wraith stands in |
| `rat.png` | `mon/undead/zombies/zombie_rat.png` | the plain filler cards — a rat tile is not in the curated release, so the zombie rat is used |

- Source: <https://github.com/crawl/tiles/tree/master/releases/Nov-2015/mon>
- Licence: <https://creativecommons.org/publicdomain/zero/1.0/>
- Upstream art: <https://github.com/crawl/crawl/tree/master/crawl-ref/source/rltiles>

The tiles are drawn at three times their pixels beside the info note with `image-rendering: pixelated`,
so they keep their grid and scale with the note's own type size. They are not recoloured per suit.
