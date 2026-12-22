// src/commands/synchronised.ts — the SCREEN-LOCKED COMMAND BATCH.
// verb: `herbctl synchronised <command...> [command...]` — each
// POSITIONAL is one full herbstclient command string ("add engage",
// "move default"); each runs under its OWN lock region: a hc lock
// prior, the command, a hc unlock postfactum — the region shape the
// dots scripts express as lock/unlock pairs, as ONE library call.
//
// The library is lib/lock.ts's synchronisedly(): the closure level
// owns the signal handling and the release failsafes (a locked screen
// may never outlive a region — even on command errors, signals or
// hard exit). A failed REGION COMMAND is reported and the batch
// continues; the exit code aggregates (0 all-ok, 1 any-failure).
//
//   herbctl synchronised "add mytag" "move mytag" "jump 0x12345"
//
// Strings split on whitespace into herbstclient tokens (the WM's own
// argv; no shell interpolation runs here — the tokens are passed
// verbatim, quoting is the caller's argument shape, not a shell).

import { defineCommand, option } from "@bunli/core";
import { z } from "zod";

import { hc } from "../lib/hc.js";
import { synchronisedly } from "../lib/lock.js";
import { execute } from "../runner/runner.js";

export default defineCommand({
    name: "synchronised" as never,
    description:
        "synchronised <command...> — run herbstclient commands under screen lock (lock prior, unlock postfactum, failsafed)",
    options: {
        continue_on_error: option(z.boolean().default(false), {
            description:
                "keep running the remaining strings after a failure (default: stop at the first failed region)",
            short: "c",
            argumentKind: "flag",
        }),
        quiet: option(z.boolean().default(false), {
            description: "suppress the per-region ok/fail report",
            short: "q",
            argumentKind: "flag",
        }),
    },
    handler: async ({ flags, positional }) => {
        const commands = (positional as string[]).filter(
            (token) => token !== undefined && token.trim() !== "",
        );
        if (commands.length === 0) {
            throw new Error(
                "Usage: herbctl synchronised [-c|-q] '<herbstclient command>' [command...]",
            );
        }
        return execute({
            verb: "synchronised",
            subjects: { commands: commands.join("␟") }, // unit separator joins the batch (verbatim, no shell)
            switches: {
                continue_on_error: flags.continue_on_error === true,
                quiet: flags.quiet === true,
            },
            machine: async () => {
                const failures: string[] = [];
                for (const command of commands) {
                    try {
                        // one region per string: lock prior, the command,
                        // unlock postfactum (even on the unwind) — the
                        // signal/exit failsafes ride on the library level
                        await synchronisedly(async () => {
                            if ((await hc(...command.split(/\s+/))) === null) {
                                throw new Error("herbstclient failed");
                            }
                        });
                        if (!flags.quiet) console.log(`ok: ${command}`);
                    } catch (error) {
                        failures.push(command);
                        if (!flags.quiet) {
                            console.log(`fail: ${command} (${(error as Error).message})`);
                        }
                        if (!flags.continue_on_error) break;
                    }
                }
                return failures.length > 0 ? 1 : 0;
            },
        });
    },
});
