// src/registry/trace.ts — the run context and the trace.
//
// Every IPC call herbctl makes is recorded here (lib/hc.ts reports its
// spawns), and every registry step declares the calls it is made of.
// While a step runs, the calls recorded since it began are matched
// against its declared call templates; a recorded call that matches
// none is a MISMATCH (the sentence does not describe what ran).
// Mismatches are collected, never thrown — a keybind may not break on
// a documentation fault; tests assert that there are none.

export type Tool = "hc" | "hu" | "hctl" | "helper" | "spawn";

import type { HcCallConsumer } from "../runner/consumer.js";

/** an invocation as issued: concrete argv */
export interface Call {
    tool: Tool;
    argv: string[];
}

/** a declared call: an argv token written `<name>` matches any ONE
 *  issued token; every other token must match literally */
export interface CallTemplate {
    tool: Tool;
    argv: string[];
}

export interface TraceEvent {
    /** the sentence of the step (or the branch condition) that ran */
    sentence: string;
    /** the calls issued while it ran, in order */
    calls: Call[];
}

export interface Mismatch {
    sentence: string;
    call: Call;
}

/** what the verb was invoked with (the parsed flags + positionals +
 *  the resolved tail arguments) */
export interface VerbInput {
    flags: Record<string, unknown>;
    positional: string[];
    args?: Record<string, string>;
    /** THE RUNNER (the hlwmlib HcCallConsumer): the perform surface —
     *  the constructed outcomes the steps return are consumed here. */
    runner?: HcCallConsumer;
}

export class RunContext {
    readonly trace: TraceEvent[] = [];
    readonly mismatches: Mismatch[] = [];
    /** EVERY issued call, framed or not (the compat verbs' raw
     *  sequence — their machines predate the steps) */
    readonly calls: Call[] = [];
    /** the step that threw (set by runSteps before it rethrows) */
    failed?: { sentence: string; error: string };
    /** values handed from one step to the next */
    readonly values: Record<string, unknown> = {};
    /** the calls issued since the current step began */
    private open: Call[] = [];
    private frame: { sentence: string; templates: readonly CallTemplate[] } | null = null;

    constructor(readonly input: VerbInput = { flags: {}, positional: [] }) {}

    /** called by the spawn layers for every IPC call */
    record(call: Call): void {
        this.calls.push(call);
        if (this.frame !== null) this.open.push(call);
    }

    begin(sentence: string, templates: readonly CallTemplate[]): void {
        this.frame = { sentence, templates };
        this.open = [];
    }

    end(): void {
        const frame = this.frame;
        if (frame === null) return;
        this.trace.push({ sentence: frame.sentence, calls: this.open });
        for (const call of this.open) {
            if (!frame.templates.some((t) => matches(call, t))) {
                this.mismatches.push({ sentence: frame.sentence, call });
            }
        }
        this.frame = null;
        this.open = [];
    }

    /** the sentences that ran, in order */
    sentences(): string[] {
        return this.trace.map((e) => e.sentence);
    }

    /** every call that ran within the frames, in order */
    framedCalls(): Call[] {
        return this.trace.flatMap((e) => e.calls);
    }
}

export function matches(call: Call, template: CallTemplate): boolean {
    if (call.tool !== template.tool || call.argv.length !== template.argv.length) return false;
    return template.argv.every((t, i) => t.startsWith("<") && t.endsWith(">") || t === call.argv[i]);
}

// ── the current context (the spawn layers report into it) ───────────

let current: RunContext | null = null;

/** run `fn` with `ctx` as the context IPC calls are reported to */
export async function withContext<T>(ctx: RunContext, fn: () => Promise<T>): Promise<T> {
    const previous = current;
    current = ctx;
    try {
        return await fn();
    } finally {
        current = previous;
    }
}

/** report an IPC call to the running context (no-op outside a run) */
export function recordCall(call: Call): void {
    current?.record(call);
}
