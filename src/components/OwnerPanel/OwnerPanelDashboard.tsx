import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Ban,
  BarChart3,
  Bell,
  Bot,
  ChevronRight,
  Coins,
  Cpu,
  Database,
  Download,
  FileText,
  Flag,
  Gem,
  Gift,
  Image as ImageIcon,
  Key,
  Layers,
  Lock,
  Megaphone,
  Menu,
  MessageSquare,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Server,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sliders,
  Sparkles,
  Tag,
  Terminal,
  Trash2,
  UserCheck,
  Users,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { BrandLogo } from '../BrandLogo';
import { dedupeById, dedupeByKey } from '../../lib/dedupe';
import {
  DEFAULT_PLATFORM_OWNER_SETTINGS,
  type PlatformOwnerSettings,
} from '../../lib/ownerSettingsSchema';
import * as ownerApi from '../../services/ownerApi';
import type {
  AvatarDecoration,
  CoinReportSummary,
  CustomTagPreset,
  NewYearFestivalConfig,
  OwnerNewYearMetrics,
  OwnerSettingsHistoryEntry,
  Profile,
  ProfileEffect,
} from '../../types/flick';
import { ProfileTagBadge } from '../ProfileTagBadge';
import { StaffTeamBadge } from '../RoleBadge';
import { OwnerCustomTagsManagerSection } from './OwnerCustomTagBuilder';
import {
  CopyIdButton,
  OwnerCoinReportsCard,
  OwnerCurrencyGrantSection,
  OwnerShardPlansSection,
  OwnerTransactionsSection,
  type SelectedOwnerUser,
} from './OwnerEconomySections';
import { OwnerRolesPermissionsSection } from './OwnerRolesPermissionsSection';
import {
  OwnerActivityLogsSection,
  OwnerAnalyticsSection,
  OwnerBansSection,
  OwnerChatsSection,
  OwnerFriendsSection,
  OwnerMediaSection,
  OwnerMessagesSection,
  OwnerMutesSection,
  OwnerPerformanceSection,
  OwnerStaffSection,
  OwnerUserModerationControls,
} from './OwnerModerationSections';
import { OwnerAdvancedSettingsSection } from './OwnerAdvancedSettingsSection';
import { OwnerAnnouncementsSection } from './OwnerAnnouncementsSection';
import { OwnerAppInfoSection } from './OwnerAppInfoSection';
import {
  OwnerAssignRoleModal,
  OwnerAssignTagModal,
  type OwnerModalUserSummary,
} from './OwnerUserActionModals';
import { OwnerUserOfficialBadgesCard } from './OwnerUserOfficialBadgesCard';
import { GiftShardsPlanModal, type GiftShardsTargetUser } from './GiftShardsPlanModal';
import { OwnerGiftHistorySection } from './OwnerGiftHistorySection';
import { OwnerPollsSection } from './OwnerPollsSection';
import { OwnerBoostsSection } from './OwnerBoostsSection';
import { OwnerBotActivitySection } from './OwnerBotActivitySection';
import { OwnerNewYearEventSection } from './OwnerNewYearEventSection';
import { OwnerOfficialBoardSection } from './OwnerOfficialBoardSection';
import type { OfficialBoardConfig } from '../../lib/officialBoard';

interface OwnerPanelDashboardProps {
  profile: Profile;
  reducedMotion?: boolean;
  onClose: () => void;
}

type OwnerSection =
  | 'dashboard'
  | 'analytics'
  | 'performance'
  | 'health'
  | 'users'
  | 'roles'
  | 'permissions'
  | 'custom_tags'
  | 'staff'
  | 'bans'
  | 'mutes'
  | 'chats'
  | 'groups'
  | 'messages'
  | 'friends'
  | 'media'
  | 'reports'
  | 'give_coins'
  | 'gift_history'
  | 'shard_plans'
  | 'transactions'
  | 'economy'
  | 'boosts'
  | 'shop'
  | 'subscriptions'
  | 'owner_settings'
  | 'security_settings'
  | 'app_mgmt'
  | 'feature_flags'
  | 'new_year_event'
  | 'official_board'
  | 'announcements'
  | 'polls'
  | 'notifications'
  | 'panels'
  | 'activity_logs'
  | 'bot_activity'
  | 'audit'
  | 'app_logs'
  | 'security_logs'
  | 'api_status'
  | 'db_status'
  | 'backup';

const OWNER_ONLY_UI_SECTIONS = new Set<OwnerSection>([
  'give_coins',
  'gift_history',
  'shard_plans',
  'transactions',
  'owner_settings',
  'security_settings',
  'bot_activity',
  'official_board',
]);

type NavCategory =
  | 'Overview & Analytics'
  | 'Users & RBAC'
  | 'Chats & Moderation'
  | 'Economy & Shop'
  | 'Platform & Settings'
  | 'Logs & Infrastructure';

const NAV_CATEGORY_ORDER: NavCategory[] = [
  'Overview & Analytics',
  'Users & RBAC',
  'Chats & Moderation',
  'Economy & Shop',
  'Platform & Settings',
  'Logs & Infrastructure',
];

const OWNER_SECTIONS: Array<{
  id: OwnerSection;
  label: string;
  category: NavCategory;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', category: 'Overview & Analytics', Icon: Activity },
  { id: 'analytics', label: 'Analytics Dashboard', category: 'Overview & Analytics', Icon: BarChart3 },
  { id: 'performance', label: 'Performance', category: 'Overview & Analytics', Icon: Cpu },
  { id: 'health', label: 'System Health', category: 'Overview & Analytics', Icon: Activity },

  { id: 'users', label: 'User Management', category: 'Users & RBAC', Icon: Users },
  { id: 'roles', label: 'Role Management', category: 'Users & RBAC', Icon: Shield },
  { id: 'permissions', label: 'Permission Matrix', category: 'Users & RBAC', Icon: Key },
  { id: 'custom_tags', label: 'Custom Tags', category: 'Users & RBAC', Icon: Sparkles },
  { id: 'staff', label: 'Staff Management', category: 'Users & RBAC', Icon: ShieldCheck },
  { id: 'bans', label: 'Ban Management', category: 'Users & RBAC', Icon: Ban },
  { id: 'mutes', label: 'Mute Management', category: 'Users & RBAC', Icon: VolumeX },

  { id: 'chats', label: 'Chat Management', category: 'Chats & Moderation', Icon: MessageSquare },
  { id: 'groups', label: 'Group Management', category: 'Chats & Moderation', Icon: Users },
  { id: 'messages', label: 'Message Moderation', category: 'Chats & Moderation', Icon: MessageSquare },
  { id: 'friends', label: 'Friend Management', category: 'Chats & Moderation', Icon: UserCheck },
  { id: 'media', label: 'Media Management', category: 'Chats & Moderation', Icon: ImageIcon },
  { id: 'reports', label: 'Reports & Disputes', category: 'Chats & Moderation', Icon: ShieldAlert },

  { id: 'give_coins', label: 'Give / Deduct Coins', category: 'Economy & Shop', Icon: Coins },
  { id: 'gift_history', label: 'Gift History', category: 'Economy & Shop', Icon: Gift },
  { id: 'shard_plans', label: 'Shards Plans', category: 'Economy & Shop', Icon: Gem },
  { id: 'transactions', label: 'Transactions', category: 'Economy & Shop', Icon: Receipt },
  { id: 'economy', label: 'Coins & Economy', category: 'Economy & Shop', Icon: Coins },
  { id: 'boosts', label: 'Boost Management', category: 'Economy & Shop', Icon: Zap },
  { id: 'shop', label: 'Shop Management', category: 'Economy & Shop', Icon: ShoppingBag },
  { id: 'subscriptions', label: 'Subscriptions', category: 'Economy & Shop', Icon: Key },

  { id: 'owner_settings', label: 'Owner Settings (14)', category: 'Platform & Settings', Icon: Settings },
  { id: 'security_settings', label: 'Security Settings', category: 'Platform & Settings', Icon: Shield },
  { id: 'app_mgmt', label: 'App Management', category: 'Platform & Settings', Icon: Sliders },
  { id: 'feature_flags', label: 'Feature Flags', category: 'Platform & Settings', Icon: Flag },
  { id: 'new_year_event', label: 'New Year 2027 Event', category: 'Platform & Settings', Icon: Sparkles },
  { id: 'official_board', label: 'Official Board', category: 'Platform & Settings', Icon: Layers },
  { id: 'announcements', label: 'Announcements', category: 'Platform & Settings', Icon: Megaphone },
  { id: 'polls', label: 'Poll Management', category: 'Platform & Settings', Icon: BarChart3 },
  { id: 'notifications', label: 'Notifications', category: 'Platform & Settings', Icon: Bell },
  { id: 'panels', label: 'Panel Management', category: 'Platform & Settings', Icon: Layers },

  { id: 'activity_logs', label: 'Activity Logs', category: 'Logs & Infrastructure', Icon: Activity },
  { id: 'bot_activity', label: 'Official Bot Activity', category: 'Logs & Infrastructure', Icon: Bot },
  { id: 'audit', label: 'Audit Logs', category: 'Logs & Infrastructure', Icon: FileText },
  { id: 'app_logs', label: 'App Logs', category: 'Logs & Infrastructure', Icon: Terminal },
  { id: 'security_logs', label: 'Security Logs', category: 'Logs & Infrastructure', Icon: Lock },
  { id: 'api_status', label: 'API & Integrations', category: 'Logs & Infrastructure', Icon: Server },
  { id: 'db_status', label: 'Database Status', category: 'Logs & Infrastructure', Icon: Database },
  { id: 'backup', label: 'Backup Status', category: 'Logs & Infrastructure', Icon: Server },
];

const CARD = 'rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5';
const INNER_CARD = 'rounded-[18px] bg-[#111111] border border-white/35 p-3.5';
const INPUT_CLS =
  'min-h-[42px] px-3.5 rounded-[18px] bg-[#000000] border-[1.5px] border-white/55 focus:border-white text-xs text-white placeholder:text-[#BDBDBD] focus:outline-none w-full';
const BTN_PRIMARY =
  'min-h-[42px] px-4 rounded-[18px] bg-white text-black font-bold text-xs uppercase tracking-wider hover:bg-[#E5E5E5] transition cursor-pointer disabled:opacity-45 press-scale';
const BTN_OUTLINE =
  'min-h-[42px] px-4 rounded-[18px] bg-[#0B0B0B] border-[1.5px] border-white text-white font-semibold text-xs hover:bg-white/10 transition cursor-pointer disabled:opacity-45 press-scale';

const SkeletonList: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="space-y-3" aria-busy="true" aria-label="Loading">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="h-14 rounded-[18px] border border-white/20 fc-skeleton" />
    ))}
  </div>
);

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString();
}

export const OwnerPanelDashboard: React.FC<OwnerPanelDashboardProps> = ({
  profile,
  reducedMotion = false,
  onClose,
}) => {
  const [accessState, setAccessState] = useState<'loading' | 'authorized' | 'denied' | 'error'>('loading');
  const [accessInfo, setAccessInfo] = useState<ownerApi.OwnerAccessInfo | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);

  const [activeSection, setActiveSection] = useState<OwnerSection>('dashboard');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Section payloads
  const [dashboard, setDashboard] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | 'active' | 'restricted' | 'suspended'>('all');
  const [userPage, setUserPage] = useState(1);
  const [userTotal, setUserTotal] = useState(0);
  const [userTotalPages, setUserTotalPages] = useState(1);
  const [selectedUserDetail, setSelectedUserDetail] = useState<any>(null);
  const [modReason, setModReason] = useState('');
  const [prefillGrantUser, setPrefillGrantUser] = useState<SelectedOwnerUser | null>(null);
  const [coinActionMode, setCoinActionMode] = useState<'grant' | 'deduct'>('grant');
  const [customTags, setCustomTags] = useState<CustomTagPreset[]>([]);
  const [coinReport, setCoinReport] = useState<{
    report: CoinReportSummary | null;
    recentTransactions: Array<Record<string, any>>;
  }>({ report: null, recentTransactions: [] });
  const [settingsHistory, setSettingsHistory] = useState<OwnerSettingsHistoryEntry[]>([]);

  const [roles, setRoles] = useState<any[]>([]);
  const [roleAssignments, setRoleAssignments] = useState<any[]>([]);
  const [roleSearch, setRoleSearch] = useState('');

  const [staffList, setStaffList] = useState<any[]>([]);
  const [bans, setBans] = useState<any[]>([]);
  const [shardRestrictions, setShardRestrictions] = useState<any[]>([]);
  const [bansActiveOnly, setBansActiveOnly] = useState(true);
  const [mutes, setMutes] = useState<any[]>([]);
  const [mutesActiveOnly, setMutesActiveOnly] = useState(true);
  const [chats, setChats] = useState<any[]>([]);
  const [adminMessages, setAdminMessages] = useState<any[]>([]);
  const [messageConvFilter, setMessageConvFilter] = useState('');
  const [friendships, setFriendships] = useState<any[]>([]);
  const [friendsStatusFilter, setFriendsStatusFilter] = useState<'all' | 'accepted' | 'pending' | 'blocked'>('all');
  const [mediaInventory, setMediaInventory] = useState<{ customMedia: any[]; chatAttachments: any[] }>({
    customMedia: [],
    chatAttachments: [],
  });
  const [activityLogs, setActivityLogs] = useState<any[]>([]);
  const [performanceData, setPerformanceData] = useState<any>(null);
  const [analyticsData, setAnalyticsData] = useState<{ summary: any; generatedAt: string | null }>({
    summary: null,
    generatedAt: null,
  });
  const [platformSettingsState, setPlatformSettingsState] = useState<{
    settings: PlatformOwnerSettings;
    version: number;
    updatedAt: string | null;
  }>({
    settings: DEFAULT_PLATFORM_OWNER_SETTINGS,
    version: 1,
    updatedAt: null,
  });

  const [panels, setPanels] = useState<any[]>([]);
  const [editingPanel, setEditingPanel] = useState<{
    id?: string;
    name: string;
    description: string;
    roleId: string;
    permittedModules: string[];
    isEnabled: boolean;
  } | null>(null);

  const [appConfig, setAppConfig] = useState<any>(null);
  const [groups, setGroups] = useState<any[]>([]);
  const [reports, setReports] = useState<{ groupReports: any[]; supportTickets: any[] }>({
    groupReports: [],
    supportTickets: [],
  });
  const [shopData, setShopData] = useState<any>(null);
  const [economy, setEconomy] = useState<any>(null);
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [announcementHistory, setAnnouncementHistory] = useState<any[]>([]);
  const [roleModalUser, setRoleModalUser] = useState<OwnerModalUserSummary | null>(null);
  const [tagModalUser, setTagModalUser] = useState<OwnerModalUserSummary | null>(null);
  const [giftShardsTargetUser, setGiftShardsTargetUser] = useState<GiftShardsTargetUser | null>(null);

  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');

  const [appLogs, setAppLogs] = useState<any[]>([]);
  const [logTotal, setLogTotal] = useState(0);
  const [logPage, setLogPage] = useState(1);
  const [logFilter, setLogFilter] = useState<'all' | 'info' | 'warning' | 'error' | 'critical'>('all');
  const [logQuery, setLogQuery] = useState('');
  const [logFrom, setLogFrom] = useState('');
  const [logTo, setLogTo] = useState('');

  const [securityLogs, setSecurityLogs] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [health, setHealth] = useState<any>(null);
  const [integrations, setIntegrations] = useState<any[]>([]);
  const [dbTables, setDbTables] = useState<any[]>([]);
  const [backups, setBackups] = useState<any[]>([]);
  const [ownerSettings, setOwnerSettings] = useState<any>(null);
  const [nyEventState, setNyEventState] = useState<{
    config: NewYearFestivalConfig | null;
    metrics: OwnerNewYearMetrics | null;
    migration060Applied: boolean;
    catalogDecorations: AvatarDecoration[];
    catalogEffects: ProfileEffect[];
  }>({
    config: null,
    metrics: null,
    migration060Applied: true,
    catalogDecorations: [],
    catalogEffects: [],
  });
  const [officialBoardState, setOfficialBoardState] = useState<{
    config: OfficialBoardConfig | null;
    previousConfig: OfficialBoardConfig | null;
  }>({
    config: null,
    previousConfig: null,
  });
  const [migration033Missing, setMigration033Missing] = useState(false);
  const [migration038Missing, setMigration038Missing] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 3200);
  }, []);

  // Verify access strictly on the server (never trust client email or localStorage)
  useEffect(() => {
    let active = true;
    setAccessState('loading');
    ownerApi
      .fetchOwnerAccess()
      .then((info) => {
        if (!active) return;
        setAccessInfo(info);
        if (info.isOwner || info.isPanelAdmin) {
          setAccessState('authorized');
        } else {
          setAccessState('denied');
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ownerApi.OwnerApiError && err.status === 403) {
          setAccessState('denied');
        } else {
          setAccessError(err instanceof Error ? err.message : 'Unable to verify owner permissions.');
          setAccessState('error');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const loadSection = useCallback(
    async (sec: OwnerSection) => {
      if (accessState !== 'authorized') return;
      setLoading(true);
      setErrorMsg(null);
      try {
        switch (sec) {
          case 'dashboard': {
            const d = await ownerApi.fetchOwnerDashboard();
            setDashboard(d);
            setMigration033Missing(d.migration033Applied === false);
            break;
          }
          case 'users': {
            const [d, rRes, tRes] = await Promise.all([
              ownerApi.fetchOwnerUsers({
                q: userSearch,
                status: userStatusFilter,
                page: userPage,
                limit: 20,
              }),
              roles.length === 0 ? ownerApi.fetchOwnerRoles('').catch(() => null) : Promise.resolve(null),
              customTags.length === 0 ? ownerApi.fetchOwnerCustomTags().catch(() => null) : Promise.resolve(null),
            ]);
            setUsers(dedupeById(d.users ?? []));
            setUserTotal(Number(d.total ?? 0));
            setUserTotalPages(Number(d.totalPages ?? 1));
            if (d.migration033Applied === false) setMigration033Missing(true);
            if (rRes?.roles) setRoles(dedupeById(rRes.roles));
            if (tRes?.customTags) setCustomTags(dedupeById(tRes.customTags));
            break;
          }
          case 'custom_tags': {
            const tRes = await ownerApi.fetchOwnerCustomTags();
            setCustomTags(dedupeById(tRes.customTags ?? []));
            break;
          }
          case 'give_coins': {
            const rep = await ownerApi.fetchOwnerCoinReport().catch(() => null);
            if (rep) setCoinReport({ report: rep.report, recentTransactions: rep.recentTransactions ?? [] });
            break;
          }
          case 'gift_history':
          case 'shard_plans':
          case 'transactions':
            break;
          case 'roles':
          case 'permissions': {
            const d = await ownerApi.fetchOwnerRoles(roleSearch);
            setRoles(dedupeById(d.roles ?? []));
            setRoleAssignments(dedupeById(d.assignments ?? []));
            if (d.migration033Applied === false) setMigration033Missing(true);
            break;
          }
          case 'staff': {
            const d = await ownerApi.fetchStaffList();
            setStaffList(dedupeById(d.staff ?? []));
            break;
          }
          case 'bans': {
            const [d, s] = await Promise.all([
              ownerApi.fetchBans(bansActiveOnly),
              ownerApi.fetchOwnerShardRestrictions(bansActiveOnly).catch(() => ({ restrictions: [] })),
            ]);
            setBans(dedupeById(d.bans ?? []));
            setShardRestrictions(dedupeById(s.restrictions ?? []));
            break;
          }
          case 'mutes': {
            const d = await ownerApi.fetchMutes(mutesActiveOnly);
            setMutes(dedupeById(d.mutes ?? []));
            break;
          }
          case 'chats': {
            const d = await ownerApi.fetchChatsAdmin();
            setChats(dedupeById(d.chats ?? []));
            break;
          }
          case 'messages': {
            const d = await ownerApi.fetchMessagesAdmin({ conversationId: messageConvFilter });
            setAdminMessages(dedupeById(d.messages ?? []));
            break;
          }
          case 'friends': {
            const d = await ownerApi.fetchFriendsAdmin(friendsStatusFilter);
            setFriendships(dedupeById(d.friendships ?? []));
            break;
          }
          case 'media': {
            const d = await ownerApi.fetchMediaAdmin();
            setMediaInventory({
              customMedia: dedupeById(d.customMedia ?? []),
              chatAttachments: dedupeById(d.chatAttachments ?? []),
            });
            break;
          }
          case 'activity_logs': {
            const d = await ownerApi.fetchActivityLogs();
            setActivityLogs(d.entries ?? []);
            break;
          }
          case 'performance': {
            setPerformanceData(await ownerApi.fetchPerformanceMetrics());
            break;
          }
          case 'analytics': {
            const d = await ownerApi.fetchAnalyticsSummary();
            setAnalyticsData({ summary: d.summary, generatedAt: d.generatedAt });
            break;
          }
          case 'panels': {
            const [pRes, rRes] = await Promise.all([
              ownerApi.fetchOwnerPanels(),
              ownerApi.fetchOwnerRoles(''),
            ]);
            setPanels(dedupeById(pRes.panels ?? []));
            setRoles(dedupeById(rRes.roles ?? []));
            if (pRes.migration033Applied === false) setMigration033Missing(true);
            break;
          }
          case 'app_mgmt':
          case 'feature_flags': {
            const d = await ownerApi.fetchAppConfig();
            setAppConfig(d.config);
            if (d.migration033Applied === false) setMigration033Missing(true);
            break;
          }
          case 'groups':
          case 'polls': {
            const d = await ownerApi.fetchOwnerGroups();
            setGroups(dedupeById(d.groups ?? []));
            break;
          }
          case 'reports': {
            const d = await ownerApi.fetchOwnerReports();
            setReports({
              groupReports: dedupeById(d.groupReports ?? []),
              supportTickets: dedupeById(d.supportTickets ?? []),
            });
            break;
          }
          case 'shop': {
            setShopData(await ownerApi.fetchOwnerShop());
            break;
          }
          case 'economy': {
            const [eco, rep] = await Promise.all([
              ownerApi.fetchOwnerEconomy(),
              ownerApi.fetchOwnerCoinReport().catch(() => null),
            ]);
            setEconomy(eco);
            if (rep) setCoinReport({ report: rep.report, recentTransactions: rep.recentTransactions ?? [] });
            break;
          }
          case 'subscriptions': {
            const d = await ownerApi.fetchOwnerSubscriptions();
            setSubscriptions(dedupeById(d.subscriptions ?? []));
            break;
          }
          case 'announcements': {
            const d = await ownerApi.fetchOwnerAnnouncements();
            setAnnouncements(dedupeById(d.announcements ?? []));
            setAnnouncementHistory(dedupeById(d.history ?? []));
            if (d.migration033Applied === false) setMigration033Missing(true);
            break;
          }
          case 'new_year_event': {
            const res = await ownerApi.fetchOwnerNewYearConfig();
            setNyEventState({
              config: res.config,
              metrics: res.metrics,
              migration060Applied: res.migration060Applied,
              catalogDecorations: res.catalogDecorations ?? [],
              catalogEffects: res.catalogEffects ?? [],
            });
            break;
          }
          case 'official_board': {
            const res = await ownerApi.fetchOwnerOfficialBoard();
            setOfficialBoardState({
              config: res.config ?? null,
              previousConfig: res.previousConfig ?? null,
            });
            break;
          }
          case 'notifications':
            break;
          case 'app_logs': {
            const d = await ownerApi.fetchOwnerAppLogs({
              severity: logFilter,
              q: logQuery,
              from: logFrom,
              to: logTo,
              page: logPage,
              limit: 25,
            });
            setAppLogs(dedupeById(d.logs ?? []));
            setLogTotal(Number(d.total ?? 0));
            if (d.migration033Applied === false) setMigration033Missing(true);
            break;
          }
          case 'security_logs': {
            const d = await ownerApi.fetchOwnerSecurityLogs();
            setSecurityLogs(dedupeById(d.events ?? []));
            if (d.migration033Applied === false) setMigration033Missing(true);
            break;
          }
          case 'bot_activity': {
            if (groups.length === 0) {
              const g = await ownerApi.fetchOwnerGroups().catch(() => ({ groups: [] }));
              setGroups(dedupeById(g.groups ?? []));
            }
            break;
          }
          case 'audit': {
            const d = await ownerApi.fetchOwnerAuditLogs();
            setAuditLogs(dedupeById(d.logs ?? []));
            if (d.migration033Applied === false) setMigration033Missing(true);
            break;
          }
          case 'health': {
            setHealth(await ownerApi.fetchOwnerHealth());
            break;
          }
          case 'api_status': {
            const d = await ownerApi.fetchOwnerIntegrations();
            setIntegrations(dedupeByKey(d.integrations ?? [], (i: any) => i.id));
            break;
          }
          case 'db_status': {
            const d = await ownerApi.fetchOwnerDatabase();
            setDbTables(dedupeByKey(d.tables ?? [], (t: any) => t.table));
            break;
          }
          case 'backup': {
            const d = await ownerApi.fetchOwnerBackups();
            setBackups(dedupeById(d.backups ?? []));
            if (d.migration033Applied === false) setMigration033Missing(true);
            break;
          }
          case 'security_settings':
          case 'owner_settings': {
            const [legacyRes, advRes] = await Promise.all([
              ownerApi.fetchOwnerSettings(),
              ownerApi.fetchPlatformOwnerSettings().catch(() => null),
            ]);
            setOwnerSettings(legacyRes);
            if (advRes) setPlatformSettingsState(advRes);
            break;
          }
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load module data.');
      } finally {
        setLoading(false);
      }
    },
    [
      accessState,
      userSearch,
      userStatusFilter,
      userPage,
      roleSearch,
      roles.length,
      customTags.length,
      bansActiveOnly,
      mutesActiveOnly,
      messageConvFilter,
      friendsStatusFilter,
      logFilter,
      logQuery,
      logFrom,
      logTo,
      logPage,
    ]
  );

  useEffect(() => {
    if (accessState === 'authorized') {
      void loadSection(activeSection);
    }
  }, [accessState, activeSection, loadSection]);

  const handleExportLogs = async (format: 'csv' | 'json') => {
    try {
      const content = await ownerApi.exportOwnerAppLogs(format);
      const blob = new Blob([content], {
        type: format === 'json' ? 'application/json' : 'text/csv;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `flick-chat-app-logs.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`Exported safe diagnostic logs (${format.toUpperCase()}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed.');
    }
  };

  if (accessState === 'loading') {
    return (
      <div className="fixed inset-0 z-[150] bg-[#000000] text-white flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-sm rounded-[24px] border-[1.5px] border-white bg-[#0B0B0B] p-6 space-y-4 text-center">
          <BrandLogo size="sm" showWordmark={false} />
          <p className="font-display text-sm font-bold uppercase tracking-widest">
            Verifying Server Authorization
          </p>
          <SkeletonList rows={2} />
        </div>
      </div>
    );
  }

  if (accessState === 'denied' || accessState === 'error') {
    return (
      <div className="fixed inset-0 z-[150] bg-[#000000] text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="w-full max-w-md rounded-[24px] border-[1.5px] border-white bg-[#0B0B0B] p-8 space-y-4">
          <div className="w-16 h-16 mx-auto rounded-full bg-[#111111] border-[1.5px] border-white flex items-center justify-center">
            <Lock className="w-8 h-8 text-white" />
          </div>
          <h1 className="font-display text-xl font-bold uppercase tracking-wider">
            {accessState === 'denied' ? 'HTTP 403 — Access Denied' : 'Authorization Error'}
          </h1>
          <p className="text-xs text-[#DADADA] leading-relaxed">
            {accessState === 'denied'
              ? 'Only the verified application owner or an assigned administrator can access the FLICK CHAT Owner Control Panel. All checks are enforced server-side.'
              : accessError || 'Unable to reach the authorization server.'}
          </p>
          <button type="button" onClick={onClose} className={BTN_PRIMARY}>
            Return to Settings
          </button>
        </div>
      </div>
    );
  }

  const visibleSections = OWNER_SECTIONS.filter((sec) => {
    if (accessInfo?.isOwner) return true;
    return accessInfo?.permittedModules?.includes(sec.id);
  });

  const activeLabel = OWNER_SECTIONS.find((s) => s.id === activeSection)?.label ?? 'Owner Panel';

  return (
    <div className="fixed inset-0 z-[150] bg-[#000000] text-white flex flex-col overflow-hidden">
      {/* Top Header */}
      <header className="px-4 sm:px-6 h-16 border-b-[1.5px] border-white flex items-center justify-between gap-3 bg-[#000000] shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            aria-label="Toggle Owner Panel Menu"
            className="w-10 h-10 rounded-[16px] bg-[#111111] border-[1.5px] border-white flex items-center justify-center text-white cursor-pointer shrink-0 press-scale"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo size="sm" showWordmark={false} />
            <div className="min-w-0">
              <h1 className="font-display text-sm sm:text-base font-bold uppercase tracking-[0.12em] text-white truncate">
                Owner Control Panel
              </h1>
              <p className="text-[11px] text-[#DADADA] truncate">
                {activeLabel} · {accessInfo?.isOwner ? 'Verified Owner' : 'Authorized Admin'}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {(accessInfo?.isOwner || accessInfo?.permittedModules?.includes('owner_settings')) && (
            <button
              type="button"
              onClick={() => {
                setActiveSection('owner_settings');
                setDrawerOpen(false);
              }}
              aria-label="Open Owner Settings"
              className={`min-h-[40px] px-3 rounded-[16px] border-[1.5px] flex items-center gap-1.5 text-xs font-bold cursor-pointer press-scale transition ${
                activeSection === 'owner_settings'
                  ? 'bg-white text-black border-white'
                  : 'bg-[#111111] text-white border-white/75 hover:border-white'
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Settings</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadSection(activeSection)}
            aria-label="Refresh module"
            className="w-10 h-10 rounded-[16px] bg-[#111111] border-[1.5px] border-white/70 hover:border-white flex items-center justify-center text-white cursor-pointer press-scale"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Owner Panel"
            className="w-10 h-10 rounded-[16px] bg-[#111111] border-[1.5px] border-white flex items-center justify-center text-white cursor-pointer press-scale"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden relative">
        {/* Desktop Persistent Categorized Sidebar */}
        <aside
          aria-label="Owner Panel Desktop Navigation"
          className="hidden lg:flex w-72 h-full bg-[#000000] border-r-[1.5px] border-white flex-col overflow-y-auto shrink-0"
        >
          <div className="px-4 py-3 border-b border-white/25 flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#DADADA]">
              Modules ({visibleSections.length})
            </span>
          </div>
          <div className="p-2.5 space-y-3">
            {NAV_CATEGORY_ORDER.map((cat) => {
              const items = visibleSections.filter((s) => s.category === cat);
              if (items.length === 0) return null;
              return (
                <div key={cat} className="space-y-1">
                  <p className="px-3 pt-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#BDBDBD]">
                    {cat}
                  </p>
                  {items.map(({ id, label, Icon }) => {
                    const active = activeSection === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setActiveSection(id)}
                        className={`w-full px-3.5 py-2 rounded-[14px] text-xs font-semibold flex items-center justify-between transition cursor-pointer ${
                          active
                            ? 'bg-white text-black border border-white'
                            : 'bg-transparent text-white hover:bg-white/10 border border-transparent'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{label}</span>
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-75" />
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </aside>

        {/* Mobile Navigation Drawer */}
        <AnimatePresence>
          {drawerOpen && (
            <React.Fragment key="owner-drawer-content">
              <motion.div
                key="owner-drawer-overlay"
                initial={{ opacity: 0 }}
                animate={{ opacity: 0.7 }}
                exit={{ opacity: 0 }}
                onClick={() => setDrawerOpen(false)}
                className="absolute inset-0 bg-black z-20 lg:hidden"
              />
              <motion.nav
                key="owner-drawer-nav"
                aria-label="Owner Panel Navigation"
                initial={reducedMotion ? false : { x: -290, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={reducedMotion ? undefined : { x: -290, opacity: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="absolute lg:hidden z-30 w-72 h-full bg-[#000000] border-r-[1.5px] border-white flex flex-col overflow-y-auto shrink-0"
              >
                <div className="px-4 py-3 border-b border-white/25 flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#DADADA]">
                    Modules ({visibleSections.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    aria-label="Close menu"
                    className="lg:hidden text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-2.5 space-y-3">
                  {NAV_CATEGORY_ORDER.map((cat) => {
                    const items = visibleSections.filter((s) => s.category === cat);
                    if (items.length === 0) return null;
                    return (
                      <div key={cat} className="space-y-1">
                        <p className="px-3 pt-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#BDBDBD]">
                          {cat}
                        </p>
                        {items.map(({ id, label, Icon }) => {
                          const active = activeSection === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => {
                                setActiveSection(id);
                                setDrawerOpen(false);
                              }}
                              className={`w-full px-3.5 py-2 rounded-[14px] text-xs font-semibold flex items-center justify-between transition cursor-pointer ${
                                active
                                  ? 'bg-white text-black border border-white'
                                  : 'bg-transparent text-white hover:bg-white/10 border border-transparent'
                              }`}
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                <Icon className="w-4 h-4 shrink-0" />
                                <span className="truncate">{label}</span>
                              </span>
                              <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-75" />
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </motion.nav>
            </React.Fragment>
          )}
        </AnimatePresence>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#000000]">
          <div className="max-w-6xl mx-auto space-y-5 pb-20">
            {migration033Missing && (
              <div className="rounded-[20px] border-[1.5px] border-white bg-[#111111] px-4 py-3 text-xs text-white">
                Apply <span className="font-mono font-bold">supabase/migrations/033_owner_panel_rbac_logs.sql</span> in Supabase SQL Editor to enable full RBAC roles, admin panels, app config persistence, moderation history, and audit logging.
              </div>
            )}
            {migration038Missing && (
              <div className="rounded-[20px] border-[1.5px] border-white bg-[#111111] px-4 py-3 text-xs text-white">
                Apply <span className="font-mono font-bold">supabase/migrations/038_owner_economy_and_shard_plans.sql</span> in Supabase SQL Editor to enable atomic coin/shard grants, shard reward plans, and shard transaction history.
              </div>
            )}

            {errorMsg && (
              <div className="rounded-[20px] border-[1.5px] border-white bg-[#111111] px-4 py-3 text-xs text-white flex items-center justify-between gap-2">
                <span>{errorMsg}</span>
                <button type="button" onClick={() => setErrorMsg(null)} className="cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {activeSection === 'dashboard' && (
              <div className="space-y-5">
                {loading && !dashboard ? (
                  <SkeletonList rows={5} />
                ) : (
                  <>
                    <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
                      {[
                        { label: 'Total Users', value: dashboard?.metrics?.totalUsers },
                        { label: 'Online Users', value: dashboard?.metrics?.onlineUsers },
                        { label: 'Total Groups', value: dashboard?.metrics?.totalGroups },
                        { label: 'Total Messages', value: dashboard?.metrics?.totalMessages },
                        { label: 'Active (24h)', value: dashboard?.metrics?.activeSessions },
                      ].map((stat) => (
                        <div key={stat.label} className={CARD}>
                          <p className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
                            {stat.label}
                          </p>
                          <p className="font-display text-2xl sm:text-3xl font-bold text-white mt-2">
                            {stat.value === null || stat.value === undefined
                              ? '—'
                              : Number(stat.value).toLocaleString()}
                          </p>
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className={`${CARD} space-y-3`}>
                        <h2 className="font-display text-sm font-bold uppercase tracking-wider">
                          Connection &amp; Health Status
                        </h2>
                        {[
                          { label: 'Backend API', val: dashboard?.health?.backend ?? 'unknown' },
                          {
                            label: 'Database (Supabase)',
                            val: dashboard?.connected
                              ? `healthy (${dashboard.dbLatencyMs ?? 0}ms)`
                              : 'disconnected',
                          },
                          { label: 'Firebase Admin SDK', val: dashboard?.health?.firebaseAdmin ?? 'unknown' },
                          {
                            label: 'Maintenance Mode',
                            val: dashboard?.health?.maintenanceMode ? 'enabled' : 'disabled',
                          },
                        ].map((row) => (
                          <div key={row.label} className={`${INNER_CARD} flex items-center justify-between gap-2 text-xs`}>
                            <span className="font-semibold text-white">{row.label}</span>
                            <span className="px-2.5 py-1 rounded-full bg-white text-black font-bold text-[10px] uppercase">
                              {row.val}
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className={`${CARD} space-y-3`}>
                        <h2 className="font-display text-sm font-bold uppercase tracking-wider">
                          Recent Security Events
                        </h2>
                        {(dashboard?.recentSecurityEvents ?? []).length === 0 ? (
                          <p className="text-xs text-[#DADADA]">No security events recorded yet.</p>
                        ) : (
                          dedupeById(dashboard?.recentSecurityEvents ?? []).map((ev: any) => (
                            <div key={ev.id} className={`${INNER_CARD} text-xs space-y-1`}>
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-white">{ev.action}</span>
                                <span className="text-[10px] text-[#DADADA]">{formatDate(ev.created_at)}</span>
                              </div>
                              <p className="text-[#DADADA] truncate">
                                Target: {ev.target_type} {ev.target_id ? `(${ev.target_id})` : ''}
                              </p>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <div className={`${CARD} space-y-3`}>
                      <h2 className="font-display text-sm font-bold uppercase tracking-wider">
                        Recent Application Logs
                      </h2>
                      {(dashboard?.recentAppLogs ?? []).length === 0 ? (
                        <p className="text-xs text-[#DADADA]">No application logs recorded yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {dedupeById(dashboard?.recentAppLogs ?? []).map((log: any) => (
                            <div key={log.id} className={`${INNER_CARD} text-xs flex flex-wrap items-center justify-between gap-2`}>
                              <span className="font-mono text-white">
                                [{String(log.severity).toUpperCase()}] {log.source_module}: {log.message}
                              </span>
                              <span className="text-[10px] text-[#DADADA]">{formatDate(log.timestamp)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <OwnerAppInfoSection />
                  </>
                )}
              </div>
            )}

            {activeSection === 'users' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold uppercase">
                      User Management ({userTotal.toLocaleString()})
                    </h2>
                    <p className="text-xs text-[#DADADA]">
                      Search by username, email, or exact internal User ID.
                    </p>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setUserPage(1);
                      void loadSection('users');
                    }}
                    className="flex flex-wrap items-center gap-2 w-full lg:w-auto"
                  >
                    <div className="relative flex-1 sm:w-72">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#DADADA]" />
                      <input
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Username, email, or User ID..."
                        className={`${INPUT_CLS} pl-9`}
                      />
                    </div>
                    <select
                      value={userStatusFilter}
                      onChange={(e) => {
                        setUserStatusFilter(e.target.value as any);
                        setUserPage(1);
                      }}
                      className={`${INPUT_CLS} w-36`}
                      aria-label="Filter by account status"
                    >
                      <option value="all">All Statuses</option>
                      <option value="active">Active</option>
                      <option value="restricted">Restricted</option>
                      <option value="suspended">Suspended</option>
                    </select>
                    <button type="submit" className={BTN_PRIMARY}>Search</button>
                  </form>
                </div>

                {selectedUserDetail && (
                  <div className={`${CARD} space-y-4`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        {selectedUserDetail.user?.avatar_url ? (
                          <img
                            src={selectedUserDetail.user.avatar_url}
                            alt={selectedUserDetail.user?.display_name || 'Player'}
                            loading="lazy"
                            decoding="async"
                            className="w-11 h-11 rounded-[12px] object-cover border border-white/30 shrink-0"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-[12px] bg-[#181818] border border-white/30 flex items-center justify-center font-display font-bold text-sm text-white shrink-0">
                            {String(selectedUserDetail.user?.display_name || selectedUserDetail.user?.username || 'P').slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0 space-y-1">
                          <h3 className="font-display text-base font-bold uppercase text-white flex flex-wrap items-center gap-2">
                            <span>{selectedUserDetail.user?.display_name || 'Player'}</span>
                            <span className="text-xs font-sans font-normal text-[#DADADA]">
                              @{selectedUserDetail.user?.username || 'unknown'}
                            </span>
                            <StaffTeamBadge
                              isStaff={Boolean(selectedUserDetail.user?.is_staff)}
                              label={selectedUserDetail.user?.staff_badge_label}
                              compact
                            />
                            <ProfileTagBadge profile={selectedUserDetail.user} compact />
                          </h3>
                          {Array.isArray(selectedUserDetail.user?.assigned_roles) &&
                            selectedUserDetail.user.assigned_roles.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {selectedUserDetail.user.assigned_roles.map((r: any) => (
                                  <span
                                    key={r.id || r.name}
                                    className="px-2 py-0.5 rounded-[6px] bg-[#181818] border border-white/25 text-[10px] font-bold uppercase text-white"
                                  >
                                    {r.name}
                                  </span>
                                ))}
                              </div>
                            )}
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[11px] text-[#DADADA] break-all">
                              ID: {selectedUserDetail.user?.id}
                            </span>
                            {selectedUserDetail.user?.id && (
                              <CopyIdButton value={selectedUserDetail.user.id} onCopied={showToast} />
                            )}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedUserDetail(null)}
                        className="w-8 h-8 rounded-[12px] border border-white/40 flex items-center justify-center cursor-pointer"
                        aria-label="Close user details"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                      <div className={INNER_CARD}>
                        <p className="text-[10px] uppercase text-[#BDBDBD]">Coins</p>
                        <p className="font-mono text-base font-bold text-white">
                          {Number(selectedUserDetail.user?.coins ?? 0).toLocaleString()}
                        </p>
                      </div>
                      <div className={INNER_CARD}>
                        <p className="text-[10px] uppercase text-[#BDBDBD]">Shards</p>
                        <p className="font-mono text-base font-bold text-white">
                          {Number(selectedUserDetail.user?.shards ?? 0).toLocaleString()}
                        </p>
                      </div>
                      <div className={INNER_CARD}>
                        <p className="text-[10px] uppercase text-[#BDBDBD]">Status</p>
                        <p className="font-bold uppercase text-white">
                          {selectedUserDetail.user?.account_status || 'active'}
                        </p>
                      </div>
                      <div className={INNER_CARD}>
                        <p className="text-[10px] uppercase text-[#BDBDBD]">Joined</p>
                        <p className="text-[11px] text-white">
                          {formatDate(selectedUserDetail.user?.created_at)}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                      {accessInfo?.isOwner && (
                        <div className={INNER_CARD}>
                          <p className="text-[10px] uppercase text-[#BDBDBD]">Email (Owner Only)</p>
                          <p className="text-white truncate">{selectedUserDetail.user?.email || '—'}</p>
                        </div>
                      )}
                      <div className={INNER_CARD}>
                        <p className="text-[10px] uppercase text-[#BDBDBD]">Activity</p>
                        <p className="text-white">
                          {selectedUserDetail.activity?.messageCount ?? '—'} msgs · {selectedUserDetail.activity?.groupCount ?? '—'} groups
                        </p>
                      </div>
                      <div className={INNER_CARD}>
                        <p className="text-[10px] uppercase text-[#BDBDBD]">Last Seen</p>
                        <p className="text-white">{formatDate(selectedUserDetail.activity?.lastSeenAt || selectedUserDetail.user?.last_seen_at)}</p>
                      </div>
                    </div>

                    {accessInfo?.isOwner && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCoinActionMode('grant');
                            setPrefillGrantUser(selectedUserDetail.user);
                            setActiveSection('give_coins');
                          }}
                          className={BTN_PRIMARY}
                        >
                          <Coins className="w-3.5 h-3.5 inline mr-1.5" />
                          Give Coins
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCoinActionMode('deduct');
                            setPrefillGrantUser(selectedUserDetail.user);
                            setActiveSection('give_coins');
                          }}
                          className={BTN_OUTLINE}
                        >
                          <Coins className="w-3.5 h-3.5 inline mr-1.5" />
                          Deduct Coins
                        </button>
                        <button
                          type="button"
                          onClick={() => setGiftShardsTargetUser(selectedUserDetail.user)}
                          className={BTN_OUTLINE}
                        >
                          <Gift className="w-3.5 h-3.5 inline mr-1.5" />
                          GIFT SHARDS
                        </button>
                      </div>
                    )}

                    <p className="text-[11px] text-[#BDBDBD]">
                      Privacy protected: Passwords, hashes, tokens, private messages, and private credentials are never exposed.
                    </p>

                    {accessInfo?.isOwner && (
                      <div className="space-y-2">
                        <p className="text-[11px] font-bold uppercase text-[#DADADA]">
                          Transaction History ({(selectedUserDetail.transactions ?? []).length})
                        </p>
                        {(selectedUserDetail.transactions ?? []).length === 0 ? (
                          <p className="text-xs text-[#DADADA]">No coin or shard transactions recorded for this user.</p>
                        ) : (
                          <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                            {dedupeById(selectedUserDetail.transactions ?? []).map((tx: any) => (
                              <div key={tx.id} className={`${INNER_CARD} text-xs flex flex-wrap items-center justify-between gap-2`}>
                                <div className="min-w-0">
                                  <span className="font-bold text-white">{tx.txType}</span>
                                  <span className="text-[#DADADA]"> · {tx.reason || '—'}</span>
                                  <p className="text-[10px] text-[#BDBDBD] font-mono">{formatDate(tx.createdAt)}</p>
                                </div>
                                <span className="font-mono font-bold text-white shrink-0">
                                  {tx.currency === 'coins'
                                    ? `${tx.coinAmount > 0 ? '+' : ''}${Number(tx.coinAmount).toLocaleString()} Coins`
                                    : `${tx.shardAmount > 0 ? '+' : ''}${Number(tx.shardAmount).toLocaleString()} Shards`}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <input
                      value={modReason}
                      onChange={(e) => setModReason(e.target.value)}
                      placeholder="Moderation note / reason for next action..."
                      className={INPUT_CLS}
                    />
                    {selectedUserDetail.user?.id && (
                      <OwnerUserOfficialBadgesCard
                        userId={selectedUserDetail.user.id}
                        canManage={Boolean(accessInfo?.isOwner || accessInfo?.permissions?.['tags.manage'])}
                        onToast={showToast}
                      />
                    )}
                    <OwnerUserModerationControls
                      user={selectedUserDetail.user}
                      availableRoles={roles}
                      customTags={customTags}
                      isOwner={Boolean(accessInfo?.isOwner)}
                      canBan={Boolean(accessInfo?.isOwner || accessInfo?.permissions?.['users.ban'])}
                      canMute={Boolean(accessInfo?.isOwner || accessInfo?.permissions?.['users.mute'])}
                      canManageStaff={Boolean(accessInfo?.isOwner || accessInfo?.permissions?.['users.staff_badge'])}
                      canManageTags={Boolean(accessInfo?.isOwner || accessInfo?.permissions?.['tags.manage'])}
                      modReason={modReason}
                      onRefreshUser={async () => {
                        const refreshed = await ownerApi.fetchOwnerUserDetail(selectedUserDetail.user.id);
                        setSelectedUserDetail(refreshed);
                        await loadSection('users');
                      }}
                      onToast={showToast}
                      onError={setErrorMsg}
                      onConfirmDialog={setConfirmDialog}
                    />
                    <div className="space-y-2">
                      <p className="text-[11px] font-bold uppercase text-[#DADADA]">Moderation History</p>
                      {(selectedUserDetail.moderationHistory ?? []).length === 0 ? (
                        <p className="text-xs text-[#DADADA]">No moderation events recorded.</p>
                      ) : (
                        dedupeById(selectedUserDetail.moderationHistory ?? []).map((m: any) => (
                          <div key={m.id} className={`${INNER_CARD} text-xs`}>
                            <span className="font-bold uppercase">{m.action}</span> — {m.reason} ({formatDate(m.created_at)})
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {loading ? (
                  <SkeletonList rows={5} />
                ) : users.length === 0 ? (
                  <div className={`${CARD} text-center text-xs text-[#DADADA]`}>
                    No matching accounts found.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                    {users.map((u) => (
                      <div key={u.id} className={`${CARD} space-y-3`}>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            {u.avatar_url ? (
                              <img
                                src={u.avatar_url}
                                alt={u.display_name || 'Player'}
                                loading="lazy"
                                decoding="async"
                                className="w-9 h-9 rounded-[10px] object-cover border border-white/25 shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-[10px] bg-[#181818] border border-white/25 flex items-center justify-center font-display font-bold text-xs text-white shrink-0">
                                {String(u.display_name || u.username || 'P').slice(0, 1).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="font-display text-sm font-bold text-white truncate">
                                  {u.display_name || 'Player'}
                                </p>
                                <StaffTeamBadge isStaff={Boolean(u.is_staff)} label={u.staff_badge_label} compact />
                                <ProfileTagBadge profile={u} compact />
                              </div>
                              <p className="text-xs text-[#DADADA] truncate">
                                @{u.username || 'unknown'} · Joined {formatDate(u.created_at)}
                              </p>
                              {accessInfo?.isOwner && u.email && (
                                <p className="text-[11px] text-[#BDBDBD] truncate">{u.email}</p>
                              )}
                              <p className="font-mono text-[10px] text-[#BDBDBD] truncate">ID: {u.id}</p>
                            </div>
                          </div>
                          <span className="px-2.5 py-1 rounded-[12px] bg-white text-black font-bold text-[10px] uppercase shrink-0">
                            {u.account_status || 'active'}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2 text-[11px] font-mono">
                          <span className="px-2.5 py-1 rounded-[12px] bg-[#111111] border border-white/25 text-white">
                            Coins: {Number(u.coins ?? 0).toLocaleString()}
                          </span>
                          <span className="px-2.5 py-1 rounded-[12px] bg-[#111111] border border-white/25 text-white">
                            Shards: {Number(u.shards ?? 0).toLocaleString()}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const detail = await ownerApi.fetchOwnerUserDetail(u.id);
                                setSelectedUserDetail(detail);
                              } catch (err) {
                                setErrorMsg(err instanceof Error ? err.message : 'Unable to load user.');
                              }
                            }}
                            className={BTN_OUTLINE}
                          >
                            View Details
                          </button>
                          {accessInfo?.isOwner && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setCoinActionMode('grant');
                                  setPrefillGrantUser(u);
                                  setActiveSection('give_coins');
                                }}
                                className={BTN_OUTLINE}
                              >
                                + Coins
                              </button>
                              <button
                                type="button"
                                onClick={() => setGiftShardsTargetUser(u)}
                                className={BTN_OUTLINE}
                              >
                                <Gift className="w-3.5 h-3.5 inline mr-1.5" />
                                GIFT SHARDS
                              </button>
                            </>
                          )}
                          {u.account_status === 'suspended' ? (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDialog({
                                  title: 'Restore Account',
                                  message: `Restore @${u.username || u.display_name} to active status?`,
                                  confirmLabel: 'Restore',
                                  onConfirm: async () => {
                                    await ownerApi.moderateOwnerUser(u.id, 'restore', { reason: modReason });
                                    showToast('Account restored.');
                                    await loadSection('users');
                                  },
                                })
                              }
                              className={BTN_PRIMARY}
                            >
                              Restore
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDialog({
                                  title: 'Suspend Account',
                                  message: `Suspend @${u.username || u.display_name}? This action is recorded in the immutable audit log.`,
                                  confirmLabel: 'Suspend',
                                  onConfirm: async () => {
                                    await ownerApi.moderateOwnerUser(u.id, 'suspend', {
                                      reason: modReason || 'Suspended by verified owner',
                                    });
                                    showToast('Account suspended.');
                                    await loadSection('users');
                                  },
                                })
                              }
                              className={BTN_OUTLINE}
                            >
                              Suspend
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setRoleModalUser(u)}
                            className={`${BTN_OUTLINE} inline-flex items-center gap-1.5`}
                          >
                            <Shield className="w-3.5 h-3.5" />
                            Add Role
                          </button>
                          <button
                            type="button"
                            onClick={() => setTagModalUser(u)}
                            className={`${BTN_OUTLINE} inline-flex items-center gap-1.5`}
                          >
                            <Tag className="w-3.5 h-3.5" />
                            Add Tag
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    disabled={userPage <= 1}
                    onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                    className={BTN_OUTLINE}
                  >
                    Previous
                  </button>
                  <span className="text-xs text-[#DADADA]">
                    Page {userPage} of {userTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={userPage >= userTotalPages}
                    onClick={() => setUserPage((p) => p + 1)}
                    className={BTN_OUTLINE}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}

            {activeSection === 'give_coins' && accessInfo?.isOwner && (
              <div className="space-y-4">
                <OwnerCurrencyGrantSection
                  currency="coins"
                  initialMode={coinActionMode}
                  initialUser={prefillGrantUser}
                  onConsumeInitialUser={() => setPrefillGrantUser(null)}
                  onConfirmDialog={setConfirmDialog}
                  onToast={showToast}
                  onMigration038Missing={() => setMigration038Missing(true)}
                  onGranted={() => {
                    void ownerApi
                      .fetchOwnerCoinReport()
                      .then((rep) =>
                        setCoinReport({
                          report: rep.report,
                          recentTransactions: rep.recentTransactions ?? [],
                        })
                      )
                      .catch(() => null);
                  }}
                />
                <OwnerCoinReportsCard
                  report={coinReport.report}
                  recentTransactions={coinReport.recentTransactions}
                  onRefresh={() => {
                    void ownerApi
                      .fetchOwnerCoinReport()
                      .then((rep) =>
                        setCoinReport({
                          report: rep.report,
                          recentTransactions: rep.recentTransactions ?? [],
                        })
                      )
                      .catch(() => null);
                  }}
                />
              </div>
            )}

            {activeSection === 'gift_history' && accessInfo?.isOwner && (
              <OwnerGiftHistorySection
                onConfirmDialog={setConfirmDialog}
                onToast={showToast}
              />
            )}

            {activeSection === 'shard_plans' && accessInfo?.isOwner && (
              <OwnerShardPlansSection
                onConfirmDialog={setConfirmDialog}
                onToast={showToast}
                onMigration038Missing={() => setMigration038Missing(true)}
              />
            )}

            {activeSection === 'transactions' && accessInfo?.isOwner && (
              <OwnerTransactionsSection
                onMigration038Missing={() => setMigration038Missing(true)}
              />
            )}

            {(activeSection === 'roles' || activeSection === 'permissions') && (
              <OwnerRolesPermissionsSection
                mode={activeSection === 'permissions' ? 'permissions' : 'roles'}
                roles={roles}
                roleAssignments={roleAssignments}
                roleSearch={roleSearch}
                onRoleSearchChange={setRoleSearch}
                loading={loading}
                canManageRoles={Boolean(accessInfo?.isOwner || accessInfo?.permissions?.['roles.manage'])}
                onReload={() => loadSection(activeSection)}
                onOpenCustomTags={() => setActiveSection('custom_tags')}
                onToast={showToast}
                onError={setErrorMsg}
                onConfirmDialog={setConfirmDialog}
              />
            )}

            {activeSection === 'custom_tags' && (
              <OwnerCustomTagsManagerSection
                tags={customTags}
                loading={loading}
                canManage={Boolean(accessInfo?.isOwner || accessInfo?.permissions?.['tags.manage'])}
                onReload={() => loadSection('custom_tags')}
                onToast={showToast}
                onError={setErrorMsg}
                onConfirmDialog={setConfirmDialog}
              />
            )}

            {activeSection === 'staff' && (
              <OwnerStaffSection
                staff={staffList}
                canManageStaff={Boolean(accessInfo?.isOwner || accessInfo?.permissions?.['users.staff_badge'])}
                onReload={() => loadSection('staff')}
                onToast={showToast}
                onError={setErrorMsg}
              />
            )}

            {activeSection === 'bans' && (
              <OwnerBansSection
                bans={bans}
                shardRestrictions={shardRestrictions}
                activeOnly={bansActiveOnly}
                onToggleActiveOnly={(val) => {
                  setBansActiveOnly(val);
                }}
                onUnban={async (userId) => {
                  await ownerApi.unbanUser(userId, { reason: 'Lifted from Ban Management' });
                  showToast('User unbanned.');
                  await loadSection('bans');
                }}
                onShardUnban={async (userId) => {
                  await ownerApi.shardUnbanUser(userId, { reason: 'Revoked from Ban Management' });
                  showToast('Account-only Shard ban revoked.');
                  await loadSection('bans');
                }}
              />
            )}

            {activeSection === 'mutes' && (
              <OwnerMutesSection
                mutes={mutes}
                activeOnly={mutesActiveOnly}
                onToggleActiveOnly={(val) => {
                  setMutesActiveOnly(val);
                }}
                onUnmute={async (userId) => {
                  await ownerApi.unmuteUser(userId, { reason: 'Lifted from Mute Management' });
                  showToast('User unmuted.');
                  await loadSection('mutes');
                }}
              />
            )}

            {activeSection === 'chats' && (
              <OwnerChatsSection
                chats={chats}
                onFilter={async (q, type) => {
                  const res = await ownerApi.fetchChatsAdmin({ q, type });
                  setChats(dedupeById(res.chats ?? []));
                }}
                onInspectMessages={(conversationId) => {
                  setMessageConvFilter(conversationId);
                  setActiveSection('messages');
                }}
              />
            )}

            {activeSection === 'messages' && (
              <OwnerMessagesSection
                messages={adminMessages}
                initialConversationId={messageConvFilter}
                onSearch={async (q, conversationId) => {
                  setMessageConvFilter(conversationId);
                  const res = await ownerApi.fetchMessagesAdmin({ q, conversationId });
                  setAdminMessages(dedupeById(res.messages ?? []));
                }}
                onDeleteMessage={async (messageId, reason) => {
                  await ownerApi.deleteMessageAdmin(messageId, reason);
                  showToast('Message removed by moderation.');
                  await loadSection('messages');
                }}
                onConfirmDialog={setConfirmDialog}
              />
            )}

            {activeSection === 'friends' && (
              <OwnerFriendsSection
                friendships={friendships}
                statusFilter={friendsStatusFilter}
                onStatusFilterChange={setFriendsStatusFilter}
                onDeleteFriendship={async (id) => {
                  await ownerApi.deleteFriendshipAdmin(id);
                  showToast('Friendship record removed.');
                  await loadSection('friends');
                }}
                onConfirmDialog={setConfirmDialog}
              />
            )}

            {activeSection === 'media' && (
              <OwnerMediaSection
                customMedia={mediaInventory.customMedia}
                chatAttachments={mediaInventory.chatAttachments}
                onDeleteMedia={async (source, id) => {
                  await ownerApi.deleteMediaAdmin(source, id);
                  showToast('Media item removed.');
                  await loadSection('media');
                }}
                onConfirmDialog={setConfirmDialog}
              />
            )}

            {activeSection === 'activity_logs' && (
              <OwnerActivityLogsSection entries={activityLogs} />
            )}

            {activeSection === 'performance' && (
              <OwnerPerformanceSection data={performanceData} />
            )}

            {activeSection === 'analytics' && (
              <OwnerAnalyticsSection
                summary={analyticsData.summary}
                generatedAt={analyticsData.generatedAt}
              />
            )}

            {activeSection === 'panels' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-display text-lg font-bold uppercase">Panel Management</h2>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingPanel({
                        name: '',
                        description: '',
                        roleId: '',
                        permittedModules: ['dashboard', 'users', 'reports'],
                        isEnabled: true,
                      })
                    }
                    className={`${BTN_PRIMARY} flex items-center gap-1.5`}
                  >
                    <Plus className="w-4 h-4" /> Create Panel
                  </button>
                </div>

                {editingPanel && (
                  <div className={`${CARD} space-y-4`}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        value={editingPanel.name}
                        onChange={(e) => setEditingPanel({ ...editingPanel, name: e.target.value })}
                        placeholder="Panel Name"
                        className={INPUT_CLS}
                      />
                      <select
                        value={editingPanel.roleId}
                        onChange={(e) => setEditingPanel({ ...editingPanel, roleId: e.target.value })}
                        className={INPUT_CLS}
                      >
                        <option value="">Select Role...</option>
                        {roles
                          .filter((r) => !r.is_protected)
                          .map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                      </select>
                    </div>
                    <input
                      value={editingPanel.description}
                      onChange={(e) => setEditingPanel({ ...editingPanel, description: e.target.value })}
                      placeholder="Panel Description"
                      className={INPUT_CLS}
                    />
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {OWNER_SECTIONS.filter((s) => !OWNER_ONLY_UI_SECTIONS.has(s.id)).map((sec) => {
                        const checked = editingPanel.permittedModules.includes(sec.id);
                        return (
                          <label
                            key={sec.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-[14px] bg-[#000000] border border-white/25 text-xs cursor-pointer"
                          >
                            <span className="truncate">{sec.label}</span>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const next = e.target.checked
                                  ? [...editingPanel.permittedModules, sec.id]
                                  : editingPanel.permittedModules.filter((m) => m !== sec.id);
                                setEditingPanel({ ...editingPanel, permittedModules: next });
                              }}
                              className="w-4 h-4 accent-white"
                            />
                          </label>
                        );
                      })}
                    </div>
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setEditingPanel(null)} className={BTN_OUTLINE}>
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            if (editingPanel.id) {
                              await ownerApi.updateOwnerPanel(editingPanel.id, editingPanel);
                              showToast('Panel updated.');
                            } else {
                              await ownerApi.createOwnerPanel(editingPanel);
                              showToast('Panel created.');
                            }
                            setEditingPanel(null);
                            await loadSection('panels');
                          } catch (err) {
                            setErrorMsg(err instanceof Error ? err.message : 'Unable to save panel.');
                          }
                        }}
                        className={BTN_PRIMARY}
                      >
                        Save Panel
                      </button>
                    </div>
                  </div>
                )}

                {loading ? (
                  <SkeletonList rows={3} />
                ) : panels.length === 0 ? (
                  <div className={`${CARD} text-center text-xs text-[#DADADA]`}>
                    No additional administrative panels created yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {panels.map((p) => (
                      <div key={p.id} className={`${CARD} space-y-3`}>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-display text-sm font-bold text-white">{p.name}</p>
                            <p className="text-xs text-[#DADADA]">{p.description || p.slug}</p>
                            <p className="text-[11px] text-[#DADADA] mt-1">
                              Modules: {(p.permitted_modules ?? []).length} · Role: {p.admin_roles?.name || 'Unassigned'}
                            </p>
                          </div>
                          <span className="px-2.5 py-0.5 rounded-full bg-white text-black font-bold text-[10px] uppercase">
                            {p.is_enabled ? 'Enabled' : 'Disabled'}
                          </span>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await ownerApi.updateOwnerPanel(p.id, { isEnabled: !p.is_enabled });
                              await loadSection('panels');
                            }}
                            className={BTN_OUTLINE}
                          >
                            {p.is_enabled ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDialog({
                                title: 'Delete Panel',
                                message: `Delete panel "${p.name}"?`,
                                confirmLabel: 'Delete',
                                onConfirm: async () => {
                                  await ownerApi.deleteOwnerPanel(p.id);
                                  showToast('Panel deleted.');
                                  await loadSection('panels');
                                },
                              })
                            }
                            className={BTN_OUTLINE}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {(activeSection === 'app_mgmt' || activeSection === 'feature_flags') && (
              <div className={`${CARD} space-y-4`}>
                <h2 className="font-display text-lg font-bold uppercase">
                  {activeSection === 'app_mgmt' ? 'App Management' : 'Feature Flags'}
                </h2>
                {!appConfig ? (
                  <SkeletonList rows={4} />
                ) : activeSection === 'app_mgmt' ? (
                  <div className="space-y-4">
                    {[
                      { key: 'maintenance_mode', title: 'Maintenance Mode', desc: 'Restrict app access during planned maintenance.' },
                      { key: 'announcement_enabled', title: 'Announcement Banner', desc: 'Display the global banner inside the app.' },
                      { key: 'group_creation_enabled', title: 'Group Creation', desc: 'Allow users to create new groups and communities.' },
                      { key: 'registration_enabled', title: 'New User Registration', desc: 'Allow new account sign-ups.' },
                    ].map((row) => {
                      const val = Boolean(appConfig[row.key]);
                      return (
                        <div key={row.key} className={`${INNER_CARD} flex items-center justify-between gap-4`}>
                          <div>
                            <p className="text-sm font-bold text-white">{row.title}</p>
                            <p className="text-xs text-[#DADADA]">{row.desc}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setAppConfig({ ...appConfig, [row.key]: !val })}
                            className={val ? BTN_PRIMARY : BTN_OUTLINE}
                          >
                            {val ? 'ON' : 'OFF'}
                          </button>
                        </div>
                      );
                    })}
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold uppercase text-[#DADADA]">Announcement Banner Text</label>
                      <input
                        value={appConfig.announcement_banner || ''}
                        onChange={(e) => setAppConfig({ ...appConfig, announcement_banner: e.target.value })}
                        className={INPUT_CLS}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await ownerApi.updateAppConfig(appConfig);
                          setAppConfig(res.config);
                          showToast('Application configuration saved.');
                        } catch (err) {
                          setErrorMsg(err instanceof Error ? err.message : 'Unable to save config.');
                        }
                      }}
                      className={BTN_PRIMARY}
                    >
                      Save Configuration
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {Object.entries(appConfig.feature_flags || {}).map(([flagKey, enabled]) => (
                      <div key={flagKey} className={`${INNER_CARD} flex items-center justify-between gap-4`}>
                        <span className="font-mono text-xs text-white">{flagKey}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            const nextFlags = { ...appConfig.feature_flags, [flagKey]: !enabled };
                            const res = await ownerApi.updateAppConfig({ feature_flags: nextFlags });
                            setAppConfig(res.config);
                            showToast(`Updated ${flagKey}.`);
                          }}
                          className={enabled ? BTN_PRIMARY : BTN_OUTLINE}
                        >
                          {enabled ? 'ENABLED' : 'DISABLED'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeSection === 'groups' && (
              <div className={`${CARD} space-y-3`}>
                <h2 className="font-display text-lg font-bold uppercase">Groups Management</h2>
                {loading ? (
                  <SkeletonList rows={4} />
                ) : groups.length === 0 ? (
                  <p className="text-xs text-[#DADADA]">No groups found.</p>
                ) : (
                  groups.map((g) => (
                    <div key={g.id} className={`${INNER_CARD} flex items-center justify-between gap-3`}>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">{g.name || 'Unnamed Group'}</p>
                        <p className="text-xs text-[#DADADA]">{g.is_public ? 'Public' : 'Private'} · {formatDate(g.created_at)}</p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await ownerApi.updateOwnerGroup(g.id, { is_public: !g.is_public });
                          showToast('Updated group visibility.');
                          await loadSection('groups');
                        }}
                        className={BTN_OUTLINE}
                      >
                        {g.is_public ? 'Make Private' : 'Make Public'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            {activeSection === 'reports' && (
              <div className={`${CARD} space-y-4`}>
                <h2 className="font-display text-lg font-bold uppercase">Reports &amp; Moderation</h2>
                {loading ? (
                  <SkeletonList rows={4} />
                ) : reports.groupReports.length === 0 && reports.supportTickets.length === 0 ? (
                  <p className="text-xs text-[#DADADA]">No open reports or support tickets.</p>
                ) : (
                  <div className="space-y-2.5">
                    {dedupeById(reports.groupReports).map((rep) => (
                      <div key={`grp-${rep.id}`} className={`${INNER_CARD} flex items-center justify-between gap-3`}>
                        <div className="text-xs">
                          <p className="font-bold text-white">Group Report · {rep.reason}</p>
                          <p className="text-[#DADADA]">{rep.status} · {formatDate(rep.created_at)}</p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await ownerApi.updateOwnerReport(rep.id, 'group', 'resolved');
                            showToast('Report resolved.');
                            await loadSection('reports');
                          }}
                          className={BTN_OUTLINE}
                        >
                          Resolve
                        </button>
                      </div>
                    ))}
                    {dedupeById(reports.supportTickets).map((t) => (
                      <div key={`tkt-${t.id}`} className={`${INNER_CARD} flex items-center justify-between gap-3`}>
                        <div className="text-xs">
                          <p className="font-bold text-white">Ticket · {t.subject}</p>
                          <p className="text-[#DADADA]">{t.category} · {t.status}</p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await ownerApi.updateOwnerReport(t.id, 'support', 'resolved');
                            showToast('Ticket resolved.');
                            await loadSection('reports');
                          }}
                          className={BTN_OUTLINE}
                        >
                          Resolve
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeSection === 'shop' && (
              <div className={`${CARD} space-y-3`}>
                <h2 className="font-display text-lg font-bold uppercase">
                  Shop Management ({shopData?.decorations?.length ?? 0} Items)
                </h2>
                <p className="text-xs text-[#DADADA]">
                  Total owned decoration records: {shopData?.totalOwnedRecords ?? 0}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {dedupeById(shopData?.decorations ?? []).map((dec: any) => (
                    <div key={dec.id} className={`${INNER_CARD} flex items-center justify-between gap-2 text-xs`}>
                      <span className="font-bold text-white truncate">{dec.name}</span>
                      <span className="font-mono text-[#DADADA]">{dec.price_coins} Coins</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeSection === 'economy' && (
              <div className="space-y-4">
                <OwnerCoinReportsCard
                  report={coinReport.report}
                  recentTransactions={coinReport.recentTransactions}
                  onRefresh={() => void loadSection('economy')}
                />
                <div className={`${CARD} space-y-4`}>
                  <h2 className="font-display text-lg font-bold uppercase">Coins &amp; Economy</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className={INNER_CARD}>
                      <p className="text-[11px] uppercase text-[#DADADA]">Sampled Accounts</p>
                      <p className="font-display text-xl font-bold tabular-nums">{economy?.sampledAccounts ?? 0}</p>
                    </div>
                    <div className={INNER_CARD}>
                      <p className="text-[11px] uppercase text-[#DADADA]">Total Coins (Sampled)</p>
                      <p className="font-display text-xl font-bold tabular-nums">
                        {Number(economy?.totalCoinsSampled ?? 0).toLocaleString()}
                      </p>
                    </div>
                    <div className={INNER_CARD}>
                      <p className="text-[11px] uppercase text-[#DADADA]">Total Shards (Sampled)</p>
                      <p className="font-display text-xl font-bold tabular-nums">
                        {Number(economy?.totalShardsSampled ?? 0).toLocaleString()}
                      </p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <p className="text-[11px] font-bold uppercase text-[#DADADA]">Recent Coin Ledger</p>
                    {dedupeById(economy?.recentTransactions ?? []).map((tx: any) => (
                      <div key={tx.id} className={`${INNER_CARD} flex items-center justify-between text-xs`}>
                        <span>{tx.tx_type} ({tx.source_type})</span>
                        <span className="font-mono font-bold tabular-nums">{tx.amount > 0 ? `+${tx.amount}` : tx.amount}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeSection === 'subscriptions' && (
              <div className={`${CARD} space-y-3`}>
                <h2 className="font-display text-lg font-bold uppercase">Subscriptions</h2>
                {subscriptions.length === 0 ? (
                  <p className="text-xs text-[#DADADA]">No active subscription records.</p>
                ) : (
                  subscriptions.map((s) => (
                    <div key={s.id} className={`${INNER_CARD} flex flex-wrap items-center justify-between gap-2 text-xs`}>
                      <div>
                        <span className="font-bold">{s.tier} · {s.plan_id}</span>
                        <p className="text-[10px] text-[#BDBDBD] font-mono">
                          Started {formatDate(s.started_at)} · Updated {formatDate(s.updated_at)}
                        </p>
                      </div>
                      <span className="uppercase font-bold">{s.status}</span>
                    </div>
                  ))
                )}
              </div>
            )}

            {activeSection === 'announcements' && (
              <OwnerAnnouncementsSection
                announcements={announcements}
                history={announcementHistory}
                onRefresh={() => loadSection('announcements')}
                onToast={showToast}
                onError={setErrorMsg}
                onConfirmDialog={setConfirmDialog}
              />
            )}

            {activeSection === 'boosts' && <OwnerBoostsSection />}

            {activeSection === 'polls' && (
              <OwnerPollsSection
                servers={groups.map((g) => ({
                  id: String(g.id),
                  name: String(g.name || 'Unnamed Server'),
                  icon_url: (g.icon_url as string | null) || null,
                }))}
                onNotify={showToast}
              />
            )}

            {activeSection === 'new_year_event' && (
              <OwnerNewYearEventSection
                config={nyEventState.config}
                metrics={nyEventState.metrics}
                migration060Applied={nyEventState.migration060Applied}
                catalogDecorations={nyEventState.catalogDecorations}
                catalogEffects={nyEventState.catalogEffects}
                loading={loading}
                onRefresh={() => loadSection('new_year_event')}
                onSave={async (patch) => {
                  try {
                    const updated = await ownerApi.updateOwnerNewYearConfig(patch);
                    setNyEventState((prev) => ({
                      ...prev,
                      config: updated.config,
                      metrics: updated.metrics,
                      migration060Applied: updated.migration060Applied,
                    }));
                    showToast('New Year 2027 Event configuration saved.');
                  } catch (err) {
                    setErrorMsg(
                      err instanceof Error
                        ? err.message
                        : 'Unable to save New Year 2027 Event configuration.'
                    );
                  }
                }}
              />
            )}

            {activeSection === 'official_board' && (
              <OwnerOfficialBoardSection
                config={officialBoardState.config}
                previousConfig={officialBoardState.previousConfig}
                loading={loading}
                onUpdated={setOfficialBoardState}
                onToast={showToast}
                onError={setErrorMsg}
              />
            )}

            {activeSection === 'notifications' && (
              <div className={`${CARD} space-y-4`}>
                <h2 className="font-display text-lg font-bold uppercase">Notification Broadcast</h2>
                <input value={notifTitle} onChange={(e) => setNotifTitle(e.target.value)} placeholder="Notification title" className={INPUT_CLS} />
                <textarea value={notifBody} onChange={(e) => setNotifBody(e.target.value)} rows={3} placeholder="Notification body" className={INPUT_CLS} />
                <button
                  type="button"
                  onClick={() =>
                    setConfirmDialog({
                      title: 'Send System Notification',
                      message: 'Send this system notification to active registered users?',
                      confirmLabel: 'Send',
                      onConfirm: async () => {
                        const res = await ownerApi.sendOwnerBroadcast({ title: notifTitle, body: notifBody });
                        setNotifTitle('');
                        setNotifBody('');
                        showToast(`Sent notification to ${res.sent} account(s).`);
                      },
                    })
                  }
                  className={BTN_PRIMARY}
                  disabled={!notifTitle.trim() || !notifBody.trim()}
                >
                  Send Broadcast
                </button>
              </div>
            )}

            {activeSection === 'app_logs' && (
              <div className={`${CARD} space-y-4`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-lg font-bold uppercase">App Logs ({logTotal})</h2>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => void handleExportLogs('csv')} className={`${BTN_OUTLINE} flex items-center gap-1.5`}>
                      <Download className="w-4 h-4" /> CSV
                    </button>
                    <button type="button" onClick={() => void handleExportLogs('json')} className={`${BTN_OUTLINE} flex items-center gap-1.5`}>
                      <Download className="w-4 h-4" /> JSON
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(['all', 'info', 'warning', 'error', 'critical'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => {
                        setLogFilter(lvl);
                        setLogPage(1);
                      }}
                      className={logFilter === lvl ? BTN_PRIMARY : BTN_OUTLINE}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input value={logQuery} onChange={(e) => setLogQuery(e.target.value)} placeholder="Search module / code / message..." className={INPUT_CLS} />
                  <input type="date" value={logFrom} onChange={(e) => setLogFrom(e.target.value)} className={INPUT_CLS} />
                  <input type="date" value={logTo} onChange={(e) => setLogTo(e.target.value)} className={INPUT_CLS} />
                </div>
                {loading ? (
                  <SkeletonList rows={4} />
                ) : appLogs.length === 0 ? (
                  <p className="text-xs text-[#DADADA]">No safe diagnostic logs match your filters.</p>
                ) : (
                  <div className="space-y-2">
                    {appLogs.map((l) => (
                      <div key={l.id} className={`${INNER_CARD} font-mono text-xs space-y-1`}>
                        <div className="flex flex-wrap justify-between gap-2 text-white font-bold">
                          <span>[{String(l.severity).toUpperCase()}] {l.category} / {l.source_module} {l.error_code ? `(${l.error_code})` : ''}</span>
                          <span className="text-[10px] text-[#DADADA]">{formatDate(l.timestamp)}</span>
                        </div>
                        <p className="text-[#DADADA]">{l.message}</p>
                        {l.request_id && <p className="text-[10px] text-[#DADADA]">Request ID: {l.request_id}</p>}
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex justify-between items-center pt-2">
                  <button type="button" disabled={logPage <= 1} onClick={() => setLogPage((p) => Math.max(1, p - 1))} className={BTN_OUTLINE}>
                    Previous
                  </button>
                  <span className="text-xs text-[#DADADA]">Page {logPage}</span>
                  <button type="button" disabled={appLogs.length < 25} onClick={() => setLogPage((p) => p + 1)} className={BTN_OUTLINE}>
                    Next
                  </button>
                </div>
              </div>
            )}

            {activeSection === 'security_logs' && (
              <div className={`${CARD} space-y-3`}>
                <h2 className="font-display text-lg font-bold uppercase">Security Logs</h2>
                {securityLogs.length === 0 ? (
                  <p className="text-xs text-[#DADADA]">No security log entries yet.</p>
                ) : (
                  securityLogs.map((ev) => (
                    <div key={ev.id} className={`${INNER_CARD} text-xs font-mono space-y-1`}>
                      <div className="flex justify-between">
                        <span className="font-bold">{ev.error_code || ev.severity}</span>
                        <span className="text-[#DADADA]">{formatDate(ev.timestamp)}</span>
                      </div>
                      <p className="text-[#DADADA]">{ev.message}</p>
                    </div>
                  ))
                )}
              </div>
            )}

            {activeSection === 'bot_activity' && (
              <OwnerBotActivitySection
                groups={groups}
                onToast={showToast}
                onError={setErrorMsg}
              />
            )}

            {activeSection === 'audit' && (
              <div className={`${CARD} space-y-3`}>
                <h2 className="font-display text-lg font-bold uppercase">Audit History (Append-Only)</h2>
                {auditLogs.length === 0 ? (
                  <p className="text-xs text-[#DADADA]">No audit entries recorded yet.</p>
                ) : (
                  auditLogs.map((a) => (
                    <div key={a.id} className={`${INNER_CARD} text-xs space-y-1`}>
                      <div className="flex justify-between gap-2">
                        <span className="font-bold">{a.action}</span>
                        <span className="text-[#DADADA]">{formatDate(a.created_at)}</span>
                      </div>
                      <p className="text-[#DADADA]">
                        Actor: {a.actor_uid?.slice(0, 12)}... · Target: {a.target_type} {a.target_id || ''}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}

            {activeSection === 'health' && (
              <div className={`${CARD} space-y-3`}>
                <h2 className="font-display text-lg font-bold uppercase">System Health</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className={INNER_CARD}>Status: <strong>{health?.status || '—'}</strong></div>
                  <div className={INNER_CARD}>Node: <strong>{health?.nodeVersion || '—'}</strong></div>
                  <div className={INNER_CARD}>Uptime: <strong>{health?.uptimeSeconds ?? 0}s</strong></div>
                  <div className={INNER_CARD}>Heap Used: <strong>{health?.memoryMb?.heapUsed ?? 0} MB</strong></div>
                  <div className={INNER_CARD}>DB Connected: <strong>{health?.database?.connected ? 'YES' : 'NO'}</strong></div>
                  <div className={INNER_CARD}>DB Latency: <strong>{health?.database?.latencyMs ?? 0} ms</strong></div>
                </div>
              </div>
            )}

            {activeSection === 'api_status' && (
              <div className={`${CARD} space-y-3`}>
                <h2 className="font-display text-lg font-bold uppercase">API &amp; Integrations Status</h2>
                {integrations.map((i) => (
                  <div key={i.id} className={`${INNER_CARD} flex items-center justify-between text-xs`}>
                    <span className="font-bold">{i.name}</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-white text-black font-bold text-[10px] uppercase">
                      {i.mode}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {activeSection === 'db_status' && (
              <div className={`${CARD} space-y-3`}>
                <h2 className="font-display text-lg font-bold uppercase">Database Status</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {dbTables.map((t) => (
                    <div key={t.table} className={`${INNER_CARD} flex items-center justify-between text-xs`}>
                      <span className="font-mono">{t.table}</span>
                      <span>{t.available ? `${t.rowCount ?? 0} rows` : 'Unavailable'}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeSection === 'backup' && (
              <div className={`${CARD} space-y-4`}>
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-bold uppercase">Backup Status</h2>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await ownerApi.recordBackupSnapshot();
                        showToast('Metadata snapshot recorded.');
                        await loadSection('backup');
                      } catch (err) {
                        setErrorMsg(err instanceof Error ? err.message : 'Unable to record snapshot.');
                      }
                    }}
                    className={BTN_PRIMARY}
                  >
                    Record Snapshot
                  </button>
                </div>
                {backups.length === 0 ? (
                  <p className="text-xs text-[#DADADA]">No backup snapshots recorded yet.</p>
                ) : (
                  backups.map((b) => (
                    <div key={b.id} className={`${INNER_CARD} text-xs flex justify-between`}>
                      <span>{b.backup_type} · {b.status}</span>
                      <span className="text-[#DADADA]">{formatDate(b.created_at)}</span>
                    </div>
                  ))
                )}
              </div>
            )}

            {(activeSection === 'owner_settings' || activeSection === 'security_settings') && (
              <OwnerAdvancedSettingsSection
                focusMode={activeSection === 'security_settings' ? 'security' : 'all'}
                initialSettings={platformSettingsState.settings}
                version={platformSettingsState.version}
                updatedAt={platformSettingsState.updatedAt}
                legacyEnvSettings={activeSection === 'owner_settings' ? ownerSettings : undefined}
                historyEntries={settingsHistory}
                onLoadHistory={async () => {
                  const res = await ownerApi.fetchOwnerSettingsHistory();
                  setSettingsHistory(res.history ?? []);
                }}
                activeProfileId={profile.id}
                onSave={async (nextSettings) => {
                  try {
                    const updated = await ownerApi.updatePlatformOwnerSettings(nextSettings);
                    setPlatformSettingsState(updated);
                    showToast(`Saved platform settings (v${updated.version}).`);
                  } catch (err) {
                    setErrorMsg(err instanceof Error ? err.message : 'Unable to save settings.');
                  }
                }}
                onResetDefaults={async () => {
                  const reset = await ownerApi.resetPlatformOwnerSettings();
                  setPlatformSettingsState(reset);
                  showToast('Restored default owner settings.');
                }}
                onConfirmDialog={setConfirmDialog}
              />
            )}
          </div>
        </main>
      </div>

      {/* Confirmation Dialog */}
      <AnimatePresence>
        {confirmDialog && (
          <motion.div
            key="owner-confirm-dialog"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[170] bg-black/85 flex items-center justify-center p-4"
            onClick={() => setConfirmDialog(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-[24px] bg-[#000000] border-[1.5px] border-white p-6 space-y-4"
            >
              <h3 className="font-display text-base font-bold uppercase">{confirmDialog.title}</h3>
              <p className="text-xs text-[#DADADA] leading-relaxed">{confirmDialog.message}</p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setConfirmDialog(null)} className={BTN_OUTLINE}>
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const action = confirmDialog.onConfirm;
                    setConfirmDialog(null);
                    try {
                      await action();
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : 'Action failed.');
                    }
                  }}
                  className={BTN_PRIMARY}
                >
                  {confirmDialog.confirmLabel}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key="owner-toast"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[180] px-5 py-3 rounded-[20px] bg-white text-black font-bold text-xs shadow-2xl"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
      {/* User Management Quick Role & Tag Modals */}
      {roleModalUser && (
        <OwnerAssignRoleModal
          user={roleModalUser}
          availableRoles={roles}
          isOwnerViewer={Boolean(accessInfo?.isOwner)}
          onClose={() => setRoleModalUser(null)}
          onSaved={async (msg) => {
            showToast(msg);
            if (selectedUserDetail?.user?.id === roleModalUser.id) {
              const refreshed = await ownerApi.fetchOwnerUserDetail(roleModalUser.id).catch(() => null);
              if (refreshed) setSelectedUserDetail(refreshed);
            }
            await loadSection('users');
          }}
        />
      )}

      {tagModalUser && (
        <OwnerAssignTagModal
          user={tagModalUser}
          savedPresets={customTags}
          onClose={() => setTagModalUser(null)}
          onPresetsChanged={async () => {
            const tRes = await ownerApi.fetchOwnerCustomTags().catch(() => null);
            if (tRes?.customTags) setCustomTags(dedupeById(tRes.customTags));
          }}
          onSaved={async (msg) => {
            showToast(msg);
            if (selectedUserDetail?.user?.id === tagModalUser.id) {
              const refreshed = await ownerApi.fetchOwnerUserDetail(tagModalUser.id).catch(() => null);
              if (refreshed) setSelectedUserDetail(refreshed);
            }
            await loadSection('users');
          }}
        />
      )}

      <GiftShardsPlanModal
        open={Boolean(giftShardsTargetUser)}
        initialUser={giftShardsTargetUser}
        availableUsers={users}
        onClose={() => setGiftShardsTargetUser(null)}
        onGifted={async (res) => {
          showToast(
            `Gifted ${res.gift.plan_name} (${Number(res.gift.shards_quantity).toLocaleString()} Shards) to @${res.gift.recipient_username}.`
          );
          if (selectedUserDetail?.user?.id === res.gift.recipient_id) {
            const refreshed = await ownerApi.fetchOwnerUserDetail(res.gift.recipient_id).catch(() => null);
            if (refreshed) setSelectedUserDetail(refreshed);
          }
          await loadSection('users');
        }}
      />
    </div>
  );
};
