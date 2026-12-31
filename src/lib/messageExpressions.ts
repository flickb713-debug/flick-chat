export interface ExpressionLookupItem {
  id: string;
  name: string;
  kind: 'emoji' | 'sticker' | 'icon' | string;
  url: string;
  thumbnail_url?: string | null;
}

export type MessageExpressionToken =
  | { type: 'text'; value: string }
  | { type: 'emoji'; name: string; item: ExpressionLookupItem }
  | { type: 'sticker'; name: string; item: ExpressionLookupItem };

const SHORTCODE_RE = /:([a-zA-Z0-9_-]{2,32}):/g;

/**
 * Builds a lowercase-keyed lookup map of server/DM expressions (preferring exact matches).
 */
export function buildExpressionLookupMap(
  items: Array<{
    id?: string;
    name?: string | null;
    kind?: string | null;
    url?: string | null;
    media_url?: string | null;
    thumbnail_url?: string | null;
  }>
): Map<string, ExpressionLookupItem> {
  const map = new Map<string, ExpressionLookupItem>();
  for (const raw of items) {
    const cleanName = String(raw?.name || '').trim().toLowerCase();
    const url = String(raw?.url || raw?.media_url || '').trim();
    if (!cleanName || !url) continue;
    const entry: ExpressionLookupItem = {
      id: String(raw?.id || cleanName),
      name: String(raw?.name || cleanName).trim(),
      kind: String(raw?.kind || 'emoji'),
      url,
      thumbnail_url: raw?.thumbnail_url ?? null,
    };
    if (!map.has(cleanName)) {
      map.set(cleanName, entry);
    }
  }
  return map;
}

/**
 * Safely tokenizes message text into plain text segments and matched custom
 * emoji / sticker tokens — never uses raw HTML injection.
 * - If the entire trimmed message is a single `:sticker_name:` matching a sticker,
 *   returns a single `{ type: 'sticker' }` token (supports legacy sticker messages).
 * - Otherwise replaces known `:name:` shortcodes with inline emoji/sticker tokens.
 */
export function parseMessageExpressions(
  content: string,
  lookup: Map<string, ExpressionLookupItem>
): {
  tokens: MessageExpressionToken[];
  isOnlyExpressions: boolean;
  isStandaloneSticker: boolean;
  expressionCount: number;
} {
  if (!content || lookup.size === 0) {
    return {
      tokens: content ? [{ type: 'text', value: content }] : [],
      isOnlyExpressions: false,
      isStandaloneSticker: false,
      expressionCount: 0,
    };
  }

  const trimmed = content.trim();
  const singleMatch = /^:([a-zA-Z0-9_-]{2,32}):$/.exec(trimmed);
  if (singleMatch) {
    const found = lookup.get(singleMatch[1].toLowerCase());
    if (found && found.kind === 'sticker') {
      return {
        tokens: [{ type: 'sticker', name: found.name, item: found }],
        isOnlyExpressions: true,
        isStandaloneSticker: true,
        expressionCount: 1,
      };
    }
  }

  const tokens: MessageExpressionToken[] = [];
  let lastIndex = 0;
  let expressionCount = 0;
  let hasNonWhitespaceText = false;

  SHORTCODE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SHORTCODE_RE.exec(content)) !== null) {
    const full = match[0];
    const code = match[1].toLowerCase();
    const start = match.index;
    const found = lookup.get(code);

    if (!found || found.kind === 'icon') {
      continue;
    }

    if (start > lastIndex) {
      const before = content.slice(lastIndex, start);
      if (before.trim().length > 0) hasNonWhitespaceText = true;
      tokens.push({ type: 'text', value: before });
    }

    expressionCount += 1;
    tokens.push({
      type: found.kind === 'sticker' ? 'sticker' : 'emoji',
      name: found.name,
      item: found,
    });
    lastIndex = start + full.length;
  }

  if (lastIndex < content.length) {
    const tail = content.slice(lastIndex);
    if (tail.trim().length > 0) hasNonWhitespaceText = true;
    tokens.push({ type: 'text', value: tail });
  }

  if (expressionCount === 0) {
    return {
      tokens: [{ type: 'text', value: content }],
      isOnlyExpressions: false,
      isStandaloneSticker: false,
      expressionCount: 0,
    };
  }

  return {
    tokens,
    isOnlyExpressions: !hasNonWhitespaceText,
    isStandaloneSticker: false,
    expressionCount,
  };
}
