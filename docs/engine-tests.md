# Export tried in game engines

| Engine | Version | Result |
|---|---|---|
| Godot (GLB) | 4.7.2 | Works. 20 bones, all 7 clips play, idle, walk and run loop. A separate weapon or shield file attached to its bone lands within 0.0 mm of the character's own, in every clip. |
| Godot, four-legged | 4.7.2 | Works. 22 bones, all 4 clips play, idle, walk and run loop, the jaw opens 40 degrees in the bite. The FBX made for Unity gives the same poses when Godot reads it. |
| Godot, moving parts | 4.7.2 | Works. Car, house, tree and chest: each part turns about the axis and pivot that `info.json` gives, 0.0 mm off, and only driving and swaying loop. The FBX files made for Unity and Unreal give the same when Godot reads them. |
| Unity (FBX) | 6000.6.7f1 | **Untested.** The editor needs an activated license, and none was at hand. The same FBX files were read by Godot: bones, clips and gear placement are right there (0.0 mm). |
| Unreal (FBX) | not installed | **Untested.** |
| Generic GLB | three.js, in the app's own viewer | Works. |

The FBX check found a fault before it reached anyone: separate gear was turned by 90 degrees, up to 74 cm off. It is fixed and has a test.

## Doing it again

Godot: make an empty project, copy two exported folders into it as `cap` and `inn`, add `tools/engines/godot-check.gd`, then run
`godot --headless --import` and `godot --headless -s godot-check.gd`.

Moving parts: make an empty project, copy exported buildings, vehicles and so on into it, add `tools/engines/godot-world-check.gd`, then run
`godot --headless --import` and `godot --headless -s godot-world-check.gd`. Every line has to start with `ok`.

Unity, once it has a license: make an empty project, copy two exported folders to `Assets/cap` and `Assets/inn` and `tools/engines/UnityCheck.cs` to `Assets/Editor`, then run
`Unity -batchmode -quit -projectPath <project> -executeMethod Try.Run -logFile out.log` and look for lines starting with `TRY`. When gear lands within a few millimeters and the clips are listed, set `tested` to true for Unity in `src/export.ts`.
