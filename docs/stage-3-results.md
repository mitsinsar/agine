# Stage 3 results: presets

Real runs with Claude Code, 26 December 2026. The style was described once:

> Gloomy ghost pirates in a swamp. Tall, thin people with small narrow heads and long limbs, sharp jagged edges, hollow glowing eyes, faded teal, rust and bone colors. They move slowly and lean forward.

Then "an elderly guard captain with sword and shield" was made with it. The same sentence had been used with XYZ before:

![The same description in XYZ, left, and in Gloomwater, right](stage-3-captains.png)

| What | Result | Builds | Time | Cost |
|---|---|---|---|---|
| New preset, Gloomwater | Both samples passed every check and clearly differ from XYZ | 3 | about 10 minutes | $2.18 |
| Captain with it | All checks passed | 2 | 236 s | $0.84 |
| Change: "Bigger hats and more rust red, less teal" | Exactly that, as a new draft, with version 1 still in use | 2 | 200 s | $1.07 |

## Found and fixed

- The first two runs wrote nothing for 10 and 6 minutes, because Claude worked out all five files before writing one. It is now asked to write them one at a time, and the first files came after about 3 minutes.
- The page did not show whether a long step was still alive. It now shows the minutes.
- A connection that sends nothing for four minutes is now started again once, from the files as they were before that turn.
