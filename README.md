# BENI — 3D macOS Desktop Buddy

A transparent, always-on-top 3D desktop companion powered by Three.js + Electron with **27 rigged skeletal animations** that roams your Mac screen and reacts live to **Claude Code** and other AI coding agents.

## Run as a Mac Desktop App
```bash
npm install
npm start
```
- Floats transparently over all apps and Spaces (click-through everywhere except directly on BENI).
- Walks, runs, climbs screen edges, sits, stretches, and naps automatically.
- Drag & toss him anywhere with real gravity and bounce (`Grabbed → Fall → Land`).
- Lives in your **macOS menu bar** (right-click BENI or click the flame tray icon for controls & all 27 gestures).

## Build a Downloadable `.dmg` / `.app`
```bash
npm run build:mac
```
Output lands in `dist/`.

## Run as the Web Showcase
```bash
npm run web
# Open http://localhost:8088
```

## Connect Claude Code / Any Agent Live
While the Mac app is running, it listens on localhost only at:
```
http://127.0.0.1:43110/event
```
Send an event with `curl` or `./scripts/claude-hook.sh`:
```bash
./scripts/claude-hook.sh start "Session started!"
./scripts/claude-hook.sh thinking "Planning…"
./scripts/claude-hook.sh reading "Reading files…"
./scripts/claude-hook.sh coding "Editing code…"
./scripts/claude-hook.sh running "Running tests…"
./scripts/claude-hook.sh needs_input "Need your approval!"
./scripts/claude-hook.sh done "All tests green!"
./scripts/claude-hook.sh error "Build failed!"
./scripts/claude-hook.sh sleep
```

### Example `~/.claude/settings.json` Hooks
```json
{
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "/path/to/beni-desktop-buddy/scripts/claude-hook.sh thinking 'Thinking…'" }] }],
    "PreToolUse":       [{ "hooks": [{ "type": "command", "command": "/path/to/beni-desktop-buddy/scripts/claude-hook.sh coding 'Working…'" }] }],
    "Notification":     [{ "hooks": [{ "type": "command", "command": "/path/to/beni-desktop-buddy/scripts/claude-hook.sh needs_input 'Need your input!'" }] }],
    "Stop":             [{ "hooks": [{ "type": "command", "command": "/path/to/beni-desktop-buddy/scripts/claude-hook.sh done 'Done!'" }] }]
  }
}
```
