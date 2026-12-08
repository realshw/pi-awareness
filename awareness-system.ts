import { execFile, execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { promisify } from "node:util";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { silenced, warn } from "./shared.ts";

const exec = promisify(execFile);

/** Settings key: `null` silences the extension. */
const SETTING = "system";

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

/** First line of a command's stdout, or undefined when it fails or prints nothing. */
function output(file: string, args: string[]): string | undefined {
  try {
    return execFileSync(file, args, { encoding: "utf8" }).trim() || undefined;
  } catch {
    return undefined;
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

/** Name and release from uname for systems without /etc/os-release: macOS and the BSDs. */
function detectUname(): string | undefined {
  const name = output("uname", ["-s"]);
  // Linux without os-release is a broken install: keep warning there.
  if (!name || name === "Linux") return undefined;

  // Darwin's kernel release is not the macOS version, so ask the OS instead.
  if (name === "Darwin") {
    const macos = output("sw_vers", ["-productVersion"]);
    return macos ? `macOS ${macos}` : "macOS";
  }

  const release = output("uname", ["-r"]);
  return release ? `${name} ${release}` : name;
}

/** True on native Windows; WSL reports linux and is handled as Linux. */
function isWindows(): boolean {
  return process.platform === "win32";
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
const windows = isWindows();
const termux = !windows && isTermux();
// os-release only exists on Linux-likes, so it also tells us whether "distro" fits.
const osRelease = windows || termux ? undefined : detectDistro();
const distro = windows ? "Windows" : termux ? "Termux on Android" : (osRelease ?? detectUname());
// Termux runs on a phone, Windows on a PC, everything else on a machine.
const device = termux ? "phone" : windows ? "PC" : "machine";
// Linux-likes are distros; Windows, macOS, and the BSDs are platforms.
const other = osRelease || termux ? "distro" : "platform";
// OpenBSD ships doas in base and sudo as a port.
const openbsd = distro?.startsWith("OpenBSD") ?? false;
const doas = openbsd && succeeds("doas", ["-n", "true"]);
// Passwordless sudo off Termux; working root on Termux, which elevates with `su -c`.
const sudo = !windows && !termux && succeeds("sudo", ["-n", "true"]);
const root = termux && succeeds("su", ["-c", "true"]);
const gsudo = windows && succeeds("gsudo", ["--version"]);

export function registerAwarenessSystem(pi: ExtensionAPI) {
  pi.on("session_start", () => {
    warned = false;
  });

  pi.on("before_agent_start", async (event, ctx) => {
    if (silenced(pi, SETTING)) return;

    if (!distro) {
      warnOnce(ctx, "Cannot detect the OS: no /etc/os-release and no usable uname. No guidelines added.");
      return;
    }

    const guidelines = event.systemPromptOptions.promptGuidelines;

    guidelines.push(
      `This ${device} runs ${distro}: use its package manager and filesystem layout rather than another ${other}'s.`,
    );

    if (windows) {
      guidelines.push(
        `Edit the registry with PowerShell commands rather than the Registry Editor, which some systems disable.`,
      );

      if (await gsudo) {
        guidelines.push(`Use "gsudo" for privilege elevation.`);
      }

      return;
    }

    if (await root) {
      guidelines.push(`This ${device} is rooted: use "su -c '<command>'" for privilege elevation.`);
      return;
    }

    if (await doas) {
      guidelines.push(`"doas" is passwordless: use it directly for privilege elevation.`);
      return;
    }

    if (await sudo) {
      guidelines.push(`"sudo" is passwordless: use it directly for privilege elevation.`);
      return;
    }
  });
}
