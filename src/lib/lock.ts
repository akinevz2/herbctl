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

import { tmpdir } from "node:os";
import { closeSync, openSync, rmSync, statSync } from "node:fs";
import { hc } from "./hc.js";

// ── the SINGLE-INSTANCE palette guard ──────────────────────────────
// PURGED from the verb layer (acquireLock retired): the only allowed
// lock entry is ensureLocked — the closure that returns the chained
// constructed effect, itself RETURNING the chained effect with the
// lock guard, with the conditional monadic branch protecting every
// stage from terminating without an unlock. Refusal (a live palette:
// key repeat / double-press must never stack two rofi windows) is an
// Outcome-guard, not a null return: the guarded effect never runs and
// the branch resolves via the caller's refusal closure.

/** the single-instance palette lock: an O_EXCL file, stale after 15 s
 *  (a killed process) and stolen. Returns the release handle or null
 *  (held by a live palette). */
export function acquirePaletteGuard(): { release(): void } | null {
    const path = `${tmpdir()}/herbctl-command.lock`;
    try {
        if (Date.now() - statSync(path).mtimeMs < 15_000) return null;
        rmSync(path);
    } catch {
        // no lock file (or it vanished between stat and rm) — create
    }
    try {
        const fd = openSync(path, "wx");
        return {
            release() {
                try {
                    rmSync(path);
                } catch {
                    // already gone
                }
                closeSync(fd);
            },
        };
    } catch {
        return null; // held by another palette
    }
}

/**
 * ensureLocked — THE ONLY lock entry. Wraps the palette guard and the
 * WM-lock region into one conditional monadic branch:
 *
 *   - the GUARD: when the palette is already up, the guarded effect
 *     never runs and the caller's `refuse()` resolves instead (the
 *     branch's refusal arm);
 *   - the REGION: the closure runs under the WM lock/unlock pair with
 *     every failsafe (synchronisedly's error unwind, the signals, the
 *     process-exit hook) — every stage is protected from terminating
 *     without an unlock;
 *   - the chained constructed effect flows out unchanged.
 */
export async function ensureLocked<T>(
    effect: (guard: { unlock(): Promise<void> }) => Promise<T>,
    refuse: () => T = () => {
        throw new Error("ensureLocked: the guarded branch ran unguarded");
    },
): Promise<T | null> {
    const guard = acquirePaletteGuard();
    if (guard === null) return refuse(); // the conditional branch: the
        // chain terminates INSIDE the monadic arm (never mid-lock)
    try {
        return await synchronisedly(effect);
    } finally {
        guard.release();
    }
}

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
