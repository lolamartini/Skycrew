# Swoopera for AI agents

Swoopera has a built-in MCP server ([Model Context Protocol](https://modelcontextprotocol.io)), so an AI agent such as Claude can plan a
film with you: put people on the set, add camera moves, read the flight check, fix what it finds, look at the pictures, and export.

It is one file, `tools/mcp.mjs`. It needs [Node](https://nodejs.org) 20 or later and nothing else: no packages, no account, no key.

## Connect it

**Claude Code:** open it in the Swoopera folder. The file `.mcp.json` is already there; say yes when it asks whether to use the "swoopera"
server. From another folder:

```bash
claude mcp add swoopera -- node /full/path/to/swoopera/tools/mcp.mjs
```

**Claude Desktop and most other clients** take a piece of settings like this (on Windows, write each `\` twice):

```json
{ "mcpServers": { "swoopera": { "command": "node", "args": ["/full/path/to/swoopera/tools/mcp.mjs"] } } }
```

If the client says it cannot find `node`, give the full path of the Node program as the command.

## Two ways to work

- **In the open app.** Ask the agent to open Swoopera. It opens in your browser, and every change the agent makes appears there at once. A
  bar at the top right says what it did, with a **Stop** button. Undo takes back the agent's changes like your own. The agent can ask for
  pictures, through the drone's camera or of the set with the flight path.
- **On a file.** Without the app, the agent opens, changes, and saves `.swoopera.json` files. It gets no pictures this way.

Things to ask for: *"Open Swoopera and make a 20-second film of two people meeting by a lake at sunset, in four shots."* *"Look at every shot
and tell me which one is the weakest."* *"Put scene 2 in Santorini and film it from the sea side."*

## The tools

| | |
|---|---|
| Look | `get_film`, `get_options`, `get_shot`, `check_film`, `look` (a picture, needs the app) |
| Film | `new_film`, `edit_film`, `open_film`, `save_film`, `undo` |
| Scenes and places | `add_scene`, `edit_scene`, `remove_scene`, `add_real_place`, `edit_home` |
| People and props | `add_thing`, `edit_thing`, `remove_thing` |
| Shots | `add_shot`, `edit_shot`, `remove_shot`, `fix_shot` |
| Drone files | `export_plan`, `save_plan` |
| The app | `open_app`, `play` |

Each tool describes its input with a JSON Schema and marks whether it only reads or can remove something. Wrong input is answered in a plain
sentence and changes nothing. Units: meters, seconds, compass degrees; x is east, **z is south**, y is up.

Not covered: importing videos, movie clips, 3D models, music, and flight logs, changing the shapes of a mapped room, flying by hand, and
making the video file. Those stay with you, in the app. The agent works in any film that has them.

## Safety

- **An agent never flies a drone.** It can write a drone file; it cannot send one. No plan from Swoopera has been flown on a real drone
  yet. Try each one in a simulator, and be the pilot.
- **It stays on your computer.** The link between the server and the browser only accepts this computer, and only a page that has the secret
  in the address it was opened with. The agent's own maker sees what the agent reads, pictures included, as in any chat with it.
- **Your files.** The server reads only film files, and writes only films and drone files. It does not replace a file it did not open itself
  unless told to with `overwrite`.
- `add_real_place` asks the map servers for the area you name. Nothing else goes on the internet.

## For developers

The film tools are in `web/js/agent.js`: `TOOLS` (the list) and `runTool(project, name, args)`, pure and covered by the tests. A new tool goes
in both `TOOLS` and `RUN`, and works at once in files, in the app, and over MCP. The app's side is `agentlink.js` and `agentDoes` in `app.js`.
