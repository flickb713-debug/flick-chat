export type OfficialBoardTheme =
  | 'obsidian'
  | 'midnight'
  | 'emerald'
  | 'crimson'
  | 'gold'
  | 'light';

export type OfficialBoardVisibility = 'public' | 'members' | 'hidden';
export type OfficialBoardLayout = 'banner' | 'compact' | 'split';
export type OfficialBoardStatus = 'draft' | 'published' | 'unpublished';

export interface OfficialBoardAnnouncement {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface OfficialBoardConfig {
  boardName: string;
  boardLogoUrl: string;
  boardBannerUrl: string;
  boardDescription: string;
  boardProfileImageUrl: string;
  boardBackground: string;
  boardTheme: OfficialBoardTheme;
  boardTextColor: string;
  boardMutedTextColor: string;
  announcements: OfficialBoardAnnouncement[];
  visibility: OfficialBoardVisibility;
  layout: OfficialBoardLayout;
  status: OfficialBoardStatus;
  updatedAt: string;
  publishedAt: string | null;
  publishedBy: string | null;
}

export interface OfficialBoardState {
  config: OfficialBoardConfig;
  previousConfig: OfficialBoardConfig | null;
}

export const OFFICIAL_BOARD_THEME_PRESETS: Record<
  OfficialBoardTheme,
  { label: string; background: string; textColor: string; mutedTextColor: string; borderColor: string }
> = {
  obsidian: {
    label: 'Obsidian',
    background: 'linear-gradient(135deg, #0D0D10 0%, #16161C 100%)',
    textColor: '#FFFFFF',
    mutedTextColor: '#B3B3B3',
    borderColor: 'rgba(255,255,255,0.18)',
  },
  midnight: {
    label: 'Midnight Blue',
    background: 'linear-gradient(135deg, #071226 0%, #0F2342 100%)',
    textColor: '#F8FAFC',
    mutedTextColor: '#CBD5E1',
    borderColor: 'rgba(96,165,250,0.32)',
  },
  emerald: {
    label: 'Emerald',
    background: 'linear-gradient(135deg, #061D17 0%, #0D352B 100%)',
    textColor: '#ECFDF5',
    mutedTextColor: '#A7F3D0',
    borderColor: 'rgba(52,211,153,0.32)',
  },
  crimson: {
    label: 'Crimson',
    background: 'linear-gradient(135deg, #21070A 0%, #3E0D14 100%)',
    textColor: '#FFF1F2',
    mutedTextColor: '#FECDD3',
    borderColor: 'rgba(251,113,133,0.32)',
  },
  gold: {
    label: 'Royal Gold',
    background: 'linear-gradient(135deg, #1E1708 0%, #32240A 100%)',
    textColor: '#FEF9C3',
    mutedTextColor: '#FDE68A',
    borderColor: 'rgba(250,204,21,0.35)',
  },
  light: {
    label: 'Light Studio',
    background: 'linear-gradient(135deg, #FFFFFF 0%, #F1F5F9 100%)',
    textColor: '#0A0A0B',
    mutedTextColor: '#475569',
    borderColor: 'rgba(15,23,42,0.16)',
  },
};

export function getDefaultOfficialBoardConfig(): OfficialBoardConfig {
  return {
    boardName: 'FLICK CHAT OFFICIAL BOARD',
    boardLogoUrl: '',
    boardBannerUrl: '',
    boardDescription: 'Official announcements, live updates, events, and community highlights.',
    boardProfileImageUrl: '',
    boardBackground: OFFICIAL_BOARD_THEME_PRESETS.obsidian.background,
    boardTheme: 'obsidian',
    boardTextColor: '#FFFFFF',
    boardMutedTextColor: '#B3B3B3',
    announcements: [],
    visibility: 'public',
    layout: 'banner',
    status: 'unpublished',
    updatedAt: new Date(0).toISOString(),
    publishedAt: null,
    publishedBy: null,
  };
}

export function sanitizeBoardImageUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function sanitizeColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  return fallback;
}

function sanitizeBackground(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 240) return fallback;
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  if (
    /^linear-gradient\([0-9a-zA-Z#(),.%\s-]+\)$/.test(trimmed) &&
    !/url\s*\(|expression\s*\(|var\s*\(/i.test(trimmed)
  ) {
    return trimmed;
  }
  return fallback;
}

const VALID_THEMES = new Set<OfficialBoardTheme>([
  'obsidian',
  'midnight',
  'emerald',
  'crimson',
  'gold',
  'light',
]);
const VALID_VISIBILITIES = new Set<OfficialBoardVisibility>(['public', 'members', 'hidden']);
const VALID_LAYOUTS = new Set<OfficialBoardLayout>(['banner', 'compact', 'split']);
const VALID_STATUSES = new Set<OfficialBoardStatus>(['draft', 'published', 'unpublished']);

export function normalizeOfficialBoardConfig(raw: unknown): OfficialBoardConfig {
  const defaults = getDefaultOfficialBoardConfig();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;

  const boardTheme =
    typeof obj.boardTheme === 'string' && VALID_THEMES.has(obj.boardTheme as OfficialBoardTheme)
      ? (obj.boardTheme as OfficialBoardTheme)
      : defaults.boardTheme;

  const preset = OFFICIAL_BOARD_THEME_PRESETS[boardTheme];

  const announcementsRaw = Array.isArray(obj.announcements) ? obj.announcements : [];
  const announcements: OfficialBoardAnnouncement[] = announcementsRaw
    .slice(0, 30)
    .map((item, idx) => {
      const a = (item ?? {}) as Record<string, unknown>;
      const nowIso = new Date().toISOString();
      const title = typeof a.title === 'string' ? a.title.trim().slice(0, 120) : '';
      const body = typeof a.body === 'string' ? a.body.trim().slice(0, 1000) : '';
      if (!title && !body) return null;
      return {
        id:
          typeof a.id === 'string' && a.id.trim()
            ? a.id.trim().slice(0, 80)
            : `ann-${Date.now()}-${idx}`,
        title: title || 'Official Update',
        body,
        createdAt: typeof a.createdAt === 'string' ? a.createdAt : nowIso,
        updatedAt: typeof a.updatedAt === 'string' ? a.updatedAt : nowIso,
      };
    })
    .filter((x): x is OfficialBoardAnnouncement => x !== null);

  return {
    boardName:
      typeof obj.boardName === 'string' && obj.boardName.trim()
        ? obj.boardName.trim().slice(0, 80)
        : defaults.boardName,
    boardLogoUrl: sanitizeBoardImageUrl(obj.boardLogoUrl),
    boardBannerUrl: sanitizeBoardImageUrl(obj.boardBannerUrl),
    boardDescription:
      typeof obj.boardDescription === 'string'
        ? obj.boardDescription.trim().slice(0, 500)
        : defaults.boardDescription,
    boardProfileImageUrl: sanitizeBoardImageUrl(obj.boardProfileImageUrl),
    boardBackground: sanitizeBackground(obj.boardBackground, preset.background),
    boardTheme,
    boardTextColor: sanitizeColor(obj.boardTextColor, preset.textColor),
    boardMutedTextColor: sanitizeColor(obj.boardMutedTextColor, preset.mutedTextColor),
    announcements,
    visibility:
      typeof obj.visibility === 'string' && VALID_VISIBILITIES.has(obj.visibility as OfficialBoardVisibility)
        ? (obj.visibility as OfficialBoardVisibility)
        : defaults.visibility,
    layout:
      typeof obj.layout === 'string' && VALID_LAYOUTS.has(obj.layout as OfficialBoardLayout)
        ? (obj.layout as OfficialBoardLayout)
        : defaults.layout,
    status:
      typeof obj.status === 'string' && VALID_STATUSES.has(obj.status as OfficialBoardStatus)
        ? (obj.status as OfficialBoardStatus)
        : defaults.status,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : defaults.updatedAt,
    publishedAt: typeof obj.publishedAt === 'string' ? obj.publishedAt : null,
    publishedBy: typeof obj.publishedBy === 'string' ? obj.publishedBy : null,
  };
}
