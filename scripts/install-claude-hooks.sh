#!/usr/bin/env bash
# Safely adds BENI desktop buddy hooks into ~/.claude/settings.json.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
HOOK_SCRIPT="${REPO_DIR}/scripts/claude-hook.sh"
SETTINGS="${HOME}/.claude/settings.json"

mkdir -p "$(dirname "$SETTINGS")"
[ -f "$SETTINGS" ] || echo '{}' > "$SETTINGS"

node -e '
const fs = require("fs");
const [settingsPath, hookScript] = process.argv.slice(1);
const data = JSON.parse(fs.readFileSync(settingsPath, "utf8") || "{}");
data.hooks = data.hooks || {};

const desired = {
  UserPromptSubmit: ["thinking", "Thinking…"],
  PreToolUse:       ["coding",   "Working…"],
  Notification:     ["needs_input", "Need your input!"],
  Stop:             ["done",     "Done!"],
};

for (const [event, [state, msg]] of Object.entries(desired)) {
  const cmd = `"${hookScript}" ${state} "${msg}"`;
  const list = Array.isArray(data.hooks[event]) ? data.hooks[event] : [];
  const already = list.some(entry =>
    Array.isArray(entry?.hooks) && entry.hooks.some(h => String(h?.command || "").includes("claude-hook.sh"))
  );
  if (!already) {
    list.push({ hooks: [{ type: "command", command: cmd }] });
  }
  data.hooks[event] = list;
}

fs.writeFileSync(settingsPath, JSON.stringify(data, null, 2) + "\n");
console.log("Installed BENI hooks into", settingsPath);
' "$SETTINGS" "$HOOK_SCRIPT"
