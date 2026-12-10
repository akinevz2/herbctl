// tests/registry/middleware.test.ts — the routing layer: ONE pure
// decision per argv (the R11/R12 guard). A flag token in the VALUE
// position of an option is never taken for the flag; --help and
// --describe together are a conflict.

import { describe, expect, test } from "bun:test";

import { compose, intercept, route } from "../../src/registry/middleware";

const VERBS = new Set(["jump", "open", "frame", "tag"]);

/** open's --extra takes a value; every flag of the other verbs does not */
const takesValue = (verb: string | null, flag: string) => verb === "open" && flag === "--extra";

describe("route — the flag-position rule (R11)", () => {
    test("a flag is recognised as the last token", () => {
        expect(route(["jump", "--describe"], VERBS, takesValue)).toEqual({ kind: "describe", verb: "jump" });
        expect(route(["jump", "--help"], VERBS, takesValue)).toEqual({ kind: "verb-help", verb: "jump" });
    });

    test("a flag is recognised after a non-flag token", () => {
        expect(route(["jump", "next", "--describe"], VERBS, takesValue)).toEqual({ kind: "describe", verb: "jump" });
        expect(route(["--describe", "jump"], VERBS, takesValue)).toEqual({ kind: "describe", verb: "jump" });
    });

    test("a flag name in an option's value position falls through to bunli", () => {
        // the failing sample for the OLD test (`argv.includes`): it
        // would have printed the command tree instead of running open.
        // The sample fails against the old predicate and passes here.
        expect(["open", "--extra", "--command-tree"].includes("--command-tree")).toBe(true);
        expect(route(["open", "--extra", "--command-tree"], VERBS, takesValue))
            .toEqual({ kind: "run", argv: ["open", "--extra", "--command-tree"] });
        expect(route(["open", "--extra", "--describe"], VERBS, takesValue).kind).toBe("run");
        expect(route(["open", "--extra", "--help"], VERBS, takesValue).kind).toBe("run");
    });

    test("a help flag after a boolean flag is left to bunli, never to describe", () => {
        // --free takes no value: the token after it is a flag again
        expect(route(["tag", "--free", "--help"], VERBS, takesValue)).toEqual({ kind: "verb-help", verb: "tag" });
        expect(route(["tag", "--free", "--describe"], VERBS, takesValue)).toEqual({ kind: "describe", verb: "tag" });
    });

    test("the command tree is matched only in flag position", () => {
        expect(route(["--command-tree"], VERBS, takesValue)).toEqual({ kind: "command-tree" });
        expect(route(["jump", "--command-tree"], VERBS, takesValue)).toEqual({ kind: "command-tree" });
    });
});

describe("route — the help surfaces", () => {
    test("bare, root --help, help <verb>, <verb> help", () => {
        expect(route([], VERBS, takesValue)).toEqual({ kind: "run", argv: [] });
        expect(route(["--help"], VERBS, takesValue)).toEqual({ kind: "root-help" });
        expect(route(["help"], VERBS, takesValue)).toEqual({ kind: "root-help" });
        expect(route(["help", "jump"], VERBS, takesValue)).toEqual({ kind: "verb-help", verb: "jump" });
        expect(route(["jump", "help"], VERBS, takesValue)).toEqual({ kind: "verb-help", verb: "jump" });
        expect(route(["jump", "south", "help"], VERBS, takesValue)).toEqual({ kind: "verb-help", verb: "jump" });
    });

    test("root --describe names no verb", () => {
        expect(route(["--describe"], VERBS, takesValue)).toEqual({ kind: "describe", verb: null });
    });

    test("a verb's argument named like another verb is not a verb", () => {
        expect(route(["find", "frame"], VERBS, takesValue)).toEqual({ kind: "run", argv: ["find", "frame"] });
    });
});

describe("route — --help and --describe are mutually exclusive", () => {
    test("both, in either order, at the root or under a verb", () => {
        for (const argv of [
            ["--help", "--describe"],
            ["--describe", "--help"],
            ["jump", "--help", "--describe"],
            ["jump", "--describe", "--help"],
            ["jump", "help", "--describe"],
        ]) {
            expect(route(argv, VERBS, takesValue)).toEqual({ kind: "conflict" });
        }
    });
});

describe("compose / intercept", () => {
    const trace: string[] = [];
    const tag = (name: string) => (next: (n: number) => Promise<number>) => async (n: number) => {
        trace.push(`${name}>`);
        const code = await next(n + 1);
        trace.push(`<${name}`);
        return code + 1;
    };

    test("the first middleware is the outermost; the order is nested", async () => {
        trace.length = 0;
        const handler = compose(tag("a"), tag("b"))(async (n) => n);
        expect(await handler(0)).toBe(4);
        expect(trace).toEqual(["a>", "b>", "<b", "<a"]);
    });

    test("an empty composition is the identity", async () => {
        const handler = compose<number>()(async (n) => n);
        expect(await handler(7)).toBe(7);
    });

    test("intercept runs next only when the first handler yields", async () => {
        const taken = intercept<number>(async () => 4)(async () => 9);
        const passed = intercept<number>(async () => null)(async () => 9);
        expect(await taken(0)).toBe(4);
        expect(await passed(0)).toBe(9);
    });
});
