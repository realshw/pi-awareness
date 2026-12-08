import { existsSync, mkdirSync } from "node:fs";
import { isAbsolute, win32 } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { awarenessSetting, reason, registerAwareness, warn } from "./shared.ts";

/** Settings key inside the `awareness` group. */
const SETTING = "scratchpad";

/** Absolute on this platform, or a Windows path (drive letter or UNC). */
export function isAbsolutePath(value: string): boolean {
  return isAbsolute(value) || win32.isAbsolute(value);
}

export function registerAwarenessScratchpad(pi: ExtensionAPI) {
  registerAwareness(pi, {
    key: SETTING,
    // Only runs that can write files have a use for a scratch directory.
    tools: ["write", "edit", "bash", "powershell"],
    prepare(ctx, setting) {
      const value = awarenessSetting(pi, SETTING);

      if (typeof value !== "string" || value.trim() === "") {
        warn(ctx, `No "${setting}" setting: set an absolute path in settings.json.`);
        return undefined;
      }

      const candidate = value.trim();
      if (!isAbsolutePath(candidate)) {
        warn(ctx, `Ignoring ${setting}: "${candidate}" is not an absolute path.`);
        return undefined;
      }

      // Windows paths are only creatable when also absolute on this platform.
      if (isAbsolute(candidate)) {
        try {
          mkdirSync(candidate, { recursive: true });
        } catch (error) {
          warn(ctx, `Cannot create ${setting} "${candidate}": ${reason(error)}`);
          return undefined;
        }
      }

      if (!existsSync(candidate)) {
        warn(ctx, `Cannot use ${setting} "${candidate}": no such directory on this platform.`);
        return undefined;
      }

      return [
        `Write scratch and temporary files to ${candidate}/<task>/.`,
        `Write plans to files under ${candidate}/<task>/.`,
        `Keep to-dos in a TODO.md file under ${candidate}/<task>/.`,
      ];
    },
  });
}
