// src/registry/middleware.ts — the routing layer bunli does not have.
//
// bunli offers no hook that runs before a command for every command,
// so index.ts used to decide `--command-tree` / `--help` by rewriting
// process.argv with string tests. That is replaced by two pure,
// functional pieces:
//
//   route(argv, verbs)   ONE decision for ONE argv — which surface was
//                        asked for (a value; nothing is read or written)
//   compose(middlewares) the handler pipeline: each middleware wraps
//                        the next handler (Kleisli composition)
//
// The rule for flag positions is data-driven: --help, -h, --describe,
// --command-tree and the word `help` count wherever they stand, UNLESS
// the token before them is a flag the verb declares as taking a value
// — then the token is that flag's value. An argv the rule cannot
// classify with certainty is left to bunli untouched.

export type Decision =
    | { kind: "root-help" }
    | { kind: "verb-help"; verb: string }
    | { kind: "describe"; verb: string | null }
    | { kind: "command-tree" }
    | { kind: "conflict" }
    | { kind: "run"; argv: readonly string[] }; // tail parameters only, excluding verb

const HELP = new Set(["--help", "-h"]);
const DESCRIBE = "--describe";
const TREE = "--command-tree";

/** is `tokens[j]` in flag position? (not the value of the flag before) */
function inFlagPosition(
    tokens: readonly string[],
    j: number,
    verb: string | null,
    takesValue: (verb: string | null, flag: string) => boolean,
): boolean {
    if (j === tokens.length - 1) return !isValueOf(tokens, j, verb, takesValue);
    return !isValueOf(tokens, j, verb, takesValue);
}
function isValueOf(
    tokens: readonly string[],
    j: number,
    verb: string | null,
    takesValue: (verb: string | null, flag: string) => boolean,
): boolean {
    const previous = tokens[j - 1];
    return previous !== undefined && previous.startsWith("-") && takesValue(verb, previous);
}

function has(
    tokens: readonly string[],
    names: ReadonlySet<string>,
    verb: string | null,
    takesValue: (verb: string | null, flag: string) => boolean,
): boolean {
    return tokens.some((t, j) => names.has(t) && inFlagPosition(tokens, j, verb, takesValue));
}

/** the first token naming a verb (the root flags may precede it) */
function verbAt(argv: readonly string[], verbs: ReadonlySet<string>): number {
    return argv.findIndex((t) => verbs.has(t));
}

/** PURE: which surface this argv asks for. `takesValue` says whether a
 *  flag of the verb consumes the next token; when it says yes, that
 *  token is the flag's VALUE and never a flag itself. */
export function route(
    argv: readonly string[],
    verbs: ReadonlySet<string>,
    takesValue: (verb: string | null, flag: string) => boolean = () => false,
): Decision {
    const at = verbAt(argv, verbs);
    const verb = at < 0 ? null : argv[at]!;
    const tail = argv.slice(at + 1);
    const head = at < 0 ? [] : argv.slice(0, at);
    const rootTakes = (v: string | null, f: string) => takesValue(v, f);
    const askedHelp = has(head, HELP, null, rootTakes) || has(tail, HELP, verb, rootTakes)
        || (head.length > 0 && head[head.length - 1] === "help")
        || has(tail, new Set(["help"]), verb, rootTakes);
    const askedDescribe = has(head, new Set([DESCRIBE]), null, rootTakes)
        || has(tail, new Set([DESCRIBE]), verb, rootTakes);
    if (askedHelp && askedDescribe) return { kind: "conflict" };
    if (askedDescribe) return { kind: "describe", verb };
    if (has(tail, new Set([TREE]), verb, rootTakes) || has(head, new Set([TREE]), null, rootTakes)) {
        return { kind: "command-tree" };
    }
    if (askedHelp) return verb === null ? { kind: "root-help" } : { kind: "verb-help", verb };
    // Return the full argv including the verb (bunli needs this to parse positional arguments correctly)
    // We use the original argv rather than reconstructing from verb/tail
    return { kind: "run", argv: argv };
}

// ── the handler pipeline ────────────────────────────────────────────

/** a handler ends with a process exit code */
export type Handler<T> = (input: T) => Promise<number>;

/** a middleware wraps the handler behind it and may call it or not */
export type Middleware<T> = (next: Handler<T>) => Handler<T>;

/** compose middlewares: the first is the outermost; `next` is the
 *  innermost handler. An empty list is the identity. */
export function compose<T>(...middlewares: readonly Middleware<T>[]): Middleware<T> {
    return (next) => middlewares.reduceRight<Handler<T>>((inner, m) => m(inner), next);
}

/** run `first`, and only when it yields (`null`) run `next` */
export function intercept<T>(
    first: (input: T) => Promise<number | null>,
): Middleware<T> {
    return (next) => async (input) => (await first(input)) ?? next(input);
}
