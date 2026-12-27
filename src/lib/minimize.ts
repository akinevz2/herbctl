// src/lib/minimize.ts — the minimized-write machine (the migrated
// hc_minimize: clients.<wid>.minimized = true, the same effect as
// hlwm's native minimize command). The rewire absorbed the old
// defineCommand shim — this is the plain machine now; vanish is the
// dispatch surface. Targeting:
//   no target      the focused window; if NO client is focused (empty
//                  frame) the empty focused frame is removed instead
//                  (close_or_remove — the mod-q idiom)
//   frameSelected  the selected client of the current tiling frame
//   float          the focused floating window (floating layer focused)
//   wid            an explicit winid wins over the flags
//
// THE OUTCOME SHAPE: the READS stay consumed awaits (the branch logic
// needs the values); the EFFECTS are CONSTRUCTED. `record` is the
// composition seam: with one, the steps land in the collector for the
// machine's outcome assembly (the Runner performs); without one (the
// legacy callsites) the step performs in place — the await is the
// sequencing contract.
import { attr, hc } from "./hc.js";
import { hcs, type HcCall } from "../runner/consumer.js";

export interface MinimizeTargets {
    readonly wid?: string;
    readonly frameSelected?: boolean;
    readonly float?: boolean;
}

/** the recording seam: the machine's outcome assembly collector. */
export type StepCollector = (call: HcCall) => void;

export async function targetedMinimize(
    targets: MinimizeTargets,
    record: StepCollector | null = null,
): Promise<void> {
    if (targets.frameSelected && targets.float) {
        throw new Error("vanish: --frame-selected and --float are mutually exclusive");
    }

    let wid = targets.wid ?? "";
    if (wid === "" && targets.frameSelected) {
        const cc = Number((await attr("tags.focus.tiling.focused_frame.client_count")) ?? "0");
        wid = "";
        if (cc >= 1) {
            const sel = (await attr("tags.focus.tiling.focused_frame.selection")) ?? "";
            wid = (await attr(`tags.focus.tiling.focused_frame.client_${sel}.winid`)) ?? "";
        }
        if (wid === "") {
            throw new Error("vanish: no client in the current tiling frame");
        }
    } else if (wid === "" && targets.float) {
        const ff = (await attr("tags.focus.floating_focused")) ?? "false";
        wid = (await attr("clients.focus.winid")) ?? "";
        if (ff !== "true" || wid === "") {
            throw new Error("vanish: no focused floating window");
        }
    }

    const step = wid === ""
        ? hcs("close_or_remove")
        : hcs("set_attr", `clients.${wid}.minimized`, "true");
    if (record === null) {
        // the legacy in-place perform (the sequencing await)
        await hc(step.tool, ...step.args);
        return;
    }
    record(step); // CONSTRUCTED: the caller's Runner performs
}
