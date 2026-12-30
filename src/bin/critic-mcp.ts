#!/usr/bin/env node
import { runCli } from "../cli/cli.js";

runCli(process.argv.slice(2))
  .then((code) => {
    if (code !== 0) {
      process.exitCode = code;
    }
  })
  .catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`critic-mcp error: ${msg}\n`);
    process.exitCode = 2;
  });
