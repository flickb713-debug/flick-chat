import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Edit3,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  PERMISSION_DEFINITIONS,
  ROLE_PERMISSION_CATEGORIES,
  type PermissionCategoryCode,
} from '../../lib/ownerSettingsSchema';
import { BUILT_IN_TAG_OPTIONS } from '../../lib/displayTags';
import { dedupeById } from '../../lib/dedupe';
import * as ownerApi from '../../services/ownerApi';
import { ProfileTagBadge } from '../ProfileTagBadge';
import { StaffTeamBadge } from '../RoleBadge';

const CARD = 'rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5';
const INNER_CARD = 'rounded-[18px] bg-[#111111] border border-white/35 p-3.5';
const INPUT_CLS =
  'min-h-[42px] px-3.5 rounded-[18px] bg-[#000000] border-[1.5px] border-white/55 focus:border-white text-xs text-white placeholder:text-[#BDBDBD] focus:outline-none w-full';
const BTN_PRIMARY =
  'min-h-[40px] px-4 rounded-[18px] bg-white text-black font-bold text-xs uppercase tracking-wider hover:bg-[#E5E5E5] transition cursor-pointer disabled:opacity-45 press-scale';
const BTN_OUTLINE =
  'min-h-[40px] px-4 rounded-[18px] bg-[#0B0B0B] border-[1.5px] border-white text-white font-semibold text-xs hover:bg-white/10 transition cursor-pointer disabled:opacity-45 press-scale';

const ROLE_COLORS = ['#22C55E', '#FFFFFF', '#A1A1AA', '#3B82F6', '#F59E0B', '#EF4444'];

export interface ConfirmDialogRequest {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}

interface OwnerRolesPermissionsSectionProps {
  mode: 'roles' | 'permissions';
  roles: any[];
  roleAssignments: any[];
  roleSearch: string;
  onRoleSearchChange: (val: string) => void;
  loading: boolean;
  canManageRoles: boolean;
  onReload: () => Promise<void>;
  onOpenCustomTags?: () => void;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
  onConfirmDialog: (dialog: ConfirmDialogRequest) => void;
}

interface EditingRoleState {
  id?: string;
  name: string;
  description: string;
  color: string;
  isStaffRole: boolean;
  badgeLabel: string;
  displayTagPreset: string;
  permissions: Record<string, boolean>;
  initialPermissions: Record<string, boolean>;
}

const DEFAULT_EXPANDED_CATS: Record<PermissionCategoryCode, boolean> =
  ROLE_PERMISSION_CATEGORIES.reduce((acc, cat) => {
    acc[cat.code] = true;
    return acc;
  }, {} as Record<PermissionCategoryCode, boolean>);

export const OwnerRolesPermissionsSection: React.FC<OwnerRolesPermissionsSectionProps> = ({
  mode,
  roles,
  roleAssignments,
  roleSearch,
  onRoleSearchChange,
  loading,
  canManageRoles,
  onReload,
  onOpenCustomTags,
  onToast,
  onError,
  onConfirmDialog,
}) => {
  const [editingRole, setEditingRole] = useState<EditingRoleState | null>(null);
  const [saving, setSaving] = useState(false);
  const [permSearch, setPermSearch] = useState('');
  const [expandedCats, setExpandedCats] =
    useState<Record<PermissionCategoryCode, boolean>>(DEFAULT_EXPANDED_CATS);
  const [assignInputs, setAssignInputs] = useState<Record<string, string>>({});

  const assignmentsByRole = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const a of dedupeById(roleAssignments)) {
      const rid = String(a.role_id || '');
      if (!rid) continue;
      const list = map.get(rid) ?? [];
      list.push(a);
      map.set(rid, list);
    }
    return map;
  }, [roleAssignments]);

  const filteredPermissionsByCategory = useMemo(() => {
    const q = permSearch.trim().toLowerCase();
    return ROLE_PERMISSION_CATEGORIES.map((cat) => {
      const items = PERMISSION_DEFINITIONS.filter((d) => {
        if (d.categoryCode !== cat.code) return false;
        if (!q) return true;
        return (
          d.label.toLowerCase().includes(q) ||
          d.key.toLowerCase().includes(q) ||
          d.description.toLowerCase().includes(q)
        );
      });
      return { category: cat, items };
    }).filter((group) => group.items.length > 0);
  }, [permSearch]);

  const setAllPermissions = (enabled: boolean) => {
    if (!editingRole) return;
    const next: Record<string, boolean> = {};
    for (const def of PERMISSION_DEFINITIONS) {
      next[def.key] = enabled;
    }
    setEditingRole({ ...editingRole, permissions: next });
  };

  const setCategoryPermissions = (code: PermissionCategoryCode, enabled: boolean) => {
    if (!editingRole) return;
    const next = { ...editingRole.permissions };
    for (const def of PERMISSION_DEFINITIONS) {
      if (def.categoryCode === code) {
        next[def.key] = enabled;
      }
    }
    setEditingRole({ ...editingRole, permissions: next });
  };

  const saveRole = async () => {
    if (!editingRole) return;
    if (!editingRole.name.trim()) {
      onError('Role name is required.');
      return;
    }
    setSaving(true);
    try {
      if (editingRole.id) {
        await ownerApi.updateOwnerRole(editingRole.id, {
          name: editingRole.name.trim(),
          description: editingRole.description.trim(),
          color: editingRole.color,
          isStaffRole: editingRole.isStaffRole,
          badgeLabel: editingRole.isStaffRole ? editingRole.badgeLabel.trim() || 'STAFF TEAM' : null,
          permissions: editingRole.permissions,
        });
        onToast('Role updated cleanly.');
      } else {
        await ownerApi.createOwnerRole({
          name: editingRole.name.trim(),
          description: editingRole.description.trim(),
          color: editingRole.color,
          isStaffRole: editingRole.isStaffRole,
          badgeLabel: editingRole.isStaffRole ? editingRole.badgeLabel.trim() || 'STAFF TEAM' : null,
          permissions: editingRole.permissions,
        });
        onToast('Custom role created.');
      }
      setEditingRole(null);
      await onReload();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save role.');
    } finally {
      setSaving(false);
    }
  };

  if (mode === 'permissions') {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold uppercase">Permissions Matrix</h2>
            <p className="text-xs text-[#DADADA]">
              {ROLE_PERMISSION_CATEGORIES.length}-category RBAC capability index ({PERMISSION_DEFINITIONS.length} permissions) across {roles.length} configured role(s).
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#DADADA]" />
            <input
              value={permSearch}
              onChange={(e) => setPermSearch(e.target.value)}
              placeholder="Search permissions..."
              className={`${INPUT_CLS} pl-9`}
            />
          </div>
        </div>

        <div className="space-y-4">
          {filteredPermissionsByCategory.map(({ category, items }) => (
            <div key={category.code} className={`${CARD} space-y-3`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 pb-2.5">
                <div>
                  <h3 className="font-display text-sm font-bold uppercase text-white">
                    {category.name}
                  </h3>
                  <p className="text-xs text-[#BDBDBD]">{category.description}</p>
                </div>
                <span className="px-2.5 py-0.5 rounded-[10px] bg-[#111111] border border-white/30 text-[11px] font-mono text-white">
                  {items.length} permissions
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {items.map((def) => {
                  const grantedRoles = roles.filter((r) => Boolean(r.permissions?.[def.key]) || r.slug === 'owner');
                  return (
                    <div key={def.key} className={`${INNER_CARD} space-y-2`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white">{def.label}</p>
                          <p className="font-mono text-[10px] text-[#BDBDBD]">{def.key}</p>
                        </div>
                        <span className="px-2 py-0.5 rounded-[8px] bg-white text-black font-bold text-[10px] shrink-0">
                          {grantedRoles.length} role(s)
                        </span>
                      </div>
                      <p className="text-[11px] text-[#DADADA]">{def.description}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {grantedRoles.map((r) => (
                          <span
                            key={`${def.key}-${r.id}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[8px] bg-[#000000] border border-white/25 text-[10px] text-white"
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: r.color || '#FFFFFF' }}
                            />
                            {r.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold uppercase">Roles &amp; Permissions</h2>
          <p className="text-xs text-[#DADADA]">
            Full {ROLE_PERMISSION_CATEGORIES.length}-category RBAC builder ({PERMISSION_DEFINITIONS.length} visible permissions) with 11 built-in role/tag presets.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-48 sm:w-56">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#DADADA]" />
            <input
              value={roleSearch}
              onChange={(e) => onRoleSearchChange(e.target.value)}
              placeholder="Search roles..."
              className={`${INPUT_CLS} pl-9`}
            />
          </div>
          {canManageRoles && (
            <button
              type="button"
              onClick={() =>
                setEditingRole({
                  name: '',
                  description: '',
                  color: '#22C55E',
                  isStaffRole: false,
                  badgeLabel: 'STAFF TEAM',
                  displayTagPreset: 'none',
                  permissions: {},
                  initialPermissions: {},
                })
              }
              className={`${BTN_PRIMARY} flex items-center gap-1.5`}
            >
              <Plus className="w-4 h-4" /> New Role
            </button>
          )}
        </div>
      </div>

      {editingRole && (
        <div className={`${CARD} space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold uppercase">
                {editingRole.id ? `Edit Role — ${editingRole.name}` : 'Create Custom Role'}
              </h3>
              <p className="text-[11px] text-[#BDBDBD]">
                {Object.values(editingRole.permissions).filter(Boolean).length} of {PERMISSION_DEFINITIONS.length} permissions enabled
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setAllPermissions(true)} className={BTN_OUTLINE}>
                Enable All
              </button>
              <button type="button" onClick={() => setAllPermissions(false)} className={BTN_OUTLINE}>
                Disable All
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#BDBDBD] mb-1">
                Role Name
              </label>
              <input
                value={editingRole.name}
                onChange={(e) => setEditingRole({ ...editingRole, name: e.target.value })}
                placeholder="e.g. Community Moderator"
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#BDBDBD] mb-1">
                Description
              </label>
              <input
                value={editingRole.description}
                onChange={(e) => setEditingRole({ ...editingRole, description: e.target.value })}
                placeholder="Role responsibilities"
                className={INPUT_CLS}
              />
            </div>
          </div>

          <div className={`${INNER_CARD} flex flex-wrap items-center justify-between gap-3`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase text-[#DADADA]">Role Color:</span>
              {ROLE_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Color ${hex}`}
                  onClick={() => setEditingRole({ ...editingRole, color: hex })}
                  className={`w-6 h-6 rounded-full border-2 cursor-pointer transition ${
                    editingRole.color === hex ? 'border-white scale-110' : 'border-white/25'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingRole.isStaffRole}
                  onChange={(e) =>
                    setEditingRole({ ...editingRole, isStaffRole: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#16A34A]"
                />
                <span className="font-semibold">Grants Verified Staff Team Badge</span>
              </label>
              {editingRole.isStaffRole && (
                <>
                  <input
                    value={editingRole.badgeLabel}
                    onChange={(e) =>
                      setEditingRole({ ...editingRole, badgeLabel: e.target.value })
                    }
                    placeholder="STAFF TEAM"
                    className={`${INPUT_CLS} w-36`}
                  />
                  <StaffTeamBadge isStaff={true} label={editingRole.badgeLabel || 'STAFF TEAM'} />
                </>
              )}
            </div>
          </div>

          {/* 11 Built-in Role / Display Tag Presets */}
          <div className={`${INNER_CARD} space-y-2.5`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase text-white">
                Primary Role / Display Tag Preset (11 Options)
              </span>
              {editingRole.displayTagPreset === 'custom' && onOpenCustomTags && (
                <button
                  type="button"
                  onClick={onOpenCustomTags}
                  className="px-2.5 py-1 rounded-[8px] bg-white text-black text-[10px] font-bold uppercase cursor-pointer"
                >
                  Open Custom Tag Builder
                </button>
              )}
            </div>
            <p className="text-[11px] text-[#BDBDBD]">
              Decorative display tags are stored separately from RBAC authorization. Selecting a tag never hides permissions below.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {BUILT_IN_TAG_OPTIONS.map((opt) => {
                const active = editingRole.displayTagPreset === opt.slug;
                return (
                  <button
                    key={opt.slug}
                    type="button"
                    onClick={() =>
                      setEditingRole({
                        ...editingRole,
                        displayTagPreset: opt.slug,
                        color: opt.slug !== 'none' && opt.slug !== 'custom' ? opt.defaultBg : editingRole.color,
                        isStaffRole: opt.slug === 'staff_team' ? true : editingRole.isStaffRole,
                      })
                    }
                    className={`px-2.5 py-1.5 rounded-[8px] border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition ${
                      active
                        ? 'bg-white text-black border-white'
                        : 'bg-[#000000] text-white border-white/25 hover:border-white/60'
                    }`}
                  >
                    {opt.slug !== 'none' && opt.slug !== 'custom' ? (
                      <ProfileTagBadge
                        compact
                        skipIfStaffShown={false}
                        tag={{
                          type: opt.slug,
                          label: opt.label,
                          bgColor: opt.defaultBg,
                          textColor: opt.defaultText,
                          iconKey: opt.defaultIcon,
                          showIcon: Boolean(opt.defaultIcon),
                        }}
                      />
                    ) : (
                      <span>{opt.label}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#DADADA]" />
            <input
              value={permSearch}
              onChange={(e) => setPermSearch(e.target.value)}
              placeholder="Filter permissions by name or category..."
              className={`${INPUT_CLS} pl-9`}
            />
          </div>

          <div className="space-y-2.5 max-h-[52vh] overflow-y-auto pr-1">
            {filteredPermissionsByCategory.map(({ category, items }) => {
              const open = expandedCats[category.code] ?? true;
              const enabledInCat = items.filter((d) => Boolean(editingRole.permissions[d.key])).length;
              return (
                <div key={category.code} className={INNER_CARD}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCats((prev) => ({ ...prev, [category.code]: !open }))
                      }
                      className="flex items-center gap-2 text-left text-xs font-bold uppercase tracking-wider text-white cursor-pointer"
                    >
                      <ChevronDown
                        className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`}
                      />
                      <span>{category.name}</span>
                      <span className="font-mono text-[10px] text-[#BDBDBD]">
                        ({enabledInCat}/{items.length})
                      </span>
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCategoryPermissions(category.code, true)}
                        className="px-2.5 py-1 rounded-[10px] border border-white/30 text-[10px] font-bold uppercase text-white hover:bg-white/10 cursor-pointer"
                      >
                        Enable Cat
                      </button>
                      <button
                        type="button"
                        onClick={() => setCategoryPermissions(category.code, false)}
                        className="px-2.5 py-1 rounded-[10px] border border-white/30 text-[10px] font-bold uppercase text-[#DADADA] hover:bg-white/10 cursor-pointer"
                      >
                        Disable Cat
                      </button>
                    </div>
                  </div>
                  {open && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-3">
                      {items.map((def) => {
                        const checked = Boolean(editingRole.permissions[def.key]);
                        return (
                          <label
                            key={def.key}
                            className={`flex items-start justify-between gap-2 px-3 py-2.5 rounded-[14px] border text-xs cursor-pointer transition ${
                              checked
                                ? 'bg-white/10 border-white/70'
                                : 'bg-[#000000] border-white/25 hover:border-white/45'
                            }`}
                          >
                            <div className="min-w-0 space-y-0.5">
                              <p className="font-semibold text-white">{def.label}</p>
                              <p className="font-mono text-[10px] text-[#BDBDBD]">{def.key}</p>
                              <p className="text-[11px] text-[#DADADA] leading-snug">{def.description}</p>
                            </div>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setEditingRole({
                                  ...editingRole,
                                  permissions: {
                                    ...editingRole.permissions,
                                    [def.key]: e.target.checked,
                                  },
                                })
                              }
                              className="w-4 h-4 accent-white mt-0.5 shrink-0"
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

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-white/15">
            <button
              type="button"
              onClick={() =>
                setEditingRole({
                  ...editingRole,
                  permissions: { ...editingRole.initialPermissions },
                })
              }
              className={BTN_OUTLINE}
            >
              Reset Changes
            </button>
            <button type="button" onClick={() => setEditingRole(null)} className={BTN_OUTLINE}>
              Cancel Changes
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveRole()}
              className={`${BTN_PRIMARY} flex items-center gap-1.5`}
            >
              <Check className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </div>
      )}

      {loading && roles.length === 0 ? (
        <div className="space-y-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 rounded-[20px] border border-white/20 fc-skeleton" />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {roles.map((r) => {
            const members = assignmentsByRole.get(String(r.id)) ?? [];
            const enabledCount = Object.values((r.permissions ?? {}) as Record<string, boolean>).filter(
              Boolean
            ).length;
            const assignValue = assignInputs[r.id] || '';
            return (
              <div key={r.id} className={`${CARD} space-y-3`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="w-3 h-3 rounded-full shrink-0 border border-white/40"
                        style={{ backgroundColor: r.color || '#FFFFFF' }}
                      />
                      <p className="font-display text-sm font-bold text-white">{r.name}</p>
                      {r.is_protected && (
                        <span className="px-2 py-0.5 rounded-[8px] bg-white text-black text-[10px] font-bold uppercase">
                          Protected
                        </span>
                      )}
                      {(r.is_staff_role || r.slug === 'staff_team') && (
                        <StaffTeamBadge isStaff={true} label={r.badge_label || 'STAFF TEAM'} compact />
                      )}
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[8px] bg-[#111111] border border-white/25 text-[10px] text-[#DADADA]">
                        <Users className="w-3 h-3" /> {members.length} members
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[8px] bg-[#111111] border border-white/25 text-[10px] font-mono text-[#DADADA]">
                        <Shield className="w-3 h-3" /> {r.slug === 'owner' ? 'ALL' : enabledCount} perms
                      </span>
                    </div>
                    <p className="text-xs text-[#DADADA]">{r.description || r.slug}</p>
                  </div>

                  {canManageRoles && r.slug !== 'owner' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setEditingRole({
                            id: r.id,
                            name: r.name,
                            description: r.description || '',
                            color: r.color || '#22C55E',
                            isStaffRole: Boolean(r.is_staff_role || r.slug === 'staff_team'),
                            badgeLabel: r.badge_label || 'STAFF TEAM',
                            displayTagPreset: r.slug === 'staff_team' ? 'staff_team' : 'none',
                            permissions: { ...(r.permissions || {}) },
                            initialPermissions: { ...(r.permissions || {}) },
                          })
                        }
                        className={`${BTN_OUTLINE} flex items-center gap-1.5`}
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await ownerApi.duplicateOwnerRole(r.id);
                            onToast(`Duplicated "${r.name}".`);
                            await onReload();
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Unable to duplicate role.');
                          }
                        }}
                        className={`${BTN_OUTLINE} flex items-center gap-1.5`}
                      >
                        <Copy className="w-3.5 h-3.5" /> Duplicate
                      </button>
                      {!r.is_protected && (
                        <button
                          type="button"
                          onClick={() =>
                            onConfirmDialog({
                              title: 'Delete Role',
                              message: `Delete role "${r.name}"? Assigned members will immediately lose these permissions.`,
                              confirmLabel: 'Delete',
                              onConfirm: async () => {
                                await ownerApi.deleteOwnerRole(r.id);
                                onToast('Role deleted.');
                                await onReload();
                              },
                            })
                          }
                          className={BTN_OUTLINE}
                          aria-label={`Delete ${r.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {canManageRoles && r.slug !== 'owner' && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/15">
                    <input
                      value={assignValue}
                      onChange={(e) =>
                        setAssignInputs((prev) => ({ ...prev, [r.id]: e.target.value }))
                      }
                      placeholder="Profile UUID to assign..."
                      className={`${INPUT_CLS} max-w-xs`}
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (!assignValue.trim()) return;
                        try {
                          await ownerApi.assignOwnerRole(r.id, assignValue.trim());
                          setAssignInputs((prev) => ({ ...prev, [r.id]: '' }));
                          onToast(`Assigned user to ${r.name}.`);
                          await onReload();
                        } catch (err) {
                          onError(err instanceof Error ? err.message : 'Unable to assign user.');
                        }
                      }}
                      className={BTN_OUTLINE}
                    >
                      Assign
                    </button>
                    {members.map((a) => (
                      <span
                        key={a.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] bg-[#111111] border border-white/35 text-[11px]"
                      >
                        <ShieldCheck className="w-3 h-3 text-[#22C55E]" />
                        @{a.profiles?.username || String(a.user_id).slice(0, 8)}
                        <button
                          type="button"
                          onClick={async () => {
                            await ownerApi.unassignOwnerRole(r.id, a.user_id);
                            onToast('Member removed from role.');
                            await onReload();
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
            );
          })}
        </div>
      )}
    </div>
  );
};
