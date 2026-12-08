import { existsSync, mkdirSync } from "node:fs";
import { isAbsolute, win32 } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { awarenessSetting, silenced, warn } from "./shared.ts";

/** Settings key inside the `awareness` group. */
const SETTING = "scratchpad";

const KEY = `awareness.${SETTING}`;

/** Directory validated and created once; undefined while unusable. */
let dir: string | undefined;
let prepared = false;

/** Absolute on this platform, or a Windows path (drive letter or UNC). */
function isAbsolutePath(value: string): boolean {
  return isAbsolute(value) || win32.isAbsolute(value);
}

/** Validate the setting and create the directory, warning if it is unusable. */
function prepare(pi: ExtensionAPI, ctx: ExtensionContext) {
  if (prepared) return;
  prepared = true;

  if (silenced(pi, SETTING)) return;

  const value = awarenessSetting(pi, SETTING);

  if (typeof value !== "string" || value.trim() === "") {
    return warn(ctx, `No "${KEY}" setting: set an absolute path in settings.json.`);
  }

  const candidate = value.trim();
  if (!isAbsolutePath(candidate)) {
    return warn(ctx, `Ignoring ${KEY}: "${candidate}" is not an absolute path.`);
  }

  // Windows paths are only creatable when also absolute on this platform.
  if (isAbsolute(candidate)) {
    try {
      mkdirSync(candidate, { recursive: true });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return warn(ctx, `Cannot create ${KEY} "${candidate}": ${reason}`);
    }
  }

  if (!existsSync(candidate)) {
    return warn(ctx, `Cannot use ${KEY} "${candidate}": no such directory on this platform.`);
  }

  dir = candidate;
}

export function registerAwarenessScratchpad(pi: ExtensionAPI) {
  // Prepare early, so problems appear at startup or /reload, not on a prompt.
  pi.on("session_start", (_event, ctx) => {
    dir = undefined;
    prepared = false;
    prepare(pi, ctx);
  });

  pi.on("before_agent_start", (event, ctx) => {
    prepare(pi, ctx);
    if (!dir) return;

    event.systemPromptOptions.promptGuidelines.push(
      `Write scratch and temporary files to ${dir}/<task>/.`,
      `Write plans to files under ${dir}/<task>/.`,
      `Keep to-dos in a TODO.md file under ${dir}/<task>/.`,
    );
  });
}
