import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus, Search } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import {
  listSavedNotes,
  noteAudiences,
  saveNote,
  setDefaultNote,
  setNoteActive,
  type NoteInput,
  type NoteStatus,
  type NoteVisibility,
  type SavedNote,
} from "../api/quoteNotes";
import { useAuth } from "../auth/AuthProvider";

const queryKey = ["quote-notes"];
const panel = "rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5";
const field =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus-visible:outline-emerald-700";
const button =
  "inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primary =
  "inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white hover:bg-[#24483e] disabled:opacity-50";

export function QuoteSavedNotesPage() {
  const { user } = useAuth();
  return (
    <div className="space-y-4">
      <Link
        to="/quotes"
        className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Back to Quotes
      </Link>
      <h1 className="text-[28px] font-semibold tracking-tight text-[#14211f] sm:text-[32px]">
        Saved notes
      </h1>
      {user?.role === "lead" ? (
        <NotesManager />
      ) : (
        <p className={panel + " text-sm text-slate-600"}>
          Only team leads can manage saved notes. Active notes are available when creating a quote.
        </p>
      )}
    </div>
  );
}

function NotesManager() {
  const [search, setSearch] = useState("");
  const [visibility, setVisibility] = useState<NoteVisibility | "">("");
  const [status, setStatus] = useState<NoteStatus | "">("");
  const [editing, setEditing] = useState<SavedNote | "new" | null>(null);
  const [notice, setNotice] = useState("");
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: [...queryKey, search, visibility, status],
    queryFn: ({ signal }) => listSavedNotes(search, visibility, status, signal),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey });
  const action = useMutation({
    mutationFn: ({ note, useDefault }: { note: SavedNote; useDefault: boolean }) =>
      useDefault ? setDefaultNote(note.id) : setNoteActive(note.id, !note.active),
    onSuccess: async (result, { useDefault }) => {
      if (editing !== "new" && editing?.id === result.id) setEditing(null);
      setNotice(
        useDefault
          ? "Default note updated."
          : result.active
            ? "Note activated."
            : "Note deactivated.",
      );
      await refresh();
    },
  });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">Internal notes are visible only in the CRM.</p>
        <button type="button" className={primary} onClick={() => setEditing("new")}>
          <Plus size={16} aria-hidden="true" /> New note
        </button>
      </div>
      {editing && (
        <NoteEditor
          key={editing === "new" ? "new" : editing.id}
          initial={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            setNotice("Note saved.");
            await refresh();
          }}
        />
      )}
      <div className={panel + " grid gap-3 md:grid-cols-[minmax(0,2fr)_1fr_1fr]"}>
        <label className="relative block">
          <Search
            size={15}
            aria-hidden="true"
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            className={field + " pl-9"}
            type="search"
            aria-label="Search saved notes"
            placeholder="Search by title or content"
            maxLength={160}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <select
          className={field}
          aria-label="Filter by visibility"
          value={visibility}
          onChange={(event) => setVisibility(event.target.value as NoteVisibility | "")}
        >
          <option value="">All visibility</option>
          <option value="internal">Internal</option>
          <option value="customer">Customer-facing</option>
        </select>
        <select
          className={field}
          aria-label="Filter by status"
          value={status}
          onChange={(event) => setStatus(event.target.value as NoteStatus | "")}
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>
      {notice && (
        <p role="status" className="text-sm text-emerald-800">
          {notice}
        </p>
      )}
      {(list.error || action.error) && (
        <p role="alert" className="text-sm text-rose-700">
          {(action.error ?? list.error)?.message}
        </p>
      )}
      {list.isPending && (
        <p role="status" className="text-sm text-slate-600">
          Loading saved notes…
        </p>
      )}
      {list.data?.length === 0 && (
        <p className={panel + " text-sm text-slate-600"}>No notes match these filters.</p>
      )}
      {list.data?.map((note) => (
        <article key={note.id} className={panel + " space-y-3"}>
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="wrap-break-word font-semibold">{note.title}</h2>
              <p className="mt-1 text-xs text-slate-600">
                {noteAudiences[note.visibility]} · {note.active ? "Active" : "Inactive"}
                {note.is_default ? " · Default" : ""}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={button}
                onClick={() => setEditing(note)}
                aria-label={`Edit ${note.title}`}
              >
                Edit
              </button>
              {note.active && !note.is_default && (
                <button
                  type="button"
                  className={button}
                  disabled={action.isPending}
                  onClick={() => action.mutate({ note, useDefault: true })}
                  aria-label={`Set ${note.title} as default`}
                >
                  Set default
                </button>
              )}
              <button
                type="button"
                className={button}
                disabled={action.isPending}
                onClick={() => action.mutate({ note, useDefault: false })}
                aria-label={`${note.active ? "Deactivate" : "Activate"} ${note.title}`}
              >
                {note.active ? "Deactivate" : "Activate"}
              </button>
            </div>
          </header>
          <p className="wrap-break-word whitespace-pre-wrap text-sm text-slate-700">
            {note.content}
          </p>
        </article>
      ))}
    </div>
  );
}

function NoteEditor({
  initial,
  onClose,
  onSaved,
}: {
  initial?: SavedNote;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [values, setValues] = useState<NoteInput>(() =>
    initial
      ? {
          title: initial.title,
          content: initial.content,
          visibility: initial.visibility,
        }
      : { title: "", content: "", visibility: "internal" },
  );
  const save = useMutation({ mutationFn: () => saveNote(values, initial?.id), onSuccess: onSaved });
  return (
    <form
      className={panel + " space-y-3"}
      onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending) save.mutate();
      }}
    >
      <h2 className="font-semibold">{initial ? "Edit note" : "New note"}</h2>
      <fieldset disabled={save.isPending} className="space-y-3">
        <label className="block space-y-1 text-sm font-medium">
          Note title
          <input
            className={field}
            required
            maxLength={160}
            value={values.title}
            onChange={(event) => setValues({ ...values, title: event.target.value })}
          />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          Visibility
          <select
            className={field}
            value={values.visibility}
            onChange={(event) =>
              setValues({
                ...values,
                visibility: event.target.value === "customer" ? "customer" : "internal",
              })
            }
          >
            <option value="internal">Internal</option>
            <option value="customer">Customer-facing</option>
          </select>
        </label>
        <label className="block space-y-1 text-sm font-medium">
          Content
          <textarea
            className={field}
            rows={5}
            required
            maxLength={10000}
            value={values.content}
            onChange={(event) => setValues({ ...values, content: event.target.value })}
          />
        </label>
      </fieldset>
      {save.error && (
        <p role="alert" className="text-sm text-rose-700">
          {save.error.message}
        </p>
      )}
      <div className="flex gap-2">
        <button className={primary} disabled={save.isPending}>
          Save note
        </button>
        <button type="button" className={button} disabled={save.isPending} onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
