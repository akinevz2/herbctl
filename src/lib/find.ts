// src/lib/find.ts — the `find` machine: bare, the GLOBAL WINDOW
// SELECTOR; with a needle, the needle resolves to a TAG first, else
// it PRE-FILLS the selector's rofi filter.
//
//   herbctl find              the global window selector
//   herbctl find <string>
//
// BARE: every managed window, one rofi entry apiece, carrying the
// four facts that matter for choosing:
//   [title] · [tag] · minimized? · floating?
// (the title leads so typing filters on it). Enter focuses the
// selected window (jumpto — carries the tag switch), scroll
// up/down focuses the PREVIOUS/NEXT window in the list and reopens
// the selector on it, Escape closes.
//
// WITH A NEEDLE:
//   1. a tag named <string> exists → `use` it (one herbstclient call —
//      the failure IS the miss, the fail-soft contract).
//   2. otherwise the FULL entry list opens with the needle as the
//      rofi filter (pre-typed): rofi's own matching selects the
//      window — no pre-filtering here, the input is a FILTER, never
//      a row one would have to type out.
//
// The rofi loop relies on the scroll bindings being CUSTOM exits
// (-kb-custom-1/2 = ScrollUp/ScrollDown, the default ml-* scroll
// navigation cleared): scroll no longer moves the selection, it EXITS
// — the loop focuses idx±1 itself (wraparound) and reopens with
// -selected-row on it. Every reopen re-filters with the original
// needle, so the search context never drifts.

import { listTags } from "./allocate.js";
import { asBool, attrValue, hc, listClients } from "./hc.js";
import { rofiMenu } from "./rofi.js";

/** Usage line, thrown by the verb (the collapsed-verb convention). */
export const USAGE = "Usage: herbctl find [string]";

/** One selector entry: the window's four facts, and what rofi shows. */
export interface FindEntry {
    /** The hlwm window id ("0x…"). */
    wid: string;
    /** The client title. */
    title: string;
    /** The tag the window lives on. */
    tag: string;
    /** Minimized (hidden) state. */
    min: boolean;
    /** Floating state. */
    floating: boolean;
}

/** The rofi line: title leads (the filter target), then tag, then the
 *  state markers — the four facts of the selector contract. */
export function entryText(e: FindEntry): string {
    const states = [
        e.tag,
        ...(e.min ? ["minimized"] : []),
        ...(e.floating ? ["floating"] : []),
    ];
    return [e.title, ...states].join(" · ");
}

/** Read one window's four facts; null when it vanished mid-scan. */
async function windowFacts(wid: string): Promise<FindEntry | null> {
    const [title, tag, min, floating] = await Promise.all([
        attrValue<string>(`clients.${wid}.title`),
        attrValue<string>(`clients.${wid}.tag`),
        attrValue<string>(`clients.${wid}.minimized`),
        attrValue<string>(`clients.${wid}.floating`),
    ]);
    if (title === null) return null;
    return {
        wid,
        title,
        tag: tag ?? "?",
        min: asBool(min),
        floating: asBool(floating),
    };
}

/** Every managed window's facts, in the ERGONOMIC order: grouped by
 *  the TAG (the tag index order — work before term, not the attr tree
 *  scramble), the windows within a tag in their WM order (the stable
 *  sort preserves the attr-tree order inside a tag). */
export async function allEntries(): Promise<FindEntry[]> {
    const entries: FindEntry[] = [];
    for (const wid of await listClients()) {
        const e = await windowFacts(wid);
        if (e !== null) entries.push(e);
    }
    const tagOrder = new Map((await listTags()).map((n, i) => [n, i]));
    const Unknown = Number.MAX_SAFE_INTEGER;
    entries.sort((a, b) => (tagOrder.get(a.tag) ?? Unknown) - (tagOrder.get(b.tag) ?? Unknown));
    return entries;
}

/** Resolve a rofi selection back to its wid: an exact match against
 *  the RENDERED entry lines (the same rendering the menu showed —
 *  wid-suffixed when titles collide). Null when the selection is
 *  typed text with no exact entry (refusal — the loop just closes;
 *  the search string is the interface, not free text). */
export function selectionWid(
    selection: string,
    entries: FindEntry[],
): string | null {
    const idx = entryLines(entries).indexOf(selection);
    return idx === -1 ? null : entries[idx].wid;
}

/** Duplicate titles are wid-suffixed so every entry resolves
 *  uniquely; singles stay clean. */
export function entryLines(entries: FindEntry[]): string[] {
    const seen = new Map<string, number>(); // title → occurrence count
    for (const e of entries) seen.set(e.title, (seen.get(e.title) ?? 0) + 1);
    return entries.map((e) => {
        const text = entryText(e);
        return (seen.get(e.title) ?? 0) > 1 ? `${text} (${e.wid})` : text;
    });
}

/** `jumpto` — focus a window, carrying the tag switch. Fail-soft. */
async function jumpto(wid: string): Promise<void> {
    await hc("jumpto", wid);
}

/** The switcher loop (scroll-preview navigation) over pre-built
 *  entries; `filter` pre-types the needle (empty for the bare
 *  selector); `initial` preselects the focused client's entry. The
 *  CREATE RULE: submitting the EMPTY selection with a non-empty filter
 *  creates and focuses the filter text as a new tag (a needle that
 *  matched no window and named no tag is a tag intent). */
async function selectorLoop(
    entries: FindEntry[],
    filter: string,
    initial = 0,
): Promise<void> {
    const texts = entryLines(entries);
    let idx = Math.min(initial, Math.max(texts.length - 1, 0));
    for (;;) {
        const { rc, selection } = await rofiMenu({
            prompt: "find",
            entries: texts,
            filter,
            selectedRow: idx,
            scroll: "exit",
        });
        if (rc === 0) {
            // Return: focus the selected window; the empty selection
            // over a non-empty filter CREATES the tag (see above).
            if (selection === "") {
                if (filter !== "") await createTag(filter);
                return;
            }
            const wid = selectionWid(selection, entries);
            if (wid !== null) await jumpto(wid);
            return;
        }
        if (rc === 10 || rc === 11) {
            // Scroll: focus the neighbor (wraparound), reopen on it.
            idx = (idx + (rc === 10 ? -1 : 1) + entries.length)
                % entries.length;
            await jumpto(entries[idx].wid);
            continue;
        }
        return; // Escape / spawn failure / anything else: done
    }
}

/** create the tag and focus it (the create rule's executor); the
 *  failure (an invalid name) stays quiet — fail-soft. */
async function createTag(name: string): Promise<void> {
    if ((await hc("add", name)) === null) return;
    await hc("use", name);
}

/** the selector's initial index: the FOCUSED client's entry, or the
 *  focused TAG's index in the tags fallback (no clients at all). */
async function focusedPreselection(entries: FindEntry[]): Promise<number> {
    const focused = await attrValue<string>("clients.focus.winid");
    if (focused === null) return 0;
    const idx = entries.findIndex((e) => e.wid === focused);
    return idx === -1 ? 0 : idx;
}

/** no windows managed: the TAGS selector — the focused tag
 *  preselected; a selection enters it; the empty selection over a
 *  filter creates the tag (the same create rule). */
async function tagsLoop(filter: string): Promise<void> {
    const tags = await listTags();
    if (tags.length === 0) return;
    const focused = await attrValue<string>("tags.focus.name");
    let idx = Math.max(tags.indexOf(focused ?? ""), 0);
    for (;;) {
        const { rc, selection } = await rofiMenu({
            prompt: "find (no windows)",
            entries: tags,
            filter,
            selectedRow: idx,
            scroll: "exit",
        });
        if (rc === 0) {
            if (selection === "") {
                if (filter !== "") await createTag(filter);
                return;
            }
            await hc("use", selection);
            return;
        }
        if (rc === 10 || rc === 11) {
            idx = (idx + (rc === 10 ? -1 : 1) + tags.length) % tags.length;
            continue;
        }
        return;
    }
}


/** The full find machine. See the file head. */
export async function findMachine(needle: string): Promise<void> {
    // BARE: the global window selector — every window, no filter; the
    // FOCUSED client's entry is the preselected row.
    if (needle === "") {
        const entries = await allEntries();
        if (entries.length === 0) return await tagsLoop(needle);
        await selectorLoop(entries, "", await focusedPreselection(entries));
        return;
    }

    // 1. the tag shortcut: `use` succeeds exactly when the tag exists
    //    (and switches to it in the same call).
    if ((await hc("use", needle)) !== null) return;

    // 2. the needle names no tag: a needle that also matches NO
    //    window title is a tag intent — CREATE and focus it (the
    //    single-press flow from the palette); otherwise the selector
    //    opens with the needle as the pre-filled rofi filter and
    //    rofi's own matching does the selecting.
    const entries = await allEntries();
    if (entries.length === 0) return await tagsLoop(needle);
    const lower = needle.toLowerCase();
    const titleMatch = entries.some((e) => e.title.toLowerCase().includes(lower));
    if (!titleMatch) return await createTag(needle);
    await selectorLoop(entries, needle, await focusedPreselection(entries));
}
