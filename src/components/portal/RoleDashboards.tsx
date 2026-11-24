import {
  Building2,
  ClipboardCheck,
  MapPin,
  Package,
  ShoppingBag,
  Store,
  Truck,
  Users,
} from 'lucide-react';
import {
  formatPartnerTierLabel,
  formatRoleLabel,
  type AppRoute,
  type AuthenticatedUser,
  type InventoryStockRecord,
  type PartnerApplicationRecord,
} from '../../shared/ecosystem';
import {
  formatReviewStatusLabel,
  resolveActivePartnerDashboardKind,
} from '../../shared/portal';
import { useLocalizedCopy } from '../../utils/languageContext';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { StatusBadge } from '../ui/StatusBadge';

interface RoleDashboardsProps {
  user: AuthenticatedUser;
  applications: PartnerApplicationRecord[];
  partnerInventory: InventoryStockRecord[];
  onNavigate: (route: AppRoute) => void;
  onSwitchPortalTab: (
    tab: 'overview' | 'orders' | 'partner_directory' | 'fulfillment'
  ) => void;
}

export function RoleDashboardView({
  user,
  applications,
  partnerInventory,
  onNavigate,
  onSwitchPortalTab,
}: RoleDashboardsProps) {
  const { language, bi } = useLocalizedCopy();

  const dashboardKind = resolveActivePartnerDashboardKind(
    user.roleCode,
    user.partnerProfile?.verificationStatus
  );

  const latestApp = applications[0] ?? null;
  const totalPartnerStock = partnerInventory.reduce(
    (sum, item) => sum + item.quantityAvailable,
    0
  );

  if (dashboardKind === 'reseller') {
    return (
      <div className="space-y-6" data-testid="dashboard-reseller">
        <Card padding="lg">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#28643B]">
                {bi('Ruang Kerja Reseller', 'Reseller Workspace')} · {user.memberId}
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#17211B]">
                {user.partnerProfile?.businessName}
              </h2>
              <p className="mt-1 text-xs text-[#5A695E]">
                {bi('Kode Mitra:', 'Partner Code:')}{' '}
                <span className="font-mono font-semibold text-[#28643B]">
                  {user.partnerProfile?.partnerCode}
                </span>
                {' · '}
                {user.partnerProfile?.cityProvince}
              </p>
            </div>
            <StatusBadge tone="success" label={bi('Reseller Disetujui', 'Approved Reseller')} />
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
              <p className="text-xs text-[#5A695E]">{bi('Akses Katalog', 'Catalog Access')}</p>
              <p className="mt-1 font-display text-lg font-bold text-[#17211B]">
                {bi('Aktif', 'Active')}
              </p>
              <p className="mt-1 text-xs text-[#5A695E]">
                {bi(
                  'Deskripsi produk alami terverifikasi dan struktur harga ritel resmi.',
                  'Verified natural product descriptions and retail pricing.'
                )}
              </p>
            </div>
            <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
              <p className="text-xs text-[#5A695E]">{bi('Unit Stok Lokal', 'Local Stock Units')}</p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#28643B]">
                {totalPartnerStock}
              </p>
              <p className="mt-1 text-xs text-[#5A695E]">
                {bi(
                  `Tercatat pada ${partnerInventory.length} SKU`,
                  `Recorded across ${partnerInventory.length} SKUs`
                )}
              </p>
            </div>
            <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
              <p className="text-xs text-[#5A695E]">
                {bi('Referral Member Langsung', 'Direct Member Referrals')}
              </p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#17211B]">
                {user.directReferralCount}
              </p>
              <p className="mt-1 text-xs text-[#5A695E]">
                {bi('Catatan atribusi langsung saja (tanpa MLM)', 'Attribution record only (no MLM)')}
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Button variant="primary" size="sm" onClick={() => onNavigate('products')}>
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Lihat Katalog Resmi', 'Browse Official Catalog')}</span>
            </Button>
            <Button variant="outline" size="sm" onClick={() => onSwitchPortalTab('orders')}>
              <span>{bi('Lihat Pesanan Saya', 'View My Orders')}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onSwitchPortalTab('partner_directory')}
            >
              <span>{bi('Kelola Direktori Ritel', 'Manage Retail Directory')}</span>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (dashboardKind === 'dgoinks_hub') {
    return (
      <div className="space-y-6" data-testid="dashboard-hub">
        <Card padding="lg">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#1E7A74]">
                {bi('Ruang Kerja DGOINKS Hub', 'DGOINKS Hub Workspace')} · {user.memberId}
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#17211B]">
                {user.partnerProfile?.businessName}
              </h2>
              <p className="mt-1 text-xs text-[#5A695E]">
                {bi('Kode Hub:', 'Hub Code:')}{' '}
                <span className="font-mono font-semibold text-[#1E7A74]">
                  {user.partnerProfile?.partnerCode}
                </span>
                {' · '}
                {user.partnerProfile?.cityProvince}
                {user.partnerProfile?.operatingHours
                  ? ` · ${user.partnerProfile.operatingHours}`
                  : ''}
              </p>
            </div>
            <StatusBadge tone="success" label={bi('DGOINKS Hub Disetujui', 'Approved DGOINKS Hub')} />
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <div className="rounded-[14px] border border-[#CDECE9] bg-[#F2FBFB] p-4">
              <p className="text-xs text-[#1E7A74]">
                {bi('Direktori Pengambilan Publik', 'Public Pickup Directory')}
              </p>
              <p className="mt-1 font-display text-lg font-bold text-[#17211B]">
                {user.partnerProfile?.isPublicListed
                  ? bi('Tampil Publik', 'Listed Publicly')
                  : bi('Privat', 'Private')}
              </p>
              <p className="mt-1 text-xs text-[#5A695E]">
                {bi(
                  'Tampil di Pencari Hub & Mitra saat diaktifkan.',
                  'Visible on Hub & Partner Locator when listed.'
                )}
              </p>
            </div>
            <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
              <p className="text-xs text-[#5A695E]">
                {bi('Stok Tersedia di Hub', 'Hub Inventory on Hand')}
              </p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#28643B]">
                {totalPartnerStock} {bi('unit', 'units')}
              </p>
              <p className="mt-1 text-xs text-[#5A695E]">
                {partnerInventory.length} {bi('SKU terlacak', 'tracked SKUs')}
              </p>
            </div>
            <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
              <p className="text-xs text-[#5A695E]">{bi('Peran Hub', 'Hub Role')}</p>
              <p className="mt-1 font-display text-lg font-bold text-[#17211B]">
                {bi('Pemenuhan Lokal', 'Local Fulfillment')}
              </p>
              <p className="mt-1 text-xs text-[#5A695E]">
                {bi('Mendukung pesanan lokal & reseller', 'Supports local orders & resellers')}
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Button variant="primary" size="sm" onClick={() => onSwitchPortalTab('fulfillment')}>
              <Truck className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Buka Antrean Pemenuhan Hub', 'Open Hub Fulfillment Queue')}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onSwitchPortalTab('partner_directory')}
            >
              <MapPin className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Lokasi & Stok Hub', 'Locator & Hub Stock')}</span>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (dashboardKind === 'distributor') {
    return (
      <div className="space-y-6" data-testid="dashboard-distributor">
        <Card padding="lg">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#2D5AB8]">
                {bi('Ruang Kerja Distributor Regional', 'Regional Distributor Workspace')} · {user.memberId}
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#17211B]">
                {user.partnerProfile?.businessName}
              </h2>
              <p className="mt-1 text-xs text-[#5A695E]">
                {bi('Kode Distributor:', 'Distributor Code:')}{' '}
                <span className="font-mono font-semibold text-[#2D5AB8]">
                  {user.partnerProfile?.partnerCode}
                </span>
                {' · '}
                {bi('Cakupan:', 'Coverage:')} {user.partnerProfile?.cityProvince}
              </p>
            </div>
            <StatusBadge tone="info" label={bi('Distributor Disetujui', 'Approved Distributor')} />
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <div className="rounded-[14px] border border-[#D4E2FC] bg-[#F4F8FF] p-4">
              <p className="text-xs text-[#2D5AB8]">
                {bi('Status Pasokan Regional', 'Regional Supply Status')}
              </p>
              <p className="mt-1 font-display text-lg font-bold text-[#17211B]">
                {bi('Beroperasi', 'Operational')}
              </p>
              <p className="mt-1 text-xs text-[#5A695E]">
                {bi(
                  'Pengisian ulang wilayah & koordinasi pasokan gudang.',
                  'Territory replenishment & warehouse supply coordination.'
                )}
              </p>
            </div>
            <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
              <p className="text-xs text-[#5A695E]">
                {bi('Stok Gudang Regional', 'Regional Warehouse Stock')}
              </p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#2D5AB8]">
                {totalPartnerStock} {bi('unit', 'units')}
              </p>
              <p className="mt-1 text-xs text-[#5A695E]">
                {partnerInventory.length} {bi('SKU terlacak', 'tracked SKUs')}
              </p>
            </div>
            <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
              <p className="text-xs text-[#5A695E]">{bi('Status Direktori', 'Directory Status')}</p>
              <p className="mt-1 font-display text-lg font-bold text-[#17211B]">
                {user.partnerProfile?.isPublicListed
                  ? bi('Ditampilkan', 'Listed')
                  : bi('Privat', 'Private')}
              </p>
              <p className="mt-1 text-xs text-[#5A695E]">
                {bi('Diatur oleh aturan visibilitas resmi', 'Controlled by approved visibility rules')}
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Button variant="primary" size="sm" onClick={() => onSwitchPortalTab('fulfillment')}>
              <Package className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Antrean Pemenuhan Regional', 'Regional Fulfillment Queue')}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onSwitchPortalTab('partner_directory')}
            >
              <span>{bi('Perbarui Stok Gudang', 'Update Warehouse Stock')}</span>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (dashboardKind === 'strategic_partner') {
    return (
      <div className="space-y-6" data-testid="dashboard-strategic">
        <Card padding="lg">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#5C3A92]">
                {bi('Ruang Kerja Institusional & Strategis', 'Institutional & Strategic Workspace')} · {user.memberId}
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#17211B]">
                {user.partnerProfile?.businessName}
              </h2>
              <p className="mt-1 text-xs text-[#5A695E]">
                {bi('Kode Mitra:', 'Partner Code:')}{' '}
                <span className="font-mono font-semibold text-[#5C3A92]">
                  {user.partnerProfile?.partnerCode}
                </span>
                {' · '}
                {user.partnerProfile?.cityProvince}
              </p>
            </div>
            <StatusBadge
              tone="neutral"
              label={bi('Mitra Strategis Disetujui', 'Approved Strategic Partner')}
            />
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <div className="rounded-[14px] border border-[#E1D4F7] bg-[#F8F5FD] p-4">
              <p className="text-xs text-[#5C3A92]">{bi('Tingkat Kolaborasi', 'Collaboration Tier')}</p>
              <p className="mt-1 font-display text-lg font-bold text-[#17211B]">
                {bi('Mitra Institusional', 'Institutional Partner')}
              </p>
              <p className="mt-1 text-xs text-[#5A695E]">
                {bi(
                  'Penyelarasan langsung dengan manajemen PT AINK JAYA SEJAHTERA.',
                  'Direct alignment with PT AINK JAYA SEJAHTERA management.'
                )}
              </p>
            </div>
            <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
              <p className="text-xs text-[#5A695E]">
                {bi('Stok Kolaborasi Terlacak', 'Tracked Collaboration Stock')}
              </p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#5C3A92]">
                {totalPartnerStock} {bi('unit', 'units')}
              </p>
              <p className="mt-1 text-xs text-[#5A695E]">
                {partnerInventory.length} {bi('SKU terhubung', 'linked SKUs')}
              </p>
            </div>
            <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
              <p className="text-xs text-[#5A695E]">{bi('Pertanyaan Langsung', 'Direct Inquiries')}</p>
              <p className="mt-1 font-display text-lg font-bold text-[#17211B]">
                {bi('Meja Prioritas', 'Priority Desk')}
              </p>
              <p className="mt-1 text-xs text-[#5A695E]">
                {bi('Pasokan korporat & pengembangan bersama', 'Corporate supply & co-development')}
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Button variant="primary" size="sm" onClick={() => onSwitchPortalTab('orders')}>
              <Building2 className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Pesanan Institusional', 'Institutional Orders')}</span>
            </Button>
            <Button variant="outline" size="sm" onClick={() => onNavigate('contact')}>
              <span>{bi('Hubungi Meja Manajemen', 'Contact Management Desk')}</span>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // Default: Registered Customer / Member Workspace
  return (
    <div className="space-y-6" data-testid="dashboard-customer">
      <Card padding="lg">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#28643B]">
              {bi('Ruang Kerja Pelanggan & Member', 'Customer Member Workspace')} · {user.memberId}
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold text-[#17211B]">
              {user.fullName}
            </h2>
            <p className="mt-1 text-xs text-[#5A695E]">
              {bi(
                'Akun dasar terdaftar · Peran kemitraan hanya aktif setelah persetujuan administratif.',
                'Registered baseline account · Partner roles activate only upon administrative approval.'
              )}
            </p>
          </div>
          <StatusBadge
            tone="success"
            label={formatRoleLabel(user.roleCode, user.roleLabel, language)}
          />
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
            <p className="text-xs text-[#5A695E]">
              {bi('Status Pengajuan Kemitraan', 'Partner Application Status')}
            </p>
            <p className="mt-1 font-display text-lg font-bold text-[#17211B]">
              {latestApp
                ? formatReviewStatusLabel(latestApp.reviewStatus, language)
                : bi('Belum Mengajukan', 'Not Applied')}
            </p>
            <p className="mt-1 text-xs text-[#5A695E]">
              {latestApp
                ? `${bi('Kategori:', 'Tier:')} ${formatPartnerTierLabel(latestApp.partnershipTier, language)}`
                : bi(
                    'Ajukan kapan saja untuk peninjauan Reseller, Hub, atau Distributor.',
                    'Apply anytime for Reseller, Hub, or Distributor review.'
                  )}
            </p>
          </div>
          <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
            <p className="text-xs text-[#5A695E]">
              {bi('Referral Member Langsung', 'Direct Member Referrals')}
            </p>
            <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#28643B]">
              {user.directReferralCount}
            </p>
            <p className="mt-1 text-xs text-[#5A695E]">
              {user.referredByMemberId
                ? `${bi('Direferensikan oleh', 'Referred by')} ${user.referredByMemberId}`
                : bi('Bagikan Member ID Anda secara langsung', 'Share your Member ID directly')}
            </p>
          </div>
          <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
            <p className="text-xs text-[#5A695E]">{bi('Status Verifikasi', 'Verification Status')}</p>
            <p className="mt-1 font-display text-lg font-bold text-[#17211B]">
              {user.emailVerified
                ? bi('Email Terverifikasi', 'Email Verified')
                : bi('Menunggu Verifikasi', 'Email Pending')}
            </p>
            <p className="mt-1 text-xs text-[#5A695E]">
              {user.emailVerified
                ? bi('Email akun telah dikonfirmasi', 'Account email confirmed')
                : bi('Menunggu konfigurasi penyedia email', 'Awaiting email-provider setup')}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <Button variant="primary" size="sm" onClick={() => onNavigate('products')}>
            <Store className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Belanja Produk Alami', 'Shop Natural Products')}</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => onSwitchPortalTab('orders')}>
            <span>{bi('Lacak Pesanan Saya', 'Track My Orders')}</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => onNavigate('partnership')}>
            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Ajukan Kemitraan', 'Apply for Partnership')}</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => onSwitchPortalTab('overview')}>
            <Users className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Lihat Kartu Member Digital', 'View Digital Member Card')}</span>
          </Button>
        </div>
      </Card>
    </div>
  );
}
