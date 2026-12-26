import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, ImagePlus, Loader2, RotateCcw, Search, X } from 'lucide-react';
import {
  APP_EVENTS,
  SUPPORTED_LANGUAGES,
  getAppLogo,
  getChatBackground,
  getLanguage,
  getLanguageMeta,
  getTheme,
  isAllowedBackgroundFile,
  setAppLogo,
  setChatBackground,
  setTheme,
  type AppLogoId,
  type ThemeMode,
} from '../../lib/appPreferences';
import { isNativeAndroid, pickNativeImageAsFile } from '../../lib/capacitorBridge';
import { useI18n } from '../../lib/i18n';
import type { MotionPreferences } from '../../types/flick';
import { BrandLogo } from '../BrandLogo';
import {
  SETTINGS_TAP_TRANSITION,
  SettingsBanner,
  SettingsCard,
  SettingsPageFrame,
  SettingsSectionLabel,
  SettingsToggleRow,
} from './SettingsShell';

const DARK_PREVIEW_IMAGE = '/src/assets/images/appearance_dark_preview_1798211757618.jpg';
const LIGHT_PREVIEW_IMAGE = '/src/assets/images/appearance_light_preview_1798211757687.jpg';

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
  const { t } = useI18n();
  const [appliedLogo, setAppliedLogo] = useState<AppLogoId>(() => getAppLogo());
  const [previewLogo, setPreviewLogo] = useState<AppLogoId>(() => getAppLogo());
  const [notice, setNotice] = useState<string | null>(null);

  const handleApply = () => {
    setAppLogo(previewLogo);
    setAppliedLogo(previewLogo);
    setNotice(t('logo.updated'));
  };

  const handleRestore = () => {
    setAppLogo('default');
    setAppliedLogo('default');
    setPreviewLogo('default');
    setNotice(t('logo.restored'));
  };

  return (
    <SettingsPageFrame
      title={t('settings.appLogo.title')}
      subtitle={t('logo.subtitle')}
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      {notice && <SettingsBanner message={notice} />}

      {/* Live Preview */}
      <SettingsCard className="flex flex-col items-center text-center py-8 space-y-3">
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#DADADA] light:text-[#52525B]">
          {t('logo.livePreview')}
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
              className={`rounded-[24px] p-4 text-start flex items-center gap-3.5 transition-colors cursor-pointer ${
                isSelected
                  ? 'border border-white/75 light:border-[#0A0A0B] bg-[#141416] light:bg-white'
                  : 'border border-white/20 light:border-black/10 bg-[#0B0B0B] light:bg-white hover:bg-[#111111] light:hover:bg-[#F1F1F4] hover:border-white/35 light:hover:border-black/25'
              }`}
            >
              <div className="shrink-0">
                <BrandLogo size="sm" showWordmark={false} variantOverride={choice.id} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white light:text-[#0A0A0B] truncate">
                  {choice.label}
                </p>
                <p className="text-xs text-[#DADADA] light:text-[#52525B] truncate mt-0.5">
                  {isApplied ? `${choice.description} · ${t('common.active')}` : choice.description}
                </p>
              </div>
              {isSelected && (
                <span className="w-6 h-6 rounded-full bg-white light:bg-[#0A0A0B] text-black light:text-white flex items-center justify-center shrink-0">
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
          className="min-h-[48px] rounded-[22px] border border-white/80 light:border-[#0A0A0B] bg-white light:bg-[#0A0A0B] text-black light:text-white text-sm font-semibold hover:opacity-90 transition-opacity cursor-pointer"
        >
          {t('logo.apply')}
        </motion.button>
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          transition={SETTINGS_TAP_TRANSITION}
          onClick={handleRestore}
          className="min-h-[48px] rounded-[22px] border border-white/20 light:border-black/15 bg-[#111111] light:bg-white text-white light:text-[#0A0A0B] text-sm font-semibold hover:bg-white/[0.10] light:hover:bg-[#EDEDF0] transition-colors flex items-center justify-center gap-2 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          <span>{t('common.restoreDefault')}</span>
        </motion.button>
      </div>
    </SettingsPageFrame>
  );
};

export const ChatBackgroundPage: React.FC<{
  reducedMotion?: boolean;
  onBack: () => void;
}> = ({ reducedMotion = false, onBack }) => {
  const { t } = useI18n();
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
      setNotice(t('chatBg.saved'));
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
    setNotice(t('chatBg.restored'));
  };

  return (
    <SettingsPageFrame
      title={t('chatBg.title')}
      subtitle={t('chatBg.subtitle')}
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
        className={`w-full rounded-[24px] p-4 flex items-center justify-between gap-3 text-start transition-colors cursor-pointer ${
          draftMode === 'default'
            ? 'border border-white/75 light:border-[#0A0A0B] bg-[#141416] light:bg-white'
            : 'border border-white/20 light:border-black/10 bg-[#0B0B0B] light:bg-white hover:bg-[#111111] light:hover:bg-[#F1F1F4]'
        }`}
      >
        <div>
          <p className="text-sm font-semibold text-white light:text-[#0A0A0B]">
            {t('chatBg.defaultBlack')}
          </p>
          <p className="text-xs text-[#DADADA] light:text-[#52525B] mt-0.5">
            {t('chatBg.defaultBlackSub')}
          </p>
        </div>
        {draftMode === 'default' && (
          <span className="w-6 h-6 rounded-full bg-white light:bg-[#0A0A0B] text-black light:text-white flex items-center justify-center shrink-0">
            <Check className="w-3.5 h-3.5" />
          </span>
        )}
      </motion.button>

      {/* Option B: Custom Background */}
      <div
        className={`rounded-[24px] p-4 space-y-3 transition-colors ${
          draftMode === 'custom'
            ? 'border border-white/75 light:border-[#0A0A0B] bg-[#141416] light:bg-white'
            : 'border border-white/20 light:border-black/10 bg-[#0B0B0B] light:bg-white'
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-white light:text-[#0A0A0B]">
              {t('chatBg.custom')}
            </p>
            <p className="text-xs text-[#DADADA] light:text-[#52525B] mt-0.5">
              {t('chatBg.customSub')}
            </p>
          </div>
          {draftMode === 'custom' && draftUrl && (
            <span className="w-6 h-6 rounded-full bg-white light:bg-[#0A0A0B] text-black light:text-white flex items-center justify-center shrink-0">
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
          className="w-full min-h-[48px] rounded-[20px] border border-white/25 light:border-black/15 bg-[#111111] light:bg-[#F1F1F4] text-white light:text-[#0A0A0B] text-sm font-semibold hover:bg-white/[0.10] light:hover:bg-black/[0.08] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
          <span>{draftUrl ? t('chatBg.chooseDifferent') : t('chatBg.upload')}</span>
        </motion.button>
      </div>

      <div className="grid grid-cols-2 gap-3 pt-1">
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          transition={SETTINGS_TAP_TRANSITION}
          onClick={handleCancel}
          className="min-h-[48px] rounded-[22px] border border-white/20 light:border-black/15 bg-[#111111] light:bg-white text-white light:text-[#0A0A0B] text-sm font-semibold hover:bg-white/[0.10] light:hover:bg-[#EDEDF0] transition-colors cursor-pointer"
        >
          {t('common.cancel')}
        </motion.button>
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          transition={SETTINGS_TAP_TRANSITION}
          onClick={handleSave}
          className="min-h-[48px] rounded-[22px] border border-white/80 light:border-[#0A0A0B] bg-white light:bg-[#0A0A0B] text-black light:text-white text-sm font-semibold hover:opacity-90 transition-opacity cursor-pointer"
        >
          {t('common.save')}
        </motion.button>
      </div>

      <motion.button
        type="button"
        whileTap={{ scale: 0.97 }}
        transition={SETTINGS_TAP_TRANSITION}
        onClick={handleRestoreDefault}
        className="w-full min-h-[46px] rounded-[20px] border border-white/20 light:border-black/10 bg-[#0B0B0B] light:bg-white text-xs font-semibold text-white light:text-[#0A0A0B] hover:bg-white/[0.08] light:hover:bg-[#EDEDF0] transition-colors flex items-center justify-center gap-2 cursor-pointer"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        <span>{t('chatBg.restoreDefaultBlack')}</span>
      </motion.button>
    </SettingsPageFrame>
  );
};

interface ThemeOptionCardProps {
  mode: ThemeMode;
  title: string;
  description: string;
  imageSrc: string;
  selected: boolean;
  reducedMotion: boolean;
  onSelect: (mode: ThemeMode) => void;
}

const ThemeOptionCard: React.FC<ThemeOptionCardProps> = ({
  mode,
  title,
  description,
  imageSrc,
  selected,
  reducedMotion,
  onSelect,
}) => {
  const { t } = useI18n();
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <motion.button
      type="button"
      data-testid={`appearance-card-${mode}`}
      aria-pressed={selected}
      whileTap={reducedMotion ? undefined : { scale: 0.98 }}
      transition={SETTINGS_TAP_TRANSITION}
      onClick={() => onSelect(mode)}
      className={`group rounded-[26px] p-3 text-start transition-all cursor-pointer flex flex-col overflow-hidden border-2 ${
        selected
          ? 'border-white light:border-[#0A0A0B] bg-[#141416] light:bg-white shadow-[0_14px_34px_rgba(0,0,0,0.45)] light:shadow-[0_14px_34px_rgba(10,10,11,0.12)]'
          : 'border-white/20 light:border-black/10 bg-[#0B0B0B] light:bg-white hover:border-white/45 light:hover:border-black/30'
      }`}
    >
      {/* Visual Preview Image */}
      <div
        className={`relative w-full aspect-[4/3] rounded-[18px] overflow-hidden border ${
          mode === 'dark'
            ? 'bg-[#09090B] border-white/15'
            : 'bg-[#F4F4F5] border-black/10'
        }`}
      >
        {!imgFailed ? (
          <img
            src={imageSrc}
            alt={title}
            decoding="async"
            loading="eager"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          /* Clean CSS interface preview fallback if image fails to load */
          <div className="w-full h-full p-3 flex flex-col justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  mode === 'dark' ? 'bg-white/30' : 'bg-black/20'
                }`}
              />
              <span
                className={`h-2 w-16 rounded-full ${
                  mode === 'dark' ? 'bg-white/25' : 'bg-black/20'
                }`}
              />
            </div>
            <div className="space-y-1.5">
              <div
                className={`h-7 w-4/5 rounded-xl ${
                  mode === 'dark' ? 'bg-white/10' : 'bg-white border border-black/10'
                }`}
              />
              <div
                className={`h-7 w-3/5 ms-auto rounded-xl ${
                  mode === 'dark' ? 'bg-white' : 'bg-[#0A0A0B]'
                }`}
              />
            </div>
          </div>
        )}

        {selected && (
          <span
            aria-label={t('common.selected')}
            className="absolute top-2.5 end-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white text-black light:bg-[#0A0A0B] light:text-white text-[10px] font-bold shadow-md"
          >
            <Check className="w-3 h-3" strokeWidth={3} />
            <span>{t('common.selected')}</span>
          </span>
        )}
      </div>

      {/* Card Label & Description */}
      <div className="px-1.5 pt-3.5 pb-1 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-base font-bold text-white light:text-[#0A0A0B] leading-snug">
            {title}
          </p>
          <p className="text-xs text-[#DADADA] light:text-[#52525B] mt-0.5 leading-relaxed">
            {description}
          </p>
        </div>
        <span
          aria-hidden="true"
          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 border transition-colors ${
            selected
              ? 'bg-white border-white text-black light:bg-[#0A0A0B] light:border-[#0A0A0B] light:text-white'
              : 'border-white/30 light:border-black/25 bg-transparent'
          }`}
        >
          {selected && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
        </span>
      </div>
    </motion.button>
  );
};

export const AppearancePage: React.FC<{
  userId?: string | null;
  motionPrefs: MotionPreferences;
  onUpdateMotionPrefs: (next: MotionPreferences) => void;
  onThemeChanged?: (mode: ThemeMode) => void;
  onBack: () => void;
}> = ({ userId, motionPrefs, onUpdateMotionPrefs, onThemeChanged, onBack }) => {
  const { t } = useI18n();
  const [selectedTheme, setSelectedTheme] = useState<ThemeMode>(() => getTheme(userId));
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setSelectedTheme(getTheme(userId));
    window.addEventListener(APP_EVENTS.themeChange, sync);
    return () => window.removeEventListener(APP_EVENTS.themeChange, sync);
  }, [userId]);

  const handleSelectTheme = (mode: ThemeMode) => {
    setTheme(mode, userId);
    setSelectedTheme(mode);
    onThemeChanged?.(mode);
    setNotice(
      t('appearance.savedNotice', {
        theme: mode === 'dark' ? t('appearance.darkTitle') : t('appearance.lightTitle'),
      })
    );
  };

  return (
    <SettingsPageFrame
      title={t('settings.appearance.title')}
      subtitle={t('appearance.subtitle')}
      onBack={onBack}
      reducedMotion={motionPrefs.reducedMotion}
    >
      {notice && <SettingsBanner message={notice} />}

      <div className="space-y-2.5">
        <SettingsSectionLabel className="px-1 pt-0">
          {t('appearance.themeSection')}
        </SettingsSectionLabel>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <ThemeOptionCard
            mode="dark"
            title={t('appearance.darkTitle')}
            description={t('appearance.darkDesc')}
            imageSrc={DARK_PREVIEW_IMAGE}
            selected={selectedTheme === 'dark'}
            reducedMotion={motionPrefs.reducedMotion}
            onSelect={handleSelectTheme}
          />
          <ThemeOptionCard
            mode="light"
            title={t('appearance.lightTitle')}
            description={t('appearance.lightDesc')}
            imageSrc={LIGHT_PREVIEW_IMAGE}
            selected={selectedTheme === 'light'}
            reducedMotion={motionPrefs.reducedMotion}
            onSelect={handleSelectTheme}
          />
        </div>
      </div>

      <SettingsCard className="divide-y divide-white/[0.08] light:divide-black/[0.08]">
        <SettingsToggleRow
          title={t('appearance.reducedMotion')}
          subtitle={t('appearance.reducedMotionSub')}
          checked={motionPrefs.reducedMotion}
          onToggle={(next) => onUpdateMotionPrefs({ ...motionPrefs, reducedMotion: next })}
        />
        <SettingsToggleRow
          title={t('appearance.soundEffects')}
          subtitle={t('appearance.soundEffectsSub')}
          checked={motionPrefs.soundEffects}
          onToggle={(next) => onUpdateMotionPrefs({ ...motionPrefs, soundEffects: next })}
        />
      </SettingsCard>
    </SettingsPageFrame>
  );
};

export const LanguagePage: React.FC<{
  userId?: string | null;
  reducedMotion?: boolean;
  onLanguageChanged?: (code: string) => void;
  onBack: () => void;
}> = ({ userId, reducedMotion = false, onLanguageChanged, onBack }) => {
  const { lang, setAppLanguage, t } = useI18n();
  const [selected, setSelected] = useState(() => getLanguage(userId) || lang);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setSelected(lang);
  }, [lang]);

  const currentMeta = useMemo(() => getLanguageMeta(selected), [selected]);

  const filteredLanguages = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SUPPORTED_LANGUAGES;
    return SUPPORTED_LANGUAGES.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.nativeLabel.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q)
    );
  }, [query]);

  return (
    <SettingsPageFrame
      title={t('settings.language.title')}
      subtitle={t('language.subtitle')}
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      {notice && <SettingsBanner message={notice} />}

      {/* Currently Selected Language Card */}
      <SettingsCard className="p-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#DADADA] light:text-[#52525B]">
            {t('language.currentLabel')}
          </p>
          <p className="font-display text-lg font-bold text-white light:text-[#0A0A0B] mt-0.5 truncate">
            {currentMeta.nativeLabel}
          </p>
          <p className="text-xs text-[#DADADA] light:text-[#52525B] mt-0.5">
            {currentMeta.label} · {currentMeta.dir === 'rtl' ? t('language.rtlBadge') : t('language.ltrBadge')}
          </p>
        </div>
        <span className="w-9 h-9 rounded-full bg-white light:bg-[#0A0A0B] text-black light:text-white flex items-center justify-center shrink-0">
          <Check className="w-4 h-4" strokeWidth={2.75} />
        </span>
      </SettingsCard>

      {/* Search Bar */}
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-[#DADADA] light:text-[#52525B] absolute start-4 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('language.searchPlaceholder')}
          aria-label={t('language.searchPlaceholder')}
          className="w-full min-h-[48px] rounded-[20px] bg-[#0B0B0B] light:bg-white border border-white/20 light:border-black/15 focus:border-white/55 light:focus:border-[#0A0A0B] ps-11 pe-10 text-sm text-white light:text-[#0A0A0B] placeholder:text-[#9A9AA3] focus:outline-none transition-colors"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label={t('common.close')}
            className="absolute end-3 p-1 rounded-full text-white/70 light:text-black/60 hover:text-white light:hover:text-black cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* All Languages Section */}
      <SettingsCard className="p-3 space-y-2">
        <SettingsSectionLabel className="pt-1 pb-1.5 px-2">
          {t('language.allLanguages')}
        </SettingsSectionLabel>

        {filteredLanguages.length === 0 ? (
          <p className="text-xs text-[#DADADA] light:text-[#52525B] text-center py-6 px-3">
            {t('language.noResults', { query: query.trim() })}
          </p>
        ) : (
          filteredLanguages.map((item) => {
            const active = selected === item.code;
            return (
              <motion.button
                key={item.code}
                type="button"
                aria-pressed={active}
                data-testid={`language-option-${item.code}`}
                whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                transition={SETTINGS_TAP_TRANSITION}
                onClick={() => {
                  setSelected(item.code);
                  setAppLanguage(item.code, userId);
                  onLanguageChanged?.(item.code);
                  setNotice(
                    t('language.savedNotice', {
                      language: `${item.label} (${item.nativeLabel})`,
                    })
                  );
                }}
                className={`w-full min-h-[58px] px-4 rounded-[20px] flex items-center justify-between text-start transition-colors cursor-pointer ${
                  active
                    ? 'bg-white light:bg-[#0A0A0B] text-black light:text-white border border-white/80 light:border-[#0A0A0B]'
                    : 'bg-[#111111] light:bg-[#F5F5F7] text-white light:text-[#0A0A0B] border border-white/15 light:border-black/10 hover:bg-white/[0.10] light:hover:bg-black/[0.06] hover:border-white/30 light:hover:border-black/20'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold truncate">{item.label}</p>
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md border ${
                        active
                          ? 'border-black/25 text-black/80 light:border-white/30 light:text-white/90'
                          : 'border-white/20 text-[#DADADA] light:border-black/15 light:text-[#52525B]'
                      }`}
                    >
                      {item.dir === 'rtl' ? t('language.rtlBadge') : t('language.ltrBadge')}
                    </span>
                  </div>
                  <p
                    className={`text-xs truncate mt-0.5 ${
                      active
                        ? 'text-black/80 light:text-white/85 font-medium'
                        : 'text-[#DADADA] light:text-[#52525B]'
                    }`}
                  >
                    {item.nativeLabel}
                  </p>
                </div>
                {active && <Check className="w-4 h-4 shrink-0" strokeWidth={2.75} />}
              </motion.button>
            );
          })
        )}
      </SettingsCard>
    </SettingsPageFrame>
  );
};
