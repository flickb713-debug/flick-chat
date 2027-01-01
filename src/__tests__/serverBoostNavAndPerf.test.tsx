import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { perfDiagnostics } from '../lib/perfDiagnostics';

const ROOT = process.cwd();

describe('Server Boost Navigation & Performance Optimizations', () => {
  it('exposes direct Server Boost navigation in ChatThread and CommunityOverviewModal', () => {
    const chatThread = fs.readFileSync(
      path.join(ROOT, 'src/components/ChatThread.tsx'),
      'utf8'
    );
    expect(chatThread).toContain('onBoostCommunity');

    const overview = fs.readFileSync(
      path.join(ROOT, 'src/components/CommunityOverviewModal.tsx'),
      'utf8'
    );
    expect(overview).toContain('onBoost');
  });

  it('keeps lazy-loaded screens and loadWorkspaceData contract in App.tsx', () => {
    const appTsx = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    expect(appTsx).toMatch(/(?:await|void)\s+loadWorkspaceData\(sessionUserId\);/);
    expect(appTsx).toContain('const GroupSettingsModal = lazyWithRetry');
    expect(appTsx).toContain('const ServerBoostsScreen = lazyWithRetry');
    expect(appTsx).toContain('boostScreenGroupId');
  });

  it('tracks perfDiagnostics metrics cleanly without throwing', async () => {
    perfDiagnostics.reset();
    const result = await perfDiagnostics.measureAsync('test-op', async () => 123);
    expect(result).toBe(123);
    perfDiagnostics.recordCacheHit('test-op');
    expect(perfDiagnostics.recordRealtimeEvent('messages', 'evt-1')).toBe(false);
    expect(perfDiagnostics.recordRealtimeEvent('messages', 'evt-1')).toBe(true);
    const snap = perfDiagnostics.getSnapshot();
    expect(snap.cacheHits).toBe(1);
    expect(snap.duplicateRealtimeEvents).toBe(1);
  });

  it('includes migration 054 performance indexes', () => {
    const sqlPath = path.join(ROOT, 'supabase/migrations/054_performance_indexes.sql');
    expect(fs.existsSync(sqlPath)).toBe(true);
    const sql = fs.readFileSync(sqlPath, 'utf8');
    expect(sql.toLowerCase()).toContain('create index if not exists');
  });
});
