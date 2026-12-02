// src/commands/yank.ts — the yank/defer/slurp float session
// (the $Mod-x machine; reparented from `float yank`), plus the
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

export default defineCommand({
    name: "yank" as never,
    description: "yank the focused window to the float layer (the defer/slurp session); --send: drag it to the previous tag",
    options: {
        send: option(z.boolean().default(false), {
            description: "drag the focused window to the previously-used tag (the $ModShift-x machine)",
            argumentKind: "flag",
        }),
    },
    handler: async ({ flags }) => {
        if (flags.send) {
            await yankSend();
            return;
        }
        await floatYank();
    },
});
