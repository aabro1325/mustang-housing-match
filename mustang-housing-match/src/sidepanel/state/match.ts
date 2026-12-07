// The Match tab flow: Welcome → Preferences → Analyze → Review → Scorecard, with Save.
// All state lives in one store; the controller owns every side effect so screens stay declarative.
import {
  DEFAULT_PREFERENCES, emptyFacts, listed, corrected, mergePreferences, type Commute, type Fact, type FloorPlan, type Listing, type ListingFacts,
  type Preferences, type RentBasis, type SourceId,
} from "@/core/domain";
import { releaseScope, type ReleaseScope } from "@/core/release";
import { fitScore, type FitScoreResult } from "@/core/scoring";
import { landlordQuestions } from "@/core/cost";
import { classifyDuplicate, listingIdentity } from "@/core/address";
import { mergeFacts } from "@/core/saved/mergeFacts";
import type { SavedListing } from "@/core/domain";
import { detectSource, isTextListingPage, type DetectedSource } from "@/core/supportedPage";
import { parseTextListing } from "@/core/textListing";
import { SharingError } from "@/core/sharing/provider";
import type { RawCapture } from "@/capture/readers/types";
import { REFERENCE_POINT_VERSION } from "@/core/commute/referencePoint";
import { KEYS, type Services } from "../services";
import { createStore, type Store } from "./store";

export type Screen = "welcome" | "preferences" | "analyze" | "review" | "scorecard";

export type PageState =
  | { status: "unknown" }
  | { status: "supported"; tabId: number; url: string; title: string; detected: DetectedSource }
  | { status: "unsupported"; tabId: number | null; url: string | null; title: string; textListingHint: boolean };

export type ReviewMode = "captured" | "text" | "manual";

export interface ReviewDraft {
  mode: ReviewMode;
  source: SourceId;
  sourceUrl: string | null;
  title: string;
  facts: ListingFacts;
  floorPlans: FloorPlan[];
  floorPlanId: string | null;
  warnings: string[];
  /** Facts as captured, before the student touched anything; restores on floor plan switch. */
  captured: ListingFacts;
}

export type CommuteState = { status: "idle" } | { status: "loading" } | { status: "done"; value: Commute };

export type SaveState =
  | { status: "idle" }
  | { status: "saving" }
  | { status: "saved"; listName: string; createdDefault: boolean }
  | { status: "duplicate" }
  | { status: "conflict"; confident: boolean; reason: string; existingId: string; existingTitle: string; listId: string }
  | { status: "error"; message: string };

export interface MatchState {
  loaded: boolean;
  prefs: Preferences;
  onboarded: boolean;
  /** Short note for someone who already finished setup. Not the startup flow. */
  welcomeBack: boolean;
  screen: Screen;
  page: PageState;
  capture: { status: "idle" } | { status: "capturing" } | { status: "error"; message: string };
  textInput: string;
  textError: string | null;
  review: ReviewDraft | null;
  listing: Listing | null;
  commute: CommuteState;
  scorecard: FitScoreResult | null;
  save: SaveState;
}

export const initialMatchState: MatchState = {
  loaded: false,
  prefs: DEFAULT_PREFERENCES,
  onboarded: false,
  welcomeBack: false,
  screen: "welcome",
  page: { status: "unknown" },
  capture: { status: "idle" },
  textInput: "",
  textError: null,
  review: null,
  listing: null,
  commute: { status: "idle" },
  scorecard: null,
  save: { status: "idle" },
};

export const SOURCE_LABEL: Record<SourceId, string> = {
  zillow: "Zillow", craigslist: "Craigslist", apartments: "Apartments.com", redfin: "Redfin", text: "Text listing", manual: "Manual listing",
};

async function readStored<T>(store: { get<T>(key: string): Promise<T | undefined> }, key: string): Promise<T | undefined> {
  try {
    return await store.get<T>(key);
  } catch {
    return undefined;
  }
}

export const UNSUPPORTED_TEXT =
  "This page isn't a supported listing. Supported: Zillow, Craigslist, Apartments.com, and Redfin. You can add this listing manually or paste the post text.";

function applyFloorPlan(base: ListingFacts, plan: FloorPlan | undefined): ListingFacts {
  if (!plan) return base;
  return { ...base, ...plan.facts } as ListingFacts;
}

export class MatchController {
  readonly store: Store<MatchState>;
  private stopTabs: (() => void) | undefined;
  /** The lookup started for the listing currently on the scorecard. Save waits on it instead of storing a blank commute. */
  private commuteTask: { listing: Listing; done: Promise<void> } | null = null;

  constructor(private readonly services: Services, store?: Store<MatchState>, private readonly scope: ReleaseScope = releaseScope()) {
    this.store = store ?? createStore(initialMatchState);
  }

  private patch(p: Partial<MatchState>) {
    this.store.set((s) => ({ ...s, ...p }));
  }

  get state() {
    return this.store.get();
  }

  async init(): Promise<void> {
    const [localPrefs, localOnboarded, syncPrefs, syncOnboarded] = await Promise.all([
      readStored<Preferences>(this.services.local, KEYS.preferences),
      readStored<boolean>(this.services.local, KEYS.onboarded),
      readStored<Preferences>(this.services.sync, KEYS.preferences),
      readStored<boolean>(this.services.sync, KEYS.onboarded),
    ]);
    const stored = localPrefs ?? syncPrefs ?? null;
    const onboarded = localOnboarded === true || syncOnboarded === true || !!stored;
    const prefs = mergePreferences(stored);
    if (onboarded && localOnboarded !== true) {
      await this.services.local.set(KEYS.onboarded, true);
      if (stored) await this.services.local.set(KEYS.preferences, prefs);
    }
    this.patch({
      loaded: true,
      prefs,
      onboarded,
      welcomeBack: onboarded,
      screen: onboarded ? "analyze" : "welcome",
    });
    await this.refreshPage();
    this.stopTabs = this.services.tabs.onChange(() => { void this.refreshPage(); });
  }

  dispose() {
    this.stopTabs?.();
  }

  go(screen: Screen) {
    this.patch({ screen });
  }

  async skipWelcome() {
    await this.persistOnboarding();
    this.patch({ onboarded: true, screen: "analyze" });
  }

  /** Leave the startup screen. The next time the panel opens, it lands on the main view. */
  async beginSetup() {
    await this.persistOnboarding();
    this.patch({ onboarded: true, screen: "preferences" });
  }

  dismissWelcome() {
    this.patch({ welcomeBack: false });
  }

  async savePreferences(prefs: Preferences) {
    const next = mergePreferences(prefs);
    await this.persistOnboarding(next);
    this.patch({ prefs: next, onboarded: true, screen: this.state.listing ? "scorecard" : "analyze" });
    this.recompute();
  }

  /** chrome.storage.local is the record. Sync is a best-effort copy: it throws when Chrome Sync is off. */
  private async persistOnboarding(prefs?: Preferences) {
    if (prefs) await this.services.local.set(KEYS.preferences, prefs);
    await this.services.local.set(KEYS.onboarded, true);
    try {
      if (prefs) await this.services.sync.set(KEYS.preferences, prefs);
      await this.services.sync.set(KEYS.onboarded, true);
    } catch {
      // A signed-out or managed Chrome profile cannot use storage.sync. The local copy is enough.
    }
  }

  /** Preference edits recompute the Scorecard immediately from the stored Commute; nothing is fetched. */
  previewPreferences(prefs: Preferences) {
    this.patch({ prefs });
    this.recompute();
  }

  async refreshPage() {
    const tab = await this.services.tabs.listingTab();
    if (!tab || !tab.url) {
      this.patch({ page: { status: "unsupported", tabId: tab?.id ?? null, url: null, title: tab?.title ?? "", textListingHint: false } });
      return;
    }
    const detected = detectSource(tab.url);
    if (detected) this.patch({ page: { status: "supported", tabId: tab.id, url: tab.url, title: tab.title ?? "", detected } });
    else this.patch({ page: { status: "unsupported", tabId: tab.id, url: tab.url, title: tab.title ?? "", textListingHint: isTextListingPage(tab.url) } });
  }

  async analyze() {
    const page = this.state.page;
    if (page.status !== "supported") return;
    this.patch({ capture: { status: "capturing" } });
    let raw: RawCapture;
    try {
      raw = await this.services.capture(page.tabId);
    } catch (e) {
      this.patch({ capture: { status: "error", message: e instanceof Error ? e.message : "Capture failed" } });
      return;
    }
    if (raw.source === "unsupported" || !raw.facts) {
      this.patch({ capture: { status: "error", message: raw.warnings[0] ?? "Nothing could be read from this page" } });
      return;
    }
    const floorPlans = raw.floorPlans ?? [];
    const first = floorPlans[0];
    const facts = floorPlans.length > 1 ? applyFloorPlan(raw.facts, first) : raw.facts;
    this.patch({
      capture: { status: "idle" },
      review: {
        mode: "captured", source: raw.source, sourceUrl: raw.url, title: raw.title, facts, captured: raw.facts,
        floorPlans, floorPlanId: floorPlans.length > 1 && first ? first.id : null, warnings: raw.warnings,
      },
      screen: "review",
      save: { status: "idle" },
    });
  }

  async analyzeSelectedText() {
    const page = this.state.page;
    let text = this.state.textInput.trim();
    if (!text && page.status !== "unknown" && page.tabId !== null) {
      try {
        text = (await this.services.selectedText(page.tabId)).trim();
      } catch {
        this.patch({ textError: "Chrome couldn't read the selection on this page. Paste the post text below." });
        return;
      }
    }
    if (!text) {
      this.patch({ textError: "Select the post text on the page first, or paste it below." });
      return;
    }
    this.analyzeText(text, page.status !== "unknown" ? page.url : null);
  }

  analyzeText(text: string, sourceUrl: string | null) {
    const parsed = parseTextListing(text);
    this.patch({
      textError: null,
      review: {
        mode: "text", source: "text", sourceUrl, title: parsed.facts.address.value ?? "Text listing",
        facts: parsed.facts, captured: parsed.facts, floorPlans: [], floorPlanId: null, warnings: parsed.warnings,
      },
      screen: "review",
      save: { status: "idle" },
    });
  }

  setTextInput(textInput: string) {
    this.patch({ textInput, textError: null });
  }

  startManual() {
    const facts = emptyFacts();
    this.patch({
      review: { mode: "manual", source: "manual", sourceUrl: null, title: "Manual listing", facts, captured: facts, floorPlans: [], floorPlanId: null, warnings: [] },
      screen: "review",
      save: { status: "idle" },
    });
  }

  /** Edits a fact in the Review draft; a changed value becomes Corrected, clearing it becomes Not Listed. */
  editFact<K extends keyof ListingFacts>(key: K, value: ListingFacts[K]) {
    const review = this.state.review;
    if (!review) return;
    this.patch({ review: { ...review, facts: { ...review.facts, [key]: value } } });
  }

  editAmenity(id: keyof ListingFacts["amenities"], value: boolean | null) {
    const review = this.state.review;
    if (!review) return;
    const fact: Fact<boolean> = value === null ? { value: null, provenance: "NotListed" } : corrected(value);
    this.patch({ review: { ...review, facts: { ...review.facts, amenities: { ...review.facts.amenities, [id]: fact } } } });
  }

  setRentBasis(rentBasis: RentBasis) {
    const review = this.state.review;
    if (!review) return;
    this.patch({ review: { ...review, facts: { ...review.facts, rentBasis } } });
  }

  pickFloorPlan(floorPlanId: string) {
    const review = this.state.review;
    if (!review) return;
    const plan = review.floorPlans.find((p) => p.id === floorPlanId);
    this.patch({ review: { ...review, floorPlanId, facts: applyFloorPlan(review.captured, plan) } });
  }

  /** Builds the Listing from the Review draft and looks up its Commute. */
  async confirmReview(): Promise<void> {
    const review = this.state.review;
    if (!review) return;
    const address = review.facts.address.value?.trim() ?? "";
    const listing: Listing = {
      id: listingIdentity({ source: review.source, sourceUrl: review.sourceUrl, floorPlanId: review.floorPlanId, address: address || null }),
      source: review.source,
      sourceUrl: review.sourceUrl,
      floorPlanId: review.floorPlanId,
      title: address || review.title,
      facts: review.facts,
      capturedAt: this.services.now().toISOString(),
    };
    this.patch({
      listing,
      screen: "scorecard",
      // Show the loading state on the first paint. Alpha never looks a commute up.
      commute: this.scope === "alpha" ? { status: "idle" } : { status: "loading" },
      save: { status: "idle" },
    });
    this.recompute();
    if (this.scope !== "alpha") await this.lookupCommute();
  }

  async lookupCommute(): Promise<void> {
    const listing = this.state.listing;
    if (!listing) return;
    if (this.commuteTask?.listing === listing) return this.commuteTask.done;
    const done = this.runLookup(listing);
    this.commuteTask = { listing, done };
    try {
      await done;
    } finally {
      if (this.commuteTask?.done === done) this.commuteTask = null;
    }
  }

  /** Waits for the lookup already running for this listing, then the caller can store that result. */
  private async finishCommute(listing: Listing): Promise<void> {
    if (this.state.listing !== listing || this.state.commute.status !== "loading") return;
    if (this.commuteTask?.listing === listing) await this.commuteTask.done;
    else await this.lookupCommute();
  }

  private async runLookup(listing: Listing): Promise<void> {
    const address = listing.facts.address.value?.trim();
    if (!address) {
      if (this.state.listing !== listing) return;
      this.patch({ commute: { status: "done", value: { kind: "address-not-found", referencePointVersion: REFERENCE_POINT_VERSION } } });
      this.recompute();
      return;
    }
    if (this.state.listing === listing) this.patch({ commute: { status: "loading" } });
    let value: Commute;
    try {
      value = await this.services.commute.lookup(address, { now: this.services.now() });
    } catch (e) {
      value = { kind: "transient-failure", message: e instanceof Error ? e.message : "Lookup failed", referencePointVersion: REFERENCE_POINT_VERSION };
    }
    if (this.state.listing !== listing) return;
    this.patch({ commute: { status: "done", value } });
    this.recompute();
  }

  editDetails() {
    const { listing, review } = this.state;
    if (!listing) return;
    this.patch({ review: review ? { ...review, facts: listing.facts } : null, screen: "review" });
  }

  recompute() {
    const { listing, prefs, commute } = this.state;
    if (!listing) {
      this.patch({ scorecard: null });
      return;
    }
    const c = commute.status === "done" ? commute.value : null;
    this.patch({ scorecard: fitScore(listing.facts, c, prefs, this.scope) });
  }

  async saveListing(): Promise<void> {
    const listing = this.state.listing;
    if (!listing || !this.state.scorecard) return;
    this.patch({ save: { status: "saving" } });
    await this.finishCommute(listing);
    if (this.state.listing !== listing) {
      this.patch({ save: { status: "idle" } });
      return;
    }
    const { scorecard, commute } = this.state;
    if (!scorecard) return;
    const sharing = this.services.sharing;
    try {
      let listId = await this.services.local.get<string>(KEYS.currentListId);
      let listName = "";
      let createdDefault = false;
      const lists = await sharing.myLists();
      const current = lists.find((l) => l.id === listId) ?? lists[0];
      if (current) {
        listId = current.id;
        listName = current.name;
      } else {
        const created = await sharing.createList("My housing list", "Me");
        listId = created.list.id;
        listName = created.list.name;
        createdDefault = true;
        // The local list still records an invite token so older saved data keeps its shape.
        const tokens = (await this.services.local.get<Record<string, string>>("mhm.inviteTokens")) ?? {};
        tokens[listId] = created.inviteToken;
        await this.services.local.set("mhm.inviteTokens", tokens);
      }
      await this.services.local.set(KEYS.currentListId, listId);
      const questions = landlordQuestions(listing.facts, scorecard.breakdown);
      const conflict = await this.findConflict(listing);
      if (conflict) {
        this.patch({ save: conflict });
        return;
      }
      const saved = await sharing.addSavedListing(listId, listing, commute.status === "done" ? commute.value : null, questions);
      await sharing.setFitScore(listId, saved.id, scorecard.score);
      this.patch({ save: { status: "saved", listName, createdDefault } });
    } catch (e) {
      if (e instanceof SharingError && e.code === "duplicate") this.patch({ save: { status: "duplicate" } });
      else this.patch({ save: { status: "error", message: e instanceof Error ? e.message : "Could not save" } });
    }
  }

  private async findConflict(listing: Listing): Promise<Extract<SaveState, { status: "conflict" }> | null> {
    const lists = await this.services.sharing.myLists();
    let possible: Extract<SaveState, { status: "conflict" }> | null = null;
    for (const list of lists) {
      const rows = await this.services.sharing.listSavedListings(list.id);
      for (const row of rows) {
        const verdict = classifyDuplicate(row.listing, listing);
        if (verdict.kind === "different") continue;
        const hit = { status: "conflict" as const, confident: verdict.kind === "same", reason: verdict.reason, existingId: row.id, existingTitle: row.listing.title, listId: list.id };
        if (verdict.kind === "same") return hit;
        possible = possible ?? hit;
      }
    }
    return possible;
  }

  async updateExisting(): Promise<void> {
    const listing = this.state.listing;
    const save = this.state.save;
    if (!listing || save.status !== "conflict" || !this.state.scorecard) return;
    await this.finishCommute(listing);
    if (this.state.listing !== listing || this.state.save.status !== "conflict") return;
    const { commute, scorecard } = this.state;
    const rows = await this.services.sharing.listSavedListings(save.listId);
    const existing = rows.find((row) => row.id === save.existingId);
    if (!existing) {
      this.patch({ save: { status: "error", message: "That saved listing is no longer there." } });
      return;
    }
    const facts = mergeFacts(existing.listing.facts, listing.facts);
    await this.services.sharing.updateSavedListing(save.listId, existing.id, {
      facts,
      commute: commute.status === "done" ? commute.value : existing.commute,
    });
    await this.services.sharing.setFitScore(save.listId, existing.id, scorecard.score);
    this.patch({ save: { status: "saved", listName: "Saved", createdDefault: false } });
  }

  async saveSeparately(): Promise<void> {
    const listing = this.state.listing;
    const save = this.state.save;
    if (!listing || save.status !== "conflict" || save.confident || !this.state.scorecard) return;
    await this.finishCommute(listing);
    if (this.state.listing !== listing || this.state.save.status !== "conflict" || this.state.save.confident) return;
    const { scorecard, commute } = this.state;
    const listId = save.listId;
    const questions = landlordQuestions(listing.facts, scorecard.breakdown);
    const separate: Listing = { ...listing, id: `${listing.id}#separate` };
    const saved = await this.services.sharing.addSavedListing(listId, separate, commute.status === "done" ? commute.value : null, questions, { force: true });
    await this.services.sharing.setFitScore(listId, saved.id, scorecard.score);
    this.patch({ save: { status: "saved", listName: "Saved", createdDefault: false } });
  }

  /** Back to the Analyze screen, keeping the last Scorecard reachable. */
  analyzeAnother() {
    this.patch({ screen: "analyze", capture: { status: "idle" }, textInput: "", textError: null });
  }
}

export { listed };
