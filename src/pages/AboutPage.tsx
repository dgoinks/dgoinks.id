import { ArrowRight, Globe2, HeartHandshake, Leaf, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AppRoute, PublicPageRecord } from '../shared/ecosystem';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { useLocalizedCopy } from '../utils/languageContext';

interface AboutPageProps {
  onNavigate: (route: AppRoute) => void;
  onPageLoaded?: (page: PublicPageRecord) => void;
}

const ABOUT_IMAGE_PATH = '/src/assets/images/about_natural_botanicals_1794788167541.jpg';

export function AboutPage({ onNavigate, onPageLoaded }: AboutPageProps) {
  const { bi } = useLocalizedCopy();
  const [imgError, setImgError] = useState(false);
  const [cmsAbout, setCmsAbout] = useState<PublicPageRecord | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/public/pages/about')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.page) return;
        setCmsAbout(data.page as PublicPageRecord);
        onPageLoaded?.(data.page as PublicPageRecord);
      })
      .catch(() => {
        // Ignore non-fatal fetch error, preserve baseline
      });
    return () => {
      active = false;
    };
  }, [onPageLoaded]);

  const commitments = [
    {
      title: bi('Komitmen Alami, Halal & Thoyyib', 'Natural, Halal & Thoyyib Commitment'),
      body: bi(
        'Setiap pengembangan produk DGOINKS berpedoman pada kepatuhan halal dan prinsip thoyyib—memastikan bahan baku, penanganan, serta penyajiannya bersih, aman, dan sesuai standar masyarakat.',
        'Every product direction under DGOINKS is guided by halal compliance and thoyyib integrity—ensuring ingredients, handling, and presentation remain clean and safe.'
      ),
      Icon: ShieldCheck,
    },
    {
      title: bi('Tanggung Jawab Lingkungan', 'Environmental Responsibility'),
      body: bi(
        'PT AINK JAYA SEJAHTERA mengutamakan pemilihan bahan alami yang bertanggung jawab serta kemasan yang bijak guna menekan limbah berlebih sepanjang rantai pasok mitra.',
        'PT AINK JAYA SEJAHTERA prioritizes mindful sourcing and responsible packaging practices designed to minimize avoidable waste across our partner supply chain.'
      ),
      Icon: Globe2,
    },
    {
      title: bi('Komitmen Kemitraan Berkelanjutan', 'Partnership Commitment'),
      body: bi(
        'Kami memandang pemasok, UMKM lokal, DGOINKS HUB, dan Affiliate Reseller sebagai mitra ekosistem jangka panjang, didukung tata kelola operasional yang transparan.',
        'We view suppliers, local SMEs, DGOINKS HUBs, and Affiliate Resellers as long-term ecosystem collaborators supported by transparent operations.'
      ),
      Icon: HeartHandshake,
    },
  ];

  const coreValues = [
    bi('Kebaikan Alami (Natural Goodness)', 'Natural Goodness'),
    bi('Halal dan Thoyyib', 'Halal and Thoyyib'),
    bi('Bahan Baku Alami Pilihan', 'Natural Ingredients'),
    bi('Kualitas dan Kepercayaan', 'Quality and Trust'),
    bi('Tanggung Jawab Lingkungan', 'Environmental Responsibility'),
    bi('Kemitraan dan Kolaborasi Berkelanjutan', 'Sustainable Partnership & Collaboration'),
    bi('Harga Resmi Satu Pintu', 'Centralized Official Pricing'),
  ];

  return (
    <div className="bg-[#FFFFFF]">
      {/* Page Header */}
      <section className="border-b border-[#E7EBE8] bg-[#F8FAF8] py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid items-stretch gap-8 sm:gap-10 lg:grid-cols-12">
            <div className="flex flex-col justify-center lg:col-span-7">
              <p className="text-sm font-semibold text-[#174B3D]">
                {bi('Tentang DGOINKS · PT AINK JAYA SEJAHTERA', 'About DGOINKS · PT AINK JAYA SEJAHTERA')}
              </p>
              <h1
                className="mt-3 font-display font-bold tracking-tight text-[#171A18]"
                style={{ fontSize: 'clamp(1.85rem, 3.5vw, 3rem)', lineHeight: 1.12 }}
              >
                {cmsAbout?.title ||
                  bi(
                    'Membangun Ekosistem Produk Alami yang Terpercaya',
                    'Building a Trusted Natural Products Ecosystem'
                  )}
              </h1>
              <p className="mt-4 text-base leading-relaxed text-[#68716B]">
                {cmsAbout?.summary ||
                  bi(
                    'DGOINKS adalah merek produk alami dan ekosistem bisnis resmi yang dikembangkan oleh PT AINK JAYA SEJAHTERA. Platform kami menghubungkan pemasok hulu, UMKM pilihan, gudang pusat perusahaan, DGOINKS HUB lokal, Affiliate Reseller, dan pelanggan dalam satu sistem terkoordinasi.',
                    'DGOINKS is a natural products brand and business ecosystem developed by PT AINK JAYA SEJAHTERA connecting suppliers, central warehousing, DGOINKS HUBs, Affiliate Resellers, and customers.'
                  )}
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Button variant="deep" size="sm" onClick={() => onNavigate('commitment')}>
                  <span>{bi('Lihat Keunggulan & Komitmen', 'Excellence & Commitments')}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button variant="outline" size="sm" onClick={() => onNavigate('products')}>
                  <span>{bi('Jelajahi Produk', 'Explore Products')}</span>
                </Button>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="h-full min-h-[240px] sm:min-h-[260px] overflow-hidden rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF]">
                {!imgError ? (
                  <img
                    src={cmsAbout?.heroImageUrl || ABOUT_IMAGE_PATH}
                    alt={bi(
                      'Tanaman herbal alami, botol minyak nabati, dan bahan baku organik',
                      'Pure botanical herbs and raw natural ingredients'
                    )}
                    referrerPolicy="no-referrer"
                    onError={() => setImgError(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full min-h-[240px] flex-col items-center justify-center bg-[#EAF6E5] p-8">
                    <Leaf className="h-10 w-10 text-[#174B3D]" aria-hidden="true" />
                    <p className="mt-3 font-display text-sm font-semibold text-[#174B3D]">
                      {bi('Kebaikan Alami', 'Natural Goodness')}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Brand Story, Vision & Mission */}
      <section className="border-b border-[#E7EBE8] py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-4" padding="lg" surface="soft-green">
              <p className="text-xs font-semibold text-[#174B3D]">
                {bi('Kisah Kami', 'Brand Story')}
              </p>
              <h2 className="mt-2 font-display text-xl font-bold text-[#171A18]">
                {bi('Mengapa DGOINKS Hadir', 'Why DGOINKS Exists')}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#174B3D]">
                {cmsAbout?.subtitle ||
                  bi(
                    'Produk alami untuk kebutuhan harian layak didukung jaringan distribusi yang sama baiknya dengan kualitas bahannya. DGOINKS didirikan di bawah PT AINK JAYA SEJAHTERA untuk menjembatani produsen berkualitas dengan masyarakat secara transparan.',
                    'Everyday natural products deserve a distribution network as thoughtful as their ingredients, established under PT AINK JAYA SEJAHTERA.'
                  )}
              </p>
            </Card>

            <Card className="lg:col-span-4" padding="lg">
              <p className="text-xs font-semibold text-[#68716B]">{bi('Visi', 'Vision')}</p>
              <h2 className="mt-2 font-display text-xl font-bold text-[#171A18]">
                {bi('Gaya Hidup Alami Berkelanjutan', 'Sustainable Natural Living')}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#68716B]">
                {bi(
                  'Menumbuhkan ekosistem produk alami berstandar halal dan thoyyib yang andal bagi rumah tangga, sekaligus membuka peluang kemitraan yang adil dan berkelanjutan.',
                  'To grow a dependable, halal-and-thoyyib natural products ecosystem delivering daily goodness to households.'
                )}
              </p>
            </Card>

            <Card className="lg:col-span-4" padding="lg">
              <p className="text-xs font-semibold text-[#68716B]">{bi('Misi', 'Mission')}</p>
              <h2 className="mt-2 font-display text-xl font-bold text-[#171A18]">
                {bi('Eksekusi Terhubung', 'Connected Execution')}
              </h2>
              <ul className="mt-3 space-y-2 text-sm leading-relaxed text-[#68716B]">
                <li>
                  · {bi(
                    'Mengkurasi produk berbahan alami yang bertumpu pada mutu dan kepercayaan.',
                    'Curate natural-ingredient products anchored in quality and trust.'
                  )}
                </li>
                <li>
                  · {bi(
                    'Menghubungkan pemasok, UMKM, DGOINKS HUB, dan Affiliate Reseller secara transparan.',
                    'Connect suppliers, DGOINKS HUBs, and Affiliate Resellers transparently.'
                  )}
                </li>
                <li>
                  · {bi(
                    'Menjunjung tinggi kelestarian lingkungan serta tata kelola administrasi yang tertib.',
                    'Uphold environmental responsibility and administrative integrity.'
                  )}
                </li>
              </ul>
            </Card>
          </div>
        </div>
      </section>

      {/* Commitments & Values */}
      <section className="py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-8 lg:gap-10 lg:grid-cols-12">
            <div className="lg:col-span-7 space-y-5">
              <div>
                <p className="text-sm font-semibold text-[#174B3D]">
                  {bi('Prinsip Operasional', 'Operational Principles')}
                </p>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#171A18]">
                  {bi('Komitmen Utama Kami', 'Our Core Commitments')}
                </h2>
              </div>

              <div className="space-y-4">
                {commitments.map(({ title, body, Icon }) => (
                  <Card key={title} padding="md">
                    <div className="flex items-start gap-4">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-[#EAF6E5] text-[#174B3D]">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div>
                        <h3 className="font-display text-base font-bold text-[#171A18]">{title}</h3>
                        <p className="mt-1.5 text-sm leading-relaxed text-[#68716B]">{body}</p>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5">
              <Card padding="lg" surface="offwhite" className="h-full flex flex-col justify-between">
                <div>
                  <p className="text-sm font-semibold text-[#174B3D]">
                    {bi('Nilai-Nilai Merek', 'Brand Values')}
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-bold text-[#171A18]">
                    {bi('Tujuh Pilar DGOINKS', 'Seven Pillars of DGOINKS')}
                  </h2>
                  <ol className="mt-6 space-y-3 divide-y divide-[#E7EBE8]">
                    {coreValues.map((val, idx) => (
                      <li
                        key={val}
                        className="flex items-center justify-between pt-3 first:pt-0 text-sm gap-3"
                      >
                        <span className="font-medium text-[#171A18]">{val}</span>
                        <span className="font-mono text-xs text-[#68716B] tabular-nums shrink-0">
                          0{idx + 1}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="mt-8 border-t border-[#E7EBE8] pt-6 flex flex-wrap gap-3">
                  <Button variant="primary" onClick={() => onNavigate('products')}>
                    <span>{bi('Jelajahi Katalog Produk', 'Explore Product Catalog')}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button variant="outline" onClick={() => onNavigate('contact')}>
                    <span>{bi('Hubungi Kami', 'Contact Us')}</span>
                  </Button>
                </div>
              </Card>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
