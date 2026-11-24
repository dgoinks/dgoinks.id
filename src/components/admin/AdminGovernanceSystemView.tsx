import { Bell, CheckCheck, Lock, Save, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatRoleLabel } from '../../shared/ecosystem';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface AdminGovernanceSystemViewProps {
  mode: 'audit_logs' | 'notifications' | 'settings';
  isSuperAdmin: boolean;
  onNotificationsChanged?: () => void;
}

export function AdminGovernanceSystemView({
  mode,
  isSuperAdmin,
  onNotificationsChanged,
}: AdminGovernanceSystemViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Audit logs state
  const [auditQuery, setAuditQuery] = useState('');
  const [auditPage, setAuditPage] = useState(1);
  const [auditItems, setAuditItems] = useState<any[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);

  // Notifications state
  const [notifCategory, setNotifCategory] = useState('all');
  const [notifs, setNotifs] = useState<any[]>([]);

  // Settings state
  const [settingsItems, setSettingsItems] = useState<any[]>([]);
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [savingSettings, setSavingSettings] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (mode === 'audit_logs') {
        const params = new URLSearchParams({
          page: String(auditPage),
          pageSize: '20',
        });
        if (auditQuery.trim()) params.set('q', auditQuery.trim());
        const res = await apiFetch(`/api/enterprise/audit-logs?${params.toString()}`, {
          credentials: 'same-origin',
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json.message ?? bi('Gagal memuat jejak audit.', 'Unable to load audit trail.'));
          return;
        }
        setAuditItems(Array.isArray(json.items) ? json.items : []);
        setAuditTotal(Number(json.total ?? 0));
      } else if (mode === 'notifications') {
        const params = new URLSearchParams({ category: notifCategory });
        const res = await apiFetch(`/api/enterprise/notifications?${params.toString()}`, {
          credentials: 'same-origin',
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json.message ?? bi('Gagal memuat notifikasi.', 'Unable to load notifications.'));
          return;
        }
        setNotifs(Array.isArray(json.items) ? json.items : []);
      } else {
        const res = await apiFetch('/api/enterprise/settings', {
          credentials: 'same-origin',
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json.message ?? bi('Gagal memuat pengaturan sistem.', 'Unable to load system settings.'));
          return;
        }
        const items = Array.isArray(json.items) ? json.items : [];
        setSettingsItems(items);
        const map: Record<string, string> = {};
        for (const s of items) {
          map[s.settingKey] = typeof s.value === 'string' ? s.value : JSON.stringify(s.value);
        }
        setDraftValues(map);
      }
    } catch {
      setError(bi('Tidak dapat terhubung ke server.', 'Unable to reach server.'));
    } finally {
      setLoading(false);
    }
  }, [mode, auditPage, auditQuery, notifCategory, language]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleMarkNotificationRead = async (notificationId: string) => {
    await apiFetch(`/api/enterprise/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'PATCH',
      credentials: 'same-origin',
    });
    await loadData();
    onNotificationsChanged?.();
  };

  const handleMarkAllRead = async () => {
    await apiFetch('/api/enterprise/notifications/read-all', {
      method: 'POST',
      credentials: 'same-origin',
    });
    await loadData();
    onNotificationsChanged?.();
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setFeedback(null);
    try {
      const payload = settingsItems
        .filter((s) => !s.restricted)
        .map((s) => {
          const raw = draftValues[s.settingKey] ?? '';
          let parsed: unknown = raw;
          if (raw === 'true') parsed = true;
          else if (raw === 'false') parsed = false;
          else if (raw !== '' && !Number.isNaN(Number(raw)) && typeof s.value === 'number') {
            parsed = Number(raw);
          }
          return {
            settingGroup: s.settingGroup,
            settingKey: s.settingKey,
            value: parsed,
          };
        });

      const res = await apiFetch('/api/enterprise/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ settings: payload }),
      });
      const json = await res.json();
      setFeedback({
        type: res.ok ? 'success' : 'error',
        message:
          json.message ??
          (res.ok
            ? bi('Pengaturan berhasil disimpan.', 'Settings saved.')
            : bi('Gagal menyimpan pengaturan.', 'Save failed.')),
      });
      if (res.ok) await loadData();
    } finally {
      setSavingSettings(false);
    }
  };

  const formatNotifCategoryLabel = (cat: string) => {
    const map: Record<string, string> = {
      order: bi('Pesanan', 'Orders'),
      partner_application: bi('Pengajuan Mitra', 'Partner Apps'),
      low_stock: bi('Stok Menipis', 'Low Stock'),
      registration: bi('Registrasi', 'Registrations'),
      purchase_order: bi('Purchase Order', 'Purchase Orders'),
      governance: bi('Tata Kelola', 'Governance'),
    };
    return map[cat] ?? cat.replace(/_/g, ' ');
  };

  if (mode === 'audit_logs') {
    const totalPages = Math.max(1, Math.ceil(auditTotal / 20));
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#17211B]">
              {bi('Jejak Audit Immutabel', 'Immutable Audit Trail')}
            </h2>
            <p className="mt-0.5 text-sm text-[#5A695E]">
              {bi(
                'Catatan kronologis baca-saja atas aktivitas keamanan, tata kelola, pesanan, dan inventaris.',
                'Chronological read-only log of security, governance, commerce, and inventory operations.'
              )}
            </p>
          </div>
          <div className="self-start sm:self-auto">
            <StatusBadge
              tone="neutral"
              label={bi('Buku Besar Baca-Saja Immutabel', 'Read-Only Immutable Ledger')}
            />
          </div>
        </div>

        <Card padding="sm">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A695E]" />
            <input
              type="text"
              value={auditQuery}
              onChange={(e) => {
                setAuditQuery(e.target.value);
                setAuditPage(1);
              }}
              placeholder={bi(
                'Cari email aktor, aksi, tabel target, atau ID entitas...',
                'Search actor email, action, table, or entity ID...'
              )}
              className="w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] py-2 pl-9 pr-3 text-sm"
            />
          </div>
        </Card>

        <Card padding="none" className="overflow-hidden">
          {loading ? (
            <div className="p-6">
              <LoadingState rows={5} />
            </div>
          ) : error ? (
            <div className="p-6">
              <ErrorState message={error} onRetry={loadData} />
            </div>
          ) : auditItems.length === 0 ? (
            <div className="p-8">
              <EmptyState
                title={bi('Catatan jejak audit tidak ditemukan', 'No audit logs found')}
                description={bi('Coba kata kunci pencarian lain.', 'Try another search filter.')}
              />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#28643B] text-[#FFFFFF]">
                    <tr>
                      <th className="px-4 py-3 font-semibold uppercase whitespace-nowrap">
                        {bi('Waktu', 'Timestamp')}
                      </th>
                      <th className="px-4 py-3 font-semibold uppercase">
                        {bi('Aktor & Peran', 'Actor & Role')}
                      </th>
                      <th className="px-4 py-3 font-semibold uppercase">
                        {bi('Aksi', 'Action')}
                      </th>
                      <th className="px-4 py-3 font-semibold uppercase">
                        {bi('Target', 'Target')}
                      </th>
                      <th className="px-4 py-3 font-semibold uppercase">
                        {bi('Rincian', 'Details')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE8D0] bg-[#FFFFFF]">
                    {auditItems.map((log) => (
                      <tr key={log.id} className="hover:bg-[#FAFFF4]">
                        <td className="px-4 py-3 font-mono text-[#5A695E] whitespace-nowrap">
                          {log.createdAt?.slice(0, 19).replace('T', ' ')}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#17211B]">
                            {log.actorEmail ?? bi('Sistem', 'System')}
                          </p>
                          <p className="text-[11px] text-[#5A695E]">
                            {log.actorRole ? formatRoleLabel(log.actorRole, log.actorRole, language) : '—'}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono font-bold text-[#28643B]">
                          {log.action}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-[#17211B]">{log.targetTable}</p>
                          <p className="font-mono text-[11px] text-[#5A695E]">
                            {log.targetId ?? '—'}
                          </p>
                        </td>
                        <td className="px-4 py-3 max-w-xs truncate font-mono text-[11px] text-[#5A695E]">
                          {log.detailsJson ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE8D0] bg-[#FAFFF4] px-4 py-3 text-xs text-[#5A695E]">
                <span>
                  {bi(
                    `Halaman ${auditPage} dari ${totalPages} (${auditTotal} aktivitas)`,
                    `Page ${auditPage} of ${totalPages} (${auditTotal} events)`
                  )}
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={auditPage <= 1}
                    onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                  >
                    {bi('Sebelumnya', 'Previous')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={auditPage >= totalPages}
                    onClick={() => setAuditPage((p) => Math.min(totalPages, p + 1))}
                  >
                    {bi('Berikutnya', 'Next')}
                  </Button>
                </div>
              </div>
            </>
          )}
        </Card>
      </div>
    );
  }

  if (mode === 'notifications') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#17211B]">
              {bi('Pusat Notifikasi Administratif', 'Administrative Notification Center')}
            </h2>
            <p className="mt-0.5 text-sm text-[#5A695E]">
              {bi(
                'Peringatan database nyata untuk registrasi member, pengajuan mitra, pesanan baru, dan stok menipis.',
                'Real database alerts for member registrations, partner applications, new orders, and low stock.'
              )}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={handleMarkAllRead}>
            <CheckCheck className="h-4 w-4" />
            <span>{bi('Tandai Semua Dibaca', 'Mark All Read')}</span>
          </Button>
        </div>

        <Card padding="sm">
          <div className="flex flex-wrap gap-2">
            {[
              ['all', bi('Semua Kategori', 'All Categories')],
              ['order', bi('Pesanan', 'Orders')],
              ['partner_application', bi('Aplikasi Mitra', 'Partner Apps')],
              ['low_stock', bi('Stok Menipis', 'Low Stock')],
              ['registration', bi('Registrasi', 'Registrations')],
              ['purchase_order', bi('Purchase Order', 'Purchase Orders')],
              ['governance', bi('Tata Kelola', 'Governance')],
            ].map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setNotifCategory(val)}
                className={`rounded-[8px] px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  notifCategory === val
                    ? 'bg-[#28643B] text-[#FFFFFF]'
                    : 'bg-[#FAFFF4] text-[#5A695E] hover:text-[#17211B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </Card>

        {loading ? (
          <LoadingState rows={4} />
        ) : error ? (
          <ErrorState message={error} onRetry={loadData} />
        ) : notifs.length === 0 ? (
          <EmptyState
            title={bi('Belum ada notifikasi', 'No notifications yet')}
            description={bi(
              'Peringatan operasional dari kejadian sistem akan tampil di sini.',
              'Operational alerts from Turso events will appear here.'
            )}
          />
        ) : (
          <div className="space-y-3">
            {notifs.map((n) => (
              <Card
                key={n.recipientId}
                padding="sm"
                className={
                  n.isRead
                    ? 'border-[#DCE8D0] bg-[#FFFFFF]'
                    : 'border-[#B9DBA0] bg-[#DDF2C5]/50'
                }
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <Bell
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        n.isRead ? 'text-[#5A695E]' : 'text-[#28643B]'
                      }`}
                    />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-sm text-[#17211B]">{n.title}</p>
                        <StatusBadge
                          tone={
                            n.severity === 'critical'
                              ? 'error'
                              : n.severity === 'warning'
                                ? 'warning'
                                : 'success'
                          }
                          label={formatNotifCategoryLabel(n.category)}
                        />
                        {!n.isRead ? (
                          <span className="text-[11px] font-bold text-[#28643B]">
                            {bi('Belum Dibaca', 'Unread')}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-[#5A695E]">{n.message}</p>
                      <p className="mt-1 font-mono text-[11px] text-[#5A695E]">
                        {n.createdAt?.slice(0, 19).replace('T', ' ')}
                      </p>
                    </div>
                  </div>
                  {!n.isRead ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleMarkNotificationRead(n.notificationId)}
                    >
                      {bi('Tandai Dibaca', 'Mark Read')}
                    </Button>
                  ) : null}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    );
  }

  const formatSettingGroupLabel = (group: string) => {
    const map: Record<string, string> = {
      company: bi('Perusahaan', 'Company'),
      brand: bi('Merek', 'Brand'),
      contact: bi('Kontak', 'Contact'),
      website: bi('Situs Web', 'Website'),
      catalog: bi('Katalog', 'Catalog'),
      orders: bi('Pesanan', 'Orders'),
      inventory: bi('Inventaris', 'Inventory'),
      notifications: bi('Notifikasi', 'Notifications'),
      security: bi('Keamanan', 'Security'),
    };
    return map[group] ?? group.replace(/_/g, ' ');
  };

  const formatSettingKeyLabel = (key: string) => {
    const map: Record<string, string> = {
      'company.legal_name': bi('Nama Legal Perusahaan', 'Company Legal Name'),
      'company.country': bi('Negara Perusahaan', 'Company Country'),
      'brand.name': bi('Nama Merek', 'Brand Name'),
      'brand.tagline': bi('Slogan Merek', 'Brand Tagline'),
      'contact.support_status': bi('Status Meja Dukungan', 'Support Desk Status'),
      'website.default_language': bi('Bahasa Bawaan Situs Web', 'Default Website Language'),
      'catalog.require_sku_uniqueness': bi('Wajibkan SKU Produk Unik', 'Require Unique Product SKU'),
      'orders.manual_payment_verification': bi(
        'Verifikasi Pembayaran Manual',
        'Manual Payment Verification'
      ),
      'inventory.default_reorder_threshold': bi(
        'Ambang Bawaan Stok Menipis',
        'Default Low Stock Reorder Threshold'
      ),
      'notifications.in_app_admin_alerts': bi(
        'Notifikasi Admin Dalam Aplikasi',
        'In-App Admin Notifications'
      ),
      'security.session_ttl_days': bi('Masa Berlaku Sesi (Hari)', 'Session Duration (Days)'),
      'security.require_super_admin_for_rbac_edits': bi(
        'Wajibkan Super Admin untuk Perubahan RBAC',
        'Require Super Admin for RBAC Edits'
      ),
    };
    return map[key] ?? key;
  };

  // System Settings View
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#17211B]">
            {bi('Pengaturan Sistem', 'System Settings')}
          </h2>
          <p className="mt-0.5 text-sm text-[#5A695E]">
            {bi(
              'Konfigurasi perusahaan tersimpan di database. Pengaturan keamanan khusus dikelola Super Admin.',
              'Enterprise configuration stored in Turso. Security settings remain locked to Super Admin only.'
            )}
          </p>
        </div>
        <div className="self-start sm:self-auto">
          {isSuperAdmin ? (
            <StatusBadge tone="success" label={bi('Akses Penuh Super Admin', 'Super Admin Full Access')} />
          ) : (
            <StatusBadge tone="warning" label={bi('Grup Keamanan Terbatas', 'Security Group Restricted')} />
          )}
        </div>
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

      {loading ? (
        <LoadingState rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : (
        <form onSubmit={handleSaveSettings} className="space-y-4">
          <Card>
            <div className="divide-y divide-[#DCE8D0]">
              {settingsItems.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#17211B]">
                        {formatSettingKeyLabel(s.settingKey)}
                      </span>
                      <span className="rounded bg-[#F1F3F2] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#5A695E]">
                        {formatSettingGroupLabel(s.settingGroup)}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-[#5A695E]">{s.settingKey}</p>
                  </div>
                  {s.restricted ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8F5810]">
                      <Lock className="h-3.5 w-3.5" />
                      {bi('Terbatas untuk Super Admin', 'Restricted to Super Admin')}
                    </span>
                  ) : (
                    <input
                      type="text"
                      value={draftValues[s.settingKey] ?? ''}
                      onChange={(e) =>
                        setDraftValues((prev) => ({
                          ...prev,
                          [s.settingKey]: e.target.value,
                        }))
                      }
                      className="w-full sm:w-72 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-1.5 text-sm text-[#17211B]"
                    />
                  )}
                </div>
              ))}
            </div>
            <div className="mt-4 flex justify-end border-t border-[#DCE8D0] pt-4">
              <Button type="submit" variant="primary" disabled={savingSettings}>
                <Save className="h-4 w-4" />
                <span>
                  {savingSettings
                    ? bi('Menyimpan...', 'Saving...')
                    : bi('Simpan Konfigurasi', 'Save Configuration')}
                </span>
              </Button>
            </div>
          </Card>
        </form>
      )}
    </div>
  );
}
