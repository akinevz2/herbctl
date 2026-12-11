// src/registry/draftsteps.ts — the PURE draft-to-steps machinery the
// generated spec files import (generate.ts is a script with side
// effects — the harvest — so the generated specs must never import it).

import { DRAFT_ROWS, type DraftRow } from "./drafts.js";
import type { Effect, Steps } from "./steps.js";
import type { Item } from "./steps.js";
import { hc, helper, hu, hctl, spawn, pure, type CallTemplate } from "./steps.js";

export interface HarvestCommand {
    name: string;
    description: string;
    tokens: string[];
    flags: string[];
    tail?: { name: string; required?: boolean; description: string };
}

const TOOLS: Record<string, (...argv: string[]) => CallTemplate> = { hc, hu, hctl, helper, spawn };

/** herbstclient subcommands the drafts name bare (an implicit hc) */
export const HLC_SUBCOMMANDS = new Set([
    "attr", "attrRaw", "get_attr", "set_attr", "use", "use_previous", "lock",
    "unlock", "chain", "jumpto", "jump", "close", "close_and_remove", "spawn",
    "rule", "cycle", "cycle_frame", "cycle_layout", "focus", "split", "shift",
    "remove", "bring", "raise", "tag_status", "compare", "and", "or",
    "pseudotile", "frame_focus", "echo",
]);

/** parse a draft calls cell into call templates; unparsable fragments
 *  come back as notes (the sentence then declares them) */
export function parseCalls(raw: string): { calls: CallTemplate[]; note?: string } {
    const notes: string[] = [];
    const calls: CallTemplate[] = [];
    const normalized = raw
        .replaceAll(/(hc|helper|spawn|hctl|hu)\s*\(/g, "$1 ")
        .replaceAll(/\),/g, ");")            // a call boundary, not argv
        .replaceAll(/[")`,]/g, " ");
    for (const segmentRaw of normalized.split(/;|\s\|\s/)) {
        let segment = segmentRaw.trim();
        if (segment === "" || /^none$/i.test(segment)) continue;
        // conditional prefixes ("if <cond>:") annotate the call
        const cond = segment.match(/^if\b[^:]*:\s*/i);
        const conditional = cond !== null;
        if (conditional) segment = segment.slice(cond[0].length).trim();
        const words = segment.split(/\s+/).filter(Boolean);
        const first = words[0]?.toLowerCase() ?? "";
        if (TOOLS[first] !== undefined) {
            calls.push(TOOLS[first]!(...words.slice(1)));
        } else if (HLC_SUBCOMMANDS.has(first)) {
            // the drafts often name herbstclient's argv bare
            // (["attr", "tags.focus.name"]) — an implicit hc
            calls.push({ tool: "hc", argv: words });
        } else {
            notes.push((conditional ? `if …: ${segment}` : segmentRaw.trim()));
        }
    }
    return { calls, note: notes.length > 0 ? `also (unparsed): ${notes.join("; ")}` : undefined };
}

/** the drafts rows for one verb+mode, grouped and joined */
export function draftFor(verbName: string, mode: string | null): { sentences: string; calls: string; prompts: string; presentIfRename?: string } | null {
    const match = (r: DraftRow) =>
        r.verb === verbName && (mode === null
            ? r.mode === "" || /^(bare|default)/i.test(r.mode)
            : normalize(r.mode) === normalize(mode));
    let rows = DRAFT_ROWS.filter(match);
    if (rows.length === 0 && mode === null) {
        // a verb with no modes: its draft rows carry the whole machine
        rows = DRAFT_ROWS.filter((r) => r.verb === verbName);
    }
    if (rows.length === 0) return null;
    // the operator's removal label wins: a removed row never generates
    rows = rows.filter((r) => !r.remove);
    if (rows.length === 0) return null;
    return {
        sentences: rows.map((r) => r.sentences).join(" "),
        calls: rows.map((r) => r.calls).filter((c) => c && !/^none$/i.test(c)).join("; "),
        prompts: rows.map((r) => r.prompts).filter((c) => c && !/^none/i.test(c)).join("; "),
        presentIfRename: rows.find((r) => r.presentIfRename)?.presentIfRename,
    };
}

export const normalize = (s: string) =>
    s.toLowerCase().replaceAll(/[`*]/g, "").replaceAll(/\(.*?\)/g, "").trim();

/** the generated steps' run: the compat adaptor owns the run until
 *  the verb's port lands — running a generated step directly is an
 *  error, never a silent no-op */
export function notPorted(name: string): Effect {
    return async () => {
        throw new Error(`not ported: ${name} — the compat adaptor owns the run`);
    };
}

/** one step per draft row (mode-level: one row; modeless verbs: one
 *  step per variant row — never a joined blob) */
export function stepsFor(verbName: string, modeName: string | null): Steps {
    const label = `${verbName}${modeName ? ` ${modeName}` : ""}`;
    const isMisc = (r: DraftRow) =>
        r.mode === "" || /^\*\*any|^bare mode|^default mode/i.test(r.mode.trim());
    let rows: DraftRow[] = modeName === null
        ? DRAFT_ROWS.filter((r) => r.verb === verbName && isMisc(r))
        : DRAFT_ROWS.filter((r) => r.verb === verbName && normalize(r.mode) === normalize(modeName));
    if (rows.length === 0 && modeName !== null) {
        rows = DRAFT_ROWS.filter((r) => r.verb === verbName && isMisc(r));
    }
    if (rows.length === 0 && modeName === null) {
        // a modeless verb: its draft rows carry the whole machine
        rows = DRAFT_ROWS.filter((r) => r.verb === verbName);
    }
    // the operator's removal label wins (the draftFor convention):
    // a removed row never generates
    rows = rows.filter((r) => !r.remove);
    if (rows.length === 0) {
        const sentence = `Runs the ${label} machine (no draft row yet — the port pending).`;
        return pure(sentence, "no draft row — the compat adaptor owns the run", notPorted(label));
    }
    const items: Array<Extract<Item, { kind: "step" }>> = [];
    for (const row of rows) {
        const { calls, note } = parseCalls(row.calls);
        const prompts = row.prompts && !/^none/i.test(row.prompts)
            ? ` Prompt: ${row.prompts}.` : "";
        const sentence = row.sentences + (note ? ` (${note})` : "") + prompts;
        if (calls.length === 0) {
                items.push({ kind: "step", sentence, calls: [], note: note ?? "no IPC call in the draft row — the compat adaptor owns the run", run: notPorted(label) });
            continue;
        }
        items.push({ kind: "step", sentence, calls, run: notPorted(label) });
    }
    return { items };
}
