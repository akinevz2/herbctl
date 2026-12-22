// src/commands/track.ts — `herbctl track` — the blocking tracker verb:
//
//   herbctl track [--quiet] [wid]
//
// ONE subcommand (the old --sentry mode is UNIFIED away): the verb
// captures the CALLING TERMINAL's window (the focused client at spawn —
// the turn boundary, where focus is authoritative) unless a wid is
// given, claims the `clients.<wid>.my_tracker_pid` slot (a duplicate
// spawn SUPERSEDES the live predecessor — one tracker per window,
// ever), and tails the hlwm event stream, reporting every state change
// to stdout as JSON lines:
//   {"state":"healthy|drop|death|separation|minimized","wid":"0x…","ts":…}
//
// NOTIFICATION OWNERSHIP:
//   bare (no --quiet) — the verb OWNS the notification surface:
//     drop → jumpto back, separation → interrupt + bring,
//     minimized → restore, death → the PERSISTENT reopen notification
//     whose click respawns the session once (`herbctl terminal` in the
//     OPENCODE-reported directory). The verb LIVES until death or an
//     explicit signal — it is the coverage, not a turn-scoped shadow.
//   --quiet — REPORT ONLY: the consumer (the opencode plugin, over the
//     stdout pipe — memory, not the filesystem) owns the surface, and
//     the end-of-turn cancel applies: ONE byte on stdin (or the pipe's
//     EOF) exits the verb.
//
// Blocking: ends on the tracked window's death (after the death
// notification in notification-owning mode) or on SIGINT; in --quiet
// mode also on stdin EOF. NOTIFICATION SPAWNING is never a
// subcommand — it is internal to the verb.
import { defineCommand, option } from "@bunli/core";
import { z } from "zod";

import { track } from "../lib/track.js";

export default defineCommand({
    name: "track" as never,
    description:
        "track a window: stream state events (healthy|drop|minimized|separation|death); owns notifications unless --quiet",
    options: {
        quiet: option(z.boolean().default(false), {
            description:
                "report ONLY — the consumer (the opencode plugin) owns the notification surface (stdin EOF = the turn-end cancel)",
            short: "q",
            argumentKind: "flag",
        }),
    },
    handler: async ({ flags, positional }) => {
        const wid = positional[0];
        // THE EXIT: the release contract (slots + fifo) completes
        // inside track(); the runtime's parked notification readers
        // must never outlive it — a diagnosed, explicit process end
        let code = 0;
        try {
            await track({ quiet: flags.quiet === true, wid });
        } catch (e) {
            console.error(`herbctl: ${(e instanceof Error ? e.message : String(e))}`);
            code = 1;
        }
        await Bun.sleep(250);
        process.exit(code);
    },
});
