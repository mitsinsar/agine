# Stage 4 results: four-legged animals

Real runs with Claude Code and the XYZ preset, 26 December 2026.

| Asked for | Result | Builds | Time | Cost |
|---|---|---|---|---|
| "a grey wolf that howls, scarred, with a torn ear" | All checks passed on every build. The howl, torn ear and flank scars read clearly, the eye scar is small. | 3 | 199 s | $0.66 |
| "a huge armored war boar with big tusks and a spiked saddle" | Looked right from the first build, but the shared bite pushed it into the floor. Passed on build 6. | 6 | 366 s | $1.27 |

## Found and fixed

The bite crouched and tilted a heavy, short-legged animal as far as a wolf, so its forelegs and snout went into the floor. The dip now depends on how long the body is for its legs. With that fix, the boar's builds 1 to 4 pass every check without a change to the boar itself. A test covers five builds, from a badger to a foal.

## Known limits

- Animals have one attack, the bite, and no weapons or riders. The saddle is part of the boar.
- XYZ has no plain grey, only grey metals, so grey fur comes out nearly white.
- Export was tried in Godot with the example wolf. Unity and Unreal are untested.
