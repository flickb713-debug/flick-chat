import type { BuiltInTagSlug, DisplayTag, Profile } from '../types/flick';

export interface BuiltInTagOption {
  slug: BuiltInTagSlug;
  label: string;
  defaultBg: string;
  defaultText: string;
  defaultIcon: string | null;
  description: string;
}

export const BUILT_IN_TAG_OPTIONS: BuiltInTagOption[] = [
  {
    slug: 'staff_team',
    label: 'Staff Team',
    defaultBg: '#16A34A',
    defaultText: '#FFFFFF',
    defaultIcon: 'shield-check',
    description: 'Official FLICK CHAT Staff Team decorative display tag.',
  },
  {
    slug: 'admin',
    label: 'Admin',
    defaultBg: '#DC2626',
    defaultText: '#FFFFFF',
    defaultIcon: 'shield',
    description: 'Administrator decorative display tag.',
  },
  {
    slug: 'moderator',
    label: 'Moderator',
    defaultBg: '#2563EB',
    defaultText: '#FFFFFF',
    defaultIcon: 'sword',
    description: 'Community & chat moderator display tag.',
  },
  {
    slug: 'vip',
    label: 'VIP',
    defaultBg: '#EAB308',
    defaultText: '#0B0B0B',
    defaultIcon: 'gem',
    description: 'VIP supporter and featured community member tag.',
  },
  {
    slug: 'youtuber',
    label: 'YouTuber',
    defaultBg: '#EF4444',
    defaultText: '#FFFFFF',
    defaultIcon: 'video',
    description: 'Verified YouTube creator tag.',
  },
  {
    slug: 'content_creator',
    label: 'Content Creator',
    defaultBg: '#9333EA',
    defaultText: '#FFFFFF',
    defaultIcon: 'sparkles',
    description: 'Streamer & creator partner tag.',
  },
  {
    slug: 'founder',
    label: 'Founder',
    defaultBg: '#0EA5E9',
    defaultText: '#FFFFFF',
    defaultIcon: 'award',
    description: 'Early community founder tag.',
  },
  {
    slug: 'owner',
    label: 'Owner',
    defaultBg: '#FFFFFF',
    defaultText: '#0B0B0B',
    defaultIcon: 'crown',
    description: 'Decorative Owner tag (does NOT grant owner permissions by itself).',
  },
  {
    slug: 'official',
    label: 'Official',
    defaultBg: '#10B981',
    defaultText: '#FFFFFF',
    defaultIcon: 'badge-check',
    description: 'Verified official entity / account tag.',
  },
  {
    slug: 'none',
    label: 'None',
    defaultBg: '#27272A',
    defaultText: '#FFFFFF',
    defaultIcon: null,
    description: 'No decorative display tag shown next to username.',
  },
  {
    slug: 'custom',
    label: 'Custom',
    defaultBg: '#DC2626',
    defaultText: '#FFFFFF',
    defaultIcon: 'star',
    description: 'Open Custom Tag Builder to craft your own name, color, and icon.',
  },
];

export interface TagColorSwatch {
  name: string;
  hex: string;
}

export const DEFAULT_CUSTOM_TAG_BG = '#DC2626';

export const TAG_COLOR_PALETTE: TagColorSwatch[] = [
  { name: 'Red', hex: '#DC2626' },
  { name: 'Green', hex: '#16A34A' },
  { name: 'Blue', hex: '#2563EB' },
  { name: 'Yellow', hex: '#EAB308' },
  { name: 'Purple', hex: '#9333EA' },
  { name: 'Pink', hex: '#EC4899' },
  { name: 'Orange', hex: '#F97316' },
  { name: 'Cyan', hex: '#06B6D4' },
  { name: 'White', hex: '#FFFFFF' },
  { name: 'Black', hex: '#0B0B0B' },
  { name: 'Rose', hex: '#F43F5E' },
  { name: 'Emerald', hex: '#10B981' },
  { name: 'Sky', hex: '#0EA5E9' },
  { name: 'Amber', hex: '#F59E0B' },
  { name: 'Violet', hex: '#7C3AED' },
  { name: 'Indigo', hex: '#4F46E5' },
  { name: 'Teal', hex: '#14B8A6' },
  { name: 'Slate', hex: '#475569' },
];

export interface TagIconOption {
  key: string;
  label: string;
}

export const ALLOWED_TAG_ICONS: TagIconOption[] = [
  { key: 'shield-check', label: 'Shield Check' },
  { key: 'shield', label: 'Shield' },
  { key: 'crown', label: 'Crown' },
  { key: 'star', label: 'Star' },
  { key: 'sparkles', label: 'Sparkles' },
  { key: 'badge-check', label: 'Verified Badge' },
  { key: 'video', label: 'Video Camera' },
  { key: 'flame', label: 'Flame' },
  { key: 'zap', label: 'Lightning' },
  { key: 'award', label: 'Award' },
  { key: 'gem', label: 'Gem' },
  { key: 'heart', label: 'Heart' },
  { key: 'sword', label: 'Sword' },
  { key: 'terminal', label: 'Terminal' },
  { key: 'music', label: 'Music' },
  { key: 'gamepad-2', label: 'Gamepad' },
  { key: 'megaphone', label: 'Megaphone' },
  { key: 'compass', label: 'Compass' },
];

const ALLOWED_ICON_SET = new Set(ALLOWED_TAG_ICONS.map((i) => i.key));
const BUILT_IN_SLUG_SET = new Set<BuiltInTagSlug>(BUILT_IN_TAG_OPTIONS.map((o) => o.slug));
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value.trim());
}

export function normalizeHexColor(value: unknown, fallback = DEFAULT_CUSTOM_TAG_BG): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().toUpperCase();
  if (HEX_COLOR_RE.test(trimmed)) return trimmed;
  if (/^[0-9A-F]{6}$/.test(trimmed)) return `#${trimmed}`;
  return fallback;
}

export function getReadableTextColor(bgHex: string): '#FFFFFF' | '#0B0B0B' {
  const clean = normalizeHexColor(bgHex, '#0B0B0B').slice(1);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.42 ? '#0B0B0B' : '#FFFFFF';
}

export function isAllowedTagIconKey(iconKey: unknown): iconKey is string {
  return typeof iconKey === 'string' && ALLOWED_ICON_SET.has(iconKey.trim());
}

export function sanitizeTagIconKey(iconKey: unknown, fallback: string | null = 'star'): string | null {
  if (iconKey === null || iconKey === undefined || iconKey === '') return null;
  if (typeof iconKey !== 'string') return fallback;
  const clean = iconKey.trim().toLowerCase();
  return ALLOWED_ICON_SET.has(clean) ? clean : fallback;
}

export function isBuiltInTagSlug(slug: unknown): slug is BuiltInTagSlug {
  return typeof slug === 'string' && BUILT_IN_SLUG_SET.has(slug.trim() as BuiltInTagSlug);
}

const UNSAFE_HTML_RE = /[<>"'`&]|javascript:|vbscript:|data:|on\w+\s*=/i;

export function sanitizeCustomTagName(raw: unknown): {
  valid: boolean;
  value: string;
  error?: string;
} {
  if (typeof raw !== 'string') {
    return { valid: false, value: '', error: 'Tag name is required.' };
  }
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (UNSAFE_HTML_RE.test(normalized)) {
    return {
      valid: false,
      value: '',
      error: 'Tag name contains forbidden HTML or script characters.',
    };
  }
  if (normalized.length < 2 || normalized.length > 24) {
    return {
      valid: false,
      value: normalized,
      error: 'Tag name must be between 2 and 24 characters.',
    };
  }
  return { valid: true, value: normalized };
}

export function buildDisplayTagPayload(input: {
  type: BuiltInTagSlug;
  label?: string | null;
  bgColor?: string | null;
  textColor?: string | null;
  iconKey?: string | null;
  showIcon?: boolean;
  colorMode?: 'default' | 'custom';
  presetId?: string | null;
}): {
  ok: boolean;
  error?: string;
  tag: {
    display_tag_type: BuiltInTagSlug;
    display_tag_label: string | null;
    display_tag_bg: string | null;
    display_tag_color: string | null;
    display_tag_icon: string | null;
    display_tag_show_icon: boolean;
    display_tag_color_mode: 'default' | 'custom';
    display_tag_preset_id: string | null;
    display_tag_custom_bg: string | null;
    display_tag_custom_text: string | null;
  };
} {
  const emptyTag = {
    display_tag_type: 'none' as BuiltInTagSlug,
    display_tag_label: null,
    display_tag_bg: null,
    display_tag_color: null,
    display_tag_icon: null,
    display_tag_show_icon: true,
    display_tag_color_mode: 'default' as const,
    display_tag_preset_id: null,
    display_tag_custom_bg: null,
    display_tag_custom_text: null,
  };

  if (!isBuiltInTagSlug(input.type)) {
    return {
      ok: false,
      error: 'Invalid tag type.',
      tag: emptyTag,
    };
  }

  if (input.type === 'none') {
    return { ok: true, tag: emptyTag };
  }

  const preset = BUILT_IN_TAG_OPTIONS.find((o) => o.slug === input.type)!;
  const presetId = typeof input.presetId === 'string' && input.presetId.trim() ? input.presetId.trim() : null;
  const hasCustomBg = input.colorMode === 'custom' && isValidHexColor(input.bgColor);
  const explicitCustomText = isValidHexColor(input.textColor) ? normalizeHexColor(input.textColor) : null;

  if (input.type !== 'custom') {
    const labelCheck =
      typeof input.label === 'string' && input.label.trim()
        ? sanitizeCustomTagName(input.label)
        : { valid: true, value: preset.label };
    if (!labelCheck.valid) {
      return { ok: false, error: labelCheck.error, tag: emptyTag };
    }

    const useCustom = input.colorMode === 'custom'
      ? isValidHexColor(input.bgColor)
      : input.colorMode !== 'default' && isValidHexColor(input.bgColor) && normalizeHexColor(input.bgColor) !== preset.defaultBg.toUpperCase();

    if (input.colorMode === 'custom' && !isValidHexColor(input.bgColor)) {
      return { ok: false, error: 'Custom background color must be a valid #RRGGBB hex code.', tag: emptyTag };
    }

    const bg = useCustom ? normalizeHexColor(input.bgColor) : preset.defaultBg;
    const text = useCustom
      ? (explicitCustomText || getReadableTextColor(bg))
      : preset.defaultText;
    const showIcon = input.showIcon !== false;
    const icon = sanitizeTagIconKey(input.iconKey ?? preset.defaultIcon, preset.defaultIcon);

    return {
      ok: true,
      tag: {
        display_tag_type: input.type,
        display_tag_label: labelCheck.value,
        display_tag_bg: bg,
        display_tag_color: text,
        display_tag_icon: icon,
        display_tag_show_icon: showIcon,
        display_tag_color_mode: useCustom ? 'custom' : 'default',
        display_tag_preset_id: presetId,
        display_tag_custom_bg: useCustom ? bg : null,
        display_tag_custom_text: useCustom ? text : null,
      },
    };
  }

  // Custom tag validation
  const nameCheck = sanitizeCustomTagName(input.label);
  if (!nameCheck.valid) {
    return {
      ok: false,
      error: nameCheck.error || 'Custom tag name must be 2–24 safe characters.',
      tag: emptyTag,
    };
  }
  const bg = normalizeHexColor(input.bgColor, DEFAULT_CUSTOM_TAG_BG);
  if (!isValidHexColor(bg)) {
    return {
      ok: false,
      error: 'Background color must be a valid #RRGGBB hex code.',
      tag: emptyTag,
    };
  }
  const effectiveColorMode: 'default' | 'custom' = input.colorMode === 'default' && !hasCustomBg ? 'default' : 'custom';
  const text = explicitCustomText || getReadableTextColor(bg);
  const showIcon = input.showIcon !== false;
  const icon = showIcon ? sanitizeTagIconKey(input.iconKey, 'star') : sanitizeTagIconKey(input.iconKey, null);

  return {
    ok: true,
    tag: {
      display_tag_type: 'custom',
      display_tag_label: nameCheck.value,
      display_tag_bg: bg,
      display_tag_color: text,
      display_tag_icon: icon,
      display_tag_show_icon: showIcon,
      display_tag_color_mode: effectiveColorMode,
      display_tag_preset_id: presetId,
      display_tag_custom_bg: effectiveColorMode === 'custom' ? bg : null,
      display_tag_custom_text: effectiveColorMode === 'custom' ? text : null,
    },
  };
}

export function resolveProfileDisplayTag(
  profile?: Partial<
    Pick<
      Profile,
      | 'display_tag_type'
      | 'display_tag_label'
      | 'display_tag_bg'
      | 'display_tag_color'
      | 'display_tag_icon'
      | 'display_tag_show_icon'
      | 'display_tag_color_mode'
      | 'display_tag_custom_bg'
      | 'display_tag_custom_text'
    >
  > | null
): DisplayTag | null {
  if (!profile) return null;
  const rawType = typeof profile.display_tag_type === 'string' ? profile.display_tag_type.trim() : 'none';
  if (!rawType || rawType === 'none' || !isBuiltInTagSlug(rawType)) {
    return null;
  }

  const preset = BUILT_IN_TAG_OPTIONS.find((o) => o.slug === rawType);
  if (!preset) return null;

  const rawLabel =
    typeof profile.display_tag_label === 'string' && profile.display_tag_label.trim()
      ? profile.display_tag_label.trim()
      : preset.label;

  const labelCheck = sanitizeCustomTagName(rawLabel);
  if (!labelCheck.valid) return null;

  const mode = profile.display_tag_color_mode === 'custom' ? 'custom' : 'default';
  const overrideBg =
    mode === 'custom' && isValidHexColor(profile.display_tag_custom_bg)
      ? normalizeHexColor(profile.display_tag_custom_bg)
      : null;

  const bgColor =
    overrideBg ||
    (isValidHexColor(profile.display_tag_bg)
      ? normalizeHexColor(profile.display_tag_bg)
      : preset.defaultBg);

  const overrideText =
    mode === 'custom' && isValidHexColor(profile.display_tag_custom_text)
      ? normalizeHexColor(profile.display_tag_custom_text)
      : null;

  const textColor =
    overrideText ||
    (isValidHexColor(profile.display_tag_color)
      ? normalizeHexColor(profile.display_tag_color)
      : getReadableTextColor(bgColor));

  const showIcon = profile.display_tag_show_icon !== false;
  const iconKey = sanitizeTagIconKey(profile.display_tag_icon ?? preset.defaultIcon, preset.defaultIcon);

  return {
    type: rawType,
    label: labelCheck.value,
    bgColor,
    textColor,
    iconKey,
    showIcon,
    colorMode: mode,
  };
}

export type ServerTagSizePreset = 'small' | 'medium' | 'large' | 'custom';

export interface ServerTagSizeConfig {
  preset: ServerTagSizePreset;
  scale: number;
  width: number;
  height: number;
  iconSize: number;
  textSize: number;
  paddingX: number;
  paddingY: number;
}

export const SERVER_TAG_SIZE_LIMITS = {
  scale: { min: 75, max: 150, step: 1 },
  width: { min: 64, max: 240, step: 2 },
  height: { min: 20, max: 44, step: 1 },
  iconSize: { min: 12, max: 30, step: 1 },
  textSize: { min: 9, max: 16, step: 1 },
  paddingX: { min: 4, max: 20, step: 1 },
  paddingY: { min: 2, max: 12, step: 1 },
} as const;

export const SERVER_TAG_SIZE_PRESETS: Record<'small' | 'medium' | 'large', ServerTagSizeConfig> = {
  small: {
    preset: 'small',
    scale: 88,
    width: 112,
    height: 22,
    iconSize: 14,
    textSize: 10,
    paddingX: 6,
    paddingY: 2,
  },
  medium: {
    preset: 'medium',
    scale: 100,
    width: 148,
    height: 28,
    iconSize: 18,
    textSize: 12,
    paddingX: 10,
    paddingY: 4,
  },
  large: {
    preset: 'large',
    scale: 120,
    width: 196,
    height: 36,
    iconSize: 24,
    textSize: 14,
    paddingX: 12,
    paddingY: 6,
  },
};

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export function getServerTagPresetConfig(preset: 'small' | 'medium' | 'large'): ServerTagSizeConfig {
  return { ...SERVER_TAG_SIZE_PRESETS[preset] };
}

export function applyServerTagScale(scalePct: number): ServerTagSizeConfig {
  const base = SERVER_TAG_SIZE_PRESETS.medium;
  const scale = clampInt(scalePct, SERVER_TAG_SIZE_LIMITS.scale.min, SERVER_TAG_SIZE_LIMITS.scale.max, 100);
  const ratio = scale / 100;

  let preset: ServerTagSizePreset = 'custom';
  if (scale === SERVER_TAG_SIZE_PRESETS.small.scale) preset = 'small';
  else if (scale === SERVER_TAG_SIZE_PRESETS.medium.scale) preset = 'medium';
  else if (scale === SERVER_TAG_SIZE_PRESETS.large.scale) preset = 'large';

  return {
    preset,
    scale,
    width: clampInt(base.width * ratio, SERVER_TAG_SIZE_LIMITS.width.min, SERVER_TAG_SIZE_LIMITS.width.max, base.width),
    height: clampInt(base.height * ratio, SERVER_TAG_SIZE_LIMITS.height.min, SERVER_TAG_SIZE_LIMITS.height.max, base.height),
    iconSize: clampInt(base.iconSize * ratio, SERVER_TAG_SIZE_LIMITS.iconSize.min, SERVER_TAG_SIZE_LIMITS.iconSize.max, base.iconSize),
    textSize: clampInt(base.textSize * ratio, SERVER_TAG_SIZE_LIMITS.textSize.min, SERVER_TAG_SIZE_LIMITS.textSize.max, base.textSize),
    paddingX: clampInt(base.paddingX * ratio, SERVER_TAG_SIZE_LIMITS.paddingX.min, SERVER_TAG_SIZE_LIMITS.paddingX.max, base.paddingX),
    paddingY: clampInt(base.paddingY * ratio, SERVER_TAG_SIZE_LIMITS.paddingY.min, SERVER_TAG_SIZE_LIMITS.paddingY.max, base.paddingY),
  };
}

export function sanitizeServerTagSizeConfig(raw: unknown): ServerTagSizeConfig | null {
  if (raw === null || raw === undefined) return null;
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed === 'small' || trimmed === 'medium' || trimmed === 'large') {
      return getServerTagPresetConfig(trimmed);
    }
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const rec = obj as Record<string, unknown>;
  const rawPreset = typeof rec.preset === 'string' ? rec.preset.trim().toLowerCase() : 'custom';
  const preset: ServerTagSizePreset =
    rawPreset === 'small' || rawPreset === 'medium' || rawPreset === 'large' ? rawPreset : 'custom';
  const fallback =
    preset === 'small' || preset === 'medium' || preset === 'large'
      ? SERVER_TAG_SIZE_PRESETS[preset]
      : SERVER_TAG_SIZE_PRESETS.medium;

  const scale = clampInt(rec.scale, SERVER_TAG_SIZE_LIMITS.scale.min, SERVER_TAG_SIZE_LIMITS.scale.max, fallback.scale);
  const width = clampInt(rec.width, SERVER_TAG_SIZE_LIMITS.width.min, SERVER_TAG_SIZE_LIMITS.width.max, fallback.width);
  const height = clampInt(rec.height, SERVER_TAG_SIZE_LIMITS.height.min, SERVER_TAG_SIZE_LIMITS.height.max, fallback.height);
  const iconSize = clampInt(rec.iconSize, SERVER_TAG_SIZE_LIMITS.iconSize.min, SERVER_TAG_SIZE_LIMITS.iconSize.max, fallback.iconSize);
  const textSize = clampInt(rec.textSize, SERVER_TAG_SIZE_LIMITS.textSize.min, SERVER_TAG_SIZE_LIMITS.textSize.max, fallback.textSize);
  const paddingX = clampInt(rec.paddingX, SERVER_TAG_SIZE_LIMITS.paddingX.min, SERVER_TAG_SIZE_LIMITS.paddingX.max, fallback.paddingX);
  const paddingY = clampInt(rec.paddingY, SERVER_TAG_SIZE_LIMITS.paddingY.min, SERVER_TAG_SIZE_LIMITS.paddingY.max, fallback.paddingY);

  return {
    preset,
    scale,
    width,
    height,
    iconSize,
    textSize,
    paddingX,
    paddingY,
  };
}

export function computeServerTagDimensionStyles(config: ServerTagSizeConfig) {
  const safe = sanitizeServerTagSizeConfig(config) ?? SERVER_TAG_SIZE_PRESETS.medium;
  // Prevent vertical clipping of icon or text regardless of slider combination.
  const minContentHeight = Math.max(
    safe.iconSize,
    Math.ceil(safe.textSize * 1.25)
  );
  const safeHeight = Math.max(safe.height, minContentHeight + safe.paddingY * 2);
  const radius = Math.min(14, Math.max(6, Math.round(safeHeight * 0.28)));
  const iconRadius = Math.min(8, Math.max(4, Math.round(safe.iconSize * 0.26)));
  const gap = Math.min(10, Math.max(4, Math.round(safe.paddingX * 0.6)));
  const glyphSize = Math.max(10, Math.round(safe.iconSize * 0.72));

  return {
    config: safe,
    containerStyle: {
      minHeight: `${safeHeight}px`,
      maxWidth: `min(100%, ${safe.width}px)`,
      paddingLeft: `${safe.paddingX}px`,
      paddingRight: `${safe.paddingX}px`,
      paddingTop: `${safe.paddingY}px`,
      paddingBottom: `${safe.paddingY}px`,
      fontSize: `${safe.textSize}px`,
      lineHeight: 1.15,
      gap: `${gap}px`,
      borderRadius: `${radius}px`,
    },
    iconWrapStyle: {
      width: `${safe.iconSize}px`,
      height: `${safe.iconSize}px`,
      borderRadius: `${iconRadius}px`,
    },
    glyphStyle: {
      width: `${glyphSize}px`,
      height: `${glyphSize}px`,
    },
  };
}

