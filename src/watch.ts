import { formatWei, RpcClient } from "./rpc.ts";

export const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;

export const USAGE = `wwatch <address> [options]

Poll an address balance over JSON-RPC and log deltas.

Options:
  --rpc <url>        endpoint to poll (default http://localhost:8545)
  --interval <ms>    delay between samples, min 100 (default 2000)
  --decimals <n>     display precision, 0-18 (default 6)
  --threshold <eth>  report only moves at or above this amount
  --samples <n>      stop after n samples, 0 means forever (default 0)
  --once             shorthand for --samples 1
  -h, --help         show this text`;

export type WatchOptions = {
  address: string;
  rpc: string;
  intervalMs: number;
  decimals: number;
  thresholdWei: bigint;
  samples: number;
};

export type Logger = (line: string) => void;
export type Sleep = (ms: number) => Promise<void>;
export type BalanceSource = Pick<RpcClient, "getBalance" | "getBlockNumber">;

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function parseEth(value: string): bigint {
  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,18})?$/.test(trimmed)) {
    throw new UsageError(`invalid eth amount: ${value}`);
  }
  const parts = trimmed.split(".");
  const whole = parts[0];
  const frac = parts.length > 1 ? parts[1] : "";
  return BigInt(whole) * 10n ** 18n + BigInt(frac.padEnd(18, "0"));
}

function readValue(argv: string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new UsageError(`${flag} needs a value`);
  }
  return value;
}

export function parseArgs(argv: string[]): WatchOptions {
  const options: WatchOptions = {
    address: "",
    rpc: "http://localhost:8545",
    intervalMs: 2000,
    decimals: 6,
    thresholdWei: 0n,
    samples: 0,
  };
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--once") {
      options.samples = 1;
    } else if (arg === "--rpc") {
      options.rpc = readValue(argv, i, "--rpc");
      i += 1;
    } else if (arg === "--interval") {
      const raw = readValue(argv, i, "--interval");
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed < 100) {
        throw new UsageError(`interval must be an integer >= 100, got ${raw}`);
      }
      options.intervalMs = parsed;
      i += 1;
    } else if (arg === "--decimals") {
      const raw = readValue(argv, i, "--decimals");
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 18) {
        throw new UsageError(`decimals must be an integer between 0 and 18, got ${raw}`);
      }
      options.decimals = parsed;
      i += 1;
    } else if (arg === "--threshold") {
      options.thresholdWei = parseEth(readValue(argv, i, "--threshold"));
      i += 1;
    } else if (arg === "--samples") {
      const raw = readValue(argv, i, "--samples");
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed < 0) {
        throw new UsageError(`samples must be a non-negative integer, got ${raw}`);
      }
      options.samples = parsed;
      i += 1;
    } else if (arg.startsWith("-")) {
      throw new UsageError(`unknown flag: ${arg}`);
    } else {
      positional.push(arg);
    }
  }
  if (positional.length !== 1) {
    throw new UsageError("expected exactly one address");
  }
  if (!ADDRESS_PATTERN.test(positional[0])) {
    throw new UsageError(`invalid address: ${positional[0]}`);
  }
  if (!/^https?:\/\//.test(options.rpc)) {
    throw new UsageError(`rpc url must be http or https: ${options.rpc}`);
  }
  options.address = positional[0];
  return options;
}

export async function runWatch(
  client: BalanceSource,
  options: WatchOptions,
  log: Logger,
  sleep: Sleep = realSleep,
): Promise<number> {
  log(`watching ${options.address} via ${options.rpc}`);
  let head: number | null = null;
  try {
    head = await client.getBlockNumber();
  } catch {
    head = null;
  }
  log(head === null ? "head block unavailable" : `head block ${head}`);
  let previous: bigint | null = null;
  let taken = 0;
  let failures = 0;
  while (options.samples === 0 || taken < options.samples) {
    taken += 1;
    try {
      const balance = await client.getBalance(options.address);
      if (previous === null) {
        log(`balance ${formatWei(balance, options.decimals)} eth`);
      } else {
        const delta = balance - previous;
        const size = delta < 0n ? -delta : delta;
        if (size > 0n && size >= options.thresholdWei) {
          const sign = delta > 0n ? "+" : "-";
          log(`delta ${sign}${formatWei(size, options.decimals)} eth, now ${formatWei(balance, options.decimals)} eth`);
        }
      }
      previous = balance;
    } catch (error) {
      failures += 1;
      const message = error instanceof Error ? error.message : String(error);
      log(`sample ${taken} failed: ${message}`);
    }
    if (options.samples !== 0 && taken >= options.samples) {
      break;
    }
    await sleep(options.intervalMs);
  }
  log(`stopped after ${taken} sample${taken === 1 ? "" : "s"}, ${failures} failed`);
  return taken > 0 && failures === taken ? 1 : 0;
}
