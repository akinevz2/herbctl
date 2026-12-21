// tests/registry/surface.test.ts — the outcome layer: ONE decision →
// either a composed Help (down to subcommand level) or a constructed,
// validated Run. The routing/middleware shapes are pinned elsewhere;
// here the OUTCOME contracts are.

import { describe, expect, test } from "bun:test";

import { buildRun, outcomeText, subFrom, subSection, toOutcome, verbSection } from "../../src/registry/surface";
import { route } from "../../src/registry/middleware";
import { registryTakesValue } from "../../src/registry/spec";
import { REGISTRY } from "../../src/registry";
import { mempty } from "../../src/lib/help";

const takes = registryTakesValue(REGISTRY);
const verbs = new Set(["new", "add", "jump"]);
const opts = {
    meta: { cliName: "herbctl", version: "test", description: "t" },
    verbRows: [
        { name: "new", description: "new <frame|terminal|notification|tag>" },
        { name: "jump", description: "jump <south|forward|backward>" },
    ],
    commandDefs: new Map([
        ["new", { description: "new <frame|terminal|notification|tag>" }],
        ["jump", { description: "jump <south|forward|backward>" }],
    ]),
    verbs,
};

describe("buildRun — the command constructed BEFORE dispatch", () => {    test("a non-empty argv constructs and freezes", () => {
        const run = buildRun(["jump", "south"]);
        expect(run).toEqual({ argv: ["jump", "south"] });
        expect(Object.isFrozen(run?.argv)).toBe(true);
    });
    test("an EMPTY argv never dispatches (bare herbctl is a root help)", () => {
        expect(buildRun([])).toBeNull();
    });
});

describe("verbSection — the help prints DOWN TO SUBCOMMAND LEVEL", () => {
    test("new lists its object subcommands", () => {
        const text = outcomeText({ kind: "help", help: verbSection(opts.meta, "new", { description: "new <…>" }), path: ["new"], channel: "envelope" });
        expect(text).toContain("Usage: herbctl new [options]");
        expect(text).toContain("Subcommands:");
        for (const sub of ["frame", "terminal", "notification", "tag"]) {
            expect(text).toContain(sub);
        }
    });
    test("new terminal renders the tail arguments", () => {
        const text = outcomeText({ kind: "help", help: subSection(opts.meta, "new", "terminal"), path: ["new", "terminal"], channel: "plain" });
        expect(text).toContain("Usage: herbctl new terminal [command]");
        expect(text).toContain("command  the command to run (default: a login shell)");
    });
    test("an unknown sub renders nothing (the empty monoid value)", () => {
        expect(subSection(opts.meta, "new", "frame-not")).toEqual(mempty);
    });
});

describe("toOutcome — one decision, one outcome", () => {
    test("the bare run degenerates to the root help", () => {
        const outcome = toOutcome(route([], verbs, takes), [], opts);
        expect(outcome.kind).toBe("help");
        expect(outcome.channel).toBe("envelope");
        expect(outcome.path).toEqual([]);
    });
    test("verb help with a sub token is addressed to the sub", () => {
        const outcome = toOutcome(
            route(["--help", "new", "terminal"], verbs, takes),
            ["--help", "new", "terminal"],
            opts,
        );
        expect(outcome.kind).toBe("help");
        expect(outcome.path).toEqual(["new", "terminal"]);
        expect(outcomeText(outcome as never)).toContain("Usage: herbctl new terminal");
    });
    test("a run decision constructs the dispatch exactly", () => {
        const outcome = toOutcome(route(["jump", "south"], verbs, takes), ["jump", "south"], opts);
        expect(outcome).toEqual({ kind: "run", run: { argv: ["jump", "south"] } });
    });
    test("subFrom resolves the first known subcommand token", () => {
        expect(subFrom(["--help", "new", "terminal"], "new")).toBe("terminal");
        expect(subFrom(["--help", "new", "widget"], "new")).toBeNull();
        expect(subFrom(["--help", "jump"], "jump")).toBeNull();
    });
});
