import 'dotenv/config';
import {
  backfillFirebaseAuthenticatedRoleClaims,
  ensureFirebaseAdmin,
} from '../server.ts';

async function main() {
  const adminState = ensureFirebaseAdmin();
  if (!adminState.hasCredential) {
    console.error(
      '[FLICK Auth Backfill] Cannot inspect or update existing Firebase users:',
      adminState.error || 'FIREBASE_SERVICE_ACCOUNT_JSON is missing.'
    );
    console.error(
      'Set FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) in backend Secrets / .env and re-run.'
    );
    process.exit(1);
  }

  const summary = await backfillFirebaseAuthenticatedRoleClaims();
  console.log('[FLICK Auth Backfill] Completed Firebase custom claim role="authenticated" backfill:', summary);
}

main().catch((err) => {
  console.error(
    '[FLICK Auth Backfill] Failed:',
    err instanceof Error ? err.message : 'unknown error'
  );
  process.exit(1);
});
