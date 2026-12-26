/** The part of JSON Schema the tools use, and a check that explains mistakes in sentences an agent can act on. */
export type Schema = {
  type?: "string" | "integer" | "number" | "boolean" | "object" | "array"; description?: string; default?: unknown;
  enum?: readonly string[]; pattern?: string; minLength?: number; maxLength?: number; minimum?: number; maximum?: number;
  items?: Schema; minItems?: number; maxItems?: number;
  properties?: Record<string, Schema>; required?: string[]; additionalProperties?: boolean | Schema;
};

const kindOf = (v: unknown) => v === null ? "null" : Array.isArray(v) ? "array" : typeof v;

/** The first mistake, or nothing. */
export function check(s: Schema, value: unknown, name = ""): string | undefined {
  const it = name ? `"${name}"` : "The input", kind = kindOf(value), under = (k: string) => name ? `${name}.${k}` : k;
  if (s.type && (s.type === "integer" ? !Number.isInteger(value) : kind !== s.type)) return `${it} must be ${/^[aio]/.test(s.type) ? "an" : "a"} ${s.type}, not ${kind === "number" ? value : kind}.`;
  if (s.enum && !s.enum.includes(value as string)) return `${it} must be one of: ${s.enum.join(", ")}.`;
  if (typeof value === "string") {
    if (value.trim().length < (s.minLength ?? 0)) return `${it} must not be empty.`;
    if (value.length > (s.maxLength ?? Infinity)) return `${it} is too long: at most ${s.maxLength} characters.`;
    if (s.pattern && !new RegExp(s.pattern).test(value)) return `${it} is not in the right form. ${s.description ?? ""}`.trim();
  }
  if (typeof value === "number" && (value < (s.minimum ?? -Infinity) || value > (s.maximum ?? Infinity))) return `${it} must be from ${s.minimum} to ${s.maximum}.`;
  if (Array.isArray(value)) {
    if (value.length < (s.minItems ?? 0)) return `${it} must have at least ${s.minItems} entries.`;
    if (value.length > (s.maxItems ?? Infinity)) return `${it} can have at most ${s.maxItems} entries.`;
    if (s.items) for (const [i, v] of value.entries()) { const wrong = check(s.items, v, `${name}[${i}]`); if (wrong) return wrong; }
  } else if (kind === "object") {
    const own = value as Record<string, unknown>, known = s.properties ?? {};
    for (const k of s.required ?? []) if (own[k] === undefined) return `"${under(k)}" is missing. ${known[k]?.description ?? ""}`.trim();
    for (const [k, v] of Object.entries(own)) {
      const rule = Object.hasOwn(known, k) ? known[k]! : s.additionalProperties;
      if (rule === false) return `There is no "${under(k)}" here. Possible: ${Object.keys(known).join(", ") || "nothing"}.`;
      if (typeof rule === "object") { const wrong = check(rule, v, under(k)); if (wrong) return wrong; }
    }
  }
}
