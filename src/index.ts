#!/usr/bin/env bun

import { createCLI } from "@bunli/core";

import { name, version, description } from "../package.json" with { type: "json" };

import { COMMANDS, registerVerbSurface, VERB_TAILS, MODE_FLAGS } from "./verbs.js";
import { route } from "./registry/middleware.js";
import { findVerb, registryTakesValue } from "./registry/spec.js";
import { renderDescribe, renderDescribeAll } from "./registry/describe.js";
import { printFailedStep, printRawCalls, traceEnabled } from "./registry/report.js";
import { RunContext, withContext } from "./registry/trace.js";
import { REGISTRY } from "./registry/index.js";
import { commandTreeText } from "./lib/commandTree.js";
import { getTree } from "./lib/completions.js";

// the completion registry fills ONCE at boot, BEFORE anything reads it
// (the palette's verb list, --command-tree, completions --internal).
// The call site was lost in the verbs.ts carve — the palette opened
// with an empty dropdown until this returned.
registerVerbSurface();

const cli = await createCLI({
  name,
  version,
  description,
});

for (const command of COMMANDS) {
  cli.command(command);
}

// The root help surface is bunli's (the herbstutil simplicity, 2026-11:
// bunli's renderer IS width-aware — renderRootHelp pairs columns at
// ctx.terminal.width — so nothing is hand-printed here). Bare `herbctl`
// and bare `--help`/`help` all delegate to bunli's root help; `help
// <verb>` and `<verb> help` delegate to the verb's own --help.
const argv = process.argv.slice(2);
const decision = route(argv, new Set(COMMANDS.map((c) => c.name as string)), registryTakesValue(REGISTRY));
switch (decision.kind) {
  case "conflict":
    console.error("--help and --describe are mutually exclusive");
    process.exit(2);
  case "root-help":
    await cli.run(["--help"]);
    break;
  case "verb-help":
    await cli.run([decision.verb, "--help"]);
    break;
  case "command-tree":
    // the FULL verb/parameter structure — the declarative facts, printed:
    // usage tokens, tail parameters (with the blank semantics), flags and
    // their mode-scoped relations. No prompts, no execution.
    console.log(commandTreeText(getTree(), VERB_TAILS, MODE_FLAGS));
    process.exit(0);
  case "describe": {
    if (decision.verb === null) {
      console.log(renderDescribeAll(REGISTRY.items));
      process.exit(0);
    }
    const spec = findVerb(REGISTRY, decision.verb);
    if (spec === null) {
      console.error(`no describe for ${decision.verb} — the registry port is in progress`);
      process.exit(2);
    }
    console.log(renderDescribe(spec));
    process.exit(0);
  }
  case "run": {
    const a = decision.argv;
    if (a.length === 0) {
      // Bare `herbctl` prints the root help (restored pre-1.8.0
      // behavior; BACKLOG.md). The palette verb was removed — the WM
      // surfaces (once, launch) are invoked explicitly by their callers.
      await cli.run(["--help"]);
    } else if (a[0] === "help") {
      // `help <verb>` delegates to the verb's own --help
      await cli.run(a.length === 1 ? ["--help"] : [a[1]!, "--help"]);
    } else {
      // the COMPAT verbs print their DECLARED implementation steps
      // before the machine runs (both outcomes carry them on stdout);
      // the ported verbs report their EXECUTED trace from their own
      // adapters (jump — every port lands the exact reporting)
      const spec = a.length >= 1 ? findVerb(REGISTRY, a[0]!) : null;
      const compat = spec !== null && spec.ported !== true;
      const runCtx = new RunContext();
      const rawReport = (): void => {
        if (!traceEnabled() || !compat) return;
        printRawCalls(runCtx);
      };
      try {
        // bunli expects the FULL argv including the command name; we need to
        // prepend it from the routing decision which has the verb name
        // The routing decision's argv includes the verb name, which bunli needs for positional parsing
        await withContext(runCtx, () => cli.run([...a]));
      } catch (e) {
        rawReport();
        printFailedStep(undefined, e);
        throw e;
      }
      rawReport();
    }
    break;
  }
}
