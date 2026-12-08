import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { closeDb } from "../src/db/index";
import { scoreObscurity } from "./lib/obscurity";

/** CLI wrapper: score every artist, then print the distribution. */

async function main() {
  const summary = await scoreObscurity();
  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
