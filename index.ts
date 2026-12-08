import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerAwarenessScratchpad } from "./awareness-scratchpad.ts";
import { registerAwarenessSystem } from "./awareness-system.ts";
import { registerAwarenessTmux } from "./awareness-tmux.ts";

export default function (pi: ExtensionAPI) {
  registerAwarenessScratchpad(pi);
  registerAwarenessSystem(pi);
  registerAwarenessTmux(pi);
}
