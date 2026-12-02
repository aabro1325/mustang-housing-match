import { useEffect, useMemo, useState } from "preact/hooks";
import { isAlphaScope } from "@/core/release";
import { TabBar, visibleTabs, type TabId } from "./components/TabBar";
import { MatchTab } from "./screens/MatchTab";
import { SavedTab } from "./screens/SavedTab";
import { CompareTab } from "./screens/CompareTab";
import { HomeScreen } from "./screens/HomeScreen";
import { HelpScreen } from "./screens/HelpScreen";
import { PreferencesScreen } from "./screens/match/PreferencesScreen";
import { PanelErrorBoundary } from "./components/ErrorBoundary";
import { createServices, type Services } from "./services";
import { MatchController } from "./state/match";
import { SharingController } from "./state/sharing";
import { useStore } from "./state/store";

const VERSION = "1.2.0";

export function App({ services: injected }: { services?: Services } = {}) {
  const [services, setServices] = useState<Services | undefined>(injected);
  useEffect(() => {
    if (!services) void createServices().then(setServices);
  }, []);
  const controllers = useMemo(() => {
    if (!services) return undefined;
    const match = new MatchController(services);
    const sharing = new SharingController(services);
    match.store.subscribe((s) => { if (s.loaded) sharing.setPreferences(s.prefs); });
    return { match, sharing };
  }, [services]);
  useEffect(() => () => { controllers?.match.dispose(); controllers?.sharing.dispose(); }, [controllers]);
  return (
    <PanelErrorBoundary>
      {!services || !controllers ? (
        <div class="app"><main class="app__main"><div class="empty">Loading…</div></main></div>
      ) : (
        <Shell services={services} match={controllers.match} sharing={controllers.sharing} />
      )}
    </PanelErrorBoundary>
  );
}

function Shell({ services, match, sharing }: { services: Services; match: MatchController; sharing: SharingController }) {
  const alpha = isAlphaScope();
  const [tab, setTab] = useState<TabId>(alpha ? "match" : "home");
  const [reviewIntro, setReviewIntro] = useState(false);
  const matchState = useStore(match.store);
  const sharingState = useStore(sharing.store);
  useEffect(() => {
    void match.init();
    void sharing.init();
  }, [match, sharing]);
  const tabs = visibleTabs(alpha ? "alpha" : "full");
  return (
    <div class="app" data-release-scope={alpha ? "alpha" : "full"}>
      <header class="app__header">
        <div class="app__logo" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" /></svg>
        </div>
        <div>
          <div class="app__title">Mustang Housing Match</div>
          <div class="app__subtitle">Cal Poly · San Luis Obispo</div>
        </div>
      </header>
      <div class="app__notice">Estimates are labelled. Confirm details with the landlord.</div>
      <main class="app__main" data-tab={tab}>
        {!matchState.loaded ? <div class="empty">Loading…</div> : (
          <>
            {tab === "home" && (
              <HomeScreen
                onboarded={matchState.onboarded && !reviewIntro}
                savedCount={sharingState.saved.length}
                onGetStarted={() => { setReviewIntro(false); void match.beginSetup(); setTab("preferences"); }}
                onSkip={() => { setReviewIntro(false); void match.skipWelcome(); }}
                onNavigate={setTab}
              />
            )}
            {tab === "match" && <MatchTab services={services} controller={match} />}
            {tab === "saved" && <SavedTab controller={sharing} onGoMatch={() => setTab("match")} />}
            {tab === "compare" && <CompareTab controller={sharing} onNavigate={setTab} />}
            {tab === "preferences" && (
              <PreferencesScreen
                initial={matchState.prefs}
                canGoBack
                onSave={(p) => { void match.savePreferences(p); setTab(alpha ? "match" : "home"); }}
                onBack={() => setTab(alpha ? "match" : "home")}
              />
            )}
            {tab === "help" && (
              <HelpScreen version={VERSION} onReopenOnboarding={() => { setReviewIntro(true); setTab("home"); }} />
            )}
          </>
        )}
      </main>
      {tabs.length > 1 && <TabBar active={tab} onChange={setTab} />}
    </div>
  );
}
