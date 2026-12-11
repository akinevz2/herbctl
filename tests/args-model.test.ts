// tests/args-model.test.ts — the declaration system's contract (the
// rewire's phase 1): the shape disambiguation, the prompt-or-fail
// missing set, the derived bunli options, and the declaration-time
// asserts (the static_asserts — a badly formed decl throws at module
// load, never per call).

import { describe, expect, test } from "bun:test";

import {
    bunliOptions,
    Optional,
    resolveLine,
    Subject,
    Switch,
    unresolved,
    Verb,
    VerbDecl,
    verbNames,
} from "../src/args/model.js";
import { GRAMMAR, tagDecl } from "../src/args/grammar.js";

describe("the declaration system's contract", () => {
    test("the shape disambiguator: hex binds winid, the name falls through to label", () => {
        const { line, missing } = resolveLine(tagDecl, ["0x1400007", "main"], {});
        expect(line.subjects.winid).toBe("0x1400007");
        expect(line.subjects.label).toBe("main");
        expect(missing).toEqual([]);
    });

    test("a name-only line yields the winid slot to the label", () => {
        const { line, missing } = resolveLine(tagDecl, ["main"], {});
        expect(line.subjects.winid).toBeUndefined();
        expect(line.subjects.label).toBe("main");
        expect(missing).toEqual([]);
    });

    test("an empty line: the label is the prompt-or-fail subject", () => {
        const { missing } = resolveLine(tagDecl, [], {});
        expect(missing).toEqual([tagDecl.subjects[1]]);
        expect(unresolved(tagDecl, [], {})).toEqual([tagDecl.subjects[1]]);
    });

    test("the --wid binding satisfies the winid subject", () => {
        const { line, missing } = resolveLine(tagDecl, [], { wid: "0x1400007" });
        expect(line.subjects.winid).toBe("0x1400007");
        expect(missing).toEqual([tagDecl.subjects[1]]);
    });

    test("a hex-only line still prompts for the label", () => {
        const { missing } = resolveLine(tagDecl, ["0x1400007"], {});
        expect(missing).toEqual([tagDecl.subjects[1]]);
    });

    test("the derived bunli options: the ridden switch is the string slot", () => {
        const opts = bunliOptions(tagDecl);
        expect(opts.wid).toEqual({
            type: "string",
            short: "w",
            description: expect.stringContaining("winid"),
        });
        // the positional label is NOT an option
        expect(opts.label).toBeUndefined();
    });

    test("verbNames derives the route()'s verb set from the grammar", () => {
        const names = verbNames(GRAMMAR);
        for (const v of ["find", "tag", "vanish", "remove", "tile", "focus"]) {
            expect(names.has(v), v).toBe(true);
        }
    });

    test("the declaration-time assert: a via-subject's switch must be declared", () => {
        const rogue = Subject.of("x", "rides nothing", {
            via: Switch.of("--rogue", undefined, "rogue"),
        });
        expect(() =>
            VerbDecl.of(Verb.of("rogue", "r"), [rogue], [], async () => 0),
        ).toThrow(/undeclared switch/);
    });

    test("the declaration-time assert: duplicate switches refuse", () => {
        expect(() =>
            VerbDecl.of(
                Verb.of("dupe", "d"),
                [],
                [Switch.of("--a", undefined, "a"), Switch.of("--a", undefined, "a2")],
                async () => 0,
            ),
        ).toThrow(/duplicate switch/);
    });

    test("the Optional default rides the class (the tagged dispatch)", () => {
        const plain = Switch.of("--plain", undefined, "p");
        const opt = Optional.of("--opt", "o", "the optional one", true);
        expect(plain.kind).toBe("switch");
        expect(opt.kind).toBe("optional");
        expect(opt.default_).toBe(true);
        expect(plain.default_).toBeUndefined();
        expect(opt.isNamed("-o")).toBe(true);
        expect(plain.isNamed("--plain")).toBe(true);
        expect(plain.isNamed("--nope")).toBe(false);
    });
});
