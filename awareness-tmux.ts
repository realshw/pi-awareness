import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { reason, registerAwareness, warn } from "./shared.ts";

/** Settings key inside the `awareness` group; null or false turns the part off. */
const SETTING = "tmux";

/** Session the guidelines point at, created when missing. */
const SESSION = "cowork";

/** Script that creates the session; its name arrives as PI_TMUX_SESSION. */
const SCRIPT = join(getAgentDir(), "scripts", "new-tmux-session.sh");

const exec = promisify(execFile);

/** True on native Windows, where tmux is not available; WSL reports linux. */
function isWindows(): boolean {
  return process.platform === "win32";
}

/** True when tmux answers on PATH. */
async function tmuxAvailable(): Promise<boolean> {
  try {
    await exec("tmux", ["-V"], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

/** True when bash answers on PATH, which the session script runs under. */
async function bashAvailable(): Promise<boolean> {
  try {
    await exec("bash", ["-V"], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

/** True when tmux reports the session. */
async function sessionExists(): Promise<boolean> {
  try {
    await exec("tmux", ["has-session", "-t", SESSION], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

/** False with a warning once the session is neither found nor creatable. */
async function ensureSession(ctx: ExtensionContext): Promise<boolean> {
  if (isWindows()) {
    warn(ctx, "Skipping tmux: it is not available on Windows.");
    return false;
  }

  if (!(await tmuxAvailable())) {
    warn(ctx, "Skipping tmux: no tmux on PATH.");
    return false;
  }

  if (await sessionExists()) return true;

  const script = existsSync(SCRIPT);
  if (script && !(await bashAvailable())) {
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

  if (await sessionExists()) return true;

  warn(ctx, `The script did not create tmux session "${SESSION}".`);
  return false;
}

export function registerAwarenessTmux(pi: ExtensionAPI) {
  registerAwareness(pi, {
    key: SETTING,
    async prepare(ctx) {
      if (!(await ensureSession(ctx))) return undefined;

      return [
        `Run background or interactive shell work in tmux session "${SESSION}" for full observability and direct interaction.`,
        `Spawn sub-agents by starting Pi instances in tmux session "${SESSION}".`,
      ];
    },
  });
}
