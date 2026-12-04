import { ArrowRight, Globe2, HeartHandshake, Leaf, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import type { AppRoute } from '../shared/ecosystem';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { useLocalizedCopy } from '../utils/languageContext';

interface AboutPageProps {
  onNavigate: (route: AppRoute) => void;
}

const ABOUT_IMAGE_PATH = '/src/assets/images/about_natural_botanicals_1794788167541.jpg';

export function AboutPage({ onNavigate }: AboutPageProps) {
  const { bi } = useLocalizedCopy();
  const [imgError, setImgError] = useState(false);

  const commitments = [
    {
      title: bi('Komitmen Alami, Halal & Thoyyib', 'Natural, Halal & Thoyyib Commitment'),
      body: bi(
        'Setiap pengembangan produk DGOINKS berpedoman pada kepatuhan halal dan prinsip thoyyib—memastikan bahan baku, penanganan, serta penyajiannya bersih, aman, dan sesuai standar masyarakat.',
        'Every product direction under DGOINKS is guided by halal compliance and thoyyib integrity—ensuring ingredients, handling, and presentation remain clean, safe, and respectful of community standards.'
      ),
      Icon: ShieldCheck,
    },
    {
      title: bi('Tanggung Jawab Lingkungan', 'Environmental Responsibility'),
      body: bi(
        'PT AINK JAYA SEJAHTERA mengutamakan pemilihan bahan alami yang bertanggung jawab serta kemasan ramah lingkungan guna menekan limbah berlebih sepanjang rantai pasok mitra.',
        'PT AINK JAYA SEJAHTERA prioritizes mindful sourcing and responsible packaging practices designed to minimize avoidable waste across our partner supply chain.'
      ),
      Icon: Globe2,
    },
    {
      title: bi('Komitmen Kemitraan Berkelanjutan', 'Partnership Commitment'),
      body: bi(
        'Kami memandang pemasok, distributor, DGOINKS Hub, dan reseller sebagai mitra ekosistem jangka panjang, didukung peninjauan terstruktur dan tata kelola operasional yang transparan.',
        'We view suppliers, distributors, DGOINKS Hubs, and resellers as long-term ecosystem collaborators rather than isolated transactions, supported by structured review and transparent operations.'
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
    bi('Kemitraan dan Kolaborasi', 'Partnership and Collaboration'),
    bi('Pengembangan Bisnis Berkelanjutan', 'Sustainable Business Development'),
  ];

  return (
    <div className="bg-[#FFFFFF]">
      {/* Page Header */}
      <section className="border-b border-[#DCE8D0] bg-[#FAFFF4] py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid items-stretch gap-8 sm:gap-10 lg:grid-cols-12">
            <div className="flex flex-col justify-center lg:col-span-7">
              <p className="text-sm font-semibold text-[#28643B]">
                {bi('Tentang DGOINKS · PT AINK JAYA SEJAHTERA', 'About DGOINKS · PT AINK JAYA SEJAHTERA')}
              </p>
              <h1
                className="mt-3 font-display font-bold tracking-tight text-[#17211B]"
                style={{ fontSize: 'clamp(1.85rem, 3.5vw, 3rem)', lineHeight: 1.12 }}
              >
                {bi(
                  'Membangun Ekosistem Produk Alami yang Terpercaya',
                  'Building a Trusted Natural Products Ecosystem'
                )}
              </h1>
              <p className="mt-5 text-base leading-relaxed text-[#5A695E]">
                {bi(
                  'DGOINKS adalah merek produk alami dan ekosistem bisnis resmi yang dikembangkan oleh',
                  'DGOINKS is a natural products brand and business ecosystem developed by'
                )}{' '}
                <strong className="font-semibold text-[#17211B]">PT AINK JAYA SEJAHTERA</strong>.{' '}
                {bi(
                  'Platform digital kami menghubungkan pemasok hulu, distributor regional, DGOINKS Hub lokal, reseller komunitas, dan pelanggan akhir dalam satu sistem yang terkoordinasi.',
                  'Our digital foundation brings together upstream suppliers, regional distributors, local DGOINKS Hubs, community resellers, and end customers on a single coordinated platform.'
                )}
              </p>
              <p className="mt-3 text-sm leading-relaxed text-[#5A695E]">
                {bi(
                  'Kami berfokus pada penciptaan nilai nyata—memadukan bahan-bahan alami berkualitas dengan standar operasional yang jelas dan akuntabel.',
                  'We focus exclusively on authentic value creation—combining natural ingredients with clear operational standards and measurable accountability.'
                )}
              </p>
            </div>

            <div className="lg:col-span-5">
              <div className="h-full min-h-[240px] sm:min-h-[260px] overflow-hidden rounded-[20px] border border-[#DCE8D0] bg-[#FFFFFF]">
                {!imgError ? (
                  <img
                    src={ABOUT_IMAGE_PATH}
                    alt={bi(
                      'Tanaman herbal alami, botol minyak nabati, dan bahan baku organik di atas batu travertin',
                      'Pure botanical herbs, natural oil vessels, and raw organic ingredients on clean travertine stone'
                    )}
                    referrerPolicy="no-referrer"
                    onError={() => setImgError(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full min-h-[240px] flex-col items-center justify-center bg-[#DDF2C5] p-8">
                    <Leaf className="h-10 w-10 text-[#28643B]" aria-hidden="true" />
                    <p className="mt-3 font-display text-sm font-semibold text-[#28643B]">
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
      <section className="border-b border-[#DCE8D0] py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-4" padding="lg" surface="soft-green">
              <p className="text-xs font-semibold text-[#28643B]">
                {bi('Kisah Kami', 'Brand Story')}
              </p>
              <h2 className="mt-2 font-display text-xl font-bold text-[#17211B]">
                {bi('Mengapa DGOINKS Hadir', 'Why DGOINKS Exists')}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#28643B]">
                {bi(
                  'Produk alami untuk kebutuhan harian layak didukung jaringan distribusi yang sama baiknya dengan kualitas bahannya. DGOINKS didirikan di bawah PT AINK JAYA SEJAHTERA untuk menjembatani produsen berkualitas dengan masyarakat melalui sistem digital yang rapi dan transparan.',
                  'Everyday natural products deserve a distribution network as thoughtful as their ingredients. DGOINKS was established under PT AINK JAYA SEJAHTERA to bridge quality producers with local communities through structured, transparent digital coordination.'
                )}
              </p>
            </Card>

            <Card className="lg:col-span-4" padding="lg">
              <p className="text-xs font-semibold text-[#5A695E]">{bi('Visi', 'Vision')}</p>
              <h2 className="mt-2 font-display text-xl font-bold text-[#17211B]">
                {bi('Gaya Hidup Alami Berkelanjutan', 'Sustainable Natural Living')}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#5A695E]">
                {bi(
                  'Menumbuhkan ekosistem produk alami berstandar halal dan thoyyib yang andal bagi rumah tangga, sekaligus membuka peluang pertumbuhan usaha yang adil dan berkelanjutan bagi setiap mitra terverifikasi.',
                  'To grow a dependable, halal-and-thoyyib natural products ecosystem that delivers genuine daily goodness to households while enabling fair, sustainable growth for every verified partner tier.'
                )}
              </p>
            </Card>

            <Card className="lg:col-span-4" padding="lg">
              <p className="text-xs font-semibold text-[#5A695E]">{bi('Misi', 'Mission')}</p>
              <h2 className="mt-2 font-display text-xl font-bold text-[#17211B]">
                {bi('Eksekusi Terhubung', 'Connected Execution')}
              </h2>
              <ul className="mt-3 space-y-2 text-sm leading-relaxed text-[#5A695E]">
                <li>
                  · {bi(
                    'Mengkurasi produk berbahan alami yang bertumpu pada mutu dan kepercayaan.',
                    'Curate natural-ingredient products anchored in quality and trust.'
                  )}
                </li>
                <li>
                  · {bi(
                    'Menghubungkan pemasok, distributor, DGOINKS Hub, dan reseller secara transparan.',
                    'Connect suppliers, distributors, DGOINKS Hubs, and resellers transparently.'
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
                <p className="text-sm font-semibold text-[#28643B]">
                  {bi('Prinsip Operasional', 'Operational Principles')}
                </p>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#17211B]">
                  {bi('Komitmen Utama Kami', 'Our Core Commitments')}
                </h2>
              </div>

              <div className="space-y-4">
                {commitments.map(({ title, body, Icon }) => (
                  <Card key={title} padding="md">
                    <div className="flex items-start gap-4">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-[#DDF2C5] text-[#28643B]">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div>
                        <h3 className="font-display text-base font-bold text-[#17211B]">{title}</h3>
                        <p className="mt-1.5 text-sm leading-relaxed text-[#5A695E]">{body}</p>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5">
              <Card padding="lg" surface="offwhite" className="h-full flex flex-col justify-between">
                <div>
                  <p className="text-sm font-semibold text-[#28643B]">
                    {bi('Nilai-Nilai Merek', 'Brand Values')}
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-bold text-[#17211B]">
                    {bi('Tujuh Pilar DGOINKS', 'Seven Pillars of DGOINKS')}
                  </h2>
                  <ol className="mt-6 space-y-3 divide-y divide-[#DCE8D0]">
                    {coreValues.map((val, idx) => (
                      <li
                        key={val}
                        className="flex items-center justify-between pt-3 first:pt-0 text-sm gap-3"
                      >
                        <span className="font-medium text-[#17211B]">{val}</span>
                        <span className="font-mono text-xs text-[#5A695E] tabular-nums shrink-0">
                          0{idx + 1}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="mt-8 border-t border-[#DCE8D0] pt-6 flex flex-wrap gap-3">
                  <Button variant="primary" onClick={() => onNavigate('products')}>
                    <span>{bi('Jelajahi Katalog Produk', 'Explore Product Catalog')}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button variant="outline" onClick={() => onNavigate('contact')}>
                    <span>{bi('Hubungi Tim Kami', 'Contact Team')}</span>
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
