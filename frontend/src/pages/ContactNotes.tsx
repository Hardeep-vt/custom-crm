import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, LoaderCircle, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { createContactNote, deleteContactNote, fetchContactNotes, updateContactNote, type ContactNote } from "../api/contacts";
import { useAuth } from "../auth/AuthProvider";

export function ContactNotes({ contactId }: { contactId: string }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [newNote, setNewNote] = useState("");
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const notesQuery = useQuery({ queryKey: ["contact-notes", contactId], queryFn: () => fetchContactNotes(contactId) });

  async function refreshNotes() {
    await queryClient.invalidateQueries({ queryKey: ["contact-notes", contactId] });
  }

  const addMutation = useMutation({
    mutationFn: () => createContactNote(contactId, newNote),
    onSuccess: async () => { setNewNote(""); setError(null); await refreshNotes(); },
    onError: (failure: Error) => setError(failure.message),
  });
  const updateMutation = useMutation({
    mutationFn: () => {
      if (!editing) throw new Error("Choose a note to edit");
      return updateContactNote(contactId, editing.id, editing.body);
    },
    onSuccess: async () => { setEditing(null); setError(null); await refreshNotes(); },
    onError: (failure: Error) => setError(failure.message),
  });
  const deleteMutation = useMutation({
    mutationFn: (noteId: string) => deleteContactNote(contactId, noteId),
    onSuccess: refreshNotes,
    onError: (failure: Error) => setError(failure.message),
  });

  return <section className="grid gap-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
    <form onSubmit={(event) => { event.preventDefault(); addMutation.mutate(); }} className="h-fit rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
      <div className="flex items-center gap-2"><FileText size={16} className="text-emerald-700" /><h2 className="text-sm font-semibold text-slate-800">Add a contact note</h2></div>
      <p className="mt-2 text-xs leading-5 text-slate-500">Share a conversation summary or useful detail with the team. Any salesperson can add a note to this contact.</p>
      <textarea required maxLength={5000} value={newNote} onChange={(event) => setNewNote(event.target.value)} placeholder="What did you learn from this contact?" rows={6} className="mt-4 w-full resize-y rounded-xl border border-slate-200 p-3.5 text-sm leading-6 text-slate-700 outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10" />
      <div className="mt-3 flex items-center justify-between"><span className="text-[10px] text-slate-400">{newNote.length}/5000</span><button type="submit" disabled={!newNote.trim() || addMutation.isPending} className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#18342d] px-3.5 text-xs font-semibold text-white disabled:opacity-50">{addMutation.isPending ? <LoaderCircle size={14} className="animate-spin" /> : <Plus size={14} />} Add note</button></div>
      {error && <p role="alert" className="mt-3 text-xs text-rose-700">{error}</p>}
    </form>
    <div className="space-y-3">
      <div className="flex items-end justify-between"><div><h2 className="text-sm font-semibold text-slate-800">Contact notes</h2><p className="mt-1 text-xs text-slate-500">Visible to everyone in the workspace.</p></div><button type="button" onClick={() => void notesQuery.refetch()} className="text-xs font-semibold text-emerald-800">Refresh</button></div>
      {notesQuery.isPending ? <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Loading notes…</p> : notesQuery.isError ? <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">{notesQuery.error.message}</p> : notesQuery.data.length ? notesQuery.data.map((note) => <NoteCard key={note.id} note={note} canManage={user?.role === "lead" || user?.id === note.author_id} editing={editing} setEditing={setEditing} onSave={() => updateMutation.mutate()} onCancel={() => setEditing(null)} onDelete={() => { if (window.confirm("Delete this contact note?")) deleteMutation.mutate(note.id); }} saving={updateMutation.isPending} deleting={deleteMutation.isPending} />) : <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center"><p className="text-sm font-semibold text-slate-700">No notes yet</p><p className="mt-1 text-xs text-slate-500">Add the first note about this contact.</p></div>}
    </div>
  </section>;
}

function NoteCard({ note, canManage, editing, setEditing, onSave, onCancel, onDelete, saving, deleting }: {
  note: ContactNote;
  canManage: boolean;
  editing: { id: string; body: string } | null;
  setEditing: (value: { id: string; body: string } | null) => void;
  onSave: () => void;
  onCancel: () => void;
  onDelete: () => void;
  saving: boolean;
  deleting: boolean;
}) {
  const isEditing = editing?.id === note.id;
  return <article className="rounded-2xl border border-slate-200/80 bg-white p-5">
    <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold text-slate-700">{note.author.name}</p><p className="mt-1 text-[10px] text-slate-400">{new Date(note.created_at).toLocaleString()}{note.updated_at !== note.created_at ? " · edited" : ""}</p></div>{canManage && !isEditing && <div className="flex gap-1"><button type="button" aria-label="Edit contact note" onClick={() => setEditing({ id: note.id, body: note.body })} className="rounded-lg p-2 text-slate-400 hover:bg-slate-50 hover:text-emerald-800"><Pencil size={14} /></button><button type="button" aria-label="Delete contact note" onClick={onDelete} disabled={deleting} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-700"><Trash2 size={14} /></button></div>}</div>
    {isEditing ? <div className="mt-3"><textarea maxLength={5000} value={editing.body} onChange={(event) => setEditing({ id: note.id, body: event.target.value })} rows={4} className="w-full rounded-xl border border-slate-200 p-3 text-sm leading-6 outline-none focus:border-emerald-600" /><div className="mt-2 flex justify-end gap-2"><button type="button" onClick={onCancel} className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-500">Cancel</button><button type="button" disabled={!editing.body.trim() || saving} onClick={onSave} className="rounded-lg bg-[#18342d] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save"}</button></div></div> : <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-600">{note.body}</p>}
  </article>;
}
