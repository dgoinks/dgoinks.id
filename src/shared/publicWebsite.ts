import type { AppRoute, ProductCategoryRecord, ProductRecord, PublicPageRecord } from './ecosystem';

export interface DefaultPublicPageSeed {
  slug: string;
  titleId: string;
  titleEn: string;
  subtitleId: string;
  subtitleEn: string;
  metaTitle: string;
  metaDescription: string;
  summaryId: string;
  summaryEn: string;
  contentBodyId: string;
}

export const PUBLIC_PAGE_SLUGS = [
  'about',
  'commitment',
  'privacy',
  'terms',
  'shipping-policy',
  'return-policy',
] as const;

export type PublicPageSlug = (typeof PUBLIC_PAGE_SLUGS)[number];

/**
 * Honest baseline templates for PT AINK JAYA SEJAHTERA / DGOINKS public pages.
 * Never fabricates testimonials, sales statistics, or unverified certifications.
 * Fully editable through Admin Website Content CMS.
 */
export const DEFAULT_PUBLIC_PAGES: Record<PublicPageSlug, DefaultPublicPageSeed> = {
  about: {
    slug: 'about',
    titleId: 'Tentang DGOINKS & PT AINK JAYA SEJAHTERA',
    titleEn: 'About DGOINKS & PT AINK JAYA SEJAHTERA',
    subtitleId: 'Kebaikan Alami yang Terkurasi, Halal & Thoyyib, dan Bertumbuh Bersama Mitra',
    subtitleEn: 'Curated Natural Goodness Built with Halal & Thoyyib Transparency',
    metaTitle: 'Tentang DGOINKS | Natural Goodness — PT AINK JAYA SEJAHTERA',
    metaDescription:
      'Profil resmi DGOINKS di bawah naungan PT AINK JAYA SEJAHTERA. Produk alami halal & thoyyib dengan kemitraan DGOINKS HUB dan Affiliate Reseller resmi.',
    summaryId:
      'DGOINKS adalah merek produk alami dari PT AINK JAYA SEJAHTERA yang mengedepankan bahan terkurasi, prinsip halal dan thoyyib, serta tata kelola distribusi langsung yang transparan.',
    summaryEn:
      'DGOINKS is the natural goodness brand of PT AINK JAYA SEJAHTERA focused on curated ingredients, halal & thoyyib principles, and transparent direct distribution.',
    contentBodyId: [
      '## Identitas & Visi Kami',
      'DGOINKS (Natural Goodness) dikembangkan oleh **PT AINK JAYA SEJAHTERA** untuk menghadirkan pilihan produk alami yang bersih, terukur komposisinya, dan mudah dijangkau keluarga Indonesia.',
      '## Tata Kelola Produk Terpusat',
      'Setiap produk dalam katalog DGOINKS dikurasi dan ditetapkan harga resminya secara terpusat oleh perusahaan, baik produk produksi sendiri, kemitraan pemasok terverifikasi, maupun produk UMKM pilihan.',
      '## Ekosistem Distribusi Berkelanjutan',
      'Pemenuhan pesanan pelanggan didukung oleh jaringan titik layanan resmi **DGOINKS HUB** di berbagai daerah serta promosi jujur tanpa syarat stok wajib oleh **Affiliate Reseller**.',
    ].join('\n\n'),
  },
  commitment: {
    slug: 'commitment',
    titleId: 'Keunggulan & Komitmen DGOINKS',
    titleEn: 'DGOINKS Excellence & Commitments',
    subtitleId: 'Prinsip Natural, Halal & Thoyyib, Ramah Lingkungan, dan Kemitraan Berkelanjutan',
    subtitleEn: 'Natural, Halal & Thoyyib, Eco-Conscious, and Sustainable Partnership Principles',
    metaTitle: 'Keunggulan dan Komitmen DGOINKS — PT AINK JAYA SEJAHTERA',
    metaDescription:
      'Komitmen DGOINKS pada bahan alami berkualitas, prinsip halal dan thoyyib, transparansi informasi produk, serta kemitraan berkelanjutan.',
    summaryId:
      'Enam pilar kerja PT AINK JAYA SEJAHTERA dalam menjaga mutu produk DGOINKS dari hulu hingga ke tangan pelanggan.',
    summaryEn:
      'Six core operating principles guiding PT AINK JAYA SEJAHTERA from sourcing to customer fulfillment.',
    contentBodyId: [
      '## 1. Bahan Alami Berkualitas',
      'Informasi komposisi bahan alami, nilai gizi yang tersedia, serta aturan pakai ditampilkan jujur sesuai catatan katalog resmi.',
      '## 2. Halal dan Thoyyib',
      'DGOINKS berkomitmen menjaga standar kehalalan, kebersihan proses, serta keamanan penyimpanan pada gudang pusat dan DGOINKS HUB.',
      '## 3. Transparansi Tanpa Klaim Berlebihan',
      'Kami hanya menampilkan spesifikasi, asal bahan, dan referensi halal yang benar-benar tercatat dalam data resmi perusahaan.',
      '## 4. Ramah Lingkungan & Bertanggung Jawab',
      'Mendorong efisiensi kemasan, penanganan produk yang tepat, dan kemitraan bersama produsen lokal serta UMKM yang bertanggung jawab.',
      '## 5. Harga Resmi Satu Pintu',
      'Harga jual resmi ditetapkan terpusat oleh PT AINK JAYA SEJAHTERA agar konsumen menerima nilai yang konsisten di seluruh kanal.',
      '## 6. Kemitraan Berkelanjutan Tanpa Skema MLM',
      'Tidak ada sistem downline atau komisi perekrutan. Mitra bertumbuh melalui layanan nyata dan penjualan produk yang sah.',
    ].join('\n\n'),
  },
  privacy: {
    slug: 'privacy',
    titleId: 'Kebijakan Privasi',
    titleEn: 'Privacy Policy',
    subtitleId: 'Perlindungan Data Akun, Transaksi, dan Privasi Pengunjung DGOINKS',
    subtitleEn: 'Protection of Account, Transaction, and Visitor Privacy at DGOINKS',
    metaTitle: 'Kebijakan Privasi | DGOINKS — PT AINK JAYA SEJAHTERA',
    metaDescription:
      'Penjelasan penggunaan dan perlindungan data pribadi pelanggan, member, dan mitra pada platform DGOINKS milik PT AINK JAYA SEJAHTERA.',
    summaryId:
      'Kebijakan privasi resmi untuk pendaftaran akun, pemrosesan pesanan, verifikasi kemitraan, dan keamanan sesi pengguna di situs DGOINKS.',
    summaryEn:
      'Official privacy policy covering account registration, order processing, partner verification, and session security.',
    contentBodyId: [
      '## Data yang Kami Kumpulkan',
      'Saat Anda berbelanja sebagai tamu, mendaftar sebagai Member, atau mengajukan kemitraan, PT AINK JAYA SEJAHTERA hanya mengumpulkan informasi yang relevan seperti nama lengkap, alamat email, nomor WhatsApp, dan alamat pengiriman pesanan.',
      '## Penggunaan Data & Kerahasiaan',
      'Data Anda digunakan untuk memproses pesanan, verifikasi pembayaran, koordinasi pengiriman melalui DGOINKS HUB, serta layanan dukungan pelanggan. Kami tidak memperjualbelikan data pribadi Anda kepada pihak ketiga.',
      '## Perlindungan Direktori Mitra',
      'Hanya mitra terverifikasi yang menyetujui penayangan publik yang ditampilkan di halaman direktori DGOINKS HUB, dan data sensitif pemilik akun tetap terlindungi.',
      '## Hak Pembaruan & Pertanyaan',
      'Anda dapat memperbarui data profil melalui Ruang Anggota atau menghubungi tim admin PT AINK JAYA SEJAHTERA melalui halaman Hubungi Kami.',
    ].join('\n\n'),
  },
  terms: {
    slug: 'terms',
    titleId: 'Syarat dan Ketentuan',
    titleEn: 'Terms and Conditions',
    subtitleId: 'Ketentuan Penggunaan Layanan, Pembelian Produk, Akun Member, dan Kemitraan DGOINKS',
    subtitleEn: 'Terms Governing Storefront Usage, Orders, Member Accounts, and Partnerships',
    metaTitle: 'Syarat dan Ketentuan | DGOINKS — PT AINK JAYA SEJAHTERA',
    metaDescription:
      'Syarat dan ketentuan resmi pemakaian website, pemesanan produk, keanggotaan, dan program kemitraan DGOINKS.',
    summaryId:
      'Pedoman hak dan kewajiban pelanggan, Member, Affiliate Reseller, dan DGOINKS HUB dalam ekosistem resmi PT AINK JAYA SEJAHTERA.',
    summaryEn:
      'Official terms and obligations for customers, Members, Affiliate Resellers, and DGOINKS HUB partners.',
    contentBodyId: [
      '## Ketentuan Umum',
      'Dengan mengakses situs dan melakukan pemesanan pada platform DGOINKS, Anda menyetujui ketentuan transaksi dan etika penggunaan layanan yang ditetapkan oleh PT AINK JAYA SEJAHTERA.',
      '## Harga Resmi & Ketersediaan Stok',
      'Harga produk yang mengikat adalah harga resmi yang tervalidasi oleh sistem server pada saat pesanan dibuat, sesuai ketersediaan stok aktual pada gudang pusat maupun DGOINKS HUB.',
      '## Akun Member & Kemitraan',
      'Satu pengguna memiliki satu akun utama beserta ID Member unik. Status sebagai Affiliate Reseller atau DGOINKS HUB hanya aktif setelah melalui proses pengajuan, pemenuhan syarat, dan persetujuan resmi perusahaan.',
      '## Larangan Penyalahgunaan',
      'Pengguna dilarang melakukan manipulasi referral, klaim manfaat kesehatan yang menyesatkan, atau skema perekrutan berjenjang mengatasnamakan DGOINKS.',
    ].join('\n\n'),
  },
  'shipping-policy': {
    slug: 'shipping-policy',
    titleId: 'Kebijakan Pengiriman',
    titleEn: 'Shipping Policy',
    subtitleId: 'Alur Pemenuhan Gudang Pusat, Pengiriman Lokal DGOINKS HUB, dan Ambil di Tempat',
    subtitleEn: 'Central Warehouse Fulfillment, DGOINKS HUB Local Delivery, and Pickup',
    metaTitle: 'Kebijakan Pengiriman | DGOINKS — PT AINK JAYA SEJAHTERA',
    metaDescription:
      'Informasi pemrosesan pesanan, opsi pengiriman dari gudang pusat maupun DGOINKS HUB terdekat, serta fasilitas ambil langsung (pickup).',
    summaryId:
      'Penjelasan jalur pemenuhan pesanan dari Gudang Pusat PT AINK JAYA SEJAHTERA dan jaringan DGOINKS HUB resmi.',
    summaryEn:
      'Explanation of order fulfillment channels from PT AINK JAYA SEJAHTERA Central Warehouse and approved DGOINKS HUBs.',
    contentBodyId: [
      '## Sumber Pengiriman Resmi',
      'Pesanan Anda diproses secara terstruktur melalui Gudang Pusat PT AINK JAYA SEJAHTERA atau DGOINKS HUB terdekat yang terverifikasi sesuai ketersediaan stok.',
      '## Pilihan Layanan Pemenuhan',
      'Pelanggan dapat memilih pengiriman ke alamat tujuan melalui kurir atau layanan ambil langsung (Self-Pickup) di titik layanan DGOINKS HUB yang mendukung pengambilan lokal.',
      '## Pemrosesan & Pelacakan Pesanan',
      'Pesanan mulai disiapkan setelah status pembayaran terverifikasi. Anda dapat memantau nomor resi atau status pengambilan langsung melalui halaman Lacak Pesanan maupun Ruang Anggota.',
    ].join('\n\n'),
  },
  'return-policy': {
    slug: 'return-policy',
    titleId: 'Kebijakan Pengembalian',
    titleEn: 'Return & Refund Policy',
    subtitleId: 'Ketentuan Penanganan Produk Rusak, Salah Kirim, dan Pemeriksaan Kualitas',
    subtitleEn: 'Handling Damaged Items, Wrong Shipments, and Quality Inspection',
    metaTitle: 'Kebijakan Pengembalian | DGOINKS — PT AINK JAYA SEJAHTERA',
    metaDescription:
      'Ketentuan pengajuan pengembalian produk DGOINKS apabila barang diterima dalam kondisi rusak, tidak sesuai pesanan, atau segel bermasalah.',
    summaryId:
      'Prosedur pengajuan pemeriksaan ulang dan tindak lanjut apabila pesanan mengalami kendala fisik saat diterima.',
    summaryEn:
      'Official procedure for submitting return inspections when delivered items arrive damaged or mismatched.',
    contentBodyId: [
      '## Kriteria Pengajuan Pengembalian',
      'Pelanggan berhak mengajukan pemeriksaan pengembalian apabila produk diterima dalam keadaan kemasan rusak berat, bocor, jumlah kurang, atau varian tidak sesuai invoice pesanan.',
      '## Bukti & Batas Waktu Laporan',
      'Mohon sertakan nomor pesanan, foto kondisi produk saat diterima, serta deskripsi kendala melalui halaman Hubungi Kami atau menu riwayat pesanan di Ruang Anggota.',
      '## Pemeriksaan & Penyelesaian',
      'Tim operasional PT AINK JAYA SEJAHTERA atau DGOINKS HUB akan memverifikasi laporan dan menindaklanjuti sesuai hasil pemeriksaan kualitas.',
    ].join('\n\n'),
  },
};

export const DEFAULT_HOMEPAGE_CMS_SECTIONS: Record<
  string,
  { title: string; subtitle: string; body: Record<string, unknown> }
> = {
  homepage_hero: {
    title: 'Kebaikan Alami untuk Gaya Hidup Sehat Keluarga Indonesia',
    subtitle:
      'Produk alami terkurasi dari PT AINK JAYA SEJAHTERA dengan standar halal & thoyyib, harga resmi satu pintu, dan dukungan jaringan DGOINKS HUB.',
    body: {
      eyebrow: 'DGOINKS — Natural Goodness',
      ctaLabel: 'Belanja Sekarang',
      secondaryCtaLabel: 'Lihat Keunggulan Kami',
    },
  },
  homepage_story: {
    title: 'Cerita Brand DGOINKS',
    subtitle:
      'Berawal dari komitmen menghadirkan produk alami yang jujur bahan dan transparan manfaatnya.',
    body: {
      paragraphs: [
        'DGOINKS dibangun oleh PT AINK JAYA SEJAHTERA dengan keyakinan bahwa produk alami yang baik harus mudah diverifikasi komposisinya, halal dan thoyyib prosesnya, serta konsisten harganya.',
        'Setiap produk—baik produksi mandiri perusahaan, kemitraan pemasok tepercaya, maupun pilihan UMKM lokal—melewati kurasi kualitas sebelum hadir di katalog resmi.',
      ],
      highlightLabel: 'PT AINK JAYA SEJAHTERA',
    },
  },
  homepage_commitments: {
    title: 'Keunggulan & Komitmen DGOINKS',
    subtitle: 'Standar yang selalu kami jaga pada setiap kemasan dan layanan kemitraan.',
    body: {
      items: [
        {
          code: 'natural',
          title: 'Alami & Terkurasi',
          description: 'Mengutamakan bahan baku alami dengan rincian informasi komposisi yang transparan.',
        },
        {
          code: 'halal',
          title: 'Halal & Thoyyib',
          description: 'Menjaga kebersihan, kehalalan sumber bahan, dan standar penyimpanan di setiap gudang.',
        },
        {
          code: 'quality',
          title: 'Mutu Terkendali',
          description: 'Harga resmi dan standar produk dikelola terpusat oleh PT AINK JAYA SEJAHTERA.',
        },
        {
          code: 'sustainable',
          title: 'Kemitraan Berkelanjutan',
          description: 'Menghubungkan produsen UMKM, DGOINKS HUB lokal, dan Affiliate Reseller tanpa skema MLM.',
        },
      ],
    },
  },
  homepage_hub_info: {
    title: 'Jaringan Resmi DGOINKS HUB',
    subtitle:
      'Titik distribusi lokal terverifikasi untuk pengiriman lebih dekat dan layanan ambil di tempat.',
    body: {
      highlights: [
        'Ambil pesanan langsung (Self-Pickup) di HUB terdekat yang mendukung',
        'Pengiriman lokal lebih cepat dengan harga resmi perusahaan',
        'Stok dikelola terpantau langsung oleh sistem inventaris PT AINK JAYA SEJAHTERA',
      ],
      ctaLabel: 'Lihat Direktori DGOINKS HUB',
    },
  },
  homepage_member_cta: {
    title: 'Bergabung dalam Ekosistem Member & Mitra DGOINKS',
    subtitle:
      'Satu akun Member untuk berbelanja lebih nyaman, memantau pesanan, hingga mengajukan kemitraan resmi.',
    body: {
      primaryCtaLabel: 'Daftar Akun Member',
      secondaryCtaLabel: 'Pelajari Kemitraan',
    },
  },
  contact_info: {
    title: 'Hubungi PT AINK JAYA SEJAHTERA',
    subtitle: 'Saluran resmi informasi produk, bantuan pesanan, dan kemitraan DGOINKS.',
    body: {
      companyName: 'PT AINK JAYA SEJAHTERA',
      brandName: 'DGOINKS — Natural Goodness',
      operationalHours: 'Senin – Sabtu, 08:30 – 17:00 WIB',
      supportEmail: '',
      supportWhatsapp: '',
      headOfficeAddress: 'Kantor Pusat & Distribusi PT AINK JAYA SEJAHTERA (Indonesia)',
      editableNote: 'Perbarui alamat, email, dan nomor WhatsApp resmi melalui Panel Admin Website.',
    },
  },
};

export function sanitizeCmsText(input: string | null | undefined, maxLength = 20000): string {
  if (!input) return '';
  return String(input)
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/javascript:/gi, '')
    .replace(/data:text\/html/gi, '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, maxLength);
}

export function sanitizeCmsUrl(raw: string | null | undefined): string | null {
  const val = String(raw ?? '').trim();
  if (!val) return null;
  if (/^javascript:/i.test(val) || /^data:/i.test(val) || /^vbscript:/i.test(val)) {
    return null;
  }
  if (/^(https?:\/\/|\/|#)/i.test(val)) {
    return val.slice(0, 1024);
  }
  return null;
}

export interface RouteSeoMetadata {
  title: string;
  description: string;
  canonicalPath: string;
  ogType: 'website' | 'product';
  robots: string;
  breadcrumbs: Array<{ name: string; path: string }>;
}

export function buildRouteSeoMetadata(params: {
  route: AppRoute;
  product?: ProductRecord | null;
  category?: ProductCategoryRecord | null;
  publicPage?: PublicPageRecord | null;
  lang?: 'id' | 'en';
}): RouteSeoMetadata {
  const { route, product, category, publicPage } = params;

  if (route === 'products' && product) {
    const title = `${product.name} — DGOINKS Natural Goodness`;
    const description =
      sanitizeCmsText(product.shortDescription || product.description || '', 160) ||
      `${product.name} dari PT AINK JAYA SEJAHTERA. Produk alami resmi dengan informasi komposisi dan ketersediaan stok terverifikasi.`;
    return {
      title,
      description,
      canonicalPath: `/product/${encodeURIComponent(product.slug)}`,
      ogType: 'product',
      robots: 'index, follow',
      breadcrumbs: [
        { name: 'Beranda', path: '/' },
        { name: 'Produk', path: '/#products' },
        ...(product.categorySlug && product.categoryName
          ? [{ name: product.categoryName, path: `/kategori/${encodeURIComponent(product.categorySlug)}` }]
          : []),
        { name: product.name, path: `/product/${encodeURIComponent(product.slug)}` },
      ],
    };
  }

  if ((route === 'categories' || route === 'products') && category) {
    return {
      title: `Kategori ${category.name} | DGOINKS — Natural Goodness`,
      description:
        sanitizeCmsText(category.description || '', 160) ||
        `Jelajahi pilihan produk alami kategori ${category.name} resmi dari DGOINKS — PT AINK JAYA SEJAHTERA.`,
      canonicalPath: `/kategori/${encodeURIComponent(category.slug)}`,
      ogType: 'website',
      robots: 'index, follow',
      breadcrumbs: [
        { name: 'Beranda', path: '/' },
        { name: 'Kategori Produk', path: '/#categories' },
        { name: category.name, path: `/kategori/${encodeURIComponent(category.slug)}` },
      ],
    };
  }

  const pageFromDb = publicPage;
  if (
    pageFromDb &&
    (route === 'about' ||
      route === 'commitment' ||
      route === 'privacy' ||
      route === 'terms' ||
      route === 'shipping-policy' ||
      route === 'return-policy')
  ) {
    return {
      title: pageFromDb.metaTitle || `${pageFromDb.title} | DGOINKS — Natural Goodness`,
      description:
        sanitizeCmsText(pageFromDb.metaDescription || pageFromDb.summary || pageFromDb.subtitle || '', 160) ||
        'Informasi resmi DGOINKS milik PT AINK JAYA SEJAHTERA.',
      canonicalPath: `/#${route}`,
      ogType: 'website',
      robots: 'index, follow',
      breadcrumbs: [
        { name: 'Beranda', path: '/' },
        { name: pageFromDb.title, path: `/#${route}` },
      ],
    };
  }

  const routeDefaults: Record<string, Omit<RouteSeoMetadata, 'ogType' | 'robots'>> = {
    home: {
      title: 'DGOINKS — Natural Goodness | Produk Alami PT AINK JAYA SEJAHTERA',
      description:
        'Website resmi DGOINKS oleh PT AINK JAYA SEJAHTERA. Temukan katalog produk alami halal & thoyyib, jaringan DGOINKS HUB, dan informasi kemitraan resmi.',
      canonicalPath: '/',
      breadcrumbs: [{ name: 'Beranda', path: '/' }],
    },
    products: {
      title: 'Semua Produk | DGOINKS — Natural Goodness',
      description:
        'Katalog resmi produk alami DGOINKS dari PT AINK JAYA SEJAHTERA dengan harga resmi satu pintu dan ketersediaan stok aktual.',
      canonicalPath: '/#products',
      breadcrumbs: [
        { name: 'Beranda', path: '/' },
        { name: 'Semua Produk', path: '/#products' },
      ],
    },
    categories: {
      title: 'Kategori Produk | DGOINKS — Natural Goodness',
      description: 'Telusuri produk alami DGOINKS berdasarkan kategori resmi.',
      canonicalPath: '/#categories',
      breadcrumbs: [
        { name: 'Beranda', path: '/' },
        { name: 'Kategori Produk', path: '/#categories' },
      ],
    },
    about: {
      title: DEFAULT_PUBLIC_PAGES.about.metaTitle,
      description: DEFAULT_PUBLIC_PAGES.about.metaDescription,
      canonicalPath: '/#about',
      breadcrumbs: [
        { name: 'Beranda', path: '/' },
        { name: 'Tentang DGOINKS', path: '/#about' },
      ],
    },
    commitment: {
      title: DEFAULT_PUBLIC_PAGES.commitment.metaTitle,
      description: DEFAULT_PUBLIC_PAGES.commitment.metaDescription,
      canonicalPath: '/#commitment',
      breadcrumbs: [
        { name: 'Beranda', path: '/' },
        { name: 'Keunggulan & Komitmen', path: '/#commitment' },
      ],
    },
    ingredients: {
      title: 'Komposisi & Manfaat Alami | DGOINKS — Natural Goodness',
      description: 'Informasi transparan komposisi bahan alami, nilai gizi, dan standar mutu DGOINKS.',
      canonicalPath: '/#ingredients',
      breadcrumbs: [
        { name: 'Beranda', path: '/' },
        { name: 'Bahan Alami', path: '/#ingredients' },
      ],
    },
    locations: {
      title: 'DGOINKS HUB — Direktori Titik Layanan & Pengambilan Lokal',
      description: 'Temukan jaringan DGOINKS HUB resmi yang telah diverifikasi untuk pengiriman lokal maupun pengambilan langsung.',
      canonicalPath: '/#locations',
      breadcrumbs: [
        { name: 'Beranda', path: '/' },
        { name: 'DGOINKS HUB', path: '/#locations' },
      ],
    },
    partnership: {
      title: 'Program Kemitraan Resmi | DGOINKS — PT AINK JAYA SEJAHTERA',
      description: 'Informasi kemitraan resmi Affiliate Reseller tanpa wajib stok, DGOINKS HUB, dan Pemasok terkurasi.',
      canonicalPath: '/#partnership',
      breadcrumbs: [
        { name: 'Beranda', path: '/' },
        { name: 'Kemitraan', path: '/#partnership' },
      ],
    },
    faq: {
      title: 'Bantuan & FAQ | DGOINKS — Natural Goodness',
      description: 'Pertanyaan yang sering diajukan seputar produk, pemesanan, pengiriman, dan kemitraan DGOINKS.',
      canonicalPath: '/#faq',
      breadcrumbs: [
        { name: 'Beranda', path: '/' },
        { name: 'Bantuan & FAQ', path: '/#faq' },
      ],
    },
    contact: {
      title: 'Hubungi Kami | DGOINKS — PT AINK JAYA SEJAHTERA',
      description: 'Kirim pertanyaan atau hubungi layanan pelanggan dan kemitraan resmi PT AINK JAYA SEJAHTERA.',
      canonicalPath: '/#contact',
      breadcrumbs: [
        { name: 'Beranda', path: '/' },
        { name: 'Hubungi Kami', path: '/#contact' },
      ],
    },
    privacy: {
      title: DEFAULT_PUBLIC_PAGES.privacy.metaTitle,
      description: DEFAULT_PUBLIC_PAGES.privacy.metaDescription,
      canonicalPath: '/#privacy',
      breadcrumbs: [
        { name: 'Beranda', path: '/' },
        { name: 'Kebijakan Privasi', path: '/#privacy' },
      ],
    },
    terms: {
      title: DEFAULT_PUBLIC_PAGES.terms.metaTitle,
      description: DEFAULT_PUBLIC_PAGES.terms.metaDescription,
      canonicalPath: '/#terms',
      breadcrumbs: [
        { name: 'Beranda', path: '/' },
        { name: 'Syarat & Ketentuan', path: '/#terms' },
      ],
    },
    'shipping-policy': {
      title: DEFAULT_PUBLIC_PAGES['shipping-policy'].metaTitle,
      description: DEFAULT_PUBLIC_PAGES['shipping-policy'].metaDescription,
      canonicalPath: '/#shipping-policy',
      breadcrumbs: [
        { name: 'Beranda', path: '/' },
        { name: 'Kebijakan Pengiriman', path: '/#shipping-policy' },
      ],
    },
    'return-policy': {
      title: DEFAULT_PUBLIC_PAGES['return-policy'].metaTitle,
      description: DEFAULT_PUBLIC_PAGES['return-policy'].metaDescription,
      canonicalPath: '/#return-policy',
      breadcrumbs: [
        { name: 'Beranda', path: '/' },
        { name: 'Kebijakan Pengembalian', path: '/#return-policy' },
      ],
    },
  };

  const privateNoIndex =
    route === 'admin' ||
    route === 'portal' ||
    route === 'checkout' ||
    route === 'track' ||
    route === 'login' ||
    route === 'register' ||
    route === 'forgot-password' ||
    route === 'verify' ||
    route === 'forbidden' ||
    route === 'not-found';

  const matched = routeDefaults[route];
  if (matched) {
    return {
      ...matched,
      ogType: 'website',
      robots: privateNoIndex ? 'noindex, nofollow' : 'index, follow',
    };
  }

  return {
    title: 'DGOINKS — Natural Goodness | PT AINK JAYA SEJAHTERA',
    description: 'Platform resmi produk alami DGOINKS milik PT AINK JAYA SEJAHTERA.',
    canonicalPath: '/',
    ogType: 'website',
    robots: privateNoIndex ? 'noindex, nofollow' : 'index, follow',
    breadcrumbs: [{ name: 'Beranda', path: '/' }],
  };
}

export function buildOrganizationJsonLd(baseUrl: string): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'DGOINKS — PT AINK JAYA SEJAHTERA',
    alternateName: 'DGOINKS Natural Goodness',
    url: baseUrl,
    logo: `${baseUrl}/assets/aistudio/Logo_Goink_2_c7a959f8.png`,
  };
}

export function buildWebsiteJsonLd(baseUrl: string): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'DGOINKS — Natural Goodness',
    url: baseUrl,
    potentialAction: {
      '@type': 'SearchAction',
      target: `${baseUrl}/#products?q={search_term_string}`,
      'query-input': 'required name=search_term_string',
    },
  };
}

export function buildBreadcrumbJsonLd(
  baseUrl: string,
  breadcrumbs: Array<{ name: string; path: string }>
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbs.map((crumb, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: crumb.name,
      item: `${baseUrl}${crumb.path}`,
    })),
  };
}

/**
 * Emits Schema.org Product JSON-LD strictly using verified DB attributes.
 * NEVER fabricates aggregateRating, customer reviews, or unverified claims.
 */
export function buildProductJsonLd(baseUrl: string, product: ProductRecord): Record<string, unknown> {
  const imageList =
    product.galleryImages.length > 0
      ? product.galleryImages
      : product.imageUrl
        ? [product.imageUrl]
        : [];
  const absoluteImages = imageList.map((img) =>
    /^https?:\/\//i.test(img) ? img : `${baseUrl}${img.startsWith('/') ? img : `/${img}`}`
  );

  const schemaObj: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    url: `${baseUrl}/product/${encodeURIComponent(product.slug)}`,
    brand: {
      '@type': 'Brand',
      name: 'DGOINKS',
    },
  };

  if (product.sku) schemaObj.sku = product.sku;
  if (product.categoryName) schemaObj.category = product.categoryName;
  if (product.description || product.shortDescription) {
    schemaObj.description = sanitizeCmsText(product.description || product.shortDescription, 500);
  }
  if (absoluteImages.length > 0) {
    schemaObj.image = absoluteImages;
  }

  if (product.priceAmount != null && product.priceAmount > 0) {
    const availability =
      product.availableStock == null || product.availableStock > 0
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock';
    schemaObj.offers = {
      '@type': 'Offer',
      url: `${baseUrl}/product/${encodeURIComponent(product.slug)}`,
      priceCurrency: product.currency || 'IDR',
      price: String(product.priceAmount),
      availability,
      seller: {
        '@type': 'Organization',
        name: 'PT AINK JAYA SEJAHTERA',
      },
    };
  }

  return schemaObj;
}

function escapeXml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildSitemapXml(params: {
  baseUrl: string;
  activeProducts: Array<{ slug: string; updatedAt?: string | null }>;
  activeCategories: Array<{ slug: string }>;
  publicPages: Array<{ slug: string; updatedAt?: string | null; isPublished?: boolean }>;
}): string {
  const cleanBase = params.baseUrl.replace(/\/+$/, '');
  const staticPublicPaths = [
    '/',
    '/semua-produk',
    '/kategori',
    '/komitmen',
    '/tentang',
    '/hub',
    '/kemitraan',
    '/faq',
    '/hubungi-kami',
    '/kebijakan-privasi',
    '/syarat-ketentuan',
    '/kebijakan-pengiriman',
    '/kebijakan-pengembalian',
  ];

  const entries: Array<{ loc: string; lastmod?: string }> = staticPublicPaths.map((p) => ({
    loc: `${cleanBase}${p}`,
  }));

  for (const cat of params.activeCategories) {
    if (!cat.slug) continue;
    entries.push({ loc: `${cleanBase}/kategori/${encodeURIComponent(cat.slug)}` });
  }

  for (const prod of params.activeProducts) {
    if (!prod.slug) continue;
    entries.push({
      loc: `${cleanBase}/product/${encodeURIComponent(prod.slug)}`,
      lastmod: prod.updatedAt ? prod.updatedAt.slice(0, 10) : undefined,
    });
  }

  const urlsXml = entries
    .map((e) => {
      const lastmodTag = e.lastmod ? `<lastmod>${escapeXml(e.lastmod)}</lastmod>` : '';
      return `<url><loc>${escapeXml(e.loc)}</loc>${lastmodTag}</url>`;
    })
    .join('\n  ');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  ${urlsXml}\n</urlset>\n`;
}

export function buildRobotsTxt(baseUrl: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /portal',
    'Disallow: /checkout',
    'Disallow: /api/',
    `Sitemap: ${cleanBase}/sitemap.xml`,
    '',
  ].join('\n');
}
