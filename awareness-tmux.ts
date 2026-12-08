import { execFile } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { awarenessSetting, silenced, warn } from "./shared.ts";

/** Settings key inside the `awareness` group. */
const SETTING = "tmux";

const KEY = `awareness.${SETTING}`;

/** Script that creates the session; its name arrives as PI_TMUX_SESSION. */
const SCRIPT = join(getAgentDir(), "scripts", "new-tmux-session.sh");

/** Used when SCRIPT is missing. */
const DEFAULT_SCRIPT = 'exec tmux new-session -d -s "$PI_TMUX_SESSION"\n';

const exec = promisify(execFile);

/** True on native Windows, where tmux is not available; WSL reports linux. */
function isWindows(): boolean {
  return process.platform === "win32";
}

/** Configured session name, or undefined with a warning when it is missing. */
function sessionName(pi: ExtensionAPI, ctx: ExtensionContext): string | undefined {
  const value = awarenessSetting(pi, SETTING);

  if (typeof value !== "string" || value.trim() === "") {
    warn(ctx, `No "${KEY}" setting: set a tmux session name in settings.json.`);
    return undefined;
  }

  return value.trim();
}

/** Write the default script when none exists; false when it cannot be written. */
function ensureScript(ctx: ExtensionContext): boolean {
  if (existsSync(SCRIPT)) return true;

  try {
    mkdirSync(dirname(SCRIPT), { recursive: true });
    writeFileSync(SCRIPT, DEFAULT_SCRIPT, { mode: 0o755 });
    return true;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    warn(ctx, `Cannot create ${SCRIPT}: ${reason}`);
    return false;
  }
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

/** True when tmux reports the session. */
async function sessionExists(session: string): Promise<boolean> {
  try {
    await exec("tmux", ["has-session", "-t", session], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

/** Session name once it exists or was created; warns when neither is possible. */
async function ensureSession(pi: ExtensionAPI, ctx: ExtensionContext): Promise<string | undefined> {
  if (silenced(pi, SETTING)) return undefined;

  if (isWindows()) {
    warn(ctx, "Skipping tmux: it is not available on Windows.");
    return undefined;
  }

  if (!(await tmuxAvailable())) {
    warn(ctx, "Skipping tmux: no tmux on PATH.");
    return undefined;
  }

  const session = sessionName(pi, ctx);
  if (!session) return undefined;
  if (!ensureScript(ctx)) return undefined;

  if (await sessionExists(session)) return session;

  try {
    await exec("sh", [SCRIPT], {
      timeout: 5000,
      env: { ...process.env, PI_TMUX_SESSION: session },
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    warn(ctx, `Cannot find or create tmux session "${session}": ${reason}`);
    return undefined;
  }

  if (await sessionExists(session)) return session;

  warn(ctx, `The script did not create tmux session "${session}".`);
  return undefined;
}

export function registerAwarenessTmux(pi: ExtensionAPI) {
  let ready: Promise<string | undefined> | undefined;

  pi.on("session_start", (_event, ctx) => {
    ready = ensureSession(pi, ctx);
  });

  pi.on("before_agent_start", async (event, ctx) => {
    const session = await (ready ??= ensureSession(pi, ctx));
    if (!session) return;

    event.systemPromptOptions.promptGuidelines.push(
      `Run background or interactive shell work in tmux session "${session}" for full observability and direct interaction.`,
      `Spawn sub-agents by starting Pi instances in tmux session "${session}".`,
    );
  });
}
