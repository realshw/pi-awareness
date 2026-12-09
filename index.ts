import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerAwarenessScratch } from "./awareness-scratch.ts";
import { registerAwarenessSystem } from "./awareness-system.ts";
import { registerAwarenessTmux } from "./awareness-tmux.ts";

export default function (pi: ExtensionAPI) {
  registerAwarenessSystem(pi);
  registerAwarenessScratch(pi);
  registerAwarenessTmux(pi);
}
