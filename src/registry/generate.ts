// src/registry/generate.ts — the ACTUALISER: derives the registry specs
// from the running herbctl binary plus the draft rows, and writes what
// is missing. Run: bun src/registry/generate.ts
//
// Harvest (the meta-code source of truth — the whole point of
// --command-tree / --describe):
//   bun src/index.ts completions --internal   the verb/parameter facts
//                                             (name, description, tokens,
//                                             flags, tail, modeFlags)
//   src/registry/drafts.ts                    the draft sentences/calls
//                                             per verb+mode (+ the
//                                             operator's presentIfRename)
//
// Written:
//   src/registry/verbs/<verb>.spec.gen.ts  for every verb WITHOUT a
//                                          hand-authored spec file —
//                                          NEVER overwrites one (the
//                                          actualisable property:
//                                          hand refinements survive)
//   src/registry/index.gen.ts              the registry sum, in harvest
//                                          (convenience) order
//   tests/registry/golden/<verb>.describe.txt  when missing
//
// Generated specs are COARSE: one sentence per mode (from the drafts)
// with the draft's calls as templates; the run stays with the legacy
// bunli adapter (the compatibility adaptor). A verb graduates to a
// hand-authored spec when its port lands; the generator then skips it.

import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { verb, type Mode, type VerbSpec } from "./spec.js";
import { DRAFT_ROWS } from "./drafts.js";
import { registerVerbSurface } from "../verbs.js";
import { GRAMMAR } from "../args/grammar.js";
import { valueFlags } from "../args/model.js";
import { getTree } from "../lib/completions.js";
import { stepsFor, notPorted, draftFor, normalize, type HarvestCommand } from "./draftsteps.js";
import { step, pure, steps, type Steps } from "./steps.js";
import type { CallTemplate } from "./trace.js";
import { renderDescribe } from "./describe.js";

const ROOT = join(import.meta.dir, "..", "..");

/** the in-process harvest: the verb surface facts come from the same
 *  registry lib/completions fills (src/verbs.ts) — no subprocess, no
 *  dependency on a previously generated state */
export function harvest(): HarvestCommand[] {
    registerVerbSurface();
    const tree = getTree();
    return tree.commands.map((c) => ({
        name: c.name,
        description: c.description,
        tokens: c.tokens,
        flags: c.flags,
        tail: c.tail,
    }));
}
// flags that consume the next token (the routing layer asks). THE
// REWIRE: the declared verbs' rows DERIVE from the grammar (the
// via-subjects' switches); the hand rows that remain are the
// not-yet-declared verbs' facts.
const VALUE_FLAGS: Record<string, string[]> = {
    ...Object.fromEntries(GRAMMAR.map((d) => [d.verb.name, [...valueFlags(d)]])),
    open: ["--extra"],
    once: ["--class", "--instance", "--title", "--tag", "--cmd", "--floating", "--switchtag"],
    track: ["--sentry"],
    terminal: ["--tag", "--directory"],
    new: ["--on", "--directory"],
    add: ["--on", "--directory"],
    verify: ["--since"],
    completions: ["--prefix", "--words"],
    resize: ["--mode"],
};

export 
/** serialize a Steps value back into spec source (the steps are
 *  data: sentences, call templates and a notPorted run) */
function serializeSteps(s: Steps, name: string): string {
    if (s.items.length === 0) return "empty";
    const parts = s.items.map((item) => {
        if (item.kind === "branch") throw new Error("generated branches not supported yet");
        const calls = item.calls.length === 0
            ? ""
            : `, [${item.calls.map((c) => `${c.tool}(${c.argv.map((a) => JSON.stringify(a)).join(", ")})`).join(", ")}]`;
        const effect = `notPorted(${JSON.stringify(name)})`;
        return item.calls.length === 0
            ? `pure(${JSON.stringify(item.sentence)}, ${JSON.stringify(item.note ?? "no call")}, ${effect})`
            : `step(${JSON.stringify(item.sentence)}${calls}, ${effect})`;
    });
    return `steps(${parts.join(", ")})`;
}

/** the operator's removal/rename annotations, read straight from the
 *  drafts — the generator EXCLUDES fully-removed verbs and REPORTS the
 *  derived removal/rename plan */
export function verbRemoved(verbName: string): boolean {
    const rows = DRAFT_ROWS.filter((r) => r.verb === verbName);
    return rows.length > 0 && rows.every((r) => r.remove !== undefined);
}

export function removalReport(): string[] {
    const out: string[] = [];
    for (const r of DRAFT_ROWS) {
        if (r.remove === true) out.push(`remove: ${r.verb} ${r.mode}`);
        else if (typeof r.remove === "string") out.push(`remove (${r.remove}): ${r.verb} ${r.mode}`);
        if (r.presentIfRename) out.push(`rename: ${r.verb} ${r.mode} -> ${r.presentIfRename}`);
    }
    return out;
}

function specFor(h: HarvestCommand): VerbSpec {
    const modes: Mode[] = h.tokens.map((t) => {
        const d = draftFor(h.name, t);
        return {
            name: t,
            help: "",
            steps: stepsFor(h.name, t),
            presentIfRename: d?.presentIfRename,
        };
    });
    // the drafts' FLAG modes (--tiling, --cleanup, --words …) are modes
    // too — the harvested tokens only know the positional ones
    const seen = new Set(modes.map((m) => normalize(m.name)));
    for (const r of DRAFT_ROWS) {
        if (r.verb !== h.name || r.remove !== undefined) continue;
        const label = r.mode.trim();
        const bare = label.replaceAll(/[`*]/g, "");
        if (!bare.startsWith("--") || seen.has(normalize(label))) continue;
        seen.add(normalize(label));
        modes.push({
            name: label,
            help: "",
            steps: stepsFor(h.name, label),
            presentIfRename: r.presentIfRename,
        });
    }
    // the misc rows (**any flag**, bare mode, default mode) become the
    // verb-level steps when the verb has modes
    const misc = DRAFT_ROWS.some((r) => r.verb === h.name
        && r.remove === undefined
        && (r.mode === "" || /^\*\*any|^bare mode|^default mode/i.test(r.mode.trim())));
    const tail = h.tail;
    return verb({
        name: h.name,
        summary: h.description,
        modes,
        steps: modes.length === 0 || misc ? stepsFor(h.name, null) : undefined,
        args: tail ? [{ name: tail.name, description: tail.description, required: tail.required }] : [],
        valueFlags: VALUE_FLAGS[h.name] ?? [],
        command: null, // the legacy adapter is registered directly
    });
}

function specSource(spec: VerbSpec, verbName: string): string {
    const modeEntries = spec.modes.map((m) => {
        const stepsSrc = m.steps === undefined ? "undefined" : serializeSteps(m.steps, `${verbName} ${m.name}`);
        const rename = m.presentIfRename === undefined ? "" : `, presentIfRename: ${JSON.stringify(m.presentIfRename)}`;
        return `        { name: ${JSON.stringify(m.name)}, help: ${JSON.stringify(m.help)}, steps: ${stepsSrc}${rename} },\n`;
    }).join("");
    return `// src/registry/verbs/${spec.name}.spec.gen.ts — GENERATED by
// src/registry/generate.ts from the running binary's own declarative
// output (completions --internal) plus the draft rows. The generator
// NEVER overwrites a hand-authored spec file; edit
// src/registry/verbs/${spec.name}.ts to refine this verb, or the
// drafts it was derived from.

import { verb, type Mode, type VerbSpec } from "../spec.js";
import { notPorted } from "../draftsteps.js";
import { step, pure, steps, hc, hu, hctl, helper, spawn } from "../steps.js";

// the steps are data here; the run stays with the legacy adapter
// (src/commands/${spec.name}.ts) until the verb's port lands.
const modes: Mode[] = [
${modeEntries}];
${spec.steps !== undefined ? `const verbSteps = ${serializeSteps(spec.steps, verbName)};\n` : ""}
export const ${spec.name}Spec: VerbSpec = verb({
    name: ${JSON.stringify(spec.name)},
    summary: ${JSON.stringify(spec.summary)},
    modes,
    steps: ${spec.steps !== undefined ? "verbSteps" : "undefined"},
    args: ${JSON.stringify(spec.args, null, 4).replaceAll("\n", "\n    ")},
    valueFlags: ${JSON.stringify(spec.valueFlags)},
    command: null,
});
`;
}

// ── main ────────────────────────────────────────────────────────────

async function main(): Promise<void> {
const harvested = harvest();
const handAuthored = harvested
    .map((h) => h.name)
    .filter((n) => existsSync(join(ROOT, "src", "registry", "verbs", `${n}.ts`)));
const generated: string[] = [];
const registryEntries: string[] = [];

const removed = harvested.filter((h) => verbRemoved(h.name));
const kept = harvested.filter((h) => !verbRemoved(h.name));
for (const h of kept) {
    if (handAuthored.includes(h.name)) {
        registryEntries.push(`import { default as ${h.name}Spec } from "./verbs/${h.name}.js";`);
        continue;
    }
    const spec = specFor(h);
    const file = join(ROOT, "src", "registry", "verbs", `${h.name}.spec.gen.ts`);
    writeFileSync(file, specSource(spec, h.name));
    generated.push(h.name);
    registryEntries.push(`import { ${h.name}Spec } from "./verbs/${h.name}.spec.gen.js";`);
}

const order = kept.map((h) => `${h.name}Spec`).join(", ");
writeFileSync(
    join(ROOT, "src", "registry", "index.gen.ts"),
    `// src/registry/index.gen.ts — GENERATED by src/registry/generate.ts:
// the registry sum in the harvest (convenience) order. Regenerated on
// every actualise; hand edits go to the verb spec files.

import { registry, type Registry } from "./spec.js";
${registryEntries.join("\n")}

export const REGISTRY: Registry = registry(${order});
`,
);

// golden describe files for the verbs that lack one (rendered from
// the spec just written — the describe text IS the contract; a
// hand-authored verb's golden comes from ITS spec, never the draft)
const goldens: string[] = [];
for (const h of kept) {
    const path = join(ROOT, "tests", "registry", "golden", `${h.name}.describe.txt`);
    if (handAuthored.includes(h.name) && existsSync(path)) continue;
    if (handAuthored.includes(h.name)) {
        const mod = await import(`./verbs/${h.name}.js`);
        writeFileSync(path, renderDescribe(mod.default));
    } else {
        writeFileSync(path, renderDescribe(specFor(h)));
    }
    goldens.push(h.name);
}

console.log(`harvested ${harvested.length} verbs; hand-authored: ${handAuthored.join(", ") || "none"}; removed by review: ${removed.map((h) => h.name).join(", ") || "none"}`);
for (const line of removalReport()) console.log(`  ${line}`);
console.log(`generated specs: ${generated.length}${generated.length > 0 ? ` (${generated.join(", ")})` : ""}`);
console.log(`golden describe files written: ${goldens.length}${goldens.length > 0 ? ` (${goldens.join(", ")})` : ""}`);
}

await main();
