// src/commands/find.ts — `find [string]`: bare, the GLOBAL window
// selector (every window with its tag, minimized and floating states);
// with a needle, a tag resolves first, else the needle PRE-FILLS the
// selector's rofi filter — rofi's own matching selects the window
// (the machine is lib/find.ts).
import { defineCommand } from "@bunli/core";

import { findMachine } from "../lib/find.js";
import { execute, machineOf } from "../runner/runner.js";

export default defineCommand({
    name: "find" as never,
    description:
        "find [string] — bare: the global window selector; given a filter searches clients and tags for the given string",
    // the executor tensor — the needle is the subject axis, the
    // selector machine runs through the Runner
    handler: async ({ positional }) => {
        const needle = positional.join(" ").trim();
        return execute({
            verb: "find",
            subject: needle || undefined,
            subjects: { needle },
            machine: machineOf(() => findMachine(needle)),
        });
    },
});
