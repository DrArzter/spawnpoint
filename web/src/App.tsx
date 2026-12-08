import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";

import { useApi } from "./api/context";
import type { AuthState } from "./api/contract";
import { SnackbarProvider } from "./components/ui/Snackbar";
import { TipLayer } from "./components/ui/TipLayer";
import { ConsoleRoot } from "./core/Console";
import { CONSOLE_HOME_HASH, isLandingHash, isRootHash, readAccessInvitationRoute, readEmailActionRoute, readMcpConnectRoute } from "./routing";
import { AuthScreen } from "./screens/AuthScreen";
import { EmailActionScreen } from "./screens/EmailActionScreen";
import { JoinScreen } from "./screens/JoinScreen";
import { LandingScreen } from "./screens/LandingScreen";
import { ConnectScreen } from "./screens/ConnectScreen";
import { useBootCard } from "./shell/hooks";
import { allowedSkins, chooseSkin, currentSkinId, isEnabledSkin, skinChoices, tipLook, wearOnDocument, wearSkin } from "./skins";
import { t } from "./i18n";

// The gate in front of the console: who is here, and which door they came
// through. The console itself is bones under a skin (core/Console.tsx).
export function App() {
  const api = useApi();
  const [auth, setAuth] = useState<AuthState>({ status: "loading" });
  const [atLanding, setAtLanding] = useState(() => isLandingHash());
  const [joinToken, setJoinToken] = useState(() => readAccessInvitationRoute());
  const [connectRequest, setConnectRequest] = useState(() => readMcpConnectRoute());
  const { visible: bootVisible, publish } = useBootCard();
  const emailAction = readEmailActionRoute();
  // The flags may narrow the build's faces once the session says so (ADR-0107);
  // a face they leave out gives way to the default in place, without a reload.
  const flaggedSkins = auth.status === "authenticated" && auth.session.state === "active" ? auth.session.skins : null;
  const allowed = useMemo(() => allowedSkins(flaggedSkins), [flaggedSkins]);
  const skin = useMemo(() => chooseSkin(allowed), [allowed]);
  const looks = useMemo(() => ({ current: currentSkinId(allowed), options: skinChoices(allowed), wear: (id: string) => { if (isEnabledSkin(id, allowed)) wearSkin(id); } }), [allowed]);

  useEffect(() => {
    let active = true;
    api.restoreSession()
      .then((state) => publish(() => {
        if (!active) return;
        setAuth(state);
        // Arriving at the bare root with a session already in hand means the
        // console, not the front door: the Mini App opens that way every time,
        // and so does a browser that still holds its refresh cookie. The front
        // door keeps its own address at `#/welcome`.
        if (state.status === "authenticated" && state.session.state === "active" && isRootHash()) {
          window.history.replaceState(null, "", CONSOLE_HOME_HASH);
          setAtLanding(false);
        }
      }))
      .catch((error: unknown) => publish(() => {
        if (!active) return;
        setAuth({ status: "error", message: error instanceof Error ? error.message : t("shell.signInFailed") });
      }));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const onChange = () => { setAtLanding(isLandingHash()); setJoinToken(readAccessInvitationRoute()); setConnectRequest(readMcpConnectRoute()); };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);

  // The boot and the console wear the chosen face; the front door, the join
  // and email screens never do. Decided here, once, for every surface.
  const consoleSurface = emailAction === null && joinToken === null && connectRequest === null
    && (auth.status === "loading" || (!atLanding && auth.status === "authenticated" && auth.session.state === "active"));
  useLayoutEffect(() => { wearOnDocument(skin.id, consoleSurface); }, [skin, consoleSurface]);

  // A sign-in started on the front door ends in the console; an account that
  // holds no role yet lands on the card that asks for one.
  const handleAuth = useCallback((state: AuthState) => {
    setAuth(state);
    if (state.status === "authenticated" && isLandingHash()) window.location.hash = CONSOLE_HOME_HASH;
  }, []);

  // The session is settled before anything else is drawn. Deciding later is what
  // made the front door appear first and then rearrange itself: a sign-in button
  // arriving from nowhere, or a jump into the console a beat after landing.
  const screen = (() => {
    if (emailAction !== null) return <EmailActionScreen action={emailAction} onAuth={handleAuth} />;
    if (joinToken !== null) return <JoinScreen auth={auth} onAuth={handleAuth} proof={joinToken.proof} token={joinToken.token} />;
    if (connectRequest !== null && auth.status !== "loading") return <ConnectScreen auth={auth} onAuth={handleAuth} request={connectRequest} />;
    if (auth.status === "loading") {
      return bootVisible ? <skin.Boot model={{ title: t("common.checkingSession") }} /> : null;
    }
    if (atLanding) return <LandingScreen auth={auth} onChange={handleAuth} />;
    if (auth.status !== "authenticated") return <LandingScreen auth={auth} onChange={handleAuth} />;
    if (auth.session.state !== "active") return <AuthScreen auth={auth} onChange={handleAuth} />;
    return <SnackbarProvider render={skin.renderSnackbar}><ConsoleRoot continuesBootCard={bootVisible} looks={looks} session={auth.session} skin={skin} /></SnackbarProvider>;
  })();
  // One tooltip layer for every surface; the face gives only its look.
  return <>{screen}<TipLayer look={tipLook(skin.id, consoleSurface)} /></>;
}
