import { describe, expect, it } from "vitest";
import { fieldsOf, rawOf, readConfig } from "../src/dashboard/schema-form";

const schema = {
  type: "object",
  required: ["label"],
  properties: {
    label: { type: "string", title: "Label", maxLength: 10 },
    count: { type: "integer", minimum: 1, maximum: 9, default: 3 },
    stage: { enum: ["open", "won"], enumNames: ["Open", "Won"] },
    compact: { type: "boolean" },
    nested: { type: "object" },
  },
};

describe("schema form", () => {
  it("makes fields of the simple top-level properties", () => {
    expect(fieldsOf(schema).map((f) => [f.key, f.type, f.required])).toEqual([
      ["label", "string", true],
      ["count", "integer", false],
      ["stage", "enum", false],
      ["compact", "boolean", false],
    ]);
    expect(fieldsOf("nope")).toEqual([]);
  });

  it("reads the form's values with the schema's rules", () => {
    const fields = fieldsOf(schema);
    expect(rawOf(fields, { label: "Deals" })).toEqual({ label: "Deals", count: "3", stage: "", compact: false });
    expect(readConfig(fields, { label: "Deals", count: "4", stage: "won", compact: true })).toEqual({ value: { label: "Deals", count: 4, stage: "won", compact: true }, errors: {} });
    expect(readConfig(fields, { label: "", count: "2.5", stage: "lost" }).errors).toEqual({ label: "required", count: "integer", stage: "option" });
    expect(readConfig(fields, { label: "x".repeat(11), count: "10" }).errors).toEqual({ label: "maxLength", count: "maximum" });
  });
});
