import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { WifiOff } from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { BottomNav } from './components/BottomNav';
import { HomeWorkspace } from './components/HomeWorkspace';
import { LoadingSplash } from './components/LoadingSplash';
import {
  AddFriendModal,
  CreateGroupModal,
  DiscoverCreateModal,
  ForwardMessageModal,
  FriendProfileModal,
  GroupSettingsModal,
  JoinGroupModal,
  MediaLightboxModal,
} from './components/Modals';
import { NotificationsView } from './components/NotificationsView';
import { ProfileView, type SettingsSectionId } from './components/ProfileView';
import { onAuthStateChanged, onIdTokenChanged } from 'firebase/auth';
import { initializeCapacitorRuntime } from './lib/capacitorBridge';
import { logSafeStartupConfigDiagnostics } from './lib/configDiagnostics';
import { firebaseAuth } from './lib/firebase';
import {
  clearSupabaseBridgeToken,
  initializeSupabaseFromRuntime,
  isFirebaseIdTokenValid,
  isSupabaseConfigured,
  setSupabaseBridgeToken,
  supabase,
} from './lib/supabase';
import { joinGroupVoiceRoom, type VoiceRoomSession } from './lib/voiceRoom';
import * as api from './services/flickApi';
import type {
  AppNotification,
  CommunityAnnouncement,
  Conversation,
  Friendship,
  GamingEvent,
  GroupRole,
  MainTab,
  Message,
  MotionPreferences,
  Profile,
  TeamRecruitment,
  VoiceParticipant,
} from './types/flick';

const TAB_ORDER: Record<MainTab, number> = {
  home: 0,
  notification: 1,
  profile: 2,
};

function parseTabFromPath(pathname: string): MainTab {
  if (pathname.startsWith('/notifications')) return 'notification';
  if (pathname.startsWith('/profile') || pathname.startsWith('/account')) return 'profile';
  return 'home';
}

function pathForTab(tab: MainTab): string {
  if (tab === 'notification') return '/notifications';
  if (tab === 'profile') return '/profile';
  return '/home';
}

export default function App() {
  const [splashDone, setSplashDone] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [pendingAuthSuccess, setPendingAuthSuccess] = useState(false);
  const pendingAuthSuccessRef = useRef(false);
  const [redirectSuccessKind, setRedirectSuccessKind] = useState<'login' | 'signup' | null>(null);

  const [activeTab, setActiveTab] = useState<MainTab>(() =>
    parseTabFromPath(typeof window !== 'undefined' ? window.location.pathname : '/home')
  );
  const [tabDirection, setTabDirection] = useState<number>(1);

  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [publicGroups, setPublicGroups] = useState<Conversation[]>([]);
  const [recommendedPlayers, setRecommendedPlayers] = useState<Profile[]>([]);
  const [gamingEvents, setGamingEvents] = useState<GamingEvent[]>([]);
  const [teamRecruitments, setTeamRecruitments] = useState<TeamRecruitment[]>([]);
  const [communityAnnouncements, setCommunityAnnouncements] = useState<CommunityAnnouncement[]>([]);

  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [activeChannelByConv, setActiveChannelByConv] = useState<Record<string, string | null>>({});
  const activeChannelByConvRef = useRef<Record<string, string | null>>({});
  const [messagesByConv, setMessagesByConv] = useState<Record<string, Message[]>>({});
  const [hasMoreByConv, setHasMoreByConv] = useState<Record<string, boolean>>({});
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [typingUsersByConv, setTypingUsersByConv] = useState<Record<string, string[]>>({});
  const [voiceByConv, setVoiceByConv] = useState<Record<string, VoiceParticipant[]>>({});
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  // Voice Room Live Session
  const voiceSessionRef = useRef<VoiceRoomSession | null>(null);
  const [activeVoiceConvId, setActiveVoiceConvId] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isDeafened, setIsDeafened] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  // Modals
  const [addFriendOpen, setAddFriendOpen] = useState(false);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [joinGroupOpen, setJoinGroupOpen] = useState(false);
  const [discoverCreateKind, setDiscoverCreateKind] = useState<
    'event' | 'recruitment' | 'announcement' | null
  >(null);
  const [inspectedProfile, setInspectedProfile] = useState<Profile | null>(null);
  const [settingsGroupId, setSettingsGroupId] = useState<string | null>(null);
  const [forwardingMessage, setForwardingMessage] = useState<Message | null>(null);
  const [lightboxMedia, setLightboxMedia] = useState<{ url: string; alt: string } | null>(null);

  const [globalNotice, setGlobalNotice] = useState<string | null>(null);
  const [requestedSettingsSection, setRequestedSettingsSection] = useState<{
    section: SettingsSectionId;
    nonce: number;
  } | null>(null);

  useEffect(() => {
    activeChannelByConvRef.current = activeChannelByConv;
  }, [activeChannelByConv]);

  // Motion & Battery Preferences
  const [motionPrefs, setMotionPrefs] = useState<MotionPreferences>(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    try {
      const saved = localStorage.getItem('flick_motion_prefs');
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<MotionPreferences>;
        return {
          reducedMotion: parsed.reducedMotion ?? prefersReduced,
          redGlowBorders: parsed.redGlowBorders ?? true,
          soundEffects: parsed.soundEffects ?? true,
        };
      }
    } catch {
      // Ignore storage error
    }
    return {
      reducedMotion: prefersReduced,
      redGlowBorders: true,
      soundEffects: true,
    };
  });

  useEffect(() => {
    document.documentElement.classList.toggle('reduced-motion', motionPrefs.reducedMotion);
    document.documentElement.style.setProperty(
      '--red-glow-intensity',
      motionPrefs.redGlowBorders ? '1' : '0'
    );
    try {
      localStorage.setItem('flick_motion_prefs', JSON.stringify(motionPrefs));
    } catch {
      // Ignore storage error
    }
  }, [motionPrefs]);

  // Network Connectivity Listeners
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Exact 2-second Splash Screen on initial app launch
  useEffect(() => {
    const timer = window.setTimeout(() => setSplashDone(true), 2000);
    return () => window.clearTimeout(timer);
  }, []);

  // URL Routing
  const navigateToTab = useCallback(
    (nextTab: MainTab) => {
      if (nextTab === activeTab) return;
      setTabDirection(TAB_ORDER[nextTab] >= TAB_ORDER[activeTab] ? 1 : -1);
      setActiveTab(nextTab);
      const nextPath = pathForTab(nextTab);
      if (window.location.pathname !== nextPath) {
        window.history.pushState({ tab: nextTab }, '', nextPath);
      }
    },
    [activeTab]
  );

  useEffect(() => {
    document.title =
      activeTab === 'home'
        ? 'Home · flick • Chat'
        : activeTab === 'notification'
        ? 'Notifications · flick • Chat'
        : 'Profile · flick • Chat';
  }, [activeTab]);

  useEffect(() => {
    const onPopState = () => {
      setActiveTab(parseTabFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Capacitor Android Native Bridge (Back button, SplashScreen, Keyboard, StatusBar)
  useEffect(() => {
    let cleanup = () => {};
    void initializeCapacitorRuntime(() => {
      if (lightboxMedia) {
        setLightboxMedia(null);
        return true;
      }
      if (forwardingMessage) {
        setForwardingMessage(null);
        return true;
      }
      if (discoverCreateKind) {
        setDiscoverCreateKind(null);
        return true;
      }
      if (settingsGroupId) {
        setSettingsGroupId(null);
        return true;
      }
      if (inspectedProfile) {
        setInspectedProfile(null);
        return true;
      }
      if (addFriendOpen) {
        setAddFriendOpen(false);
        return true;
      }
      if (createGroupOpen) {
        setCreateGroupOpen(false);
        return true;
      }
      if (joinGroupOpen) {
        setJoinGroupOpen(false);
        return true;
      }
      if (activeTab === 'home' && activeConversationId) {
        setActiveConversationId(null);
        return true;
      }
      if (activeTab !== 'home') {
        navigateToTab('home');
        return true;
      }
      return false;
    }).then((fn) => {
      cleanup = fn;
    });
    return () => cleanup();
  }, [
    lightboxMedia,
    forwardingMessage,
    discoverCreateKind,
    settingsGroupId,
    inspectedProfile,
    addFriendOpen,
    createGroupOpen,
    joinGroupOpen,
    activeTab,
    activeConversationId,
    navigateToTab,
  ]);

  const conversationsRef = useRef<Conversation[]>([]);
  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  const resolveActiveChannelId = useCallback(
    (convId: string, convList?: Conversation[]): string | null => {
      const explicit = activeChannelByConvRef.current[convId];
      const list = convList ?? conversationsRef.current;
      const conv = list.find((c) => c.id === convId);
      if (!conv || conv.type !== 'group') return null;
      if (explicit && conv.channels?.some((ch) => ch.id === explicit)) return explicit;
      return (
        conv.channels?.find((ch) => ch.channel_type !== 'voice')?.id ??
        conv.channels?.[0]?.id ??
        null
      );
    },
    []
  );

  const loadWorkspaceData = useCallback(async (uid: string) => {
    const [myProf, friends, convRes, notifs, discover, discoverGroups] = await Promise.all([
      api.fetchMyProfile(uid),
      api.fetchFriendships(uid),
      api.fetchConversations(uid),
      api.fetchNotifications(uid),
      api.fetchDiscoverFeed(uid),
      firebaseAuth?.currentUser
        ? api.fetchDiscoverCommunities().catch(() => null)
        : Promise.resolve(null),
    ]);
    if (myProf) setProfile(myProf);
    setFriendships(friends);
    setConversations(convRes.memberConversations);
    setPublicGroups(
      Array.isArray(discoverGroups)
        ? discoverGroups.filter((g) => !g.is_member)
        : convRes.discoverPublicGroups
    );
    setNotifications(notifs);
    setRecommendedPlayers(discover.recommendedPlayers);
    setGamingEvents(discover.events);
    setTeamRecruitments(discover.recruitments);
    setCommunityAnnouncements(discover.announcements);
  }, []);

  // Bootstrap & Monitor Real Firebase Authentication State + Sync Verified Supabase Session
  useEffect(() => {
    let mounted = true;
    let unsubscribeAuth: (() => void) | undefined;
    let unsubscribeIdToken: (() => void) | undefined;

    const initAuth = async () => {
      await initializeSupabaseFromRuntime();
      logSafeStartupConfigDiagnostics();

      if (!firebaseAuth) {
        if (mounted) setAuthReady(true);
        return;
      }

      const redirectRes = await api.consumeGoogleRedirectResult();
      if (redirectRes && mounted) {
        pendingAuthSuccessRef.current = true;
        setPendingAuthSuccess(true);
        setRedirectSuccessKind(redirectRes.isNewUser ? 'signup' : 'login');
      }

      unsubscribeIdToken = onIdTokenChanged(firebaseAuth, async (fbUser) => {
        if (!mounted) return;
        if (!fbUser) {
          clearSupabaseBridgeToken();
          return;
        }
        try {
          const idToken = await fbUser.getIdToken(false);
          if (mounted && isFirebaseIdTokenValid(idToken, 5_000)) {
            setSupabaseBridgeToken(idToken);
          }
        } catch {
          // accessToken callback will force-refresh on the next Supabase request
        }
      });

      unsubscribeAuth = onAuthStateChanged(firebaseAuth, async (fbUser) => {
        if (!mounted) return;

        if (!fbUser) {
          clearSupabaseBridgeToken();
          setSessionUserId(null);
          setProfile(null);
          setAuthReady(true);
          return;
        }

        // When AuthGate is actively driving interactive login/signup, let AuthGate finish
        // syncing profile metadata and showing the cinematic checkmark before entering Home.
        if (pendingAuthSuccessRef.current) {
          setAuthReady(true);
          return;
        }

        if (!isSupabaseConfigured) {
          setAuthReady(true);
          return;
        }

        let claimErrorNotice: string | null = null;
        try {
          const synced = await api.syncFirebaseSessionWithBackend(fbUser);
          if (!mounted) return;
          setProfile(synced.profile);
          setSessionUserId(synced.profile.id);
          if (!synced.hasAuthenticatedRoleClaim && synced.claimError) {
            claimErrorNotice = synced.claimError;
            setGlobalNotice(synced.claimError);
          }
          await loadWorkspaceData(synced.profile.id);
        } catch (err) {
          if (mounted) {
            setGlobalNotice(api.formatWorkspaceAuthError(err, claimErrorNotice));
          }
        } finally {
          if (mounted) setAuthReady(true);
        }
      });
    };

    void initAuth();

    return () => {
      mounted = false;
      unsubscribeAuth?.();
      unsubscribeIdToken?.();
    };
  }, [loadWorkspaceData]);

  // Select Conversation & Load Paginated Messages
  const handleSelectConversation = useCallback(
    async (convId: string | null) => {
      setActiveConversationId(convId);
      if (!convId || !sessionUserId) return;

      const channelId = resolveActiveChannelId(convId);
      if (channelId) {
        setActiveChannelByConv((prev) => ({ ...prev, [convId]: channelId }));
      }

      setLoadingMessages(true);
      try {
        const msgs = await api.fetchMessages(convId, 40, undefined, channelId);
        setMessagesByConv((prev) => ({ ...prev, [convId]: msgs }));
        setHasMoreByConv((prev) => ({ ...prev, [convId]: msgs.length === 40 }));

        const unreadIds = msgs
          .filter(
            (m) =>
              m.sender_id !== sessionUserId &&
              !(m.reads ?? []).some((r) => r.user_id === sessionUserId)
          )
          .map((m) => m.id);
        if (unreadIds.length > 0) {
          await api.markMessagesRead(convId, unreadIds, sessionUserId);
          setConversations((prev) =>
            prev.map((c) => (c.id === convId ? { ...c, unread_count: 0 } : c))
          );
        }
        if (channelId) {
          void api.markChannelRead(channelId, sessionUserId);
        }
      } catch (err) {
        setGlobalNotice(api.extractApiErrorMessage(err, 'Failed to load messages.'));
      } finally {
        setLoadingMessages(false);
      }
    },
    [sessionUserId, resolveActiveChannelId]
  );

  const handleSelectChannel = useCallback(
    async (convId: string, channelId: string) => {
      if (!sessionUserId) return;
      setActiveChannelByConv((prev) => ({ ...prev, [convId]: channelId }));
      activeChannelByConvRef.current = { ...activeChannelByConvRef.current, [convId]: channelId };
      setLoadingMessages(true);
      try {
        const msgs = await api.fetchMessages(convId, 40, undefined, channelId);
        setMessagesByConv((prev) => ({ ...prev, [convId]: msgs }));
        setHasMoreByConv((prev) => ({ ...prev, [convId]: msgs.length === 40 }));
        const unreadIds = msgs
          .filter(
            (m) =>
              m.sender_id !== sessionUserId &&
              !(m.reads ?? []).some((r) => r.user_id === sessionUserId)
          )
          .map((m) => m.id);
        if (unreadIds.length > 0) {
          await api.markMessagesRead(convId, unreadIds, sessionUserId);
        }
        void api.markChannelRead(channelId, sessionUserId);
      } catch (err) {
        setGlobalNotice(api.extractApiErrorMessage(err, 'Failed to load channel messages.'));
      } finally {
        setLoadingMessages(false);
      }
    },
    [sessionUserId]
  );

  // Realtime Subscriptions (User-level + Active Conversation-level, deduplicated & cleaned up)
  const typingTimeoutsRef = useRef<Record<string, number>>({});
  const activeChannelRef = useRef<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);

  useEffect(() => {
    if (!supabase || !sessionUserId) return;

    const globalChannel = supabase
      .channel(`flick-user:${sessionUserId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, () => {
        void api.fetchFriendships(sessionUserId).then(setFriendships);
      })
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${sessionUserId}`,
        },
        () => {
          void api.fetchNotifications(sessionUserId).then(setNotifications);
        }
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, () => {
        void api.fetchConversations(sessionUserId).then((res) => {
          setConversations(res.memberConversations);
          setPublicGroups(res.discoverPublicGroups);
        });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
        void api.fetchFriendships(sessionUserId).then(setFriendships);
      })
      .subscribe();

    return () => {
      void globalChannel.unsubscribe();
    };
  }, [sessionUserId]);

  useEffect(() => {
    if (!supabase || !sessionUserId || !activeConversationId) return;

    const convId = activeConversationId;
    const refetchCurrentChannelMessages = () => {
      const channelId = resolveActiveChannelId(convId);
      void api.fetchMessages(convId, 40, undefined, channelId).then((msgs) => {
        setMessagesByConv((prev) => ({ ...prev, [convId]: msgs }));
      });
    };

    const channel = supabase
      .channel(`conv:${convId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${convId}`,
        },
        refetchCurrentChannelMessages
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, refetchCurrentChannelMessages)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reads' }, refetchCurrentChannelMessages)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'group_channels',
          filter: `conversation_id=eq.${convId}`,
        },
        () => {
          void api.fetchConversations(sessionUserId).then((res) => {
            setConversations(res.memberConversations);
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'voice_room_participants',
          filter: `conversation_id=eq.${convId}`,
        },
        () => {
          void api.fetchVoiceParticipants(convId).then((list) => {
            setVoiceByConv((prev) => ({ ...prev, [convId]: list }));
          });
        }
      )
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (!payload || payload.userId === sessionUserId) return;
        const name = String(payload.displayName || 'Player');
        const key = `${convId}:${payload.userId}`;
        setTypingUsersByConv((prev) => {
          const cur = prev[convId] ?? [];
          if (cur.includes(name)) return prev;
          return { ...prev, [convId]: [...cur, name] };
        });
        window.clearTimeout(typingTimeoutsRef.current[key]);
        typingTimeoutsRef.current[key] = window.setTimeout(() => {
          setTypingUsersByConv((prev) => ({
            ...prev,
            [convId]: (prev[convId] ?? []).filter((n) => n !== name),
          }));
        }, 2400);
      })
      .subscribe();

    activeChannelRef.current = channel;
    void api.fetchVoiceParticipants(convId).then((list) => {
      setVoiceByConv((prev) => ({ ...prev, [convId]: list }));
    });

    return () => {
      activeChannelRef.current = null;
      void channel.unsubscribe();
    };
  }, [sessionUserId, activeConversationId, resolveActiveChannelId]);

  const handleTypingSignal = useCallback(
    (convId: string) => {
      if (!profile || !activeChannelRef.current) return;
      void activeChannelRef.current.send({
        type: 'broadcast',
        event: 'typing',
        payload: {
          conversationId: convId,
          userId: profile.id,
          displayName: profile.display_name,
        },
      });
    },
    [profile]
  );

  const handleSendMessage = async (
    convId: string,
    params: {
      content: string;
      messageType?: 'text' | 'announcement';
      replyToId?: string | null;
      attachmentFile?: File | null;
      voiceBlob?: { file: File; durationSeconds: number } | null;
      channelId?: string | null;
    }
  ) => {
    if (!profile) return;
    const targetChannelId = params.channelId ?? resolveActiveChannelId(convId);
    const created = await api.sendMessage({
      conversationId: convId,
      senderId: profile.id,
      content: params.content,
      messageType: params.messageType,
      replyToId: params.replyToId,
      attachmentFile: params.attachmentFile,
      voiceBlob: params.voiceBlob,
      channelId: targetChannelId,
    });
    setMessagesByConv((prev) => {
      const list = prev[convId] ?? [];
      if (list.some((m) => m.id === created.id)) return prev;
      return {
        ...prev,
        [convId]: [...list, { ...created, sender: profile, reactions: [], reads: [] }],
      };
    });
  };

  const handleJoinVoice = async (convId: string) => {
    if (!profile) return;
    if (voiceSessionRef.current) {
      await voiceSessionRef.current.leave();
      voiceSessionRef.current = null;
    }
    try {
      const session = await joinGroupVoiceRoom({
        conversationId: convId,
        userId: profile.id,
        onSpeakingChange: setIsSpeaking,
        onError: (msg) => setGlobalNotice(msg),
      });
      voiceSessionRef.current = session;
      setActiveVoiceConvId(convId);
      setIsMuted(false);
      setIsDeafened(false);
    } catch (err) {
      setGlobalNotice(
        err instanceof Error ? err.message : 'Microphone permission required for voice room.'
      );
    }
  };

  const handleLeaveVoice = async () => {
    if (voiceSessionRef.current) {
      await voiceSessionRef.current.leave();
      voiceSessionRef.current = null;
    }
    setActiveVoiceConvId(null);
    setIsSpeaking(false);
  };

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.is_read).length,
    [notifications]
  );

  const settingsGroup = useMemo(
    () => conversations.find((c) => c.id === settingsGroupId) ?? null,
    [conversations, settingsGroupId]
  );

  const friendsCount = useMemo(
    () => friendships.filter((f) => f.status === 'accepted').length,
    [friendships]
  );

  const communitiesCount = useMemo(
    () => conversations.filter((c) => c.type === 'group').length,
    [conversations]
  );

  const blockedFriendships = useMemo(
    () => friendships.filter((f) => f.status === 'blocked' && f.requester_id === profile?.id),
    [friendships, profile?.id]
  );

  const isPlatformAdmin = Boolean(
    profile &&
      (profile.app_role === 'admin' ||
        profile.email?.toLowerCase() === 'flickblaze7@gmail.com')
  );

  // Show cinematic 2-second splash until both splash timer and initial auth check settle
  if (!splashDone || !authReady) {
    return <LoadingSplash reducedMotion={motionPrefs.reducedMotion} />;
  }

  if (!profile || pendingAuthSuccess) {
    return (
      <AuthGate
        reducedMotion={motionPrefs.reducedMotion}
        initialSuccessKind={redirectSuccessKind}
        onPendingAuthSuccess={(pending) => {
          pendingAuthSuccessRef.current = pending;
          setPendingAuthSuccess(pending);
        }}
        onAuthConfirmed={async (confirmedProfile) => {
          pendingAuthSuccessRef.current = false;
          setPendingAuthSuccess(false);
          setRedirectSuccessKind(null);

          if (confirmedProfile) {
            setProfile(confirmedProfile);
            setSessionUserId(confirmedProfile.id);
            try {
              await loadWorkspaceData(confirmedProfile.id);
            } catch (err) {
              setGlobalNotice(api.formatWorkspaceAuthError(err));
            }
            return;
          }

          if (firebaseAuth?.currentUser) {
            const supaOk = isSupabaseConfigured || (await initializeSupabaseFromRuntime());
            if (supaOk) {
              let claimErrorNotice: string | null = null;
              try {
                const synced = await api.syncFirebaseSessionWithBackend(firebaseAuth.currentUser);
                setProfile(synced.profile);
                setSessionUserId(synced.profile.id);
                if (!synced.hasAuthenticatedRoleClaim && synced.claimError) {
                  claimErrorNotice = synced.claimError;
                  setGlobalNotice(synced.claimError);
                }
                await loadWorkspaceData(synced.profile.id);
              } catch (err) {
                setGlobalNotice(api.formatWorkspaceAuthError(err, claimErrorNotice));
              }
            }
          }
        }}
      />
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden bg-black text-white flex flex-col">
      {!isOnline && (
        <div
          role="status"
          className="bg-[#FF3333] text-white px-4 py-1.5 text-xs font-semibold flex items-center justify-center gap-2 shrink-0"
        >
          <WifiOff className="w-3.5 h-3.5" />
          <span>You are offline. Reconnecting automatically when network returns.</span>
        </div>
      )}

      {globalNotice && (
        <div
          role="status"
          className="bg-[#111111] border-b border-[#292929] px-4 py-2 text-xs text-white flex items-center justify-between shrink-0"
        >
          <span>{globalNotice}</span>
          <button
            type="button"
            onClick={() => setGlobalNotice(null)}
            className="text-[#B3B3B3] hover:text-white cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <BottomNav
          activeTab={activeTab}
          unreadNotifications={unreadNotificationsCount}
          onSelectTab={navigateToTab}
          reducedMotion={motionPrefs.reducedMotion}
        />

        {/* Strictly 3 Primary Destinations: HOME, NOTIFICATION, PROFILE */}
        <div className="flex-1 min-w-0 h-full overflow-hidden relative">
          <AnimatePresence mode="wait" custom={tabDirection}>
            {activeTab === 'home' && (
              <motion.div
                key="tab-home"
                initial={
                  motionPrefs.reducedMotion ? false : { opacity: 0, x: tabDirection * 24 }
                }
                animate={{ opacity: 1, x: 0 }}
                exit={
                  motionPrefs.reducedMotion ? undefined : { opacity: 0, x: tabDirection * -24 }
                }
                transition={{
                  duration: motionPrefs.reducedMotion ? 0 : 0.2,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="h-full w-full"
              >
                <HomeWorkspace
                  currentUser={profile}
                  friendships={friendships}
                  conversations={conversations}
                  publicGroups={publicGroups}
                  recommendedPlayers={recommendedPlayers}
                  gamingEvents={gamingEvents}
                  teamRecruitments={teamRecruitments}
                  communityAnnouncements={communityAnnouncements}
                  unreadNotifications={unreadNotificationsCount}
                  activeConversationId={activeConversationId}
                  activeChannelByConv={activeChannelByConv}
                  messagesByConv={messagesByConv}
                  loadingMessages={loadingMessages}
                  hasMoreByConv={hasMoreByConv}
                  typingUsersByConv={typingUsersByConv}
                  voiceByConv={voiceByConv}
                  activeVoiceConvId={activeVoiceConvId}
                  isMuted={isMuted}
                  isDeafened={isDeafened}
                  isSpeaking={isSpeaking}
                  reducedMotion={motionPrefs.reducedMotion}
                  redGlowBorders={motionPrefs.redGlowBorders}
                  onSelectConversation={(id) => void handleSelectConversation(id)}
                  onSelectChannel={(convId, chId) => void handleSelectChannel(convId, chId)}
                  onJumpToNotifications={() => navigateToTab('notification')}
                  onJumpToProfile={() => navigateToTab('profile')}
                  onOpenAddFriend={() => setAddFriendOpen(true)}
                  onOpenCreateGroup={() => setCreateGroupOpen(true)}
                  onOpenJoinGroup={() => setJoinGroupOpen(true)}
                  onOpenDiscoverCreate={(kind) => setDiscoverCreateKind(kind)}
                  onOpenFriendProfile={(p) => setInspectedProfile(p)}
                  onStartDm={async (targetUserId) => {
                    const convId = await api.createOrGetDm(targetUserId);
                    await loadWorkspaceData(profile.id);
                    await handleSelectConversation(convId);
                  }}
                  onSendFriendRequest={async (targetUserId) => {
                    await api.sendFriendRequest(profile.id, targetUserId);
                    await loadWorkspaceData(profile.id);
                  }}
                  onRespondFriendRequest={async (id, action) => {
                    await api.respondFriendRequest(id, action);
                    await loadWorkspaceData(profile.id);
                  }}
                  onLoadOlderMessages={async (convId) => {
                    const current = messagesByConv[convId] ?? [];
                    const oldest = current[0]?.created_at;
                    if (!oldest) return;
                    const channelId = resolveActiveChannelId(convId);
                    const older = await api.fetchMessages(convId, 40, oldest, channelId);
                    setMessagesByConv((prev) => ({
                      ...prev,
                      [convId]: [...older, ...(prev[convId] ?? [])],
                    }));
                    setHasMoreByConv((prev) => ({ ...prev, [convId]: older.length === 40 }));
                  }}
                  onSendMessage={handleSendMessage}
                  onEditMessage={async (convId, msgId, newContent) => {
                    await api.editMessage(msgId, newContent);
                    const channelId = resolveActiveChannelId(convId);
                    const refreshed = await api.fetchMessages(convId, 40, undefined, channelId);
                    setMessagesByConv((prev) => ({ ...prev, [convId]: refreshed }));
                  }}
                  onDeleteMessage={async (convId, msgId) => {
                    await api.deleteMessage(msgId);
                    const channelId = resolveActiveChannelId(convId);
                    const refreshed = await api.fetchMessages(convId, 40, undefined, channelId);
                    setMessagesByConv((prev) => ({ ...prev, [convId]: refreshed }));
                  }}
                  onToggleReaction={async (convId, msgId, emoji) => {
                    await api.toggleReaction(msgId, profile.id, emoji);
                    const channelId = resolveActiveChannelId(convId);
                    const refreshed = await api.fetchMessages(convId, 40, undefined, channelId);
                    setMessagesByConv((prev) => ({ ...prev, [convId]: refreshed }));
                  }}
                  onTogglePinMessage={async (convId, msgId) => {
                    await api.togglePinMessage(convId, msgId);
                    const channelId = resolveActiveChannelId(convId);
                    const refreshed = await api.fetchMessages(convId, 40, undefined, channelId);
                    setMessagesByConv((prev) => ({ ...prev, [convId]: refreshed }));
                  }}
                  onForwardMessage={(msg) => setForwardingMessage(msg)}
                  onReportMessage={async (convId, msg, reason) => {
                    await api.submitReport({
                      reporterId: profile.id,
                      targetUserId: msg.sender_id,
                      targetMessageId: msg.id,
                      conversationId: convId,
                      reason,
                    });
                    setGlobalNotice('Message reported to community moderation queue.');
                  }}
                  onTypingSignal={handleTypingSignal}
                  onOpenGroupSettings={(grp) => setSettingsGroupId(grp.id)}
                  onJoinVoice={handleJoinVoice}
                  onLeaveVoice={handleLeaveVoice}
                  onToggleMute={() => {
                    const next = !isMuted;
                    setIsMuted(next);
                    voiceSessionRef.current?.setMuted(next);
                  }}
                  onToggleDeafen={() => {
                    const next = !isDeafened;
                    setIsDeafened(next);
                    voiceSessionRef.current?.setDeafened(next);
                  }}
                  onPreviewMedia={(url, alt) => setLightboxMedia({ url, alt })}
                  onJoinPublicGroup={async (codeOrId) => {
                    const res = await api.joinGroupCommunity(codeOrId);
                    await loadWorkspaceData(profile.id);
                    if (res.status === 'pending_approval') {
                      return { pending: true, message: res.message };
                    }
                    await handleSelectConversation(res.conversationId);
                  }}
                />
              </motion.div>
            )}

            {activeTab === 'notification' && (
              <motion.div
                key="tab-notification"
                initial={
                  motionPrefs.reducedMotion ? false : { opacity: 0, x: tabDirection * 24 }
                }
                animate={{ opacity: 1, x: 0 }}
                exit={
                  motionPrefs.reducedMotion ? undefined : { opacity: 0, x: tabDirection * -24 }
                }
                transition={{
                  duration: motionPrefs.reducedMotion ? 0 : 0.2,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="h-full w-full"
              >
                <NotificationsView
                  notifications={notifications}
                  reducedMotion={motionPrefs.reducedMotion}
                  onMarkRead={async (id) => {
                    setNotifications((prev) =>
                      prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
                    );
                    await api.markNotificationRead(id);
                  }}
                  onMarkAllRead={async () => {
                    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
                    await api.markAllNotificationsRead(profile.id);
                  }}
                  onClearAll={async () => {
                    setNotifications([]);
                    await api.clearAllNotifications(profile.id);
                  }}
                  onOpenEntity={(notif) => {
                    if (notif.entity_id) {
                      navigateToTab('home');
                      void handleSelectConversation(notif.entity_id);
                    }
                  }}
                  onOpenPreferences={() => {
                    setRequestedSettingsSection({
                      section: 'notifications',
                      nonce: Date.now(),
                    });
                    navigateToTab('profile');
                  }}
                  onAcceptFriendFromNotif={async (friendshipId, notifId) => {
                    await api.respondFriendRequest(friendshipId, 'accepted');
                    await api.markNotificationRead(notifId);
                    await loadWorkspaceData(profile.id);
                  }}
                  onDeclineFriendFromNotif={async (friendshipId, notifId) => {
                    await api.respondFriendRequest(friendshipId, 'declined');
                    await api.markNotificationRead(notifId);
                    await loadWorkspaceData(profile.id);
                  }}
                />
              </motion.div>
            )}

            {activeTab === 'profile' && (
              <motion.div
                key="tab-profile"
                initial={
                  motionPrefs.reducedMotion ? false : { opacity: 0, x: tabDirection * 24 }
                }
                animate={{ opacity: 1, x: 0 }}
                exit={
                  motionPrefs.reducedMotion ? undefined : { opacity: 0, x: tabDirection * -24 }
                }
                transition={{
                  duration: motionPrefs.reducedMotion ? 0 : 0.2,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="h-full w-full"
              >
                <ProfileView
                  profile={profile}
                  friendsCount={friendsCount}
                  communitiesCount={communitiesCount}
                  friendships={friendships}
                  recommendedPlayers={recommendedPlayers}
                  blockedFriendships={blockedFriendships}
                  motionPrefs={motionPrefs}
                  requestedSettingsSection={requestedSettingsSection}
                  onUpdateMotionPrefs={setMotionPrefs}
                  onSaveProfile={async (updates) => {
                    const updated = await api.updateMyProfile(profile.id, updates);
                    setProfile(updated);
                  }}
                  onUploadAvatar={async (file) => {
                    const url = await api.uploadPublicAsset('avatars', profile.id, file);
                    const updated = await api.updateMyProfile(profile.id, { avatar_url: url });
                    setProfile(updated);
                  }}
                  onUploadBanner={async (file) => {
                    const url = await api.uploadPublicAsset('banners', profile.id, file);
                    const updated = await api.updateMyProfile(profile.id, { banner_url: url });
                    setProfile(updated);
                  }}
                  onUnblockUser={async (friendshipId) => {
                    await api.removeFriendship(friendshipId);
                    await loadWorkspaceData(profile.id);
                  }}
                  onSavePushToken={async (token) => {
                    await api.updateMyProfile(profile.id, { push_token: token });
                  }}
                  onChangePassword={async (pw) => {
                    await api.updatePassword(pw);
                  }}
                  onLogout={async () => {
                    await handleLeaveVoice();
                    await api.signOutAccount();
                    setProfile(null);
                    setSessionUserId(null);
                  }}
                  onDeleteAccount={async () => {
                    await handleLeaveVoice();
                    await api.deleteMyAccount();
                    setProfile(null);
                    setSessionUserId(null);
                  }}
                  onSearchUsers={api.searchProfileByFlickId}
                  onSendFriendRequest={async (targetUserId) => {
                    await api.sendFriendRequest(profile.id, targetUserId);
                    await loadWorkspaceData(profile.id);
                  }}
                  onRespondFriendRequest={async (friendshipId, action) => {
                    await api.respondFriendRequest(friendshipId, action);
                    await loadWorkspaceData(profile.id);
                  }}
                  onCancelFriendRequest={async (friendshipId) => {
                    await api.removeFriendship(friendshipId);
                    await loadWorkspaceData(profile.id);
                  }}
                  onStartDm={async (targetUserId) => {
                    const convId = await api.createOrGetDm(targetUserId);
                    await loadWorkspaceData(profile.id);
                    navigateToTab('home');
                    await handleSelectConversation(convId);
                  }}
                  onOpenFriendProfile={(p) => setInspectedProfile(p)}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Modals */}
      <AddFriendModal
        open={addFriendOpen}
        onClose={() => setAddFriendOpen(false)}
        reducedMotion={motionPrefs.reducedMotion}
        currentUserId={profile.id}
        friendships={friendships}
        onSearchFlickId={api.searchProfileByFlickId}
        onSendRequest={async (targetUserId) => {
          await api.sendFriendRequest(profile.id, targetUserId);
          await loadWorkspaceData(profile.id);
        }}
        onRespondRequest={async (friendshipId, action) => {
          await api.respondFriendRequest(friendshipId, action);
          await loadWorkspaceData(profile.id);
        }}
      />

      <FriendProfileModal
        profile={inspectedProfile}
        friendship={friendships.find(
          (f) => f.requester_id === inspectedProfile?.id || f.addressee_id === inspectedProfile?.id
        )}
        onClose={() => setInspectedProfile(null)}
        reducedMotion={motionPrefs.reducedMotion}
        onStartDm={async (targetUserId) => {
          const convId = await api.createOrGetDm(targetUserId);
          await loadWorkspaceData(profile.id);
          await handleSelectConversation(convId);
        }}
        onRemoveFriend={async (friendshipId) => {
          await api.removeFriendship(friendshipId);
          await loadWorkspaceData(profile.id);
        }}
        onBlockUser={async (targetUserId) => {
          await api.blockUser(profile.id, targetUserId);
          await loadWorkspaceData(profile.id);
        }}
        onReportUser={async (targetUserId, reason) => {
          await api.submitReport({ reporterId: profile.id, targetUserId, reason });
          setGlobalNotice('Report submitted to moderation queue.');
        }}
      />

      <CreateGroupModal
        open={createGroupOpen}
        onClose={() => setCreateGroupOpen(false)}
        reducedMotion={motionPrefs.reducedMotion}
        onCreateGroup={async ({
          name,
          description,
          isPublic,
          iconFile,
          bannerFile,
          presetBanner,
          category,
          requireApproval,
          accentColor,
        }) => {
          let iconUrl: string | null = null;
          let bannerUrl: string | null = presetBanner ?? null;
          if (iconFile) iconUrl = await api.uploadPublicAsset('group-assets', profile.id, iconFile);
          if (bannerFile)
            bannerUrl = await api.uploadPublicAsset('group-assets', profile.id, bannerFile);

          const convId = await api.createGroupChat({
            name,
            description,
            isPublic,
            iconUrl,
            bannerUrl,
            category,
            requireApproval,
            accentColor,
          });
          await loadWorkspaceData(profile.id);
          await handleSelectConversation(convId);
        }}
      />

      <JoinGroupModal
        open={joinGroupOpen}
        onClose={() => setJoinGroupOpen(false)}
        reducedMotion={motionPrefs.reducedMotion}
        publicGroups={publicGroups}
        onJoinByCode={async (codeOrId) => {
          const res = await api.joinGroupCommunity(codeOrId);
          await loadWorkspaceData(profile.id);
          if (res.status === 'pending_approval') {
            return { pending: true, message: res.message };
          }
          await handleSelectConversation(res.conversationId);
        }}
      />

      <GroupSettingsModal
        open={Boolean(settingsGroup)}
        onClose={() => setSettingsGroupId(null)}
        reducedMotion={motionPrefs.reducedMotion}
        group={settingsGroup}
        currentUserId={profile.id}
        friends={friendships}
        isPlatformAdmin={isPlatformAdmin}
        onWorkspaceUpdated={() => loadWorkspaceData(profile.id)}
        onInviteFriend={async (groupId, friendUserId) => {
          await api.inviteFriendToGroup(groupId, friendUserId);
          await loadWorkspaceData(profile.id);
        }}
        onUpdateGroup={async (groupId, updates) => {
          await api.updateGroupSettings(groupId, updates);
          await loadWorkspaceData(profile.id);
        }}
        onChangeRole={async (groupId, userId, role: GroupRole) => {
          await api.updateMemberRole(groupId, userId, role);
          await loadWorkspaceData(profile.id);
        }}
        onKickMember={async (groupId, userId) => {
          await api.removeGroupMember(groupId, userId);
          await loadWorkspaceData(profile.id);
        }}
        onLeaveGroup={async (groupId) => {
          try {
            await api.leaveGroupCommunity(groupId);
          } catch {
            await api.removeGroupMember(groupId, profile.id);
          }
          if (activeConversationId === groupId) setActiveConversationId(null);
          await loadWorkspaceData(profile.id);
        }}
        onDeleteGroup={async (groupId) => {
          if (activeConversationId === groupId) setActiveConversationId(null);
          setSettingsGroupId(null);
          await loadWorkspaceData(profile.id);
        }}
      />

      <ForwardMessageModal
        open={Boolean(forwardingMessage)}
        message={forwardingMessage}
        conversations={conversations}
        onClose={() => setForwardingMessage(null)}
        reducedMotion={motionPrefs.reducedMotion}
        onForward={async (targetConvId, targetChannelId) => {
          if (!forwardingMessage) return;
          await api.forwardMessageToTarget(forwardingMessage.id, targetConvId, targetChannelId);
          setGlobalNotice('Message forwarded.');
          if (targetConvId === activeConversationId) {
            const refreshed = await api.fetchMessages(
              targetConvId,
              40,
              undefined,
              resolveActiveChannelId(targetConvId)
            );
            setMessagesByConv((prev) => ({ ...prev, [targetConvId]: refreshed }));
          }
        }}
      />

      <DiscoverCreateModal
        open={Boolean(discoverCreateKind)}
        kind={discoverCreateKind}
        onClose={() => setDiscoverCreateKind(null)}
        reducedMotion={motionPrefs.reducedMotion}
        onCreateEvent={async (p) => {
          await api.createGamingEvent({ organizerId: profile.id, ...p });
          await loadWorkspaceData(profile.id);
        }}
        onCreateRecruitment={async (p) => {
          await api.createTeamRecruitment({ authorId: profile.id, ...p });
          await loadWorkspaceData(profile.id);
        }}
        onCreateAnnouncement={async (p) => {
          await api.createCommunityAnnouncement({ authorId: profile.id, ...p });
          await loadWorkspaceData(profile.id);
        }}
      />

      <MediaLightboxModal media={lightboxMedia} onClose={() => setLightboxMedia(null)} />
    </div>
  );
}
