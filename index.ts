import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerScratchpad } from "./scratchpad.ts";
import { registerSystem } from "./system.ts";
import { registerTmux } from "./tmux.ts";

export default function (pi: ExtensionAPI) {
  registerScratchpad(pi);
  registerSystem(pi);
  registerTmux(pi);
}
