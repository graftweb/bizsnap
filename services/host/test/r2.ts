/** An R2Bucket in memory: put, get, head, list and delete. */
export function createR2(): R2Bucket {
  const objects = new Map<string, Uint8Array>();
  const toBytes = async (v: unknown): Promise<Uint8Array> => {
    if (v instanceof Uint8Array) return new Uint8Array(v);
    if (v instanceof ArrayBuffer) return new Uint8Array(v);
    if (typeof v === "string") return new TextEncoder().encode(v);
    return new Uint8Array(await new Response(v as BodyInit).arrayBuffer());
  };
  return {
    async put(key: string, value: unknown) {
      objects.set(key, await toBytes(value));
      return { key } as R2Object;
    },
    async get(key: string) {
      const data = objects.get(key);
      if (!data) return null;
      return { key, size: data.byteLength, body: new Response(data).body, arrayBuffer: async () => data.slice().buffer, text: async () => new TextDecoder().decode(data) } as unknown as R2ObjectBody;
    },
    async delete(keys: string | string[]) {
      for (const k of Array.isArray(keys) ? keys : [keys]) objects.delete(k);
    },
    async list(o: { prefix?: string } = {}) {
      return { objects: [...objects.keys()].filter((k) => k.startsWith(o.prefix ?? "")).map((key) => ({ key })), truncated: false, delimitedPrefixes: [] };
    },
    async head(key: string) {
      return objects.has(key) ? ({ key } as R2Object) : null;
    },
  } as unknown as R2Bucket;
}
