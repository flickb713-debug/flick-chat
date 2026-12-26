import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { Router } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isBlockedPair, sendPushToUser } from './pushService.ts';

export interface CallsAuthenticatedRequest extends Request {
  firebaseUser?: {
    uid: string;
    email: string | null;
    emailVerified: boolean;
    name: string | null;
    picture: string | null;
    role?: string | null;
  };
}

export interface CallsRouterDeps {
  authMiddleware: (req: Request, res: Response, next: NextFunction) => void | Promise<void>;
  resolveSupabaseAdmin: () => SupabaseClient | null;
  hasFirebaseAdminCredential?: () => boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RING_TTL_MS = 45_000;

function isMissingCallSessionsTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const msg = String(err.message ?? '').toLowerCase();
  return err.code === '42P01' || err.code === 'PGRST205' || msg.includes('call_sessions');
}

async function resolveCallerProfile(
  req: CallsAuthenticatedRequest,
  supabase: SupabaseClient
): Promise<{
  id: string;
  display_name: string;
  username: string | null;
  avatar_url: string | null;
} | null> {
  const uid = req.firebaseUser?.uid;
  if (!uid) return null;
  const { data } = await supabase
    .from('profiles')
    .select('id, display_name, username, avatar_url')
    .eq('firebase_uid', uid)
    .maybeSingle();
  return data ?? null;
}

async function writeCallHistoryBoth(
  supabase: SupabaseClient,
  params: {
    callId: string;
    callerId: string;
    calleeId: string;
    callType: 'voice' | 'video';
    callerStatus: 'completed' | 'missed' | 'declined' | 'cancelled';
    calleeStatus: 'completed' | 'missed' | 'declined' | 'cancelled';
    durationSeconds: number;
    startedAt: string;
    endedAt: string;
  }
): Promise<void> {
  try {
    const [{ data: callerProf }, { data: calleeProf }] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, display_name, avatar_url')
        .eq('id', params.callerId)
        .maybeSingle(),
      supabase
        .from('profiles')
        .select('id, display_name, avatar_url')
        .eq('id', params.calleeId)
        .maybeSingle(),
    ]);

    await supabase.from('call_history').insert([
      {
        user_id: params.callerId,
        peer_id: params.calleeId,
        peer_name: calleeProf?.display_name || 'Unknown User',
        peer_avatar_url: calleeProf?.avatar_url ?? null,
        call_type: params.callType,
        direction: 'outgoing',
        status: params.callerStatus,
        duration_seconds: params.durationSeconds,
        started_at: params.startedAt,
        ended_at: params.endedAt,
      },
      {
        user_id: params.calleeId,
        peer_id: params.callerId,
        peer_name: callerProf?.display_name || 'Unknown User',
        peer_avatar_url: callerProf?.avatar_url ?? null,
        call_type: params.callType,
        direction: 'incoming',
        status: params.calleeStatus,
        duration_seconds: params.durationSeconds,
        started_at: params.startedAt,
        ended_at: params.endedAt,
      },
    ]);
  } catch {
    // Non-fatal if call_history migration hasn't been applied in a custom test env
  }
}

export function createCallsRouter(deps: CallsRouterDeps): Router {
  const router = Router();

  // 1. Create / Initiate Call (validates block/auth, creates call_sessions row, dispatches FCM wake push)
  router.post('/create', deps.authMiddleware, async (req: CallsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const calleeId = typeof body.calleeId === 'string' ? body.calleeId.trim() : '';
    const conversationId =
      typeof body.conversationId === 'string' && UUID_RE.test(body.conversationId.trim())
        ? body.conversationId.trim()
        : null;
    const callType = body.callType === 'video' ? 'video' : body.callType === 'voice' ? 'voice' : null;
    const requestedCallId =
      typeof body.callId === 'string' && UUID_RE.test(body.callId.trim())
        ? body.callId.trim()
        : crypto.randomUUID();

    if (!UUID_RE.test(calleeId)) {
      res.status(400).json({ error: 'Valid calleeId is required.' });
      return;
    }
    if (!callType) {
      res.status(400).json({ error: 'callType must be voice or video.' });
      return;
    }
    if (calleeId === caller.id) {
      res.status(400).json({ error: 'Cannot call yourself.' });
      return;
    }

    try {
      const { data: callee } = await supabase
        .from('profiles')
        .select('id, display_name, username, avatar_url, status, push_token')
        .eq('id', calleeId)
        .maybeSingle();

      if (!callee) {
        res.status(404).json({ error: 'Recipient not found.' });
        return;
      }

      const blocked = await isBlockedPair(supabase, caller.id, calleeId);
      if (blocked) {
        res.status(403).json({ error: 'Cannot call this user because messaging is blocked.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const staleCutoff = new Date(Date.now() - RING_TTL_MS).toISOString();

      // Clean up expired ringing sessions and check for busy conflict
      const { data: activeCalleeCalls, error: busyCheckErr } = await supabase
        .from('call_sessions')
        .select('id, caller_id, callee_id, status, created_at')
        .or(`callee_id.eq.${calleeId},caller_id.eq.${calleeId}`)
        .in('status', ['ringing', 'accepted'])
        .gte('created_at', staleCutoff)
        .limit(3);

      let persistenceAvailable = true;
      let callRow: Record<string, any> | null = null;

      if (busyCheckErr && isMissingCallSessionsTableError(busyCheckErr)) {
        persistenceAvailable = false;
      } else if (!busyCheckErr && Array.isArray(activeCalleeCalls)) {
        const conflicting = activeCalleeCalls.find((c) => c.id !== requestedCallId);
        if (conflicting) {
          res.status(409).json({
            error: `${callee.display_name || 'User'} is already on another call.`,
            busy: true,
          });
          return;
        }
      }

      if (persistenceAvailable) {
        const { data: inserted, error: insertErr } = await supabase
          .from('call_sessions')
          .insert({
            id: requestedCallId,
            caller_id: caller.id,
            callee_id: calleeId,
            conversation_id: conversationId,
            call_type: callType,
            status: 'ringing',
            created_at: nowIso,
            metadata: {
              caller_name: caller.display_name,
              caller_avatar_url: caller.avatar_url,
            },
          })
          .select('*')
          .single();

        if (insertErr && isMissingCallSessionsTableError(insertErr)) {
          persistenceAvailable = false;
        } else if (insertErr) {
          throw insertErr;
        } else {
          callRow = inserted as Record<string, any>;
        }
      }

      if (!callRow) {
        callRow = {
          id: requestedCallId,
          caller_id: caller.id,
          callee_id: calleeId,
          conversation_id: conversationId,
          call_type: callType,
          status: 'ringing',
          created_at: nowIso,
        };
      }

      // Always send FCM push for background/terminated Android devices
      const pushRes = await sendPushToUser(
        supabase,
        {
          recipientId: calleeId,
          actorId: caller.id,
          category: 'incoming_call',
          title: `Incoming ${callType === 'video' ? 'video' : 'voice'} call`,
          body: `${caller.display_name || 'Someone'} is calling you on FLICK CHAT`,
          channelId: 'flick_calls_incoming',
          tag: `call:${requestedCallId}`,
          data: {
            type: 'incoming_call',
            callId: requestedCallId,
            callerId: caller.id,
            callerName: caller.display_name || 'Player',
            callerAvatarUrl: caller.avatar_url || '',
            callType,
            conversationId: conversationId || '',
            createdAt: nowIso,
          },
        },
        { hasFirebaseAdminCredential: deps.hasFirebaseAdminCredential?.() }
      );

      res.status(201).json({
        call: callRow,
        callee: {
          id: callee.id,
          display_name: callee.display_name,
          avatar_url: callee.avatar_url,
        },
        persistenceAvailable,
        push: pushRes,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to initiate call.',
      });
    }
  });

  // 2. Recover Pending Incoming Calls (used when Android wakes from background/cold launch or notification tap)
  router.get('/pending', deps.authMiddleware, async (req: CallsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    try {
      const cutoff = new Date(Date.now() - RING_TTL_MS).toISOString();
      const { data: rows, error } = await supabase
        .from('call_sessions')
        .select('*')
        .eq('callee_id', caller.id)
        .eq('status', 'ringing')
        .gte('created_at', cutoff)
        .order('created_at', { ascending: false })
        .limit(5);

      if (error && isMissingCallSessionsTableError(error)) {
        res.json({ calls: [], persistenceAvailable: false });
        return;
      }
      if (error) throw error;

      const list = (rows ?? []) as Array<Record<string, any>>;
      const callerIds = Array.from(new Set(list.map((c) => String(c.caller_id)).filter(Boolean)));
      const callerMap = new Map<string, Record<string, any>>();
      if (callerIds.length > 0) {
        const { data: profiles } = await supabase
          .from('profiles')
          .select('id, display_name, username, avatar_url')
          .in('id', callerIds);
        for (const p of (profiles ?? []) as Array<Record<string, any>>) {
          callerMap.set(String(p.id), p);
        }
      }

      res.json({
        calls: list.map((c) => ({
          ...c,
          caller: callerMap.get(String(c.caller_id)) ?? null,
        })),
        persistenceAvailable: true,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to check pending calls.',
      });
    }
  });

  // 3. Get Single Call Status (callee/caller only)
  router.get('/:callId', deps.authMiddleware, async (req: CallsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const callId = typeof req.params.callId === 'string' ? req.params.callId.trim() : '';
    if (!UUID_RE.test(callId)) {
      res.status(400).json({ error: 'Valid callId is required.' });
      return;
    }

    const { data: row, error } = await supabase
      .from('call_sessions')
      .select('*')
      .eq('id', callId)
      .maybeSingle();

    if (error && isMissingCallSessionsTableError(error)) {
      res.json({ call: null, persistenceAvailable: false });
      return;
    }
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    if (!row) {
      res.status(404).json({ error: 'Call session not found.' });
      return;
    }
    if (row.caller_id !== caller.id && row.callee_id !== caller.id) {
      res.status(403).json({ error: 'Forbidden: you are not a participant of this call.' });
      return;
    }

    res.json({ call: row, persistenceAvailable: true });
  });

  // 4. Callee Accepts Call
  router.post('/:callId/accept', deps.authMiddleware, async (req: CallsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const callId = typeof req.params.callId === 'string' ? req.params.callId.trim() : '';
    if (!UUID_RE.test(callId)) {
      res.status(400).json({ error: 'Valid callId is required.' });
      return;
    }

    const { data: row, error } = await supabase
      .from('call_sessions')
      .select('*')
      .eq('id', callId)
      .maybeSingle();

    if (error && isMissingCallSessionsTableError(error)) {
      res.json({ accepted: true, status: 'accepted', persistenceAvailable: false });
      return;
    }
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    if (!row) {
      res.status(404).json({ error: 'Call session not found.' });
      return;
    }
    if (row.callee_id !== caller.id) {
      res.status(403).json({ error: 'Only the call recipient can accept this call.' });
      return;
    }
    if (row.status !== 'ringing') {
      res.status(409).json({
        error: `This call is already ${row.status}.`,
        status: row.status,
      });
      return;
    }

    const answeredAt = new Date().toISOString();
    const { data: updated, error: updErr } = await supabase
      .from('call_sessions')
      .update({ status: 'accepted', answered_at: answeredAt })
      .eq('id', callId)
      .eq('status', 'ringing')
      .select('*')
      .single();

    if (updErr) {
      res.status(409).json({ error: 'Call could not be accepted because its state changed.' });
      return;
    }

    res.json({ accepted: true, call: updated });
  });

  // 5. Callee Declines Call
  router.post('/:callId/decline', deps.authMiddleware, async (req: CallsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const callId = typeof req.params.callId === 'string' ? req.params.callId.trim() : '';
    if (!UUID_RE.test(callId)) {
      res.status(400).json({ error: 'Valid callId is required.' });
      return;
    }

    const { data: row, error } = await supabase
      .from('call_sessions')
      .select('*')
      .eq('id', callId)
      .maybeSingle();

    if (error && isMissingCallSessionsTableError(error)) {
      res.json({ declined: true, persistenceAvailable: false });
      return;
    }
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    if (!row) {
      res.status(404).json({ error: 'Call session not found.' });
      return;
    }
    if (row.callee_id !== caller.id) {
      res.status(403).json({ error: 'Only the call recipient can decline this call.' });
      return;
    }

    const endedAt = new Date().toISOString();
    if (row.status === 'ringing') {
      await supabase
        .from('call_sessions')
        .update({ status: 'declined', ended_at: endedAt })
        .eq('id', callId);

      await writeCallHistoryBoth(supabase, {
        callId,
        callerId: String(row.caller_id),
        calleeId: String(row.callee_id),
        callType: row.call_type === 'video' ? 'video' : 'voice',
        callerStatus: 'declined',
        calleeStatus: 'declined',
        durationSeconds: 0,
        startedAt: String(row.created_at),
        endedAt,
      });
    }

    res.json({ declined: true, status: 'declined' });
  });

  // 6. Caller Cancels or Timeout Marks Missed
  router.post('/:callId/cancel', deps.authMiddleware, async (req: CallsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const callId = typeof req.params.callId === 'string' ? req.params.callId.trim() : '';
    if (!UUID_RE.test(callId)) {
      res.status(400).json({ error: 'Valid callId is required.' });
      return;
    }

    const reason = req.body?.reason === 'missed' ? 'missed' : 'cancelled';
    const { data: row, error } = await supabase
      .from('call_sessions')
      .select('*')
      .eq('id', callId)
      .maybeSingle();

    if (error && isMissingCallSessionsTableError(error)) {
      res.json({ cancelled: true, status: reason, persistenceAvailable: false });
      return;
    }
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    if (!row) {
      res.status(404).json({ error: 'Call session not found.' });
      return;
    }
    if (row.caller_id !== caller.id && row.callee_id !== caller.id) {
      res.status(403).json({ error: 'Forbidden: you are not a participant of this call.' });
      return;
    }

    const endedAt = new Date().toISOString();
    if (row.status === 'ringing') {
      await supabase
        .from('call_sessions')
        .update({ status: reason, ended_at: endedAt })
        .eq('id', callId);

      await writeCallHistoryBoth(supabase, {
        callId,
        callerId: String(row.caller_id),
        calleeId: String(row.callee_id),
        callType: row.call_type === 'video' ? 'video' : 'voice',
        callerStatus: reason === 'missed' ? 'missed' : 'cancelled',
        calleeStatus: 'missed',
        durationSeconds: 0,
        startedAt: String(row.created_at),
        endedAt,
      });
    }

    res.json({ cancelled: true, status: reason });
  });

  // 7. End Active Call
  router.post('/:callId/end', deps.authMiddleware, async (req: CallsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const callId = typeof req.params.callId === 'string' ? req.params.callId.trim() : '';
    if (!UUID_RE.test(callId)) {
      res.status(400).json({ error: 'Valid callId is required.' });
      return;
    }

    const { data: row, error } = await supabase
      .from('call_sessions')
      .select('*')
      .eq('id', callId)
      .maybeSingle();

    if (error && isMissingCallSessionsTableError(error)) {
      res.json({ ended: true, persistenceAvailable: false });
      return;
    }
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    if (!row) {
      res.status(404).json({ error: 'Call session not found.' });
      return;
    }
    if (row.caller_id !== caller.id && row.callee_id !== caller.id) {
      res.status(403).json({ error: 'Forbidden: you are not a participant of this call.' });
      return;
    }

    const endedAt = new Date().toISOString();
    const answeredMs = row.answered_at ? new Date(String(row.answered_at)).getTime() : 0;
    const durationSeconds =
      answeredMs > 0
        ? Math.max(0, Math.round((new Date(endedAt).getTime() - answeredMs) / 1000))
        : 0;

    if (row.status === 'accepted' || row.status === 'ringing') {
      const nextStatus = row.status === 'ringing' ? 'cancelled' : 'ended';
      await supabase
        .from('call_sessions')
        .update({ status: nextStatus, ended_at: endedAt })
        .eq('id', callId);

      await writeCallHistoryBoth(supabase, {
        callId,
        callerId: String(row.caller_id),
        calleeId: String(row.callee_id),
        callType: row.call_type === 'video' ? 'video' : 'voice',
        callerStatus: nextStatus === 'ended' ? 'completed' : 'cancelled',
        calleeStatus: nextStatus === 'ended' ? 'completed' : 'missed',
        durationSeconds,
        startedAt: String(row.answered_at || row.created_at),
        endedAt,
      });
    }

    res.json({ ended: true, durationSeconds });
  });

  return router;
}
