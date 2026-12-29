/*
 * Where package contents live in R2: the uploaded .bizsnap, and the front ends and static files taken out of it
 * for clients.
 */
export const packageKey = (tenantId: string, id: string, version: string) => `t/${tenantId}/packages/${id}/${version}.bizsnap`;
export const graftKey = (tenantId: string, appId: string, version: string, contentHash: string) => `t/${tenantId}/apps/${appId}/${version}-${contentHash.slice(0, 16)}.graft`;
export const fileKey = (tenantId: string, id: string, version: string, path: string) => `t/${tenantId}/files/${id}/${version}/${path}`;

export async function readBytes(bucket: R2Bucket, key: string): Promise<Uint8Array | undefined> {
  const o = await bucket.get(key);
  return o ? new Uint8Array(await o.arrayBuffer()) : undefined;
}

/** Static files of a package that the catalog serves: assets/ and widget config schemas. */
export function isPublicFile(path: string, schemas: readonly string[]): boolean {
  return path.startsWith("assets/") || schemas.includes(path);
}
