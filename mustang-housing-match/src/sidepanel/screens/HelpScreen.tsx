import { Button } from "../components/Button";
import { Header } from "../components/Header";
import { Section } from "../components/Section";

export function HelpScreen({ version, onReopenOnboarding }: { version: string; onReopenOnboarding: () => void }) {
  return (
    <div class="stack">
      <Header context="Help and settings" title="How this works" lede={`Version ${version}. Everything you save stays in this browser.`} />
      <Section title="Using the extension" id="help-steps">
        <ol>
          <li>Set your budget, how you get to campus, and rank the four criteria.</li>
          <li>Open a listing and choose Analyze Current Listing, or add one by hand.</li>
          <li>Save it, add your own notes, and compare the ones you mark.</li>
          <li>Download a PDF or copy a summary when you want to share the comparison.</li>
        </ol>
      </Section>
      <Section title="Commute" id="help-commute">
        <p class="small">Walk, bike, and driving times come from the FOSSGIS OpenStreetMap routing server, one mode at a time. Straight-line distance is labeled separately and is not a travel time. If a router repeats the same drive for walking or biking, those modes say Not available. Bus time is not available unless a developer-hosted transit service is configured. If a time cannot be determined, the panel says Not available and you can retry, including from a saved listing. Saving while a lookup is still running keeps the result when it arrives. The Fit Score uses a commute only when a real route came back. No API key is required from you. Data © OpenStreetMap contributors.</p>
      </Section>
      <Section title="Onboarding" id="help-onboarding">
        <p class="small">Reopening the introduction does not erase preferences, listings, or notes.</p>
        <Button variant="secondary" onClick={onReopenOnboarding}>Reopen onboarding</Button>
      </Section>
    </div>
  );
}
