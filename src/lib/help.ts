// src/lib/help.ts — the HELP MONOID. Every help surface composes as
// data, not as an ad-hoc console.log walk: a Help value is an
// ordering of text SECTIONS, the empty value is no sections, and
// appending is section concatenation. The monoid laws hold by
// construction (a list monoid over strings):
//
//   identity   — mempty ⊕ h = h ⊕ mempty = h
//   associativity — (a ⊕ b) ⊕ c = a ⊕ (b ⊕ c)
//
// Pure: strings in, strings out; nothing prints, nothing awaits. The
// producers (src/registry/surface.ts) build the sections; the caller
// renders once and writes once.

export interface Help {
    /** the sections in print order (each a trimmed multi-line block) */
    readonly sections: readonly string[];
}

/** the empty Help: no sections — rendering it writes nothing */
export const mempty: Help = Object.freeze({ sections: Object.freeze([]) });

/** hunit — the singleton: one section lifted into a Help */
export function hunit(text: string): Help {
    return Object.freeze({ sections: Object.freeze([text]) });
}

/** the monoid append: a's sections, then b's (order preserved) */
export function happend(a: Help, b: Help): Help {
    if (a.sections.length === 0) return b;
    if (b.sections.length === 0) return a;
    return Object.freeze({
        sections: Object.freeze([...a.sections, ...b.sections]),
    });
}

/** the n-ary fold of the append (left to right — the print order) */
export function hconcat(first: Help, next: Help, ...rest: Help[]): Help {
    return [next, ...rest].reduce(happend, first);
}

/** one render, once: the sections joined by a blank line, trailing
 *  newline included (the repo trailing-newline rule). */
export function renderHelp(help: Help, separator = "\n\n"): string {
    if (help.sections.length === 0) return "";
    return help.sections.join(separator) + "\n";
}
