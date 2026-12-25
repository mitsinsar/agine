# Stage 1 results

Five characters, each made from one sentence. Nobody helped, retried or edited anything. Model: Opus, through the Claude Code CLI.

![The five trial characters: innkeeper, squire, goblin, captain, monk](stage-1-trials.png)

## Final run

| Description | Checks | Rounds | Time | Cost* | Triangles |
|---|---|---|---|---|---|
| a very wide, round innkeeper with a wooden club | all pass | 3 | 4:26 | $0.82 | 3,068 |
| a skinny young squire with a two-handed sword that is far too big | all pass | 4 | 3:27 | $0.71 | 3,020 |
| a goblin scout with a short bow | all pass | 1 | 2:57 | $0.56 | 4,016 |
| an elderly guard captain with sword and shield | all pass | 2 | 3:12 | $0.63 | 3,454 |
| a barefoot monk who fights with bare fists | all pass | 2 | 2:56 | $0.54 | 4,128 |

\* At API prices, as the CLI reports it. With a Claude subscription this counts against the plan's usage instead.
All five ran at the same time, so one alone may be a little faster.

What looks wrong, from the pictures:

- **Innkeeper:** the red cloth over the left shoulder is a stiff block, and moves with the arm.
- **Squire:** the sword is 1.5 m for a 1.8 m boy. Clearly oversized, but not comically so. Seen from the side the blade looks thin.
- **Goblin:** the bow hangs low when walking and comes close to the feet. The brown cap reads a bit like a helmet. The boots are green with a dark sole, so it is unclear whether the feet are bare.
- **Captain:** nothing serious. The cape is stiff.
- **Monk:** the sash is made of visible blocks, and thin slivers of the red trouser cuffs show through the cloth. The feet have a flat, sandal-like edge.
- **All:** the bow string does not bend when the bow is drawn, and there is no arrow. Two-handed weapons are carried in one hand when standing, walking and running.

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
