import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

/** Value of `awareness.<key>`, or undefined when the group is absent. */
export function awarenessSetting(pi: ExtensionAPI, key: string): unknown {
  const group = (pi.getSettings() as Record<string, unknown>).awareness;
  return typeof group === "object" && group !== null ? (group as Record<string, unknown>)[key] : undefined;
}

/** Report a problem, to the UI or stderr. */
export function warn(ctx: ExtensionContext, message: string) {
  if (ctx.hasUI) ctx.ui.notify(message, "warning");
  else process.stderr.write(`awareness: ${message}\n`);
}
