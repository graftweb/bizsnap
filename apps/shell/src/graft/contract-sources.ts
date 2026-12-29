/**
 * The TypeScript source of each Shell contract by namespace, from @bizsnap/sdk's contracts.ts: what comes after the contract before
 * it (its option and result types) up to the end of its defineContract. Published with the contracts, it is what
 * describeForAI shows an assistant that builds an app for the Shell.
 */
export function contractSources(source: string): Map<string, string> {
  const out = new Map<string, string>();
  const start = /^export const \w+ = defineContract\("([^"]+)"/gm;
  let from = source.search(/^\/\*\*|^export /m);
  if (from < 0) from = 0;
  for (let m = start.exec(source); m; m = start.exec(source)) {
    const end = source.indexOf("\n});", m.index);
    if (end < 0) break;
    const stop = end + "\n});".length;
    out.set(m[1]!, source.slice(from, stop).trim() + "\n");
    from = stop;
  }
  return out;
}
