export type LanguageCode = 'en' | 'id';

export const LANGUAGE_STORAGE_KEY = 'dgoinks_lang_v1';

export function normalizeLanguageCode(raw: string | null | undefined): LanguageCode {
  return raw === 'en' ? 'en' : 'id';
}

export interface SiteTranslations {
  langCode: LanguageCode;
  langLabel: string;
  switchLanguageAria: string;
  nav: {
    home: string;
    products: string;
    trackOrder: string;
    locations: string;
    partnership: string;
    contact: string;
    about: string;
    ingredients: string;
    faq: string;
    bag: string;
    login: string;
    register: string;
    portal: string;
    signOut: string;
    digitalStore: string;
    digitalHistory: string;
  };
  hero: {
    eyebrow: string;
    headline: string;
    subtitle: string;
    primaryCta: string;
    secondaryCta: string;
    trustItems: [string, string, string, string];
    fallbackTitle: string;
  };
  home: {
    introEyebrow: string;
    introTitle: string;
    introDescriptionPrefix: string;
    introDescriptionSuffix: string;
    aboutButton: string;
    philosophy: { title: string; detail: string }[];
    catalogEyebrow: string;
    catalogTitle: string;
    exploreCatalog: string;
    emptyProductsTitle: string;
    emptyProductsDescConnected: string;
    emptyProductsDescPending: string;
    openCatalogButton: string;
    qualityEyebrow: string;
    qualityTitle: string;
    qualityDescription: string;
    ingredientsButton: string;
    standards: { title: string; detail: string }[];
    ecosystemEyebrow: string;
    ecosystemTitle: string;
    ecosystemDescription: string;
    ctaEyebrow: string;
    ctaTitle: string;
    ctaDescription: string;
    ctaButton: string;
    locationsEyebrow: string;
    locationsTitle: string;
    locationsDescription: string;
    openLocationsButton: string;
    emptyLocationsTitle: string;
    emptyLocationsDescConnected: string;
    emptyLocationsDescPending: string;
    viewLocatorButton: string;
    supportEyebrow: string;
    supportTitle: string;
    supportDescription: string;
    whatsappTitle: string;
    whatsappBadge: string;
    whatsappDescription: string;
    contactButton: string;
    allFaqsButton: string;
  };
  ecosystemDiagram: {
    steps: {
      step: string;
      title: string;
      role: string;
      detail: string;
    }[];
    strategicTitle: string;
    strategicDescription: string;
    compareRolesButton: string;
  };
  footer: {
    tagline: string;
    summary: string;
    companyHeading: string;
    networkHeading: string;
    accessHeading: string;
    aboutLink: string;
    faqLink: string;
    customerServiceLink: string;
    catalogLink: string;
    ingredientsLink: string;
    locationsLink: string;
    partnershipLink: string;
    loginLink: string;
    registerLink: string;
    portalLink: string;
    trackOrderLink: string;
    channelsPendingNote: string;
    rightsReserved: string;
    bottomValues: string;
  };
}

const EN_TRANSLATIONS: SiteTranslations = {
  langCode: 'en',
  langLabel: 'EN',
  switchLanguageAria: 'Select website language',
  nav: {
    home: 'Home',
    products: 'Products',
    trackOrder: 'Track Order',
    locations: 'Locations',
    partnership: 'Partnership',
    contact: 'Contact',
    about: 'About DGOINKS',
    ingredients: 'Ingredients & Benefits',
    faq: 'FAQ',
    bag: 'Bag',
    login: 'Login',
    register: 'Register',
    portal: 'Portal',
    signOut: 'Sign Out',
    digitalStore: 'Digital Store',
    digitalHistory: 'Digital History',
  },
  hero: {
    eyebrow: 'DGOINKS · PT AINK JAYA SEJAHTERA',
    headline: 'Natural Goodness for Better Living.',
    subtitle:
      'Discover DGOINKS natural products and join a structured partnership ecosystem connecting quality formulations with sustainable business collaboration.',
    primaryCta: 'Explore Products',
    secondaryCta: 'Become a Partner',
    trustItems: [
      'Natural Goodness',
      'Halal & Thoyyib',
      'Transparent Product Info',
      'Verified Hub Network',
    ],
    fallbackTitle: 'DGOINKS Natural Goodness',
  },
  home: {
    introEyebrow: 'Company Introduction · PT AINK JAYA SEJAHTERA',
    introTitle: 'A Trusted Natural Products Brand & Ecosystem',
    introDescriptionPrefix: 'DGOINKS operates under',
    introDescriptionSuffix:
      'to deliver accessible natural products supported by clear documentation and structured distribution partnerships.',
    aboutButton: 'About PT AINK JAYA SEJAHTERA',
    philosophy: [
      {
        title: 'Natural Goodness',
        detail: 'Rooted in honest, naturally sourced formulations for everyday living.',
      },
      {
        title: 'Halal & Thoyyib',
        detail: 'Guided by clean, ethical, and wholesome standards from sourcing to distribution.',
      },
      {
        title: 'Product Quality',
        detail: 'Consistent handling, transparent product documentation, and reliable supply.',
      },
      {
        title: 'Sustainable Partnerships',
        detail: 'Long-term collaboration linking suppliers, distributors, hubs, and resellers.',
      },
      {
        title: 'Environmental Responsibility',
        detail: 'Mindful material sourcing and thoughtful packaging across our ecosystem.',
      },
    ],
    catalogEyebrow: 'Official Product Catalog',
    catalogTitle: 'Featured Products',
    exploreCatalog: 'Explore Full Catalog',
    emptyProductsTitle: 'Product Catalog Awaiting Published Records',
    emptyProductsDescConnected:
      'Connected directly to Turso. Verified DGOINKS products published by PT AINK JAYA SEJAHTERA will appear here automatically without fabricated prices or stock.',
    emptyProductsDescPending:
      'Products load directly from Turso once database records are published. DGOINKS never displays fabricated product names, prices, or stock quantities.',
    openCatalogButton: 'Open Product Catalog',
    qualityEyebrow: 'Product Quality & Ingredients',
    qualityTitle: 'Structured Information for Every Product',
    qualityDescription:
      'Customers and partners can inspect transparent product documentation covering ingredients, nutrition when available, verified intended use, packaging, and care.',
    ingredientsButton: 'Ingredients & Benefits',
    standards: [
      {
        title: 'Product Ingredients',
        detail: 'Clear natural ingredient lists recorded from verified product specifications.',
      },
      {
        title: 'Nutritional Information',
        detail: 'Displayed when applicable and verified, with zero invented nutritional figures.',
      },
      {
        title: 'Verified Benefits & Use',
        detail: 'Transparent intended everyday use without unsupported medical claims.',
      },
      {
        title: 'Storage Instructions',
        detail: 'Practical storage guidance to preserve product integrity across transit and home use.',
      },
      {
        title: 'Product Packaging',
        detail: 'Unit volume, sealing, and container specifications clearly documented.',
      },
      {
        title: 'Product Origin',
        detail: 'Origin and sourcing provenance noted when verified in catalog documentation.',
      },
    ],
    ecosystemEyebrow: 'Business Ecosystem',
    ecosystemTitle: 'From Natural Sourcing to Everyday Households',
    ecosystemDescription:
      'Every tier in the DGOINKS network holds a clear, distinct operational responsibility—from upstream supply and regional distribution to local DGOINKS Hubs and retail service.',
    ctaEyebrow: 'PT AINK JAYA SEJAHTERA Partnership',
    ctaTitle: 'Grow Together with DGOINKS.',
    ctaDescription:
      'Build lasting collaboration with DGOINKS through structured partnership opportunities focused on shared, sustainable growth.',
    ctaButton: 'Explore Partnership',
    locationsEyebrow: 'Verified Network Directory',
    locationsTitle: 'Hub & Partner Locations',
    locationsDescription:
      'Search approved DGOINKS Hubs, Distributors, and publicly listed partner locations across our verified database directory.',
    openLocationsButton: 'Open Location Directory',
    emptyLocationsTitle: 'Public Location Directory Ready',
    emptyLocationsDescConnected:
      'Only verified partners approved for public display appear in the directory. No public hub or distributor addresses are published yet.',
    emptyLocationsDescPending:
      'Connect Turso and approve public partner locations to display verified DGOINKS Hubs and Distributors here.',
    viewLocatorButton: 'View Partner Locator Map',
    supportEyebrow: 'Customer Service',
    supportTitle: 'Clear Support & Frequently Asked Questions',
    supportDescription:
      'Need help finding product documentation, checking partner review status, or connecting with PT AINK JAYA SEJAHTERA? Browse common questions or message our team directly.',
    whatsappTitle: 'WhatsApp Support Desk',
    whatsappBadge: 'Placeholder',
    whatsappDescription:
      'Official WhatsApp business desk number will be published here once customer support channels are finalized.',
    contactButton: 'Contact Customer Service',
    allFaqsButton: 'All FAQs',
  },
  ecosystemDiagram: {
    steps: [
      {
        step: '01',
        title: 'Supplier',
        role: 'Natural Ingredient & Production Origin',
        detail: 'Supplies verified natural raw materials and finished goods aligned with halal & thoyyib standards.',
      },
      {
        step: '02',
        title: 'Distributor',
        role: 'Regional Supply & Logistics',
        detail: 'Coordinates provincial warehousing, bulk replenishment, and continuity across regional territories.',
      },
      {
        step: '03',
        title: 'DGOINKS Hub',
        role: 'Local Stock & Pickup Coordination',
        detail: 'City-level service points supporting nearby resellers and reliable local customer fulfillment.',
      },
      {
        step: '04',
        title: 'Reseller',
        role: 'Community Retail Partner',
        detail: 'Connects verified DGOINKS products directly to households with accurate catalog guidance.',
      },
      {
        step: '05',
        title: 'Customer',
        role: 'Everyday Household Benefit',
        detail: 'Discovers transparent product information, verified locations, and natural daily goodness.',
      },
    ],
    strategicTitle: 'Strategic & Institutional Partners',
    strategicDescription:
      'Alongside the core distribution chain, PT AINK JAYA SEJAHTERA collaborates with institutional buyers, sustainability organizations, and raw material partners. Every tier carries a distinct operational role—never structured as an MLM recruitment scheme.',
    compareRolesButton: 'Compare Roles',
  },
  footer: {
    tagline: 'Natural Goodness · PT AINK JAYA SEJAHTERA',
    summary:
      'Natural products brand and integrated business ecosystem connecting suppliers, distributors, DGOINKS Hubs, resellers, and customers with transparency and care.',
    companyHeading: 'Company',
    networkHeading: 'Products & Network',
    accessHeading: 'Access & Channels',
    aboutLink: 'About DGOINKS',
    faqLink: 'FAQ',
    customerServiceLink: 'Customer Service',
    catalogLink: 'Product Catalog',
    ingredientsLink: 'Ingredients & Benefits',
    locationsLink: 'Hub & Partner Locations',
    partnershipLink: 'Partnership Program',
    loginLink: 'Member & Partner Login',
    registerLink: 'Create Account',
    portalLink: 'DGOINKS Portal',
    trackOrderLink: 'Track Order & Invoice',
    channelsPendingNote:
      'Social channels (Instagram, LinkedIn, YouTube) and official contact desk details are pending final publication.',
    rightsReserved: 'PT AINK JAYA SEJAHTERA — DGOINKS. All rights reserved.',
    bottomValues: 'Natural Goodness · Halal & Thoyyib · Sustainable Partnership',
  },
};

const ID_TRANSLATIONS: SiteTranslations = {
  langCode: 'id',
  langLabel: 'ID',
  switchLanguageAria: 'Pilih bahasa situs web',
  nav: {
    home: 'Beranda',
    products: 'Produk',
    trackOrder: 'Cek Pesanan',
    locations: 'Lokasi',
    partnership: 'Kemitraan',
    contact: 'Kontak',
    about: 'Tentang DGOINKS',
    ingredients: 'Kandungan & Manfaat',
    faq: 'FAQ',
    bag: 'Tas',
    login: 'Masuk',
    register: 'Daftar',
    portal: 'Portal',
    signOut: 'Keluar',
    digitalStore: 'Digital Store',
    digitalHistory: 'Riwayat Digital',
  },
  hero: {
    eyebrow: 'DGOINKS · PT AINK JAYA SEJAHTERA',
    headline: 'Kebaikan Alami untuk Hidup Lebih Baik.',
    subtitle:
      'Temukan pilihan produk alami DGOINKS dan bergabung dalam ekosistem kemitraan terstruktur yang menghubungkan produk berkualitas dengan peluang kolaborasi berkelanjutan.',
    primaryCta: 'Jelajahi Produk',
    secondaryCta: 'Daftar Mitra',
    trustItems: [
      'Natural Goodness',
      'Halal & Thoyyib',
      'Informasi Produk Transparan',
      'Jaringan Hub Terverifikasi',
    ],
    fallbackTitle: 'DGOINKS Kebaikan Alami',
  },
  home: {
    introEyebrow: 'Profil Perusahaan · PT AINK JAYA SEJAHTERA',
    introTitle: 'Merek & Ekosistem Produk Alami Terpercaya',
    introDescriptionPrefix: 'DGOINKS dikelola oleh',
    introDescriptionSuffix:
      'untuk menghadirkan produk alami yang mudah diakses dengan dokumentasi jelas serta jaringan kemitraan distribusi yang terstruktur.',
    aboutButton: 'Tentang PT AINK JAYA SEJAHTERA',
    philosophy: [
      {
        title: 'Kebaikan Alami',
        detail: 'Berakar pada formulasi jujur berbahan alami untuk kebutuhan sehari-hari.',
      },
      {
        title: 'Halal & Thoyyib',
        detail: 'Dipandu standar kebersihan, etika, dan kebaikan menyeluruh dari hulu ke hilir.',
      },
      {
        title: 'Kualitas Produk',
        detail: 'Penanganan konsisten, dokumentasi produk transparan, dan pasokan andal.',
      },
      {
        title: 'Kemitraan Berkelanjutan',
        detail: 'Kolaborasi jangka panjang antara pemasok, distributor, DGOINKS Hub, dan reseller.',
      },
      {
        title: 'Tanggung Jawab Lingkungan',
        detail: 'Pemilihan bahan baku bijak serta kemasan yang bertanggung jawab di seluruh ekosistem.',
      },
    ],
    catalogEyebrow: 'Katalog Produk Resmi',
    catalogTitle: 'Produk Unggulan',
    exploreCatalog: 'Lihat Semua Produk',
    emptyProductsTitle: 'Katalog Produk Menunggu Publikasi',
    emptyProductsDescConnected:
      'Terhubung langsung ke Turso. Produk resmi DGOINKS yang diterbitkan PT AINK JAYA SEJAHTERA akan tampil otomatis tanpa harga atau stok rekayasa.',
    emptyProductsDescPending:
      'Produk dimuat langsung dari Turso setelah data diterbitkan. DGOINKS tidak menampilkan nama, harga, atau stok fiktif.',
    openCatalogButton: 'Buka Katalog Produk',
    qualityEyebrow: 'Kualitas & Kandungan Produk',
    qualityTitle: 'Informasi Terstruktur untuk Setiap Produk',
    qualityDescription:
      'Pelanggan dan mitra dapat memeriksa dokumentasi transparan meliputi komposisi bahan alami, informasi gizi terverifikasi, manfaat penggunaan, kemasan, dan cara penyimpanan.',
    ingredientsButton: 'Kandungan & Manfaat',
    standards: [
      {
        title: 'Komposisi Alami',
        detail: 'Daftar bahan alami dicatat langsung berdasarkan spesifikasi resmi produk.',
      },
      {
        title: 'Informasi Gizi',
        detail: 'Ditampilkan bila tersedia dan terverifikasi tanpa angka perkiraan sembarangan.',
      },
      {
        title: 'Manfaat & Penggunaan',
        detail: 'Panduan penggunaan harian yang jelas tanpa klaim medis yang tidak didukung bukti.',
      },
      {
        title: 'Petunjuk Penyimpanan',
        detail: 'Panduan penyimpanan praktis untuk menjaga mutu selama pengiriman dan pemakaian.',
      },
      {
        title: 'Spesifikasi Kemasan',
        detail: 'Takaran isi, segel keamanan, dan spesifikasi wadah terdokumentasi rapi.',
      },
      {
        title: 'Asal Produk',
        detail: 'Asal bahan baku dan penelusuran sumber dicatat saat terverifikasi di katalog.',
      },
    ],
    ecosystemEyebrow: 'Ekosistem Bisnis',
    ecosystemTitle: 'Dari Sumber Alami ke Rumah Tangga Setiap Hari',
    ecosystemDescription:
      'Setiap peran dalam jaringan DGOINKS memiliki tanggung jawab operasional yang jelas—mulai dari pemasok hulu, distributor wilayah, DGOINKS Hub lokal, hingga layanan ritel.',
    ctaEyebrow: 'Kemitraan PT AINK JAYA SEJAHTERA',
    ctaTitle: 'Tumbuh Bersama DGOINKS.',
    ctaDescription:
      'Bangun kolaborasi bersama DGOINKS melalui peluang kemitraan yang terstruktur dan berorientasi pada pertumbuhan berkelanjutan.',
    ctaButton: 'Pelajari Kemitraan',
    locationsEyebrow: 'Direktori Jaringan Terverifikasi',
    locationsTitle: 'Lokasi Hub & Mitra',
    locationsDescription:
      'Cari DGOINKS Hub, Distributor, dan lokasi mitra terverifikasi yang disetujui untuk publik di direktori resmi kami.',
    openLocationsButton: 'Buka Direktori Lokasi',
    emptyLocationsTitle: 'Direktori Lokasi Publik Siap',
    emptyLocationsDescConnected:
      'Hanya mitra terverifikasi yang menyetujui tampilan publik yang muncul di direktori. Belum ada alamat hub atau distributor publik yang diterbitkan.',
    emptyLocationsDescPending:
      'Hubungkan Turso dan setujui lokasi mitra publik untuk menampilkan jaringan DGOINKS Hub dan Distributor.',
    viewLocatorButton: 'Lihat Peta Lokasi Mitra',
    supportEyebrow: 'Layanan Pelanggan',
    supportTitle: 'Dukungan Jelas & Pertanyaan Umum',
    supportDescription:
      'Butuh bantuan dokumentasi produk, status tinjauan kemitraan, atau terhubung dengan PT AINK JAYA SEJAHTERA? Telusuri FAQ atau kirim pesan langsung.',
    whatsappTitle: 'Meja Dukungan WhatsApp',
    whatsappBadge: 'Segera Hadir',
    whatsappDescription:
      'Nomor resmi WhatsApp layanan pelanggan akan ditampilkan di sini setelah kanal dukungan selesai difinalisasi.',
    contactButton: 'Hubungi Layanan Pelanggan',
    allFaqsButton: 'Semua FAQ',
  },
  ecosystemDiagram: {
    steps: [
      {
        step: '01',
        title: 'Pemasok (Supplier)',
        role: 'Sumber Bahan Alami & Produksi',
        detail: 'Menyediakan bahan baku alami terverifikasi dan barang jadi berstandar halal & thoyyib.',
      },
      {
        step: '02',
        title: 'Distributor',
        role: 'Pasokan & Logistik Regional',
        detail: 'Mengelola gudang provinsi, pengisian stok massal, dan kelancaran pasokan lintas wilayah.',
      },
      {
        step: '03',
        title: 'DGOINKS Hub',
        role: 'Stok Lokal & Titik Ambil',
        detail: 'Titik layanan tingkat kota untuk mendukung reseller sekitar dan pengambilan pesanan pelanggan.',
      },
      {
        step: '04',
        title: 'Reseller',
        role: 'Mitra Ritel Komunitas',
        detail: 'Menghubungkan produk resmi DGOINKS langsung ke rumah tangga dengan panduan katalog yang akurat.',
      },
      {
        step: '05',
        title: 'Pelanggan',
        role: 'Manfaat Harian Rumah Tangga',
        detail: 'Mengakses informasi produk transparan, lokasi resmi, serta kebaikan alami setiap hari.',
      },
    ],
    strategicTitle: 'Mitra Strategis & Institusional',
    strategicDescription:
      'Di samping rantai distribusi inti, PT AINK JAYA SEJAHTERA bekerja sama dengan pembeli institusional, organisasi keberlanjutan, dan pemasok bahan baku. Setiap jenjang memiliki peran operasional nyata—bukan skema perekrutan MLM.',
    compareRolesButton: 'Bandingkan Peran',
  },
  footer: {
    tagline: 'Natural Goodness · PT AINK JAYA SEJAHTERA',
    summary:
      'Merek produk alami dan ekosistem bisnis terintegrasi yang menghubungkan pemasok, distributor, DGOINKS Hub, reseller, dan pelanggan secara transparan.',
    companyHeading: 'Perusahaan',
    networkHeading: 'Produk & Jaringan',
    accessHeading: 'Akses & Kanal',
    aboutLink: 'Tentang DGOINKS',
    faqLink: 'FAQ',
    customerServiceLink: 'Layanan Pelanggan',
    catalogLink: 'Katalog Produk',
    ingredientsLink: 'Kandungan & Manfaat',
    locationsLink: 'Lokasi Hub & Mitra',
    partnershipLink: 'Program Kemitraan',
    loginLink: 'Masuk Member & Mitra',
    registerLink: 'Buat Akun',
    portalLink: 'Portal DGOINKS',
    trackOrderLink: 'Cek Pesanan & Invoice',
    channelsPendingNote:
      'Kanal media sosial (Instagram, LinkedIn, YouTube) dan rincian kontak resmi sedang dalam tahap publikasi akhir.',
    rightsReserved: 'PT AINK JAYA SEJAHTERA — DGOINKS. Seluruh hak cipta dilindungi.',
    bottomValues: 'Natural Goodness · Halal & Thoyyib · Kemitraan Berkelanjutan',
  },
};

export function getSiteTranslations(lang: LanguageCode): SiteTranslations {
  return lang === 'id' ? ID_TRANSLATIONS : EN_TRANSLATIONS;
}
