// src/args/model.ts — the declarative spine (the C++14-flavored
// argument system). ONE source of truth: bunli schemas, route(), the
// prompt contract, describe/command-tree all derive from these
// declarations — the four ad-hoc tables (VERB_TAILS, MODE_FLAGS,
// VERB_OBJECTS, layerOptions) dissolve into derived views of it.
//
// THE SYSTEM, AS APPROVED:
//
//   argument  ← subclassed by  verb, subject
//   switch    ← subclassed by  optional
//
// C++14 idioms and their TypeScript dress:
//
//   named constructor idiom        → static readonly `of` factories
//   constexpr value semantics      → Object.freeze + readonly fields
//   enum class + tagged dispatch   → literal `kind` discriminants —
//                                    no instanceof, no runtime RTTI
//   std::enable_if                 → conditional types on the contract
//   static_assert                  → validation AT DECLARATION TIME:
//                                    the constructor is the assert — a
//                                    badly formed decl throws at module
//                                    load, never per call
//   variadic templates             → the subjects tuple, in grammar order
//
// THE INTERPRETATION POINTS (approved; the dial for future tuning):
//
//   1. A VALUED flag (--wid 0x…, --frame left) is a SUBJECT riding a
//      Switch — `via`. Switches stay boolean; the subject carries the
//      value. No third class.
//   2. A subject may bind BOTH ways: positional (when its `accepts`
//      predicate lets the token through) and via its switch. winid is
//      the working example: positional 0x… or --wid.
//   3. `accepts` is the shape disambiguator: `tag 0x1400007 main`
//      binds hex to winid, "main" falls through to label. Known edge:
//      a tag literally named "0xabc" binds to winid first — the
//      predicate is where that is tuned.
//   4. Switch vs Optional: a bare Switch's absence may be an error the
//      machine reports; an Optional declares its default and is always
//      legal.
//   5. Required subjects prompt (rofi → urgent terminal) and fail with
//      `argument <a> is required for <verb>` exit 2 — the ARGS
//      contract, keyed off Subject.required for EVERY verb.

/** the live object kinds — the picker sources (carried over from the
 *  VERB_OBJECTS table; verbs.ts re-exports for compatibility) */
export type ObjectKind = "tags" | "clients" | "find";

// ── positional grammar ──────────────────────────────────────────────

/** The base of everything that can stand in a position on the line. */
export abstract class Argument {
    protected constructor(
        readonly name: string,
        readonly description: string,
    ) {}
    abstract readonly kind: "verb" | "subject";
}

/** The action word. */
export class Verb extends Argument {
    readonly kind = "verb" as const;
    private constructor(name: string, description: string) {
        super(name, description);
    }
    static readonly of = (name: string, description: string): Verb =>
        Object.freeze(new Verb(name, description));
}

export interface SubjectOpts {
    /** the live object source — the picker feeds it; absent = literal */
    readonly source?: ObjectKind;
    /** omitted → prompt (rofi, then the urgent terminal); refused → exit 2 */
    readonly required?: boolean;
    /** the token predicate — the shape disambiguator (default: accept all) */
    readonly accepts?: (token: string) => boolean;
    /** a valued flag: the subject rides this switch (--wid, --frame) */
    readonly via?: Switch;
}

/** The noun the verb acts on — a screen-visible object or property. */
export class Subject extends Argument {
    readonly kind = "subject" as const;
    private constructor(
        name: string,
        description: string,
        readonly source?: ObjectKind,
        readonly required: boolean = false,
        readonly accepts?: (token: string) => boolean,
        readonly via?: Switch,
    ) {
        super(name, description);
    }
    static readonly of = (
        name: string,
        description: string,
        opts: SubjectOpts = {},
    ): Subject =>
        Object.freeze(new Subject(
            name, description,
            opts.source, opts.required ?? false, opts.accepts, opts.via,
        ));
}

// ── flag grammar ────────────────────────────────────────────────────

/** A switch: named on the line or not, carries no value of its own. */
export class Switch {
    /** the tagged dispatch: the Optional subclass narrows the literal */
    readonly kind: "switch" | "optional" = "switch";
    protected constructor(
        readonly flag: string,               // the literal "--force"
        readonly short: string | undefined,  // "-f" or undefined
        readonly description: string,
        /** the Optional subclass's default; a bare switch has none */
        readonly default_?: boolean,
    ) {}
    /** the tagged dispatch: does this token name me? (the short
     *  matches bare and dashed — the token form is "-w") */
    isNamed(token: string): boolean {
        if (token === this.flag) return true;
        if (this.short === undefined) return false;
        return token === this.short || token === `-${this.short}`;
    }
    static readonly of = (
        flag: string, short: string | undefined, description: string,
    ): Switch => Object.freeze(new Switch(flag, short, description));
}

/** The absence-tolerant switch — the DEFAULT is the class difference. */
export class Optional extends Switch {
    readonly kind = "optional" as const;
    private constructor(
        flag: string,
        short: string | undefined,
        description: string,
        default_ = false,
    ) {
        super(flag, short, description, default_);
    }
    static readonly of = (
        flag: string,
        short: string | undefined,
        description: string,
        default_ = false,
    ): Optional => Object.freeze(new Optional(flag, short, description, default_));
}

// ── the declaration: one verb = machine + grammar ───────────────────

/** What a machine receives: the resolved line. Prompted values are
 *  already filled in — the machine never prompts. */
export interface ResolvedLine {
    /** THE RUNNER + the argv unwraps (the machines' access route; the
     *  runner owns the parse) */
    readonly runner?: import("../runner/consumer.js").HcCallConsumer;
    readonly flag?: (name: string) => string | boolean | undefined;
    readonly positional?: (index: number) => string | undefined;
    readonly verb: string;
    readonly subjects: Readonly<Record<string, string | undefined>>;
    readonly switches: Readonly<Record<string, boolean>>;
}

import type { HcOutcome } from "../runner/consumer.js";

/** the machine effect: the exit code, OR the constructed HcOutcome —
 *  the Runner CONSUMES the outcome (the performed ok = the exit
 *  code, the failures recorded). */
export type Machine = (line: ResolvedLine) => Promise<number | HcOutcome>;

export class VerbDecl {
    private constructor(
        readonly verb: Verb,
        readonly subjects: readonly Subject[],
        readonly switches: readonly Switch[],
        readonly machine: Machine,
    ) {
        // the static_asserts — declaration-time, never per-call
        VerbDecl.assertWellFormed(verb, subjects, switches);
    }

    static readonly of = (
        verb: Verb,
        subjects: readonly Subject[],
        switches: readonly Switch[],
        machine: Machine,
    ): VerbDecl => new VerbDecl(verb, subjects, switches, machine);

    private static assertWellFormed(
        verb: Verb,
        subjects: readonly Subject[],
        switches: readonly Switch[],
    ): void {
        const flags = new Set<string>();
        for (const s of switches) {
            if (flags.has(s.flag)) {
                throw new Error(`${verb.name}: duplicate switch ${s.flag}`);
            }
            flags.add(s.flag);
        }
        for (const s of subjects) {
            if (s.via !== undefined && !flags.has(s.via.flag)) {
                throw new Error(
                    `${verb.name}: subject ${s.name} rides undeclared switch ${s.via.flag}`);
            }
        }
    }
}

// ── the derivations — one source of truth, no parallel tables ───────

/** route()'s verb set, derived. The palette dropdown, completions and
 *  --command-tree render in THIS array's order — the convenience
 *  order is the declaration order (hand-ordered, no sort). */
export function verbNames(grammar: readonly VerbDecl[]): Set<string> {
    return new Set(grammar.map((d) => d.verb.name));
}

/** the flags that consume the next token: a via-subject's switch. The
 *  routing layer's takesValue derives from the declarations — the
 *  hand VALUE_FLAGS table in registry/generate.ts becomes a compat
 *  seed for the generated specs, never the runtime answer. */
export function valueFlags(d: VerbDecl): readonly string[] {
    return d.subjects.flatMap((s) => (s.via ? [s.via.flag] : []));
}

/** bunli's option schemas, derived — the hand-written defineCommand
 *  option blocks stay LITERAL (bunli generate parses source text, so
 *  the command files keep their call) and a structure test pins each
 *  file's mirror against this derivation. A switch ridden by a
 *  via-subject derives a string option (the value), not a boolean. */
export function bunliOptions(
    d: VerbDecl,
): Record<string, {
    type: "boolean" | "string";
    short?: string;
    description: string;
    default?: boolean;
}> {
    const out: Record<string, {
        type: "boolean" | "string";
        short?: string;
        description: string;
        default?: boolean;
    }> = {};
    const ridden = new Set(
        d.subjects.flatMap((s) => (s.via ? [s.via.flag] : [])));
    for (const s of d.switches) {
        if (ridden.has(s.flag)) continue;      // the subject owns the slot
        out[s.flag.replace(/^--/, "")] = {
            type: "boolean",
            short: s.short,
            description: s.description,
            ...(s.kind === "optional" ? { default: s.default_ } : {}),
        };
    }
    for (const s of d.subjects) {
        if (s.via === undefined) continue;
        out[s.via.flag.replace(/^--/, "")] = {
            type: "string",
            short: s.via.short,
            description: `${s.name} — ${s.description}`,
        };
    }
    return out;
}

/** The mutable resolved line — the handler's prompting fills the
 *  missing subjects in before the machine runs. Structurally a
 *  ResolvedLine (the machine's input). */
export interface MutableLine {
    readonly verb: string;
    readonly subjects: Record<string, string | undefined>;
    readonly switches: Record<string, boolean>;
}

/** bunli may camelCase dash-prefixed option keys — accept both
 *  spellings (the layers.ts convention). */
function flagVal(
    flags: Readonly<Record<string, string | boolean | undefined>>,
    key: string,
): string | boolean | undefined {
    const camel = key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    return flags[key] ?? flags[camel];
}

/** The full resolution — bindings AND the required subjects still
 *  missing, one walk. The caller prompts the missing (its own wording
 *  per verb), fills them in, and runs the machine. */
export function resolveLine(
    d: VerbDecl,
    positional: readonly string[],
    flags: Readonly<Record<string, string | boolean | undefined>>,
): { line: MutableLine; missing: readonly Subject[] } {
    const subjects: Record<string, string | undefined> = {};
    const switches: Record<string, boolean> = {};
    for (const s of d.switches) {
        const key = s.flag.replace(/^--/, "");
        switches[key] = flagVal(flags, key) === true;
    }
    const missing: Subject[] = [];
    let at = 0;
    for (const s of d.subjects) {
        if (s.via !== undefined) {
            // flag-bound first; an unbound via-subject still accepts a
            // positional token (the dual binding — winid: --wid or 0x…)
            const key = s.via.flag.replace(/^--/, "");
            const v = flagVal(flags, key);
            if (typeof v === "string" && v !== "") {
                subjects[s.name] = v;
                continue;
            }
        }
        // the shape disambiguator: the token at the cursor binds iff the
        // subject's accepts() lets it through; a rejected token stays
        // put and falls through to the next declared subject — winid
        // yields "main" to label.
        const t = at < positional.length ? positional[at]! : undefined;
        if (t !== undefined && (s.accepts?.(t) ?? true)) {
            subjects[s.name] = t;
            at += 1;
            continue;
        }
        if (s.required) missing.push(s);
    }
    return { line: { verb: d.verb.name, subjects, switches }, missing };
}

/** The prompt-or-fail resolution — the missing subjects only (the
 *  thin view over resolveLine; the ARGS contract keyed off
 *  Subject.required). */
export function unresolved(
    d: VerbDecl,
    positional: readonly string[],
    flags: Readonly<Record<string, string | boolean | undefined>>,
): readonly Subject[] {
    return resolveLine(d, positional, flags).missing;
}

/** --describe, derived (the grammar's own line; the registry's
 *  sentence describe is the SPEC layer's rendering, unchanged). */
export function describe(d: VerbDecl): string {
    const lines = [d.verb.description];
    for (const s of d.subjects) {
        const via = s.via ? ` (via ${s.via.flag})` : "";
        const req = s.required ? " (required; prompted when omitted)" : "";
        lines.push(`  <${s.name}>${via}${req} — ${s.description}`);
    }
    for (const s of d.switches) {
        const dflt = s.kind === "optional" ? ` (default ${s.default_})` : "";
        lines.push(`  ${s.flag}${dflt} — ${s.description}`);
    }
    return lines.join("\n");
}
