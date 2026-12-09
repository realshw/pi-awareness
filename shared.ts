import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type {
  ExtensionAPI,
  ExtensionContext,
  NormalizedBuildSystemPromptOptions,
} from "@earendil-works/pi-coding-agent";

/** execFile with a promise, for detection commands that must not block the event loop. */
export const exec = promisify(execFile);

/** True on native Windows; WSL reports linux and is handled as Linux. */
export function isWindows(): boolean {
  return process.platform === "win32";
}

export async function succeeds(file: string, args: string[]): Promise<boolean> {
  try {
    await exec(file, args, { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads the merged settings, so a project-scope `awareness` group overrides the global one and a
 * trusted repository can change what the agent is told about its machine.
 */
export function awarenessSetting(pi: ExtensionAPI, key: string): unknown {
  const group = (pi.getSettings() as Record<string, unknown>).awareness;
  return typeof group === "object" && group !== null ? (group as Record<string, unknown>)[key] : undefined;
}

export function silenced(pi: ExtensionAPI, key: string): boolean {
  const value = awarenessSetting(pi, key);
  return value === null || value === false;
}

export function warn(ctx: ExtensionContext, message: string) {
  if (ctx.hasUI) ctx.ui.notify(message, "warning");
  else process.stderr.write(`awareness: ${message}\n`);
}

export function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type Awareness = {
  key: string;
  tools?: readonly string[];
  prepare(ctx: ExtensionContext, setting: string): string[] | undefined | Promise<string[] | undefined>;
};

function applies(tools: readonly string[] | undefined, options: NormalizedBuildSystemPromptOptions): boolean {
  if (!tools) return true;
  return tools.some((tool) => options.selectedTools.includes(tool) && !options.hiddenTools.includes(tool));
}

export function registerAwareness(pi: ExtensionAPI, awareness: Awareness) {
  const setting = `awareness.${awareness.key}`;
  let ready: Promise<string[] | undefined> | undefined;
  let started = false;

  const start = (ctx: ExtensionContext) => {
    started = true;
    ready = silenced(pi, awareness.key) ? undefined : run(ctx);
  };

  const run = async (ctx: ExtensionContext) => {
    try {
      return await awareness.prepare(ctx, setting);
    } catch (error) {
      warn(ctx, `Cannot read ${setting}: ${reason(error)}`);
      return undefined;
    }
  };

  pi.on("session_start", (_event, ctx) => {
    if (!started) start(ctx);
  });

  pi.on("before_agent_start", async (event, ctx) => {
    // Extensions loaded into a running session never see that session's start.
    if (!started) start(ctx);

    const guidelines = await ready;
    if (guidelines && applies(awareness.tools, event.systemPromptOptions)) {
      event.systemPromptOptions.promptGuidelines.push(...guidelines);
    }
  });
}
