# FLICK CHAT (`flick • Chat`) — Setup, Firebase Auth, Supabase Bridge, Android APK & Deployment Guide

## 1. Architecture Overview
- **Authentication & Identity**: **Firebase Authentication** (`flick-chat-ec260`) handles Email/Password registration, Email/Password login, Google Sign-In, Password Reset, Session Persistence, and Logout.
- **Trusted Backend Bridge (`server.ts`)**: Verifies Firebase ID tokens cryptographically (`firebase-admin` or Google's Firebase JWKS), links/creates the user's `profiles` row in Supabase by `firebase_uid` (or verified email for non-destructive migration of existing accounts), and mints short-lived HS256 Supabase RLS JWTs held strictly in client memory.
- **Database, Realtime & Storage**: **Supabase PostgreSQL**, **Supabase Realtime**, and **Supabase Storage** remain authoritative for profiles, friendships, personal chats, groups, voice rooms, discover feeds, and notifications under Row Level Security (`auth.uid()`).

---

## 2. Environment Variables
Create a local `.env` file (never commit `.env` and never expose server secrets with `VITE_` or in Android code):

```env
# Public browser variables
VITE_SUPABASE_URL="https://YOUR_PROJECT_REF.supabase.co"
VITE_SUPABASE_ANON_KEY="YOUR_SUPABASE_ANON_KEY"

# Server-only secrets (NEVER prefix with VITE_)
SUPABASE_URL="https://YOUR_PROJECT_REF.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="YOUR_SUPABASE_SERVICE_ROLE_KEY"
SUPABASE_JWT_SECRET="YOUR_SUPABASE_JWT_SECRET"
FIREBASE_PROJECT_ID="flick-chat-ec260"
# Optional single-line JSON for Firebase Admin revocation checks & server-side user deletion
FIREBASE_SERVICE_ACCOUNT_JSON=""
```

Where to find Supabase values:
- `VITE_SUPABASE_URL` / `SUPABASE_URL`: Supabase Dashboard -> **Project Settings -> Data API / API -> Project URL**
- `VITE_SUPABASE_ANON_KEY`: Supabase Dashboard -> **Project Settings -> API -> anon public**
- `SUPABASE_SERVICE_ROLE_KEY`: Supabase Dashboard -> **Project Settings -> API -> service_role** (server-only)
- `SUPABASE_JWT_SECRET`: Supabase Dashboard -> **Project Settings -> API -> JWT Settings -> JWT Secret** (server-only)

---

## 3. Supabase Database Migrations (Non-Destructive)
1. If setting up a **new** database, run:
   - `supabase/migrations/001_flick_chat_schema.sql`
   - `supabase/migrations/002_firebase_auth_bridge.sql`
2. If migrating an **existing** FLICK CHAT database:
   - Run **only** `supabase/migrations/002_firebase_auth_bridge.sql` in Supabase **SQL Editor**.
   - This preserves all existing `profiles`, `friendships`, `conversations`, `messages`, `notifications`, and Storage files, adds `firebase_uid` + `email` columns, and backfills `email` so returning users link automatically on first Firebase sign-in.

---

## 4. Firebase Console Configuration (`flick-chat-ec260`)
1. Open [Firebase Console](https://console.firebase.google.com/) -> project **`flick-chat-ec260`**.
2. Go to **Authentication -> Sign-in method**:
   - Enable **Email/Password**.
   - Enable **Google** (set your support email and save).
3. Go to **Authentication -> Settings -> Authorized domains**:
   - Add your local/preview/production domains (e.g., `localhost`, your AI Studio preview hostname, and your production website domain).
4. Optional (for Google OAuth consent branding):
   - Verify your OAuth consent screen in Google Cloud Console for project `flick-chat-ec260`.

---

## 5. Full-Stack Website Deployment
FLICK CHAT runs with Express (`server.ts`) serving both `/api/*` auth bridge routes and the Vite SPA (`dist/`).

```bash
npm install
npm run lint
npm test
npm run build
NODE_ENV=production npm start
```

Deploy to any Node.js host (Cloud Run, Render, Railway, Fly.io, VPS) with the environment variables from Section 2 configured.

---

## 6. Android APK Build Instructions (Capacitor)
Native Android files live under `/android/` and Capacitor config lives in `capacitor.config.ts`.

### Prerequisites
- **Node.js 24+** (required by `@capacitor/cli` v9)
- **Java JDK 17** and **Android SDK** (Android Studio recommended)

### Build Steps
```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
```

### GitHub Actions Android APK Build Variables (Public Frontend Only)
In your GitHub repository **Settings → Secrets and variables → Actions** (Secrets or Variables), configure ONLY these public frontend `VITE_*` variables required by `npm run build` for the APK:
- `VITE_SUPABASE_URL` (required)
- `VITE_SUPABASE_ANON_KEY` (required)
- `VITE_API_BASE_URL` (required for Android APK: your production EthioDeploy backend URL, e.g. `https://your-app.ethiodeploy.com` — never an `ais-dev-*.run.app` URL)
- `VITE_GOOGLE_WEB_CLIENT_ID` (required for native in-app Google Sign-In via Android Credential Manager: your Firebase project's OAuth 2.0 Web Client ID `*.apps.googleusercontent.com`)
- Optional Firebase public web overrides (defaults already load from `firebase-applet-config.json`): `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_MEASUREMENT_ID`

**Never** add server-only secrets (`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`) to GitHub Actions Android APK build steps or prefix them with `VITE_`—keep those strictly on your EthioDeploy Node.js backend.

For native Android Google Sign-In (`FlickGoogleAuthPlugin`) to work in the APK without Chrome redirect loops:
1. Ensure database migration `supabase/migrations/010_profile_dob_and_auth_upgrade.sql` has been applied in Supabase SQL Editor.
2. In Firebase Console (`flick-chat-ec260`) -> Project Settings -> Your Android App (`com.flickchat.app`), add BOTH your signing **SHA-1** and **SHA-256** fingerprints.
3. Set `VITE_GOOGLE_WEB_CLIENT_ID` in GitHub Actions Secrets/Variables (and/or place `google-services.json` in `android/app/google-services.json`).

