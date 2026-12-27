// scripts/rigor-args-guards.ts — the argument-parser guards (R15, R16):
// 1) every z.boolean() option declares argumentKind ("flag") — the
//    bunli value-consumption crash class (bd94cbb, add.active);
// 2) every declared option is consumed OUTSIDE its options block —
//    flags.<name> or the VerbDecl binding (resolveLine) — the
//    declared-but-unread class (4b11bf9's flags.with);
// 3) no duplicate short flags within one verb.
// Run: bun scripts/rigor-args-guards.ts — exit 0 clean, exit 1 findings.
import { readdirSync, readFileSync, existsSync } from "fs";
import path from "path";

const srcDir = path.join(import.meta.dir, "..", "src", "commands");
const findings: string[] = [];

for (const f of readdirSync(srcDir).filter((x) => x.endsWith(".ts"))) {
    const src = readFileSync(path.join(srcDir, f), "utf8");

    // 1) boolean options must declare argumentKind
    for (const chunk of src.split("option(z.boolean").slice(1)) {
        const end = chunk.indexOf("}));");
        const decl = end < 0 ? chunk.slice(0, 500) : chunk.slice(0, end);
        if (!decl.includes("argumentKind")) findings.push(`${f}: boolean option without argumentKind ("flag") — ${decl.slice(0, 80).replace(/\s+/g, " ")}...`);
    }

    // 2) consumption check — only meaningful when no VerbDecl binding:
    //    if the handler is NOT resolveLine-bound, every declared
    //    option key must appear as flags.<key> outside the options block
    const bound = src.includes("resolveLine(");
    if (!bound) {
        const names: string[] = [];
        for (const line of src.split("\n")) {
            const m = line.match(/^\s+("?)([a-zA-Z-]+)\1:\s*option\(z\./);
            if (m) names.push(m[2]);
        }
        const body = src.slice(src.indexOf("handler:"));
        for (const n of names) {
            const outside = body.includes(`flags.${n}`) || body.includes(`flags["${n}"]`);
            if (!outside) findings.push(`${f}: option "${n}" declared but never read (flags.${n})`);
        }
    }

    // 3) duplicate shorts within the verb
    const shorts = [...src.matchAll(/short:\s*"([^"]+)"/g)].map((m) => m[1]);
    const seen = new Set<string>();
    for (const s of shorts) {
        if (seen.has(s)) findings.push(`${f}: duplicate short flag -${s}`);
        seen.add(s);
    }
}

if (findings.length) {
    for (const f of findings) console.log(`RIGOR-ARGS: ${f}`);
    process.exit(1);
}
console.log("args-guards: clean");
