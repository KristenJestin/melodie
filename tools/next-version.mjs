// The version semantic-release would release from the clone in the current folder, on its current
// branch, with its `.releaserc.json`; an empty line when it would release nothing. A dry run with
// the commit analysis alone: no notes, no GitHub, nothing written. `tools/beta-version.sh` calls it.
import { readFileSync } from "node:fs";
import semanticRelease from "semantic-release";

const config = JSON.parse(readFileSync(".releaserc.json", "utf8"));
const plugins = config.plugins.filter((plugin) => [plugin].flat()[0] === "@semantic-release/commit-analyzer");
const result = await semanticRelease(
  { ...config, plugins, dryRun: true, ci: false },
  { stdout: process.stderr, stderr: process.stderr },
);
console.log(result ? result.nextRelease.version : "");
