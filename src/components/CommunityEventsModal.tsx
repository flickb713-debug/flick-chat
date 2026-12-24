import React, { useEffect, useState } from 'react';
import {
  CalendarDays,
  Check,
  Clock,
  Edit3,
  Loader2,
  MapPin,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  createCommunityEvent,
  deleteCommunityEvent,
  fetchCommunityEvents,
  rsvpCommunityEvent,
  updateCommunityEvent,
} from '../services/flickApi';
import { dedupeById, dedupeByKey } from '../lib/dedupe';
import type { CommunityEvent } from '../types/flick';

export function CommunityEventsModal({
  groupId,
  groupName,
  canManageEvents,
  initialShowCreate = false,
  onClose,
}: {
  groupId: string;
  groupName: string;
  canManageEvents: boolean;
  initialShowCreate?: boolean;
  onClose: () => void;
}) {
  const [events, setEvents] = useState<CommunityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [migrationReady, setMigrationReady] = useState(true);
  const [showForm, setShowForm] = useState(initialShowCreate && canManageEvents);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [startsAt, setStartsAt] = useState(() => {
    const d = new Date(Date.now() + 86_400_000);
    d.setMinutes(0, 0, 0);
    return d.toISOString().slice(0, 16);
  });
  const [saving, setSaving] = useState(false);

  const loadEvents = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCommunityEvents(groupId);
      setEvents(dedupeById(res.events ?? []));
      setMigrationReady(res.migration027Applied !== false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load events.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadEvents();
  }, [groupId]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setLocation('');
    const d = new Date(Date.now() + 86_400_000);
    d.setMinutes(0, 0, 0);
    setStartsAt(d.toISOString().slice(0, 16));
    setShowForm(false);
  };

  const handleSave = async () => {
    if (title.trim().length < 2) {
      setError('Event title must be at least 2 characters.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const isoStart = new Date(startsAt).toISOString();
      if (editingId) {
        const updated = await updateCommunityEvent(groupId, editingId, {
          title: title.trim(),
          description: description.trim(),
          location: location.trim() || undefined,
          starts_at: isoStart,
        });
        setEvents((prev) =>
          prev.map((ev) => (ev.id === editingId ? { ...ev, ...updated } : ev))
        );
      } else {
        const created = await createCommunityEvent(groupId, {
          title: title.trim(),
          description: description.trim(),
          location: location.trim() || undefined,
          starts_at: isoStart,
        });
        setEvents((prev) => dedupeById([created, ...prev]));
      }
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save event.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelEvent = async (ev: CommunityEvent) => {
    setError(null);
    try {
      const updated = await updateCommunityEvent(groupId, ev.id, { status: 'cancelled' });
      setEvents((prev) => prev.map((e) => (e.id === ev.id ? { ...e, ...updated } : e)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel event.');
    }
  };

  const handleDeleteEvent = async (evId: string) => {
    setError(null);
    try {
      await deleteCommunityEvent(groupId, evId);
      setEvents((prev) => prev.filter((e) => e.id !== evId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete event.');
    }
  };

  const handleRsvp = async (ev: CommunityEvent) => {
    setError(null);
    const nextAction = ev.attending_by_me ? 'leave' : 'join';
    try {
      const res = await rsvpCommunityEvent(groupId, ev.id, nextAction);
      setEvents((prev) =>
        prev.map((e) =>
          e.id === ev.id
            ? {
                ...e,
                attending_by_me: res.attending,
                attendees_count: res.attendees_count,
              }
            : e
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update RSVP.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full h-full sm:h-auto sm:max-h-[88vh] sm:max-w-xl bg-[#000000] sm:rounded-3xl border border-[#303030] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#303030] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-white flex items-center gap-2 truncate">
              <CalendarDays className="w-5 h-5 shrink-0" />
              Community Events
            </h2>
            <p className="text-xs text-[#A0A0A0] truncate mt-0.5">{groupName}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {canManageEvents && !showForm && (
              <button
                type="button"
                onClick={() => setShowForm(true)}
                className="h-10 px-3.5 rounded-xl bg-white text-black text-xs font-semibold flex items-center gap-1.5 hover:bg-neutral-200 transition cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Create Event
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="h-10 w-10 rounded-xl flex items-center justify-center text-[#A0A0A0] hover:text-white hover:bg-white/10 transition cursor-pointer"
              aria-label="Close events"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {error && (
            <div className="rounded-xl border border-white/25 bg-white/10 px-3.5 py-2.5 text-xs text-white flex items-center justify-between gap-2">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void loadEvents()}
                className="underline cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {!migrationReady && (
            <div className="rounded-2xl border border-white/20 bg-[#000000] p-4 text-xs text-neutral-300">
              Events require database Migration 029 (<code className="text-white">supabase/migrations/029_complete_community_rebuild.sql</code>) to be applied in Supabase SQL Editor.
            </div>
          )}

          {showForm && canManageEvents && (
            <div className="rounded-2xl border border-white/20 bg-[#000000] p-4 space-y-3">
              <div className="text-sm font-semibold text-white">
                {editingId ? 'Edit Event' : 'New Event'}
              </div>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={100}
                placeholder="Event title"
                className="w-full h-11 rounded-xl bg-black border border-[#303030] px-3 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-white"
              />
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={600}
                rows={3}
                placeholder="Event description, rules, or agenda"
                className="w-full rounded-xl bg-black border border-[#303030] p-3 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-white resize-none"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="datetime-local"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className="h-11 rounded-xl bg-black border border-[#303030] px-3 text-xs text-white focus:outline-none focus:border-white"
                />
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  maxLength={120}
                  placeholder="Voice Room 1 or link"
                  className="h-11 rounded-xl bg-black border border-[#303030] px-3 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-white"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={resetForm}
                  className="h-10 px-4 rounded-xl border border-[#303030] text-xs font-semibold text-neutral-300 hover:bg-white/10 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="h-10 px-4 rounded-xl bg-white text-black text-xs font-semibold flex items-center gap-1.5 hover:bg-neutral-200 disabled:opacity-60 transition cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {editingId ? 'Save Changes' : 'Publish Event'}
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="space-y-3">
              {[1, 2].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-2xl border border-[#303030] bg-[#000000] animate-pulse"
                />
              ))}
            </div>
          ) : events.length === 0 ? (
            <div className="rounded-2xl border border-[#303030] bg-[#000000] p-8 text-center">
              <CalendarDays className="w-8 h-8 text-neutral-500 mx-auto mb-2.5" />
              <div className="text-sm font-semibold text-white">No events scheduled yet</div>
              <p className="text-xs text-[#A0A0A0] mt-1">
                {canManageEvents
                  ? 'Create a voice hangout, watch party, or tournament event.'
                  : 'Check back soon for upcoming community events.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {events.map((ev) => {
                const isCancelled = ev.status === 'cancelled';
                return (
                  <div
                    key={ev.id}
                    className={`rounded-2xl border p-4 space-y-3 ${
                      isCancelled
                        ? 'border-[#303030] bg-[#000000] opacity-65'
                        : 'border-[#303030] bg-[#000000]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-white">{ev.title}</span>
                          {isCancelled && (
                            <span className="px-2 py-0.5 rounded-md border border-white/20 text-[10px] font-semibold uppercase tracking-wider text-neutral-300">
                              Cancelled
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#A0A0A0] mt-1.5">
                          <span className="flex items-center gap-1 tabular-nums">
                            <Clock className="w-3.5 h-3.5" />
                            {new Date(ev.starts_at).toLocaleString()}
                          </span>
                          {ev.location && (
                            <span className="flex items-center gap-1">
                              <MapPin className="w-3.5 h-3.5" />
                              {ev.location}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-xl border border-[#303030] bg-black text-xs text-white flex items-center gap-1 tabular-nums shrink-0">
                        <Users className="w-3.5 h-3.5" />
                        {ev.attendees_count ?? 0}
                      </span>
                    </div>

                    {ev.description && (
                      <p className="text-xs text-neutral-300 leading-relaxed whitespace-pre-wrap">
                        {ev.description}
                      </p>
                    )}

                    {Array.isArray(ev.attendees) && ev.attendees.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] text-neutral-500 mr-1">Going:</span>
                        {dedupeByKey(ev.attendees, (a) => a.user_id).slice(0, 6).map((a) => (
                          <span
                            key={a.user_id}
                            className="px-2 py-0.5 rounded-lg bg-white/10 text-[11px] text-neutral-200"
                          >
                            {a.profile?.display_name || 'Member'}
                          </span>
                        ))}
                        {ev.attendees.length > 6 && (
                          <span className="text-[11px] text-neutral-500">
                            +{ev.attendees.length - 6} more
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isCancelled}
                        onClick={() => void handleRsvp(ev)}
                        className={`h-10 px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40 ${
                          ev.attending_by_me
                            ? 'border border-white/25 bg-black text-white hover:bg-white/10'
                            : 'bg-white text-black hover:bg-neutral-200'
                        }`}
                      >
                        {ev.attending_by_me && <Check className="w-3.5 h-3.5" />}
                        {ev.attending_by_me ? 'Leave RSVP' : 'Join Event'}
                      </button>

                      {canManageEvents && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(ev.id);
                              setTitle(ev.title);
                              setDescription(ev.description || '');
                              setLocation(ev.location || '');
                              setStartsAt(new Date(ev.starts_at).toISOString().slice(0, 16));
                              setShowForm(true);
                            }}
                            className="h-9 w-9 rounded-xl border border-[#303030] text-neutral-300 hover:text-white hover:bg-white/10 flex items-center justify-center transition cursor-pointer"
                            aria-label="Edit event"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {!isCancelled && (
                            <button
                              type="button"
                              onClick={() => void handleCancelEvent(ev)}
                              className="h-9 px-2.5 rounded-xl border border-[#303030] text-[11px] text-neutral-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteEvent(ev.id)}
                            className="h-9 w-9 rounded-xl border border-[#303030] text-[#A0A0A0] hover:text-white hover:bg-white/10 flex items-center justify-center transition cursor-pointer"
                            aria-label="Delete event"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
