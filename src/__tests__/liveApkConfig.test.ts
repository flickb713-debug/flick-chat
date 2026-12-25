import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import capacitorConfig from '../../capacitor.config';

describe('Live Updating FLICK CHAT APK Configuration', () => {
  it('points Capacitor Android directly to live https://flick-chat.ethiodeploy.app with safe navigation and offline fallback', () => {
    expect(capacitorConfig.appId).toBe('com.flickchat.app');
    expect(capacitorConfig.appName).toBe('FLICK CHAT');
    expect(capacitorConfig.server?.url).toBe('https://flick-chat.ethiodeploy.app');
    expect(capacitorConfig.server?.cleartext).toBe(false);
    expect(capacitorConfig.server?.androidScheme).toBe('https');
    expect(capacitorConfig.server?.errorPath).toBe('offline.html');
    expect(capacitorConfig.server?.allowNavigation).toContain('flick-chat.ethiodeploy.app');
    expect(capacitorConfig.server?.allowNavigation).toContain('*.firebaseapp.com');
    expect(capacitorConfig.server?.allowNavigation).toContain('*.supabase.co');
    expect(capacitorConfig.android?.allowMixedContent).toBe(false);
    expect(capacitorConfig.plugins?.SplashScreen?.launchAutoHide).toBe(true);
  });

  it('ships a branded offline.html retry page pointing back to flick-chat.ethiodeploy.app', () => {
    const offlinePath = path.join(process.cwd(), 'public/offline.html');
    expect(fs.existsSync(offlinePath)).toBe(true);
    const html = fs.readFileSync(offlinePath, 'utf8');
    expect(html).toContain('FLICK CHAT');
    expect(html).toContain('https://flick-chat.ethiodeploy.app');
    expect(html).toContain('Retry Connection');
  });

  it('disables HTML caching in server.ts so live APK reloads pick up deployments immediately', () => {
    const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    expect(serverSrc).toContain("res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')");
    expect(serverSrc).toContain("res.setHeader('Pragma', 'no-cache')");
  });

  it('configures Android APK workflows to purge previous APKs and output a single Flick-chat.apk', () => {
    const debugWf = fs.readFileSync(
      path.join(process.cwd(), '.github/workflows/android-debug.yml'),
      'utf8'
    );
    const releaseWf = fs.readFileSync(
      path.join(process.cwd(), '.github/workflows/android-release.yml'),
      'utf8'
    );

    for (const wf of [debugWf, releaseWf]) {
      expect(wf).toContain('Clean Stale APK Outputs');
      expect(wf).toContain('Delete Previous APK Artifacts');
      expect(wf).toContain('REMAINING_APKS');
      expect(wf).toContain('rm -rf dist/assets/aistudio');
      expect(wf).toContain('zipalign');
      expect(wf).toContain('apksigner');
      expect(wf).toContain('testOnly');
    }

    const gradle = fs.readFileSync(path.join(process.cwd(), 'android/app/build.gradle'), 'utf8');
    expect(gradle).toContain('signingConfig signingConfigs.debug');
    expect(gradle).toContain('enableV1Signing true');
    expect(gradle).toContain('enableV2Signing true');
    expect(gradle).toContain('enableV3Signing true');
  });
});
