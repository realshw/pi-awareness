import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { exec, isWindows, registerAwareness, succeeds, warn } from "./shared.ts";

/** True inside Termux, which has no /etc/os-release and no fixed root setup. */
function isTermux(): boolean {
  const env = process.env;
  return (
    Boolean(env.TERMUX_VERSION ?? env.TERMUX_APP_PID) ||
    Boolean(env.PREFIX?.includes("com.termux")) ||
    existsSync("/data/data/com.termux")
  );
}

/** Trimmed stdout of a command, or undefined when it fails or prints nothing. */
async function output(file: string, args: string[]): Promise<string | undefined> {
  try {
    const { stdout } = await exec(file, args, { timeout: 5000 });
    return String(stdout).trim() || undefined;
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
async function detectDistro(): Promise<string | undefined> {
  try {
    return parseOsRelease(await readFile("/etc/os-release", "utf8"));
  } catch {
    return undefined;
  }
}

/** Name and release from uname for systems without /etc/os-release: macOS and the BSDs. */
async function detectUname(): Promise<string | undefined> {
  const name = await output("uname", ["-s"]);
  // Linux without os-release is a broken install, not a platform name.
  if (!name || name === "Linux") return undefined;

  // Darwin's kernel release is not the macOS version, so ask the OS instead.
  if (name === "Darwin") {
    const macos = await output("sw_vers", ["-productVersion"]);
    return macos ? `macOS ${macos}` : "macOS";
  }

  const release = await output("uname", ["-r"]);
  return release ? `${name} ${release}` : name;
}

/** OS name, and whether it came from /etc/os-release rather than uname. */
async function detectOs(
  windows: boolean,
  termux: boolean,
): Promise<{ name: string; fromOsRelease: boolean } | undefined> {
  if (windows) return { name: "Windows", fromOsRelease: false };
  if (termux) return { name: "Termux on Android", fromOsRelease: false };

  const osRelease = await detectDistro();
  if (osRelease) return { name: osRelease, fromOsRelease: true };

  const uname = await detectUname();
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

  // detectUname prefixes the release, so an OpenBSD name starts with the platform.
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
    // Package managers and elevation only matter to a run that can execute commands.
    tools: ["bash", "powershell"],
    async prepare(ctx, setting) {
      const windows = isWindows();
      const termux = !windows && isTermux();
      const os = await detectOs(windows, termux);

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
