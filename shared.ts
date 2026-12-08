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

/** True when the command exits successfully within the timeout. */
export async function succeeds(file: string, args: string[]): Promise<boolean> {
  try {
    await exec(file, args, { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Value of `awareness.<key>`, or undefined when the group is absent. Reads the merged settings, so
 * a project-scope `awareness` group overrides the global one and a trusted repository can change
 * what the agent is told about its machine.
 */
export function awarenessSetting(pi: ExtensionAPI, key: string): unknown {
  const group = (pi.getSettings() as Record<string, unknown>).awareness;
  return typeof group === "object" && group !== null ? (group as Record<string, unknown>)[key] : undefined;
}

/** True when `awareness.<key>` is null or false, which silences that part. */
export function silenced(pi: ExtensionAPI, key: string): boolean {
  const value = awarenessSetting(pi, key);
  return value === null || value === false;
}

/** Report a problem, to the UI or stderr. */
export function warn(ctx: ExtensionContext, message: string) {
  if (ctx.hasUI) ctx.ui.notify(message, "warning");
  else process.stderr.write(`awareness: ${message}\n`);
}

/** Message of an unknown thrown value. */
export function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** One `awareness.<key>` setting and the guidelines it contributes. */
export type Awareness = {
  /** Settings key inside the `awareness` group. */
  key: string;
  /**
   * Tools that make the guidelines worth stating. They are added only while at least one of them is
   * declared and visible, since shell and file advice is noise in a run that cannot use either.
   * Omit to add them always.
   */
  tools?: readonly string[];
  /**
   * Detect the setting once per process and return its guidelines, or undefined when it is
   * unavailable. Warn through `ctx` and return undefined to fail soft.
   */
  prepare(ctx: ExtensionContext, setting: string): string[] | undefined | Promise<string[] | undefined>;
};

/** True when the guidelines belong in a run whose system prompt declares these tools. */
function applies(tools: readonly string[] | undefined, options: NormalizedBuildSystemPromptOptions): boolean {
  if (!tools) return true;
  return tools.some((tool) => options.selectedTools.includes(tool) && !options.hiddenTools.includes(tool));
}

/**
 * Detects one setting per process and adds its guidelines to every system prompt built afterwards.
 * `awareness.<key>: null` silences both detection and prompts.
 */
export function registerAwareness(pi: ExtensionAPI, awareness: Awareness) {
  const setting = `awareness.${awareness.key}`;
  let ready: Promise<string[] | undefined> | undefined;
  let started = false;

  const start = (ctx: ExtensionContext) => {
    started = true;
    ready = silenced(pi, awareness.key) ? undefined : run(ctx);
  };

  /** Detection failures warn once instead of rejecting the session start. */
  const run = async (ctx: ExtensionContext) => {
    try {
      return await awareness.prepare(ctx, setting);
    } catch (error) {
      warn(ctx, `Cannot read ${setting}: ${reason(error)}`);
      return undefined;
    }
  };

  // Detection runs once for this loaded instance: one host, one set of answers for the sessions it
  // sees. `/reload` re-imports the module, so a new instance detects again.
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
