import { Check, Lock, Plus, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatRoleLabel } from '../../shared/ecosystem';
import {
  formatActionKeyLabel,
  formatModuleLabel,
  formatSidebarGroupLabel,
  type EnterpriseActionKey,
  type EnterpriseModuleKey,
  type ModuleDefinition,
} from '../../shared/enterpriseAdmin';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface RoleWithGrants {
  id: string;
  code: string;
  displayName: string;
  description: string;
  userCount: number;
  grants: Array<{
    id: string;
    moduleKey: EnterpriseModuleKey;
    actionKey: EnterpriseActionKey;
    dataScope: 'all' | 'org' | 'own';
  }>;
}

interface AdminRolesMatrixViewProps {
  isSuperAdmin: boolean;
}

export function AdminRolesMatrixView({ isSuperAdmin }: AdminRolesMatrixViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [roles, setRoles] = useState<RoleWithGrants[]>([]);
  const [modules, setModules] = useState<ModuleDefinition[]>([]);
  const [selectedRoleCode, setSelectedRoleCode] = useState<string>('admin');
  const [draftGrants, setDraftGrants] = useState<
    Array<{ moduleKey: string; actionKey: string; dataScope: 'all' | 'org' | 'own' }>
  >([]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // Create custom role form
  const [showNewRole, setShowNewRole] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newDesc, setNewDesc] = useState('');

  const loadMatrix = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/enterprise/roles', { credentials: 'same-origin' });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal memuat matriks peran & izin.', 'Unable to load roles matrix.'));
        return;
      }
      const loadedRoles: RoleWithGrants[] = Array.isArray(json.roles) ? json.roles : [];
      setRoles(loadedRoles);
      setModules(Array.isArray(json.modules) ? json.modules : []);

      const activeRole =
        loadedRoles.find((r) => r.code === selectedRoleCode) ?? loadedRoles[0];
      if (activeRole) {
        setSelectedRoleCode(activeRole.code);
        setDraftGrants(
          activeRole.grants.map((g) => ({
            moduleKey: g.moduleKey,
            actionKey: g.actionKey,
            dataScope: g.dataScope ?? 'all',
          }))
        );
      }
    } catch {
      setError(bi('Tidak dapat terhubung ke layanan hak akses.', 'Unable to reach roles API.'));
    } finally {
      setLoading(false);
    }
  }, [selectedRoleCode, language]);

  useEffect(() => {
    loadMatrix();
  }, []);

  const handleSelectRole = (r: RoleWithGrants) => {
    setSelectedRoleCode(r.code);
    setDraftGrants(
      r.grants.map((g) => ({
        moduleKey: g.moduleKey,
        actionKey: g.actionKey,
        dataScope: g.dataScope ?? 'all',
      }))
    );
    setFeedback(null);
  };

  const hasDraftGrant = (mod: string, act: string) =>
    draftGrants.some((g) => g.moduleKey === mod && g.actionKey === act);

  const toggleGrant = (mod: string, act: string) => {
    if (!isSuperAdmin) return;
    setDraftGrants((prev) => {
      const exists = prev.some((g) => g.moduleKey === mod && g.actionKey === act);
      if (exists) {
        return prev.filter((g) => !(g.moduleKey === mod && g.actionKey === act));
      }
      return [...prev, { moduleKey: mod, actionKey: act, dataScope: 'all' }];
    });
  };

  const handleSaveMatrix = async () => {
    if (!isSuperAdmin) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch(
        `/api/enterprise/roles/${encodeURIComponent(selectedRoleCode)}/permissions`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ grants: draftGrants }),
        }
      );
      const json = await res.json();
      setFeedback({
        type: res.ok ? 'success' : 'error',
        message:
          json.message ??
          (res.ok
            ? bi('Hak akses berhasil disimpan.', 'Permissions saved.')
            : bi('Gagal menyimpan hak akses.', 'Failed to save permissions.')),
      });
      if (res.ok) await loadMatrix();
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;
    setFeedback(null);
    const res = await apiFetch('/api/enterprise/roles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        code: newCode,
        displayName: newDisplayName,
        description: newDesc,
      }),
    });
    const json = await res.json();
    setFeedback({
      type: res.ok ? 'success' : 'error',
      message:
        json.message ??
        (res.ok
          ? bi('Peran kustom berhasil dibuat.', 'Custom role created.')
          : bi('Gagal membuat peran baru.', 'Unable to create role.')),
    });
    if (res.ok) {
      setNewCode('');
      setNewDisplayName('');
      setNewDesc('');
      setShowNewRole(false);
      setSelectedRoleCode(json.role?.code ?? selectedRoleCode);
      await loadMatrix();
    }
  };

  if (loading) return <LoadingState rows={5} />;
  if (error) return <ErrorState message={error} onRetry={loadMatrix} />;

  const selectedRole = roles.find((r) => r.code === selectedRoleCode);
  const selectedRoleLabel = selectedRole
    ? formatRoleLabel(selectedRole.code, selectedRole.displayName, language)
    : selectedRoleCode;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#17211B]">
            {bi('Matriks Peran & Hak Akses Terpusat', 'Centralized Role & Permission Matrix')}
          </h2>
          <p className="mt-0.5 text-sm text-[#5A695E]">
            {bi(
              'Aturan RBAC ditegakkan di server. Peran kustom baru otomatis dimulai dengan 0 izin demi keamanan.',
              'Server-enforced RBAC rules stored in Turso. New custom roles strictly initialize with 0 permissions.'
            )}
          </p>
        </div>
        {isSuperAdmin ? (
          <Button variant="primary" size="sm" onClick={() => setShowNewRole((v) => !v)}>
            <Plus className="h-4 w-4" />
            <span>{bi('Buat Peran Kustom', 'Create Custom Role')}</span>
          </Button>
        ) : (
          <div className="self-start sm:self-auto">
            <StatusBadge
              tone="neutral"
              label={bi('Baca-Saja (Edit Khusus Super Admin)', 'Read-Only (Super Admin Only to Edit)')}
            />
          </div>
        )}
      </div>

      {feedback ? (
        <div
          className={`rounded-[12px] border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#28643B]'
              : 'border-[#F5C5C5] bg-[#FDF2F2] text-[#9F1F1F]'
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      {showNewRole && isSuperAdmin ? (
        <Card>
          <form onSubmit={handleCreateCustomRole} className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-[#17211B]">
                {bi('Kode Peran', 'Role Code')}
              </label>
              <input
                type="text"
                required
                placeholder={bi('contoh: auditor_wilayah', 'e.g. regional_auditor')}
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#17211B]">
                {bi('Nama Tampilan', 'Display Name')}
              </label>
              <input
                type="text"
                required
                placeholder={bi('contoh: Auditor Wilayah', 'e.g. Regional Auditor')}
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#17211B]">
                {bi('Deskripsi', 'Description')}
              </label>
              <input
                type="text"
                required
                placeholder={bi('Ringkasan cakupan & tata kelola', 'Scope & governance summary')}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE8D0] pt-3">
              <p className="text-xs text-[#5A695E]">
                {bi(
                  'Kebijakan Keamanan: Peran kustom selalu berawal dengan 0 izin aktif sampai diberikan secara eksplisit.',
                  'Security Policy: Custom roles always begin with 0 active permissions until explicitly granted.'
                )}
              </p>
              <Button type="submit" variant="primary" size="sm">
                {bi('Simpan Peran Baru (0 Izin)', 'Save New Role (0 Permissions)')}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Role List */}
        <Card padding="sm" className="lg:col-span-4 space-y-1.5 min-w-0">
          <p className="px-2 py-1 text-xs font-bold uppercase tracking-wide text-[#5A695E]">
            {bi(`Peran Sistem & Kustom (${roles.length})`, `System & Custom Roles (${roles.length})`)}
          </p>
          {roles.map((r) => {
            const active = r.code === selectedRoleCode;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => handleSelectRole(r)}
                className={`flex w-full items-center justify-between rounded-[11px] border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[#28643B] bg-[#DDF2C5] text-[#28643B]'
                    : 'border-transparent hover:bg-[#FAFFF4] text-[#17211B]'
                }`}
              >
                <div className="min-w-0 pr-2">
                  <p className="truncate text-sm font-semibold">
                    {formatRoleLabel(r.code, r.displayName, language)}
                  </p>
                  <p className="truncate font-mono text-[11px] text-[#5A695E]">
                    {r.code} · {r.userCount} {bi('pengguna', 'user(s)')}
                  </p>
                </div>
                <span className="shrink-0 rounded-md bg-[#FFFFFF] border border-[#DCE8D0] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#28643B]">
                  {r.grants.length}
                </span>
              </button>
            );
          })}
        </Card>

        {/* Permission Matrix Table */}
        <Card padding="none" className="lg:col-span-8 overflow-hidden min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE8D0] bg-[#FFFFFF] px-4 sm:px-5 py-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#28643B] shrink-0" />
                <h3 className="font-display text-base font-bold text-[#17211B] truncate">
                  {bi(`Hak Akses: ${selectedRoleLabel}`, `${selectedRoleLabel} Permissions`)}
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-[#5A695E]">{selectedRole?.description}</p>
            </div>
            {isSuperAdmin ? (
              <Button variant="primary" size="sm" disabled={saving} onClick={handleSaveMatrix}>
                <Check className="h-4 w-4" />
                <span>
                  {saving ? bi('Menyimpan...', 'Saving...') : bi('Simpan Matriks Izin', 'Save Permission Matrix')}
                </span>
              </Button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5A695E]">
                <Lock className="h-3.5 w-3.5" />
                {bi('Memerlukan Super Admin', 'Super Admin Required')}
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#28643B] text-[#FFFFFF]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold uppercase tracking-wide">
                    {bi('Modul', 'Module')}
                  </th>
                  <th className="px-4 py-2.5 font-semibold uppercase tracking-wide">
                    {bi('Tindakan yang Diizinkan', 'Permitted Actions')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE8D0] bg-[#FFFFFF]">
                {modules.map((mod) => (
                  <tr key={mod.key} className="hover:bg-[#FAFFF4]">
                    <td className="px-4 py-3 align-top">
                      <p className="font-semibold text-[#17211B]">
                        {formatModuleLabel(mod.key, mod.label, language)}
                      </p>
                      <p className="text-[11px] text-[#5A695E]">
                        {formatSidebarGroupLabel(mod.group, language)}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        {mod.actions.map((act) => {
                          const checked = hasDraftGrant(mod.key, act);
                          return (
                            <label
                              key={act}
                              className={`inline-flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-xs font-medium select-none ${
                                checked
                                  ? 'border-[#28643B] bg-[#DDF2C5] text-[#28643B]'
                                  : 'border-[#DCE8D0] bg-[#FFFFFF] text-[#5A695E]'
                              } ${isSuperAdmin ? 'cursor-pointer' : 'cursor-default opacity-80'}`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!isSuperAdmin}
                                onChange={() => toggleGrant(mod.key, act)}
                                className="accent-[#28643B]"
                              />
                              <span>{formatActionKeyLabel(act, language)}</span>
                            </label>
                          );
                        })}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
