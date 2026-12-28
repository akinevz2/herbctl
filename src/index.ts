#!/usr/bin/env bun

import { createCLI } from "@bunli/core";

import { name, version, description } from "../package.json" with { type: "json" };

import { COMMANDS, registerVerbSurface, } from "./verbs.js";
import { route } from "./registry/middleware.js";
import { findVerb, registryTakesValue } from "./registry/spec.js";
import { printFailedStep, printRawCalls, traceEnabled } from "./registry/report.js";
import { RunContext, withContext } from "./registry/trace.js";
import { herbctlConsumer } from "./runner/consumer.js";
import { REGISTRY } from "./registry/index.js";
import { printHelpOutcome, toOutcome } from "./registry/surface.js";

// the completion registry fills ONCE at boot, BEFORE anything reads it
// (the palette's verb list, the help surface's renderers, completions
// --internal). The call site was lost in the verbs.ts carve — the
// palette opened with an empty dropdown until this returned.
registerVerbSurface();

const cli = await createCLI({
  name,
  version,
  description,
});

for (const command of COMMANDS) {
  // the SINGLE bunli boundary: the registry hands out concrete command
  // records; cli.command expects the implementation type (its variance
  // is not nameable — hence the one-cast rule, documented on
  // verbs.ts's CommandRecord)
  cli.command(command as never);
}

// ── the surface layer: ONE decision, then HELP or RUN ────────────────
//
// The routing decision (registry/middleware.ts) is consumed by the
// outcome layer (registry/surface.ts): every help surface folds its
// Help sections (root ⊕ verb ⊕ sub — the help prints down to
// subcommand level), every run constructs its command BEFORE bunli is
// handed anything. index.ts owns no help text and no argv splicing.

const argv = process.argv.slice(2);
const verbSet = new Set(COMMANDS.map((c) => c.name));
const verbRows = COMMANDS.map((c) => ({
  name: c.name,
  description: c.description,
}));
const commandDefs = new Map(COMMANDS.map((c) => [
  c.name,
  {
    description: c.description,
    options: c.options,
  },
]));
const tookValue = registryTakesValue(REGISTRY);

const routed = route(argv, verbSet, tookValue);
if (routed.kind === "conflict") {
  console.error("--help and --describe are mutually exclusive");
  process.exit(2);
}

// `help <verb> [sub]` is the same ADDRESS as `--help <verb> [sub]`:
// re-routed, not hand-printed — one help path, one composition.
const addressed = routed.kind === "run" && argv[0] === "help" && argv.length > 1
  ? route(["--help", ...argv.slice(1)], verbSet, tookValue)
  : routed;

const outcome = toOutcome(addressed, argv, {
  meta: { cliName: name, version, description },
  verbRows,
  commandDefs,
});

switch (outcome.kind) {
  case "help": {
    printHelpOutcome(outcome, argv, { cliName: name, version });
    process.exit(0);
    break; // unreachable — the exit is the surface contract
  }
  case "run": {
    // the constructed command is dispatched UNTOUCHED: bunli expects the
    // full argv (verb included) — surface.ts built it, this is a pass-
    // through of a validated value. The effectful computation itself
    // belongs to the RUNNER (src/runner/runner.ts): every defineCommand
    // handler constructs its immutable executor tensor and passes it to
    // the runner — the machine run and the exit-code semantics live
    // there, this dispatcher keeps only the compat-verb reporting.
    const dispatch = outcome.run.argv;
    // the COMPAT verbs print their DECLARED implementation steps
    // before the machine runs (both outcomes carry them on stdout);
    // the ported verbs report their EXECUTED trace from their own
    // adapters (jump — every port lands the exact reporting)
    const spec = dispatch.length >= 1 ? findVerb(REGISTRY, dispatch[0]!) : null;
    const compat = spec !== null && spec.ported !== true;
    const runCtx = new RunContext({ flags: {}, positional: [], runner: herbctlConsumer });
    const rawReport = (): void => {
      if (!traceEnabled() || !compat) return;
      printRawCalls(runCtx);
    };
    try {
      const code = await withContext(runCtx, () => cli.run([...dispatch]));
      // the chain drained — the exit code rides the natural unwind
      // (no mid-chain hard exit: the finallys, the seed pairing and
      // the Runner's reports completed).
      if (typeof code === "number" && code !== 0) process.exitCode = code;
    } catch (e) {
      rawReport();
      printFailedStep(undefined, e);
      throw e;
    }
    rawReport();
    break;
  }
}
