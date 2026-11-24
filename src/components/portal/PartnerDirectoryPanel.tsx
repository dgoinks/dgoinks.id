import { MapPin, Package } from 'lucide-react';
import { useState } from 'react';
import {
  formatPartnerTierLabel,
  type AuthenticatedUser,
  type InventoryStockRecord,
  type ProductRecord,
} from '../../shared/ecosystem';
import { formatReviewStatusLabel } from '../../shared/portal';
import { useLocalizedCopy } from '../../utils/languageContext';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { SelectField, TextField } from '../ui/FormFields';
import { StatusBadge } from '../ui/StatusBadge';
import { EmptyState } from '../ui/StateViews';
import { apiFetch } from '../../utils/sessionClient';

interface PartnerDirectoryPanelProps {
  user: AuthenticatedUser;
  products: ProductRecord[];
  partnerInventory: InventoryStockRecord[];
  onUserUpdated: (user: AuthenticatedUser) => void;
  onRefresh: () => Promise<void>;
}

export function PartnerDirectoryPanel({
  user,
  products,
  partnerInventory,
  onUserUpdated,
  onRefresh,
}: PartnerDirectoryPanelProps) {
  const { language, bi } = useLocalizedCopy();
  const pp = user.partnerProfile;

  const [isPublicListed, setIsPublicListed] = useState(Boolean(pp?.isPublicListed));
  const [publicAddress, setPublicAddress] = useState(pp?.publicAddress ?? '');
  const [publicContact, setPublicContact] = useState(pp?.publicContact ?? '');
  const [operatingHours, setOperatingHours] = useState(pp?.operatingHours ?? '');
  const [latitude, setLatitude] = useState(pp?.latitude ?? '');
  const [longitude, setLongitude] = useState(pp?.longitude ?? '');
  const [savingDir, setSavingDir] = useState(false);
  const [dirFeedback, setDirFeedback] = useState<string | null>(null);

  const [stockProductId, setStockProductId] = useState(products[0]?.id ?? '');
  const [stockQty, setStockQty] = useState('0');
  const [savingStock, setSavingStock] = useState(false);
  const [stockFeedback, setStockFeedback] = useState<string | null>(null);

  if (!pp) {
    return (
      <Card padding="lg">
        <EmptyState
          title={bi('Profil Mitra Belum Tersedia', 'Partner Profile Not Provisioned')}
          description={bi(
            'Akun Anda saat ini memiliki izin dasar Pelanggan / Member. Setelah PT AINK JAYA SEJAHTERA menyetujui pengajuan mitra Anda, profil mitra dan pengaturan direktori publik akan muncul di sini.',
            'Your account currently holds baseline Customer / Member permissions. Once PT AINK JAYA SEJAHTERA approves your partner application, your partner profile and directory opt-in controls appear here.'
          )}
        />
      </Card>
    );
  }

  const handleSaveDirectory = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDir(true);
    setDirFeedback(null);
    try {
      const res = await apiFetch('/api/portal/partner-directory', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          isPublicListed,
          publicAddress,
          publicContact,
          operatingHours,
          latitude,
          longitude,
        }),
      });
      const data = await res.json();
      if (res.ok && data.user) {
        onUserUpdated(data.user);
        setDirFeedback(
          data.message ?? bi('Pengaturan direktori diperbarui.', 'Directory settings updated.')
        );
        await onRefresh();
      } else {
        setDirFeedback(
          data.message ?? bi('Gagal memperbarui daftar direktori.', 'Unable to update directory listing.')
        );
      }
    } catch {
      setDirFeedback(
        bi('Gangguan jaringan saat menyimpan daftar direktori.', 'Network error saving directory listing.')
      );
    } finally {
      setSavingDir(false);
    }
  };

  const handleUpdateStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockProductId) return;
    setSavingStock(true);
    setStockFeedback(null);
    try {
      const res = await apiFetch('/api/portal/inventory', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          productId: stockProductId,
          quantityAvailable: Number(stockQty),
        }),
      });
      const data = await res.json();
      setStockFeedback(data.message ?? bi('Diperbarui.', 'Updated.'));
      if (res.ok) {
        await onRefresh();
      }
    } finally {
      setSavingStock(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Partner Overview Banner */}
      <Card padding="lg">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#28643B]">
              {pp.partnerCode} · {formatPartnerTierLabel(pp.partnerTier, language)}
            </p>
            <h2 className="mt-1 font-display text-xl font-bold text-[#17211B]">
              {pp.businessName}
            </h2>
            <p className="mt-1 text-xs text-[#5A695E]">{pp.cityProvince}</p>
          </div>
          <StatusBadge
            tone={pp.verificationStatus === 'approved' ? 'success' : 'warning'}
            label={`${bi('Verifikasi:', 'Verification:')} ${formatReviewStatusLabel(
              pp.verificationStatus,
              language
            )}`}
          />
        </div>
      </Card>

      {/* Public Hub & Partner Directory Opt-In */}
      <Card padding="lg">
        <div className="flex items-start gap-3">
          <MapPin className="mt-0.5 h-5 w-5 text-[#28643B]" aria-hidden="true" />
          <div>
            <h3 className="font-display text-lg font-bold text-[#17211B]">
              {bi('Direktori Publik & Pencari Mitra', 'Public Directory & Locator Opt-In')}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[#5A695E]">
              {bi(
                'Hanya alamat usaha publik, kontak publik, jam operasional, dan koordinat yang ditampilkan di Pencari Mitra saat diaktifkan. Data akun pribadi tetap tersembunyi.',
                'Only public business address, public contact, operating hours, and coordinates are displayed on the Partner Locator when opted in. Personal account details remain hidden.'
              )}
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveDirectory} className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="flex items-center gap-3 rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] px-4 py-3 text-sm font-medium text-[#17211B] cursor-pointer">
              <input
                type="checkbox"
                checked={isPublicListed}
                onChange={(e) => setIsPublicListed(e.target.checked)}
                className="h-4 w-4 shrink-0 accent-[#28643B]"
              />
              <span>
                {bi(
                  'Tampilkan lokasi usaha terverifikasi saya di Pencari Mitra publik',
                  'Publish my verified business location on the public Partner Locator'
                )}
              </span>
            </label>
          </div>

          <div className="sm:col-span-2">
            <TextField
              id="partner-public-addr"
              label={bi('Alamat Toko / Hub Publik', 'Public Storefront / Hub Address')}
              placeholder={bi('mis. Jl. Riau No. 45, Bandung', 'e.g. Jl. Riau No. 45, Bandung')}
              value={publicAddress}
              onChange={(e) => setPublicAddress(e.target.value)}
            />
          </div>

          <TextField
            id="partner-public-contact"
            label={bi('Kontak Usaha Publik', 'Public Business Contact')}
            placeholder={bi('mis. hub-bandung@domain.com', 'e.g. hub-bandung@domain.com')}
            value={publicContact}
            onChange={(e) => setPublicContact(e.target.value)}
          />

          <TextField
            id="partner-hours"
            label={bi('Jam Operasional', 'Operating Hours')}
            placeholder={bi('mis. Sen–Sab 09:00–17:00 WIB', 'e.g. Mon–Sat 09:00–17:00 WIB')}
            value={operatingHours}
            onChange={(e) => setOperatingHours(e.target.value)}
          />

          <TextField
            id="partner-lat"
            label={bi('Latitude (Pin Peta Opsional)', 'Latitude (Optional Map Pin)')}
            placeholder={bi('mis. -6.9175', 'e.g. -6.9175')}
            value={latitude}
            onChange={(e) => setLatitude(e.target.value)}
          />

          <TextField
            id="partner-lng"
            label={bi('Longitude (Pin Peta Opsional)', 'Longitude (Optional Map Pin)')}
            placeholder={bi('mis. 107.6191', 'e.g. 107.6191')}
            value={longitude}
            onChange={(e) => setLongitude(e.target.value)}
          />

          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-1">
            {dirFeedback ? (
              <p role="status" className="text-xs font-medium text-[#28643B]">
                {dirFeedback}
              </p>
            ) : (
              <span />
            )}
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={savingDir || pp.verificationStatus !== 'approved'}
            >
              {savingDir
                ? bi('Menyimpan...', 'Saving...')
                : bi('Simpan Daftar Direktori', 'Save Directory Listing')}
            </Button>
          </div>
        </form>
      </Card>

      {/* Partner Stock Inventory */}
      <Card padding="lg">
        <div className="flex items-start gap-3">
          <Package className="mt-0.5 h-5 w-5 text-[#28643B]" aria-hidden="true" />
          <div>
            <h3 className="font-display text-lg font-bold text-[#17211B]">
              {bi('Inventaris Lokasi Mitra', 'Partner Location Inventory')}
            </h3>
            <p className="mt-1 text-xs text-[#5A695E]">
              {bi(
                'Catat jumlah unit riil yang tersedia di lokasi mitra terverifikasi Anda.',
                'Record real available units held at your verified partner location.'
              )}
            </p>
          </div>
        </div>

        {products.length > 0 ? (
          <form onSubmit={handleUpdateStock} className="mt-4 grid gap-3 sm:grid-cols-3 sm:items-end">
            <div className="sm:col-span-2">
              <SelectField
                id="partner-stock-product"
                label={bi('Produk Terbit', 'Published Product')}
                value={stockProductId}
                onChange={(e) => setStockProductId(e.target.value)}
                options={products.map((p) => ({ value: p.id, label: p.name }))}
              />
            </div>
            <TextField
              id="partner-stock-qty"
              type="number"
              min="0"
              label={bi('Unit Tersedia', 'Available Units')}
              value={stockQty}
              onChange={(e) => setStockQty(e.target.value)}
            />
            <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3">
              {stockFeedback ? (
                <p role="status" className="text-xs font-medium text-[#28643B]">
                  {stockFeedback}
                </p>
              ) : (
                <span />
              )}
              <Button type="submit" variant="outline" size="sm" disabled={savingStock}>
                {savingStock ? bi('Memperbarui...', 'Updating...') : bi('Perbarui Stok', 'Update Stock')}
              </Button>
            </div>
          </form>
        ) : (
          <div className="mt-4">
            <EmptyState
              title={bi('Belum Ada Produk Terbit', 'No Published Products Yet')}
              description={bi(
                'Setelah PT AINK JAYA SEJAHTERA menerbitkan produk resmi di katalog, Anda dapat mencatat jumlah stok di sini.',
                'Once PT AINK JAYA SEJAHTERA publishes official products in the catalog, you can log stock counts here.'
              )}
            />
          </div>
        )}

        {partnerInventory.length > 0 ? (
          <div className="mt-5 overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAFFF4] text-[#5A695E]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">{bi('Produk', 'Product')}</th>
                  <th className="px-4 py-2.5 font-semibold text-right">{bi('Tersedia', 'Available')}</th>
                  <th className="px-4 py-2.5 font-semibold text-right">{bi('Dicadangkan', 'Reserved')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE8D0]">
                {partnerInventory.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-2.5 font-medium text-[#17211B]">{item.productName}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#28643B] font-semibold">
                      {item.quantityAvailable}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#5A695E]">
                      {item.quantityReserved}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
