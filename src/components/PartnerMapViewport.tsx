import { Compass, MapPin } from 'lucide-react';
import type { PublicPartnerLocation } from '../shared/ecosystem';
import { useLocalizedCopy } from '../utils/languageContext';

interface PartnerMapViewportProps {
  locations: PublicPartnerLocation[];
  selectedId: string | null;
  onSelectLocation: (loc: PublicPartnerLocation) => void;
  dbConfigured: boolean;
}

// Indonesia archipelago coordinate bounds for clean vector projection
const LAT_MIN = -11.2;
const LAT_MAX = 6.2;
const LNG_MIN = 94.8;
const LNG_MAX = 141.2;

function projectCoordinates(lat: number, lng: number): { x: number; y: number } {
  const x = ((lng - LNG_MIN) / (LNG_MAX - LNG_MIN)) * 100;
  const y = (1 - (lat - LAT_MIN) / (LAT_MAX - LAT_MIN)) * 100;
  return {
    x: Math.max(4, Math.min(96, x)),
    y: Math.max(6, Math.min(94, y)),
  };
}

const TIER_PIN_COLOR: Record<string, string> = {
  dgoinks_hub: '#28643B',
  distributor: '#63C6E8',
  reseller: '#9566D9',
  strategic_partner: '#57B9B2',
};

export function PartnerMapViewport({
  locations,
  selectedId,
  onSelectLocation,
  dbConfigured,
}: PartnerMapViewportProps) {
  const { bi } = useLocalizedCopy();
  const mappedLocations = locations.filter(
    (loc) => loc.latitude != null && loc.longitude != null
  );

  return (
    <div className="relative h-full min-h-[340px] lg:min-h-[540px] overflow-hidden rounded-[18px] border border-[#DCE8D0] bg-[#F1F3F2]">
      {/* Subtle Clean Geographic Grid */}
      <svg
        viewBox="0 0 800 420"
        className="h-full w-full object-cover"
        aria-label={bi('Peta sebaran lokasi mitra resmi DGOINKS', 'DGOINKS verified partner location map viewport')}
        role="img"
      >
        <rect width="800" height="420" fill="#EEF4F0" />
        {/* Latitude / Longitude Hairlines */}
        {[84, 168, 252, 336].map((y) => (
          <line key={`h-${y}`} x1="0" y1={y} x2="800" y2={y} stroke="#DCE5DF" strokeWidth="1" />
        ))}
        {[160, 320, 480, 640].map((x) => (
          <line key={`v-${x}`} x1={x} y1="0" x2={x} y2="420" stroke="#DCE5DF" strokeWidth="1" />
        ))}

        {/* Simplified Clean Nusantara / Archipelago Silhouette Reference */}
        <g fill="#FFFFFF" stroke="#D3DFD7" strokeWidth="1.5">
          {/* Sumatra */}
          <path d="M55 95 L130 140 L175 215 L155 245 L110 210 L45 125 Z" />
          {/* Java */}
          <path d="M175 268 L315 278 L322 296 L180 288 Z" />
          {/* Kalimantan */}
          <path d="M235 120 L340 105 L368 175 L335 225 L250 218 L230 165 Z" />
          {/* Sulawesi */}
          <path d="M410 128 L465 122 L455 170 L488 182 L458 228 L420 220 L422 178 L398 165 Z" />
          {/* Bali & Nusa Tenggara */}
          <path d="M335 288 L465 292 L468 304 L338 300 Z" />
          {/* Maluku & Papua */}
          <path d="M565 165 L655 155 L745 205 L752 260 L668 248 L602 225 L560 198 Z" />
        </g>
      </svg>

      {/* Real Database Pin Layer */}
      {mappedLocations.map((loc) => {
        const { x, y } = projectCoordinates(loc.latitude!, loc.longitude!);
        const isSelected = selectedId === loc.id;
        const pinColor = TIER_PIN_COLOR[loc.partnerTier] ?? '#28643B';
        return (
          <button
            key={loc.id}
            type="button"
            onClick={() => onSelectLocation(loc)}
            aria-label={bi(
              `Pilih ${loc.businessName} di ${loc.cityProvince}`,
              `Select ${loc.businessName} in ${loc.cityProvince}`
            )}
            style={{ left: `${x}%`, top: `${y}%` }}
            className={`absolute -translate-x-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#FFFFFF] shadow-sm transition-transform cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B] ${
              isSelected ? 'scale-125 z-20' : 'hover:scale-110 z-10'
            }`}
          >
            <span
              className="flex h-full w-full items-center justify-center rounded-full text-[#FFFFFF]"
              style={{ backgroundColor: pinColor }}
            >
              <MapPin className="h-4 w-4" aria-hidden="true" />
            </span>
          </button>
        );
      })}

      {/* Legend Bar (Bottom Left) */}
      <div className="absolute bottom-3 left-3 right-3 sm:right-auto rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF]/95 px-3.5 py-2 text-xs text-[#5A695E] backdrop-blur-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#17211B]">
            <Compass className="h-3.5 w-3.5 text-[#28643B]" aria-hidden="true" />
            <span>{bi('Peta Koordinat Terverifikasi', 'Verified Coordinate Map')}</span>
          </span>
          <span className="font-mono tabular-nums">
            {mappedLocations.length} {bi('titik tersemat', 'pinned')}
          </span>
        </div>
      </div>

      {/* Empty Map Overlay */}
      {mappedLocations.length === 0 ? (
        <div className="absolute inset-0 flex items-center justify-center p-4 sm:p-6">
          <div className="max-w-md rounded-[16px] border border-[#DCE8D0] bg-[#FFFFFF]/95 p-5 sm:p-6 text-center shadow-xs backdrop-blur-xs">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[12px] bg-[#DDF2C5] text-[#28643B]">
              <MapPin className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-3 font-display text-base font-bold text-[#17211B]">
              {bi('Belum Ada Koordinat Publik Terverifikasi', 'No Verified Public Coordinates Yet')}
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#5A695E]">
              {dbConfigured
                ? bi(
                    'Pin lokasi akan tampil otomatis setelah PT AINK JAYA SEJAHTERA menyetujui mitra dengan izin tampil direktori dan koordinat terverifikasi.',
                    'Map pins appear automatically once PT AINK JAYA SEJAHTERA approves partner locations with public directory consent and verified coordinates.'
                  )
                : bi(
                    'Hubungkan database dan setujui data direktori mitra untuk menampilkan pin lokasi pada peta.',
                    'Connect Turso credentials and approve partner directory records to populate map pins. No addresses or coordinates are fabricated.'
                  )}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
