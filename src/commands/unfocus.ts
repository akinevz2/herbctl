// src/commands/unfocus.ts — leave the float layer / create it (the
// $ModCtrl-z half machine; reparented from `float unfocus`).
import { defineCommand } from "@bunli/core";

import { floatUnfocus } from "../lib/float-unfocus.js";
import { execute, machineOf } from "../runner/runner.js";

export default defineCommand({
    name: "unfocus" as never,
    description: "leave the float layer / create the float session",
    // the executor tensor — the layer switch machine, verbatim
    handler: async () => {
        await execute({
            verb: "unfocus",
            machine: machineOf(() => floatUnfocus()),
        });
    },
});
