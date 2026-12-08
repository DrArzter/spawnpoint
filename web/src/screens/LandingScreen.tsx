import { useEffect, useState } from "react";

import { useApi, useSignInConfig } from "../api/context";
import type { AuthState } from "../api/contract";
import { endSession } from "../api/end-session";
import { SignInMode, SignInPanel } from "../components/SignIn";
import { DoorExample } from "../skins/console/DoorExample";
import { Button, IconButton } from "../components/ui/Button";
import { Menu } from "../components/ui/Menu";
import { Banner } from "../components/ui/Surfaces";
import { demoUrl } from "../demo";
import { initialState } from "../demo/data";
import { CONSOLE_HOME_HASH } from "../routing";

// The games Spawnpoint ships, for the example on the front door.
const DOOR_GAMES = initialState().snapshot.games;
import { Icon, IconName } from "../icons";
import { DemoBadge, SpawnpointMark } from "../shell/AppBar";
import { useAppearance } from "../shell/hooks";
import { t } from "../i18n";

const CONSOLE_HASH = CONSOLE_HOME_HASH;

// The front door: the console's own chrome, the console itself as the proof.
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
  const [signIn, setSignInState] = useState<SignInMode | null>(modeOfHash);
  useEffect(() => {
    const follow = () => setSignInState(modeOfHash());
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  const setSignIn = (mode: SignInMode | null) => { window.location.hash = mode === null ? "#/" : SIGN_IN_HASH[mode]; };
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

  if (signIn !== null && signedOut) return <SignInPage mode={signIn} onChange={onChange} onModeChange={setSignIn} />;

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
            ? <Button onClick={() => setSignIn("sign-in")} variant="filled">{t("common.sign")}</Button>
            : <Button disabled reason={t("signin.deploymentOffersNoWay")} variant="filled">{t("common.sign")}</Button>)}
        </div>
      </header>


      <main className="landing" id="main">
        <section className="landing-hero">
          <div className="landing-copy">
            <h1>{t("landing.gameServersRunOnly")}</h1>
            <p className="landing-lead">
              {t("landing.lead")}
            </p>
            <div className="landing-links">
              {session && <a className="landing-link" href={CONSOLE_HASH}>{t("landing.openConsole")}<Icon name="chevron_right" size={18} /></a>}
              {signedOut && configured && passwordRegistrationOffered && <button className="landing-link" onClick={() => setSignIn("register")} type="button">{t("common.createAccount")}<Icon name="chevron_right" size={18} /></button>}
              <a className="landing-link" href={demoUrl()}>{t("landing.tryDemo")}<Icon name="chevron_right" size={18} /></a>
              <a className="landing-link" href="#what-the-console-does">{t("landing.whatConsoleDoes")}<Icon name="chevron_right" size={18} /></a>
            </div>
            {auth.status === "error" && <Banner actions={<Button onClick={() => onChange({ status: "signed-out" })} variant="text">{t("common.dismiss")}</Button>} description={auth.message} title={t("landing.signInDidNotComplete")} tone="error" />}
          </div>
          {/* The console's own example, the same one the sign-in pages play, as the landing's preview. */}
          <div className="landing-preview"><DoorExample games={DOOR_GAMES} /></div>
        </section>

        <section aria-labelledby="what-the-console-does-title" className="landing-section" id="what-the-console-does">
          <h2 id="what-the-console-does-title">{t("landing.whatConsoleDoes")}</h2>
          <dl className="landing-facts">
            <Fact icon="public" title={t("landing.gamesWorlds")}>
              {t("landing.gamesBody")}
            </Fact>
            <Fact icon="play_arrow" title={t("landing.onDemand")}>
              {t("landing.onDemandBody")}
            </Fact>
            <Fact icon="backup" title={t("landing.backupsWipesRestores")}>
              {t("landing.backupsBody")}
            </Fact>
            <Fact icon="inventory" title={t("landing.buildsFromGit")}>
              {t("landing.buildsBody")}
            </Fact>
            <Fact icon="download" title={t("landing.clientPacksMods")}>
              {t("landing.packsBody")}
            </Fact>
            <Fact icon="send" title={t("landing.invitations")}>
              {t("landing.inviteByLink")}
            </Fact>
            <Fact icon="terminal" title={t("landing.consoleMetrics")}>
              {t("landing.consoleBody")}
            </Fact>
          </dl>
        </section>
      </main>

      <footer className="landing-footer">
        <span><SpawnpointMark size={20} /> Spawnpoint</span>
        <span>{t("landing.footer")}</span>
      </footer>
    </div>
  );
}

function Fact({ icon, title, children }: Readonly<{ icon: IconName; title: string; children: React.ReactNode }>) {
  return (
    <div>
      <dt><Icon name={icon} size={20} />{title}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * Sign-in, registration and the reset as one split page that fills the height (step 7): a band with the brand and
 * the console's own example of a world's life, its games and an inbox; and the form, no wider than 420px, under
 * its title. A phone shows the form with the brand above it, which leads back to the front door.
 */
function SignInPage({ mode, onChange, onModeChange }: Readonly<{ mode: SignInMode; onChange: (state: AuthState) => void; onModeChange: (mode: SignInMode | null) => void }>) {
  return (
    <main className="door-split" id="main">
      <section className="door-band">
        <a className="door-brand" href="#/"><SpawnpointMark size={32} /><strong>Spawnpoint</strong></a>
        <DoorExample games={DOOR_GAMES} />
      </section>
      <section aria-label={SIGN_IN_TITLE[mode]} className="door-form">
        <div className="door-form-inner">
          <a className="door-brand door-brand-phone" href="#/"><SpawnpointMark size={32} /><strong>Spawnpoint</strong></a>
          <h1 className="door-title">{SIGN_IN_TITLE[mode]}</h1>
          <SignInPanel initialMode={mode} onChange={(state) => { onChange(state); }} onModeChange={onModeChange} />
        </div>
      </section>
    </main>
  );
}
