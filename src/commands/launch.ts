// src/commands/launch.ts — rofi drun/run app launcher (moved from
// polyframes; the autostart's APPLAUNCHER points here). Extra args are
// passed through to rofi.
import { defineCommand } from "@bunli/core";
import { spawnSync } from "node:child_process";

import { execute } from "../runner/runner.js";

export default defineCommand({
    name: "launch" as never,
    description:
        "Rofi drun/run app launcher (the autostart APPLAUNCHER; callers invoke it, it prompts on its own)",
    // the executor tensor — the rofi spawn is the machine (the child's
    // status resolves to the exit code; the runner exits on nonzero)
    handler: async ({ positional }) => {
        await execute({
            verb: "launch",
            subjects: { args: positional.join(" ") },
            machine: async () => {
                // the dots spawn env: WAYLAND_DISPLAY stripped (WSLg's socket
                // makes dual-backend rofi abort), DISPLAY defaulted (the WSL2
                // convention)
                const { WAYLAND_DISPLAY: _strip, ...env } = process.env;
                env.DISPLAY = process.env.DISPLAY || "localhost:0.0";
                const r = spawnSync("rofi", [
                    "-modi", "drun,run",
                    "-show", "drun",
                    "-theme", `${process.env.HOME}/.config/rofi/launcher.rasi`,
                    // launcher.rasi sets auto-select true for the script-mode
                    // menus (pre-highlighted row); the app launcher must not
                    // fire when a filter leaves a single entry.
                    "-no-auto-select",
                    ...positional,
                ], { env, stdio: "inherit" });
                return r.status ?? 1;
            },
        });
    },
});
