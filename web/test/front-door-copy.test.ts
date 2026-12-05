import assert from "node:assert/strict";
import test from "node:test";

import { en } from "../src/i18n/en.ts";
import { ru } from "../src/i18n/ru.ts";

// Owner rule for front door copy: say what a person gets, in plain words. No setup conditions, no "optional", no
// implementation terms, and a sign-in way that is not offered is not mentioned.
const BANNED: Readonly<Record<string, readonly RegExp[]>> = {
  en: [/optional/i, /set up/i, /control plane/i, /\bS3\b/, /checksum/i, /immutable/i, /generation/i, /adapter/i, /\bRCON\b/, /\bOIDC\b/, /client ID/i, /\btoken\b/i, /\bAPI\b/],
  ru: [/необязател/i, /панель управления/i, /\bS3\b/, /контрольн\S* сумм/i, /неизменяем/i, /поколени/i, /адаптер/i, /\bRCON\b/, /\bOIDC\b/, /client ID/i, /токен/i, /\bAPI\b/],
};

test("front door copy (landing, sign-in, registration, join) names no setup condition and no implementation term, in en and ru", () => {
  for (const [locale, catalogue] of [["en", en], ["ru", ru]] as const) {
    for (const [id, value] of Object.entries(catalogue)) {
      if (!/^(landing|signin|join|register)\./.test(id)) continue;
      const texts = typeof value === "string" ? [value] : Object.values(value as Record<string, string>);
      for (const text of texts) for (const pattern of BANNED[locale]!) assert.doesNotMatch(text, pattern, `${locale} ${id}: "${text}"`);
    }
  }
});
