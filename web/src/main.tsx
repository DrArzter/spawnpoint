import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { ApiProvider } from "./api/context";
import { composition } from "./auth";
import { currentLocale } from "./i18n";
import { applyAccent, DEFAULT_ACCENT } from "./styles/accent";
import { applyPalette, getStoredPalette } from "./styles/palette";
import { getStoredAccent, getThemePreference, resolveTheme } from "./telegram";
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/shell.css";
import "./styles/components.css";
import "./styles/landing.css";
import "./skins/terminal/terminal.css";
import "./skins/console/styles/index.css";

// The remembered accent is painted before the first frame, not in an effect
// after it: a colour that arrives a frame late is a flash of the default on
// every load. The identity's copy overrides it once the session answers.
document.documentElement.lang = currentLocale();
applyAccent(document.documentElement, getStoredAccent() ?? DEFAULT_ACCENT, resolveTheme(getThemePreference()));
applyPalette(document.documentElement, getStoredPalette());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ApiProvider composition={composition}>
      <App />
    </ApiProvider>
  </StrictMode>,
);
