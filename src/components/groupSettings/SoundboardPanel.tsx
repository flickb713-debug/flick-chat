import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Play, Plus, Square, Trash2, Upload, Volume2 } from 'lucide-react';
import * as api from '../../services/flickApi';
import { isSafeMediaUrl } from '../../lib/validation';
import type { CommunitySoundboardItem } from '../../types/flick';

interface SoundboardPanelProps {
  groupId: string;
  currentUserId: string;
  canManage: boolean;
  maxSlots: number;
  activatedBoostLevel: number;
  onError: (msg: string) => void;
  onNotice?: (msg: string) => void;
}

export const SoundboardPanel: React.FC<SoundboardPanelProps> = ({
  groupId,
  currentUserId,
  canManage,
  maxSlots,
  activatedBoostLevel,
  onError,
  onNotice,
}) => {
  const [clips, setClips] = useState<CommunitySoundboardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('🔊');
  const [audioUrl, setAudioUrl] = useState('');
  const [volume, setVolume] = useState(0.85);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [saving, setSaving] = useState(false);
  const [playingClipId, setPlayingClipId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void api
      .fetchCommunitySoundboard(groupId)
      .then((res) => {
        if (!cancelled) setClips(res.sounds ?? []);
      })
      .catch((err) => {
        if (!cancelled) onError(api.extractApiErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      audioRef.current?.pause();
    };
  }, [groupId]);

  const stopPreview = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setPlayingClipId(null);
  };

  const togglePlay = (clip: CommunitySoundboardItem) => {
    if (playingClipId === clip.id) {
      stopPreview();
      return;
    }
    stopPreview();
    if (!isSafeMediaUrl(clip.audio_url)) return;
    try {
      const el = new Audio(clip.audio_url);
      el.volume = Math.max(0.1, Math.min(1, clip.volume ?? 0.85));
      el.onended = () => setPlayingClipId(null);
      audioRef.current = el;
      setPlayingClipId(clip.id);
      void el.play().catch(() => setPlayingClipId(null));
    } catch {
      setPlayingClipId(null);
    }
  };

  const handleAudioFile = async (file: File) => {
    if (file.size > 512 * 1024) {
      onError('Soundboard clips must be 512 KB or smaller (5 seconds max recommended).');
      return;
    }
    setUploadingAudio(true);
    try {
      const url = await api.uploadPublicAsset('group-assets', currentUserId, file);
      setAudioUrl(url);
      if (!name.trim()) {
        setName(file.name.replace(/\.[^.]+$/, '').slice(0, 32));
      }
    } catch (err) {
      onError(api.extractApiErrorMessage(err, 'Unable to upload soundboard audio.'));
    } finally {
      setUploadingAudio(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || saving) return;
    if (clips.length >= maxSlots) {
      onError(`Soundboard slot limit reached (${clips.length}/${maxSlots}). Boost server to unlock more slots.`);
      return;
    }
    if (!name.trim() || !audioUrl.trim()) return;
    setSaving(true);
    try {
      const created = await api.createCommunitySoundboardClip(groupId, {
        name: name.trim().slice(0, 32),
        emoji: emoji.trim() || undefined,
        audioUrl: audioUrl.trim(),
        volume,
      });
      setClips((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
      setName('');
      setAudioUrl('');
      onNotice?.(`Added "${created.name}" to Soundboard.`);
    } catch (err) {
      onError(api.extractApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (clip: CommunitySoundboardItem) => {
    if (!canManage || saving) return;
    if (playingClipId === clip.id) stopPreview();
    setSaving(true);
    try {
      await api.deleteCommunitySoundboardClip(groupId, clip.id);
      setClips((prev) => prev.filter((c) => c.id !== clip.id));
      onNotice?.(`Removed "${clip.name}" from Soundboard.`);
    } catch (err) {
      onError(api.extractApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold text-white">Soundboard</h3>
          <p className="text-xs text-[#A0A0A0] mt-0.5">
            Upload sound clips members can trigger live inside this server&apos;s Voice Rooms.
          </p>
        </div>
        <div className="px-3 py-1.5 rounded-xl bg-[#151515] border border-[#303030] text-right shrink-0">
          <div className="text-[10px] uppercase tracking-wider text-[#A0A0A0]">Slots Used</div>
          <div className="text-xs font-mono font-bold text-white tabular-nums">
            {clips.length} / {maxSlots} · Boost Lv.{activatedBoostLevel}
          </div>
        </div>
      </div>

      {canManage && (
        <form
          onSubmit={handleCreate}
          className="rounded-[20px] bg-[#151515] border border-[#303030] p-4 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              type="text"
              value={emoji}
              onChange={(e) => setEmoji(e.target.value.slice(0, 6))}
              placeholder="🔊"
              aria-label="Clip emoji"
              className="sm:col-span-2 h-11 px-3 rounded-[14px] bg-black border border-[#303030] text-center text-base text-white focus:outline-none focus:border-white/50"
            />
            <input
              type="text"
              maxLength={32}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Clip name (e.g. Airhorn)"
              className="sm:col-span-6 h-11 px-3.5 rounded-[14px] bg-black border border-[#303030] text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-white/50"
            />
            <label className="sm:col-span-4 h-11 px-3 rounded-[14px] bg-[#1E1E1E] border border-[#303030] hover:border-white/40 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer">
              {uploadingAudio ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{uploadingAudio ? 'Uploading...' : 'Upload Audio'}</span>
              <input
                type="file"
                accept="audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/webm"
                disabled={uploadingAudio || saving}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleAudioFile(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
            <input
              type="url"
              value={audioUrl}
              onChange={(e) => setAudioUrl(e.target.value)}
              placeholder="Or paste HTTPS audio clip URL (.mp3 / .wav / .ogg)"
              className="sm:col-span-8 h-10 px-3.5 rounded-[12px] bg-black border border-[#303030] text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-white/50"
            />
            <div className="sm:col-span-4 flex items-center gap-2 px-2">
              <span className="text-[11px] text-[#A0A0A0] shrink-0">Vol {Math.round(volume * 100)}%</span>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="w-full h-1.5 rounded-full accent-white bg-[#24242B] cursor-pointer"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving || uploadingAudio || !name.trim() || !audioUrl.trim() || clips.length >= maxSlots}
            className="w-full h-11 rounded-[14px] bg-white hover:bg-neutral-200 text-black text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <Plus className="w-4 h-4" />
            <span>{clips.length >= maxSlots ? `Slot Limit Reached (${maxSlots})` : 'Add Soundboard Clip'}</span>
          </button>
        </form>
      )}

      <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
        {loading ? (
          <div className="p-6 text-center text-xs text-[#A0A0A0]">Loading soundboard clips...</div>
        ) : clips.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <Volume2 className="w-6 h-6 text-[#A0A0A0] mx-auto" />
            <p className="text-xs text-[#A0A0A0]">
              No soundboard clips uploaded yet ({clips.length}/{maxSlots} slots used).
            </p>
          </div>
        ) : (
          clips.map((clip) => {
            const isPlaying = playingClipId === clip.id;
            return (
              <div
                key={clip.id}
                className="px-4 py-3 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => togglePlay(clip)}
                    aria-label={isPlaying ? `Stop ${clip.name}` : `Play ${clip.name}`}
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center cursor-pointer shrink-0 ${
                      isPlaying
                        ? 'bg-white text-black border-white'
                        : 'bg-black text-white border-[#303030] hover:border-white/50'
                    }`}
                  >
                    {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  </button>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      {clip.emoji ? `${clip.emoji} ` : ''}
                      {clip.name}
                    </p>
                    <p className="text-[11px] text-[#A0A0A0] font-mono tabular-nums">
                      Volume {Math.round((clip.volume ?? 0.85) * 100)}%
                    </p>
                  </div>
                </div>

                {canManage && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleDelete(clip)}
                    aria-label={`Delete ${clip.name}`}
                    className="w-9 h-9 rounded-xl bg-black border border-[#303030] text-[#A0A0A0] hover:text-white flex items-center justify-center cursor-pointer disabled:opacity-45 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
