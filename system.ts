import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { promisify } from "node:util";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { warn } from "./awareness.ts";

const exec = promisify(execFile);

/** Set once a detection failure has been reported in the current session. */
let warned = false;

/** Report a detection failure once per session. */
function warnOnce(ctx: ExtensionContext, message: string) {
  if (warned) return;
  warned = true;
  warn(ctx, message);
}

/** True when the command exits successfully within the timeout. */
async function succeeds(file: string, args: string[]): Promise<boolean> {
  try {
    await exec(file, args, { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

/** Distribution name from /etc/os-release, or undefined when it cannot be read. */
function detectDistro(): string | undefined {
  try {
    const fields = new Map<string, string>();
    for (const line of readFileSync("/etc/os-release", "utf8").split("\n")) {
      const match = /^([A-Z_]+)=(.*)$/.exec(line.trim());
      if (match) fields.set(match[1], match[2].replace(/^["']|["']$/g, ""));
    }

    const pretty = fields.get("PRETTY_NAME");
    if (pretty) return pretty;

    const name = fields.get("NAME");
    const version = fields.get("VERSION_ID");
    if (name) return version ? `${name} ${version}` : name;
  } catch {}
  return undefined;
}

/** True inside Termux, which has no /etc/os-release and no fixed root setup. */
function isTermux(): boolean {
  const env = process.env;
  return (
    Boolean(env.TERMUX_VERSION ?? env.TERMUX_APP_PID) ||
    Boolean(env.PREFIX?.includes("com.termux")) ||
    existsSync("/data/data/com.termux")
  );
}

// Detected once per process: none of the answers change while Pi runs.
const termux = isTermux();
const distro = termux ? "Termux on Android" : detectDistro();
// Passwordless sudo off Termux; working root on Termux, which elevates with `su -c`.
const sudo = !termux && succeeds("sudo", ["-n", "true"]);
const root = termux && succeeds("su", ["-c", "true"]);

export function registerSystem(pi: ExtensionAPI) {
  pi.on("session_start", () => {
    warned = false;
  });

  pi.on("before_agent_start", async (event, ctx) => {
    if (!distro) {
      warnOnce(ctx, "Cannot detect the distribution: /etc/os-release is unreadable. No guidelines added.");
      return;
    }

    const guidelines = event.systemPromptOptions.promptGuidelines;

    guidelines.push(
      termux
        ? `This machine runs ${distro}: install packages with "pkg" and use $PREFIX paths.`
        : `This machine runs ${distro}: use its package manager, services, and file layout rather than another distro's.`,
    );

    if (await root) {
      guidelines.push(`Use "su -c '<command>'" for privilege elevation.`);
    }

    if (await sudo) {
      guidelines.push(`Use passwordless "sudo" for privilege elevation and never ask for a password.`);
    }
  });
}
