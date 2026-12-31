import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  SERVER_TAG_SIZE_LIMITS,
  SERVER_TAG_SIZE_PRESETS,
  applyServerTagScale,
  computeServerTagDimensionStyles,
  getServerTagPresetConfig,
  sanitizeServerTagSizeConfig,
} from '../lib/displayTags';
import { ServerTagBadge } from '../components/ServerTagBadge';
import { ServerTagSettingsPanel } from '../components/ServerTagSettingsPanel';

describe('Server Tag Custom Size Control', () => {
  it('provides Small, Medium, and Large presets ordered progressively', () => {
    const small = getServerTagPresetConfig('small');
    const medium = getServerTagPresetConfig('medium');
    const large = getServerTagPresetConfig('large');

    expect(small.preset).toBe('small');
    expect(medium.preset).toBe('medium');
    expect(large.preset).toBe('large');

    expect(small.width).toBeLessThan(medium.width);
    expect(medium.width).toBeLessThan(large.width);

    expect(small.height).toBeLessThan(medium.height);
    expect(medium.height).toBeLessThan(large.height);

    expect(small.iconSize).toBeLessThan(medium.iconSize);
    expect(medium.iconSize).toBeLessThan(large.iconSize);

    expect(small.textSize).toBeLessThan(medium.textSize);
    expect(medium.textSize).toBeLessThan(large.textSize);
  });

  it('clamps oversized and malformed values safely in sanitizeServerTagSizeConfig', () => {
    expect(sanitizeServerTagSizeConfig(null)).toBeNull();
    expect(sanitizeServerTagSizeConfig('not-json')).toBeNull();
    expect(sanitizeServerTagSizeConfig([1, 2, 3])).toBeNull();

    const clamped = sanitizeServerTagSizeConfig({
      preset: 'custom',
      scale: 999,
      width: 1200,
      height: 2,
      iconSize: 80,
      textSize: 40,
      paddingX: 90,
      paddingY: 0,
    });

    expect(clamped).toEqual({
      preset: 'custom',
      scale: SERVER_TAG_SIZE_LIMITS.scale.max,
      width: SERVER_TAG_SIZE_LIMITS.width.max,
      height: SERVER_TAG_SIZE_LIMITS.height.min,
      iconSize: SERVER_TAG_SIZE_LIMITS.iconSize.max,
      textSize: SERVER_TAG_SIZE_LIMITS.textSize.max,
      paddingX: SERVER_TAG_SIZE_LIMITS.paddingX.max,
      paddingY: SERVER_TAG_SIZE_LIMITS.paddingY.min,
    });
  });

  it('scales dimensions proportionally with applyServerTagScale', () => {
    const scaled = applyServerTagScale(135);
    expect(scaled.preset).toBe('custom');
    expect(scaled.scale).toBe(135);
    expect(scaled.height).toBeGreaterThan(SERVER_TAG_SIZE_PRESETS.medium.height);
    expect(scaled.iconSize).toBeGreaterThan(SERVER_TAG_SIZE_PRESETS.medium.iconSize);
    expect(scaled.textSize).toBeGreaterThan(SERVER_TAG_SIZE_PRESETS.medium.textSize);
  });

  it('prevents vertical clipping when computing Server Tag dimensions', () => {
    const dims = computeServerTagDimensionStyles({
      preset: 'custom',
      scale: 100,
      width: 160,
      height: 20, // intentionally too short for large icon + vertical padding
      iconSize: 28,
      textSize: 15,
      paddingX: 10,
      paddingY: 6,
    });
    const minHeight = parseInt(dims.containerStyle.minHeight, 10);
    expect(minHeight).toBeGreaterThanOrEqual(28 + 12);
    expect(dims.containerStyle.maxWidth).toBe('min(100%, 160px)');
  });

  it('renders ServerTagBadge with exact custom size config and custom icon URL', () => {
    const customConfig = {
      preset: 'large' as const,
      scale: 120,
      width: 196,
      height: 36,
      iconSize: 24,
      textSize: 14,
      paddingX: 12,
      paddingY: 6,
    };

    const html = renderToStaticMarkup(
      <ServerTagBadge
        serverId="srv-1"
        serverName="Flick Core"
        label="CORE"
        iconUrl="https://cdn.example.com/core-icon.png"
        bgColor="#2563EB"
        textColor="#FFFFFF"
        sizeConfig={customConfig}
      />
    );

    expect(html).toContain('data-server-tag-preset="large"');
    expect(html).toContain('max-width:min(100%, 196px)');
    expect(html).toContain('font-size:14px');
    expect(html).toContain('padding-left:12px');
    expect(html).toContain('padding-top:6px');
    expect(html).toContain('width:24px;height:24px');
    expect(html).toContain('https://cdn.example.com/core-icon.png');
    expect(html).toContain('background-color:#2563EB');
  });

  it('places Custom Tag Size directly below Custom Background Colour and above SAVE button', () => {
    const html = renderToStaticMarkup(
      <ServerTagSettingsPanel
        groupId="srv-42"
        initialServerName="Flick Gaming"
        initialTagName="GAME"
        initialIconUrl="https://cdn.example.com/game-icon.webp"
        initialBgColor="#16A34A"
        initialTextColor="#FFFFFF"
        initialSizeConfig={getServerTagPresetConfig('large')}
        canEdit={true}
        onSaved={async () => {}}
        onError={() => {}}
      />
    );

    const bgIdx = html.indexOf('Custom Background Colour');
    const sizeIdx = html.indexOf('Custom Tag Size');
    const saveIdx = html.indexOf('>SAVE<');

    expect(bgIdx).toBeGreaterThan(-1);
    expect(sizeIdx).toBeGreaterThan(bgIdx);
    expect(saveIdx).toBeGreaterThan(sizeIdx);

    // Presets and all dimension controls are rendered
    expect(html).toContain('>Small<');
    expect(html).toContain('>Medium<');
    expect(html).toContain('>Large<');
    expect(html).toContain('Custom Size');
    expect(html).toContain('Tag Width');
    expect(html).toContain('Tag Height');
    expect(html).toContain('Icon Size');
    expect(html).toContain('Text Size');
    expect(html).toContain('Horizontal Padding');
    expect(html).toContain('Vertical Padding');

    // Live preview reflects initial size config and custom icon
    expect(html).toContain('data-server-tag-preset="large"');
    expect(html).toContain('LARGE 120%');
    expect(html).toContain('https://cdn.example.com/game-icon.webp');
    expect(html).toContain('Flick Gaming');
    expect(html).toContain('GAME');
  });

  it('keeps Migration 051 idempotent and schema-safe', () => {
    const sqlPath = path.resolve(process.cwd(), 'supabase/migrations/051_server_tag_size_config.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    expect(sql).toMatch(/alter\s+table\s+public\.conversations/i);
    expect(sql).toMatch(/add\s+column\s+if\s+not\s+exists\s+server_tag_size_config\s+jsonb\s+null/i);
    expect(sql).toMatch(/notify\s+pgrst,\s*'reload schema'/i);
  });
});
