'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { NotebookPen, Plus, Search, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface NoteItem {
  id: string;
  title: string;
  content: string;
  noteType: string;
  tags: string[];
  updatedAt: string;
}

export default function NotesPage() {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [noteType, setNoteType] = useState('QUICK');

  const loadNotes = useCallback(async () => {
    const params = new URLSearchParams();
    if (typeFilter) params.set('type', typeFilter);
    if (search.trim()) params.set('search', search.trim());
    const res = await apiFetch<NoteItem[]>(`/notes?${params.toString()}`);
    setNotes(res);
  }, [typeFilter, search]);

  useEffect(() => {
    loadNotes();
  }, [loadNotes]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    await apiFetch('/notes', {
      method: 'POST',
      body: JSON.stringify({
        title: title.trim(),
        content: content.trim(),
        noteType,
        journalDate: noteType === 'JOURNAL' ? new Date().toISOString().slice(0, 10) : undefined,
      }),
    });
    setTitle('');
    setContent('');
    await loadNotes();
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this note?')) return;
    await apiFetch(`/notes/${id}`, { method: 'DELETE' });
    await loadNotes();
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Notes & Daily Journal</h1>
          <p className="text-sm text-df-muted">
            Private quick notes, daily reflections, academic notes, and project notes.
          </p>
        </div>

        <form onSubmit={handleCreate} className="space-y-3 rounded-xl border border-df-border bg-df-card p-5">
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Note title..."
              className="flex-1 rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
            />
            <select
              value={noteType}
              onChange={(e) => setNoteType(e.target.value)}
              className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
            >
              <option value="QUICK">Quick Note</option>
              <option value="JOURNAL">Daily Journal</option>
              <option value="ACADEMIC">Academic</option>
              <option value="PROJECT">Project Note</option>
            </select>
          </div>
          <textarea
            rows={3}
            required
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write your note or reflection..."
            className="w-full rounded-lg border border-df-border bg-df-bg p-3 text-sm"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-df-primary px-4 py-2 text-sm font-medium text-white"
          >
            <Plus className="h-4 w-4" />
            <span>Save Note</span>
          </button>
        </form>

        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-df-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search notes..."
              className="w-full rounded-lg border border-df-border bg-df-card py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-lg border border-df-border bg-df-card px-3 py-2 text-sm"
          >
            <option value="">All Types</option>
            <option value="QUICK">Quick Notes</option>
            <option value="JOURNAL">Daily Journal</option>
            <option value="ACADEMIC">Academic</option>
            <option value="PROJECT">Project</option>
          </select>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {notes.map((n) => (
            <div key={n.id} className="rounded-xl border border-df-border bg-df-card p-5">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2 font-semibold">
                  <NotebookPen className="h-4 w-4 text-df-secondary" />
                  <span>{n.title}</span>
                </div>
                <button
                  onClick={() => handleDelete(n.id)}
                  className="text-df-muted hover:text-df-error"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-1 text-[11px] text-df-muted">
                {n.noteType} · {new Date(n.updatedAt).toLocaleDateString()}
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm text-df-text/90">{n.content}</p>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
