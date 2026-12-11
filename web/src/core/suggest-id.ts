/*
 * The id a form suggests from what a person already typed, so nobody has to
 * know what an id is: the name in plain Latin letters, then the extra words
 * the form offers (a chosen loader, say), then a number, until no other item
 * has it. The person may still type their own.
 */

const CYRILLIC: Readonly<Record<string, string>> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m",
  н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch",
  ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya", і: "i", ї: "yi", є: "ye", ґ: "g",
};

const MAX = 32;

/** Lower-case Latin letters, digits and single hyphens; accents dropped, Cyrillic written in Latin letters. */
export function slugOf(text: string): string {
  // Cyrillic first: decomposing й would leave и.
  const latin = [...text.toLowerCase().normalize("NFC")].map((char) => CYRILLIC[char] ?? char).join("").normalize("NFKD").replaceAll(/\p{M}/gu, "");
  return trimHyphens(latin.replaceAll(/[^a-z0-9]+/g, "-"));
}

// A loop, not /^-+|-+$/, which backtracks on a long run of hyphens.
function trimHyphens(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && text[start] === "-") start += 1;
  while (end > start && text[end - 1] === "-") end -= 1;
  return text.slice(start, end);
}

// Cut at a hyphen where one is near the end, so a word is not cut in half.
function fit(slug: string, room: number): string {
  if (slug.length <= room) return slug;
  const cut = slug.slice(0, room);
  const hyphen = cut.lastIndexOf("-");
  return trimHyphens(hyphen >= room / 2 ? cut.slice(0, hyphen) : cut);
}

export type IdRule = Readonly<{
  /** The ids already in use. */
  taken: ReadonlySet<string>;
  /** Whether the API takes an id. */
  valid: (id: string) => boolean;
  /** Put first when the name gives no valid start, such as a name that begins with a digit for an id that may not. */
  prefix: string;
}>;

/** The simplest free id for a name, or "" when the name has no letter or digit. */
export function suggestId(name: string, extras: readonly string[], rule: IdRule): string {
  let base = slugOf(name);
  if (base === "") return "";
  if (!rule.valid(fit(base, MAX))) base = `${rule.prefix}-${base}`;
  const free = (id: string) => id !== "" && rule.valid(id) && !rule.taken.has(id);
  let candidate = fit(base, MAX);
  if (free(candidate)) return candidate;
  for (const extra of extras.map(slugOf).filter((word) => word !== "" && !base.split("-").includes(word))) {
    const added = `${fit(base, MAX - extra.length - 1)}-${extra}`;
    if (free(added)) return added;
    base = `${base}-${extra}`;
  }
  candidate = fit(base, MAX - 3);
  for (let number = 2; number < 100; number += 1) {
    if (free(`${candidate}-${number}`)) return `${candidate}-${number}`;
  }
  return `${candidate}-${Date.now().toString(36).slice(-2)}`;
}
