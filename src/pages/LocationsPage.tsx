import { Clock, MapPin, Package, Phone, Search, ShieldCheck, Store, Truck, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  filterPublicLocations,
  formatPartnerTierLabel,
  type AppRoute,
  type PartnershipTierCode,
  type PublicHubLocationRecord,
  type PublicPartnerLocation,
} from '../shared/ecosystem';
import { PartnerMapViewport } from '../components/PartnerMapViewport';
import { Button } from '../components/ui/Button';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateViews';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useLocalizedCopy } from '../utils/languageContext';

interface LocationsPageProps {
  locations: PublicPartnerLocation[];
  publicHubs?: PublicHubLocationRecord[];
  loading: boolean;
  error: string | null;
  dbConfigured: boolean;
  onRetry: () => void;
  onNavigate: (route: AppRoute) => void;
}

export function LocationsPage({
  locations,
  publicHubs = [],
  loading,
  error,
  dbConfigured,
  onRetry,
  onNavigate,
}: LocationsPageProps) {
  const { language, bi } = useLocalizedCopy();
  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<PartnershipTierCode | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const hubMetaById = useMemo(
    () => new Map(publicHubs.map((h) => [h.id, h])),
    [publicHubs]
  );

  const tierFilters: { value: PartnershipTierCode | 'all'; label: string }[] = [
    { value: 'all', label: bi('Semua', 'All') },
    { value: 'dgoinks_hub', label: 'DGOINKS HUB' },
    { value: 'reseller', label: 'Affiliate Reseller' },
    { value: 'supplier', label: 'Supplier' },
  ];

  const filteredLocations = useMemo(
    () => filterPublicLocations(locations, searchQuery, tierFilter),
    [locations, searchQuery, tierFilter]
  );

  return (
    <div className="bg-[#F8FAF8] min-h-[75vh] py-10 sm:py-14">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-[#174B3D]">
              {bi('Jaringan Resmi DGOINKS HUB', 'Official DGOINKS HUB Network')}
            </p>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#171A18]">
              {bi('Direktori DGOINKS HUB & Lokasi Mitra', 'DGOINKS HUB & Partner Directory')}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#68716B]">
              {bi(
                'Temukan DGOINKS HUB terdekat yang terverifikasi untuk layanan ambil di tempat (Self-Pickup), pengiriman lokal, dan ketersediaan stok resmi.',
                'Find verified local DGOINKS HUB locations supporting Self-Pickup, local delivery, and live stock availability.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <StatusBadge
              tone={filteredLocations.length > 0 ? 'success' : 'neutral'}
              label={bi(
                `${filteredLocations.length} Lokasi Publik Terverifikasi`,
                `${filteredLocations.length} Approved Public Locations`
              )}
            />
            <Button variant="outline" size="sm" onClick={() => onNavigate('shipping-policy')}>
              <span>{bi('Kebijakan Pengiriman', 'Shipping Policy')}</span>
            </Button>
          </div>
        </div>

        {/* Privacy Notice */}
        <div className="mt-5 flex items-start gap-2.5 rounded-[14px] border border-[#8FD85B]/45 bg-[#EAF6E5] px-4 py-3 text-xs leading-relaxed text-[#174B3D]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {bi(
              'Perlindungan privasi aktif: hanya DGOINKS HUB dan mitra terverifikasi oleh PT AINK JAYA SEJAHTERA yang menyetujui penayangan publik yang ditampilkan. Data pribadi pemilik akun tidak pernah diekspos.',
              'Privacy protection active: only partners verified by PT AINK JAYA SEJAHTERA and approved for public directory listing are shown. Personal records are never exposed.'
            )}
          </span>
        </div>

        {/* Split-Pane Directory + Map */}
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          {/* Left Panel */}
          <div className="flex flex-col rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 lg:col-span-5">
            <div className="relative">
              <label htmlFor="location-search-input" className="sr-only">
                {bi('Cari lokasi mitra berdasarkan kota, provinsi, atau nama', 'Search partner locations by city, province, or name')}
              </label>
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]"
                aria-hidden="true"
              />
              <input
                id="location-search-input"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={bi('Cari kota, provinsi, atau nama HUB...', 'Search city, province, or HUB name...')}
                className="h-11 w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] pl-10 pr-9 text-sm text-[#171A18] placeholder:text-[#68716B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#174B3D]"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={bi('Hapus pencarian lokasi', 'Clear location search')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#68716B] hover:text-[#171A18] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>

            <div className="mt-4">
              <p className="text-xs font-medium text-[#68716B]">
                {bi('Filter jenis lokasi', 'Filter location type')}
              </p>
              <div
                role="group"
                aria-label={bi('Pilihan kategori mitra', 'Partner category preference')}
                className="mt-2 grid grid-cols-2 gap-1 rounded-[12px] bg-[#F8FAF8] border border-[#E7EBE8] p-1 sm:flex sm:flex-wrap sm:items-center"
              >
                {tierFilters.map((tab) => (
                  <button
                    key={tab.value}
                    type="button"
                    onClick={() => setTierFilter(tab.value)}
                    className={`min-h-[36px] rounded-[8px] px-2.5 py-1 text-center text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer sm:flex-1 ${
                      tierFilter === tab.value
                        ? 'bg-[#FFFFFF] text-[#174B3D] shadow-xs border border-[#E7EBE8]'
                        : 'text-[#68716B] hover:text-[#171A18]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Scrollable Partner List */}
            <div className="mt-4 flex-1 max-h-[440px] overflow-y-auto pr-1">
              {loading ? (
                <LoadingState rows={2} />
              ) : error ? (
                <ErrorState message={error} onRetry={onRetry} />
              ) : filteredLocations.length > 0 ? (
                <div className="divide-y divide-[#E7EBE8]">
                  {filteredLocations.map((loc) => {
                    const isSelected = selectedId === loc.id;
                    const hubMeta = hubMetaById.get(loc.id);
                    return (
                      <button
                        key={loc.id}
                        type="button"
                        onClick={() => setSelectedId(loc.id)}
                        className={`w-full py-3.5 px-3 text-left transition-colors rounded-[14px] cursor-pointer ${
                          isSelected ? 'bg-[#EAF6E5]' : 'hover:bg-[#F8FAF8]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-display text-sm font-bold text-[#171A18]">
                            {loc.businessName}
                          </span>
                          <span className="text-xs font-semibold text-[#174B3D] whitespace-nowrap">
                            {formatPartnerTierLabel(loc.partnerTier, language)}
                          </span>
                        </div>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-[#68716B]">
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-[#174B3D]" aria-hidden="true" />
                          <span>
                            {loc.publicAddress ? `${loc.publicAddress} · ` : ''}
                            {loc.cityProvince}
                          </span>
                        </p>
                        {hubMeta ? (
                          <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                            {hubMeta.supportsPickup ? (
                              <span className="inline-flex items-center gap-1 rounded-[8px] border border-[#8FD85B]/45 bg-[#FFFFFF] px-2 py-0.5 font-medium text-[#174B3D]">
                                <Store className="h-3 w-3" aria-hidden="true" />
                                {bi('Pickup', 'Pickup')}
                              </span>
                            ) : null}
                            {hubMeta.supportsLocalDelivery ? (
                              <span className="inline-flex items-center gap-1 rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2 py-0.5 font-medium text-[#171A18]">
                                <Truck className="h-3 w-3 text-[#174B3D]" aria-hidden="true" />
                                {bi('Antar Lokal', 'Local Delivery')}
                              </span>
                            ) : null}
                            {hubMeta.availableSkuCount > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-[8px] bg-[#EAF6E5] px-2 py-0.5 font-semibold text-[#174B3D] tabular-nums">
                                <Package className="h-3 w-3" aria-hidden="true" />
                                {hubMeta.availableSkuCount} SKU
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                        {loc.publicContact || loc.operatingHours ? (
                          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#68716B]">
                            {loc.publicContact ? (
                              <span className="inline-flex items-center gap-1">
                                <Phone className="h-3 w-3" aria-hidden="true" />
                                {loc.publicContact}
                              </span>
                            ) : null}
                            {loc.operatingHours ? (
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3 w-3" aria-hidden="true" />
                                {loc.operatingHours}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : locations.length > 0 ? (
                <EmptyState
                  title={bi('Lokasi Tidak Ditemukan', 'No Matching Locations')}
                  description={bi(
                    'Tidak ada lokasi publik terverifikasi yang sesuai dengan pencarian kota atau kategori saat ini.',
                    'No verified public locations match your current city or category filter.'
                  )}
                  action={
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSearchQuery('');
                        setTierFilter('all');
                      }}
                    >
                      {bi('Atur Ulang Filter Direktori', 'Reset Directory Filters')}
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  title={bi('Belum Ada Lokasi Publik Disetujui', 'No Approved Public Locations Yet')}
                  description={bi(
                    'Lokasi DGOINKS HUB dan mitra resmi akan muncul di sini setelah disetujui tampil di direktori. Berminat membuka Hub di kota Anda?',
                    'Verified DGOINKS HUB and public partner locations will appear here once approved. Interested in opening a Hub in your city?'
                  )}
                  action={
                    <Button variant="primary" size="sm" onClick={() => onNavigate('register')}>
                      {bi('Daftar Akun Member DGOINKS', 'Register Member Account')}
                    </Button>
                  }
                />
              )}
            </div>
          </div>

          {/* Right Panel: Interactive Map Viewport */}
          <div className="lg:col-span-7">
            <PartnerMapViewport
              locations={filteredLocations}
              selectedId={selectedId}
              onSelectLocation={(loc) => setSelectedId(loc.id)}
              dbConfigured={dbConfigured}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
