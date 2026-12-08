import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

/** Value of `awareness.<key>`, or undefined when the group is absent. */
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
   * Detect the setting once per session and return its guidelines, or undefined
   * when it is unavailable. Warn through `ctx` and return undefined to fail soft.
   */
  prepare(ctx: ExtensionContext, setting: string): string[] | undefined | Promise<string[] | undefined>;
};

/**
 * Detects one setting per session and adds its guidelines to every system prompt
 * of that session. `awareness.<key>: null` silences both detection and prompts.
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

  pi.on("session_start", (_event, ctx) => start(ctx));

  pi.on("before_agent_start", async (event, ctx) => {
    // Extensions loaded into a running session never see that session's start.
    if (!started) start(ctx);

    const guidelines = await ready;
    if (guidelines) event.systemPromptOptions.promptGuidelines.push(...guidelines);
  });
}
