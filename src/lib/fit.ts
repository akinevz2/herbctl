// src/commands/fit.ts — constraint pass for a floating window: shrink
// oversized windows, nudge off-screen ones (deco-aware), size-preserving
// otherwise. Target: "monitor" (default, the work area) or the focused
// "frame". `hc_fit_to [monitor|frame]` is its dots shim.
// Layer modifiers (--to-float/--foreground) compose around the fit.
import { defineCommand, option } from "@bunli/core";
import { z } from "zod";

import { attr } from "./hc.js";
import { fitTo, requireFloating } from "./geometry.js";
import { autoFloatOrSkip, floatingOnlyOption, layerMods, layerOptions, withLayerMods } from "./layers.js";
import { execute } from "../runner/runner.js";

export default defineCommand({
    name: "fit" as never,
    description: "Fit float to bounds",
    options: {
        wid: option(z.string().optional(), {
            description: "Fit THIS window instead of the focused one",
            short: "w",
        }),
        target: option(z.enum(["monitor", "frame"]).default("monitor"), {
            description: "Rectangle to fit within:",
            short: "t",
        }),
        ...floatingOnlyOption,
        ...layerOptions,
    },
    // the executor tensor — the whole effectful body after the binding
    // (the float pre-layer, the fitting guard + fit) is the machine,
    // verbatim; the target is the subject axis
    handler: async ({ flags, positional }) => {
        const target = positional[0] === "frame" || positional[0] === "monitor"
            ? positional[0]
            : flags.target ?? "monitor";
        return execute({
            verb: "fit",
            subject: positional[0],
            subjects: { wid: flags.wid, target },
            switches: {},
            machine: async () => {
        if ((await autoFloatOrSkip(flags)) === "skip") return 0;
        const wid = flags.wid || (await attr("clients.focus.winid"));
        if (!wid) return 0; // no focused client: fail soft like the other helpers
        await withLayerMods(wid, layerMods(flags), async (w) => {
            // GUARD: fitting a TILED client is not valid without the
            // --to-float pre-layer write — the layout owns its
            // geometry. Throws (exit 1) on a tiled client bare.
            await requireFloating(w, "fit");
            await fitTo(w, target === "frame" ? "frame" : "root");
        });
        return 0;
            },
        });
    },
});
