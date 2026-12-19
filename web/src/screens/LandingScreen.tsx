import { useEffect, useState } from "react";

import { useApi, useSignInConfig } from "../api/context";
import type { AuthState } from "../api/contract";
import { endSession } from "../api/end-session";
import { SignInMode, SignInPanel } from "../components/SignIn";
import { DoorPage } from "./DoorPage";
import { BuildChain, Evening, HeroWorld, Rules, Shelf, StageRest, Ways } from "./LandingParts";
import { Button, IconButton } from "../components/ui/Button";
import { Menu } from "../components/ui/Menu";
import { Banner } from "../components/ui/Surfaces";
import { useDoorStage } from "../core/door-stage";
import { demoUrl, stageHold } from "../demo";
import { shelfGames } from "../demo/data";
import { STAGE_GAME, stageLinks, stageWorld } from "../demo/landing";
import { CONSOLE_HOME_HASH } from "../routing";
import { Icon } from "../icons";
import { DemoBadge, SpawnpointMark } from "../shell/AppBar";
import { useAppearance } from "../shell/hooks";
import { DoorStage } from "../skins/console/DoorStage";
import { t } from "../i18n";

const CONSOLE_HASH = CONSOLE_HOME_HASH;

// The games Spawnpoint ships, for the shelf, and the world the stage plays.
const SHELF_GAMES = shelfGames();
const WORLD = stageWorld();

// The front door: a place for games with friends. The night band says the promise and plays one evening of a world on
// one clock (core/door-stage.ts): the rail's beats, the hero's world, the world's own page from the console and the
// three ways to ask all read its frame. Under it the games, the build everyone shares and the group's own rules; the
// demo closes it.
// Signing in lives in the app bar; a signed-in person sees their avatar there.
// One place names the three modes; each page titles itself from it.
// Sign-in, registration and the password reset are full pages of their own, each at its own address (step 7).
const SIGN_IN_HASH: Record<SignInMode, string> = { "sign-in": "#/signin", register: "#/register", forgot: "#/reset" };

function modeOfHash(): SignInMode | null {
  const found = (Object.entries(SIGN_IN_HASH) as [SignInMode, string][]).find(([, hash]) => window.location.hash === hash);
  return found ? found[0] : null;
}

const SIGN_IN_TITLE: Record<SignInMode, string> = {
  "sign-in": t("common.sign"),
  register: t("landing.createAccount"),
  forgot: t("landing.resetPassword"),
};

export function LandingScreen({ auth, onChange }: Readonly<{ auth: AuthState; onChange: (state: AuthState) => void }>) {
  const api = useApi();
  const signInConfig = useSignInConfig();
  const { theme, cycle, label } = useAppearance();
  const configured = signInConfig.configured;
  const session = auth.status === "authenticated" && auth.session.state === "active" ? auth.session : null;
  const visitor = auth.status === "authenticated" && auth.session.state === "visitor" ? auth.session : null;
  const [signIn, setSignIn] = useState<SignInMode | null>(modeOfHash);
  useEffect(() => {
    const follow = () => setSignIn(modeOfHash());
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  const openSignIn = (mode: SignInMode | null) => { window.location.hash = mode === null ? "#/" : SIGN_IN_HASH[mode]; };
  const [passwordRegistrationOffered, setPasswordRegistrationOffered] = useState(false);
  const signedOut = !session && !visitor && auth.status !== "loading";

  useEffect(() => {
    if (!signedOut || !configured) return;
    let active = true;
    void api.loadLoginOptions().then((options) => {
      if (active) setPasswordRegistrationOffered(options.selfRegistration.includes("password"));
    });
    return () => { active = false; };
  }, [configured, signedOut]);

  const stage = useDoorStage(WORLD, stageHold());

  if (signIn !== null && signedOut) return <SignInPage mode={signIn} onChange={onChange} onModeChange={openSignIn} />;

  return (
    <div className="landing-shell">
      <header className="appbar landing-bar">
        <a className="appbar-brand" href="#/">
          <SpawnpointMark />
          <strong>Spawnpoint</strong>
        </a>
        <span className="appbar-spacer" />
        <div className="appbar-actions">
          {session?.demo === true && <DemoBadge />}
          <IconButton icon={theme === "dark" ? "light_mode" : "dark_mode"} label={t("landing.labelChangeTheme", { label })} onClick={cycle} />
          {auth.status === "loading" && <span aria-hidden="true" className="avatar landing-avatar-pending" />}
          {session && (
            <Menu
              avatar={{ name: session.identity.displayName, photoUrl: session.profile.photoUrl }}
              items={[
                { id: "console", label: t("landing.openConsole"), detail: session.role?.name ?? undefined, icon: "public", onSelect: () => { window.location.hash = CONSOLE_HASH; } },
                { id: "profile", label: t("common.profile"), icon: "person", onSelect: () => { window.location.hash = "#/profile"; } },
                "separator",
                { id: "signout", label: t("common.signOut"), icon: "logout", onSelect: () => void endSession(api) },
              ]}
              label={t("landing.identityDisplayNameAccountMenu", { identityDisplayName: session.identity.displayName })}
            />
          )}
          {visitor && (
            <Menu
              avatar={{ name: visitor.candidate.displayName, photoUrl: visitor.candidate.photoUrl }}
              items={[
                { id: "request", label: visitor.candidate.status === "REQUESTED" ? t("common.accessRequested") : t("common.requestAccess"), detail: t("landing.signedInNoRole", { provider: visitor.candidate.provider === "password" ? t("landing.providerEmail") : "Telegram" }), icon: "person_add", onSelect: () => { window.location.hash = CONSOLE_HASH; } },
                "separator",
                { id: "signout", label: t("common.signOut"), icon: "logout", onSelect: () => void endSession(api) },
              ]}
              label={t("landing.identityDisplayNameAccountMenu", { identityDisplayName: visitor.candidate.displayName })}
            />
          )}
          {signedOut && (configured
            ? <Button onClick={() => openSignIn("sign-in")} variant="filled">{t("common.sign")}</Button>
            : <Button disabled reason={t("signin.deploymentOffersNoWay")} variant="filled">{t("common.sign")}</Button>)}
        </div>
      </header>


      <main className="landing" id="main">
        {auth.status === "error" && <div className="landing-alert"><Banner actions={<Button onClick={() => onChange({ status: "signed-out" })} variant="text">{t("common.dismiss")}</Button>} description={auth.message} title={t("landing.signInDidNotComplete")} tone="error" /></div>}

        {/* The night: the promise, the way in, and one evening of a world drawn under them. */}
        <section className="landing-night landing-hero">
          <div className="landing-wrap">
            <div className="landing-top">
            <div className="landing-copy">
              <h1>{t("landing.title")}</h1>
              <p className="landing-lead">{t("landing.lead")}</p>
              <div className="landing-cta">
                {session
                  ? <a className="landing-go" href={CONSOLE_HASH}>{t("landing.openConsole")}</a>
                  : <a className="landing-go" href={demoUrl()}>{t("landing.tryDemo")}</a>}
                {session && <a className="landing-quiet" href={demoUrl()}>{t("landing.tryDemo")}<Icon name="chevron_right" size={18} /></a>}
                {signedOut && configured && passwordRegistrationOffered && <button className="landing-quiet" onClick={() => openSignIn("register")} type="button">{t("common.createAccount")}<Icon name="chevron_right" size={18} /></button>}
              </div>
            </div>
            <HeroWorld frame={stage.frame} />
            </div>
            <Evening stage={stage} />
            {/* The console's own page of that world, playing the session the rail tells. */}
            <div className="landing-stage"><DoorStage game={STAGE_GAME} links={stageLinks()} rest={<StageRest />} stage={stage} world={WORLD.world} /></div>
            <section aria-labelledby="landing-ways" className="landing-section landing-section-night">
              <h2 id="landing-ways">{t("landing.waysTitle")}</h2>
              <Ways labelledBy="landing-ways" stage={stage} />
            </section>
          </div>
        </section>

        <div className="landing-wrap landing-sections">
          <section aria-labelledby="landing-games" className="landing-section landing-section-wide">
            <h2 id="landing-games">{t("landing.gamesTitle")}</h2>
            <Shelf games={SHELF_GAMES} labelledBy="landing-games" />
          </section>
          <section aria-labelledby="landing-build" className="landing-section">
            <h2 id="landing-build">{t("landing.buildTitle")}</h2>
            <BuildChain labelledBy="landing-build" />
          </section>
          <section aria-labelledby="landing-rules" className="landing-section">
            <h2 id="landing-rules">{t("landing.rulesTitle")}</h2>
            <Rules labelledBy="landing-rules" />
          </section>
        </div>

        {/* The night again, to close: the demo, which anyone drives without an account. */}
        <section aria-labelledby="landing-demo" className="landing-night landing-close">
          <div className="landing-wrap">
            <div className="landing-copy">
              <h2 id="landing-demo">{t("landing.demoTitle")}</h2>
              <p className="landing-lead">{t("landing.demoNote")}</p>
            </div>
            <a className="landing-go" href={demoUrl()}>{t("landing.tryDemo")}</a>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <span><SpawnpointMark size={20} /> Spawnpoint</span>
        <span>{t("landing.footer")}</span>
      </footer>
    </div>
  );
}

// Sign-in, registration and the reset, each a page of its own (step 7).
function SignInPage({ mode, onChange, onModeChange }: Readonly<{ mode: SignInMode; onChange: (state: AuthState) => void; onModeChange: (mode: SignInMode | null) => void }>) {
  return (
    <DoorPage title={SIGN_IN_TITLE[mode]}>
      <SignInPanel initialMode={mode} onChange={(state) => { onChange(state); }} onModeChange={onModeChange} />
    </DoorPage>
  );
}
