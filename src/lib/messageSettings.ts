export type MessageEventKey = 'welcome' | 'leave' | 'ban' | 'boost';

export const MESSAGE_EVENT_KEYS: readonly MessageEventKey[] = [
  'welcome',
  'leave',
  'ban',
  'boost',
] as const;

export const MESSAGE_LIMITS = {
  maxContentLength: 2000,
  maxEmbeds: 10,
  maxFieldsPerEmbed: 25,
  maxAuthorName: 256,
  maxTitle: 256,
  maxDescription: 4096,
  maxFieldName: 256,
  maxFieldValue: 1024,
  maxFooterText: 2048,
  maxUrlLength: 2048,
  maxActionRows: 5,
  maxButtonsPerRow: 5,
  maxSelectOptions: 25,
  maxButtonLabel: 80,
  maxEmojiLength: 64,
  maxSelectPlaceholder: 150,
  maxSelectOptionLabel: 100,
  maxSelectOptionValue: 100,
  maxSelectOptionDescription: 100,
  maxImageText: 100,
} as const;

export interface EmbedField {
  id: string;
  name: string;
  value: string;
  inline: boolean;
}

export interface EmbedObject {
  id: string;
  color: string;
  authorName: string;
  authorIcon: string;
  authorUrl: string;
  title: string;
  titleUrl: string;
  description: string;
  fields: EmbedField[];
  imageUrl: string;
  thumbnailUrl: string;
  footerText: string;
  footerIcon: string;
  timestamp: 'none' | 'now' | string;
}

export type ButtonStyleType = 'primary' | 'secondary' | 'success' | 'danger' | 'link';
export type ButtonActionType = 'none' | 'url';

export interface EmbedButton {
  id: string;
  type: 'button';
  label: string;
  emoji: string;
  style: ButtonStyleType;
  action: ButtonActionType;
  url: string;
  disabled: boolean;
}

export interface SelectMenuOption {
  id: string;
  label: string;
  value: string;
  description: string;
  emoji: string;
}

export interface EmbedSelectMenu {
  id: string;
  type: 'select';
  placeholder: string;
  minValues: number;
  maxValues: number;
  disabled: boolean;
  options: SelectMenuOption[];
}

export type ActionRowComponent = EmbedButton | EmbedSelectMenu;

export interface ActionRow {
  id: string;
  components: ActionRowComponent[];
}

export type ImageLayoutType = 'classic' | 'text' | 'left' | 'right' | 'custom';
export type ImagePositionType = 'automatic' | 'attachment' | 'in_embed';
export type ImageAvatarShape = 'circle' | 'square';
export type ImageFontType = 'Inter' | 'Discord' | 'Poppins' | 'Montserrat' | 'Roboto Mono';

export interface ImageDesignConfig {
  enabled: boolean;
  layout: ImageLayoutType;
  backgroundUrl: string;
  backgroundColorEnabled: boolean;
  backgroundColor: string;
  textOnImage: string;
  font: ImageFontType;
  avatarShape: ImageAvatarShape;
  titleColor: string;
  usernameColor: string;
  messageColor: string;
  avatarRingColor: string;
  overlayColor: string;
  overlayOpacity: number;
  position: ImagePositionType;
}

export interface MessageEventConfig {
  enabled: boolean;
  channelId: string | null;
  sendDm: boolean;
  normalMessage: string;
  embeds: EmbedObject[];
  actionRows: ActionRow[];
  imageDesign: ImageDesignConfig;
}

export type GroupMessageSettings = Partial<Record<MessageEventKey, MessageEventConfig>>;

export interface MessageVariableContext {
  userName?: string | null;
  userUsername?: string | null;
  userId?: string | null;
  userAvatar?: string | null;
  serverName?: string | null;
  serverId?: string | null;
  serverIcon?: string | null;
  serverMemberCount?: number | string | null;
  boostLevel?: number | string | null;
  boostCount?: number | string | null;
  banReason?: string | null;
}

export const ALLOWED_IMAGE_VARIABLES = new Set(['{user.avatar}', '{server.icon}']);

export const MESSAGE_VARIABLES: ReadonlyArray<{
  token: string;
  label: string;
  category: 'user' | 'server' | 'mentions' | 'events';
  description: string;
}> = [
  { token: '{user.name}', label: 'User Display Name', category: 'user', description: "The member's display name" },
  { token: '{user.username}', label: 'Username', category: 'user', description: "The member's handle/username" },
  { token: '{user.mention}', label: 'User Mention', category: 'mentions', description: 'Mentions the member (@name)' },
  { token: '{user.avatar}', label: 'User Avatar URL', category: 'user', description: "The member's real avatar URL" },
  { token: '{user.id}', label: 'User ID', category: 'user', description: "The member's unique ID" },
  { token: '{server.name}', label: 'Group Name', category: 'server', description: "This group's display name" },
  { token: '{server.icon}', label: 'Group Icon URL', category: 'server', description: "This group's real icon URL" },
  { token: '{server.id}', label: 'Group ID', category: 'server', description: "This group's unique ID" },
  { token: '{server.membercount}', label: 'Member Count', category: 'server', description: 'Total members in this group' },
  { token: '{boost.level}', label: 'Boost Level', category: 'events', description: 'Current server boost level' },
  { token: '{boost.count}', label: 'Boost Count', category: 'events', description: 'Total active boosts' },
  { token: '{ban.reason}', label: 'Ban Reason', category: 'events', description: 'Moderation reason for a ban' },
];

export interface EventPresetMeta {
  key: MessageEventKey;
  label: string;
  shortLabel: string;
  description: string;
  defaultColor: string;
  defaultMessage: string;
  defaultEmbedTitle: string;
  defaultEmbedDescription: string;
  defaultFooter: string;
  defaultImageTitle: string;
}

export const EVENT_PRESET_META: Record<MessageEventKey, EventPresetMeta> = {
  welcome: {
    key: 'welcome',
    label: 'Welcome Message',
    shortLabel: 'Welcome',
    description: 'Send a custom welcome message when a new member joins the group.',
    defaultColor: '#38bdf8',
    defaultMessage: '{user.mention} Welcome to {server.name}!',
    defaultEmbedTitle: 'Welcome to {server.name}!',
    defaultEmbedDescription: 'Hey {user.mention}, glad you joined! You are member #{server.membercount}.',
    defaultFooter: 'Welcome • Member #{server.membercount}',
    defaultImageTitle: 'WELCOME',
  },
  leave: {
    key: 'leave',
    label: 'Leave Message',
    shortLabel: 'Leave',
    description: 'Send a message when a member leaves the group.',
    defaultColor: '#f59e0b',
    defaultMessage: '{user.name} has left {server.name}.',
    defaultEmbedTitle: 'Member Left',
    defaultEmbedDescription: '{user.name} has left {server.name}. We now have {server.membercount} members.',
    defaultFooter: 'Departure • {server.membercount} members remaining',
    defaultImageTitle: 'GOODBYE',
  },
  ban: {
    key: 'ban',
    label: 'Ban Message',
    shortLabel: 'Ban',
    description: 'Post a moderation announcement when a member is banned.',
    defaultColor: '#ef4444',
    defaultMessage: '{user.name} was banned from {server.name}.',
    defaultEmbedTitle: 'Member Banned',
    defaultEmbedDescription: '{user.name} was banned from {server.name}. Reason: {ban.reason}',
    defaultFooter: 'Moderation Log',
    defaultImageTitle: 'BANNED',
  },
  boost: {
    key: 'boost',
    label: 'Boost Message',
    shortLabel: 'Boost',
    description: 'Celebrate when a member boosts the server or unlocks a boost level.',
    defaultColor: '#d946ef',
    defaultMessage: '{user.mention} just boosted {server.name}!',
    defaultEmbedTitle: 'Thank You for Boosting Our Server!',
    defaultEmbedDescription: 'Thank you for supporting {server.name}, {user.mention}! We are now at Level {boost.level} ({boost.count} boosts).',
    defaultFooter: 'Server Boost • Thank you for your support!',
    defaultImageTitle: 'THANK YOU',
  },
};

let idCounter = 0;
export function createLocalId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

export function createDefaultImageDesign(eventKey: MessageEventKey): ImageDesignConfig {
  const meta = EVENT_PRESET_META[eventKey];
  return {
    enabled: false,
    layout: 'classic',
    backgroundUrl: '',
    backgroundColorEnabled: false,
    backgroundColor: '#18181b',
    textOnImage: meta.defaultImageTitle,
    font: 'Discord',
    avatarShape: 'circle',
    titleColor: eventKey === 'boost' ? '#d83030' : meta.defaultColor,
    usernameColor: '#00ffc6',
    messageColor: '#ffffff',
    avatarRingColor: '#ffffff',
    overlayColor: '#000000',
    overlayOpacity: 25,
    position: 'automatic',
  };
}

export function createDefaultEmbed(eventKey: MessageEventKey, id?: string): EmbedObject {
  const meta = EVENT_PRESET_META[eventKey];
  return {
    id: id || createLocalId(`embed-${eventKey}`),
    color: meta.defaultColor,
    authorName: '{user.username}',
    authorIcon: '',
    authorUrl: '',
    title: meta.defaultEmbedTitle,
    titleUrl: '',
    description: meta.defaultEmbedDescription,
    fields: [],
    imageUrl: '',
    thumbnailUrl: '',
    footerText: meta.defaultFooter,
    footerIcon: '',
    timestamp: 'none',
  };
}

export function createDefaultEventConfig(
  eventKey: MessageEventKey,
  fallbackChannelId: string | null = null
): MessageEventConfig {
  const meta = EVENT_PRESET_META[eventKey];
  return {
    enabled: false,
    channelId: fallbackChannelId,
    sendDm: false,
    normalMessage: meta.defaultMessage,
    embeds: [],
    actionRows: [],
    imageDesign: createDefaultImageDesign(eventKey),
  };
}

export function isValidHexColor(value: string): boolean {
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(String(value || '').trim());
}

export function normalizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

export function validateConfigurableUrl(
  raw: string,
  options: { allowVariables?: boolean; allowBlob?: boolean } = {}
): { ok: boolean; normalized: string; error?: string } {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { ok: true, normalized: '' };
  }
  if (trimmed.length > MESSAGE_LIMITS.maxUrlLength) {
    return { ok: false, normalized: '', error: `URL must be ${MESSAGE_LIMITS.maxUrlLength} characters or fewer.` };
  }
  if (options.allowVariables && ALLOWED_IMAGE_VARIABLES.has(trimmed.toLowerCase())) {
    return { ok: true, normalized: trimmed.toLowerCase() };
  }
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    return { ok: false, normalized: '', error: 'Only http:// and https:// URLs are allowed.' };
  }
  if (options.allowBlob && /^blob:/i.test(trimmed)) {
    return { ok: true, normalized: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, normalized: '', error: 'URL must start with https:// or http://.' };
    }
    return { ok: true, normalized: parsed.toString() };
  } catch {
    return { ok: false, normalized: '', error: 'Enter a valid https:// or http:// URL.' };
  }
}

function asString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.slice(0, maxLen);
}

function normalizeEmbedField(raw: unknown, fallbackId: string): EmbedField | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 80) : fallbackId;
  return {
    id,
    name: asString(obj.name, MESSAGE_LIMITS.maxFieldName),
    value: asString(obj.value, MESSAGE_LIMITS.maxFieldValue),
    inline: Boolean(obj.inline),
  };
}

function normalizeEmbed(raw: unknown, eventKey: MessageEventKey, index: number, strictServer = false): EmbedObject | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const meta = EVENT_PRESET_META[eventKey];
  const sanitizeUrl = (value: unknown, allowVariables: boolean): string => {
    if (typeof value !== 'string') return '';
    const check = validateConfigurableUrl(value, { allowVariables, allowBlob: !strictServer });
    return check.ok ? check.normalized : '';
  };

  const fieldsRaw = Array.isArray(obj.fields) ? obj.fields : [];
  const fields: EmbedField[] = [];
  for (let i = 0; i < Math.min(fieldsRaw.length, MESSAGE_LIMITS.maxFieldsPerEmbed); i++) {
    const f = normalizeEmbedField(fieldsRaw[i], `field-${eventKey}-${index}-${i}`);
    if (f) fields.push(f);
  }

  const tsRaw = typeof obj.timestamp === 'string' ? obj.timestamp.trim() : 'none';
  const timestamp =
    tsRaw === 'now' || tsRaw === 'none' || tsRaw === ''
      ? tsRaw || 'none'
      : !Number.isNaN(Date.parse(tsRaw))
        ? tsRaw
        : 'none';

  return {
    id:
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 80)
        : `embed-${eventKey}-${index}`,
    color: normalizeHexColor(obj.color, meta.defaultColor),
    authorName: asString(obj.authorName, MESSAGE_LIMITS.maxAuthorName),
    authorIcon: sanitizeUrl(obj.authorIcon, true),
    authorUrl: sanitizeUrl(obj.authorUrl, false),
    title: asString(obj.title, MESSAGE_LIMITS.maxTitle),
    titleUrl: sanitizeUrl(obj.titleUrl, false),
    description: asString(obj.description, MESSAGE_LIMITS.maxDescription),
    fields,
    imageUrl: sanitizeUrl(obj.imageUrl, true),
    thumbnailUrl: sanitizeUrl(obj.thumbnailUrl, true),
    footerText: asString(obj.footerText, MESSAGE_LIMITS.maxFooterText),
    footerIcon: sanitizeUrl(obj.footerIcon, true),
    timestamp,
  };
}

function normalizeButton(raw: Record<string, unknown>, fallbackId: string, strictServer: boolean): EmbedButton {
  const validStyles = new Set<ButtonStyleType>(['primary', 'secondary', 'success', 'danger', 'link']);
  const rawStyle = typeof raw.style === 'string' ? (raw.style as ButtonStyleType) : 'secondary';
  const style: ButtonStyleType = validStyles.has(rawStyle) ? rawStyle : 'secondary';
  const rawAction = typeof raw.action === 'string' ? raw.action : 'none';
  const action: ButtonActionType = rawAction === 'url' || style === 'link' ? 'url' : 'none';
  const urlCheck =
    typeof raw.url === 'string'
      ? validateConfigurableUrl(raw.url, { allowVariables: false, allowBlob: !strictServer })
      : { ok: true, normalized: '' };

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 80) : fallbackId,
    type: 'button',
    label: asString(raw.label, MESSAGE_LIMITS.maxButtonLabel),
    emoji: asString(raw.emoji, MESSAGE_LIMITS.maxEmojiLength),
    style,
    action,
    url: urlCheck.ok ? urlCheck.normalized : '',
    disabled: Boolean(raw.disabled),
  };
}

function normalizeSelectMenu(raw: Record<string, unknown>, fallbackId: string): EmbedSelectMenu {
  const optionsRaw = Array.isArray(raw.options) ? raw.options : [];
  const options: SelectMenuOption[] = [];
  for (let i = 0; i < Math.min(optionsRaw.length, MESSAGE_LIMITS.maxSelectOptions); i++) {
    const item = optionsRaw[i];
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    options.push({
      id: typeof o.id === 'string' && o.id.trim() ? o.id.trim().slice(0, 80) : `${fallbackId}-opt-${i}`,
      label: asString(o.label, MESSAGE_LIMITS.maxSelectOptionLabel),
      value: asString(o.value, MESSAGE_LIMITS.maxSelectOptionValue),
      description: asString(o.description, MESSAGE_LIMITS.maxSelectOptionDescription),
      emoji: asString(o.emoji, MESSAGE_LIMITS.maxEmojiLength),
    });
  }
  const minValues = Math.max(0, Math.min(25, Math.floor(Number(raw.minValues) || 1)));
  const maxValues = Math.max(minValues || 1, Math.min(25, Math.floor(Number(raw.maxValues) || 1)));
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 80) : fallbackId,
    type: 'select',
    placeholder: asString(raw.placeholder, MESSAGE_LIMITS.maxSelectPlaceholder),
    minValues,
    maxValues,
    disabled: Boolean(raw.disabled),
    options,
  };
}

function normalizeActionRows(raw: unknown, eventKey: MessageEventKey, strictServer: boolean): ActionRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: ActionRow[] = [];
  for (let r = 0; r < Math.min(raw.length, MESSAGE_LIMITS.maxActionRows); r++) {
    const rowObj = raw[r];
    if (!rowObj || typeof rowObj !== 'object') continue;
    const rRec = rowObj as Record<string, unknown>;
    const compRaw = Array.isArray(rRec.components) ? rRec.components : [];
    const components: ActionRowComponent[] = [];
    for (let c = 0; c < compRaw.length; c++) {
      const item = compRaw[c];
      if (!item || typeof item !== 'object') continue;
      const comp = item as Record<string, unknown>;
      if (comp.type === 'select') {
        if (components.length === 0) {
          components.push(normalizeSelectMenu(comp, `select-${eventKey}-${r}-${c}`));
          break;
        }
      } else {
        if (components.some((existing) => existing.type === 'select')) continue;
        if (components.length >= MESSAGE_LIMITS.maxButtonsPerRow) break;
        components.push(normalizeButton(comp, `btn-${eventKey}-${r}-${c}`, strictServer));
      }
    }
    rows.push({
      id: typeof rRec.id === 'string' && rRec.id.trim() ? rRec.id.trim().slice(0, 80) : `row-${eventKey}-${r}`,
      components,
    });
  }
  return rows;
}

function normalizeImageDesign(raw: unknown, eventKey: MessageEventKey, strictServer: boolean): ImageDesignConfig {
  const defaults = createDefaultImageDesign(eventKey);
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;
  const validLayouts = new Set<ImageLayoutType>(['classic', 'text', 'left', 'right', 'custom']);
  const validPositions = new Set<ImagePositionType>(['automatic', 'attachment', 'in_embed']);
  const validFonts = new Set<ImageFontType>(['Inter', 'Discord', 'Poppins', 'Montserrat', 'Roboto Mono']);
  const bgCheck =
    typeof obj.backgroundUrl === 'string'
      ? validateConfigurableUrl(obj.backgroundUrl, { allowVariables: true, allowBlob: !strictServer })
      : { ok: true, normalized: '' };

  return {
    enabled: Boolean(obj.enabled),
    layout: validLayouts.has(obj.layout as ImageLayoutType) ? (obj.layout as ImageLayoutType) : defaults.layout,
    backgroundUrl: bgCheck.ok ? bgCheck.normalized : '',
    backgroundColorEnabled: Boolean(obj.backgroundColorEnabled),
    backgroundColor: normalizeHexColor(obj.backgroundColor, defaults.backgroundColor),
    textOnImage: asString(obj.textOnImage, MESSAGE_LIMITS.maxImageText),
    font: validFonts.has(obj.font as ImageFontType) ? (obj.font as ImageFontType) : defaults.font,
    avatarShape: obj.avatarShape === 'square' ? 'square' : 'circle',
    titleColor: normalizeHexColor(obj.titleColor, defaults.titleColor),
    usernameColor: normalizeHexColor(obj.usernameColor, defaults.usernameColor),
    messageColor: normalizeHexColor(obj.messageColor, defaults.messageColor),
    avatarRingColor: normalizeHexColor(obj.avatarRingColor, defaults.avatarRingColor),
    overlayColor: normalizeHexColor(obj.overlayColor, defaults.overlayColor),
    overlayOpacity: Math.max(0, Math.min(100, Math.round(Number(obj.overlayOpacity ?? defaults.overlayOpacity) || 0))),
    position: validPositions.has(obj.position as ImagePositionType)
      ? (obj.position as ImagePositionType)
      : defaults.position,
  };
}

export function normalizeEventConfig(
  raw: unknown,
  eventKey: MessageEventKey,
  options: { fallbackChannelId?: string | null; strictServer?: boolean } = {}
): MessageEventConfig {
  const defaults = createDefaultEventConfig(eventKey, options.fallbackChannelId ?? null);
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;
  const strictServer = Boolean(options.strictServer);

  const embedsRaw = Array.isArray(obj.embeds) ? obj.embeds : [];
  const embeds: EmbedObject[] = [];
  for (let i = 0; i < Math.min(embedsRaw.length, MESSAGE_LIMITS.maxEmbeds); i++) {
    const normalized = normalizeEmbed(embedsRaw[i], eventKey, i, strictServer);
    if (normalized) embeds.push(normalized);
  }

  const channelId =
    typeof obj.channelId === 'string' && obj.channelId.trim()
      ? obj.channelId.trim().slice(0, 120)
      : obj.channelId === null
        ? null
        : defaults.channelId;

  const normalMessage =
    typeof obj.normalMessage === 'string'
      ? obj.normalMessage.slice(0, MESSAGE_LIMITS.maxContentLength)
      : defaults.normalMessage;

  return {
    enabled: Boolean(obj.enabled),
    channelId,
    sendDm: Boolean(obj.sendDm),
    normalMessage,
    embeds,
    actionRows: normalizeActionRows(obj.actionRows, eventKey, strictServer),
    imageDesign: normalizeImageDesign(obj.imageDesign, eventKey, strictServer),
  };
}

export function normalizeGroupMessageSettings(
  raw: unknown,
  options: { fallbackChannelId?: string | null; strictServer?: boolean } = {}
): Record<MessageEventKey, MessageEventConfig> {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    welcome: normalizeEventConfig(source.welcome, 'welcome', options),
    leave: normalizeEventConfig(source.leave, 'leave', options),
    ban: normalizeEventConfig(source.ban, 'ban', options),
    boost: normalizeEventConfig(source.boost, 'boost', options),
  };
}

/**
 * Validates and sanitizes an incoming PATCH payload for `message_settings`.
 * Only keys actually included in `rawPatch` are returned so saving one event
 * never overwrites or resets another event's configuration.
 */
export function sanitizeMessageSettingsPatch(
  rawPatch: unknown
): { ok: true; patch: GroupMessageSettings } | { ok: false; error: string } {
  if (!rawPatch || typeof rawPatch !== 'object' || Array.isArray(rawPatch)) {
    return { ok: false, error: 'message_settings must be an object keyed by event name.' };
  }
  const input = rawPatch as Record<string, unknown>;
  const patch: GroupMessageSettings = {};

  for (const key of Object.keys(input)) {
    if (!MESSAGE_EVENT_KEYS.includes(key as MessageEventKey)) {
      return { ok: false, error: `Unknown message event key "${key}". Expected welcome, leave, ban, or boost.` };
    }
    const eventKey = key as MessageEventKey;
    const rawEvent = input[eventKey];
    if (!rawEvent || typeof rawEvent !== 'object' || Array.isArray(rawEvent)) {
      return { ok: false, error: `message_settings.${eventKey} must be an object.` };
    }
    const eventObj = rawEvent as Record<string, unknown>;

    // Validate explicit URLs & HEX colors before normalizing so invalid inputs fail loudly
    if (Array.isArray(eventObj.embeds)) {
      if (eventObj.embeds.length > MESSAGE_LIMITS.maxEmbeds) {
        return { ok: false, error: `message_settings.${eventKey} supports at most ${MESSAGE_LIMITS.maxEmbeds} embeds.` };
      }
      for (let i = 0; i < eventObj.embeds.length; i++) {
        const em = eventObj.embeds[i];
        if (!em || typeof em !== 'object') continue;
        const emObj = em as Record<string, unknown>;
        if (typeof emObj.color === 'string' && emObj.color.trim() && !isValidHexColor(emObj.color)) {
          return { ok: false, error: `Invalid embed color "${emObj.color}" in ${eventKey} embed #${i + 1}.` };
        }
        const urlChecks: Array<[string, unknown, boolean]> = [
          ['authorIcon', emObj.authorIcon, true],
          ['authorUrl', emObj.authorUrl, false],
          ['titleUrl', emObj.titleUrl, false],
          ['imageUrl', emObj.imageUrl, true],
          ['thumbnailUrl', emObj.thumbnailUrl, true],
          ['footerIcon', emObj.footerIcon, true],
        ];
        for (const [fieldName, val, allowVariables] of urlChecks) {
          if (typeof val === 'string' && val.trim()) {
            const check = validateConfigurableUrl(val, { allowVariables, allowBlob: false });
            if (!check.ok) {
              return { ok: false, error: `Invalid ${fieldName} in ${eventKey} embed #${i + 1}: ${check.error}` };
            }
          }
        }
        if (Array.isArray(emObj.fields) && emObj.fields.length > MESSAGE_LIMITS.maxFieldsPerEmbed) {
          return {
            ok: false,
            error: `${eventKey} embed #${i + 1} supports at most ${MESSAGE_LIMITS.maxFieldsPerEmbed} fields.`,
          };
        }
      }
    }

    if (eventObj.imageDesign && typeof eventObj.imageDesign === 'object') {
      const imgObj = eventObj.imageDesign as Record<string, unknown>;
      if (typeof imgObj.backgroundUrl === 'string' && imgObj.backgroundUrl.trim()) {
        const check = validateConfigurableUrl(imgObj.backgroundUrl, { allowVariables: true, allowBlob: false });
        if (!check.ok) {
          return { ok: false, error: `Invalid backgroundUrl in ${eventKey} image settings: ${check.error}` };
        }
      }
    }

    if (Array.isArray(eventObj.actionRows)) {
      if (eventObj.actionRows.length > MESSAGE_LIMITS.maxActionRows) {
        return {
          ok: false,
          error: `message_settings.${eventKey} supports at most ${MESSAGE_LIMITS.maxActionRows} action rows.`,
        };
      }
      for (let r = 0; r < eventObj.actionRows.length; r++) {
        const row = eventObj.actionRows[r];
        if (!row || typeof row !== 'object') continue;
        const comps = (row as Record<string, unknown>).components;
        if (!Array.isArray(comps)) continue;
        for (const comp of comps) {
          if (!comp || typeof comp !== 'object') continue;
          const c = comp as Record<string, unknown>;
          if (c.type !== 'select' && (c.action === 'url' || c.style === 'link') && typeof c.url === 'string' && c.url.trim()) {
            const check = validateConfigurableUrl(c.url, { allowVariables: false, allowBlob: false });
            if (!check.ok) {
              return { ok: false, error: `Invalid button URL in ${eventKey} row #${r + 1}: ${check.error}` };
            }
          }
        }
      }
    }

    patch[eventKey] = normalizeEventConfig(rawEvent, eventKey, { strictServer: true });
  }

  return { ok: true, patch };
}

/**
 * Merges a sanitized partial patch into existing `message_settings`, preserving
 * all untouched event configurations.
 */
export function mergeEventMessageSettings(
  existing: unknown,
  patch: GroupMessageSettings
): GroupMessageSettings {
  const base = existing && typeof existing === 'object' && !Array.isArray(existing)
    ? ({ ...(existing as Record<string, unknown>) } as GroupMessageSettings)
    : {};
  const next: GroupMessageSettings = { ...base };
  for (const key of MESSAGE_EVENT_KEYS) {
    if (patch[key] !== undefined) {
      next[key] = normalizeEventConfig(patch[key], key, { strictServer: true });
    }
  }
  return next;
}

export function resolveMessageVariables(
  template: string,
  ctx: MessageVariableContext
): string {
  if (!template) return '';
  const userName = String(ctx.userName || ctx.userUsername || 'Member').trim();
  const userUsername = String(ctx.userUsername || ctx.userName || 'member').trim();
  const userId = String(ctx.userId || '').trim();
  const userAvatar = String(ctx.userAvatar || '').trim();
  const serverName = String(ctx.serverName || 'this group').trim();
  const serverId = String(ctx.serverId || '').trim();
  const serverIcon = String(ctx.serverIcon || '').trim();
  const memberCount =
    ctx.serverMemberCount !== null && ctx.serverMemberCount !== undefined && ctx.serverMemberCount !== ''
      ? String(ctx.serverMemberCount)
      : '0';
  const boostLevel =
    ctx.boostLevel !== null && ctx.boostLevel !== undefined && ctx.boostLevel !== ''
      ? String(ctx.boostLevel)
      : '0';
  const boostCount =
    ctx.boostCount !== null && ctx.boostCount !== undefined && ctx.boostCount !== ''
      ? String(ctx.boostCount)
      : '0';
  const banReason = String(ctx.banReason || 'No reason provided').trim();

  return template
    .replace(/\{user\.mention\}/gi, `@${userUsername}`)
    .replace(/\{user\.name\}/gi, userName)
    .replace(/\{user\.username\}/gi, userUsername)
    .replace(/\{username\}/gi, userUsername)
    .replace(/\{user\.id\}/gi, userId)
    .replace(/\{user\.avatar\}/gi, userAvatar)
    .replace(/\{server\.name\}/gi, serverName)
    .replace(/\{group_name\}/gi, serverName)
    .replace(/\{server\.id\}/gi, serverId)
    .replace(/\{server\.icon\}/gi, serverIcon)
    .replace(/\{server\.membercount\}/gi, memberCount)
    .replace(/\{membercount\}/gi, memberCount)
    .replace(/\{boost\.level\}/gi, boostLevel)
    .replace(/\{boost\.count\}/gi, boostCount)
    .replace(/\{ban\.reason\}/gi, banReason);
}

export interface ResolvedImageResult {
  rawUrl: string;
  resolvedUrl: string;
  isEmpty: boolean;
  isVariable: boolean;
  valid: boolean;
  error: string | null;
}

export function resolveRenderableImageUrl(
  rawUrl: string | null | undefined,
  ctx: MessageVariableContext
): ResolvedImageResult {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { rawUrl: '', resolvedUrl: '', isEmpty: true, isVariable: false, valid: false, error: null };
  }
  const lower = trimmed.toLowerCase();
  const isVariable = ALLOWED_IMAGE_VARIABLES.has(lower);
  const resolved = isVariable ? resolveMessageVariables(trimmed, ctx).trim() : trimmed;
  if (!resolved) {
    return {
      rawUrl: trimmed,
      resolvedUrl: '',
      isEmpty: true,
      isVariable,
      valid: false,
      error: isVariable
        ? lower === '{user.avatar}'
          ? 'This user currently has no avatar image.'
          : 'This group currently has no icon image.'
        : null,
    };
  }
  const check = validateConfigurableUrl(resolved, { allowVariables: false, allowBlob: true });
  if (!check.ok) {
    return {
      rawUrl: trimmed,
      resolvedUrl: '',
      isEmpty: false,
      isVariable,
      valid: false,
      error: check.error || 'Invalid image URL.',
    };
  }
  return {
    rawUrl: trimmed,
    resolvedUrl: check.normalized,
    isEmpty: false,
    isVariable,
    valid: true,
    error: null,
  };
}

/**
 * Formats an event message config into plain text for delivery into Flick Chat's
 * standard message rows (system messages).
 */
export function formatEventMessageForDelivery(
  config: MessageEventConfig,
  ctx: MessageVariableContext
): string {
  const parts: string[] = [];
  const main = resolveMessageVariables(config.normalMessage || '', ctx).trim();
  if (main) parts.push(main);

  if (config.embeds.length > 0) {
    const first = config.embeds[0];
    const title = resolveMessageVariables(first.title || '', ctx).trim();
    const desc = resolveMessageVariables(first.description || '', ctx).trim();
    const embedLines = [title, desc].filter(Boolean);
    if (embedLines.length > 0 && !main) {
      parts.push(embedLines.join('\n'));
    } else if (title && !main.includes(title)) {
      parts.push(title);
    }
  }

  return parts.join('\n').trim().slice(0, MESSAGE_LIMITS.maxContentLength);
}
