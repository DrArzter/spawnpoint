/*
 * The JSON Schema subset a game's preset.schema.json may use (ADR-0116). The
 * API and the builders (through the builder CLI) both check with it, so the API
 * refuses what the builder would refuse. An unknown keyword is an error; `x-*`
 * keys and annotations are allowed.
 */

const ANNOTATIONS = new Set(["$schema", "$id", "$comment", "title", "description", "examples", "default"]);
const KEYWORDS = new Set(["type", "const", "enum", "pattern", "minLength", "maxLength", "minimum",
  "exclusiveMinimum", "maximum", "required", "properties", "additionalProperties", "dependentRequired",
  "items", "minItems", "uniqueItems", "allOf", "anyOf", "not", "if", "then", "else"]);

type Schema = boolean | Readonly<Record<string, unknown>>;
type JsonObject = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is JsonObject => typeof value === "object" && value !== null && !Array.isArray(value);

// Equal as JSON values, whatever the key order.
function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => same(item, b[index]));
  }
  if (isObject(a) || isObject(b)) {
    if (!isObject(a) || !isObject(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => key in b && same(a[key], b[key]));
  }
  return a === b;
}

function typeIs(value: unknown, type: unknown): boolean {
  switch (type) {
    case "integer": return typeof value === "number" && Number.isInteger(value);
    case "number": return typeof value === "number";
    case "string": return typeof value === "string";
    case "boolean": return typeof value === "boolean";
    case "null": return value === null;
    case "array": return Array.isArray(value);
    case "object": return isObject(value);
    default: return false;
  }
}

// jq orders keys by code point, not by locale.
const byCodePoint = (a: string, b: string) => {
  if (a < b) return -1;
  return a > b ? 1 : 0;
};

// A string's length in code points, as jq counts it.
const codePoints = (value: string) => [...value].length;

function stringErrors(value: string, schema: JsonObject, path: string): string[] {
  const errors: string[] = [];
  if (typeof schema.pattern === "string" && !new RegExp(schema.pattern, "u").test(value)) errors.push(`${path}: does not match ${schema.pattern}`);
  if (typeof schema.minLength === "number" && codePoints(value) < schema.minLength) errors.push(`${path}: shorter than ${schema.minLength}`);
  if (typeof schema.maxLength === "number" && codePoints(value) > schema.maxLength) errors.push(`${path}: longer than ${schema.maxLength}`);
  return errors;
}

function numberErrors(value: number, schema: JsonObject, path: string): string[] {
  const errors: string[] = [];
  if (typeof schema.minimum === "number" && value < schema.minimum) errors.push(`${path}: below ${schema.minimum}`);
  if (typeof schema.exclusiveMinimum === "number" && value <= schema.exclusiveMinimum) errors.push(`${path}: not above ${schema.exclusiveMinimum}`);
  if (typeof schema.maximum === "number" && value > schema.maximum) errors.push(`${path}: above ${schema.maximum}`);
  return errors;
}

function objectErrors(value: JsonObject, schema: JsonObject, path: string): string[] {
  const properties = isObject(schema.properties) ? schema.properties : {};
  return [
    ...requiredErrors(value, schema, path),
    ...propertyErrors(value, properties, path),
    ...additionalErrors(value, schema, properties, path),
    ...dependentErrors(value, schema, path),
  ];
}

function requiredErrors(value: JsonObject, schema: JsonObject, path: string): string[] {
  const errors: string[] = [];
  for (const key of Array.isArray(schema.required) ? schema.required : []) {
    if (typeof key === "string" && !(key in value)) errors.push(`${path}.${key}: required`);
  }
  return errors;
}

function propertyErrors(value: JsonObject, properties: JsonObject, path: string): string[] {
  const errors: string[] = [];
  for (const [key, part] of Object.entries(properties)) {
    if (key in value) errors.push(...schemaErrors(value[key], part as Schema, `${path}.${key}`));
  }
  return errors;
}

function additionalErrors(value: JsonObject, schema: JsonObject, properties: JsonObject, path: string): string[] {
  const errors: string[] = [];
  if ("additionalProperties" in schema) {
    for (const key of Object.keys(value).filter((key) => !(key in properties)).sort(byCodePoint)) {
      errors.push(...schemaErrors(value[key], schema.additionalProperties as Schema, `${path}.${key}`));
    }
  }
  return errors;
}

function dependentErrors(value: JsonObject, schema: JsonObject, path: string): string[] {
  const errors: string[] = [];
  for (const [key, needed] of Object.entries(isObject(schema.dependentRequired) ? schema.dependentRequired : {})) {
    if (!(key in value) || !Array.isArray(needed)) continue;
    for (const name of needed) if (typeof name === "string" && !(name in value)) errors.push(`${path}.${name}: required with ${key}`);
  }
  return errors;
}

function arrayErrors(value: unknown[], schema: JsonObject, path: string): string[] {
  const errors: string[] = [];
  if ("items" in schema) value.forEach((item, index) => errors.push(...schemaErrors(item, schema.items as Schema, `${path}[${index}]`)));
  if (typeof schema.minItems === "number" && value.length < schema.minItems) errors.push(`${path}: fewer than ${schema.minItems} items`);
  if (schema.uniqueItems === true && value.some((item, index) => value.findIndex((other) => same(other, item)) !== index)) errors.push(`${path}: items repeat`);
  return errors;
}

function keywordErrors(schema: JsonObject, path: string): string[] {
  return Object.keys(schema)
    .filter((key) => !ANNOTATIONS.has(key) && !KEYWORDS.has(key) && !key.startsWith("x-"))
    .map((key) => `${path}: unsupported schema keyword ${key}`);
}

function basicErrors(value: unknown, schema: JsonObject, path: string): string[] {
  const errors: string[] = [];
  if ("type" in schema) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((type) => typeIs(value, type))) errors.push(`${path}: must be ${types.join(" or ")}`);
  }
  if ("const" in schema && !same(value, schema.const)) errors.push(`${path}: must be ${JSON.stringify(schema.const)}`);
  if (Array.isArray(schema.enum) && !schema.enum.some((option) => same(option, value))) {
    errors.push(`${path}: must be one of ${schema.enum.map((option) => JSON.stringify(option)).join(", ")}`);
  }
  return errors;
}

// The keywords that apply to one kind of value.
function kindErrors(value: unknown, schema: JsonObject, path: string): string[] {
  const errors: string[] = [];
  if (typeof value === "string") errors.push(...stringErrors(value, schema, path));
  if (typeof value === "number") errors.push(...numberErrors(value, schema, path));
  if (isObject(value)) errors.push(...objectErrors(value, schema, path));
  if (Array.isArray(value)) errors.push(...arrayErrors(value, schema, path));
  return errors;
}

function combinationErrors(value: unknown, schema: JsonObject, path: string): string[] {
  const errors: string[] = [];
  for (const part of Array.isArray(schema.allOf) ? schema.allOf : []) errors.push(...schemaErrors(value, part as Schema, path));
  if (Array.isArray(schema.anyOf) && schema.anyOf.every((part) => schemaErrors(value, part as Schema, path).length > 0)) {
    errors.push(`${path}: matches none of its choices`);
  }
  if ("not" in schema && schemaErrors(value, schema.not as Schema, path).length === 0) errors.push(`${path}: matches a shape it must not have`);
  if ("if" in schema) {
    const branch = schemaErrors(value, schema.if as Schema, path).length === 0 ? schema.then : schema.else;
    if (branch !== undefined) errors.push(...schemaErrors(value, branch as Schema, path));
  }
  return errors;
}

/** Every way `value` breaks `schema`, as `path: problem` lines; empty when it fits. */
export function schemaErrors(value: unknown, schema: Schema, path: string): string[] {
  if (schema === true) return [];
  if (schema === false) return [`${path}: not allowed`];
  return [
    ...keywordErrors(schema, path),
    ...basicErrors(value, schema, path),
    ...kindErrors(value, schema, path),
    ...combinationErrors(value, schema, path),
  ];
}

const SUBSCHEMA_MAPS = ["properties"];
const SUBSCHEMA_LISTS = ["allOf", "anyOf"];
const SUBSCHEMAS = ["additionalProperties", "items", "not", "if", "then", "else"];

/** Every keyword in `schema` and its subschemas that `schemaErrors` does not know, as `path: keyword` lines. */
export function unsupportedKeywords(schema: Schema, path: string): string[] {
  if (!isObject(schema)) return [];
  const found = Object.keys(schema)
    .filter((key) => !ANNOTATIONS.has(key) && !KEYWORDS.has(key) && !key.startsWith("x-"))
    .map((key) => `${path}: ${key}`);
  for (const key of SUBSCHEMAS) if (key in schema) found.push(...unsupportedKeywords(schema[key] as Schema, `${path}.${key}`));
  for (const key of SUBSCHEMA_MAPS) {
    for (const [name, part] of Object.entries(isObject(schema[key]) ? schema[key] : {})) found.push(...unsupportedKeywords(part as Schema, `${path}.${key}.${name}`));
  }
  for (const key of SUBSCHEMA_LISTS) {
    const parts = schema[key];
    if (Array.isArray(parts)) parts.forEach((part, index) => found.push(...unsupportedKeywords(part as Schema, `${path}.${key}.${index}`)));
  }
  return found;
}
