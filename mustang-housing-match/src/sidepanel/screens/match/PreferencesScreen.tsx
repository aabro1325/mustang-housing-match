import { useState } from "preact/hooks";
import { AMENITIES, CATEGORIES, type AmenityId, type Category, type LeaseType, type Preferences, type Priority, type RoomType, type TransportMode } from "@/core/domain";
import { releaseScope, type ReleaseScope } from "@/core/release";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Checkbox } from "../../components/Checkbox";
import { ChoiceGroup } from "../../components/ChoiceGroup";
import { Field } from "../../components/Field";
import { Header } from "../../components/Header";
import { WalkIcon, BikeIcon, BusIcon, CarIcon } from "../../components/icons";

const AMENITY_TEXT: Record<AmenityId, string> = {
  parking: "Parking", laundry: "Laundry", utilitiesIncluded: "Utilities included", pets: "Pets allowed", furnished: "Furnished",
};
const CATEGORY_TEXT: Record<Category, string> = { cost: "Monthly budget", commute: "Commute time", lease: "Lease length", amenities: "Amenities" };
const RANK_LABELS = ["Most important", "Second", "Third", "Fourth"] as const;

function slotsFrom(priorities: Preferences["priorities"], confirmed: boolean): (Category | "")[] {
  if (!confirmed) return ["", "", "", ""];
  const ordered: (Category | "")[] = ["", "", "", ""];
  for (const category of CATEGORIES) ordered[priorities[category] - 1] = category;
  return ordered;
}

function prioritiesFrom(slots: (Category | "")[]): Record<Category, Priority> | null {
  if (slots.some((slot) => slot === "")) return null;
  const unique = new Set(slots);
  if (unique.size !== 4) return null;
  const priorities = {} as Record<Category, Priority>;
  slots.forEach((category, index) => {
    priorities[category as Category] = (index + 1) as Priority;
  });
  return priorities;
}

export function PreferencesScreen({ initial, onSave, onBack, onPreview, canGoBack, scope = releaseScope() }: {
  initial: Preferences; onSave: (p: Preferences) => void; onBack: () => void; onPreview?: (p: Preferences) => void; canGoBack: boolean;
  scope?: ReleaseScope;
}) {
  const alpha = scope === "alpha";
  const [p, setP] = useState<Preferences>(initial);
  const [slots, setSlots] = useState<(Category | "")[]>(() => slotsFrom(initial.priorities, initial.prioritiesConfirmed));
  const [budgetText, setBudgetText] = useState(initial.budget === null ? "" : String(initial.budget));
  const [error, setError] = useState<string | null>(null);
  const update = (patch: Partial<Preferences>) => {
    const next = { ...p, ...patch };
    setP(next);
    onPreview?.(next);
  };
  const toggleAmenity = (id: AmenityId, on: boolean) =>
    update({ wantedAmenities: on ? AMENITIES.filter((a) => a === id || p.wantedAmenities.includes(a)) : p.wantedAmenities.filter((a) => a !== id) });

  const submit = (e: Event) => {
    e.preventDefault();
    const budget = budgetText.trim() === "" ? null : Number(budgetText.replace(/[^0-9.]/g, ""));
    if (budget !== null && (!Number.isFinite(budget) || budget <= 0)) {
      setError("Enter a monthly amount, or leave it blank.");
      return;
    }
    if (!alpha && (!Number.isFinite(p.maxCommuteMinutes) || p.maxCommuteMinutes <= 0)) {
      setError("Set a maximum commute in minutes.");
      return;
    }
    const priorities = prioritiesFrom(slots);
    if (!priorities) {
      setError("Rank all four, each criterion once.");
      return;
    }
    onSave({
      ...p,
      budget,
      maxCommuteMinutes: p.maxCommuteMinutes > 0 ? p.maxCommuteMinutes : initial.maxCommuteMinutes,
      priorities: priorities ?? p.priorities,
      prioritiesConfirmed: true,
    });
  };
  const chooseSlot = (index: number, value: Category | "") => {
    setSlots((current) => current.map((slot, i) => (i !== index && slot === value && value !== "" ? "" : i === index ? value : slot)));
    setError(null);
  };

  return (
    <form class="stack" onSubmit={submit} aria-label="Preferences">
      <Header context="Your preferences" title="What feels like home?" lede="Your preferences shape the match. Monthly amounts are per person, not per property." />

      <Field label="Maximum monthly budget" id="budget" hint={alpha ? "Per person, per month. The score compares the listing with this cap." : "Includes estimated rent, utilities, internet, and parking."} trailing="$ / person" error={error && error.includes("amount") ? error : null}>
        <input id="budget" inputMode="decimal" placeholder="1,450" value={budgetText} onInput={(e) => setBudgetText((e.currentTarget as HTMLInputElement).value)} />
      </Field>

      <ChoiceGroup<TransportMode>
        label="Getting to Cal Poly"
        value={p.transportMode}
        onChange={(transportMode) => update({ transportMode })}
        choices={[
          { value: "walk", label: "Walk", icon: <WalkIcon /> },
          { value: "bike", label: "Bike", icon: <BikeIcon /> },
          { value: "bus", label: "Bus", icon: <BusIcon /> },
          { value: "car", label: "Car", icon: <CarIcon /> },
        ]}
      />

      {!alpha && (
        <Field label="Maximum commute time" id="maxCommute" trailing="minutes" error={error && error.includes("commute") ? error : null}>
          <input id="maxCommute" inputMode="numeric" value={String(p.maxCommuteMinutes)} onInput={(e) => update({ maxCommuteMinutes: Number((e.currentTarget as HTMLInputElement).value) || 0 })} />
        </Field>
      )}
      {alpha && <p class="fine">How you get to campus is saved for a later release. This preview scores budget, lease, room, and amenities.</p>}

      <ChoiceGroup<LeaseType>
        label="Lease length"
        value={p.leaseType}
        onChange={(leaseType) => update({ leaseType })}
        choices={[{ value: "school-year", label: "School-year" }, { value: "12-month", label: "12-month" }]}
      />

      <ChoiceGroup<RoomType>
        label="Your room"
        value={p.roomType}
        onChange={(roomType) => update({ roomType })}
        choices={[{ value: "private", label: "Private room" }, { value: "shared", label: "Shared room" }]}
      />

      <div>
        <div class="row row--between"><span class="field__label" style="margin:0">Amenities you want</span><span class="fine">Select any</span></div>
        <Card class="amenities">
          {AMENITIES.map((a) => (
            <Checkbox key={a} id={`amenity-${a}`} label={AMENITY_TEXT[a]} checked={p.wantedAmenities.includes(a)} onChange={(on) => toggleAmenity(a, on)} />
          ))}
        </Card>
      </div>

      <div>
        <div class="field__label">Rank what matters</div>
        <p class="small muted" style="margin-bottom:8px">Most important is 40 points, then 30, 20, and 10. Each criterion can be chosen once.</p>
        {!initial.prioritiesConfirmed && <p class="small" role="status">Choose a rank for each criterion. Older high, medium, and low settings are not guessed.</p>}
        <Card>
          <div class="prefs__priorities">
            {RANK_LABELS.map((label, index) => {
              const taken = new Set(slots.filter((slot, i) => i !== index && slot));
              return (
                <label class="priority" key={label}>
                  <span class="priority__label">{label}</span>
                  <select aria-label={label} value={slots[index]} onChange={(e) => chooseSlot(index, (e.currentTarget as HTMLSelectElement).value as Category | "")}>
                    <option value="">Choose</option>
                    {CATEGORIES.map((category) => (
                      <option key={category} value={category} disabled={taken.has(category)}>{CATEGORY_TEXT[category]}</option>
                    ))}
                  </select>
                </label>
              );
            })}
          </div>
        </Card>
      </div>

      {error && !error.includes("amount") && !error.includes("commute") && <p class="small" role="alert">{error}</p>}
      <div class="actions" style="margin-top:4px">
        <Button type="submit">Save preferences</Button>
        {canGoBack && <Button variant="secondary" onClick={onBack}>Back</Button>}
      </div>
    </form>
  );
}
