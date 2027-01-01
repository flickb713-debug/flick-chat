import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getDefaultOfficialBoardConfig,
  normalizeOfficialBoardConfig,
  type OfficialBoardConfig,
  type OfficialBoardState,
} from '../src/lib/officialBoard.ts';

let inMemoryBoardState: OfficialBoardState | null = null;

const ALLOWED_IMAGE_MIME_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

function matchesImageMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 12) return false;
  if (mime === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === 'image/png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mime === 'image/gif') {
    const hdr = buf.subarray(0, 6).toString('ascii');
    return hdr === 'GIF87a' || hdr === 'GIF89a';
  }
  if (mime === 'image/webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

export function resetOfficialBoardInMemoryState(): void {
  inMemoryBoardState = null;
}

function normalizeBoardState(raw: unknown): OfficialBoardState {
  if (!raw || typeof raw !== 'object') {
    return {
      config: getDefaultOfficialBoardConfig(),
      previousConfig: null,
    };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.config && typeof obj.config === 'object') {
    return {
      config: normalizeOfficialBoardConfig(obj.config),
      previousConfig:
        obj.previousConfig && typeof obj.previousConfig === 'object'
          ? normalizeOfficialBoardConfig(obj.previousConfig)
          : null,
    };
  }
  return {
    config: normalizeOfficialBoardConfig(raw),
    previousConfig: null,
  };
}

export async function loadOfficialBoardState(
  supabase: SupabaseClient | null
): Promise<OfficialBoardState> {
  if (!supabase) {
    return (
      inMemoryBoardState ?? {
        config: getDefaultOfficialBoardConfig(),
        previousConfig: null,
      }
    );
  }

  try {
    const { data, error } = await supabase
      .from('app_config')
      .select('feature_flags')
      .eq('id', 'global')
      .maybeSingle();

    if (!error && data && typeof data.feature_flags === 'object' && data.feature_flags) {
      const ff = data.feature_flags as Record<string, unknown>;
      if (ff.officialBoard) {
        const normalized = normalizeBoardState(ff.officialBoard);
        inMemoryBoardState = normalized;
        return normalized;
      }
    }
  } catch {
    // Fall through to in-memory state
  }

  return (
    inMemoryBoardState ?? {
      config: getDefaultOfficialBoardConfig(),
      previousConfig: null,
    }
  );
}

export async function saveOfficialBoardState(
  supabase: SupabaseClient | null,
  nextState: OfficialBoardState
): Promise<{ savedToDb: boolean; state: OfficialBoardState }> {
  const normalized: OfficialBoardState = {
    config: normalizeOfficialBoardConfig(nextState.config),
    previousConfig: nextState.previousConfig
      ? normalizeOfficialBoardConfig(nextState.previousConfig)
      : null,
  };
  inMemoryBoardState = normalized;

  if (!supabase) {
    return { savedToDb: false, state: normalized };
  }

  const nowIso = new Date().toISOString();
  const existingRes = await supabase
    .from('app_config')
    .select('feature_flags')
    .eq('id', 'global')
    .maybeSingle();

  if (existingRes.error) {
    throw new Error(existingRes.error.message || 'Failed to read app configuration.');
  }

  const currentFlags =
    existingRes.data?.feature_flags && typeof existingRes.data.feature_flags === 'object'
      ? { ...(existingRes.data.feature_flags as Record<string, unknown>) }
      : {};

  const nextFlags = {
    ...currentFlags,
    officialBoard: normalized,
  };

  if (existingRes.data) {
    const { error } = await supabase
      .from('app_config')
      .update({
        feature_flags: nextFlags,
        updated_at: nowIso,
      })
      .eq('id', 'global');
    if (error) {
      throw new Error(error.message || 'Failed to save Official Board configuration.');
    }
  } else {
    const { error } = await supabase.from('app_config').upsert(
      {
        id: 'global',
        feature_flags: nextFlags,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
    if (error) {
      throw new Error(error.message || 'Failed to initialize Official Board configuration.');
    }
  }

  return { savedToDb: true, state: normalized };
}

export interface OfficialBoardPublicDeps {
  resolveSupabaseAdmin: () => SupabaseClient | null;
  authMiddleware?: (req: Request, res: Response, next: NextFunction) => Promise<void> | void;
}

export function createOfficialBoardPublicRouter(deps: OfficialBoardPublicDeps): Router {
  const router = express.Router();

  router.get('/', async (req: Request, res: Response) => {
    try {
      const supabase = deps.resolveSupabaseAdmin();
      const state = await loadOfficialBoardState(supabase);
      const { config } = state;

      if (config.status !== 'published' || config.visibility === 'hidden') {
        res.json({ config: null });
        return;
      }

      if (config.visibility === 'members') {
        const authHeader = req.headers.authorization;
        const hasBearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ');
        if (!hasBearer) {
          res.json({ config: null });
          return;
        }
        if (deps.authMiddleware) {
          const verified = await new Promise<boolean>((resolve) => {
            const fakeRes = {
              status: () => fakeRes,
              json: () => {
                resolve(false);
                return fakeRes;
              },
            } as unknown as Response;
            Promise.resolve(deps.authMiddleware!(req, fakeRes, () => resolve(true))).catch(() =>
              resolve(false)
            );
          });
          if (!verified) {
            res.json({ config: null });
            return;
          }
        }
      }

      res.json({ config });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load Official Board.',
      });
    }
  });

  return router;
}

interface OwnerBoardAuthUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
}

interface OwnerBoardRequest extends Request {
  firebaseUser?: OwnerBoardAuthUser;
  ownerAccess?: any;
}

export interface OfficialBoardOwnerDeps {
  resolveSupabaseAdmin: () => SupabaseClient | null;
  requireAccess: (
    requiredPermission?: string,
    ownerOnly?: boolean
  ) => (req: any, res: Response, next: NextFunction) => Promise<void> | void;
  writeAuditLog: (
    supabase: SupabaseClient | null,
    access: any,
    fbUser: OwnerBoardAuthUser,
    payload: {
      action: string;
      targetType: string;
      targetId?: string | null;
      metadata?: Record<string, unknown>;
    }
  ) => Promise<void>;
}

function mergeBoardPatch(
  current: OfficialBoardConfig,
  body: Record<string, unknown>
): OfficialBoardConfig {
  const merged = {
    ...current,
    ...(body.boardName !== undefined ? { boardName: body.boardName } : {}),
    ...(body.boardLogoUrl !== undefined ? { boardLogoUrl: body.boardLogoUrl } : {}),
    ...(body.boardBannerUrl !== undefined ? { boardBannerUrl: body.boardBannerUrl } : {}),
    ...(body.boardDescription !== undefined ? { boardDescription: body.boardDescription } : {}),
    ...(body.boardProfileImageUrl !== undefined
      ? { boardProfileImageUrl: body.boardProfileImageUrl }
      : {}),
    ...(body.boardBackground !== undefined ? { boardBackground: body.boardBackground } : {}),
    ...(body.boardTheme !== undefined ? { boardTheme: body.boardTheme } : {}),
    ...(body.boardTextColor !== undefined ? { boardTextColor: body.boardTextColor } : {}),
    ...(body.boardMutedTextColor !== undefined
      ? { boardMutedTextColor: body.boardMutedTextColor }
      : {}),
    ...(body.announcements !== undefined ? { announcements: body.announcements } : {}),
    ...(body.visibility !== undefined ? { visibility: body.visibility } : {}),
    ...(body.layout !== undefined ? { layout: body.layout } : {}),
    updatedAt: new Date().toISOString(),
  };

  return normalizeOfficialBoardConfig(merged);
}

export function attachOfficialBoardOwnerRoutes(
  router: Router,
  deps: OfficialBoardOwnerDeps
): void {
  const ownerOnlyGuard = deps.requireAccess('owner_settings.manage', true);

  router.get('/official-board', ownerOnlyGuard, async (_req: OwnerBoardRequest, res: Response) => {
    try {
      const supabase = deps.resolveSupabaseAdmin();
      const state = await loadOfficialBoardState(supabase);
      res.json(state);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load Official Board settings.',
      });
    }
  });

  router.patch('/official-board', ownerOnlyGuard, async (req: OwnerBoardRequest, res: Response) => {
    try {
      const supabase = deps.resolveSupabaseAdmin();
      const currentState = await loadOfficialBoardState(supabase);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;

      const nextConfig = mergeBoardPatch(currentState.config, body);
      const { savedToDb, state } = await saveOfficialBoardState(supabase, {
        config: nextConfig,
        previousConfig: currentState.config,
      });

      if (req.firebaseUser) {
        await deps.writeAuditLog(supabase, req.ownerAccess, req.firebaseUser, {
          action: 'official_board.save',
          targetType: 'official_board',
          targetId: 'global',
          metadata: {
            boardName: state.config.boardName,
            layout: state.config.layout,
            theme: state.config.boardTheme,
            visibility: state.config.visibility,
            announcementsCount: state.config.announcements.length,
            savedToDb,
          },
        });
      }

      res.json({ ok: true, savedToDb, ...state });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save Official Board changes.',
      });
    }
  });

  router.post(
    '/official-board/publish',
    ownerOnlyGuard,
    async (req: OwnerBoardRequest, res: Response) => {
      try {
        const supabase = deps.resolveSupabaseAdmin();
        const currentState = await loadOfficialBoardState(supabase);
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const merged = mergeBoardPatch(currentState.config, body);
        const nowIso = new Date().toISOString();
        const publisher =
          req.firebaseUser?.name || req.firebaseUser?.email || req.firebaseUser?.uid || 'Owner';

        const nextConfig: OfficialBoardConfig = {
          ...merged,
          status: 'published',
          updatedAt: nowIso,
          publishedAt: nowIso,
          publishedBy: publisher,
        };

        const { savedToDb, state } = await saveOfficialBoardState(supabase, {
          config: nextConfig,
          previousConfig: currentState.config,
        });

        if (req.firebaseUser) {
          await deps.writeAuditLog(supabase, req.ownerAccess, req.firebaseUser, {
            action: 'official_board.publish',
            targetType: 'official_board',
            targetId: 'global',
            metadata: {
              boardName: state.config.boardName,
              visibility: state.config.visibility,
              savedToDb,
            },
          });
        }

        res.json({ ok: true, savedToDb, ...state });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to publish Official Board.',
        });
      }
    }
  );

  router.post(
    '/official-board/unpublish',
    ownerOnlyGuard,
    async (req: OwnerBoardRequest, res: Response) => {
      try {
        const supabase = deps.resolveSupabaseAdmin();
        const currentState = await loadOfficialBoardState(supabase);
        const nowIso = new Date().toISOString();

        const nextConfig: OfficialBoardConfig = {
          ...currentState.config,
          status: 'unpublished',
          updatedAt: nowIso,
        };

        const { savedToDb, state } = await saveOfficialBoardState(supabase, {
          config: nextConfig,
          previousConfig: currentState.config,
        });

        if (req.firebaseUser) {
          await deps.writeAuditLog(supabase, req.ownerAccess, req.firebaseUser, {
            action: 'official_board.unpublish',
            targetType: 'official_board',
            targetId: 'global',
            metadata: { savedToDb },
          });
        }

        res.json({ ok: true, savedToDb, ...state });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to unpublish Official Board.',
        });
      }
    }
  );

  router.post(
    '/official-board/restore',
    ownerOnlyGuard,
    async (req: OwnerBoardRequest, res: Response) => {
      try {
        const supabase = deps.resolveSupabaseAdmin();
        const currentState = await loadOfficialBoardState(supabase);
        if (!currentState.previousConfig) {
          res.status(409).json({ error: 'No previous Official Board settings are available to restore.' });
          return;
        }

        const restoredConfig: OfficialBoardConfig = {
          ...currentState.previousConfig,
          updatedAt: new Date().toISOString(),
        };

        const { savedToDb, state } = await saveOfficialBoardState(supabase, {
          config: restoredConfig,
          previousConfig: currentState.config,
        });

        if (req.firebaseUser) {
          await deps.writeAuditLog(supabase, req.ownerAccess, req.firebaseUser, {
            action: 'official_board.restore',
            targetType: 'official_board',
            targetId: 'global',
            metadata: { boardName: state.config.boardName, savedToDb },
          });
        }

        res.json({ ok: true, savedToDb, ...state });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to restore previous settings.',
        });
      }
    }
  );

  router.post(
    '/official-board/upload-image',
    ownerOnlyGuard,
    async (req: OwnerBoardRequest, res: Response) => {
      try {
        const supabase = deps.resolveSupabaseAdmin();
        if (!supabase) {
          res.status(503).json({ error: 'Storage service is unavailable.' });
          return;
        }

        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl.trim() : '';
        const kind =
          body.kind === 'logo' || body.kind === 'banner' || body.kind === 'profile'
            ? body.kind
            : 'banner';

        const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(
          dataUrl
        );
        if (!match) {
          res.status(400).json({
            error: 'Invalid image format. Allowed formats: PNG, JPG, WebP, or GIF.',
          });
          return;
        }

        const mime = match[1];
        const ext = ALLOWED_IMAGE_MIME_TYPES[mime];
        if (!ext) {
          res.status(400).json({ error: 'Unsupported image MIME type.' });
          return;
        }

        const buf = Buffer.from(match[2], 'base64');
        if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) {
          res.status(413).json({ error: 'Image must be smaller than 5 MB.' });
          return;
        }

        if (!matchesImageMagicBytes(buf, mime)) {
          res.status(400).json({ error: 'Uploaded file content does not match its image type.' });
          return;
        }

        const filePath = `official-board/${kind}-${Date.now()}-${crypto
          .randomBytes(6)
          .toString('hex')}.${ext}`;

        const candidateBuckets = kind === 'banner' ? ['banners', 'avatars'] : ['avatars', 'banners'];
        let uploadedUrl = '';
        let lastError = '';

        for (const bucket of candidateBuckets) {
          const uploadRes = await supabase.storage.from(bucket).upload(filePath, buf, {
            contentType: mime,
            upsert: true,
            cacheControl: '3600',
          });
          if (!uploadRes.error) {
            const pub = supabase.storage.from(bucket).getPublicUrl(filePath);
            if (pub?.data?.publicUrl) {
              uploadedUrl = pub.data.publicUrl;
              break;
            }
          } else {
            lastError = uploadRes.error.message || 'Storage upload failed.';
          }
        }

        if (!uploadedUrl) {
          res.status(502).json({
            error: lastError || 'Unable to store Official Board image.',
          });
          return;
        }

        if (req.firebaseUser) {
          await deps.writeAuditLog(supabase, req.ownerAccess, req.firebaseUser, {
            action: 'official_board.upload_image',
            targetType: 'official_board',
            targetId: kind,
            metadata: { mime, bytes: buf.length },
          });
        }

        res.json({ ok: true, url: uploadedUrl, kind });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to upload Official Board image.',
        });
      }
    }
  );
}
