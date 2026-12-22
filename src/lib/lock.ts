// src/lib/lock.ts — the SCREEN-LOCKED REGION: a closure runs under a
// herbstclient lock/unlock pair (the monitors_locked guard, the dots
// automation convention — see the rofi tag scripts and the autoload's
// `lock` entry). Every window move the verb expresses is invisible to
// the operator's bindings while the region holds.
//
// THE FAILSAFES (a locked screen may never outlive its region):
//   error unwind — the finally releases the lock on ANY failure
//   signals      — SIGINT/SIGTERM/SIGHUP release, then exit 128+n
//   hard exit    — the process-exit hook releases synchronously
//                  (async never survives `exit`)
//   failed lock  — a null hc (unreachable WM) does NOT abort: the
//                  closure still runs fail-soft, release is a no-op
//
// monitors_locked is a COUNTER in this hlwm build: nested regions
// compose (each synchronisedly pairs one lock with one unlock).

import { hc } from "./hc.js";

/** the held region's release handle (idempotent, one-shot) */
export interface LockGuard {
    unlock(): Promise<void>;
}

const EXIT_CODES: Record<string, number> = { SIGINT: 2, SIGTERM: 15, SIGHUP: 1 };

/** Synchronous unlock for the exit/signal failsafes: the awaited hc
 *  never survives a process `exit`. The same spawn env conventions as
 *  lib/hc.ts apply (DISPLAY default, no WAYLAND_DISPLAY). */
function syncUnlock(): void {
    const { WAYLAND_DISPLAY: _strip, ...env } = process.env;
    try {
        Bun.spawnSync(["herbstclient", "unlock"], {
            stdout: "ignore",
            stderr: "ignore",
            env: { ...env, DISPLAY: process.env.DISPLAY || "localhost:0.0" },
            timeout: 5000,
        });
    } catch {
        /* unreachable WM — nothing to release */
    }
}

/** Runs `fn` under lock → unlock. The closure's value is returned
 *  unchanged; errors PROPAGATE (the caller's fail-shape owns them),
 *  the lock still releases. The guard's `unlock` allows an early,
 *  idempotent release. */
export async function synchronisedly<T>(
    fn: (guard: LockGuard) => Promise<T>,
): Promise<T> {
    // `lock` may legitimately fail (headless probe) — the region still
    // runs; `held` gates every release path on the real guard state
    const held = (await hc("lock")) !== null;

    const signals: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];
    const onSignal = (signal: string) => {
        if (held) syncUnlock();
        process.exit(128 + (EXIT_CODES[signal] ?? 1));
    };
    const onExit = () => {
        if (held) syncUnlock();
    };
    const onUncaught = (error: unknown) => {
        if (held) syncUnlock();
        throw error; // rethrow — the runtime's fatal path owns the printout
    };

    const listeners: [string, NodeJS.SignalsListener][] = signals.map(
        (signal) => [signal, (signal) => onSignal(String(signal))],
    );
    if (held) {
        for (const [signal, listener] of listeners) process.on(signal, listener);
        process.on("exit", onExit);
        process.on("uncaughtException", onUncaught);
    }

    let released = false;
    const guard: LockGuard = Object.freeze({
        unlock: async () => {
            if (!held || released) return;
            released = true;
            await hc("unlock");
            for (const [signal, listener] of listeners) process.off(signal, listener);
            process.off("exit", onExit);
            process.off("uncaughtException", onUncaught);
        },
    });

    try {
        return await fn(guard);
    } finally {
        await guard.unlock().catch(syncUnlock);
    }
}
