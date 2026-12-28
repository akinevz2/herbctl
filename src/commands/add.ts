// src/commands/add.ts — the ALLOCATE-IN-PLACE verb. `add <object>`
// allocates a new object with focus REMAINING on the current object.
// `add --active <object>` aliases to `herbctl new <object>` (the
// focus-come-here semantics), per the allocation contract.
//
// ARGUMENTS — declarative, the single source of truth (see ARGS below):
//   object   tail  required  what to allocate (a choice list)
//   name     tail  per-object (the tag name — REQUIRED for
//                  tag: omitted it is prompted for, then the fail
//                  shape — / the terminal command, optional)
//
//   frame         split; the focused client keeps focus
//   terminal      a terminal spawns (--no-distract unless --active;
//                 --on <tag> attaches it REMOTELY with
//                 focus-stealing prevented)
//   notification  a dunst notification is allocated (identical to new —
//                 notifications never take keyboard focus)
//   tag      an hlwm tag is created (entered only with --active)
import { defineCommand, option } from "@bunli/core";
import { z } from "zod";

import { newFrame } from "../lib/chains.js";
import {
    allocateNotification,
    allocateTag,
    allocateTerminal,
    ensureTag,
} from "../lib/allocate.js";
import { type ArgSpec, resolveVerbArgs } from "../lib/args.js";
import { hc } from "../lib/hc.js";
import { outcome, hcs, asOutcome, type HcCall } from "../runner/consumer.js";
import { execute } from "../runner/runner.js";

const VERB = "add";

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
        { name: "name", description: "the tag name", required: true, promptTitle: "tag name" },
    ],
};

export default defineCommand({
    name: "add" as never,
    description: "add <frame|terminal|notification|tag> — allocate, focus stays",
    options: {
        active: option(z.boolean().default(false), {
            description: "alias to `herbctl new <object>` (focus comes to the new object)",
            short: "a",
            argumentKind: "flag" as const,
        }),
        on: option(z.string().optional(), {
            description: "allocate on a remote tag (focus-stealing prevented)",
            short: "o",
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
                `Usage: herbctl add [--active] <${OBJECTS.join("|")}> [name]`
                + (object ? ` — unknown object '${object}'` : ""),
            );
            process.exit(2);
        }
        const args = await resolveVerbArgs(VERB, object, specs, rest);
        if (args === null) process.exit(2);
        const focus = !!flags.active;
        const on = flags.on || undefined;
        // the binding is done (the resolved tail arguments + the focus /
        // remote-tag switches); each object constructs its executor
        // tensor — the machine runs through the Runner, whose run
        // resolves the machine's exit code
        switch (object) {
        case "frame":
            await execute({
                verb: VERB,
                subject: "frame",
                switches: { active: focus },
                machine: async () => {
                    if (focus) {
                        const frameOutcome = await newFrame();
                        const ofr = asOutcome(frameOutcome);
                        if (ofr !== null) return ofr; // the dispatch consumes the outcome
                        return 0;
                    }
                    // hlwm's bare split keeps the focused client focused.
                    // THE OUTCOME MACHINE: the split is a CONSTRUCTED
                    // step — the Runner performs it (nothing invoked
                    // eagerly, nothing discarded).
                    return outcome([hcs("split", "auto")]);
                },
            });
            break; // the fall-through fixed
        case "terminal":
            await execute({
                verb: VERB,
                subject: "terminal",
                subjects: { name: args.command, on, directory: flags.directory },
                switches: { active: focus },
                machine: async () => {
                    if (on) await ensureTag(on);
                    await allocateTerminal(focus, args.command, {
                        on,
                        directory: flags.directory ?? process.env.HERBCTL_ORIG_CWD,
                    });
                    return 0;
                },
            });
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
                subjects: { name: args.name, on },
                switches: { active: focus },
                machine: async () => (await allocateTag(focus, args.name)) === null ? 1 : 0,
            });
        }
        }
    },
});
