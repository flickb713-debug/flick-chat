import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, ImagePlus, Loader2, RotateCcw } from 'lucide-react';
import {
  SUPPORTED_LANGUAGES,
  getAppLogo,
  getChatBackground,
  getLanguage,
  isAllowedBackgroundFile,
  setAppLogo,
  setChatBackground,
  setLanguage,
  type AppLogoId,
} from '../../lib/appPreferences';
import { isNativeAndroid, pickNativeImageAsFile } from '../../lib/capacitorBridge';
import type { MotionPreferences } from '../../types/flick';
import { BrandLogo } from '../BrandLogo';
import {
  SETTINGS_TAP_TRANSITION,
  SettingsBanner,
  SettingsCard,
  SettingsPageFrame,
  SettingsToggleRow,
} from './SettingsShell';

const LOGO_CHOICES: Array<{ id: AppLogoId; label: string; description: string }> = [
  { id: 'default', label: 'Default FLICK CHAT Logo', description: 'Classic shark emblem' },
  { id: 'alt1', label: 'Alternative Logo 1', description: 'Monochrome minimal ring mark' },
  { id: 'alt2', label: 'Alternative Logo 2', description: 'Sharp geometric bolt crest' },
  { id: 'alt3', label: 'Alternative Logo 3', description: 'Square outline studio badge' },
];

export const AppLogoPage: React.FC<{
  reducedMotion?: boolean;
  onBack: () => void;
}> = ({ reducedMotion = false, onBack }) => {
  const [appliedLogo, setAppliedLogo] = useState<AppLogoId>(() => getAppLogo());
  const [previewLogo, setPreviewLogo] = useState<AppLogoId>(() => getAppLogo());
  const [notice, setNotice] = useState<string | null>(null);

  const handleApply = () => {
    setAppLogo(previewLogo);
    setAppliedLogo(previewLogo);
    setNotice('App logo updated across FLICK CHAT.');
  };

  const handleRestore = () => {
    setAppLogo('default');
    setAppliedLogo('default');
    setPreviewLogo('default');
    setNotice('Default FLICK CHAT logo restored.');
  };

  return (
    <SettingsPageFrame
      title="App Logo"
      subtitle="Choose your FLICK CHAT emblem"
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      {notice && <SettingsBanner message={notice} />}

      {/* Live Preview */}
      <SettingsCard className="flex flex-col items-center text-center py-8 space-y-3">
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#DADADA]">
          Live Preview
        </p>
        <motion.div
          key={previewLogo}
          initial={reducedMotion ? false : { opacity: 0.7, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={SETTINGS_TAP_TRANSITION}
        >
          <BrandLogo size="lg" layout="stacked" variantOverride={previewLogo} />
        </motion.div>
      </SettingsCard>

      {/* 4 Logo Choices */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {LOGO_CHOICES.map((choice) => {
          const isSelected = previewLogo === choice.id;
          const isApplied = appliedLogo === choice.id;
          return (
            <motion.button
              key={choice.id}
              type="button"
              whileTap={{ scale: 0.97 }}
              transition={SETTINGS_TAP_TRANSITION}
              onClick={() => {
                setPreviewLogo(choice.id);
                setNotice(null);
              }}
              className={`rounded-[24px] p-4 text-left flex items-center gap-3.5 transition-colors cursor-pointer ${
                isSelected
                  ? 'border border-white/75 bg-[#141416]'
                  : 'border border-white/20 bg-[#0B0B0B] hover:bg-[#111111] hover:border-white/35'
              }`}
            >
              <div className="shrink-0">
                <BrandLogo size="sm" showWordmark={false} variantOverride={choice.id} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white truncate">{choice.label}</p>
                <p className="text-xs text-[#DADADA] truncate mt-0.5">
                  {isApplied ? `${choice.description} · Active` : choice.description}
                </p>
              </div>
              {isSelected && (
                <span className="w-6 h-6 rounded-full bg-white text-black flex items-center justify-center shrink-0">
                  <Check className="w-3.5 h-3.5" />
                </span>
              )}
            </motion.button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          transition={SETTINGS_TAP_TRANSITION}
          onClick={handleApply}
          className="min-h-[48px] rounded-[22px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors cursor-pointer"
        >
          Apply Logo
        </motion.button>
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          transition={SETTINGS_TAP_TRANSITION}
          onClick={handleRestore}
          className="min-h-[48px] rounded-[22px] border border-white/20 bg-[#111111] text-white text-sm font-semibold hover:bg-white/[0.10] hover:border-white/35 transition-colors flex items-center justify-center gap-2 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4 text-white" />
          <span>Restore Default</span>
        </motion.button>
      </div>
    </SettingsPageFrame>
  );
};

export const ChatBackgroundPage: React.FC<{
  reducedMotion?: boolean;
  onBack: () => void;
}> = ({ reducedMotion = false, onBack }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const initial = getChatBackground();
  const [savedPref, setSavedPref] = useState(initial);
  const [draftMode, setDraftMode] = useState<'default' | 'custom'>(initial.mode);
  const [draftUrl, setDraftUrl] = useState<string | null>(initial.url);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('Could not read selected image.'));
      };
      reader.onerror = () => reject(new Error('Could not read selected image.'));
      reader.readAsDataURL(file);
    });

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setNotice(null);
    if (!isAllowedBackgroundFile(file)) {
      setError('Unsupported file format. Please choose a JPG, JPEG, PNG, or WEBP image.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setError('Image is larger than 4 MB. Please pick a smaller image.');
      return;
    }
    setBusy(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setDraftMode('custom');
      setDraftUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to preview image.');
    } finally {
      setBusy(false);
    }
  };

  const handlePickImage = async () => {
    setError(null);
    if (isNativeAndroid()) {
      try {
        const nativeFile = await pickNativeImageAsFile();
        if (nativeFile) {
          await handleFileSelected(nativeFile);
        }
        return;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to open Android photo picker.');
        return;
      }
    }
    fileInputRef.current?.click();
  };

  const handleSave = () => {
    setError(null);
    setNotice(null);
    try {
      const next =
        draftMode === 'custom' && draftUrl
          ? { mode: 'custom' as const, url: draftUrl }
          : { mode: 'default' as const, url: null };
      setChatBackground(next);
      setSavedPref(next);
      setNotice('Chat background saved. Applies strictly to chat conversations.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save chat background.');
    }
  };

  const handleCancel = () => {
    setDraftMode(savedPref.mode);
    setDraftUrl(savedPref.url);
    setError(null);
    setNotice(null);
    onBack();
  };

  const handleRestoreDefault = () => {
    setDraftMode('default');
    setDraftUrl(null);
    setChatBackground({ mode: 'default', url: null });
    setSavedPref({ mode: 'default', url: null });
    setNotice('Default black chat background restored.');
  };

  return (
    <SettingsPageFrame
      title="Customize Chat Background"
      subtitle="Applies only to chat conversations"
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      {notice && <SettingsBanner message={notice} />}
      {error && <SettingsBanner tone="error" message={error} />}

      {/* Live Conversation Preview */}
      <SettingsCard className="p-0 overflow-hidden">
        <div
          className="relative h-52 w-full bg-[#000000] flex flex-col justify-end p-4 gap-2.5 bg-cover bg-center"
          style={
            draftMode === 'custom' && draftUrl
              ? { backgroundImage: `url("${draftUrl.replace(/"/g, '')}")` }
              : undefined
          }
        >
          {draftMode === 'custom' && draftUrl && (
            <div className="absolute inset-0 bg-black/55 pointer-events-none" />
          )}
          <div className="relative z-10 self-start max-w-[75%] rounded-[20px] border border-white/25 bg-[#111111]/95 px-4 py-2.5 text-xs font-medium text-white">
            Hey! Ready for the squad match?
          </div>
          <div className="relative z-10 self-end max-w-[75%] rounded-[20px] border border-white/80 bg-white px-4 py-2.5 text-xs font-semibold text-black">
            Joining voice now.
          </div>
        </div>
      </SettingsCard>

      {/* Option A: Default Black */}
      <motion.button
        type="button"
        whileTap={{ scale: 0.975 }}
        transition={SETTINGS_TAP_TRANSITION}
        onClick={() => {
          setDraftMode('default');
          setError(null);
        }}
        className={`w-full rounded-[24px] p-4 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
          draftMode === 'default'
            ? 'border border-white/75 bg-[#141416]'
            : 'border border-white/20 bg-[#0B0B0B] hover:bg-[#111111] hover:border-white/35'
        }`}
      >
        <div>
          <p className="text-sm font-semibold text-white">Default Black</p>
          <p className="text-xs text-[#DADADA] mt-0.5">
            Restore original pure black chat background
          </p>
        </div>
        {draftMode === 'default' && (
          <span className="w-6 h-6 rounded-full bg-white text-black flex items-center justify-center shrink-0">
            <Check className="w-3.5 h-3.5" />
          </span>
        )}
      </motion.button>

      {/* Option B: Custom Background */}
      <div
        className={`rounded-[24px] p-4 space-y-3 transition-colors ${
          draftMode === 'custom'
            ? 'border border-white/75 bg-[#141416]'
            : 'border border-white/20 bg-[#0B0B0B]'
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-white">Custom Background</p>
            <p className="text-xs text-[#DADADA] mt-0.5">
              Supports JPG, JPEG, PNG and WEBP images (max 4 MB)
            </p>
          </div>
          {draftMode === 'custom' && draftUrl && (
            <span className="w-6 h-6 rounded-full bg-white text-black flex items-center justify-center shrink-0">
              <Check className="w-3.5 h-3.5" />
            </span>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            e.target.value = '';
            void handleFileSelected(file);
          }}
        />

        <motion.button
          type="button"
          disabled={busy}
          whileTap={{ scale: 0.97 }}
          transition={SETTINGS_TAP_TRANSITION}
          onClick={() => void handlePickImage()}
          className="w-full min-h-[48px] rounded-[20px] border border-white/25 bg-[#111111] text-white text-sm font-semibold hover:bg-white/[0.10] hover:border-white/40 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
        >
          {busy ? (
            <Loader2 className="w-4 h-4 animate-spin text-white" />
          ) : (
            <ImagePlus className="w-4 h-4 text-white" />
          )}
          <span>{draftUrl ? 'Choose Different Image' : 'Upload Image'}</span>
        </motion.button>
      </div>

      <div className="grid grid-cols-2 gap-3 pt-1">
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          transition={SETTINGS_TAP_TRANSITION}
          onClick={handleCancel}
          className="min-h-[48px] rounded-[22px] border border-white/20 bg-[#111111] text-white text-sm font-semibold hover:bg-white/[0.10] hover:border-white/35 transition-colors cursor-pointer"
        >
          Cancel
        </motion.button>
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          transition={SETTINGS_TAP_TRANSITION}
          onClick={handleSave}
          className="min-h-[48px] rounded-[22px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors cursor-pointer"
        >
          Save
        </motion.button>
      </div>

      <motion.button
        type="button"
        whileTap={{ scale: 0.97 }}
        transition={SETTINGS_TAP_TRANSITION}
        onClick={handleRestoreDefault}
        className="w-full min-h-[46px] rounded-[20px] border border-white/20 bg-[#0B0B0B] text-xs font-semibold text-white hover:bg-white/[0.08] hover:border-white/35 transition-colors flex items-center justify-center gap-2 cursor-pointer"
      >
        <RotateCcw className="w-3.5 h-3.5 text-white" />
        <span>Restore Default Black</span>
      </motion.button>
    </SettingsPageFrame>
  );
};

export const AppearancePage: React.FC<{
  motionPrefs: MotionPreferences;
  onUpdateMotionPrefs: (next: MotionPreferences) => void;
  onBack: () => void;
}> = ({ motionPrefs, onUpdateMotionPrefs, onBack }) => (
  <SettingsPageFrame
    title="Appearance"
    subtitle="Display & motion preferences"
    onBack={onBack}
    reducedMotion={motionPrefs.reducedMotion}
  >
    <SettingsCard className="divide-y divide-white/[0.08]">
      <SettingsToggleRow
        title="Reduced Motion"
        subtitle="Minimize transitions and micro-animations across the app"
        checked={motionPrefs.reducedMotion}
        onToggle={(next) => onUpdateMotionPrefs({ ...motionPrefs, reducedMotion: next })}
      />
      <SettingsToggleRow
        title="Sound Effects"
        subtitle="Play subtle interface chimes for incoming messages and calls"
        checked={motionPrefs.soundEffects}
        onToggle={(next) => onUpdateMotionPrefs({ ...motionPrefs, soundEffects: next })}
      />
    </SettingsCard>
  </SettingsPageFrame>
);

export const LanguagePage: React.FC<{
  reducedMotion?: boolean;
  onBack: () => void;
}> = ({ reducedMotion = false, onBack }) => {
  const [selected, setSelected] = useState(() => getLanguage());
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <SettingsPageFrame
      title="Language"
      subtitle="Select preferred app language"
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      {notice && <SettingsBanner message={notice} />}
      <SettingsCard className="p-3 space-y-2">
        {SUPPORTED_LANGUAGES.map((lang) => {
          const active = selected === lang.code;
          return (
            <motion.button
              key={lang.code}
              type="button"
              whileTap={{ scale: 0.975 }}
              transition={SETTINGS_TAP_TRANSITION}
              onClick={() => {
                setSelected(lang.code);
                setLanguage(lang.code);
                setNotice(`Language preference saved: ${lang.label}.`);
              }}
              className={`w-full min-h-[54px] px-4 rounded-[20px] flex items-center justify-between text-left transition-colors cursor-pointer ${
                active
                  ? 'bg-white text-black border border-white/80'
                  : 'bg-[#111111] text-white border border-white/15 hover:bg-white/[0.10] hover:border-white/30'
              }`}
            >
              <div>
                <p className="text-sm font-semibold">{lang.label}</p>
                <p className={`text-xs ${active ? 'text-black/80 font-medium' : 'text-[#DADADA]'}`}>
                  {lang.nativeLabel}
                </p>
              </div>
              {active && <Check className="w-4 h-4 shrink-0" />}
            </motion.button>
          );
        })}
      </SettingsCard>
    </SettingsPageFrame>
  );
};
