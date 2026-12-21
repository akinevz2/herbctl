// tests/help.test.ts — the HELP MONOID: the laws hold by construction,
// but they are pinned (the R11-style guard: a refactor that breaks
// identity or associativity cannot pass).

import { describe, expect, test } from "bun:test";

import { happend, hconcat, hunit, mempty, renderHelp } from "../src/lib/help";

const a = hunit("A\nA2");
const b = hunit("B");
const c = hunit("C\nC2");

describe("the Help monoid", () => {
    test("identity: mempty on either side is the unchanged value", () => {
        expect(happend(mempty, b)).toEqual(b);
        expect(happend(b, mempty)).toEqual(b);
    });

    test("associativity: (a ⊕ b) ⊕ c = a ⊕ (b ⊕ c)", () => {
        expect(happend(happend(a, b), c)).toEqual(happend(a, happend(b, c)));
    });

    test("hconcat folds left to right — the print order", () => {
        expect(hconcat(a, b, c)).toEqual(happend(happend(a, b), c));
        expect(hconcat(mempty, mempty)).toEqual(mempty);
    });

    test("render: sections joined by a blank line, one trailing newline", () => {
        expect(renderHelp(hconcat(a, b))).toBe("A\nA2\n\nB\n");
        expect(renderHelp(mempty)).toBe("");
    });
});
