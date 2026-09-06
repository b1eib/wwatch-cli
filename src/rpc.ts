export type RpcFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export class RpcCallError extends Error {
  code: number;

  constructor(message: string, code: number) {
    super(message);
    this.name = "RpcCallError";
    this.code = code;
  }
}

const WEI_PER_ETHER = 10n ** 18n;

export function hexToBigInt(value: string): bigint {
  const trimmed = value.trim();
  if (!/^0x[0-9a-fA-F]+$/.test(trimmed)) {
    throw new Error(`not a hex quantity: ${value}`);
  }
  return BigInt(trimmed);
}

export function formatWei(wei: bigint, decimals = 6): string {
  const negative = wei < 0n;
  const abs = negative ? -wei : wei;
  const whole = abs / WEI_PER_ETHER;
  const frac = abs % WEI_PER_ETHER;
  const digits = frac.toString().padStart(18, "0").slice(0, decimals).replace(/0+$/, "");
  const sign = negative ? "-" : "";
  return digits.length > 0 ? `${sign}${whole}.${digits}` : `${sign}${whole}`;
}

export class RpcClient {
  url: string;
  fetchImpl: RpcFetch;
  nextId: number;

  constructor(url: string, fetchImpl?: RpcFetch) {
    this.url = url;
    this.fetchImpl = fetchImpl ?? (globalThis.fetch as unknown as RpcFetch);
    this.nextId = 1;
  }

  async request(method: string, params: unknown[]): Promise<unknown> {
    const id = this.nextId;
    this.nextId += 1;
    const body = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    let response;
    try {
      response = await this.fetchImpl(this.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new RpcCallError(`transport failure: ${message}`, -1);
    }
    if (!response.ok) {
      throw new RpcCallError(`http ${response.status} from rpc endpoint`, response.status);
    }
    const payload = (await response.json()) as {
      result?: unknown;
      error?: { code: number; message: string };
    };
    if (payload.error) {
      throw new RpcCallError(payload.error.message, payload.error.code);
    }
    if (payload.result === undefined) {
      throw new RpcCallError("rpc response missing result", -2);
    }
    return payload.result;
  }

  async getBalance(address: string): Promise<bigint> {
    const result = await this.request("eth_getBalance", [address, "latest"]);
    if (typeof result !== "string") {
      throw new RpcCallError("eth_getBalance returned a non-string result", -3);
    }
    return hexToBigInt(result);
  }

  async getBlockNumber(): Promise<number> {
    const result = await this.request("eth_blockNumber", []);
    if (typeof result !== "string") {
      throw new RpcCallError("eth_blockNumber returned a non-string result", -3);
    }
    const value = hexToBigInt(result);
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new RpcCallError("block number out of range", -4);
    }
    return Number(value);
  }
}
