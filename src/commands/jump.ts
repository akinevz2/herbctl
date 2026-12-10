// src/commands/jump.ts — the bunli ADAPTER for the registry's jump
// verb: the declaration (modes, args, steps) lives in
// src/registry/verbs/jump.ts; this file only translates it into a
// bunli command (bunli generate reads this directory statically, so
// the defineCommand call stays literal here).

import { defineCommand } from "@bunli/core";

import { runVerb } from "../registry/spec.js";
import { RunContext, withContext } from "../registry/trace.js";
import jumpSpec from "../registry/verbs/jump.js";
import { ARG_EXIT, resolveVerbArgs } from "../lib/args.js";
import { printFailedStep, printTrace, traceEnabled } from "../registry/report.js";

export default defineCommand({
    name: "jump" as never,
    // LITERAL: bunli generate parses this file's source text — it cannot
    // evaluate jumpSpec.summary. The structure test pins the mirror.
    description: "jump <south|forward|backward|deck|dedeck|prev|next>",
    handler: async ({ flags, positional }) => {
        const args = await resolveVerbArgs("jump", undefined, jumpSpec.args, positional);
        if (args === null) process.exit(ARG_EXIT);
        const ctx = new RunContext({ flags, positional, args });
        try {
            await withContext(ctx, () => runVerb(jumpSpec, ctx));
        } catch (e) {
            if (traceEnabled()) {
                printTrace(ctx);
                printFailedStep(ctx.failed, e);
            }
            throw e;
        }
        // the run report: the executed steps with their actual calls
        if (traceEnabled()) printTrace(ctx);
    },
});
