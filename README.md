# wwatch-cli

Poll an address balance over a stub JSON-RPC endpoint and log every move. Node standard library only, no runtime dependencies.

node --experimental-strip-types src/cli.ts 0x1111111111111111111111111111111111111111 --rpc http://localhost:8545 --interval 2000

`--samples 3` gives a short CI-friendly run, `--once` reads a single time, and `--threshold 0.1` ignores dust below a tenth of an ether.

Balance deltas print as `delta +0.5 eth, now 1.5 eth`; a failed poll logs and the watcher keeps going. Run the tests with `node --experimental-strip-types --test tests/*.test.ts`.

MIT licensed.
