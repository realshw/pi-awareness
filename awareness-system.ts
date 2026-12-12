import { readFile } from "node:fs/promises";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isWindows, registerAwareness, succeeds } from "./shared.ts";

function isTermux(): boolean {
  return Boolean(process.env.TERMUX_VERSION);
}

function parseOsRelease(text: string): string {
  const fields = new Map<string, string>();
  for (const line of text.split("\n")) {
    const match = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (match) fields.set(match[1], match[2].replace(/^["']|["']$/g, ""));
  }

  const pretty = fields.get("PRETTY_NAME");
  if (pretty) return pretty;

  const name = fields.get("NAME");
  if (!name) throw new Error("/etc/os-release has no NAME.");
  const version = fields.get("VERSION_ID");
  return version ? `${name} ${version}` : name;
}

async function detectDistro(): Promise<string> {
  return parseOsRelease(await readFile("/etc/os-release", "utf8"));
}

async function elevation(windows: boolean, termux: boolean): Promise<string | undefined> {
  if (windows) {
    return (await succeeds("gsudo", ["--version"])) ? `Use "gsudo" for privilege elevation.` : undefined;
  }

  if (termux) {
    return (await succeeds("su", ["-c", "true"]))
      ? `This phone is rooted: use "su -c '<command>'" for privilege elevation.`
      : undefined;
  }

  return (await succeeds("sudo", ["-n", "true"]))
    ? `"sudo" is passwordless: use it directly for privilege elevation.`
    : undefined;
}

export function registerAwarenessSystem(pi: ExtensionAPI) {
  registerAwareness(pi, {
    key: "system",
    // Package managers and elevation only matter to a run that can execute commands.
    tools: ["bash", "powershell"],
    async prepare() {
      const windows = isWindows();
      // Windows and Android have no /etc/os-release.
      const termux = isTermux();
      const os = windows ? "Windows" : termux ? "Termux on Android" : await detectDistro();

      const device = termux ? "phone" : windows ? "PC" : "machine";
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
