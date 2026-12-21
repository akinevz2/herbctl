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
//   terminal      a terminal spawns and TAKES focus on attach
//   notification  a dunst notification is allocated and raised (it
//                 never takes keyboard focus)
//   tag      an hlwm tag is created and entered — the name is
//                 REQUIRED: omitted, it is prompted for (themed rofi
//                 input, then the urgent terminal); the prompt refused,
//                 the command fails with
//                 `argument name is required for new tag` (exit 2)
import { defineCommand } from "@bunli/core";

import { newFrame } from "../lib/chains.js";
import {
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
    handler: async ({ positional }) => {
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
            return execute({
                verb: VERB,
                subject: "frame",
                machine: async () => {
                    await newFrame();
                    return 0;
                },
            });
        case "terminal":
            return execute({
                verb: VERB,
                subject: "terminal",
                subjects: { command: args.command },
                machine: async () => {
                    await allocateTerminal(true, args.command);
                    return 0;
                },
            });
        case "notification": {
            // notifications never take keyboard focus: new/add identical
            return execute({
                verb: VERB,
                subject: "notification",
                machine: async () => (await allocateNotification()) ? 0 : 1,
            });
        }
        case "tag": {
            return execute({
                verb: VERB,
                subject: "tag",
                subjects: { name: args.name },
                machine: async () => (await allocateTag(true, args.name)) === null ? 1 : 0,
            });
        }
        }
    },
});

