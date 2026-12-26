# Results: options, weapons and items

Real runs with Claude Code, 26 December 2026. Nobody helped or edited anything.

![Baker, cutlass, kite shield, healing potion and chest](items-trials.png)

| Asked for | Triangles chosen | Triangles made | Builds | Time | Cost* |
|---|---|---|---|---|---|
| "A village baker with a rolling pin", short, stocky, old, bouncy walk | 1,500 | 1,496 | 3 | 222 s | $0.77 |
| "A curved pirate sabre with a hand guard" | 400 | 396 | 2 | 144 s | $0.40 |
| "A tall kite shield with a lion crest", large | 800, from the preset | 714 | 2 | 121 s | $0.39 |
| "A healing potion in a round glass bottle with a cork", held | 300 | 292 | 4 | 149 s | $0.45 |
| "A wooden treasure chest with iron bands and a big lock", standing | 800, from the preset | 596 | 2 | 91 s | $0.29 |
| New preset Frost: two exact colors, small heads, angular, 2,500 and 500 triangles, shorter steps | as chosen | as chosen | 4 | 556 s | $2.00 |

All of them passed every check. \* At API prices, as the CLI reports it.

## In characters' hands

Each took 9 to 12 seconds and no Claude.

| Who | What | Result |
|---|---|---|
| Baker | cutlass | passed |
| Captain | cutlass | passed |
| Monk | healing potion | passed |
| Captain | a plain round shield, and the kite shield | 1.3 and 2.4 cm inside the thick upper arm while walking or running |

## Found and fixed

- The first potion passed, but was 18 cm long and vanished in the monk's fist. At least 60% of a held item now has to stick out of the hand, and the guide asks for small things larger than life. The second one is 41 cm long and reads well. It got a stem to hold it by, so alone it looks a little like a goblet.
- An independent review found that a change could be reported as wrong for going against a first choice, that new gear dropped the chosen movement, that Claude could have edited the limits it is checked by, and that the arrow keys got stuck on the slider. All are fixed and have tests.

## Known limits

- Shields are checked against an arm of average build. On thicker arms they can touch by a few centimeters. The app says so.
- Unity and Unreal are untested.
