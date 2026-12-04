import assert from "node:assert/strict";
import test from "node:test";

import { defaultAppearance, validateAppearance } from "../src/access/appearance.ts";

test("nothing chosen means the system theme, the shipped blue and the Iris palette", () => {
  assert.deepEqual(defaultAppearance(), { theme: "system", accent: "#1a73e8", palette: "iris" });
});

test("a full preference is accepted and the colour is normalised", () => {
  assert.deepEqual(validateAppearance({ theme: "dark", accent: "#FF6666", palette: "winter" }), { theme: "dark", accent: "#ff6666", palette: "winter" });
});

test("a preference stored before palettes reads as Iris, so nobody's console changes", () => {
  assert.deepEqual(validateAppearance({ theme: "dark", accent: "#ff6666" }), { theme: "dark", accent: "#ff6666", palette: "iris" });
});

test("every palette the console draws is accepted, and an unknown one is refused", () => {
  for (const palette of ["iris", "autumn", "winter", "spring", "summer"]) {
    assert.equal(validateAppearance({ theme: "light", accent: "#1a73e8", palette })?.palette, palette);
  }
  for (const palette of ["default", "Autumn", "", 3, null]) {
    assert.equal(validateAppearance({ theme: "light", accent: "#1a73e8", palette }), null, String(palette));
  }
});

test("a theme the console cannot render is refused", () => {
  assert.equal(validateAppearance({ theme: "sepia", accent: "#1a73e8" }), null);
});

test("anything that is not a six-digit hex colour is refused", () => {
  for (const accent of ["blue", "#abc", "#12345g", "", "rgb(0,0,0)"]) {
    assert.equal(validateAppearance({ theme: "light", accent }), null, accent);
  }
});

test("a half preference is refused rather than merged", () => {
  assert.equal(validateAppearance({ theme: "dark" }), null);
  assert.equal(validateAppearance({ accent: "#1a73e8" }), null);
});

test("an unknown key is refused, so a typo cannot be stored and forgotten", () => {
  assert.equal(validateAppearance({ theme: "dark", accent: "#1a73e8", density: "compact" }), null);
});
