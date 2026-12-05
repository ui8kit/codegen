#!/usr/bin/env node
/**
 * ui8kit-codegen CLI.
 *
 *   generate [--out <dir>] [--runtimes react,svelte,vue,solid,webcomponent,templ,htmltemplate,jinja2,twig,latte,minijinja] [--cn merge|join]
 *                                          --cn join: utils/cn.ts without tailwind-merge (catalog builds; default merge)
 *   specs [--out <file>]                   write the JSON spec export (specs.json)
 *   check                                  validate all brick definitions
 *   list                                   list bricks and parts
 */

import { bricks } from "../../bricks/index";
import { fileStem } from "../domain/model";
import { validateRegistry } from "../domain/validate";
import {
  ALL_RUNTIMES,
  CN_MODES,
  generateFiles,
  type CnMode,
  writeFiles,
  type RuntimeName,
} from "../application/generate";

function parseFlags(args: string[]): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg.startsWith("--")) {
      flags[arg.slice(2)] = args[i + 1] && !args[i + 1]!.startsWith("--") ? args[++i]! : "true";
    }
  }
  return flags;
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);

  switch (command) {
    case "check": {
      validateRegistry(bricks);
      const parts = bricks.reduce((n, b) => n + b.parts.length, 0);
      console.log(`OK: ${bricks.length} bricks, ${parts} parts validated.`);
      return;
    }
    case "specs": {
      const { buildSpecs } = await import("../application/specs");
      const out = flags["out"] ?? "specs.json";
      const { writeFile } = await import("node:fs/promises");
      await writeFile(out, JSON.stringify(buildSpecs(bricks), null, 2) + "\n", "utf8");
      console.log(`Wrote ${out} (${bricks.length} primitives).`);
      return;
    }
    case "list": {
      for (const brick of bricks) {
        console.log(`${brick.id}  (ui/${brick.dir}/${fileStem(brick)}.*)`);
        for (const part of brick.parts) console.log(`  - ${part.name}`);
      }
      return;
    }
    case "generate": {
      const out = flags["out"] ?? "generated";
      const runtimes = flags["runtimes"]
        ? (flags["runtimes"].split(",") as RuntimeName[])
        : ALL_RUNTIMES;
      for (const r of runtimes) {
        if (!ALL_RUNTIMES.includes(r)) throw new Error(`unknown runtime: ${r}`);
      }
      const cn = (flags["cn"] ?? "merge") as CnMode;
      if (!CN_MODES.includes(cn)) throw new Error(`unknown --cn: ${cn} (merge | join)`);
      const files = await generateFiles(bricks, { runtimes, cn });
      await writeFiles(files, out);
      console.log(
        `Generated ${files.length} files for ${runtimes.join(", ")} into ${out}/ (${bricks.length} bricks${cn === "join" ? ", cn join" : ""}).`
      );
      return;
    }
    default:
      console.error("Usage: ui8kit-codegen <generate|specs|check|list> [flags]");
      process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
