import type { Localized } from "@bizsnap/manifest";

/**
 * A package's text in a language: the exact tag, else the same base language, else English, else the first.
 * The same rule as @bizsnap/manifest's localize, without loading the package checker into the Shell.
 */
export function localize(value: Localized | undefined, lang: string): string {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  const base = lang.split("-")[0];
  return value[lang] ?? Object.entries(value).find(([k]) => k.split("-")[0] === base)?.[1] ?? value.en ?? Object.values(value)[0] ?? "";
}
