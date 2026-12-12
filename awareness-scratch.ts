import { mkdirSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { awarenessSetting, reason, registerAwareness, warn } from "./shared.ts";

const SETTING = "scratch";

export function registerAwarenessScratch(pi: ExtensionAPI) {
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
      // Also rejects a Windows path on this platform: creating one here would leave a directory
      // named like the path in whatever working directory the agent happens to run.
      if (!isAbsolute(candidate)) {
        warn(ctx, `Cannot use ${setting} "${candidate}": not an absolute path on this platform.`);
        return undefined;
      }

      try {
        mkdirSync(candidate, { recursive: true });
      } catch (error) {
        warn(ctx, `Cannot create ${setting} "${candidate}": ${reason(error)}`);
        return undefined;
      }

      return [
        `Write scratch files and temporary work files under ${candidate}.`,
        `Create a separate task subdirectory under ${candidate} for each piece of work.`,
        `Do not reuse an existing task subdirectory under ${candidate}.`,
      ];
    },
  });
}
