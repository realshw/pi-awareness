import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { exec, isWindows, reason, registerAwareness, succeeds, warn } from "./shared.ts";

const SETTING = "tmux";
const SESSION = "cowork";
const EXTENSION_DIR = dirname(fileURLToPath(import.meta.url));
const BASH_SCRIPT = join(EXTENSION_DIR, "new-tmux-session.sh");
const PS_SCRIPT = join(EXTENSION_DIR, "new-tmux-session.ps1");

function multiplexer(): string {
  return isWindows() ? "psmux" : "tmux";
}

function creation(mux: string): { file: string; args: string[]; script?: string } {
  if (isWindows() && existsSync(PS_SCRIPT)) {
    return {
      file: "pwsh",
      args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", PS_SCRIPT],
      script: PS_SCRIPT,
    };
  }

  // Pi assumes bash, so the POSIX script needs neither a shebang nor an executable bit.
  if (!isWindows() && existsSync(BASH_SCRIPT)) {
    return { file: "bash", args: [BASH_SCRIPT], script: BASH_SCRIPT };
  }

  return { file: mux, args: ["new-session", "-d", "-s", SESSION] };
}

async function ensureSession(ctx: ExtensionContext): Promise<string | undefined> {
  const mux = multiplexer();

  if (!(await succeeds(mux, ["-V"]))) {
    warn(ctx, `Skipping tmux: no ${mux} on PATH.`);
    return undefined;
  }

  if (await succeeds(mux, ["has-session", "-t", SESSION])) return mux;

  const { file, args, script } = creation(mux);
  try {
    await exec(file, args, { timeout: 5000, env: { ...process.env, PI_TMUX_SESSION: SESSION } });
  } catch (error) {
    warn(
      ctx,
      script ? `Cannot run ${script}: ${reason(error)}` : `Cannot create ${mux} session "${SESSION}": ${reason(error)}`,
    );
    return undefined;
  }

  if (await succeeds(mux, ["has-session", "-t", SESSION])) return mux;

  warn(ctx, `Cannot create ${mux} session "${SESSION}".`);
  return undefined;
}

export function registerAwarenessTmux(pi: ExtensionAPI) {
  registerAwareness(pi, {
    key: SETTING,
    // The session only matters to a run that can execute shell commands.
    tools: ["bash", "powershell"],
    async prepare(ctx) {
      const mux = await ensureSession(ctx);
      if (!mux) return undefined;

      return [
        `Run background or interactive shell work inside ${mux} session "${SESSION}".`,
        `Open a fresh task window in ${mux} session "${SESSION}" for each separate piece of shell work.`,
        `Never reuse a task window that already exists in ${mux} session "${SESSION}".`,
      ];
    },
  });
}
