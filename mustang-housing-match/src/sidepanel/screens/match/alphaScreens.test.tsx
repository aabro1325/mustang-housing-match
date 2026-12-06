// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, cleanup } from "@testing-library/preact";
import { emptyFacts } from "@/core/domain";
import { FOOTHILL, MAYA } from "@/core/fixtures";
import { visibleTabs } from "../../components/TabBar";
import { PreferencesScreen } from "./PreferencesScreen";
import { ReviewScreen } from "./ReviewScreen";
import type { ReviewDraft } from "../../state/match";

const review: ReviewDraft = {
  mode: "captured",
  source: "zillow",
  sourceUrl: FOOTHILL.sourceUrl,
  title: FOOTHILL.title,
  facts: FOOTHILL.facts,
  floorPlans: [],
  floorPlanId: null,
  warnings: [],
  captured: FOOTHILL.facts,
};

describe("alpha preferences and review", () => {
  it("keeps only the Match tab", () => {
    expect(visibleTabs("full").map((t) => t.id)).toEqual(["home", "match", "saved", "compare", "preferences", "help"]);
    expect(visibleTabs("alpha").map((t) => t.id)).toEqual(["match"]);
  });

  it("keeps transportation and hides commute time and the commute priority", () => {
    render(<PreferencesScreen initial={MAYA} onSave={vi.fn()} onBack={vi.fn()} canGoBack scope="alpha" />);
    expect(screen.getByRole("radiogroup", { name: "Getting to Cal Poly" })).toBeTruthy();
    expect(screen.getByLabelText("Maximum monthly budget")).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "Lease length" })).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "Your room" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Most important" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Fourth" })).toBeTruthy();
    expect(screen.queryByLabelText("Maximum commute time")).toBeNull();
    cleanup();
  });

  it("hides fees and deposit on review and still shows captured facts", () => {
    const noop = () => {};
    render(
      <ReviewScreen review={review} scope="alpha" onEdit={noop} onAmenity={noop} onRentBasis={noop} onPlan={noop} onConfirm={noop} onBack={noop} />,
    );
    expect(screen.getByLabelText(/Address/)).toBeTruthy();
    expect(screen.getByLabelText(/Monthly rent/)).toBeTruthy();
    expect(screen.getByLabelText(/Bedrooms/)).toBeTruthy();
    expect(screen.getByLabelText(/Bathrooms/)).toBeTruthy();
    expect(screen.getByLabelText(/Lease length/)).toBeTruthy();
    expect(screen.getByText("Parking")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Fees and deposit" })).toBeNull();
    expect(screen.queryByLabelText("Deposit")).toBeNull();
    cleanup();

    render(
      <ReviewScreen review={review} scope="full" onEdit={noop} onAmenity={noop} onRentBasis={noop} onPlan={noop} onConfirm={noop} onBack={noop} />,
    );
    expect(screen.getByRole("heading", { name: "Fees and deposit" })).toBeTruthy();
    cleanup();
  });
});

describe("priority ranks", () => {
  it("excludes a criterion that was already chosen", () => {
    const onSave = vi.fn();
    render(<PreferencesScreen initial={{ ...MAYA, prioritiesConfirmed: false }} onSave={onSave} onBack={vi.fn()} canGoBack scope="full" />);
    const most = screen.getByRole("combobox", { name: "Most important" }) as HTMLSelectElement;
    const second = screen.getByRole("combobox", { name: "Second" }) as HTMLSelectElement;
    fireEvent.change(most, { target: { value: "cost" } });
    expect((second.querySelector("option[value='cost']") as HTMLOptionElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Save preferences" }));
    expect(screen.getByRole("alert").textContent).toMatch(/Rank all four/);
    cleanup();
  });
});

describe("review input", () => {
  it("commits rent on input so Analyze can enable before the field blurs", () => {
    const facts = emptyFacts();
    const onEdit = vi.fn();
    const noop = () => {};
    render(
      <ReviewScreen
        review={{ mode: "manual", source: "manual", sourceUrl: null, title: "Manual listing", facts, captured: facts, floorPlans: [], floorPlanId: null, warnings: [] }}
        onEdit={onEdit} onAmenity={noop} onRentBasis={noop} onPlan={noop} onConfirm={noop} onBack={noop}
      />,
    );
    expect((screen.getByRole("button", { name: "Analyze listing" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.input(screen.getByLabelText(/Monthly rent/), { target: { value: "1500" } });
    const rent = onEdit.mock.calls.find((call) => call[0] === "rent")?.[1];
    expect(rent.value).toBe(1500);
    expect(rent.provenance).toBe("Corrected");
    cleanup();
  });
});
