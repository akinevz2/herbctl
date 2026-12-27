// src/lib/hc.ts — herbctl's herbstclient spawn layer.
//
// Every command here issues the SAME herbstclient chains the dots
// bindings express (ports of ~/dots/herbstluftwm/.config/herbstluftwm/
// keys.d/{focus,floating,nav}.sh + the autostart, and the
// ~/dots/herbst_focus/.local/bin/{hc_zoom,hc_floatx,hc_focus} state
// machines — ported faithfully, token for token). The helpers the
// scripts delegate to (hc_center, hc_resize, hc_fit_to, hc_tile,
// hc_maximize, hc_unmaximize, polyframes) are spawned from the same
// place the scripts use: $HOME/.local/bin — override with
// HERBSTCTL_HELPER_DIR (tests point this at a fixture directory).
//
// Fail-soft everywhere (the dots wrapper convention): a failed
// herbstclient call (missing object, vanished window) resolves null
// instead of throwing — a vanished window may never wedge the bar or
// the keybind. The 5-second timeout is the dots wrapper convention
// too (a hung WM may never wedge the bar or the keybind) — inherited
// from herbstutil's spawn layer.

import { parseAttr } from "herbstutil/src/commands/parse-attrs.js";

import { recordCall } from "../registry/trace.js";

const HERBSTCLIENT = "herbstclient";
/** The dots helper directory (hc_center, hc_maximize, polyframes, …). */
export function helperDir(): string {
    return process.env.HERBSTCTL_HELPER_DIR ?? `${process.env.HOME}/.local/bin`;
}

/** Spawn env exactly like the dots scripts: DISPLAY defaults to
 *  localhost:0.0 (WSL2 + VcXsrv convention), WAYLAND_DISPLAY stripped
 *  (WSLg's socket makes dual-backend apps abort). */
function spawnEnv(): Record<string, string> {
    const { WAYLAND_DISPLAY: _strip, ...rest } = process.env;
    return { ...rest, DISPLAY: process.env.DISPLAY || "localhost:0.0" };
}

/**
 * Run `herbstclient <args...>`. Resolves { stdout } on exit 0, null on
 * ANY failure (missing object / unreachable WM / 5s timeout) — the
 * fail-soft contract; callers branch on null instead of catching.
 * The 5-second timeout is the dots wrapper convention (a hung WM may
 * never wedge the bar or the keybind).
 */
export async function hc(...args: string[]): Promise<{ stdout: string } | null> {
    try {
        const proc = Bun.spawn([HERBSTCLIENT, ...args], {
            stdout: "pipe",
            stderr: "pipe",
            env: spawnEnv(),
            timeout: 5000,
        });
        const stdout = await new Response(proc.stdout).text();
        const code = await proc.exited;
        recordCall({ tool: "hc", argv: args });
        return code === 0 ? { stdout } : null;
    } catch {
        return null;
    }
}

/**
 * withLock — the PAIRED lock region: `herbstclient lock`, the closure,
 * `herbstclient unlock` — the unlock guaranteed on every exit path
 * (throw, early return, the closure's own awaits). NO raw lock/unlock
 * calls outside this helper: a locked WM can never outlive the
 * closure. (The hlwmlib `locking` shape, local until the library is a
 * dependency; extra unlocks are capped by pairing, never stacked.)
 */
export async function withLock<T>(fn: () => Promise<T>): Promise<T | null> {
    const locked = await hc("lock");
    if (!locked) return null; // a refused lock: the WM is unresponsive
    try {
        return await fn();
    } finally {
        await hc("unlock");
    }
}

/**
 * Run a dots helper script (hc_center, hc_resize, hc_fit_to, hc_tile,
 * hc_maximize, hc_unmaximize) to completion. Resolves true on exit 0 —
 * the scripts' callers all use `|| true`, so failures are tolerated.
 */
export async function helper(name: string, args: string[] = []): Promise<boolean> {
    try {
        const proc = Bun.spawn([`${helperDir()}/${name}`, ...args], {
            stdout: "ignore",
            stderr: "ignore",
            env: spawnEnv(),
            timeout: 5000,
        });
        const code = await proc.exited;
        recordCall({ tool: "helper", argv: [name, ...args] });
        return code === 0;
    } catch {
        return false;
    }
}

/** Raw leaf read, trimmed ("" when the read failed). */
export async function attrRaw(path: string): Promise<string> {
    return (await hc("attr", path))?.stdout.trim() ?? "";
}

/**
 * Run `herbstclient <args...>` STRICT: non-zero exit or an unreachable WM
 * THROWS with the stderr embedded — the fail-LOUD corner for spawners
 * (track/launch verbs): a claim or setup failure must be a diagnosed
 * upstream error, never a silent misbehaviour. Resolves { stdout }.
 */
export async function hcStrict(...args: string[]): Promise<{ stdout: string }> {
    try {
        const proc = Bun.spawn([HERBSTCLIENT, ...args], {
            stdout: "pipe",
            stderr: "pipe",
            env: spawnEnv(),
            timeout: 5000,
        });
        const [stdout, stderr] = await Promise.all([
            new Response(proc.stdout).text(),
            new Response(proc.stderr).text(),
        ]);
        const code = await proc.exited;
        recordCall({ tool: "hc", argv: args });
        if (code !== 0) {
            throw new Error(
                `herbstclient ${args[0]} failed (exit ${code})`
                    + (stderr.trim() !== "" ? ` — ${stderr.trim()}` : ""),
            );
        }
        return { stdout };
    } catch (e) {
        if (e instanceof Error && e.message.startsWith("herbstclient")) throw e;
        throw new Error(`herbstclient ${args[0]} failed — the WM is unreachable (${e instanceof Error ? e.message : String(e)})`);
    }
}

/**
 * Read an object attribute (the polyframes hc.attr shape, migrated
 * with the geometry machines): the trimmed string, or null when the
 * object/attribute does not exist or the WM is unreachable (an empty
 * reply is a failure too — hlwm never prints an empty leaf).
 */
export async function attr(path: string): Promise<string | null> {
    const s = (await hc("attr", path))?.stdout.trim() ?? "";
    return s === "" ? null : s;
}

/** Write an attribute: set_attr <path> <value>. */
export async function setAttr(
    path: string,
    value: string | boolean | number,
): Promise<boolean> {
    return (await hc("set_attr", path, String(value))) !== null;
}

/**
 * The managed clients, read through herbstutil's attr-tree interface
 * (list_clients is brittle and unstable — the object tree is the
 * documented surface): `attr clients.` yields the window ids as the
 * object children; a `tag` filter reads each child's `clients.<wid>.tag`
 * leaf. Children come in hlwm's object order (the attr tree order),
 * NOT the WM manage order of list_clients. Options: { tag } — tag is a
 * tag NAME.
 */
export async function listClients(
    { tag }: { tag?: string } = {},
): Promise<string[]> {
    const tree = await attrTree("clients.");
    if (tree === null) return [];
    // REAL wids only: the tree carries the `focus.` alias child beside
    // the wids (hlwm resolves clients.focus.* to the FOCUSED client's
    // facts) — a phantom client that rendered as `title · tag (focus)`
    // (the dedup suffix printing the alias string), broke the scroll
    // (the dead jumpto step) and did nothing on Return (jumpto refuses
    // "focus"). The allClientWids convention (lib/hidden.ts).
    const wids = tree.children.filter((c) => /^0x[0-9a-f]+$/i.test(c));
    if (tag === undefined) return wids;
    const tagged: string[] = [];
    for (const wid of wids) {
        if ((await attrValue<string>(`clients.${wid}.tag`)) === tag) {
            tagged.push(wid);
        }
    }
    return tagged;
}

/**
 * Typed leaf read via herbstutil's parseAttr — the herbstutil
 * integration surface: a bare `herbstclient attr <path>` reply parsed
 * into its hlwm-typed value (bools as booleans, ints as numbers,
 * strings unquoted). Resolves null when the read failed (fail-soft).
 */
export async function attrValue<T = string | number | boolean>(path: string): Promise<T | null> {
    const r = await hc("attr", path);
    if (r === null) return null;
    return parseAttr(r.stdout).value as T;
}

/**
 * The clients of one tag → wids (the attr-tree children order).
 */
export async function listClientsByTag(tag: string): Promise<string[]> {
    return listClients({ tag });
}

// ── herbstutil integration: the attr-tree view ──────────────────────
// (migrated with the geometry machines; the parsing itself is
// herbstutil's parseAttr — one `attr <node>.` round trip returns the
// whole typed subtree: booleans as booleans, geometries as objects.)

export interface AttrNode {
    /** the node's own value ("" for object/container nodes) */
    value: string;
    /** child object names, trailing dot stripped ("parent_frame") */
    children: string[];
    /** typed attribute map (booleans as booleans, geometries as objects) */
    attributes: Record<string, unknown>;
}

/**
 * `herbstclient attr <path>`, parsed by herbstutil's parseAttr — one
 * round trip for the whole node. Resolves null on ANY failure (wm
 * unreachable, missing object) — callers fall back to plain attr reads.
 */
export async function attrTree(path: string): Promise<AttrNode | null> {
    const r = await hc("attr", path);
    if (r === null) return null;
    try {
        const parsed = parseAttr(r.stdout);
        return {
            value: String(parsed.value ?? ""),
            children: (parsed.children ?? []).map((c) => String(c).replace(/\.+$/, "")),
            attributes: parsed.attributes ?? {},
        };
    } catch {
        return null;
    }
}

/** String semantics for values the typed code compares. */
export function asString(v: unknown): string | undefined {
    if (v === undefined || v === null) return undefined;
    return typeof v === "string" ? v : String(v);
}

/** Boolean semantics: accepts real booleans and "true"/"false". */
export function asBool(v: unknown): boolean {
    return v === true || v === "true";
}

/** Number semantics with a default: herbstutil types numeric attrs,
 *  and unreliable readers fall back to the default here. */
export function num(v: unknown, fallback: number): number {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string") {
        const n = Number(v);
        if (Number.isFinite(n)) return n;
    }
    return fallback;
}
