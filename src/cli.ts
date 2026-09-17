import { pathToFileURL } from "node:url";
import { RpcClient } from "./rpc.ts";
import { parseArgs, runWatch, UsageError, USAGE } from "./watch.ts";

export async function main(
  argv: string[],
  log: (line: string) => void = console.log,
): Promise<number> {
  if (argv.length === 0 || argv.includes("-h") || argv.includes("--help")) {
    log(USAGE);
    return argv.length === 0 ? 2 : 0;
  }
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (error instanceof UsageError) {
      log(`error: ${error.message}`);
      log(USAGE);
      return 2;
    }
    throw error;
  }
  const client = new RpcClient(options.rpc);
  return runWatch(client, options, log);
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
