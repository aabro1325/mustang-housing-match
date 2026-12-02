import { useState } from "preact/hooks";
import type { Note } from "@/core/domain";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Section } from "../../components/Section";
import { formatNoteDate } from "./dates";

/** Personal notes. Oldest first. Edit and delete stay on this device. */
export function NotesPanel({ notes, onAdd, onEdit, onDelete }: { notes: Note[]; onAdd: (text: string) => void; onEdit?: (id: string, text: string) => void; onDelete?: (id: string) => void }) {
  const [draft, setDraft] = useState("");
  const ordered = [...notes].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  function submit() {
    const t = draft.trim();
    if (!t) return;
    onAdd(t);
    setDraft("");
  }

  return (
    <Section title="My Notes" aside={ordered.length ? `${ordered.length}` : undefined} id="notes">
      <Card>
        {ordered.length === 0 ? (
          <p class="small muted">Nothing yet. These notes stay on this device.</p>
        ) : (
          <ul class="notes">
            {ordered.map((n) => (
              <li class="note" key={n.id}>
                <div class="note__meta"><span class="note__author">{n.authorName}</span><span class="note__date">{formatNoteDate(n.createdAt)}</span></div>
                <p class="note__text">{n.text}</p>
                <div class="row">
                  {onEdit && <Button variant="link" onClick={() => { const next = globalThis.prompt("Edit note", n.text); if (next != null) onEdit(n.id, next); }}>Edit</Button>}
                  {onDelete && <Button variant="link" onClick={() => onDelete(n.id)}>Delete</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
        <div class="composer">
          <textarea
            class="composer__input"
            aria-label="New note"
            placeholder="Add personal notes, tour observations, questions, or reminders about this property..."
            value={draft}
            rows={2}
            onInput={(e) => setDraft((e.currentTarget as HTMLTextAreaElement).value)}
          />
          <Button variant="secondary" size="sm" onClick={submit} disabled={!draft.trim()}>Add note</Button>
        </div>
      </Card>
    </Section>
  );
}
