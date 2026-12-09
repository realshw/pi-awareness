import { readFile } from "node:fs/promises";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isWindows, registerAwareness, succeeds, warn } from "./shared.ts";

/** True inside Termux, which has no /etc/os-release and no fixed root setup. */
function isTermux(): boolean {
  return Boolean(process.env.TERMUX_VERSION);
}

/** Name and version from os-release text, preferring its pretty name. */
function parseOsRelease(text: string): string | undefined {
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
  return parseOsRelease(await readFile("/etc/os-release", "utf8").catch(() => ""));
}

/** Guideline naming the elevation command this machine offers, if any. */
async function elevation(windows: boolean, termux: boolean): Promise<string | undefined> {
  if (windows) {
    return (await succeeds("gsudo", ["--version"])) ? `Use "gsudo" for privilege elevation.` : undefined;
  }

  if (termux) {
    if (await succeeds("su", ["-c", "true"])) {
      return `This phone is rooted: use "su -c '<command>'" for privilege elevation.`;
    }
    return undefined;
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
      // Windows and Android have no /etc/os-release; every other host this extension supports is a Linux one.
      const os = windows ? "Windows" : termux ? "Termux on Android" : await detectDistro();

      if (!os) {
        warn(ctx, `Cannot detect the OS for ${setting}: no readable /etc/os-release.`);
        return undefined;
      }

      // Termux runs on a phone, Windows on a PC, everything else on a machine.
      const device = termux ? "phone" : windows ? "PC" : "machine";
      // Windows is a platform; the others are distros.
      const other = windows ? "platform" : "distro";

      const guidelines = [
        `This ${device} runs ${os}: use its package manager and filesystem layout rather than another ${other}'s.`,
      ];

      if (windows) {
        guidelines.push(
          `Edit the registry with PowerShell commands rather than the Registry Editor, which some systems disable.`,
        );
      }

      const elevate = await elevation(windows, termux);
      if (elevate) guidelines.push(elevate);

      return guidelines;
    },
  });
}
