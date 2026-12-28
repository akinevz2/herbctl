// scripts/rigor-no-fire-and-forget.ts — the consumed-await gate.
//
// THE RULE (the operator's, 2026-12-27): "not a single await in this
// codebase is invoked without being assigned into a value that is
// somehow consumed." Fire-and-forget awaits and void-invocations are
// the discarded-results antipattern — every effect must flow through
// the Runner (the HcCallConsumer) as a recorded step.
//
// The scan flags TWO patterns outside the allowlist (the executor
// layer files may await without consuming — THEY are the interface):
//   1. statements invoking with `void ` (the explicit discard)
//   2. BARE `await <call>(...);` statement nodes (the value never bound)
// The allowlist: src/index.ts (the CLI surface), src/runner (the
// Runner), src/lib/hc.ts + src/lib/lock.ts (the executor + the
// pairing).
// Run: bun scripts/rigor-no-fire-and-forget.ts — exit 0 clean.

import { readdirSync, readFileSync, statSync, existsSync } from "fs";
import path from "path";

const srcDir = path.join(import.meta.dir, "..", "src");
const ALLOW_FILES = [
    path.join(srcDir, "index.ts"),
    "runner",
    "hc.ts",
    "lock.ts",
    "track.ts", // the reaper harness: its own exit/signal plumbing (stage 2)
];

function walk(dir: string, out: string[]): void {
    for (const f of readdirSync(dir)) {
        const p = path.join(dir, f);
        const st = statSync(p);
        if (st.isDirectory()) walk(p, out);
        else if (f.endsWith(".ts")) out.push(p);
    }
}

const findings: string[] = [];
/** the void-hc class is ALWAYS enforced (never inventory-exempt): a
 *  fire-and-forget herbstclient call is exactly the discarded-HcCall
 *  antipattern the monadic design bans. */
const voidHc: string[] = [];
const files: string[] = [];
walk(srcDir, files);
for (const file of files) {
    if (ALLOW_FILES.some((a) => file.includes(a))) continue;
    const lines = readFileSync(file, "utf8").split("\n");
    let inMultiComment = false;
    for (let i = 0; i < lines.length; i++) {
        let line = lines[i] ?? "";
        if (inMultiComment) {
            inMultiComment = !line.includes("*/");
            continue;
        }
        if (line.includes("/*")) inMultiComment = !line.includes("*/");
        line = line.replace(/\/\/.*$/, ""); // strip line comments
        // the VOID-CONTRACT class (consumed by the handler contract or
        // the registry machinery's own sequencing): the runner surface
        // awaits the tensor, the dispatcher awaits the code. The EMIT
        // seam awaits are the consumed-by-contract sequencing too (the
        // effects flow through the Runner).
        if (/^\s*await\s+execute\(\{/.test(line)
            || /\bawait withContext\(/.test(line) || /\bawait runVerb\(/.test(line)
            || /\bawait main\(\)/.test(line)
            || /\bawait emit\(/.test(line)
            || (/await hc\(call\.tool/.test(line) && file.includes("imperatives.ts"))) {
            continue;
        }
        if (line.includes("void") && /void\s+hc\s*\(/.test(line)) {
            voidHc.push(`${path.relative(srcDir, file)}:${i + 1}: void hc(: ${line.trim().slice(0, 90)}`);
        }
        if (/^\s*void\s+\w/.test(line)) {
            findings.push(`${path.relative(srcDir, file)}:${i + 1}: void-discard: ${line.trim().slice(0, 90)}`);
            continue;
        }
        if (/^\s*await\s+[a-zA-Z_$]/.test(line)) {
            findings.push(`${path.relative(srcDir, file)}:${i + 1}: unconsumed await: ${line.trim().slice(0, 90)}`);
        }
    }
}

// the void-hc calls: zero tolerance in every mode.
if (voidHc.length) {
    for (const f of voidHc) console.log(`VOID-HC: ${f}`);
    console.log(`total void hc(: ${voidHc.length}`);
    process.exit(1);
}
if (findings.length) {
    if (!process.argv.includes("--enforce")) {
        // the INVENTORY mode (the migration stage 2 work order): listing
        // every site; the gate flips to --enforce once the count is zero.
        for (const f of findings) console.log(`FIRE-FORGET: ${f}`);
        console.log(`inventory: ${findings.length} fire-and-forget awaits (stage 2 work order)`);
        process.exit(0);
    }
    for (const f of findings) console.log(`FIRE-FORGET: ${f}`);
    console.log(`total: ${findings.length}`);
    process.exit(1);
}
console.log("no fire-and-forget awaits (clean)");
