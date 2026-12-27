// src/commands/deck.ts — the deck-family cycle as its OWN verb (the
// jump adapter keeps its mode tokens; this verb is the dedicated
// surface):
//
//   herbctl deck            cycle the layout algorithms (the deck rungs)
//   herbctl deck -r         the reverse deck (the dedeck rungs)
//
// THE ADDITION: a focused window that is FLOATING is un-floated into
// the tiling layer and the focused frame's layout is set to MAX
// immediately — the cycle only runs when the layout actually owns the
// window.
import { defineCommand, option } from "@bunli/core";
import { z } from "zod";

import { attrRaw, hc } from "../lib/hc.js";
import { execute, machineOf } from "../runner/runner.js";
import { outcome, hcs } from "../runner/consumer.js";
import { runVerb } from "../registry/spec.js";
import { RunContext, withContext } from "../registry/trace.js";
import { printFailedStep, printTrace, traceEnabled } from "../registry/report.js";
import jumpSpec from "../registry/verbs/jump.js";

export default defineCommand({
    name: "deck" as never,
    description: "deck [-r] — cycle the layout algorithms (the float detangles to tiling + max first)",
    options: {
        reverse: option(z.boolean().default(false), {
            description: "the reverse deck (the dedeck rungs)",
            short: "r",
            argumentKind: "flag",
        }),
    },
    handler: async ({ flags }) => {
        await execute({
            verb: "deck",
            subject: flags.reverse === true ? "--reverse" : undefined,
            switches: { reverse: flags.reverse === true },
            machine: async () => {
                // THE ADDITION: a floating focused window detangles to
                // the tiling layer and the frame goes max — the cycle
                // below runs only on a genuinely tiling layer.
                const ff = (await attrRaw("clients.focus.floating")) === "true";
                if (ff) {
                    // THE OUTCOME MACHINE: both steps CONSTRUCTED — the
                    // Runner performs the sequence (order preserved by
                    // the calls array, nothing eager).
                    return outcome([
                        hcs("attr", "clients.focus.floating", "off"),
                        hcs("attr", "tags.focus.tiling.focused_frame.algorithm", "max"),
                    ]);
                }
                // the cycle: the forward deck rungs, or the dedeck rungs on
                // -r. The MODE RIDE: runVerb resolves the step mode from
                // ctx.input.args FIRST-VALUE — a positional-only context
                // left modeName undefined, so jump's ROOT steps ran (a
                // silent rc=0 no-op — found live: the direct DECK_CHAIN
                // advanced the algorithm while `herbctl deck` returned 0
                // with an unchanged frame).
                const mode = flags.reverse === true ? "dedeck" : "deck";
                const ctx = new RunContext({
                    flags: {}, positional: [mode],
                    args: { [jumpSpec.args[0]?.name ?? "mode"]: mode },
                });
                try {
                    await withContext(ctx, () => runVerb(jumpSpec, ctx));
                } catch (e) {
                    if (traceEnabled()) {
                        printTrace(ctx);
                        printFailedStep(ctx.failed, e);
                    }
                    throw e;
                }
                if (traceEnabled()) printTrace(ctx);
                return 0;
            },
        });
    },
});
