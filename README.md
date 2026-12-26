# Agine

Makes low-poly characters, weapons, items, buildings, nature, vehicles and props for games from a description or pictures, with Claude Code and Blender, on your own Mac. Characters can walk, run and attack, wheels turn and doors open. Everything exports to Unity, Godot, Unreal or plain GLB.

- **Triangles:** choose the number with a slider, and see a demo model with about that many before you create anything.
- **Options:** height, build, age, colors, attack and movement for a model; head size, shapes, exact colors and movement for a preset. Leave any of them to Claude.
- **Weapons, shields and items:** made on their own, each with a grip. A character from the same preset can try them on and hold them.
- **Buildings, nature, vehicles and props:** at real size, standing on the floor. Wheels, doors, lids, propellers and treetops are parts of their own that turn about the right place, with a clip for each.
- **Colors:** paint a finished model in other colors, body, weapon and shield apart, and see it at once. Saving makes a new version without Claude.
- **Library:** search and filter everything you made, play its animations, ask for changes, keep every version.
- **Presets:** describe a game's style once, approve its two sample characters, and every new character follows it. XYZ is built in.
- **Agents:** Claude Code or Claude Desktop can find, make, change, paint and export models while it builds your game, through an MCP server.
- **Bodies:** human-shaped, with separate weapons and shields, or four-legged.

## Start

You need macOS, Node 22 or newer, Blender 5.2 and [Claude Code](https://code.claude.com), signed in.

```bash
npm install
npm start
```

The page opens at http://127.0.0.1:5275. A character usually takes 2 to 10 minutes and counts against your Claude usage. A preset takes longer.

Everything you make is in `~/Agine`. Deleted models go to the Trash.

## Use it from an agent (MCP)

An agent that builds your game can use Agine by itself: look through the library and see the pictures, make models in a preset's style, ask for changes, paint them, put gear in hands, and export them. For example: "Find a guard for the village, give him a green tunic and put him into my Godot project."

Agine must be running (`npm start`). The MCP server only talks to it, so there is one queue however many agents are connected, and you see everything on the page. Put the full path of your Agine folder in place of `/path/to/Agine`.

**Claude Code**, for all your projects:

```bash
claude mcp add --scope user agine -- node /path/to/Agine/bin/mcp.mjs
```

**Claude Desktop:** Settings, Developer, Edit Config opens `~/Library/Application Support/Claude/claude_desktop_config.json`. Add this, then quit Claude Desktop and open it again:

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

If Claude Desktop does not find `node`, put the answer of `which node` in its place.

- Making and changing models uses your Claude plan, as on the page. Colors, gear and exports do not. Claude Code asks before it uses a tool, until you allow it.
- An agent cannot delete models or versions, and cannot approve a preset. That stays on the page.
- Reference pictures may only come from the project folder Claude Code works in. For other folders, or for Claude Desktop, name them in `AGINE_IMAGES`, separated by `:`.
- With another port, set `AGINE_PORT` for the MCP server too: `claude mcp add --scope user --env AGINE_PORT=5276 --transport stdio agine -- node /path/to/Agine/bin/mcp.mjs`. In Claude Desktop, add `"env": { "AGINE_PORT": "5276" }`.

## Settings

Set these before `npm start` if you need them:

| Name | Meaning | Normally |
|---|---|---|
| `AGINE_HOME` | where models, presets and jobs are kept | `~/Agine` |
| `AGINE_PORT` | the page's port | `5275` |
| `AGINE_MODEL` | the Claude model | `opus` |
| `AGINE_BLENDER`, `AGINE_CLAUDE` | where the programs are | found by themselves |

## Website

`site/` is the page that presents Agine, with five finished models to try. It is only files: it needs no server and works below any address.

```bash
npm run site            # makes site/dist
npm run site:preview    # and shows it at http://127.0.0.1:5293
npm run site:pictures   # takes the still pictures again, needs Google Chrome
```

The addresses of the code and of the page are in `site/config.ts`. While they are empty, the page has no link to the code.

## Tests

```bash
npm test
npm run test:blender
npm run typecheck
```

Which engines the exports were tried in: [docs/engine-tests.md](docs/engine-tests.md).
