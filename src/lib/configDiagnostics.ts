import { getApiBaseUrl, isNativeApp } from './apiConfig';
import { firebaseConfig, isFirebaseConfigured } from './firebase';
import {
  hasValidSupabaseAnonKey,
  hasValidSupabaseUrl,
  isSupabaseConfigured,
} from './supabase';

export interface StartupConfigDiagnostics {
  firebaseConfigured: boolean;
  supabaseConfigured: boolean;
  nativePlatform: boolean;
  apiBaseConfigured: boolean;
  missingPublicEnvVars: string[];
  missingNativeEnvVars: string[];
}

export function getStartupConfigDiagnostics(): StartupConfigDiagnostics {
  const missingPublicEnvVars: string[] = [];
  const missingNativeEnvVars: string[] = [];

  if (!hasValidSupabaseUrl()) {
    missingPublicEnvVars.push('VITE_SUPABASE_URL');
  }
  if (!hasValidSupabaseAnonKey()) {
    missingPublicEnvVars.push('VITE_SUPABASE_ANON_KEY');
  }

  if (!firebaseConfig.apiKey?.trim()) {
    missingPublicEnvVars.push('VITE_FIREBASE_API_KEY');
  }
  if (!firebaseConfig.authDomain?.trim()) {
    missingPublicEnvVars.push('VITE_FIREBASE_AUTH_DOMAIN');
  }
  if (!firebaseConfig.projectId?.trim()) {
    missingPublicEnvVars.push('VITE_FIREBASE_PROJECT_ID');
  }

  const nativePlatform = isNativeApp();
  const apiBaseConfigured = !nativePlatform || Boolean(getApiBaseUrl());
  if (nativePlatform && !apiBaseConfigured) {
    missingNativeEnvVars.push('VITE_API_BASE_URL');
  }

  return {
    firebaseConfigured: isFirebaseConfigured,
    supabaseConfigured: isSupabaseConfigured,
    nativePlatform,
    apiBaseConfigured,
    missingPublicEnvVars,
    missingNativeEnvVars,
  };
}

let hasLoggedStartupDiagnostics = false;

export function logSafeStartupConfigDiagnostics(force = false): StartupConfigDiagnostics {
  const diag = getStartupConfigDiagnostics();
  if (!hasLoggedStartupDiagnostics || force) {
    hasLoggedStartupDiagnostics = true;
    // Strictly logs booleans and missing variable NAMES only — never logs keys, URLs, or secrets
    const logFn =
      diag.firebaseConfigured && diag.supabaseConfigured && diag.apiBaseConfigured
        ? console.info
        : console.warn;
    logFn('[FLICK Config]', {
      firebaseConfigured: diag.firebaseConfigured,
      supabaseConfigured: diag.supabaseConfigured,
      nativePlatform: diag.nativePlatform,
      apiBaseConfigured: diag.apiBaseConfigured,
      missingPublicEnvVars: diag.missingPublicEnvVars,
      missingNativeEnvVars: diag.missingNativeEnvVars,
    });
  }
  return diag;
}
