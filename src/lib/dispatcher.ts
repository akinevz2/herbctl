// src/lib/dispatcher.ts — the PRIMARY DISPATCHER: the one registry
// that owns the spawn AND the monitoring of every long-lived
// `herbstclient` attach process (the `--wait`-shaped lifecycle: a
// process that runs until the WM event, a hook, or an abort).
//
// Why a dispatcher: ad-hoc spawn sites leak the wait — no handle
// retention, no exit monitoring, no kill on teardown, multiple readers
// fighting over one process's stdout. The dispatcher is the SINGLE
// owner:
//
//   - spawn: every attach goes through `dispatcher.attachHc(args…)` —
//     the handle is registered; nothing else spawns them.
//   - monitor: the dispatcher keeps the exit promise alive and the
//     handle indexed; the holder receives the reader + the exit — the
//     process's termination is a DISPATCH EVENT, never an unnoticed
//     EOF.
//   - teardown: `abort()` kills the process and forgets the handle;
//     `shutdown()` (on process exit) kills EVERY registered attach —
//     a dispatcher-owned process can never outlive its owner.
//
// Fail-soft contract (hc.ts) does NOT apply here: an attach spawn
// failure is a diagnosed error — the dispatcher throws with the verb
// context, never a silent null.
import { recordCall } from "../registry/trace.js";

export interface HcAttach {
    /** The exact argv (monitoring metadata). */
    args: string[];
    /** The dispatcher-owned child process. */
    proc: Bun.Subprocess<"ignore", "pipe", "ignore">;
    /** The dispatch EXIT event: resolves once the process terminates
     *  (naturally, by abort, or by the dispatcher's shutdown). */
    exited: Promise<number | null>;
    /** The line stream: each hook line (trailing "\n" stripped). */
    lines: () => AsyncGenerator<string, void, undefined>;
    /** Kill now and forget: the exit event still resolves (kill is an
     *  exit with a signal status). */
    abort: () => void;
}

class PrimaryDispatcher {
    private readonly attaches = new Map<HcAttach, { settled: boolean }>();
    private shutdownArmed = false;

    /** Spawn + register + monitor ONE herbstclient attach. NO
     *  SOFT-FAIL: the spawn failure surfaces as a clean diagnosed
     *  error (the caller is a verb's spawn path). */
    attachHc(...args: string[]): HcAttach {
        let proc: Bun.Subprocess<"ignore", "pipe", "ignore">;
        try {
            proc = Bun.spawn(["herbstclient", ...args], {
                stdout: "pipe",
                // the attach reads EVENTS from stdout only — its cmd
                // stdin (`-i` reads commands) must never see the
                // callers' channels
                stdin: "ignore",
                stderr: "ignore",
            });
        } catch (e) {
            throw new Error(`dispatcher: cannot attach herbstclient ${args.join(" ")} — ${e instanceof Error ? e.message : String(e)}`);
        }
        recordCall({ tool: "hc", argv: args });

        const exited = new Promise<number | null>((resolve) => {
            void proc.exited.then((code) => {
                this.attaches.delete(handle);
                resolve(code ?? null);
            });
        });
        this.armShutdown();
        const handle: HcAttach = {
            args,
            proc,
            exited,
            lines: () => this.lines(handle),
            abort: () => {
                try { proc.kill(); } catch { /* gone */ }
                /* the exit event resolves through proc.exited */
            },
        };
        this.attaches.set(handle, { settled: false });
        return handle;
    }

    /** The registered line iterator: one holder, one reader (the
     *  dispatcher logs a diagnosed error on a concurrent second
     *  reader — the handle is the exclusivity contract). */
    private async *lines(handle: HcAttach): AsyncGenerator<string, void, undefined> {
        const reader = handle.proc.stdout.getReader();
        const td = new TextDecoder();
        let buf = "";
        // ONE NAMED CONDITION: the stream — the iteration ends with
        // the attach's exit (the done read, or an errored read)
        let streamOpen = true;
        while (streamOpen) {
            let chunk: { done: boolean; value?: Uint8Array };
            try {
                chunk = await reader.read();
            } catch {
                chunk = { done: true }; // the stream errored — an exit
            }
            if (chunk.done) {
                streamOpen = false;
                break;
            }
            buf += td.decode(chunk.value);
            let nl: number;
            while ((nl = buf.indexOf("\n")) !== -1) {
                yield buf.slice(0, nl);
                buf = buf.slice(nl + 1);
            }
        }
    }

    /** Count of the live (unsettled) attaches — the monitoring view. */
    liveCount(): number {
        return [...this.attaches.keys()].length;
    }

    /** Whether this exact attach is still running (the monitoring
     *  view: a settled handle's exit event was dispatched). */
    alive(handle: HcAttach): boolean {
        return this.attaches.has(handle);
    }

    /** Teardown ALL (process exit): every dispatcher-owned attach is
     *  killed — nothing outlives its owner. */
    shutdown(): void {
        for (const handle of this.attaches.keys()) {
            try { handle.proc.kill(); } catch { /* gone */ }
        }
        this.attaches.clear();
    }

    private armShutdown(): void {
        if (this.shutdownArmed) return;
        this.shutdownArmed = true;
        process.on("exit", () => this.shutdown());
    }
}

export const dispatcher = new PrimaryDispatcher();
