<p align="center">
  <a href="https://agine.torvy.app"><img src="docs/pictures/hero.webp" width="1000" alt="The sentence “An elderly guard captain with sword and shield” comes apart into triangles, and they build the captain, who walks and swings his sword."></a>
</p>

<h1 align="center">Agine</h1>

<p align="center">
  <strong>Describe a game character. Get a low-poly 3D model that walks, runs and attacks.</strong><br>
  Made with Claude Code and Blender, on your own computer.
</p>

<p align="center">
  <a href="https://agine.torvy.app"><strong>Try the demo</strong></a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#use-it-from-an-agent">Use it from an agent</a>
</p>

## Each of these was one sentence

<table>
  <tr>
    <td align="center" width="20%"><img src="site/pictures/captain.webp" alt="Old Guard Captain"></td>
    <td align="center" width="20%"><img src="site/pictures/innkeeper.webp" alt="Innkeeper"></td>
    <td align="center" width="20%"><img src="site/pictures/goblin.webp" alt="Goblin Scout"></td>
    <td align="center" width="20%"><img src="site/pictures/squire.webp" alt="Young Squire"></td>
    <td align="center" width="20%"><img src="site/pictures/monk.webp" alt="Wandering Monk"></td>
  </tr>
  <tr>
    <td align="center" valign="top"><sub>“An elderly guard captain with sword and shield”</sub></td>
    <td align="center" valign="top"><sub>“A very wide, round innkeeper with a wooden club”</sub></td>
    <td align="center" valign="top"><sub>“A goblin scout with a short bow”</sub></td>
    <td align="center" valign="top"><sub>“A skinny young squire with a two-handed sword that is far too big”</sub></td>
    <td align="center" valign="top"><sub>“A barefoot monk who fights with bare fists”</sub></td>
  </tr>
</table>

Nobody touched them up. Turn them, play their moves and paint them on [agine.torvy.app](https://agine.torvy.app).

## What it does

- **Characters and animals** come with a skeleton and clips: idle, walk, run and attack.
- **Weapons, shields and items** are made on their own, with a grip. Characters in the same style can try them on and hold them.
- **Buildings, nature, vehicles and props** stand at real size. Wheels, doors, lids and treetops are separate parts that move.
- **One style for a whole game.** Describe your game's look once as a preset. Every new model follows it.
- **You choose the triangles**, from 500 to 20,000 for a character, and see a demo figure with that many before you create anything.
- **Changes in plain words.** “Longer beard, smaller hammer” makes a new version, and the old one stays.
- **New colors at once**, for body, weapon and shield apart, without using Claude.
- **Exports** for Unity, Unreal and Godot, and plain GLB for everything else.

<p align="center"><img src="docs/pictures/new.webp" width="900" alt="The New model page: nine kinds of models, a description, and a slider that shows a knight with 5,000 triangles"></p>

<p align="center"><img src="docs/pictures/model.webp" width="900" alt="A finished model with its clips, a field to ask for changes, and its colors"></p>

## Quick start

You need macOS or Windows 10 or 11, [Node](https://nodejs.org) 22 or newer, [Blender](https://www.blender.org) 5.2 or newer and [Claude Code](https://code.claude.com), signed in.

```bash
git clone https://github.com/mitsinsar/agine
cd agine
npm install
npm start
```

The app opens at http://127.0.0.1:5275. If Blender or Claude Code is missing, it shows you what to do. If one is installed somewhere unusual, set `AGINE_BLENDER` or `AGINE_CLAUDE` to its full path. Every model counts against your Claude usage. You choose how each one is made:

- **Quick**, the normal way, is good for most models. In our trials, nine models took 48 seconds to 2 and a half minutes each.
- **Careful** thinks longer and polishes more. Five characters took about twice the time and usage of quick ones.

A preset takes longer.

Everything you make is in the folder `Agine` in your home folder. Deleted models go to the Trash or Recycle Bin.

> **Windows is new and experimental.** The app's tests run on Windows, but nobody has used it on a real PC with a graphics card yet. If you try it, please [say how it went](https://github.com/mitsinsar/agine/issues). Install Blender with its normal installer. The first start compiles a small helper from [Sandbox.cs](src/windows/Sandbox.cs) with the compiler that comes with Windows; it runs Blender in an AppContainer.

## How it works

```mermaid
flowchart LR
  A["Your words<br>and pictures"] --> B["Claude writes a<br>Blender program"]
  B --> C["Blender builds it<br>in a sandbox"]
  C --> D["Agine checks<br>the result"]
  D -- "something is wrong" --> B
  D -- "all good" --> E["Library<br>and export"]
```

1. **Claude writes.** Every model is a short Python program, made with a shared kit for shapes, skeletons and moves.
2. **Blender builds.** The program runs without network access and can only write in its own job folder.
3. **Agine checks.** It counts triangles and looks for weapons that go through the body, floating feet, loose parts and colors outside the style.
4. **Claude improves.** It gets the report and pictures from several sides, for up to 6 builds in all. A quick model is finished as soon as it passes and nothing looks wrong.

Real runs, with times, costs and what still looked wrong: [first characters](docs/stage-1-results.md), [presets](docs/stage-3-results.md), [animals](docs/stage-4-results.md), [weapons and items](docs/items-results.md).

## Use it from an agent

An agent that builds your game can use Agine by itself through an MCP server. For example: “Find a guard for the village, give him a green tunic and put him into my Godot project.”

Agine must be running (`npm start`), and you see everything the agent does on the page.

<details>
<summary><strong>Set it up for Claude Code or Claude Desktop</strong></summary>

<br>

Put the full path of your Agine folder in place of `/path/to/Agine`.

**Claude Code**, for all your projects:

```bash
claude mcp add --scope user agine -- node /path/to/Agine/bin/mcp.mjs
```

**Claude Desktop:** Settings, Developer, Edit Config opens `claude_desktop_config.json`. Add this, then quit Claude Desktop and open it again:

```json
{
  "mcpServers": {
    "agine": {
      "command": "node",
      "args": ["/path/to/Agine/bin/mcp.mjs"]
    }
  }
}
```

If Claude Desktop does not find `node`, put the answer of `which node` in its place, or of `where.exe node` on Windows. Write `\\` for every `\` in a Windows path.

- Making and changing models uses your Claude plan, as on the page. Colors, gear and exports do not. Claude Code asks before it uses a tool, until you allow it.
- An agent cannot delete models or versions, and cannot approve a preset. That stays on the page.
- Reference pictures may only come from the project folder Claude Code works in. For other folders, or for Claude Desktop, name them in `AGINE_IMAGES`, separated by `:`, or by `;` on Windows.
- With another port, set `AGINE_PORT` for the MCP server too: `claude mcp add --scope user --env AGINE_PORT=5276 --transport stdio agine -- node /path/to/Agine/bin/mcp.mjs`. In Claude Desktop, add `"env": { "AGINE_PORT": "5276" }`.

</details>

## Which engines were tried

| Engine | State |
|---|---|
| Godot 4.7 | Tried with characters, animals and moving parts. Works. |
| three.js and other GLB viewers | Works in the app's own viewer. |
| Unity, Unreal | **Not tried in the editors yet.** Godot reads the same FBX files correctly. |

The details, and how to repeat the tests, are in [docs/engine-tests.md](docs/engine-tests.md). If you try Unity or Unreal, please [open an issue](https://github.com/mitsinsar/agine/issues) and say how it went.

## Settings

Set these before `npm start` if you need them, on Windows for example with `$env:AGINE_PORT=5276` in PowerShell:

| Name | Meaning | Normally |
|---|---|---|
| `AGINE_HOME` | where models, presets and jobs are kept | `Agine` in your home folder |
| `AGINE_PORT` | the page's port | `5275` |
| `AGINE_MODEL` | the Claude model | `opus` |
| `AGINE_BLENDER`, `AGINE_CLAUDE` | where the programs are | found by themselves |

## Work on the code

```bash
npm test                # the app
npm run test:blender    # the Blender kit, needs Blender (on Windows, run blender/tests/all.sh in Git Bash)
npm run typecheck
npm run site:preview    # the website, at http://127.0.0.1:5293
```

| Folder | What is in it |
|---|---|
| `src/` | the server, the job loop, the library, exports and the MCP server |
| `web/` | the page, with React and three.js |
| `blender/` | the kit that models are made with, the checks and the exports |
| `presets/xyz/` | the built-in style, with its guides and examples |
| `site/` | [agine.torvy.app](https://agine.torvy.app): only files, no server needed |

## License

[MIT](LICENSE)
