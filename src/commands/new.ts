// src/commands/new.ts — the ALLOCATE-AND-SWITCH verb. `new <object>`
// allocates a new object and brings focus to it; the focus-stays
// counterpart is `herbctl add` (allocate in the background).
//
// ARGUMENTS — declarative, the single source of truth (see ARGS below):
//   object   tail  required  what to allocate (a choice list)
//   name     tail  per-object (the tag name / the terminal command)
//
//   frame         split + cycle into the new frame (the migrated
//                 new-frame, lib/chains.ts newFrame)
//   terminal      a terminal spawns and TAKES focus on attach; the
//                 remote-attach session shape rides the flags below
//                 (--on/--urgent/--tiling — the once-rule: tag=<on> +
//                 focus=off + switchtag=off, the urgent hint raised
//                 post-attach, tiling instead of the auto-float)
//   notification  a dunst notification is allocated and raised (it
//                 never takes keyboard focus)
//   tag      an hlwm tag is created and entered — the name is
//                 REQUIRED: omitted, it is prompted for (themed rofi
//                 input, then the urgent terminal); the prompt refused,
//                 the command fails with
//                 `argument name is required for new tag` (exit 2)
import { defineCommand, option } from "@bunli/core";
import { z } from "zod";

import { newFrame } from "../lib/chains.js";
import { asOutcome } from "../runner/consumer.js";
import {
    ensureTag,
    allocateNotification,
    allocateTag,
    allocateTerminal,
} from "../lib/allocate.js";
import { type ArgSpec, resolveVerbArgs } from "../lib/args.js";
import { execute } from "../runner/runner.js";

const VERB = "new";

/** the object surface — the object argument is a choice list, the name
 *  is only meaningful for some objects (per-object specs below). */
const OBJECTS = ["frame", "terminal", "notification", "tag"] as const;

/** EXPORTED: the help surface (registry/surface.ts) renders the
 *  per-object subcommand help down the tail arguments from these
 *  declarations — the single source of truth stays here. */
export const OBJECT_SPECS: Record<string, readonly ArgSpec[]> = {
    frame: [],
    terminal: [
        { name: "command", description: "the command to run (default: a login shell)" },
    ],
    notification: [],
    tag: [
        { name: "name", description: "the tag name", required: true, promptTitle: "new tag name" },
    ],
};

export default defineCommand({
    name: "new" as never,
    description: "new <frame|terminal|notification|tag> — allocate and focus to the new object",
    // the TERMINAL-MODE flags — real now (they were advertised by the
    // tree and never honored: the documented-but-unparsed drift): --on
    // attaches the terminal REMOTELY on a tag, --urgent raises the
    // hint post-attach, --tiling tiles the urgent window (the
    // remote-attach session shape: tiling, not the auto-float), and
    // --directory is the terminal's -d
    options: {
        on: option(z.string().optional(), {
            description: "terminal: attach on a remote tag (focus-stealing prevented)",
            short: "o",
        }),
        urgent: option(z.boolean().default(false), {
            description: "terminal: raise the urgent hint post-attach (no focus steal)",
            short: "u",
            argumentKind: "flag",
        }),
        tiling: option(z.boolean().default(false), {
            description:
                "terminal: tiling on urgent — the urgent hint still marks the tag, but the window lands tiled (no floating-on-urgent)",
            argumentKind: "flag",
        }),
        directory: option(z.string().optional(), {
            description: "cd into <dir> first (the terminal's -d)",
            short: "d",
        }),
    },
    handler: async ({ flags, positional }) => {
        const [object, ...rest] = positional;
        const specs = OBJECT_SPECS[object ?? ""];
        if (!specs) {
            console.error(
                `Usage: herbctl new <${OBJECTS.join("|")}> [name]`
                + (object ? ` — unknown object '${object}'` : ""),
            );
            process.exit(2);
        }
        const args = await resolveVerbArgs(VERB, object, specs, rest);
        if (args === null) process.exit(2);
        // the binding is done (the resolved tail arguments); each object
        // constructs its executor tensor — the machine runs through the
        // Runner, whose run resolves the machine's exit code
        switch (object) {
        case "frame":
            await execute({
                verb: VERB,
                subject: "frame",
                machine: async () => {
                    const frameOutcome = await newFrame();
                    const ofr = asOutcome(frameOutcome);
                    if (ofr !== null) return ofr; // the dispatch consumes the outcome
                    return 0;
                },
            });
            break; // the fall-through fixed (the consumed-machine sweep regression)
        case "terminal": {
            const on = flags.on || undefined;
            await execute({
                verb: VERB,
                subject: "terminal",
                subjects: { command: args.command, on },
                switches: {
                    urgent: flags.urgent === true,
                    tiling: flags.tiling === true,
                },
                machine: async () => {
                    // remote attach: allocate the tag (a rule with
                    // tag=<missing> would place nowhere) BEFORE the
                    // spawn — the verb-owned precondition
                    if (on) {
                        const ok = await ensureTag(on);
                        if (!ok) return 1;
                    }
                    const pid = await allocateTerminal(true, args.command, {
                        on,
                        directory: flags.directory ?? process.env.HERBCTL_ORIG_CWD,
                        urgent: flags.urgent,
                        tiling: flags.tiling,
                    });
                    return pid === null ? 1 : 0;
                },
            });
        }
            break; // the fall-through fixed
        case "notification": {
            // notifications never take keyboard focus: new/add identical
            await execute({
                verb: VERB,
                subject: "notification",
                machine: async () => (await allocateNotification()) ? 0 : 1,
            });
            break; // the fall-through fixed
        }
        case "tag": {
            await execute({
                verb: VERB,
                subject: "tag",
                subjects: { name: args.name },
                machine: async () => (await allocateTag(true, args.name)) === null ? 1 : 0,
            });
            break; // the fall-through fixed
        }
        }
    },
});
