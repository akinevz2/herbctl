// src/registry/surface.ts — the EXTRACTED index.ts machinery: ONE
// outcome per Invocation, of exactly two kinds.
//
//   help — a composed Help value (the monoid in lib/help.ts): the
//          sections fold ROOT ⊕ VERB ⊕ SUBCOMMAND, so `--help new
//          terminal` prints the help DOWN TO SUBCOMMAND LEVEL, and
//          `--help new` prints the verb's subcommand list.
//   run  — the command CONSTRUCTED before dispatch: the argv bunli
//          receives, validated (the verb first, the tail intact, no
//          surface flags inside).
//
// The text comes from bunli's exported renderers (renderRootHelp /
// renderCommandHelp — pure, string-level): nothing prints here. The
// routing decision (registry/middleware.ts) is consumed; describe and
// the command tree fold into Help sections too — every printable
// surface is text data, written exactly once by the caller.

import { formatOutput, formatTwoColumnRows, renderCommandHelp, renderRootHelp } from "@bunli/core";

import { hconcat, hunit, mempty, renderHelp, type Help } from "../lib/help.js";

import { findVerb } from "./spec.js";
import { renderDescribe, renderDescribeAll } from "./describe.js";
import { REGISTRY } from "./index.js";
import { OBJECT_SPECS as NEW_SPECS } from "../commands/new.js";
import { OBJECT_SPECS as ADD_SPECS } from "../commands/add.js";
import { commandTreeText } from "../lib/commandTree.js";
import { getTree } from "../lib/completions.js";
import { MODE_FLAGS, VERB_TAILS } from "../verbs.js";
import type { Decision } from "./middleware.js";

// ── Run — the constructed command ───────────────────────────────────

/** the command to dispatch: bunli's FULL argv (the verb included), in
 *  one frozen value the dispatcher need not touch again. */
export interface Run {
    readonly argv: readonly string[];
}

/** construct the command BEFORE dispatch: the routing decision has
 *  already located the verb (or an empty argv — the bare invocation);
 *  everything else passes through unchanged so bunli's own unknown-
 *  command surfaces stay exact. An EMPTY argv is not a command: null
 *  (the caller falls back — bare `herbctl` is a root help). */
export function buildRun(
    argv: readonly string[],
): Run | null {
    if (argv.length === 0) return null;
    return Object.freeze({ argv: Object.freeze([...argv]) });
}

// ── Outcome — help OR run, one per invocation ────────────────────────

/** how the composed help is written: `envelope` (the JSON help
 *  envelope — bunli's usage surfaces, path-addressed) or `plain` (the
 *  legacy plain-text surfaces — describe, the command tree). */
export type HelpChannel = "envelope" | "plain";

export type Outcome =
    | {
        readonly kind: "help";
        readonly help: Help;
        /** the address the help was asked for (the envelope's path) */
        readonly path: readonly string[];
        readonly channel: HelpChannel;
    }
    | { readonly kind: "run"; readonly run: Run };

// ── the subcommand facts (the DEPTH of the help walk) ────────────────

interface SubArg {
    readonly name: string;
    readonly description: string;
    readonly required?: boolean;
}
interface Sub {
    readonly name: string;
    readonly help: string;
    readonly args: readonly SubArg[];
    readonly flags: readonly { flag: string; description: string }[];
}

/** the per-object tail declarations (the exported OBJECT_SPECS of the
 *  choice-list verbs — the single source of truth stays in the verb
 *  modules; other verbs have none) */
const OBJECT_SPECS_SOURCES: Record<string, Record<string, readonly SubArg[]>> = {
    new: NEW_SPECS as Record<string, readonly SubArg[]>,
    add: ADD_SPECS as Record<string, readonly SubArg[]>,
};

function textWidth(): number {
    return process.stdout.columns || 80;
}

/** the verb's subcommands, from the registry's modes plus the exported
 *  per-object declarations. Absent → [] (a flat verb: its help stays
 *  exactly as deep as the data declares). */
function subsOf(verb: string): readonly Sub[] {
    const spec = findVerb(REGISTRY, verb);
    if (spec === null) return [];
    const objectSpecs = OBJECT_SPECS_SOURCES[verb];
    const tail = VERB_TAILS[verb];
    return spec.modes.map((mode) => ({
        name: mode.name,
        help: mode.help || (tail ? `${tail.name}${tail.required ? " (required)" : ""}` : ""),
        args: objectSpecs?.[mode.name] ?? [],
        flags: MODE_FLAGS[verb]?.[mode.name] ?? [],
    }));
}

/** the terminal info the bunli renderers require (the width is what
 *  the two-column layout consumes; the remainder describe a plain,
 *  non-interactive context — help rendering is not interaction) */
const terminalInfo = (): {
    width: number; height: number; isInteractive: boolean;
    isCI: boolean; supportsColor: boolean; supportsMouse: boolean;
} => ({
    width: textWidth(),
    height: process.stdout.rows || 24,
    isInteractive: process.stdout.isTTY === true,
    isCI: false,
    supportsColor: false,
    supportsMouse: false,
});

const helpCtx = (meta: { cliName: string; version: string; description: string }) => ({
    ...meta,
    terminal: terminalInfo(),
});

// ── the section builders (each returns a Help — composable) ─────────

/** the ROOT section: bunli's root renderer over the registered verbs */
export function rootSection(
    meta: { cliName: string; version: string; description: string },
    verbRows: readonly { name: string; description: string }[],
): Help {
    return hunit(renderRootHelp(helpCtx(meta), verbRows as never));
}

/** the VERB section: bunli's command renderer, extended with the
 *  Subcommands block so a verb help prints DOWN TO SUBCOMMAND LEVEL
 *  (the sub names first, the args/flag detail a deeper ask resolves). */
export function verbSection(
    meta: { cliName: string; version: string; description: string },
    verb: string,
    def: { description: string; options?: unknown },
): Help {
    const subs = subsOf(verb);
    const rowText = (s: Sub): string =>
        s.help
        || (s.args.length > 0
            ? s.args.map((a) => `${a.name}: ${a.description}`).join("; ")
            : "");
    const withSubs = subs.length > 0
        ? { ...def, name: verb, commands: subs.map((s) => ({ name: s.name, description: rowText(s) })) }
        : { ...def, name: verb };
    return hunit(renderCommandHelp(helpCtx(meta), withSubs as never));
}

/** the SUB command section: the `verb sub` usage line, the mode's
 *  summary, the tail arguments and the mode-scoped flags. */
export function subSection(
    meta: { cliName: string; version: string; description: string },
    verb: string,
    sub: string,
): Help {
    const subs = subsOf(verb);
    const chosen = subs.find((s) => s.name === sub);
    if (chosen === undefined) return mempty;

    const argTokens = chosen.args.length > 0
        ? " " + chosen.args
            .map((a) => a.required ? `<${a.name}>` : `[${a.name}]`)
            .join(" ")
        : "";
    const flagTokens = chosen.flags.length > 0
        ? ` [${chosen.flags.map((f) => f.flag).join("] [")}]`
        : "";
    const lines: string[] = [`Usage: ${meta.cliName} ${verb} ${sub}${argTokens}${flagTokens}`];
    if (chosen.help) lines.push("", chosen.help);
    if (chosen.args.length > 0) {
        lines.push("", `Arguments (of ${verb} ${sub}):`);
        lines.push(...formatTwoColumnRows(
            chosen.args.map((a) => ({
                label: a.name,
                description: a.description + (a.required ? " (required; prompted when omitted)" : ""),
            })),
            textWidth(),
        ));
    }
    if (chosen.flags.length > 0) {
        lines.push("", `Flags (of ${verb} ${sub}):`);
        lines.push(...formatTwoColumnRows(
            chosen.flags.map((f) => ({ label: f.flag, description: f.description })),
            textWidth(),
        ));
    }
    return hunit(lines.join("\n"));
}

// ── the outcome builder: Decision → Outcome ─────────────────────────

/** the address tail: the tokens after the verb, minus any token that
 *  is the VALUE of a value-taking flag. The first token naming a known
 *  subcommand is the sub the help was asked down to. */
export function subFrom(argv: readonly string[], verb: string | null): string | null {
    if (verb === null) return null;
    const at = argv.indexOf(verb);
    if (at < 0) return null;
    const rest = argv.slice(at + 1).filter((tok) => !tok.startsWith("-"));
    const subs = subsOf(verb);
    const hit = rest.find((tok) => subs.some((s) => s.name === tok));
    return hit ?? null;
}

/** ONE decision → ONE outcome. The help kinds fold their sections
 *  (root ⊕ verb ⊕ sub, or the describe/tree text) and the run kind
 *  constructs its command; a construction failure degenerates to the
 *  root help — no invocation reaches the dispatcher unconstrained. */
export function toOutcome(
    decision: Decision,
    argv: readonly string[],
    opts: {
        meta: { cliName: string; version: string; description: string };
        verbRows: readonly { name: string; description: string }[];
        commandDefs: ReadonlyMap<string, { description: string; options?: unknown }>;
    },
): Outcome {
    switch (decision.kind) {
    // the exhaustion: index.ts resolves the conflict before the
    // outcome layer; the branch exists so the Decision union stays
    // exhaustive — the empty help renders nothing
    case "conflict":
        return { kind: "help", help: mempty, path: [], channel: "plain" };
    case "root-help":
        return { kind: "help", help: rootSection(opts.meta, opts.verbRows), path: [], channel: "envelope" };
    case "verb-help": {
        const sub = subFrom(argv, decision.verb);
        const verbDef = opts.commandDefs.get(decision.verb) ?? { description: "" };
        const help = sub === null
            ? verbSection(opts.meta, decision.verb, verbDef)
            : hconcat(verbSection(opts.meta, decision.verb, verbDef), subSection(opts.meta, decision.verb, sub));
        return {
            kind: "help",
            help,
            path: sub !== null ? [decision.verb, sub] : [decision.verb],
            channel: "envelope",
        };
    }
    case "describe": {
        const text = decision.verb === null
            ? renderDescribeAll(REGISTRY.items)
            : ((): string => {
                const spec = findVerb(REGISTRY, decision.verb);
                return spec === null ? "" : renderDescribe(spec);
            })();
        return { kind: "help", help: hunit(text), path: decision.verb ? [decision.verb] : [], channel: "plain" };
    }
    case "command-tree":
        return { kind: "help", help: hunit(commandTreeText(getTree(), VERB_TAILS, MODE_FLAGS)), path: [], channel: "plain" };
    case "run": {
        const run = buildRun(decision.argv);
        if (run === null) {
            return { kind: "help", help: rootSection(opts.meta, opts.verbRows), path: [], channel: "envelope" };
        }
        return { kind: "run", run };
    }
    }
}

/** one render of a help outcome: the monoid rendered once */
export function outcomeText(outcome: Extract<Outcome, { kind: "help" }>): string {
    return renderHelp(outcome.help);
}

// ── the write-out (bunli-compatible output formats) ─────────────────

/** bunli's own format resolution (src/output/policy.ts resolveFormat):
 *  an explicit --format flag wins; otherwise an agent (non-TTY) gets
 *  `json`, an interactive terminal gets `toon` (the plain text). */
function outputFormat(argv: readonly string[]): "json" | "yaml" | "md" | "toon" {
    for (let i = 0; i < argv.length; i++) {
        const tok = argv[i]!;
        const explicit = tok.startsWith("--format=")
            ? tok.slice("--format=".length)
            : tok === "--format" ? argv[i + 1] : undefined;
        if (explicit === "json" || explicit === "yaml" || explicit === "md" || explicit === "toon") {
            return explicit;
        }
    }
    return process.stdout.isTTY ? "toon" : "json";
}

/** write the help outcome exactly once: the `envelope` channel keeps
 *  bunli's usage surfaces (an explicit --format flag wins; an agent
 *  gets `json`, a terminal gets `toon` — the plain text); the `plain`
 *  channel (describe, the command tree) is the composed text raw, as
 *  those surfaces always were. */
export function printHelpOutcome(
    outcome: Extract<Outcome, { kind: "help" }>,
    argv: readonly string[],
    meta: { cliName: string; version: string },
): void {
    const text = outcomeText(outcome);
    if (outcome.channel === "plain") {
        process.stdout.write(text);
        return;
    }
    const fmt = outputFormat(argv);
    if (fmt === "toon") {
        process.stdout.write(text);
        return;
    }
    const envelope = {
        ok: true,
        data: {
            type: "help",
            cliName: meta.cliName,
            version: meta.version,
            path: [...outcome.path],
            text,
        },
    };
    process.stdout.write((formatOutput(envelope, fmt) || "") + "\n");
}
