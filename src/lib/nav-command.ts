// src/lib/nav-command.ts — the CLI verb factory shared by every
// src/commands/*.ts module: exit 1 when the underlying machine reports
// failure (run() returning false), 0 otherwise. The fail-soft contract
// ends here: a machine resolves false only when the whole keybind
// would have been a no-op.
//
// Lives apart from the chains so src/lib/chains.ts stays a pure
// herbstclient-chain module with no CLI-framework dependency.

import { defineCommand } from "@bunli/core";

import { execute } from "../runner/runner.js";

export function navCommand(name: string, description: string, run: () => Promise<boolean | void>) {
    return defineCommand({
        name: name as never,
        description,
        // the executor tensor — bare verb, the lib machine verbatim;
        // the fail-soft contract resolves here: run() false → exit 1
        // (the machine's exit code, the runner exits on it)
        handler: async () => {
            await execute({
                verb: name,
                machine: async () => (await run()) === false ? 1 : 0,
            });
        },
    });
}
