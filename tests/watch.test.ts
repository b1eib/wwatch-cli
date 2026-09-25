import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { formatWei, hexToBigInt, RpcCallError, RpcClient } from "../src/rpc.ts";
import { parseArgs, parseEth, runWatch, UsageError } from "../src/watch.ts";

const ADDRESS = "0x1111111111111111111111111111111111111111";

function stubClient(values: bigint[]) {
  let index = 0;
  return {
    getBalance: async () => {
      const value = values[Math.min(index, values.length - 1)];
      index += 1;
      return value;
    },
    getBlockNumber: async () => 42,
  };
}

async function withServer(
  handler: (body: { id: number; method: string }) => object,
  run: (url: string) => Promise<void>,
): Promise<void> {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      const body = JSON.parse(raw) as { id: number; method: string };
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, ...handler(body) }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("hex quantities convert to bigint", () => {
  assert.equal(hexToBigInt("0x0"), 0n);
  assert.equal(hexToBigInt("0xde0b6b3a7640000"), 10n ** 18n);
  assert.throws(() => hexToBigInt("1234"), /not a hex quantity/);
});

test("wei formatting trims trailing zeros", () => {
  assert.equal(formatWei(10n ** 18n), "1");
  assert.equal(formatWei(15n * 10n ** 17n), "1.5");
  assert.equal(formatWei(1n), "0");
  assert.equal(formatWei(-25n * 10n ** 17n), "-2.5");
  assert.equal(formatWei(1234567890123456789n, 4), "1.2345");
});

test("eth amounts parse into wei", () => {
  assert.equal(parseEth("0.5"), 5n * 10n ** 17n);
  assert.equal(parseEth("2"), 2n * 10n ** 18n);
  assert.throws(() => parseEth("1e3"), UsageError);
});

test("parseArgs fills defaults", () => {
  const options = parseArgs([ADDRESS]);
  assert.equal(options.rpc, "http://localhost:8545");
  assert.equal(options.intervalMs, 2000);
  assert.equal(options.decimals, 6);
  assert.equal(options.samples, 0);
  assert.equal(options.thresholdWei, 0n);
});

test("parseArgs reads flags", () => {
  const options = parseArgs([
    ADDRESS,
    "--rpc",
    "https://node.local:8545",
    "--interval",
    "500",
    "--decimals",
    "4",
    "--threshold",
    "0.25",
    "--samples",
    "3",
  ]);
  assert.equal(options.rpc, "https://node.local:8545");
  assert.equal(options.intervalMs, 500);
  assert.equal(options.decimals, 4);
  assert.equal(options.thresholdWei, parseEth("0.25"));
  assert.equal(options.samples, 3);
  assert.equal(parseArgs([ADDRESS, "--once"]).samples, 1);
});

test("parseArgs rejects bad input", () => {
  assert.throws(() => parseArgs([]), UsageError);
  assert.throws(() => parseArgs(["0x1234"]), /invalid address/);
  assert.throws(() => parseArgs([ADDRESS, "--interval", "20"]), /interval/);
  assert.throws(() => parseArgs([ADDRESS, "--decimals", "19"]), /decimals/);
  assert.throws(() => parseArgs([ADDRESS, "--nope"]), /unknown flag/);
});

test("client reads balances from a stub rpc", async () => {
  await withServer(
    () => ({ result: "0xde0b6b3a7640000" }),
    async (url) => {
      const client = new RpcClient(url);
      assert.equal(await client.getBalance(ADDRESS), 10n ** 18n);
    },
  );
});

test("client surfaces rpc errors", async () => {
  await withServer(
    () => ({ error: { code: -32000, message: "header not found" } }),
    async (url) => {
      const client = new RpcClient(url);
      await assert.rejects(
        () => client.getBalance(ADDRESS),
        (error: unknown) => {
          assert.ok(error instanceof RpcCallError);
          assert.equal(error.code, -32000);
          return true;
        },
      );
    },
  );
});

test("watcher logs deltas and stops after the sample budget", async () => {
  const lines: string[] = [];
  const client = stubClient([10n ** 18n, 15n * 10n ** 17n, 15n * 10n ** 17n]);
  const options = parseArgs([ADDRESS, "--samples", "3", "--threshold", "0.1"]);
  const code = await runWatch(client, options, (line) => lines.push(line), async () => {});
  assert.equal(code, 0);
  assert.ok(lines.includes("balance 1 eth"));
  assert.ok(lines.includes("delta +0.5 eth, now 1.5 eth"));
  assert.equal(lines.filter((line) => line.startsWith("delta")).length, 1);
});
