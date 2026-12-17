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
    categories: string;
    trackOrder: string;
    locations: string;
    partnership: string;
    contact: string;
    about: string;
    commitment: string;
    ingredients: string;
    faq: string;
    bag: string;
    login: string;
    register: string;
    portal: string;
    signOut: string;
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
    categories: 'Categories',
    trackOrder: 'Track Order',
    locations: 'Locations',
    partnership: 'Partnership',
    contact: 'Contact',
    about: 'About DGOINKS',
    commitment: 'Excellence & Commitments',
    ingredients: 'Ingredients & Benefits',
    faq: 'FAQ',
    bag: 'Bag',
    login: 'Login',
    register: 'Register',
    portal: 'Portal',
    signOut: 'Sign Out',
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
        detail: 'Long-term collaboration linking suppliers, central supply, DGOINKS Hubs, and affiliate resellers.',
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
      'Verified DGOINKS products published by PT AINK JAYA SEJAHTERA will appear here automatically without fabricated prices or stock.',
    emptyProductsDescPending:
      'Official products appear here automatically once published. DGOINKS never displays fabricated product names, prices, or stock quantities.',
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
      'Every tier in the DGOINKS network holds a clear, distinct operational responsibility—from upstream suppliers and PT AINK JAYA SEJAHTERA central warehousing to DGOINKS Hubs and affiliate resellers.',
    ctaEyebrow: 'PT AINK JAYA SEJAHTERA Member Ecosystem',
    ctaTitle: 'One Verified Account for Every Goodness.',
    ctaDescription:
      'Create one DGOINKS customer account to shop verified natural products, track orders, and apply for official Affiliate Reseller, DGOINKS Hub, or Supplier roles inside your account.',
    ctaButton: 'Create Member Account',
    locationsEyebrow: 'Verified Network Directory',
    locationsTitle: 'Hub & Partner Locations',
    locationsDescription:
      'Search approved DGOINKS Hubs and publicly listed service locations across our verified network directory.',
    openLocationsButton: 'Open Location Directory',
    emptyLocationsTitle: 'Public Location Directory Ready',
    emptyLocationsDescConnected:
      'Only verified DGOINKS Hubs approved for public display appear in the directory. No public hub addresses are published yet.',
    emptyLocationsDescPending:
      'Verified DGOINKS Hubs approved for public display will appear here.',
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
        detail: 'Supplies verified natural raw materials and finished goods to the central company.',
      },
      {
        step: '02',
        title: 'Central Supply (HQ)',
        role: 'PT AINK JAYA SEJAHTERA Central Warehouse',
        detail: 'Inspects incoming supplier stock, sets official prices, and directly supplies every DGOINKS Hub.',
      },
      {
        step: '03',
        title: 'DGOINKS Hub',
        role: 'Local Stock, Pickup & Delivery Hub',
        detail: 'Procures directly from HQ to store verified stock and serve customer pickup & local delivery.',
      },
      {
        step: '04',
        title: 'Affiliate Reseller',
        role: 'Community Digital Promotion Partner',
        detail: 'Shares official product affiliate links and earns a flat 5% commission on net eligible product sales.',
      },
      {
        step: '05',
        title: 'Customer',
        role: 'Everyday Household Benefit',
        detail: 'Shops as Member or Guest with seamless Hub pickup or local Hub delivery.',
      },
    ],
    strategicTitle: 'Halal, Thoyyib & Official Governance',
    strategicDescription:
      'PT AINK JAYA SEJAHTERA connects Suppliers, Central Warehouse, DGOINKS Hubs, Affiliate Resellers, and Customers under one transparent physical-product ecosystem—never structured as an MLM recruitment scheme.',
    compareRolesButton: 'View Catalog',
  },
  footer: {
    tagline: 'Natural Goodness · PT AINK JAYA SEJAHTERA',
    summary:
      'Natural products brand and integrated business ecosystem connecting suppliers, central supply, DGOINKS Hubs, affiliate resellers, and customers with transparency and care.',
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
    categories: 'Kategori Produk',
    trackOrder: 'Cek Pesanan',
    locations: 'Lokasi',
    partnership: 'Kemitraan',
    contact: 'Kontak',
    about: 'Tentang DGOINKS',
    commitment: 'Keunggulan & Komitmen',
    ingredients: 'Kandungan & Manfaat',
    faq: 'FAQ',
    bag: 'Tas',
    login: 'Masuk',
    register: 'Daftar',
    portal: 'Portal',
    signOut: 'Keluar',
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
        detail: 'Kolaborasi jangka panjang antara pemasok, gudang pusat, DGOINKS Hub, dan affiliate reseller.',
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
      'Produk resmi DGOINKS yang diterbitkan PT AINK JAYA SEJAHTERA akan tampil otomatis tanpa harga atau stok rekayasa.',
    emptyProductsDescPending:
      'Produk resmi akan tampil otomatis setelah diterbitkan. DGOINKS tidak menampilkan nama, harga, atau stok fiktif.',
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
      'Setiap peran dalam jaringan DGOINKS memiliki tanggung jawab operasional yang jelas—mulai dari pemasok ke perusahaan pusat PT AINK JAYA SEJAHTERA, pengadaan langsung DGOINKS Hub, hingga promosi Affiliate Reseller.',
    ctaEyebrow: 'Ekosistem Member PT AINK JAYA SEJAHTERA',
    ctaTitle: 'Satu Akun Resmi untuk Setiap Kebaikan.',
    ctaDescription:
      'Daftar satu akun pelanggan DGOINKS untuk berbelanja produk alami resmi, melacak pesanan, dan mengajukan kemitraan Affiliate Reseller, DGOINKS Hub, atau Supplier di dalam portal akun.',
    ctaButton: 'Buat Akun Member',
    locationsEyebrow: 'Direktori Jaringan Terverifikasi',
    locationsTitle: 'Lokasi DGOINKS Hub Resmi',
    locationsDescription:
      'Cari DGOINKS Hub resmi terverifikasi yang disetujui untuk publik di direktori lokasi kami.',
    openLocationsButton: 'Buka Direktori Lokasi',
    emptyLocationsTitle: 'Direktori Lokasi Publik Siap',
    emptyLocationsDescConnected:
      'Hanya DGOINKS Hub terverifikasi yang menyetujui tampilan publik yang muncul di direktori. Belum ada alamat hub publik yang diterbitkan.',
    emptyLocationsDescPending:
      'Lokasi DGOINKS Hub yang disetujui untuk publik akan tampil di sini.',
    viewLocatorButton: 'Lihat Peta Lokasi Hub',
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
        detail: 'Menyediakan bahan baku alami terverifikasi dan barang jadi berstandar halal & thoyyib kepada pusat.',
      },
      {
        step: '02',
        title: 'Perusahaan Pusat',
        role: 'PT AINK JAYA SEJAHTERA (Gudang Pusat)',
        detail: 'Memeriksa kualitas produk, mengelola katalog resmi & harga pusat, dan memasok stok langsung ke Hub.',
      },
      {
        step: '03',
        title: 'DGOINKS Hub',
        role: 'Stok Lokal, Pickup & Pengiriman',
        detail: 'Membeli stok langsung dari Pusat untuk melayani pengambilan di tempat (Pickup) dan pengiriman lokal.',
      },
      {
        step: '04',
        title: 'Affiliate Reseller',
        role: 'Mitra Promosi Digital',
        detail: 'Membagikan link affiliate resmi dengan komisi 5% dari penjualan produk bersih tanpa wajib simpan stok.',
      },
      {
        step: '05',
        title: 'Pelanggan',
        role: 'Member & Guest Customer',
        detail: 'Berbelanja mudah melalui Hub pilihan untuk ambil sendiri atau dikirim langsung dari Hub.',
      },
    ],
    strategicTitle: 'Tata Kelola Halal, Thoyyib & Kemitraan Resmi',
    strategicDescription:
      'PT AINK JAYA SEJAHTERA menghubungkan Supplier, Gudang Pusat, DGOINKS Hub, Affiliate Reseller, dan Pelanggan dalam ekosistem perdagangan produk fisik yang transparan—bukan skema perekrutan MLM.',
    compareRolesButton: 'Lihat Katalog',
  },
  footer: {
    tagline: 'Natural Goodness · PT AINK JAYA SEJAHTERA',
    summary:
      'Merek produk alami dan ekosistem bisnis terintegrasi yang menghubungkan pemasok, gudang pusat, DGOINKS Hub, affiliate reseller, dan pelanggan secara transparan.',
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
