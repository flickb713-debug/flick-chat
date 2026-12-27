import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Bell,
  ChevronDown,
  ChevronRight,
  Coins,
  Database,
  Download,
  FileText,
  Flag,
  Gem,
  Gift,
  Key,
  Layers,
  Lock,
  Megaphone,
  Menu,
  Receipt,
  RefreshCw,
  Search,
  Server,
  Settings,
  Shield,
  ShieldAlert,
  ShoppingBag,
  Sliders,
  Terminal,
  Trash2,
  Users,
  X,
  Plus,
} from 'lucide-react';
import { BrandLogo } from '../BrandLogo';
import { dedupeById, dedupeByKey } from '../../lib/dedupe';
import * as ownerApi from '../../services/ownerApi';
import type { Profile } from '../../types/flick';
import {
  CopyIdButton,
  OwnerCurrencyGrantSection,
  OwnerShardPlansSection,
  OwnerTransactionsSection,
  type SelectedOwnerUser,
} from './OwnerEconomySections';

interface OwnerPanelDashboardProps {
  profile: Profile;
  reducedMotion?: boolean;
  onClose: () => void;
}

type OwnerSection =
  | 'dashboard'
  | 'users'
  | 'give_coins'
  | 'give_shards'
  | 'shard_plans'
  | 'transactions'
  | 'audit'
  | 'roles'
  | 'panels'
  | 'app_mgmt'
  | 'groups'
  | 'reports'
  | 'shop'
  | 'economy'
  | 'subscriptions'
  | 'announcements'
  | 'notifications'
  | 'app_logs'
  | 'security_logs'
  | 'health'
  | 'feature_flags'
  | 'api_status'
  | 'db_status'
  | 'backup'
  | 'owner_settings';

const PRIMARY_SECTIONS: OwnerSection[] = [
  'dashboard',
  'users',
  'give_coins',
  'give_shards',
  'shard_plans',
  'transactions',
  'audit',
];

const OWNER_ONLY_UI_SECTIONS = new Set<OwnerSection>([
  'give_coins',
  'give_shards',
  'shard_plans',
  'transactions',
  'owner_settings',
]);

const OWNER_SECTIONS: Array<{ id: OwnerSection; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Overview', Icon: Activity },
  { id: 'users', label: 'Users', Icon: Users },
  { id: 'give_coins', label: 'Give Coins', Icon: Coins },
  { id: 'give_shards', label: 'Give Shards', Icon: Gem },
  { id: 'shard_plans', label: 'Shards Plans', Icon: Gift },
  { id: 'transactions', label: 'Transactions', Icon: Receipt },
  { id: 'audit', label: 'Audit Logs', Icon: FileText },
  { id: 'roles', label: 'Roles & Permissions', Icon: Shield },
  { id: 'panels', label: 'Panel Management', Icon: Layers },
  { id: 'app_mgmt', label: 'App Management', Icon: Sliders },
  { id: 'groups', label: 'Groups Management', Icon: Users },
  { id: 'reports', label: 'Reports & Moderation', Icon: ShieldAlert },
  { id: 'shop', label: 'Shop Management', Icon: ShoppingBag },
  { id: 'economy', label: 'Coins & Economy', Icon: Coins },
  { id: 'subscriptions', label: 'Subscriptions', Icon: Key },
  { id: 'announcements', label: 'Announcements', Icon: Megaphone },
  { id: 'notifications', label: 'Notifications', Icon: Bell },
  { id: 'app_logs', label: 'App Logs', Icon: Terminal },
  { id: 'security_logs', label: 'Security Logs', Icon: Lock },
  { id: 'health', label: 'System Health', Icon: Activity },
  { id: 'feature_flags', label: 'Feature Flags', Icon: Flag },
  { id: 'api_status', label: 'API & Integrations Status', Icon: Server },
  { id: 'db_status', label: 'Database Status', Icon: Database },
  { id: 'backup', label: 'Backup Status', Icon: Server },
  { id: 'owner_settings', label: 'Owner Settings', Icon: Settings },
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

  const [roles, setRoles] = useState<any[]>([]);
  const [roleAssignments, setRoleAssignments] = useState<any[]>([]);
  const [roleSearch, setRoleSearch] = useState('');
  const [permCatalog, setPermCatalog] = useState<Record<string, string[]>>({});
  const [editingRole, setEditingRole] = useState<{
    id?: string;
    name: string;
    description: string;
    permissions: Record<string, boolean>;
  } | null>(null);
  const [expandedCats, setExpandedCats] = useState<Record<string, boolean>>({});
  const [assignRoleUserId, setAssignRoleUserId] = useState('');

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
  const [newAnnTitle, setNewAnnTitle] = useState('');
  const [newAnnBody, setNewAnnBody] = useState('');
  const [newAnnCat, setNewAnnCat] = useState('general');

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
          if (info.permissionCatalog) setPermCatalog(info.permissionCatalog);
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
            const d = await ownerApi.fetchOwnerUsers({
              q: userSearch,
              status: userStatusFilter,
              page: userPage,
              limit: 20,
            });
            setUsers(dedupeById(d.users ?? []));
            setUserTotal(Number(d.total ?? 0));
            setUserTotalPages(Number(d.totalPages ?? 1));
            if (d.migration033Applied === false) setMigration033Missing(true);
            break;
          }
          case 'give_coins':
          case 'give_shards':
          case 'shard_plans':
          case 'transactions':
            break;
          case 'roles': {
            const d = await ownerApi.fetchOwnerRoles(roleSearch);
            setRoles(dedupeById(d.roles ?? []));
            setRoleAssignments(dedupeById(d.assignments ?? []));
            if (d.permissionCatalog) setPermCatalog(d.permissionCatalog);
            if (d.migration033Applied === false) setMigration033Missing(true);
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
          case 'groups': {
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
            setEconomy(await ownerApi.fetchOwnerEconomy());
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
            if (d.migration033Applied === false) setMigration033Missing(true);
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
          case 'owner_settings': {
            setOwnerSettings(await ownerApi.fetchOwnerSettings());
            break;
          }
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load module data.');
      } finally {
        setLoading(false);
      }
    },
    [accessState, userSearch, userStatusFilter, userPage, roleSearch, logFilter, logQuery, logFrom, logTo, logPage]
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
        {/* Navigation Drawer */}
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
                className="absolute lg:relative z-30 w-72 h-full bg-[#000000] border-r-[1.5px] border-white flex flex-col overflow-y-auto shrink-0"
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
                <div className="p-2.5 space-y-1">
                  {visibleSections
                    .filter((s) => PRIMARY_SECTIONS.includes(s.id))
                    .map(({ id, label, Icon }) => {
                      const active = activeSection === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            setActiveSection(id);
                            setDrawerOpen(false);
                          }}
                          className={`w-full px-3.5 py-2.5 rounded-[16px] text-xs font-semibold flex items-center justify-between transition cursor-pointer ${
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
                  {visibleSections.some((s) => !PRIMARY_SECTIONS.includes(s.id)) && (
                    <div className="pt-3 mt-2 border-t border-white/15 space-y-1">
                      <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#BDBDBD]">
                        System &amp; Moderation
                      </p>
                      {visibleSections
                        .filter((s) => !PRIMARY_SECTIONS.includes(s.id))
                        .map(({ id, label, Icon }) => {
                          const active = activeSection === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => {
                                setActiveSection(id);
                                setDrawerOpen(false);
                              }}
                              className={`w-full px-3.5 py-2.5 rounded-[16px] text-xs font-semibold flex items-center justify-between transition cursor-pointer ${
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
                  )}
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
                      <div className="min-w-0 space-y-1">
                        <h3 className="font-display text-base font-bold uppercase text-white">
                          {selectedUserDetail.user?.display_name || 'Player'}{' '}
                          <span className="text-xs font-sans font-normal text-[#DADADA]">
                            @{selectedUserDetail.user?.username || 'unknown'}
                          </span>
                        </h3>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] text-[#DADADA] break-all">
                            ID: {selectedUserDetail.user?.id}
                          </span>
                          {selectedUserDetail.user?.id && (
                            <CopyIdButton value={selectedUserDetail.user.id} onCopied={showToast} />
                          )}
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
                            setPrefillGrantUser(selectedUserDetail.user);
                            setActiveSection('give_shards');
                          }}
                          className={BTN_OUTLINE}
                        >
                          <Gem className="w-3.5 h-3.5 inline mr-1.5" />
                          Give Shards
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
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-display text-sm font-bold text-white truncate">
                              {u.display_name || 'Player'}
                            </p>
                            <p className="text-xs text-[#DADADA] truncate">
                              @{u.username || 'unknown'} · Joined {formatDate(u.created_at)}
                            </p>
                            {accessInfo?.isOwner && u.email && (
                              <p className="text-[11px] text-[#BDBDBD] truncate">{u.email}</p>
                            )}
                            <p className="font-mono text-[10px] text-[#BDBDBD] truncate">ID: {u.id}</p>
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
                                  setPrefillGrantUser(u);
                                  setActiveSection('give_coins');
                                }}
                                className={BTN_OUTLINE}
                              >
                                + Coins
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setPrefillGrantUser(u);
                                  setActiveSection('give_shards');
                                }}
                                className={BTN_OUTLINE}
                              >
                                + Shards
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
              <OwnerCurrencyGrantSection
                currency="coins"
                initialUser={prefillGrantUser}
                onConsumeInitialUser={() => setPrefillGrantUser(null)}
                onConfirmDialog={setConfirmDialog}
                onToast={showToast}
                onMigration038Missing={() => setMigration038Missing(true)}
              />
            )}

            {activeSection === 'give_shards' && accessInfo?.isOwner && (
              <OwnerCurrencyGrantSection
                currency="shards"
                initialUser={prefillGrantUser}
                onConsumeInitialUser={() => setPrefillGrantUser(null)}
                onConfirmDialog={setConfirmDialog}
                onToast={showToast}
                onMigration038Missing={() => setMigration038Missing(true)}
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

            {activeSection === 'roles' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-lg font-bold uppercase">Roles &amp; Permissions</h2>
                  <div className="flex items-center gap-2">
                    <input
                      value={roleSearch}
                      onChange={(e) => setRoleSearch(e.target.value)}
                      placeholder="Search roles..."
                      className={`${INPUT_CLS} w-44`}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setEditingRole({ name: '', description: '', permissions: {} })
                      }
                      className={`${BTN_PRIMARY} flex items-center gap-1.5`}
                    >
                      <Plus className="w-4 h-4" /> New Role
                    </button>
                  </div>
                </div>

                {editingRole && (
                  <div className={`${CARD} space-y-4`}>
                    <h3 className="font-display text-sm font-bold uppercase">
                      {editingRole.id ? 'Edit Role' : 'Create Custom Role'}
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        value={editingRole.name}
                        onChange={(e) => setEditingRole({ ...editingRole, name: e.target.value })}
                        placeholder="Role Name"
                        className={INPUT_CLS}
                      />
                      <input
                        value={editingRole.description}
                        onChange={(e) => setEditingRole({ ...editingRole, description: e.target.value })}
                        placeholder="Description"
                        className={INPUT_CLS}
                      />
                    </div>
                    <div className="space-y-2">
                      {Object.entries(permCatalog).map(([cat, perms]) => {
                        const open = expandedCats[cat] ?? true;
                        return (
                          <div key={cat} className={INNER_CARD}>
                            <button
                              type="button"
                              onClick={() => setExpandedCats((prev) => ({ ...prev, [cat]: !open }))}
                              className="w-full flex items-center justify-between text-xs font-bold uppercase tracking-wider cursor-pointer"
                            >
                              <span>{cat}</span>
                              <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
                            </button>
                            {open && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-3">
                                {Array.from(new Set(perms)).map((p) => {
                                  const checked = Boolean(editingRole.permissions[p]);
                                  return (
                                    <label
                                      key={p}
                                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-[14px] bg-[#000000] border border-white/25 text-xs cursor-pointer"
                                    >
                                      <span className="font-mono text-white">{p}</span>
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={(e) =>
                                          setEditingRole({
                                            ...editingRole,
                                            permissions: { ...editingRole.permissions, [p]: e.target.checked },
                                          })
                                        }
                                        className="w-4 h-4 accent-white"
                                      />
                                    </label>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-2 justify-end">
                      <button type="button" onClick={() => setEditingRole(null)} className={BTN_OUTLINE}>
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            if (editingRole.id) {
                              await ownerApi.updateOwnerRole(editingRole.id, editingRole);
                              showToast('Role updated.');
                            } else {
                              await ownerApi.createOwnerRole(editingRole);
                              showToast('Role created.');
                            }
                            setEditingRole(null);
                            await loadSection('roles');
                          } catch (err) {
                            setErrorMsg(err instanceof Error ? err.message : 'Unable to save role.');
                          }
                        }}
                        className={BTN_PRIMARY}
                      >
                        Save Role
                      </button>
                    </div>
                  </div>
                )}

                {loading ? (
                  <SkeletonList rows={3} />
                ) : (
                  <div className="space-y-3">
                    {roles.map((r) => (
                      <div key={r.id} className={`${CARD} space-y-3`}>
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="font-display text-sm font-bold text-white flex items-center gap-2">
                              {r.name}
                              {r.is_protected && (
                                <span className="px-2 py-0.5 rounded-full bg-white text-black text-[10px] font-bold uppercase">
                                  Protected
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-[#DADADA]">{r.description || r.slug}</p>
                          </div>
                          {!r.is_protected && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingRole({
                                    id: r.id,
                                    name: r.name,
                                    description: r.description || '',
                                    permissions: r.permissions || {},
                                  })
                                }
                                className={BTN_OUTLINE}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDialog({
                                    title: 'Delete Role',
                                    message: `Delete role "${r.name}"? Assigned users will lose its permissions.`,
                                    confirmLabel: 'Delete',
                                    onConfirm: async () => {
                                      await ownerApi.deleteOwnerRole(r.id);
                                      showToast('Role deleted.');
                                      await loadSection('roles');
                                    },
                                  })
                                }
                                className={BTN_OUTLINE}
                                aria-label={`Delete ${r.name}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </div>
                        {!r.is_protected && (
                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/15">
                            <input
                              value={assignRoleUserId}
                              onChange={(e) => setAssignRoleUserId(e.target.value)}
                              placeholder="Profile UUID to assign..."
                              className={`${INPUT_CLS} max-w-xs`}
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                if (!assignRoleUserId.trim()) return;
                                try {
                                  await ownerApi.assignOwnerRole(r.id, assignRoleUserId.trim());
                                  setAssignRoleUserId('');
                                  showToast(`Assigned user to ${r.name}.`);
                                  await loadSection('roles');
                                } catch (err) {
                                  setErrorMsg(err instanceof Error ? err.message : 'Unable to assign user.');
                                }
                              }}
                              className={BTN_OUTLINE}
                            >
                              Assign
                            </button>
                            {dedupeById(roleAssignments)
                              .filter((a) => a.role_id === r.id)
                              .map((a) => (
                                <span
                                  key={a.id}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-white/40 text-[11px]"
                                >
                                  @{a.profiles?.username || a.user_id.slice(0, 8)}
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await ownerApi.unassignOwnerRole(r.id, a.user_id);
                                      await loadSection('roles');
                                    }}
                                    className="cursor-pointer"
                                    aria-label="Remove assignment"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </span>
                              ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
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
              <div className={`${CARD} space-y-4`}>
                <h2 className="font-display text-lg font-bold uppercase">Coins &amp; Economy</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className={INNER_CARD}>
                    <p className="text-[11px] uppercase text-[#DADADA]">Sampled Accounts</p>
                    <p className="font-display text-xl font-bold">{economy?.sampledAccounts ?? 0}</p>
                  </div>
                  <div className={INNER_CARD}>
                    <p className="text-[11px] uppercase text-[#DADADA]">Total Coins (Sampled)</p>
                    <p className="font-display text-xl font-bold">
                      {Number(economy?.totalCoinsSampled ?? 0).toLocaleString()}
                    </p>
                  </div>
                  <div className={INNER_CARD}>
                    <p className="text-[11px] uppercase text-[#DADADA]">Total Shards (Sampled)</p>
                    <p className="font-display text-xl font-bold">
                      {Number(economy?.totalShardsSampled ?? 0).toLocaleString()}
                    </p>
                  </div>
                </div>
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase text-[#DADADA]">Recent Coin Ledger</p>
                  {dedupeById(economy?.recentTransactions ?? []).map((tx: any) => (
                    <div key={tx.id} className={`${INNER_CARD} flex items-center justify-between text-xs`}>
                      <span>{tx.tx_type} ({tx.source_type})</span>
                      <span className="font-mono font-bold">{tx.amount > 0 ? `+${tx.amount}` : tx.amount}</span>
                    </div>
                  ))}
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
              <div className={`${CARD} space-y-4`}>
                <h2 className="font-display text-lg font-bold uppercase">Announcements</h2>
                <div className="space-y-2.5">
                  <input value={newAnnTitle} onChange={(e) => setNewAnnTitle(e.target.value)} placeholder="Title" className={INPUT_CLS} />
                  <textarea value={newAnnBody} onChange={(e) => setNewAnnBody(e.target.value)} rows={3} placeholder="Announcement message..." className={INPUT_CLS} />
                  <div className="flex items-center gap-2">
                    <select value={newAnnCat} onChange={(e) => setNewAnnCat(e.target.value)} className={`${INPUT_CLS} max-w-[180px]`}>
                      <option value="general">General</option>
                      <option value="maintenance">Maintenance</option>
                      <option value="release">Release</option>
                      <option value="security">Security</option>
                    </select>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await ownerApi.createOwnerAnnouncement({ title: newAnnTitle, body: newAnnBody, category: newAnnCat });
                          setNewAnnTitle('');
                          setNewAnnBody('');
                          showToast('Announcement published.');
                          await loadSection('announcements');
                        } catch (err) {
                          setErrorMsg(err instanceof Error ? err.message : 'Unable to create announcement.');
                        }
                      }}
                      className={BTN_PRIMARY}
                    >
                      Publish
                    </button>
                  </div>
                </div>
                <div className="space-y-2">
                  {announcements.map((a) => (
                    <div key={a.id} className={`${INNER_CARD} flex items-start justify-between gap-3 text-xs`}>
                      <div>
                        <p className="font-bold text-white">{a.title}</p>
                        <p className="text-[#DADADA] mt-1">{a.body}</p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await ownerApi.deleteOwnerAnnouncement(a.id);
                          await loadSection('announcements');
                        }}
                        className={BTN_OUTLINE}
                        aria-label="Delete announcement"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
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

            {activeSection === 'owner_settings' && (
              <div className={`${CARD} space-y-3 text-xs`}>
                <h2 className="font-display text-lg font-bold uppercase">Owner Settings</h2>
                <div className={INNER_CARD}>Configured Owner Email: <strong>{ownerSettings?.ownerEmail || '—'}</strong></div>
                <div className={INNER_CARD}>Owner UID Env Set: <strong>{ownerSettings?.ownerUidConfigured ? 'YES' : 'NO'}</strong></div>
                <div className={INNER_CARD}>Firebase Admin Ready: <strong>{ownerSettings?.firebaseAdminReady ? 'YES' : 'NO'}</strong></div>
                <div className={INNER_CARD}>Unity Test Mode: <strong>{ownerSettings?.unityTestMode ? 'TRUE' : 'FALSE'}</strong></div>
                <div className={INNER_CARD}>Live Monetization: <strong>{ownerSettings?.liveMonetizationEnabled ? 'ENABLED' : 'DISABLED'}</strong></div>
                <div className={INNER_CARD}>Active Profile ID: <strong className="font-mono">{profile.id}</strong></div>
              </div>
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
    </div>
  );
};
