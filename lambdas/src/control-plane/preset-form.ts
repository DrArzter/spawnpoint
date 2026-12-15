import type { PresetFormField } from "../../../contract/control-plane.ts";
import { listDependencies, versionListOf, type VersionList } from "./game-versions.ts";

/*
 * The console's preset form, read from a game's preset schema (ADR-0116). The
 * platform names no game and no field: a field with `x-version-list` takes a
 * value from that list; an object with `x-form` is one choice of its
 * `x-labels`, or none, which leaves the object out of the spec.
 */

export type PresetForm = Readonly<{
  fields: readonly PresetFormField[];
  /** Each list field's declared list, by its path. */
  lists: Readonly<Record<string, VersionList>>;
}>;

type Json = Readonly<Record<string, unknown>>;
const record = (value: unknown): Json | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Json : null;
const label = (schema: Json, path: string) => (typeof schema.title === "string" ? schema.title : path);

/** The form a schema describes, or null when it describes none or leaves a required field out. */
export function presetFormOf(schema: unknown, gameId: string): PresetForm | null {
  const root = record(schema);
  const properties = record(root?.properties) ?? {};
  const fields: PresetFormField[] = [];
  const lists: Record<string, VersionList> = {};
  const invalid = () => new Error(`${gameId} preset schema declares an invalid form`);

  function listField(path: string, property: Json) {
    const list = versionListOf(property["x-version-list"], gameId);
    if (list === null) return;
    lists[path] = list;
    fields.push({ path, label: label(property, path), kind: "list", options: [], none: null, dependsOn: listDependencies(list) });
  }

  for (const [name, value] of Object.entries(properties)) {
    const property = record(value) ?? {};
    const modSource = record(property["x-mod-source"]);
    if (modSource !== null) {
      // ADR-0118 section 7: an object that names a mod source is filled from one collection, by its link or id.
      if (typeof modSource.kind !== "string" || modSource.kind === "" || record(record(property.properties)?.collection) === null) throw invalid();
      fields.push({ path: `${name}.collection`, label: label(property, name), kind: "collection", source: modSource.kind, options: [], none: null, dependsOn: [] });
      continue;
    }
    if ("x-version-list" in property) {
      listField(name, property);
      continue;
    }
    const form = record(property["x-form"]);
    if (form === null) continue;
    const inner = record(property.properties) ?? {};
    const choice = choiceField(name, property, form, inner);
    if (choice === null) throw invalid();
    fields.push(choice);
    for (const [innerName, innerValue] of Object.entries(inner)) {
      const innerProperty = record(innerValue);
      if (innerProperty !== null && "x-version-list" in innerProperty) listField(`${name}.${innerName}`, innerProperty);
    }
  }
  if (fields.length === 0) return null;
  return fillsRequired(root?.required, fields) ? { fields, lists } : null;
}

// The form must fill every field the spec requires.
function fillsRequired(requiredValue: unknown, fields: readonly PresetFormField[]): boolean {
  const required = Array.isArray(requiredValue) ? requiredValue : [];
  return required.every((name) => fields.some((field) => field.path === name || field.path.startsWith(`${String(name)}.`)));
}

// null when the object's `x-form` names no choice with a label for each allowed value.
function choiceField(name: string, property: Json, form: Json, inner: Json): PresetFormField | null {
  const choice = typeof form.choice === "string" ? record(inner[form.choice]) : null;
  const labels = record(choice?.["x-labels"]);
  const allowed = Array.isArray(choice?.enum) ? choice.enum : [];
  if (choice === null || labels === null || !Object.entries(labels).every(([option, text]) => allowed.includes(option) && typeof text === "string")) return null;
  return {
    path: `${name}.${form.choice as string}`, label: label(property, name), kind: "choice",
    options: Object.entries(labels).map(([option, text]) => ({ value: option, label: text as string })),
    none: typeof form.none === "string" ? { label: form.none, omits: name } : null, dependsOn: [],
  };
}

/** The value at a dotted path of a spec, when it is a string. */
export function specValue(spec: unknown, path: string): string | undefined {
  let current: unknown = spec;
  for (const part of path.split(".")) current = record(current)?.[part];
  return typeof current === "string" ? current : undefined;
}
