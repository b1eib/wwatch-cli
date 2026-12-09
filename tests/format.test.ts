import assert from "node:assert/strict";
import test from "node:test";
import { formatWei } from "../src/rpc.ts";
import { parseEth } from "../src/watch.ts";

test("formatWei respects the decimal budget", () => {
  assert.equal(formatWei(0n), "0");
  assert.equal(formatWei(10n ** 17n, 2), "0.1");
  assert.equal(formatWei(999n, 2), "0");
  assert.equal(formatWei(123456789012345678n, 18), "0.123456789012345678");
});

test("parseEth handles whole and fractional amounts", () => {
  assert.equal(parseEth(" 1.25 "), 125n * 10n ** 16n);
  assert.equal(parseEth("0"), 0n);
  assert.throws(() => parseEth("1.1234567890123456789"), /invalid eth amount/);
});
