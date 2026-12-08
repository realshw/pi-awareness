import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { exec, isWindows, reason, registerAwareness, succeeds, warn } from "./shared.ts";

/** Settings key inside the `awareness` group; null or false turns the part off. */
const SETTING = "tmux";

/** Session the guidelines point at, created when missing. */
const SESSION = "cowork";

/** Script that creates the session; its name arrives as PI_TMUX_SESSION. */
const SCRIPT = join(getAgentDir(), "scripts", "new-tmux-session.sh");

/** False with a warning once the session is neither found nor creatable. */
async function ensureSession(ctx: ExtensionContext): Promise<boolean> {
  if (isWindows()) {
    warn(ctx, "Skipping tmux: it is not available on Windows.");
    return false;
  }

  if (!(await succeeds("tmux", ["-V"]))) {
    warn(ctx, "Skipping tmux: no tmux on PATH.");
    return false;
  }

  if (await succeeds("tmux", ["has-session", "-t", SESSION])) return true;

  const script = existsSync(SCRIPT);
  if (script && !(await succeeds("bash", ["--version"]))) {
    warn(ctx, `Cannot run ${SCRIPT}: no bash on PATH.`);
    return false;
  }

  try {
    // Pi assumes bash, so the script runs under it and needs neither a shebang nor an executable bit.
    if (script) {
      await exec("bash", [SCRIPT], { timeout: 5000, env: { ...process.env, PI_TMUX_SESSION: SESSION } });
    } else {
      await exec("tmux", ["new-session", "-d", "-s", SESSION], { timeout: 5000 });
    }
  } catch (error) {
    warn(ctx, `Cannot find or create tmux session "${SESSION}": ${reason(error)}`);
    return false;
  }

  if (await succeeds("tmux", ["has-session", "-t", SESSION])) return true;

  warn(ctx, `The script did not create tmux session "${SESSION}".`);
  return false;
}

export function registerAwarenessTmux(pi: ExtensionAPI) {
  registerAwareness(pi, {
    key: SETTING,
    // The session only matters to a run that can execute shell commands.
    tools: ["bash"],
    async prepare(ctx) {
      if (!(await ensureSession(ctx))) return undefined;

      return [
        `Run background or interactive shell work in tmux session "${SESSION}" for full observability and direct interaction.`,
        `Spawn sub-agents by starting Pi instances in tmux session "${SESSION}".`,
      ];
    },
  });
}
