import { Button } from "../../components/Button";

export function Welcome({ onStart, onSkip, returning }: { onStart: () => void; onSkip?: () => void; returning?: boolean }) {
  return (
    <div class="stack">
      <div class="welcome__hero">
        <h1>Welcome to Mustang Housing Match!</h1>
        <p>Find, evaluate, and compare off-campus housing options in one place.</p>
      </div>
      <ol class="feature">
        <li><strong>Set housing preferences.</strong> Budget, commute, and the four things that matter most.</li>
        <li><strong>Capture or manually add rental listings.</strong></li>
        <li><strong>Compare properties and export reports.</strong></li>
      </ol>
      <div class="actions">
        <Button onClick={onStart}>Get Started</Button>
        {onSkip && <Button variant="secondary" onClick={onSkip}>Skip for now</Button>}
      </div>
      {returning && <p class="fine">Your saved listings and notes stay on this device while you review the introduction again.</p>}
      <p class="fine">Independent student project; not affiliated with Cal Poly or any listing site.</p>
    </div>
  );
}
