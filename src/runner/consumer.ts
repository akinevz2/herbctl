// src/runner/consumer.ts — the DEFAULT HcCallConsumer (the hlwmlib
// construct, structurally imported until the library is a dependency:
// the depot flattening carries the same shape across the packages).
// The Runner's perform surface: every effect the packages express
// flows through consume — no operation performs without it.

/** the HcLock discriminator (the region machinery's statement kind) */
const HC_LOCK = "hc/lock" as const;
const HC_UNLOCK = "hc/unlock" as const;
export interface HcLockStmt {
    readonly kind: typeof HC_LOCK | typeof HC_UNLOCK;
    readonly owner: number;
}
export interface HcCall {
    readonly tool: "herbstclient" | "herbstutil" | "herbctl";
    readonly args: string[];
}
export type HcStmt = HcCall | HcLockStmt;
export interface HcOutcome {
    readonly ok: boolean;
    readonly calls: readonly HcStmt[];
    readonly failures: readonly { index: number; reason: string }[];
    continueOnError?: boolean;
}
/** THE CONSUMER (the hlwmlib HcCallConsumer). Err: never — failures
 *  are data; the transport never throws out of the pairing. */
export interface HcCallConsumer {
    consume(outcome: HcOutcome): PromiseLike<HcOutcome>;
}

const isLock = (c: HcStmt): c is HcLockStmt =>
    (c as HcLockStmt).kind === HC_LOCK || (c as HcLockStmt).kind === HC_UNLOCK;

/** spawn one whitelisted tool asynchronously (the hc() shape with the
 *  tool parameterized — the region's transport). Err: never — the
 *  failure is the VALUE (the perform stage's reason). */
async function runTool(tool: HcCall["tool"], args: string[]): Promise<string | null> {
    const proc = Bun.spawn([tool === "herbstclient" || tool === "herbctl" || tool === "herbstutil" ? tool : "herbstclient", ...args], {
        stdout: "pipe",
        stderr: "pipe",
    });
    const code = await proc.exited;
    if (code !== 0) return `${tool} exited ${code}`;
    return null;
}

// ── the CONSTRUCTORS: the verbs build outcomes with these — the
// only effectful surface is the consumer's perform. ──────────────────
export const hcs = (...args: string[]): HcCall =>
    ({ tool: "herbstclient", args });
export const outcome = (calls: readonly HcCall[]): HcOutcome =>
    ({ ok: true, calls, failures: [] });
export const failOutcome = (reason: string): HcOutcome =>
    ({ ok: false, calls: [], failures: [{ index: 0, reason }] });
/** the monoid identity (nil) + the product (the fold): failures
 *  accumulate; ok is the conjunction — nothing dropped. */
export const nilOutcome: HcOutcome = { ok: true, calls: [], failures: [] };
export const concatOutcome = (
    composed: HcOutcome,
    done: HcOutcome,
): HcOutcome => ({
    ok: composed.ok && done.ok,
    calls: [...composed.calls, ...done.calls],
    failures: [...composed.failures, ...done.failures],
});

/** the outcome guard: is this machine result a constructed sequence?
 *  (the helper replacing the `as unknown as` coercions — the type
 *  surface stays honest.) */
export const isHcOutcome = (v: unknown): v is HcOutcome =>
    v !== null && typeof v === "object"
    && Array.isArray((v as { calls?: unknown }).calls)
    && typeof (v as { ok?: unknown }).ok === "boolean";

/** the read: a machine result as an outcome (or null when not one). */
export const asOutcome = (v: unknown): HcOutcome | null =>
    isHcOutcome(v) ? v : null;

/** the default consumer: walk the composed statements, perform them
 *  through the whitelist transport, and RETURN the performed outcome —
 *  the perform-stage failures accumulate into it (ok recomputed as the
 *  conjunction of the composed and performed results): the caller
 *  CONSUMES the effect's result (no logical holes — a failure is
 *  always a value someone reads). The perform surface stays
 *  never-throwing (Err: never — a thrown transport degrades into a
 *  recorded failure). */
export const herbctlConsumer: HcCallConsumer = Object.freeze({
    consume: async (outcome: HcOutcome): Promise<HcOutcome> => {
        const performed: { index: number; reason: string }[] = [];
        for (let i = 0; i < outcome.calls.length; i++) {
            const s = outcome.calls[i]!;
            if (isLock(s)) {
                const r = await (s.kind === HC_LOCK
                    ? (await import("../lib/hc.js")).hc("lock")
                    : (await import("../lib/hc.js")).hc("unlock"));
                if (r === null) performed.push({ index: i, reason: "the lock transport refused" });
                continue;
            }
            const r = await runTool(s.tool, s.args).catch((e: unknown): string | null =>
                `transport: ${e instanceof Error ? e.message : String(e)}`);
            if (r !== null) performed.push({ index: i, reason: r });
        }
        return {
            ok: outcome.ok && performed.length === 0,
            calls: outcome.calls,
            failures: [...outcome.failures.map((f) => ({ index: f.index, reason: f.reason })),
                ...performed],
            continueOnError: outcome.continueOnError,
        };
    },
});
