// src/lib/track.ts — `herbctl track` — the orchestrator observation
// surface. ONE blocking verb (the --sentry mode is unified away):
//
//   herbctl track              the tracker: stores the monitored
//                              window id IN MEMORY (and in the WM
//                              tree, see the claim), reacts to its
//                              focus change by DISPLAYING / HIDING
//                              the notification (the point:
//                              re-establish the already-validated,
//                              known-good opencode terminal window),
//                              reports every state change on stdout,
///                             and LIVES until the window's death
//                              (the notification-owning coverage).
//   herbctl track --quiet      REPORT ONLY (the plugin consumer):
//                              stdout events, no notifications; the
//                              end-of-turn cancel applies (stdin).
//   herbctl track <wid>        track an explicit window (the same
//                              semantics for either mode).
//
// AUTO-CLEANUP (no filesystem state anywhere — the process tree IS
// the state):
//   - --quiet: the END OF THE AGENT'S TURN cancels the blocking
//     spawn: the tracker watches its own STDIN — the plugin WRITES
//     one character (the explicit exit message); a plugin death
//     (pipe closed) delivers EOF — both exit the tracker.
//   - the WM-tree claim (`clients.<wid>.my_tracker_pid`): a duplicate
//     spawn SUPERSEDES the live predecessor; the slot releases on
//     exit; a crashed tracker leaves a stale (dead) pid — self-heals
//     on the next claim.
//   - PERMANENT LOSS (death) → the persistent relaunch notification
//     (notification-owning mode), then terminate.
//   - SIGINT → same as the stdin exit signal.

import { existsSync } from "node:fs"
import { attrValue, hc, hcStrict, setAttr } from "./hc.js";
import { dispatcher, type HcAttach } from "./dispatcher.js";
import { fullHeightTarget, launchTerminal } from "./terminal.js";

export type TrackState = "healthy" | "drop" | "death" | "separation" | "minimized";

export interface TrackEvent {
    state: TrackState;
    wid: string;
    ts: number;
}

/** The session's project directory — from OPENCODE's API (the server
 *  is the source of truth for WHERE; never a recorded cwd). */
let cachedDir: string | null = null;
export async function sessionDir(): Promise<string> {
    if (cachedDir !== null) return cachedDir;
    cachedDir = "";
    // the plugin-injected fact: the opencode plugin spawns the
    // pipeline with the session's directory in the environment
    // (the server env lacks OPENCODE_SESSION_ID — the API route
    // below is unavailable from the sentry process)
    const injected = process.env.OPENCODE_PROJECT_DIR ?? "";
    if (injected !== "") {
        cachedDir = injected;
        return cachedDir;
    }
    const sid = process.env.OPENCODE_SESSION_ID ?? "";
    if (sid === "") return cachedDir;
    try {
        // the opencode api layer — TYPED through casts at the call
        // sites (a generic arrow const q = <T>(…) reads as a JSX tag
        // under bunli's babel pass and defeats its entry scan)
        const q = (args: string[]): unknown => {
            const proc = Bun.spawnSync(["opencode", "api", ...args],
                { stdout: "pipe", stderr: "ignore" });
            return (JSON.parse(proc.stdout.toString()) as { data?: unknown }).data ?? [];
        };
        const session = (q(["session.list"]) as { id: string; projectID: string }[])
            .find((s) => s.id === sid);
        if (!session) return cachedDir;
        const project = (q(["project.list"]) as { id: string; canonical: string }[])
            .find((p) => p.id === session.projectID);
        cachedDir = project?.canonical ?? "";
    } catch {
        cachedDir = "";
    }
    return cachedDir;
}

/** The classification of the monitored wid (the taxonomy; drop is
 *  same-tag only). */
export async function classifyWid(wid: string): Promise<TrackState> {
    if (wid === "" || (await hc("attr", `clients.${wid}.winid`)) === null) {
        return "death";
    }
    const min = await attrValue<boolean | string>(`clients.${wid}.minimized`);
    // parseAttr (herbstutil) returns NATIVE booleans for bool attrs —
    // "true" (string) never matches (the minimized→drop misdetection)
    if (min === true || min === "true") return "minimized";
    const on = await attrValue<string>(`clients.${wid}.tag`);
    const view = await attrValue<string>("tags.focus.name");
    if (on !== view) return "separation";
    const focused = (await attrValue<string>("clients.focus.winid")) === wid;
    return focused ? "healthy" : "drop";
}

// ── the close verb's orchestrator guard (title-derived, no state) ──

function titleMatchesSession(sTitle: string, winTitle: string): boolean {
    if (winTitle.includes(sTitle)) return true;
    const stripped = winTitle
        .replace(/^OC \| /, "")
        .replace(/…/g, "")
        .trim();
    return stripped !== "" && sTitle.startsWith(stripped);
}

let cachedTitle: string | null = null;
async function sessionTitle(): Promise<string> {
    if (cachedTitle !== null) return cachedTitle;
    const sid = process.env.OPENCODE_SESSION_ID ?? "";
    cachedTitle = "";
    if (sid === "") return cachedTitle;
    try {
        const proc = Bun.spawnSync(["opencode", "api", "session.list"],
            { stdout: "pipe", stderr: "ignore" });
        const sessions = (JSON.parse(proc.stdout.toString()) as {
            data?: { id: string; title?: string }[];
        }).data ?? [];
        cachedTitle = sessions.find((s) => s.id === sid)
            ?.title ?? "";
    } catch {
        cachedTitle = "";
    }
    return cachedTitle;
}

/** True when the given wid IS the orchestrator (the driving
 *  session's TUI window). ""-wid / no session → false. */
export async function isOrchestrator(wid: string): Promise<boolean> {
    if (wid === "") return false;
    const title = await sessionTitle();
    if (title === "") return false;
    const t = (await attrValue<string>(`clients.${wid}.title`)) ?? "";
    return titleMatchesSession(title, t);
}

/** The close verb's refusal helper: throws when the orchestrator
 *  holds focus or is the target. */
export async function orchestratorGuard(target?: string): Promise<void> {
    const focused = (await attrValue<string>("clients.focus.winid")) ?? "";
    if (await isOrchestrator(focused)) {
        throw new Error(
            "close: the ORCHESTRATOR holds focus — refusing "
            + "(focus the target first)",
        );
    }
    if (target !== undefined && await isOrchestrator(target)) {
        throw new Error("close: the TARGET is the orchestrator — refusing");
    }
}

/** Bring a window onto a tag and focus it there (THIS hlwm's
 *  `jumpto` FOLLOWS the window): ONE chained spawn under lock —
 *  focus → `move <tag>` → `use <tag>` atomically, the view never
 *  resting on an intermediate state (the user is never stranded
 *  without the orchestrator between the steps). */
export async function bringToTag(wid: string, tag: string): Promise<void> {
    await hc(
        "chain", ",", "lock",
        ",", "jumpto", wid,
        ",", "move", tag,
        ",", "use", tag,
        ",", "unlock",
    );
}

/** The per-state recovery for the notification's click (bare mode
 *  and the sentry): drop → jumpto back; separation → bring back
 *  onto the viewed tag; death → respawn the session ONCE via
 *  `herbctl terminal` in the OPENCODE-reported directory. One
 *  click, one recovery — a process, not a persisted guard. */
export async function recover(state: TrackState, wid: string): Promise<void> {
    if (state === "minimized") {
        // MINIMIZED: un-minimize + focus (jumpto un-minimizes)
        await hc("jumpto", wid);
        return;
    }
    if (state === "drop") {
        await hc("jumpto", wid);
        return;
    }
    if (state === "separation") {
        const view = (await attrValue<string>("tags.focus.name")) ?? "";
        await hc("jumpto", wid);
        if (view !== "") await bringToTag(wid, view);
        return;
    }
    if (state === "death") {
        const dir = await sessionDir();
        await launchTerminal({
            command: "opencode",
            directory: dir !== "" ? dir : null,
            floating: true,
            fullHeight: true,
        });
    }
}

/** The orchestrator window's title for the notification body — the
 *  LIVE WM title (what the bar and alt-tab show: "OC | <subject>"),
 *  falling back to the session's title, then the bare wid — so the
 *  notification says WHICH session prompts the re-focus before the
 *  click (parallel sessions' notifications are otherwise
 *  indistinguishable). */
async function windowTitle(wid: string): Promise<string> {
    const t = (await attrValue<string>(`clients.${wid}.title`)) ?? "";
    if (t !== "") return t;
    const s = await sessionTitle();
    return s !== "" ? s : wid;
}

/** The notification surface (bare + sentry modes): open on loss
 *  (per-state action label), close on healthy. One notification at
 *  a time — the handle lives in memory; a repeated loss replaces
 *  (dunstify -r). */
export class Notifier {
    private id: string;
    private proc: Bun.Subprocess<"ignore", "pipe", "ignore"> | null = null;
    constructor() {
        const sid = process.env.OPENCODE_SESSION_ID ?? "adhoc";
        let h = 0;
        for (let i = 0; i < sid.length; i += 1) {
            h = (h * 31 + sid.charCodeAt(i)) >>> 0;
        }
        // Two in-flight sessions must NEVER share the replace id (the
        // parallel-notifications bug): the session hash gets a WIDE
        // slot space (per-session ids stay STABLE across tracker
        // restarts — the hash is deterministic), and the no-session
        // "adhoc" case is keyed by the PROCESS (those restarts lose
        // cross-turn replacement — acceptable: adhoc has no session
        // identity to be stable against).
        this.id = sid === "adhoc"
            ? String(47200 + (process.pid % 999_000))
            : String(47200 + (h % 999_000));
    }
    async open(state: TrackState, wid: string): Promise<void> {
        await this.close();
        const labels: Record<string, string> = {
            drop: "focus",
            minimized: "restore",
            separation: "recover",
        };
        const summaries: Record<string, string> = {
            drop: "drop — focus elsewhere (action: jumpto back)",
            minimized: "minimized (action: restore to focus)",
            separation: "separation — not on the focused tag (action: interrupt + bring)",
        };
        const act = labels[state] ?? "focus";
        // the URGENCY is the state's style:
        //   drop        REGULAR (normal urgency — the config's timeout
        //               applies, it self-expires)
        //   minimized   PERSISTENT YELLOW (normal urgency — the regular
        //               style — no timeout: the track-persistent rule)
        //   separation  WARNING RED (critical urgency, no timeout)
        const flags: string[] = ["-a", "herbctl-track", "-r", this.id];
        if (state === "separation") flags.push("-u", "critical");
        if (state !== "drop") flags.push("-t", "0", "-c", "track-persistent");
        flags.push("-A", `${act},${act}`, "track: orchestrator lost",
            `${summaries[state] ?? state} — "${await windowTitle(wid)}"`);
        this.proc = Bun.spawn(
            ["dunstify", ...flags],
            { stdout: "pipe", stderr: "ignore" },
        );
        // UNREF: a pending stdout read must never hold the verb's event
        // loop open — the notification click is a LATER event; when the
        // verb body has returned the tracker exits (the zombie pin).
        this.proc.unref();
        void (async () => {
            const out = await new Response(this.proc?.stdout).text();
            if (out.trim() === act) await recover(state, wid);
        })();
    }
    async close(): Promise<void> {
        if (this.proc === null) return;
        Bun.spawnSync(["dunstctl", "close", this.id],
            { stdout: "ignore", stderr: "ignore" });
        try { this.proc.kill(); } catch { /* gone */ }
        this.proc = null;
    }
    /** The DEATH surface: a PERSISTENT warning — it stays until
     *  actioned; the click respawns the session once. */
    async relaunch(wid: string): Promise<void> {
        void this.close();
        const proc = Bun.spawn(
            ["dunstify", "-a", "herbctl-track", "-t", "0", "-u", "critical",
             "-r", this.id,
             "-A", "relaunch,relaunch", "track: orchestrator died",
             `the tracked window is closed — action: relaunch the session`
             + ` — "${await windowTitle(wid)}"`],
            { stdout: "pipe", stderr: "ignore" },
        );
        proc.unref(); // the click is a later event — never a zombie pin
        void (async () => {
            const out = await new Response(proc.stdout).text();
            if (out.trim() === "relaunch") await recover("death", wid);
        })();
    }
}

/** Read the tracker's own STDIN until the EXIT SIGNAL — the
 *  end-of-turn cancel: the plugin WRITES a single character to the
 *  pipe (an explicit, reliable exit message), and closing the pipe
 *  (the plugin dying) delivers EOF — both are the same signal. ONE
 *  reader per process (a second reader on the same stream errors).
 *  ANY byte on stdin is the exit, not just EOF: a write survives
 *  every handle-duplication situation where a close does not. */
async function untilStdinExit(): Promise<void> {
    try {
        const reader = Bun.stdin.stream().getReader();
        // ONE read: a byte (the plugin said exit) AND the EOF (the
        // plugin is gone) are BOTH the exit signal — no loop at all
        await reader.read();
        return;
    } catch {
        return; // no stdin / closed — treated as exit
    }
}

// ── the WM-tree tracker claim (clients.<wid>.my_tracker_pid) ──────────//
// The tracker's identity lives INSIDE the herbstluftwm object tree —
// hlwm custom attributes (`new_attr clients.<wid>.my_*`): no
// filesystem, no process-table discovery, the WM itself is the state.
// TWO records per tracked wid:
//   clients.<wid>.my_tracker_pid    the tracker's pid (liveness)
//   clients.<wid>.my_tracker_fifo   the kill-signal fifo path (the
//                                   reactive exit surface)
// An empty string or a DEAD pid = unclaimed; a LIVE pid = a running
// predecessor, which the new tracker SUPERSEDES — REACTIVELY, through
// the predecessor's fifo (a written byte is the predecessor's exit
// signal; never an os signal). This is the duplicate-zombie guard: a
// second `herbctl track <wid>` can never coexist with the first. A
// crashed tracker leaves a stale liveness-failing pid — self-healing
// on the next claim; a REMOVED fifo termininates its holder by the
// channel's own watcher (the auto-terminate contract).

/** The two claim slots' paths (data — single source of truth). */
export function trackerSlotPath(wid: string): string {
    return `clients.${wid}.my_tracker_pid`;
}
export function sentrySlotPath(wid: string): string {
    return `clients.${wid}.my_sentry_pid`;
}

/** The fifo's attribute path (the discovery record in the WM tree). */
export function fifoAttributePath(wid: string): string {
    return `clients.${wid}.my_tracker_fifo`;
}

/** The kill-signal fifo's path — POINT-TO-POINT: the pid suffix makes
 *  the pipe PER-TRACKER (never a shared deterministic name): a
 *  supersede signals THE PREDECESSOR's pipe read from the attribute,
 *  so a concurrent duplicate spawn can never strand an older
 *  tracker's reader on an unlinked inode. */
export function fifoPath(wid: string): string {
    return fifoPathOf(wid, process.pid);
}
export function fifoPathOf(wid: string, pid: number, dir?: string): string {
    return `${dir ?? process.env.HERBCTL_TRACK_FIFO_DIR ?? "/tmp/opencode"}/herbctl-track-${wid}-${pid}.fifo`;
}

/** The kill-signal CHANNEL: a named pipe in /tmp's namespace whose
 *  path lives in the window's custom attribute tree:
 *
 *    clients.<wid>.my_tracker_fifo = the fifo path
 *
 *  ANY byte written into the pipe (echo x > <path>) is the KILL
 *  SIGNAL — the tracker exits (the plugin cancel and every external
 *  agent's signal share one discoverable interface). If the pipe file
 *  itself is REMOVED (the tmp hygiene, or an operator's rm), the
 *  tracker AUTO-TERMINATES: the channel's existence is the tracker's
 *  liveness contract — a fifo without a watcher is a zombie's
 *  tombstone. The watcher is event-driven (node's inotify-backed
 *  fs.watch), never a poll loop. */
export class TrackChannel {
    readonly path: string;
    /** Resolves with the exit cause: a written KILL SIGNAL, or the
     *  fifo's REMOVAL. */
    readonly exited: Promise<"signal" | "removed">
    /** Unlinks the own fifo (the post-run cleanup; the tmp namespace
     *  must not accumulate tombstones). */
    readonly dispose: () => void;

    private constructor(path: string, exited: Promise<"signal" | "removed">, dispose: () => void) {
        this.path = path;
        this.exited = exited;
        this.dispose = dispose;
    }

    /** Allocates the named pipe (mkfifo; a predecessor's stale inode is
     *  unlinked first — the claim just superseded it), starts BOTH the
     *  signal reader (a byte = "signal") and the removal watcher (the
     *  file gone = "removed"), NO SOFT-FAIL: a failed allocation is a
     *  diagnosed spawn error. */
    static async allocate(wid: string, dir?: string): Promise<TrackChannel> {
        const base = dir ?? (process.env.HERBCTL_TRACK_FIFO_DIR ?? "/tmp/opencode");
        // PER-TRACKER (pid-suffixed): two concurrent claims never share
        // an inode — the supersede reaches exactly the predecessor
        const path = fifoPathOf(wid, process.pid, base);
        const fs = (await import("node:fs")) as typeof import("node:fs");
        const fsp = (await import("node:fs/promises")) as typeof import("node:fs/promises");
        try {
            fs.mkdirSync(base, { recursive: true });
        } catch (e) {
            throw new Error(`track: cannot ensure the fifo directory ${base} — ${e instanceof Error ? e.message : String(e)}`);
        }
        try {
            fs.unlinkSync(path);
        } catch { /* nothing to unlink — a fresh fifo */ }
        const mk = Bun.spawnSync(["mkfifo", path], { stdout: "ignore", stderr: "pipe" });
        if (mk.exitCode !== 0) {
            throw new Error(`track: cannot allocate the kill-signal fifo ${path} — mkfifo failed (${mk.stderr.toString().trim()})`);
        }

        let resolveExit: (cause: "signal" | "removed") => void = () => {};
        const exited = new Promise<"signal" | "removed">((resolve) => { resolveExit = resolve; });

        // the READER: REACTIVE exit on the fifo being CLOSED — a writer
        // connects (open → write → close), the read stream ends with
        // the connection (stream 'end' = the writer closed the pipe)
        // and that IS the exit signal; the reopen blocks inside libuv's
        // threadpool (never the event loop, never a poll spin); an
        // ENOENT at reopen means the pipe was REMOVED. Any signal —
        // process.kill on the verb's own pid — is never used.
        void (async () => {
            // ONE connection cycle: open → read until the writer
            // CLOSES the pipe (end = the reactive exit) → resolve. The
            // reopen (a later writer's connect) is the SUPERSEDE
            // path's business — this holder resolved and unwound.
            let fh: import("node:fs/promises").FileHandle | null = null;
            try {
                fh = await fsp.open(path, "r");
                const rs = fs.createReadStream(path, { fd: fh.fd });
                await new Promise<void>((resolveRead, rejectRead) => {
                    rs.on("data", () => resolveRead()); // the kill signal's byte
                    rs.on("end", () => resolveRead());  // the writer closed the pipe
                    rs.on("error", rejectRead);
                });
                resolveExit("signal");
            } catch (e) {
                if (/ENOENT|no such file/i.test(String(e))) {
                    resolveExit("removed");
                    return;
                }
                /* an unrecoverable channel error leaves the file-based
                 * watcher below as the only exit arm */
            } finally {
                try { await fh?.close(); } catch { /* closed */ }
            }
        })();

        // the REMOVAL WATCHER: the fifo's unlink is the auto-terminate
        const basename = path.split("/").pop() ?? "";
        const watcher = fs.watch(base, (_event, filename) => {
            if (filename === basename && !fs.existsSync(path)) {
                resolveExit("removed");
            }
        });
        (watcher as unknown as { unref?: () => void }).unref?.();

        return new TrackChannel(path, exited, () => {
            try { fs.unlinkSync(path); } catch { /* already gone */ }
            try { watcher.close(); } catch { /* already closed */ }
        });
    }
}

/** The decision core (PURE, tested): a stored pid string →
 *  "supersede" (live predecessor — terminate it REACTIVELY through its
 *  kill-signal fifo, never a signal), "stale" (write over it),
 *  "clean" (empty/garbage — just write). Own pid never superseded (a
 *  re-entrant claim on the same process). */
export function decideTrackerClaim(stored: unknown, own: number): "supersede" | "stale" | "clean" {
    if (typeof stored === "number" && Number.isFinite(stored) && stored > 0) stored = String(stored);
    if (typeof stored !== "string" || !/^\d+$/.test(stored)) return "clean";
    const pid = Number(stored);
    if (pid === own) return "clean";
    if (pid <= 0) return "clean"; // pid 0/1 semantics are not trackers
    try {
        process.kill(pid, 0);
        return "supersede"; // alive → a running predecessor
    } catch {
        return "stale"; // ESRCH — the previous tracker crashed
    }
}

/** Idempotent attribute creation: "attribute already exists" is a
 *  SUCCESS (the slot was claimed before — the id stays in the tree);
 *  ANY other failure (WM unreachable, wrong syntax) is fail-LOUD —
 *  the claim is the spawn path: a failed spawn must be diagnosed
 *  upstream, never silently skipped. */
async function ensureAttr(path: string): Promise<void> {
    try {
        await hcStrict("new_attr", "string", path);
        return; // created fresh
    } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        // hlwm's idempotence message: "object <X> already has an
        // attribute named <N>" (never the words "already exists")
        const already = /already has an attribute/i.test(msg);
        if (!already) {
            throw new Error(`track: cannot create the tracker slot ${path} — ${msg}`);
        }
    }
    // verify the attribute IS readable either way — a write-only slot
    // would break every later claim
    const probe = await attrValue<string>(path);
    if (probe === null) {
        throw new Error(`track: the tracker slot ${path} does not exist and cannot be read — new_attr failed or the WM is unavailable`);
    }
}

/** Claim one tracker slot: supersede a live predecessor through its
 *  kill-signal fifo (REACTIVE — the byte triggers the predecessor's
 *  own exit; NEVER a os signal) or take over a stale one; write THIS
 *  process's pid AND this tracker's kill-signal fifo path into the WM
 *  tree. NO SOFT-FAIL and no signal fallback: a predecessor without a
 *  signalable fifo (a pre-fifo build) refuses the claim with a
 *  diagnosis. */
export async function claimTrackerSlot(path: string, wid: string): Promise<void> {
    await ensureAttr(path);
    const stored = await attrValue<string>(path);
    const decision = decideTrackerClaim(stored, process.pid);
    if (decision === "supersede") {
        const predPid = Number(stored);
        // the REACTIVE KILL, POINT-TO-POINT: the predecessor's OWN
        // fifo, read from the attribute — the deterministic path would
        // race under concurrent duplicate spawns (a newer claim's
        // allocate unlinks it) and strand the oldest reader on an
        // unlinked inode. The connection itself is the signal:
        // open → write → close, the tracker's reader reacts and exits.
        const storedFifo = await attrValue<string>(fifoAttributePath(wid));
        let predFifo = typeof storedFifo === "string" && storedFifo !== "" ? storedFifo : "";
        const exists = predFifo !== "" && (await import("node:fs")).existsSync(predFifo);
        if (predFifo === "" || !exists) {
            // THE CLOBBERED/BURIED ATTR: a recorded-but-unlinkable (or
            // missing) fifo means a predecessor's release CLOBBERED the
            // attr, or the holder predates the per-pid fifos. The
            // discovery surface is the tmp namespace itself — run the
            // REAP SWEEP immediately (no self-skip: the predecessor
            // reacts like any other holder), then re-read the slot: if
            // the predecessor died in the sweep, the claim proceeds
            // normally; only a still-live unsignalable predecessor
            // refuses.
            const reaped = await reapOtherTrackers(wid, -1, 250, false);
            console.error(
                `track: the fifo record for ${wid} is unsignalable (${predFifo || "absent"}) — `
                + `the reap sweep ended ${reaped} discoverable holder(s); re-claiming`,
            );
            // fall through: the reactive write below is skipped when the
            // predecessor is gone; the bounded wait re-checks liveness
        }
        if (predFifo !== "" && exists) {
            try {
                await (await import("node:fs/promises"))
                    .open(predFifo, "w")
                    .then(async (fh) => { await fh.write("x"); await fh.close(); });
            } catch (e) {
                throw new Error(`track: cannot supersede the predecessor — writing the kill signal to ${predFifo} failed (${e instanceof Error ? e.message : String(e)})`);
            }
        }
        await Bun.sleep(250); // the predecessor unwinds reactively
        // verify the reactive exit actually happened: a BOUNDED wait
        // (≤12s; each probe = one spawnSync read) — the exit is proven
        // by EITHER the pid's death OR the predecessor's dispose (the
        // fifo unlinked = the release ran, the process is only winding
        // down) — the two observables of a completed reactive exit
        const start = Date.now();
        let gone = false;
        while (Date.now() - start < 12_000) {
            await Bun.sleep(400);
            if (!predPidAliveNoSignalCheck(predPid)) { gone = true; break; }
            if (!existsSync(predFifo)) { gone = true; break; } // the dispose ran
        }
        if (!gone) {
            throw new Error(`track: the predecessor (pid ${predPid}) did not exit after the kill signal — refusing to double-claim ${path}`);
        }
    }
    const set = await setAttr(path, process.pid);
    if (!set) {
        throw new Error(`track: cannot write ${process.pid} into the tracker slot ${path} — the WM refused set_attr`);
    }
    // the fifo record's attribute (the WM-tree discovery surface)
    const fifoAttr = fifoAttributePath(wid);
    await ensureAttr(fifoAttr);
}

/** Liveness probe WITHOUT any signal (kill(pid, 0) is a probe, not a
 *  deliverable signal — it is the only "signal" usage that stands). */
function predPidAliveNoSignalCheck(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

/** Release a tracker slot — only THIS process's claim (another live
 *  tracker may already hold the slot after a supersede). SYNCHRONOUS
 *  spawns: the release must never depend on a resumable async handle
 *  (the teardown path runs last in the process's life — an event-loop
 *  stall here would leave the claim forever). A 4s watchdog in the
 *  caller's finally is the belt over this. */
export async function releaseTrackerSlot(path: string, expected?: string): Promise<void> {
    const stored = Bun.spawnSync(["herbstclient", "attr", path], {
        stdout: "pipe", stderr: "ignore", stdin: "ignore",
    }).stdout.toString().trim().replace(/^"|"$/g, "");
    // pid-valued slots clear on their own pid; path-valued attrs (the
    // fifo record) clear ONLY when they still name THIS tracker's
    // fifo — the unconditional wipe was the successor-clobber
    const owns = expected !== undefined
        ? stored === expected
        : stored === String(process.pid);
    if (owns) {
        Bun.spawnSync(["herbstclient", "set_attr", path, ""], {
            stdout: "ignore", stderr: "ignore", stdin: "ignore",
        });
    }
}

/** THE TRACK LOOP — blocking. Captures nothing (the wid is given);
 *  reports every state change to stdout. NO SOFT-FAIL on the monitor
 *  stream: the attach (via the PRIMARY DISPATCHER) is the verb's
 *  lifeline — a dead attach is a diagnosed abort, and the claim only
 *  releases in the caller's finally AFTER this returns. */
async function trackLoop(
    wid: string,
    opts: { quiet?: boolean; notify?: Notifier | null; channel: TrackChannel },
): Promise<TrackState> {
    const notifier = opts.notify ?? null;
    const emit = (state: TrackState): void => {
        console.log(JSON.stringify({
            state, wid, ts: Date.now(),
        } satisfies TrackEvent));
    };
    let last = await classifyWid(wid);
    emit(last);
    if (last !== "healthy" && notifier) await notifier.open(last, wid);
    if (last === "death") return last;
    // PRIMARY DISPATCHER: the attach is spawned + monitored by the
    // dispatcher (one registry; the handle's exit is a dispatch event,
    // the reader stays exclusive to this holder)
    const attach = dispatcher.attachHc("-i");
    // CATCH-UP: the binary's startup latency means a focus change
    // between the capture and the -i ATTACH would otherwise be
    // missed forever (the event fired before the listener existed).
    // Re-classify once the stream is up.
    last = await classifyWid(wid);
    emit(last);
    if (last !== "healthy" && notifier) await notifier.open(last, wid);
    if (last === "death") return last;
    // The exit signals: the plugin's stdin cancel (quiet only) AND the
    // kill-signal fifo (the channel: any byte = "signal", a removed
    // pipe = "removed") — both are the same terminate-and-release.
    let stdinExit: Promise<{ done: boolean; value?: Uint8Array }> | null = opts.quiet
        ? untilStdinExit().then(() => ({ done: true as const }))
        : null;
    const channelExit = opts.channel.exited.then(() => ({ done: true as const }));
    const lines = attach.lines();
    // THE WATCHDOG TICK — a bounded safety net over the async exit
    // arms: bun CAN strand every one of them at once (live evidence:
    // a dead window whose attach exited unreaped — the tracker parked
    // in epoll_wait for minutes past the destroy, its stream EOF
    // unobservable, all races pending). Each tick resolves the end
    // DIRECTLY: the wid's absence from the WM tree is death, and the
    // attach's pid liveness is bun's own reap contract (kill -0 is a
    // probe, never a deliverable signal).
    const TICK_MS = 5000;
    // ONE NAMED CONDITION: the loop runs until an exit arm resolves
    // (the attach's stream end, the plugin's stdin cancel, the
    // kill-signal fifo, or the tick's resolved death) or the window's
    // death ends the verb
    let watching = true;
    while (watching) {
        const tick = Bun.sleep(TICK_MS).then(() => ({ kind: "tick" as const }));
        const ev = await Promise.race([
            lines.next().then(
                (r) => ({ kind: "hook" as const, r }),
                () => ({ kind: "end" as const }),
            ),
            ...(stdinExit ? [stdinExit.then(() => ({ kind: "end" as const }))] : []),
            channelExit.then(() => ({ kind: "end" as const })),
            tick.catch(() => ({ kind: "end" as const })),
        ]);
        if (ev.kind === "tick") {
            // the watchdog resolves what the stream arms cannot: a
            // state change is delivered EXACTLY like a hook line's;
            // a detached attach is a diagnosed abort
            const state = await classifyWid(wid);
            if (state !== last) {
                last = state;
                emit(state);
                if (notifier) {
                    if (state === "healthy") await notifier.close();
                    else if (state === "death") await notifier.relaunch(wid);
                    else await notifier.open(state, wid);
                }
            }
            if (state === "death") return last;
            try { process.kill(attach.proc.pid, 0); } catch {
                attach.abort(); // the dispatcher forgets the dead handle
                throw new Error("track: the hlwm hook stream (herbstclient -i) ended — the WM is gone");
            }
            continue;
        }
        if (ev.kind === "end") {
            watching = false; // stream end OR the plugin's stdin cancel OR the kill signal
            continue;
        }
        const state = await classifyWid(wid);
        if (state === last) continue;
        last = state;
        emit(state);
        if (notifier) {
            if (state === "healthy") await notifier.close();
            else if (state === "death") await notifier.relaunch(wid);
            else await notifier.open(state, wid);
        }
        if (state === "death") return last;
    }
    // the busy-spin guard: an exited/dead attach must terminate the
    // verb, not spin its reader — resolved DIRECTLY (the dispatcher's
    // exit promise can strand with bun's lazy reap; the pid is the
    // contract)
    attach.abort(); // the dispatcher kills + forgets the child
    try { process.kill(attach.proc.pid, 0); } catch {
        throw new Error("track: the hlwm hook stream (herbstclient -i) ended — the WM is gone");
    }
    return last;
}

/** The attach's exit EVENT (never a poll): true once the dispatcher
 *  monitored the process's termination.
 *  RETIRED: the race with Promise.resolve(PENDING) resolved first
 *  ALWAYS (both promises are ready at the synchronous race start), so
 *  this could never return true — and bun's lazy SIGCHLD reap can
 *  strand `attach.exited` itself. The pid-liveness probe (inline in
 *  the track loop + its watchdog tick) replaced it. */

/** `herbctl track` — the verb body: ONE tracker per window. The wid is
 *  the calling terminal's window (the focused client at spawn) unless
 *  given explicitly. Claims the WM-tree slot FIRST (a duplicate spawn
 *  SUPERSEDES the live predecessor — the pid lives INSIDE the hlwm
 *  object tree, no filesystem, no process-table discovery); bare mode
 *  owns the notification lifecycle, --quiet is the plugin's report
 *  pipe. */
export async function track(
    opts: { quiet?: boolean; wid?: string } = {},
): Promise<void> {
    let wid: string;
    if (opts.wid !== undefined) {
        if (!/^0x[0-9a-f]+$/i.test(opts.wid)) {
            throw new Error(`track: the wid argument is malformed ("${opts.wid}" — expected 0x…)`);
        }
        wid = opts.wid;
    } else {
        wid = (await attrValue<string>("clients.focus.winid")) ?? "";
    }
    if (wid === "") {
        throw new Error(
            "track: no focused client — the calling terminal must hold the focused window at spawn "
            + "(verify with: herbstclient attr clients.focus.winid — an empty reply means the WM is unreachable)",
        );
    }
    // the slot: `clients.<wid>.my_tracker_pid` + the kill-signal fifo
    // (the path stored in `clients.<wid>.my_tracker_fifo` — the WM tree
    // holds the whole tracker identity; the deprecated --sentry slot is
    // released as legacy hygiene — old builds left claims in the tree)
    const slot = trackerSlotPath(wid);
    await claimTrackerSlot(slot, wid);
    const channel = await TrackChannel.allocate(wid);
    const fifoSet = await setAttr(fifoAttributePath(wid), channel.path);
    if (!fifoSet) {
        channel.dispose();
        throw new Error(`track: cannot write the fifo path into ${fifoAttributePath(wid)} — the WM refused set_attr`);
    }
    // THE SWEEP: fire-and-forget, delayed — the self-heal for the
    // claim race (the unreferenced storm losers); its result is only
    // a log line (the verb's contract is the slot, not the sweep)
    void reapOtherTrackers(wid, process.pid).then((n) => {
        if (n > 0) console.error(`track: the reap sweep ended ${n} stale tracker(s) for ${wid}`);
    });
    try {
        await trackLoop(wid, {
            quiet: opts.quiet,
            notify: opts.quiet ? null : new Notifier(),
            channel,
        });
    } finally {
        // THE TEARDOWN WATCHDOG: the release runs synchronously; if the
        // event loop stalls anyway, the 4s watchdog force-releases the
        // slots and ends the process — a released claim at exit is a
        // contract, never a hope
        let released = false;
        const release = (async () => {
            channel.dispose(); // the own fifo unlinks — no tmp tombstones
            await releaseTrackerSlot(slot);
            // the fifo attr is PATH-valued: the release is CONDITIONAL
            // (only when the attr still names THIS tracker's fifo) — an
            // unconditional wipe clobbers the SUCCESSOR's record (a
            // slow-unwinding predecessor releases after the successor
            // claimed, and the next spawn then refuses on
            // "no kill-signal fifo recorded")
            await releaseTrackerSlot(fifoAttributePath(wid), fifoPathOf(wid, process.pid));
            // legacy hygiene: the old --sentry slot (one unified build ago)
            await releaseTrackerSlot(sentrySlotPath(wid));
            released = true;
        })();
        await Promise.race([release, Bun.sleep(4000)]);
        if (!released) {
            Bun.spawnSync(["herbstclient", "set_attr", slot, ""], {
                stdout: "ignore", stderr: "ignore", stdin: "ignore",
            });
            // CONDITIONAL: the force-release wipes the fifo attr only
            // if it still names THIS tracker's fifo (the successor's
            // record must never be clobbered)
            const storedFifo = Bun.spawnSync(["herbstclient", "attr", fifoAttributePath(wid)], {
                stdout: "pipe", stderr: "ignore", stdin: "ignore",
            }).stdout.toString().trim().replace(/^"|"$/g, "");
            if (storedFifo === fifoPathOf(wid, process.pid)) {
                Bun.spawnSync(["herbstclient", "set_attr", fifoAttributePath(wid), ""], {
                    stdout: "ignore", stderr: "ignore", stdin: "ignore",
                });
            }
            channel.dispose();
        }
    }
}

/** THE REAP SWEEP — the claim-race self-heal. CONCURRENT duplicate
 *  spawns can all read the slot EMPTY in the same instant, all decide
 *  "clean", and each write its pid LAST-WRITE-WINS: every loser becomes
 *  an UNREFERENCED tracker — no slot names it, so no future supersede
 *  can find it, and it holds its notification forever (the 19-tracker
 *  avalanche of 2026-12-22). But the trackers are DISCOVERABLE anyway:
 *  every post-fifo build registers its own pid-unique fifo in the tmp
 *  namespace (`herbctl-track-<wid>-<pid>.fifo`). The sweep, run
 *  DELAYED after a claim (the storm's allocations settle), signals
 *  EVERY other live same-wid tracker through its fifo — the reactive
 *  exit — while SPARING the slot's pid (the authoritative holder), and
 *  unlinks the leftovers that a dead owner abandoned. */
export async function reapOtherTrackers(wid: string, skipPid: number, delayMs = 2000, spareSlot = true): Promise<number> {
    await Bun.sleep(delayMs);
    const fs = (await import("node:fs"));
    const dir = process.env.HERBCTL_TRACK_FIFO_DIR ?? "/tmp/opencode";
    let entries: string[];
    try {
        entries = fs.readdirSync(dir);
    } catch {
        return 0;
    }
    // the LIVE slot holder is spared even if it is not self: a newer
    // tracker may have superseded THIS process during the delay — the
    // dying sweeper must never kill its own successor. The CLAIM's
    // fallback sweep (spareSlot = false) is the exception: the holder
    // IS the clobbered predecessor it needs to displace.
    const spared = new Set<number>([skipPid]);
    if (spareSlot) {
        try {
            const holderRaw = await attrValue<string>(trackerSlotPath(wid));
            if (typeof holderRaw === "string" && /^\d+$/.test(holderRaw)) {
                spared.add(Number(holderRaw));
            }
        } catch { /* the WM went away — skip the sparing, still reap */ }
    }
    for (const p of spared) {
        try { process.kill(p, 0); } catch {
            /* a spared pid that is already dead — remove from the set */
            spared.delete(p);
        }
    }
    const prefix = `herbctl-track-${wid}-`;
    let reaped = 0;
    for (const entry of entries) {
        if (!entry.startsWith(prefix) || !entry.endsWith(".fifo")) continue;
        const pidPart = entry.slice(prefix.length, -".fifo".length);
        if (!/^\d+$/.test(pidPart)) continue;
        const pid = Number(pidPart);
        if (pid === skipPid || pid <= 0) continue;
        // the SPARED set — the authoritative identities this sweep
        // must never signal (the slot holder unless it is the target)
        if (spared.has(pid)) continue;
        let alive = true;
        try { process.kill(pid, 0); } catch { alive = false; }
        if (!alive) {
            // a dead owner's tombstone — the fifo unlinks
            try { fs.unlinkSync(join_(dir, entry)); } catch { /* gone */ }
            continue;
        }
        // O_NONBLOCK is the race guard: a holder that dies between the
        // liveness probe and this open leaves NO reader — a plain
        // open("w") would BLOCK FOREVER on the writerless fifo (the
        // two-consecutive-sweep hang). ENXIO = not signalable: skip.
        const fsConsts = (await import("node:fs")).constants;
        try {
            const fh = await (await import("node:fs/promises")).open(
                join_(dir, entry), fsConsts.O_WRONLY | fsConsts.O_NONBLOCK,
            );
            await fh.write("x");
            await fh.close();
            reaped += 1;
        } catch (e) {
            const code = (e as { code?: string }).code ?? "";
            if (code === "ENXIO" || code === "EAGAIN" || code === "ENOENT") {
                /* not signalable right now (no reader / vanished file) —
                   a pre-channel build or a mid-exit holder; leave it: the
                   owner's own death release unlinks its fifo */
            } else {
                console.error(`track: the sweep's signal to ${entry} failed: ${e instanceof Error ? e.message : String(e)}`);
            }
        }
    }
    return reaped;
}
function join_(dir: string, name: string): string {
    return `${dir}/${name}`;
}

/** TEST/CONSUMER SUPPORT: wait until the wid classifies healthy —
 *  event-driven (the -i stream), with a cap (a timeout, not a
 *  poll). The probe-test gate. */
export async function waitHealthy(
    wid: string,
    capMs = 300_000,
): Promise<TrackState> {
    const deadline = Date.now() + capMs;
    let state = await classifyWid(wid);
    if (state === "healthy") return state;
    const attach = dispatcher.attachHc("-i");
    const proc = attach.proc;
    const reader = proc.stdout.getReader();
    const td = new TextDecoder();
    let buf = "";
    try {
        // ONE NAMED CONDITION: the cap — the loop runs while the
        // caller's deadline holds (never unbounded)
        let capped = Date.now() < deadline;
        while (capped) {
            const remaining = deadline - Date.now();
            if (remaining <= 0) return await classifyWid(wid);
            const timer = setTimeout(() => attach.abort(), remaining);
            let chunk: { done: boolean; value?: Uint8Array };
            try {
                chunk = await reader.read();
            } catch {
                chunk = { done: true }; // the stream errored — an exit
            }
            clearTimeout(timer);
            if (chunk.done) return await classifyWid(wid);
            buf += td.decode(chunk.value);
            let nl: number;
            while ((nl = buf.indexOf("\n")) !== -1) {
                buf = buf.slice(nl + 1);
                state = await classifyWid(wid);
                if (state === "healthy") return state;
            }
            capped = Date.now() < deadline;
        }
        return await classifyWid(wid);
    } finally {
        try { attach.abort(); } catch { /* gone */ }
    }
}
