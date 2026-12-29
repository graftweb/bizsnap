/*
 * A widget's settings form from its JSON Schema (bizsnap.json widgets[].config.schema): the top-level properties of
 * simple types become fields; anything else is left to the widget's defaults.
 */

export type FieldType = "string" | "number" | "integer" | "boolean" | "enum";

export interface FieldSpec {
  key: string;
  type: FieldType;
  title: string;
  description?: string;
  options?: { value: string | number; label: string }[];
  default?: unknown;
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  required: boolean;
}

type Schema = Record<string, unknown>;

const MAX_FIELDS = 30;

export function fieldsOf(schema: unknown): FieldSpec[] {
  if (!schema || typeof schema !== "object") return [];
  const s = schema as Schema;
  const props = s.properties && typeof s.properties === "object" ? (s.properties as Record<string, Schema>) : {};
  const required = new Set(Array.isArray(s.required) ? (s.required as unknown[]).filter((k): k is string => typeof k === "string") : []);
  const out: FieldSpec[] = [];
  for (const [key, p] of Object.entries(props).slice(0, MAX_FIELDS)) {
    if (!p || typeof p !== "object") continue;
    const title = typeof p.title === "string" ? p.title : key;
    const base = { key, title, required: required.has(key), ...(typeof p.description === "string" ? { description: p.description } : {}), ...(p.default !== undefined ? { default: p.default } : {}) };
    if (Array.isArray(p.enum) && p.enum.every((v) => typeof v === "string" || typeof v === "number")) {
      const labels = Array.isArray(p["enumNames"]) ? (p["enumNames"] as unknown[]) : [];
      out.push({ ...base, type: "enum", options: (p.enum as (string | number)[]).map((value, i) => ({ value, label: typeof labels[i] === "string" ? (labels[i] as string) : String(value) })) });
    } else if (p.type === "string") {
      out.push({ ...base, type: "string", ...(typeof p.maxLength === "number" ? { maxLength: p.maxLength } : {}) });
    } else if (p.type === "number" || p.type === "integer") {
      out.push({ ...base, type: p.type, ...(typeof p.minimum === "number" ? { minimum: p.minimum } : {}), ...(typeof p.maximum === "number" ? { maximum: p.maximum } : {}) });
    } else if (p.type === "boolean") {
      out.push({ ...base, type: "boolean" });
    }
  }
  return out;
}

export type FieldError = "required" | "number" | "integer" | "minimum" | "maximum" | "maxLength" | "option";

/** The settings from the form's raw values (strings from inputs, booleans from checkboxes), or what is wrong. */
export function readConfig(fields: FieldSpec[], raw: Record<string, unknown>): { value: Record<string, unknown>; errors: Record<string, FieldError> } {
  const value: Record<string, unknown> = {};
  const errors: Record<string, FieldError> = {};
  for (const f of fields) {
    const v = raw[f.key];
    if (f.type === "boolean") {
      value[f.key] = v === true;
      continue;
    }
    const empty = v === undefined || v === null || v === "";
    if (empty) {
      if (f.required) errors[f.key] = "required";
      continue;
    }
    if (f.type === "string") {
      const s = String(v);
      if (f.maxLength !== undefined && s.length > f.maxLength) errors[f.key] = "maxLength";
      else value[f.key] = s;
    } else if (f.type === "enum") {
      const opt = f.options?.find((o) => String(o.value) === String(v));
      if (!opt) errors[f.key] = "option";
      else value[f.key] = opt.value;
    } else {
      const n = Number(v);
      if (!Number.isFinite(n)) errors[f.key] = "number";
      else if (f.type === "integer" && !Number.isInteger(n)) errors[f.key] = "integer";
      else if (f.minimum !== undefined && n < f.minimum) errors[f.key] = "minimum";
      else if (f.maximum !== undefined && n > f.maximum) errors[f.key] = "maximum";
      else value[f.key] = n;
    }
  }
  return { value, errors };
}

/** Initial raw values: the saved settings, else the schema's defaults. */
export function rawOf(fields: FieldSpec[], config: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const v = config?.[f.key] ?? f.default;
    out[f.key] = f.type === "boolean" ? v === true : v === undefined ? "" : String(v);
  }
  return out;
}
