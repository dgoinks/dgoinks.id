import { Database, Layers, ShieldCheck, Users } from 'lucide-react';
import { PARTNERSHIP_TIERS, ROLE_ARCHITECTURE } from '../shared/ecosystem';
import { Card } from './ui/Card';
import { StatCard } from './ui/StatCard';
import { StatusBadge } from './ui/StatusBadge';
import { useLocalizedCopy } from '../utils/languageContext';

export interface LiveSystemOverview {
  tursoConfigured: boolean;
  tursoConnected: boolean;
  existingTableCount: number;
  missingStage1Count: number;
  message: string;
  tables: { name: string; rowCount: number }[];
}

interface EcosystemDashboardPreviewProps {
  systemStatus: LiveSystemOverview | null;
  loading: boolean;
}

export function EcosystemDashboardPreview({
  systemStatus,
  loading,
}: EcosystemDashboardPreviewProps) {
  const { bi } = useLocalizedCopy();

  const ecosystemFlowNodes = [
    { name: bi('Pemasok (Suppliers)', 'Suppliers'), count: bi('Hulu', 'Upstream'), accent: '#A8D92F', barWidth: '88%' },
    { name: bi('Perusahaan Pusat', 'Central Supply'), count: bi('PT AINK JAYA SEJAHTERA', 'HQ Warehouse'), accent: '#63C6E8', barWidth: '82%' },
    { name: 'DGOINKS Hub', count: bi('Stok & Layanan Lokal', 'Local Stock & Service'), accent: '#57B9B2', barWidth: '72%' },
    { name: bi('Affiliate Reseller', 'Affiliate Resellers'), count: bi('Promosi Link', 'Affiliate'), accent: '#9566D9', barWidth: '80%' },
    { name: bi('Pelanggan', 'Customers'), count: bi('Member & Guest', 'Member & Guest'), accent: '#F0AD55', barWidth: '94%' },
  ];

  const dbLabel = loading
    ? bi('Memeriksa...', 'Checking...')
    : systemStatus?.tursoConnected
      ? bi('Terhubung', 'Connected')
      : systemStatus?.tursoConfigured
        ? bi('Tidak Terjangkau', 'Unreachable')
        : bi('Belum Dikonfigurasi', 'Not Configured');

  const dbTone = loading
    ? 'neutral'
    : systemStatus?.tursoConnected
      ? 'success'
      : systemStatus?.tursoConfigured
        ? 'error'
        : 'warning';

  return (
    <section className="bg-[#FAFFF4] py-14 sm:py-16 border-b border-[#DCE8D0]">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-[#28643B]">
              {bi('Arsitektur Platform', 'Platform Architecture')}
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#17211B] sm:text-3xl">
              {bi(
                'Ekosistem Terintegrasi & Kesiapan Database',
                'Integrated Ecosystem & Database Readiness'
              )}
            </h2>
          </div>
          <StatusBadge tone={dbTone} label={`Database Turso: ${dbLabel}`} />
        </div>

        {/* 4-Card Metric Row */}
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label={bi('Kategori Kemitraan', 'Partnership Categories')}
            value={PARTNERSHIP_TIERS.length}
            helperText={bi(
              'Affiliate Reseller, DGOINKS Hub, Supplier',
              'Affiliate Reseller, DGOINKS Hub, Supplier'
            )}
            accent="green"
            icon={<Layers className="h-5 w-5" />}
          />
          <StatCard
            label={bi('Peran Akses Terdefinisi', 'Access Roles Defined')}
            value={ROLE_ARCHITECTURE.length}
            helperText={bi(
              'Dari Pengunjung Tamu hingga Super Admin (RBAC Server)',
              'From Guest Customer to Super Admin (server RBAC ready)'
            )}
            accent="blue"
            icon={<Users className="h-5 w-5" />}
          />
          <StatCard
            label={bi('Tabel Database Aktif', 'Inspected Turso Tables')}
            value={loading ? '—' : (systemStatus?.existingTableCount ?? 0)}
            helperText={
              systemStatus?.tursoConnected
                ? bi('Struktur tabel terjaga aman tanpa destruksi', 'Existing tables preserved non-destructively')
                : bi('Menunggu konfigurasi koneksi database', 'Awaiting TURSO_DATABASE_URL & auth token')
            }
            accent="teal"
            icon={<Database className="h-5 w-5" />}
          />
          <StatCard
            label={bi('Tata Kelola Persetujuan', 'Approval Governance')}
            value={bi('Wajib Verifikasi', 'Required')}
            helperText={bi(
              'Akun mitra aktif hanya setelah tinjauan resmi admin',
              'Partner roles activate only after admin review'
            )}
            accent="purple"
            icon={<ShieldCheck className="h-5 w-5" />}
          />
        </div>

        {/* Two-Column Summary */}
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-7" padding="md">
            <div className="flex items-center justify-between gap-4 border-b border-[#DCE8D0] pb-4">
              <div>
                <h3 className="font-display text-base font-semibold text-[#17211B]">
                  {bi('Arsitektur Rantai Nilai', 'Value Chain Architecture')}
                </h3>
                <p className="mt-0.5 text-xs text-[#5A695E]">
                  {bi(
                    'Alur terhubung dari pasokan bahan alami hingga pelanggan akhir',
                    'Connected flow from natural ingredient sourcing to end customers'
                  )}
                </p>
              </div>
              <span className="font-mono text-xs text-[#5A695E] tabular-nums shrink-0">
                {bi('5 Jenjang', '5 Tiers')}
              </span>
            </div>

            <div className="mt-5 space-y-4">
              {ecosystemFlowNodes.map((node) => (
                <div key={node.name} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-[#17211B]">{node.name}</span>
                    <span className="text-xs text-[#5A695E]">{node.count}</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F1F3F2]">
                    <div
                      className="h-full rounded-full"
                      style={{ width: node.barWidth, backgroundColor: node.accent }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="lg:col-span-5" padding="md">
            <div className="flex items-center justify-between gap-4 border-b border-[#DCE8D0] pb-4">
              <div>
                <h3 className="font-display text-base font-semibold text-[#17211B]">
                  {bi('Ringkasan Inspeksi Turso', 'Turso Inspection Summary')}
                </h3>
                <p className="mt-0.5 text-xs text-[#5A695E]">
                  {bi('Status verifikasi skema server secara langsung', 'Live server-side schema verification status')}
                </p>
              </div>
              <span className="font-mono text-xs text-[#5A695E] tabular-nums">libSQL</span>
            </div>

            <div className="mt-4 space-y-3 text-sm">
              {loading ? (
                <p className="text-[#5A695E]">
                  {bi('Memeriksa konfigurasi database server...', 'Inspecting server database configuration...')}
                </p>
              ) : !systemStatus?.tursoConfigured ? (
                <div className="rounded-[12px] bg-[#FFF5DD] p-4 text-xs leading-relaxed text-[#5A695E]">
                  <p className="font-semibold text-[#17211B]">
                    {bi('Kredensial Belum Diatur', 'Credentials Not Yet Set')}
                  </p>
                  <p className="mt-1">{systemStatus?.message}</p>
                </div>
              ) : !systemStatus.tursoConnected ? (
                <div className="rounded-[12px] bg-[#FCEEEF] p-4 text-xs leading-relaxed text-[#5A695E]">
                  <p className="font-semibold text-[#17211B]">
                    {bi('Koneksi Memerlukan Perhatian', 'Connection Attention Needed')}
                  </p>
                  <p className="mt-1">{systemStatus.message}</p>
                </div>
              ) : systemStatus.tables.length === 0 ? (
                <div className="rounded-[12px] bg-[#F1F3F2] p-4 text-xs leading-relaxed text-[#5A695E]">
                  <p className="font-semibold text-[#17211B]">
                    {bi('Terhubung — 0 Tabel Tersedia', 'Connected — 0 Existing Tables')}
                  </p>
                  <p className="mt-1">
                    {bi(
                      'Database siap dan bersih untuk migrasi skema.',
                      'Database is reachable and clean. Ready for Drizzle Kit Stage-1 migration.'
                    )}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#DCE8D0]">
                  {systemStatus.tables.slice(0, 6).map((t) => (
                    <div
                      key={t.name}
                      className="flex items-center justify-between py-2 text-xs"
                    >
                      <span className="font-mono font-medium text-[#17211B] truncate pr-2">{t.name}</span>
                      <span className="font-mono text-[#5A695E] tabular-nums shrink-0">
                        {t.rowCount} {bi('baris', 'rows')}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="border-t border-[#DCE8D0] pt-3 text-xs text-[#5A695E]">
                {bi(
                  'Drizzle ORM mengelola seluruh tabel ekosistem DGOINKS (peran, pengguna, profil, mitra, katalog, stok, pesanan, pembayaran, pesan, serta jejak audit) secara aman dan sinkron di server.',
                  'Drizzle ORM models DGOINKS ecosystem tables (roles, users, profiles, partners, catalog, inventory, orders, payments, inquiries, audit logs) with automatic non-destructive Turso sync on startup.'
                )}
              </div>
            </div>
          </Card>
        </div>
      </div>
    </section>
  );
}
