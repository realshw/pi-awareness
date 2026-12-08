import { execFile, execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { promisify } from "node:util";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerAwareness, warn } from "./shared.ts";

const exec = promisify(execFile);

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

/** Name and version from os-release text, preferring its pretty name. */
export function parseOsRelease(text: string): string | undefined {
  const fields = new Map<string, string>();
  for (const line of text.split("\n")) {
    const match = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (match) fields.set(match[1], match[2].replace(/^["']|["']$/g, ""));
  }

  const pretty = fields.get("PRETTY_NAME");
  if (pretty) return pretty;

  const name = fields.get("NAME");
  const version = fields.get("VERSION_ID");
  return name ? (version ? `${name} ${version}` : name) : undefined;
}

/** Distribution name from /etc/os-release, or undefined when it cannot be read. */
function detectDistro(): string | undefined {
  try {
    return parseOsRelease(readFileSync("/etc/os-release", "utf8"));
  } catch {
    return undefined;
  }
}

/** Name and release from uname for systems without /etc/os-release: macOS and the BSDs. */
function detectUname(): string | undefined {
  const name = output("uname", ["-s"]);
  // Linux without os-release is a broken install, not a platform name.
  if (!name || name === "Linux") return undefined;

  // Darwin's kernel release is not the macOS version, so ask the OS instead.
  if (name === "Darwin") {
    const macos = output("sw_vers", ["-productVersion"]);
    return macos ? `macOS ${macos}` : "macOS";
  }

  const release = output("uname", ["-r"]);
  return release ? `${name} ${release}` : name;
}

/** OS name, and whether it came from /etc/os-release rather than uname. */
function detectOs(windows: boolean, termux: boolean): { name: string; fromOsRelease: boolean } | undefined {
  if (windows) return { name: "Windows", fromOsRelease: false };
  if (termux) return { name: "Termux on Android", fromOsRelease: false };

  const osRelease = detectDistro();
  if (osRelease) return { name: osRelease, fromOsRelease: true };

  const uname = detectUname();
  return uname ? { name: uname, fromOsRelease: false } : undefined;
}

/** Guideline naming the elevation command this machine offers, if any. */
async function elevation(os: string, windows: boolean, termux: boolean): Promise<string | undefined> {
  if (windows) {
    return (await succeeds("gsudo", ["--version"])) ? `Use "gsudo" for privilege elevation.` : undefined;
  }

  // OpenBSD ships doas in base and sudo as a port.
  if (termux) {
    if (await succeeds("su", ["-c", "true"])) {
      return `This phone is rooted: use "su -c '<command>'" for privilege elevation.`;
    }
    return undefined;
  }

  if (os.startsWith("OpenBSD") && (await succeeds("doas", ["-n", "true"]))) {
    return `"doas" is passwordless: use it directly for privilege elevation.`;
  }

  if (await succeeds("sudo", ["-n", "true"])) {
    return `"sudo" is passwordless: use it directly for privilege elevation.`;
  }

  return undefined;
}

export function registerAwarenessSystem(pi: ExtensionAPI) {
  registerAwareness(pi, {
    key: "system",
    async prepare(ctx, setting) {
      const windows = isWindows();
      const termux = !windows && isTermux();
      const os = detectOs(windows, termux);

      if (!os) {
        warn(ctx, `Cannot detect the OS for ${setting}: no /etc/os-release and no usable uname.`);
        return undefined;
      }

      // Termux runs on a phone, Windows on a PC, everything else on a machine.
      const device = termux ? "phone" : windows ? "PC" : "machine";
      // Linux-likes are distros; Windows, macOS, and the BSDs are platforms.
      const other = os.fromOsRelease || termux ? "distro" : "platform";

      const guidelines = [
        `This ${device} runs ${os.name}: use its package manager and filesystem layout rather than another ${other}'s.`,
      ];

      if (windows) {
        guidelines.push(
          `Edit the registry with PowerShell commands rather than the Registry Editor, which some systems disable.`,
        );
      }

      const elevate = await elevation(os.name, windows, termux);
      if (elevate) guidelines.push(elevate);

      return guidelines;
    },
  });
}
