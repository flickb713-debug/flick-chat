import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export const EXPECTED_ANDROID_PACKAGE = 'com.flickchat.app';

export interface ClientIntegrityResult {
  clientType: 'web' | 'android-release' | 'android-debug' | 'unknown';
  packageName: string | null;
  versionName: string | null;
  versionCode: number | null;
  buildId: string | null;
  certSha256: string | null;
  verified: boolean;
  reason: string | null;
}

function normalizeSha256(raw: string | undefined | null): string {
  return String(raw || '')
    .trim()
    .replace(/:/g, '')
    .toUpperCase();
}

function safeTimingEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

export function evaluateClientIntegrity(req: Request): ClientIntegrityResult {
  const pkgHeader = String(req.headers['x-flick-package'] || '').trim();
  const versionName = String(req.headers['x-flick-version-name'] || '').trim().slice(0, 32) || null;
  const rawCode = String(req.headers['x-flick-version-code'] || '').trim();
  const parsedCode = rawCode ? Number.parseInt(rawCode, 10) : NaN;
  const versionCode = Number.isFinite(parsedCode) && parsedCode > 0 ? parsedCode : null;
  const buildId = String(req.headers['x-flick-build-id'] || '').trim().slice(0, 64) || null;
  const rawCert = normalizeSha256(String(req.headers['x-flick-cert-sha256'] || ''));
  const isDebug = String(req.headers['x-flick-debug'] || '').toLowerCase() === 'true';

  if (!pkgHeader) {
    return {
      clientType: 'web',
      packageName: null,
      versionName,
      versionCode,
      buildId,
      certSha256: null,
      verified: true,
      reason: null,
    };
  }

  if (pkgHeader !== EXPECTED_ANDROID_PACKAGE) {
    return {
      clientType: 'unknown',
      packageName: pkgHeader.slice(0, 64),
      versionName,
      versionCode,
      buildId,
      certSha256: rawCert || null,
      verified: false,
      reason: 'PACKAGE_MISMATCH',
    };
  }

  if (isDebug) {
    return {
      clientType: 'android-debug',
      packageName: pkgHeader,
      versionName,
      versionCode,
      buildId,
      certSha256: rawCert || null,
      verified: true,
      reason: null,
    };
  }

  const allowedCertsEnv = String(process.env.ALLOWED_APK_CERT_SHA256 || '').trim();
  if (allowedCertsEnv) {
    const allowed = allowedCertsEnv
      .split(',')
      .map((s) => normalizeSha256(s))
      .filter((s) => /^[A-F0-9]{64}$/.test(s));
    if (allowed.length > 0) {
      const matched = rawCert && allowed.some((expected) => safeTimingEqualHex(rawCert, expected));
      if (!matched) {
        return {
          clientType: 'android-release',
          packageName: pkgHeader,
          versionName,
          versionCode,
          buildId,
          certSha256: rawCert || null,
          verified: false,
          reason: 'SIGNATURE_MISMATCH',
        };
      }
    }
  }

  return {
    clientType: 'android-release',
    packageName: pkgHeader,
    versionName,
    versionCode,
    buildId,
    certSha256: rawCert || null,
    verified: true,
    reason: null,
  };
}

/**
 * Verifies Android package & release signing certificate headers when sent by the APK.
 * Enforces strict rejection only when ENFORCE_APK_INTEGRITY=true AND ALLOWED_APK_CERT_SHA256 is set,
 * or on obvious package-name tampering. Never blocks web browsers or debug builds.
 */
export function apkIntegrityMiddleware(req: Request, res: Response, next: NextFunction): void {
  const result = evaluateClientIntegrity(req);
  (req as Request & { clientIntegrity?: ClientIntegrityResult }).clientIntegrity = result;

  if (!result.verified) {
    const enforce = String(process.env.ENFORCE_APK_INTEGRITY || '').toLowerCase() === 'true';
    if (result.reason === 'PACKAGE_MISMATCH' || enforce) {
      res.status(403).json({
        error: 'Client integrity verification failed. Please install the official FLICK CHAT APK.',
        code: result.reason || 'INTEGRITY_FAILED',
      });
      return;
    }
  }
  next();
}
