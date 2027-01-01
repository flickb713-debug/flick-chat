import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ExternalLink,
  ImageOff,
  Image as ImageIcon,
  User as UserIcon,
} from 'lucide-react';
import {
  resolveMessageVariables,
  resolveRenderableImageUrl,
  validateConfigurableUrl,
  type ActionRow,
  type ButtonStyleType,
  type EmbedObject,
  type ImageDesignConfig,
  type MessageVariableContext,
} from '../../lib/messageSettings';

export interface DiscordEmbedPreviewProps {
  normalMessage: string;
  embeds: EmbedObject[];
  actionRows: ActionRow[];
  imageDesign: ImageDesignConfig;
  variableContext: MessageVariableContext;
  showEmptyBannerPlaceholder?: boolean;
  compact?: boolean;
  className?: string;
}

const FONT_FAMILY_MAP: Record<ImageDesignConfig['font'], string> = {
  Inter: 'Inter, ui-sans-serif, system-ui, sans-serif',
  Discord: '"gg sans", "Noto Sans", Inter, ui-sans-serif, system-ui, sans-serif',
  Poppins: 'Poppins, Inter, ui-sans-serif, system-ui, sans-serif',
  Montserrat: 'Montserrat, Inter, ui-sans-serif, system-ui, sans-serif',
  'Roboto Mono': '"Roboto Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
};

const BUTTON_STYLE_CLASSES: Record<ButtonStyleType, string> = {
  primary: 'bg-[#5865f2] hover:bg-[#4752c4] text-white',
  secondary: 'bg-[#4e5058] hover:bg-[#6d6f78] text-white',
  success: 'bg-[#248046] hover:bg-[#1a6334] text-white',
  danger: 'bg-[#da373c] hover:bg-[#a12828] text-white',
  link: 'bg-[#4e5058] hover:bg-[#6d6f78] text-white',
};

/**
 * Renders safe inline markdown tokens (bold, italic, inline code, links, @mentions)
 * as pure React nodes with zero raw HTML injection.
 */
function renderSafeInlineText(text: string): React.ReactNode[] {
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|@[A-Za-z0-9_.-]+)/g;
  const parts = text.split(tokenRegex);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-[#1e1f22] px-1 py-0.5 font-mono text-[12px] text-[#dbdee1]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('[')) {
      const m = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
      if (m) {
        const hrefCheck = validateConfigurableUrl(m[2], { allowVariables: false, allowBlob: false });
        if (hrefCheck.ok && hrefCheck.normalized) {
          return (
            <a
              key={idx}
              href={hrefCheck.normalized}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#00a8fc] hover:underline"
            >
              {m[1]}
            </a>
          );
        }
      }
    }
    if (part.startsWith('@') && part.length > 1) {
      return (
        <span
          key={idx}
          className="rounded bg-[#5865f2]/25 px-1 py-0.5 font-medium text-[#c9cdfb]"
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderMultilineSafeText(text: string): React.ReactNode {
  const lines = text.split('\n');
  return lines.map((line, i) => (
    <React.Fragment key={i}>
      {renderSafeInlineText(line)}
      {i < lines.length - 1 && <br />}
    </React.Fragment>
  ));
}

function formatPreviewTimestamp(ts: string): string | null {
  if (!ts || ts === 'none') return null;
  const date = ts === 'now' ? new Date() : new Date(ts);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return '?';
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function hexToRgba(hex: string, opacityPercent: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  const alpha = Math.max(0, Math.min(1, opacityPercent / 100));
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
}

export const ImageMessageCardPreview: React.FC<{
  imageDesign: ImageDesignConfig;
  variableContext: MessageVariableContext;
  failedUrls: Record<string, boolean>;
  onImageError: (url: string) => void;
  compact?: boolean;
}> = ({ imageDesign, variableContext, failedUrls, onImageError, compact }) => {
  const bgInfo = resolveRenderableImageUrl(imageDesign.backgroundUrl, variableContext);
  const avatarUrl =
    variableContext.userAvatar && validateConfigurableUrl(variableContext.userAvatar, { allowBlob: true }).ok
      ? variableContext.userAvatar
      : '';
  const avatarBroken = Boolean(avatarUrl && failedUrls[avatarUrl]);
  const bgValid = bgInfo.valid && !failedUrls[bgInfo.resolvedUrl];
  const displayName = String(variableContext.userUsername || variableContext.userName || 'Member');
  const titleText = resolveMessageVariables(imageDesign.textOnImage || '', variableContext).trim();
  const subText = variableContext.serverName
    ? String(variableContext.serverName)
    : 'Group Message';

  const avatarEl = (
    <div
      className={`shrink-0 overflow-hidden bg-[#1e1f22] flex items-center justify-center ${
        imageDesign.avatarShape === 'square' ? 'rounded-xl' : 'rounded-full'
      } ${compact ? 'w-11 h-11' : 'w-16 h-16'}`}
      style={{ border: `3px solid ${imageDesign.avatarRingColor}` }}
    >
      {avatarUrl && !avatarBroken ? (
        <img
          src={avatarUrl}
          alt={displayName}
          className="w-full h-full object-cover"
          onError={() => onImageError(avatarUrl)}
        />
      ) : (
        <span className="text-sm font-bold text-white/90">{getInitials(displayName)}</span>
      )}
    </div>
  );

  const textBlock = (alignClass: string) => (
    <div className={`min-w-0 flex flex-col ${alignClass}`}>
      {titleText ? (
        <span
          className={`font-extrabold tracking-wide leading-tight break-words ${
            compact ? 'text-sm' : 'text-lg sm:text-xl'
          }`}
          style={{ color: imageDesign.titleColor }}
        >
          {titleText}
        </span>
      ) : null}
      <span
        className={`font-bold truncate ${compact ? 'text-xs' : 'text-sm sm:text-base'}`}
        style={{ color: imageDesign.usernameColor }}
      >
        {displayName}
      </span>
      <span
        className={`truncate opacity-90 ${compact ? 'text-[10px]' : 'text-xs'}`}
        style={{ color: imageDesign.messageColor }}
      >
        {subText}
      </span>
    </div>
  );

  return (
    <div
      data-testid="image-message-preview-card"
      className={`relative w-full overflow-hidden rounded-lg border border-white/10 ${
        compact ? 'min-h-[112px] p-3' : 'min-h-[168px] p-5'
      } flex items-center justify-center`}
      style={{
        backgroundColor: imageDesign.backgroundColorEnabled
          ? imageDesign.backgroundColor
          : '#18181b',
        fontFamily: FONT_FAMILY_MAP[imageDesign.font] || FONT_FAMILY_MAP.Inter,
      }}
    >
      {bgValid && (
        <img
          src={bgInfo.resolvedUrl}
          alt="Image message background"
          className="absolute inset-0 w-full h-full object-cover"
          onError={() => onImageError(bgInfo.resolvedUrl)}
        />
      )}
      <div
        className="absolute inset-0"
        style={{ backgroundColor: hexToRgba(imageDesign.overlayColor, imageDesign.overlayOpacity) }}
      />
      {!bgValid && !imageDesign.backgroundColorEnabled && (
        <div className="pointer-events-none absolute right-2 top-2 inline-flex items-center gap-1 rounded bg-black/50 px-2 py-0.5 text-[10px] text-zinc-300">
          <ImageIcon className="w-3 h-3" />
          No background
        </div>
      )}
      <div className="relative z-10 w-full flex items-center justify-center">
        {imageDesign.layout === 'text' ? (
          textBlock('items-center text-center')
        ) : imageDesign.layout === 'left' ? (
          <div className="w-full flex items-center justify-start gap-4">
            {avatarEl}
            {textBlock('items-start text-left')}
          </div>
        ) : imageDesign.layout === 'right' ? (
          <div className="w-full flex items-center justify-between gap-4">
            {textBlock('items-start text-left')}
            {avatarEl}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-center">
            {avatarEl}
            {textBlock('items-center text-center')}
          </div>
        )}
      </div>
    </div>
  );
};

export const DiscordEmbedPreview: React.FC<DiscordEmbedPreviewProps> = ({
  normalMessage,
  embeds,
  actionRows,
  imageDesign,
  variableContext,
  showEmptyBannerPlaceholder = false,
  compact = false,
  className = '',
}) => {
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});

  const markFailed = (url: string) => {
    if (!url) return;
    setFailedUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  };

  const resolvedMessage = useMemo(
    () => resolveMessageVariables(normalMessage || '', variableContext).trim(),
    [normalMessage, variableContext]
  );

  const serverAvatar = useMemo(() => {
    const check = resolveRenderableImageUrl(variableContext.serverIcon || '', variableContext);
    return check.valid && !failedUrls[check.resolvedUrl] ? check.resolvedUrl : '';
  }, [variableContext, failedUrls]);

  const botTitle = variableContext.serverName ? `${variableContext.serverName}` : 'Group Message';
  const showImageAsAttachment = imageDesign.enabled && imageDesign.position !== 'in_embed';
  const showImageInEmbed = imageDesign.enabled && imageDesign.position === 'in_embed';

  return (
    <div
      data-testid="discord-embed-live-preview"
      className={`rounded-xl bg-[#313338] text-[#dbdee1] border border-white/10 ${
        compact ? 'p-3' : 'p-4'
      } ${className}`}
    >
      {/* Message header matching Discord */}
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-full bg-[#1e1f22] shrink-0 overflow-hidden flex items-center justify-center border border-white/10">
          {serverAvatar ? (
            <img
              src={serverAvatar}
              alt={botTitle}
              className="w-full h-full object-cover"
              onError={() => markFailed(serverAvatar)}
            />
          ) : (
            <span className="text-xs font-bold text-white/80">{getInitials(botTitle)}</span>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-sm font-semibold text-white">{botTitle}</span>
            <span className="rounded bg-[#5865f2] px-1.5 py-[1px] text-[10px] font-semibold uppercase tracking-wide text-white">
              APP
            </span>
            <span className="text-[11px] text-[#949ba4]">Today</span>
          </div>

          {resolvedMessage && (
            <div className="text-sm leading-relaxed text-[#dbdee1] whitespace-pre-wrap break-words">
              {renderMultilineSafeText(resolvedMessage)}
            </div>
          )}

          {/* Render embeds */}
          {embeds.map((embed, embedIndex) => {
            const authorName = resolveMessageVariables(embed.authorName || '', variableContext).trim();
            const authorIcon = resolveRenderableImageUrl(embed.authorIcon, variableContext);
            const authorIconBroken = Boolean(authorIcon.resolvedUrl && failedUrls[authorIcon.resolvedUrl]);
            const authorUrlCheck = validateConfigurableUrl(embed.authorUrl, { allowBlob: false });

            const title = resolveMessageVariables(embed.title || '', variableContext).trim();
            const titleUrlCheck = validateConfigurableUrl(embed.titleUrl, { allowBlob: false });
            const description = resolveMessageVariables(embed.description || '', variableContext).trim();

            const thumbnail = resolveRenderableImageUrl(embed.thumbnailUrl, variableContext);
            const thumbnailBroken = Boolean(thumbnail.resolvedUrl && failedUrls[thumbnail.resolvedUrl]);
            const hasThumbnailSlot = !thumbnail.isEmpty;

            const mainImage = resolveRenderableImageUrl(embed.imageUrl, variableContext);
            const mainImageBroken = Boolean(mainImage.resolvedUrl && failedUrls[mainImage.resolvedUrl]);

            const footerText = resolveMessageVariables(embed.footerText || '', variableContext).trim();
            const footerIcon = resolveRenderableImageUrl(embed.footerIcon, variableContext);
            const footerIconBroken = Boolean(footerIcon.resolvedUrl && failedUrls[footerIcon.resolvedUrl]);
            const formattedTs = formatPreviewTimestamp(embed.timestamp);

            const hasHeaderContent = Boolean(
              authorName ||
                authorIcon.rawUrl ||
                title ||
                description ||
                embed.fields.length > 0
            );

            return (
              <div
                key={embed.id || embedIndex}
                data-testid={`discord-embed-card-${embedIndex}`}
                className="max-w-[520px] rounded bg-[#2b2d31] border-l-4 p-3.5 shadow-sm overflow-hidden"
                style={{ borderLeftColor: embed.color || '#38bdf8' }}
              >
                {/* Top Grid: Content on Left, Thumbnail in Upper-Right */}
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-2">
                    {/* Author Row */}
                    {(authorName || !authorIcon.isEmpty) && (
                      <div
                        data-testid={`embed-author-${embedIndex}`}
                        className="flex items-center gap-2 min-w-0"
                      >
                        {!authorIcon.isEmpty && (
                          authorIcon.valid && !authorIconBroken ? (
                            <img
                              src={authorIcon.resolvedUrl}
                              alt={authorName || 'Author icon'}
                              className="w-6 h-6 rounded-full object-cover shrink-0 bg-[#1e1f22]"
                              onError={() => markFailed(authorIcon.resolvedUrl)}
                            />
                          ) : (
                            <span
                              title={authorIcon.error || 'Author icon could not be loaded'}
                              className="w-6 h-6 rounded-full shrink-0 bg-[#1e1f22] border border-white/10 flex items-center justify-center text-[#949ba4]"
                            >
                              {authorIcon.rawUrl ? (
                                <ImageOff className="w-3 h-3" />
                              ) : (
                                <UserIcon className="w-3 h-3" />
                              )}
                            </span>
                          )
                        )}
                        {authorName &&
                          (authorUrlCheck.ok && authorUrlCheck.normalized ? (
                            <a
                              href={authorUrlCheck.normalized}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[13px] font-semibold text-white hover:underline truncate"
                            >
                              {authorName}
                            </a>
                          ) : (
                            <span className="text-[13px] font-semibold text-white truncate">
                              {authorName}
                            </span>
                          ))}
                      </div>
                    )}

                    {/* Title */}
                    {title && (
                      <div data-testid={`embed-title-${embedIndex}`}>
                        {titleUrlCheck.ok && titleUrlCheck.normalized ? (
                          <a
                            href={titleUrlCheck.normalized}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[15px] font-semibold text-[#00a8fc] hover:underline break-words"
                          >
                            {title}
                          </a>
                        ) : (
                          <h4 className="text-[15px] font-semibold text-white break-words">
                            {title}
                          </h4>
                        )}
                      </div>
                    )}

                    {/* Description */}
                    {description && (
                      <div
                        data-testid={`embed-description-${embedIndex}`}
                        className="text-[13.5px] leading-[1.375rem] text-[#dbdee1] whitespace-pre-wrap break-words"
                      >
                        {renderMultilineSafeText(description)}
                      </div>
                    )}

                    {/* Fields */}
                    {embed.fields.length > 0 && (
                      <div
                        data-testid={`embed-fields-${embedIndex}`}
                        className="grid grid-cols-1 sm:grid-cols-3 gap-x-3 gap-y-2.5 pt-1"
                      >
                        {embed.fields.map((field) => {
                          const fName = resolveMessageVariables(field.name || '', variableContext).trim();
                          const fVal = resolveMessageVariables(field.value || '', variableContext).trim();
                          return (
                            <div
                              key={field.id}
                              className={field.inline ? 'sm:col-span-1 min-w-0' : 'sm:col-span-3 min-w-0'}
                            >
                              {fName && (
                                <div className="text-[13px] font-semibold text-white break-words">
                                  {fName}
                                </div>
                              )}
                              {fVal && (
                                <div className="text-[13px] text-[#dbdee1] whitespace-pre-wrap break-words mt-0.5">
                                  {renderMultilineSafeText(fVal)}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {!hasHeaderContent && !hasThumbnailSlot && mainImage.isEmpty && !footerText && (
                      <p className="text-xs italic text-[#949ba4]">Empty embed — add content on the left.</p>
                    )}
                  </div>

                  {/* Upper-right Thumbnail slot */}
                  {hasThumbnailSlot && (
                    <div
                      data-testid={`embed-thumbnail-${embedIndex}`}
                      className="shrink-0 w-20 h-20 max-w-[80px] max-h-[80px] rounded overflow-hidden bg-[#1e1f22] border border-white/5 flex items-center justify-center"
                    >
                      {thumbnail.valid && !thumbnailBroken ? (
                        <img
                          src={thumbnail.resolvedUrl}
                          alt="Embed thumbnail"
                          className="w-full h-full object-cover"
                          onError={() => markFailed(thumbnail.resolvedUrl)}
                        />
                      ) : (
                        <div
                          title={thumbnail.error || 'Thumbnail failed to load'}
                          className="flex flex-col items-center justify-center gap-1 p-1 text-center text-[#949ba4]"
                        >
                          <ImageOff className="w-4 h-4" />
                          <span className="text-[9px] leading-tight">Unavailable</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Main Image / Banner (strictly below description and fields) */}
                {!mainImage.isEmpty ? (
                  <div
                    data-testid={`embed-image-${embedIndex}`}
                    className="mt-3 w-full overflow-hidden rounded-md bg-[#1e1f22] border border-white/5"
                  >
                    {mainImage.valid && !mainImageBroken ? (
                      <img
                        src={mainImage.resolvedUrl}
                        alt="Embed banner"
                        className="w-full max-h-[300px] object-contain block"
                        onError={() => markFailed(mainImage.resolvedUrl)}
                      />
                    ) : (
                      <div className="flex items-center justify-center gap-2 py-8 px-4 text-xs text-[#949ba4]">
                        <ImageOff className="w-4 h-4 shrink-0" />
                        <span>{mainImage.error || 'Image failed to load. Check the URL.'}</span>
                      </div>
                    )}
                  </div>
                ) : showEmptyBannerPlaceholder ? (
                  <div
                    data-testid={`embed-image-empty-${embedIndex}`}
                    className="mt-3 w-full rounded-md border border-dashed border-white/10 bg-[#1e1f22]/60 py-6 flex flex-col items-center justify-center gap-1 text-[#949ba4]"
                  >
                    <ImageIcon className="w-5 h-5" />
                    <span className="text-[11px]">No banner image set</span>
                  </div>
                ) : null}

                {/* Image Message embedded inside first embed */}
                {embedIndex === 0 && showImageInEmbed && (
                  <div className="mt-3">
                    <ImageMessageCardPreview
                      imageDesign={imageDesign}
                      variableContext={variableContext}
                      failedUrls={failedUrls}
                      onImageError={markFailed}
                      compact={compact}
                    />
                  </div>
                )}

                {/* Footer Row */}
                {(footerText || !footerIcon.isEmpty || formattedTs) && (
                  <div
                    data-testid={`embed-footer-${embedIndex}`}
                    className="mt-3 flex items-center gap-2 min-w-0 flex-wrap text-[12px] text-[#949ba4]"
                  >
                    {!footerIcon.isEmpty && (
                      footerIcon.valid && !footerIconBroken ? (
                        <img
                          src={footerIcon.resolvedUrl}
                          alt="Footer icon"
                          className="w-5 h-5 rounded-full object-cover shrink-0 bg-[#1e1f22]"
                          onError={() => markFailed(footerIcon.resolvedUrl)}
                        />
                      ) : (
                        <span
                          title={footerIcon.error || 'Footer icon could not be loaded'}
                          className="w-5 h-5 rounded-full shrink-0 bg-[#1e1f22] border border-white/10 flex items-center justify-center text-[#949ba4]"
                        >
                          <ImageOff className="w-2.5 h-2.5" />
                        </span>
                      )
                    )}
                    {footerText && <span className="break-words">{footerText}</span>}
                    {footerText && formattedTs && <span>•</span>}
                    {formattedTs && <span>{formattedTs}</span>}
                  </div>
                )}
              </div>
            );
          })}

          {/* Image Message standalone attachment */}
          {showImageAsAttachment && (
            <div className="max-w-[520px]">
              <ImageMessageCardPreview
                imageDesign={imageDesign}
                variableContext={variableContext}
                failedUrls={failedUrls}
                onImageError={markFailed}
                compact={compact}
              />
            </div>
          )}

          {/* Action Rows (Buttons & Select Menus) */}
          {actionRows.length > 0 && (
            <div className="max-w-[520px] space-y-2 pt-1">
              {actionRows.map((row) => (
                <div key={row.id} className="flex flex-wrap items-center gap-2">
                  {row.components.map((comp) => {
                    if (comp.type === 'select') {
                      return (
                        <div
                          key={comp.id}
                          className={`w-full rounded bg-[#1e1f22] border border-white/10 px-3 py-2 flex items-center justify-between text-xs text-[#949ba4] ${
                            comp.disabled ? 'opacity-50' : ''
                          }`}
                        >
                          <span className="truncate">
                            {comp.placeholder || 'Select an option...'}
                          </span>
                          <ChevronDown className="w-4 h-4 shrink-0" />
                        </div>
                      );
                    }
                    const linkCheck =
                      comp.action === 'url' || comp.style === 'link'
                        ? validateConfigurableUrl(comp.url, { allowBlob: false })
                        : null;
                    const labelText = resolveMessageVariables(comp.label || '', variableContext);
                    const content = (
                      <>
                        {comp.emoji && <span>{comp.emoji}</span>}
                        <span>{labelText || (comp.emoji ? '' : 'Button')}</span>
                        {(comp.style === 'link' || comp.action === 'url') && (
                          <ExternalLink className="w-3 h-3 opacity-80" />
                        )}
                      </>
                    );
                    const btnClass = `inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition ${
                      BUTTON_STYLE_CLASSES[comp.style] || BUTTON_STYLE_CLASSES.secondary
                    } ${comp.disabled ? 'opacity-50 cursor-not-allowed' : ''}`;

                    if (
                      linkCheck &&
                      linkCheck.ok &&
                      linkCheck.normalized &&
                      !comp.disabled
                    ) {
                      return (
                        <a
                          key={comp.id}
                          href={linkCheck.normalized}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={btnClass}
                        >
                          {content}
                        </a>
                      );
                    }
                    return (
                      <span key={comp.id} className={btnClass}>
                        {content}
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          )}

          {!resolvedMessage && embeds.length === 0 && !imageDesign.enabled && actionRows.length === 0 && (
            <p className="text-xs italic text-[#949ba4]">
              Nothing configured yet. Add a message, embed, action row, or image card.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
