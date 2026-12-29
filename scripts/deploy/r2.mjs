/* R2 objects through the Cloudflare API, for backups: listing and downloading. */

const API = "https://api.cloudflare.com/client/v4";

const objectPath = (key) => key.split("/").map(encodeURIComponent).join("/");

/** Every object of a bucket under a prefix: { key, size, etag, uploaded }. */
export async function listObjects({ accountId, token, bucket, prefix = "", fetch: f = fetch }) {
  const out = [];
  let cursor;
  do {
    const q = new URLSearchParams({ per_page: "1000", ...(prefix ? { prefix } : {}), ...(cursor ? { cursor } : {}) });
    const res = await f(`${API}/accounts/${accountId}/r2/buckets/${encodeURIComponent(bucket)}/objects?${q}`, { headers: { authorization: "Bearer " + token } });
    const body = await res.json().catch(() => undefined);
    if (!res.ok || !body?.success) throw new Error(`listing ${bucket} failed: HTTP ${res.status} ${JSON.stringify(body?.errors ?? body ?? "").slice(0, 300)}`);
    for (const o of body.result ?? []) out.push({ key: o.key, size: o.size, etag: o.etag, uploaded: o.last_modified ?? o.uploaded });
    cursor = body.result_info?.is_truncated ? body.result_info.cursor : undefined;
  } while (cursor);
  return out;
}

/** The bytes of one object. */
export async function getObject({ accountId, token, bucket, key, fetch: f = fetch }) {
  const res = await f(`${API}/accounts/${accountId}/r2/buckets/${encodeURIComponent(bucket)}/objects/${objectPath(key)}`, { headers: { authorization: "Bearer " + token } });
  if (!res.ok) throw new Error(`downloading ${key} failed: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** A file name for a backup taken at `date`: 2026-12-29T13-05-00Z. */
export const stamp = (date) => date.toISOString().replace(/\.\d+Z$/, "Z").replace(/:/g, "-");
