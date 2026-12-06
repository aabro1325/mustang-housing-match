import { Button } from "../components/Button";
import { Header } from "../components/Header";
import { Welcome } from "./match/Welcome";
import type { TabId } from "../components/TabBar";

export function HomeScreen({ onboarded, savedCount, onGetStarted, onSkip, onNavigate }: {
  onboarded: boolean;
  savedCount: number;
  onGetStarted: () => void;
  onSkip?: () => void;
  onNavigate: (tab: TabId) => void;
}) {
  if (!onboarded) return <Welcome onStart={onGetStarted} onSkip={onSkip} />;
  return (
    <div class="stack">
      <Header context="Home" title="Welcome Back" lede={`${savedCount} saved listing${savedCount === 1 ? "" : "s"}. Pick up a listing, compare the ones you marked, or change what matters.`} />
      <div class="actions">
        <Button onClick={() => onNavigate("match")}>Analyze Current Listing</Button>
        <Button variant="secondary" onClick={() => onNavigate("saved")}>View Saved Listings</Button>
        <Button variant="secondary" onClick={() => onNavigate("compare")}>Compare Properties</Button>
        <Button variant="secondary" onClick={() => onNavigate("preferences")}>Edit Preferences</Button>
      </div>
    </div>
  );
}
