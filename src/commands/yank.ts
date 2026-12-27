// src/commands/yank.ts — the yank/defer/slurp float session
// (the $Mod-t machine; reparented from `float yank`), plus the
// $ModShift-x send override:
//
//   herbctl yank          the float-session register (floatYank)
//   herbctl yank --send   the previous-tag window drag (yankSend —
//                         use_previous + bring; the empty-source
//                         switcher fallback, the settle emptiness
//                         check, and the single-tag `herbctl open
//                         herbctl tag` create-a-tag handoff)
import { defineCommand, option } from "@bunli/core";
import { z } from "zod";

import { yankSend } from "../lib/chains.js";
import { floatYank } from "../lib/extracted.js";
import { execute, machineOf } from "../runner/runner.js";

export default defineCommand({
    name: "yank" as never,
    description: "yank the focused window to the float layer (the defer/slurp session); --send: drag it to the previous tag",
    options: {
        send: option(z.boolean().default(false), {
            description: "drag the focused window to the previously-used tag (the $ModShift-x machine)",
            argumentKind: "flag",
        }),
    },
    // the executor tensor — the send switch selects the machine (the
    // lib machines, verbatim); the selected variant is the subject axis
    handler: async ({ flags }) => {
        await execute({
            verb: "yank",
            subject: flags.send === true ? "--send" : undefined,
            switches: { send: flags.send === true },
            machine: machineOf(flags.send === true ? yankSend : floatYank),
        });
    },
});
