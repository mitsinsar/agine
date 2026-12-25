# Stage 1 results

Five characters, each made from one sentence. Nobody helped, retried or edited anything. Model: Opus, through the Claude Code CLI.

![The five trial characters: innkeeper, squire, goblin, captain, monk](stage-1-trials.png)

## Final run

| Description | Checks | Rounds | Time | Cost* | Triangles |
|---|---|---|---|---|---|
| a very wide, round innkeeper with a wooden club | all pass | 2 | 3:08 | $0.57 | 3,078 |
| a skinny young squire with a two-handed sword that is far too big | all pass | 5 | 4:32 | $0.87 | 3,372 |
| a goblin scout with a short bow | all pass | 2 | 3:07 | $0.55 | 3,820 |
| an elderly guard captain with sword and shield | all pass | 2 | 3:11 | $0.62 | 3,300 |
| a barefoot monk who fights with bare fists | all pass | 3 | 3:39 | $0.70 | 3,404 |

\* At API prices, as the CLI reports it. With a Claude subscription this counts against the plan's usage instead.
All five ran at the same time, so one alone may be a little faster.

What looks wrong, from the pictures:

- **Innkeeper:** when he bends forward in the attack, the apron sinks into his belly and the shirt shows through.
- **Squire:** seen exactly from the side, the blade is very thin.
- **Goblin:** the bow hangs low and brushes past his feet when he walks and runs. The boots are green like his skin, so it is unclear whether he is barefoot.
- **Captain:** the cape is stiff, and tiny flecks of armor show through it at the shoulders.
- **Monk:** he looks more like a brawler in a tunic than a monk, apart from the shaved head and beads.
- **All:** the bow string does not bend when the bow is drawn, and there is no arrow. Two-handed weapons are carried in one hand when standing, walking and running. Three of the five are bald.

## Second run

All five passed the checks of that moment, in 1 to 4 rounds, 2:56 to 4:26 and $0.54 to $0.82 each. An independent review then found that the checks missed floating feet, weapons going through the floor, and limbs passing through the middle of a large flat side. The new floor check showed that the squire's sword had gone 64 cm into the ground during his strike. Long two-handed weapons now stop at the ground, and all five were made again.

## First run

| Character | Checks | Rounds | Time | Cost* |
|---|---|---|---|---|
| Innkeeper | all pass | 3 | 2:58 | $0.57 |
| Squire | 1 failed | 6 | 4:19 | $0.75 |
| Goblin | 1 failed | 6 | 5:51 | $1.03 |
| Captain | all pass | 2 | 2:36 | $0.52 |
| Monk | all pass | 2 | 2:48 | $0.55 |

The two failures were false alarms. Arms drawn as one shape from shoulder to wrist were judged as "upper arm" all the way down, so a weapon in the hand counted as a weapon through the arm. The check now looks at the exact point that is touched, and all five were made again from scratch.

## Before that: the old blacksmith

"old blacksmith with a huge hammer" was the first real run: 6 rounds, 4:56, $0.93, and one real problem left. The end of the handle went 3 cm into the apron during the swing. The report did not say which end of the hammer touched, so Claude kept shrinking the wrong one. The report now says where on the weapon and where on the body.

## See them move

`npm run gallery -- <job ids>` writes `gallery.html`, which works offline. The job ids are the folder names in `~/Agine/jobs/`.
