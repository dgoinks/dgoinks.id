import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileText,
  FolderTree,
  Globe,
  HelpCircle,
  Image as ImageIcon,
  Layout,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatCurrencyAmount,
  type HomepageBannerRecord,
  type ProductCategoryRecord,
  type PublicPageRecord,
  type WebsiteSectionContent,
} from '../../shared/ecosystem';
import {
  DEFAULT_HOMEPAGE_CMS_SECTIONS,
  DEFAULT_PUBLIC_PAGES,
  PUBLIC_PAGE_SLUGS,
  type PublicPageSlug,
} from '../../shared/publicWebsite';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';

interface AdminWebsiteContentViewProps {
  canUpdate?: boolean;
  onPublicDataChanged: () => Promise<void>;
}

type WebsiteTab = 'banners' | 'pages' | 'sections' | 'catalog' | 'faqs' | 'seo';

interface AdminOverviewProductRow {
  id: string;
  slug: string;
  sku: string | null;
  name: string;
  status: string;
  isFeatured: boolean;
  priceAmount: number | null;
  imageUrl: string | null;
  categoryName: string | null;
}

interface AdminOverviewFaqRow {
  id: string;
  category: string;
  question: string;
  answer: string;
  sortOrder: number;
  isPublished: boolean;
}

const SECTION_EDIT_ORDER = [
  'homepage_hero',
  'homepage_commitments',
  'homepage_hub_info',
  'homepage_story',
  'homepage_member_cta',
  'contact_info',
] as const;

export function AdminWebsiteContentView({
  canUpdate = true,
  onPublicDataChanged,
}: AdminWebsiteContentViewProps) {
  const { bi } = useLocalizedCopy();
  const [activeTab, setActiveTab] = useState<WebsiteTab>('banners');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Overview payload
  const [banners, setBanners] = useState<HomepageBannerRecord[]>([]);
  const [pages, setPages] = useState<PublicPageRecord[]>([]);
  const [sections, setSections] = useState<WebsiteSectionContent[]>([]);
  const [categories, setCategories] = useState<ProductCategoryRecord[]>([]);
  const [products, setProducts] = useState<AdminOverviewProductRow[]>([]);
  const [faqs, setFaqs] = useState<AdminOverviewFaqRow[]>([]);

  // Banner form
  const [bannerTitle, setBannerTitle] = useState('');
  const [bannerEyebrow, setBannerEyebrow] = useState('DGOINKS — Natural Goodness');
  const [bannerSubtitle, setBannerSubtitle] = useState('');
  const [bannerCtaLabel, setBannerCtaLabel] = useState('Belanja Sekarang');
  const [bannerCtaHref, setBannerCtaHref] = useState('#products');
  const [bannerImageUrl, setBannerImageUrl] = useState('');
  const [bannerSortOrder, setBannerSortOrder] = useState('0');
  const [bannerUploading, setBannerUploading] = useState(false);

  // Public Page editor
  const [selectedSlug, setSelectedSlug] = useState<PublicPageSlug>('about');
  const [pageTitle, setPageTitle] = useState('');
  const [pageSubtitle, setPageSubtitle] = useState('');
  const [pageSummary, setPageSummary] = useState('');
  const [pageMetaTitle, setPageMetaTitle] = useState('');
  const [pageMetaDesc, setPageMetaDesc] = useState('');
  const [pageBody, setPageBody] = useState('');
  const [pageHeroImage, setPageHeroImage] = useState('');
  const [pagePublished, setPagePublished] = useState(true);

  // Homepage / Contact Section editor
  const [selectedSectionKey, setSelectedSectionKey] = useState<string>('homepage_hero');
  const [secTitle, setSecTitle] = useState('');
  const [secSubtitle, setSecSubtitle] = useState('');
  const [secEmail, setSecEmail] = useState('');
  const [secWhatsapp, setSecWhatsapp] = useState('');
  const [secHours, setSecHours] = useState('');
  const [secAddress, setSecAddress] = useState('');
  const [secPublished, setSecPublished] = useState(true);

  // Category & Featured Catalog tab
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catImg, setCatImg] = useState('');
  const [prodSearch, setProdSearch] = useState('');

  // FAQ tab
  const [faqCategory, setFaqCategory] = useState('Produk');
  const [faqQuestion, setFaqQuestion] = useState('');
  const [faqAnswer, setFaqAnswer] = useState('');

  // SEO tab
  const [gscToken, setGscToken] = useState('');
  const [ga4Id, setGa4Id] = useState('');
  const [defaultMetaTitle, setDefaultMetaTitle] = useState('');
  const [defaultMetaDesc, setDefaultMetaDesc] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/admin/website/overview', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data?.message ?? bi('Gagal memuat manajemen website.', 'Failed to load website CMS.'),
        });
        return;
      }
      setBanners(Array.isArray(data.banners) ? data.banners : []);
      setPages(Array.isArray(data.pages) ? data.pages : []);
      setSections(Array.isArray(data.sections) ? data.sections : []);
      setCategories(Array.isArray(data.categories) ? data.categories : []);
      setProducts(Array.isArray(data.products) ? data.products : []);
      setFaqs(Array.isArray(data.faqs) ? data.faqs : []);
      if (data.seo) {
        setGscToken(String(data.seo.googleSiteVerification ?? ''));
        setGa4Id(String(data.seo.ga4MeasurementId ?? ''));
        setDefaultMetaTitle(String(data.seo.defaultMetaTitle ?? ''));
        setDefaultMetaDesc(String(data.seo.defaultMetaDescription ?? ''));
      }
    } catch {
      setFeedback({
        type: 'error',
        text: bi('Gangguan koneksi saat memuat data CMS website.', 'Network error loading CMS.'),
      });
    } finally {
      setLoading(false);
    }
  }, [bi]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  // Populate page form when slug or pages list changes
  useEffect(() => {
    const existing = pages.find((p) => p.slug === selectedSlug);
    const tpl = DEFAULT_PUBLIC_PAGES[selectedSlug];
    setPageTitle(existing?.title ?? tpl.titleId);
    setPageSubtitle(existing?.subtitle ?? tpl.subtitleId);
    setPageSummary(existing?.summary ?? tpl.summaryId);
    setPageMetaTitle(existing?.metaTitle ?? tpl.metaTitle);
    setPageMetaDesc(existing?.metaDescription ?? tpl.metaDescription);
    setPageBody(existing?.contentBody ?? tpl.contentBodyId);
    setPageHeroImage(existing?.heroImageUrl ?? '');
    setPagePublished(existing ? Boolean(existing.isPublished) : true);
  }, [selectedSlug, pages]);

  // Populate section form when sectionKey or sections list changes
  useEffect(() => {
    const existing = sections.find((s) => s.sectionKey === selectedSectionKey);
    const def = DEFAULT_HOMEPAGE_CMS_SECTIONS[selectedSectionKey];
    const body = (existing?.body ?? def?.body ?? {}) as Record<string, unknown>;
    setSecTitle(existing?.title ?? def?.title ?? '');
    setSecSubtitle(existing?.subtitle ?? def?.subtitle ?? '');
    setSecPublished(existing ? Boolean(existing.isPublished) : true);
    setSecEmail(typeof body.supportEmail === 'string' ? body.supportEmail : '');
    setSecWhatsapp(typeof body.supportWhatsapp === 'string' ? body.supportWhatsapp : '');
    setSecHours(typeof body.operationalHours === 'string' ? body.operationalHours : '');
    setSecAddress(typeof body.headOfficeAddress === 'string' ? body.headOfficeAddress : '');
  }, [selectedSectionKey, sections]);

  const handleImageFileUpload = async (
    file: File | null,
    onUrlReady: (url: string) => void
  ) => {
    if (!file || !canUpdate) return;
    setBannerUploading(true);
    setFeedback(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
        reader.readAsDataURL(file);
      });

      const res = await apiFetch('/api/admin/website/upload-image', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl, filename: file.name }),
      });
      const json = await res.json();
      if (!res.ok || !json.imageUrl) {
        setFeedback({
          type: 'error',
          text: json?.message ?? bi('Gagal mengunggah gambar.', 'Image upload failed.'),
        });
        return;
      }
      onUrlReady(String(json.imageUrl));
      setFeedback({
        type: 'success',
        text: bi('Gambar berhasil diunggah dan siap disimpan.', 'Image uploaded successfully.'),
      });
    } catch {
      setFeedback({
        type: 'error',
        text: bi('Terjadi kesalahan saat mengunggah gambar.', 'Error uploading image.'),
      });
    } finally {
      setBannerUploading(false);
    }
  };

  const handleCreateBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUpdate) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/admin/website/banners', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: bannerTitle,
          eyebrow: bannerEyebrow,
          subtitle: bannerSubtitle,
          ctaLabel: bannerCtaLabel,
          ctaHref: bannerCtaHref,
          imageUrl: bannerImageUrl,
          sortOrder: Number(bannerSortOrder) || 0,
          isActive: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data?.message ?? 'Gagal menyimpan banner.' });
        return;
      }
      setBannerTitle('');
      setBannerSubtitle('');
      setBannerImageUrl('');
      setFeedback({ type: 'success', text: data.message ?? 'Banner beranda tersimpan.' });
      await loadOverview();
      await onPublicDataChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBanner = async (b: HomepageBannerRecord) => {
    if (!canUpdate) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/admin/website/banners/${encodeURIComponent(b.id)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !b.isActive }),
      });
      if (res.ok) {
        await loadOverview();
        await onPublicDataChanged();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteBanner = async (id: string) => {
    if (!canUpdate) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/admin/website/banners/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (res.ok) {
        setFeedback({ type: 'success', text: 'Banner beranda dihapus.' });
        await loadOverview();
        await onPublicDataChanged();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSavePublicPage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUpdate) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/admin/website/pages/${encodeURIComponent(selectedSlug)}`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: pageTitle,
          subtitle: pageSubtitle,
          summary: pageSummary,
          metaTitle: pageMetaTitle,
          metaDescription: pageMetaDesc,
          contentBody: pageBody,
          heroImageUrl: pageHeroImage || null,
          isPublished: pagePublished,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data?.message ?? 'Gagal menyimpan halaman.' });
        return;
      }
      setFeedback({ type: 'success', text: data.message ?? 'Halaman publik diperbarui.' });
      await loadOverview();
      await onPublicDataChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUpdate) return;
    setBusy(true);
    setFeedback(null);
    try {
      const existing = sections.find((s) => s.sectionKey === selectedSectionKey);
      const def = DEFAULT_HOMEPAGE_CMS_SECTIONS[selectedSectionKey];
      const baseBody = { ...(def?.body ?? {}), ...(existing?.body ?? {}) } as Record<string, unknown>;
      if (selectedSectionKey === 'contact_info') {
        baseBody.supportEmail = secEmail.trim();
        baseBody.supportWhatsapp = secWhatsapp.trim();
        baseBody.operationalHours = secHours.trim();
        baseBody.headOfficeAddress = secAddress.trim();
      }
      const res = await apiFetch(
        `/api/admin/website/sections/${encodeURIComponent(selectedSectionKey)}`,
        {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: secTitle,
            subtitle: secSubtitle,
            body: baseBody,
            isPublished: secPublished,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data?.message ?? 'Gagal menyimpan bagian website.' });
        return;
      }
      setFeedback({ type: 'success', text: data.message ?? 'Konten bagian website diperbarui.' });
      await loadOverview();
      await onPublicDataChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUpdate) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/admin/categories', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: catName,
          slug: catSlug || undefined,
          description: catDesc || undefined,
          imageUrl: catImg || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data?.message ?? 'Gagal membuat kategori.' });
        return;
      }
      setCatName('');
      setCatSlug('');
      setCatDesc('');
      setCatImg('');
      setFeedback({ type: 'success', text: data.message ?? 'Kategori diterbitkan ke katalog publik.' });
      await loadOverview();
      await onPublicDataChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleToggleFeaturedProduct = async (prod: AdminOverviewProductRow) => {
    if (!canUpdate) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch(
        `/api/admin/website/featured-products/${encodeURIComponent(prod.id)}`,
        {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isFeatured: !prod.isFeatured }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data?.message ?? 'Gagal memperbarui Produk Unggulan.' });
        return;
      }
      setFeedback({ type: 'success', text: data.message ?? 'Status Produk Unggulan diperbarui.' });
      await loadOverview();
      await onPublicDataChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUpdate) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/admin/faqs', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: faqCategory,
          question: faqQuestion,
          answer: faqAnswer,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data?.message ?? 'Gagal menyimpan FAQ.' });
        return;
      }
      setFaqQuestion('');
      setFaqAnswer('');
      setFeedback({ type: 'success', text: 'FAQ berhasil ditambahkan ke website publik.' });
      await loadOverview();
      await onPublicDataChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteFaq = async (id: string) => {
    if (!canUpdate) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/admin/faqs/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (res.ok) {
        setFeedback({ type: 'success', text: 'FAQ dihapus.' });
        await loadOverview();
        await onPublicDataChanged();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSeo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUpdate) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/admin/website/seo-config', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          googleSiteVerification: gscToken,
          ga4MeasurementId: ga4Id,
          defaultMetaTitle,
          defaultMetaDescription: defaultMetaDesc,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data?.message ?? 'Gagal menyimpan pengaturan SEO.' });
        return;
      }
      setFeedback({ type: 'success', text: data.message ?? 'Pengaturan SEO diperbarui.' });
      await loadOverview();
      await onPublicDataChanged();
    } finally {
      setBusy(false);
    }
  };

  const filteredProducts = products.filter((p) => {
    const q = prodSearch.trim().toLowerCase();
    if (!q) return true;
    return `${p.name} ${p.sku ?? ''} ${p.categoryName ?? ''}`.toLowerCase().includes(q);
  });

  const tabs: Array<{ id: WebsiteTab; label: string; Icon: typeof ImageIcon }> = [
    { id: 'banners', label: bi('Banner Beranda', 'Homepage Banners'), Icon: ImageIcon },
    { id: 'pages', label: bi('Halaman Publik & Kebijakan', 'Public Pages'), Icon: FileText },
    { id: 'sections', label: bi('Konten Beranda & Kontak', 'Homepage & Contact'), Icon: Layout },
    { id: 'catalog', label: bi('Kategori & Produk Unggulan', 'Categories & Featured'), Icon: FolderTree },
    { id: 'faqs', label: bi('Bantuan & FAQ', 'Help & FAQ'), Icon: HelpCircle },
    { id: 'seo', label: bi('SEO & Google Search', 'SEO & Search Console'), Icon: Globe },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#174B3D]">
            {bi('Manajemen Website Publik & Etalase', 'Public Website & Storefront CMS')}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-[#171A18]">
            {bi('Pengelolaan Konten Website DGOINKS', 'DGOINKS Website Content Management')}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#68716B]">
            {bi(
              'Kelola banner promo, halaman profil & kebijakan, produk unggulan katalog, kontak perusahaan, FAQ, serta integrasi SEO Google.',
              'Manage promotional banners, public profile/policy pages, featured catalog items, contact info, FAQs, and Google SEO settings.'
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/sitemap.xml"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#174B3D] hover:bg-[#EAF6E5]"
          >
            <span>sitemap.xml</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <a
            href="/robots.txt"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#174B3D] hover:bg-[#EAF6E5]"
          >
            <span>robots.txt</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {feedback ? (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-[14px] border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-[#8FD85B]/60 bg-[#EAF6E5] text-[#174B3D]'
              : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-1.5">
        {tabs.map((tab) => {
          const Icon = tab.Icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-[11px] px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#174B3D] text-[#FFFFFF]'
                  : 'text-[#68716B] hover:bg-[#F8FAF8] hover:text-[#171A18]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <LoadingState rows={4} />
      ) : null}

      {/* Tab 1: Homepage Banners */}
      {!loading && activeTab === 'banners' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-5" padding="md">
            <h2 className="font-display text-base font-bold text-[#171A18]">
              {bi('Tambah Banner Beranda', 'Add Homepage Banner')}
            </h2>
            <form onSubmit={handleCreateBanner} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#171A18] mb-1">
                  {bi('Judul Banner *', 'Banner Title *')}
                </label>
                <input
                  type="text"
                  required
                  value={bannerTitle}
                  onChange={(e) => setBannerTitle(e.target.value)}
                  placeholder="Contoh: Kebaikan Alami untuk Setiap Hari"
                  className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-[#171A18] mb-1">Eyebrow</label>
                  <input
                    type="text"
                    value={bannerEyebrow}
                    onChange={(e) => setBannerEyebrow(e.target.value)}
                    className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#171A18] mb-1">Urutan</label>
                  <input
                    type="number"
                    value={bannerSortOrder}
                    onChange={(e) => setBannerSortOrder(e.target.value)}
                    className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#171A18] mb-1">Subjudul</label>
                <textarea
                  rows={2}
                  value={bannerSubtitle}
                  onChange={(e) => setBannerSubtitle(e.target.value)}
                  className="w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-[#171A18] mb-1">Teks Tombol CTA</label>
                  <input
                    type="text"
                    value={bannerCtaLabel}
                    onChange={(e) => setBannerCtaLabel(e.target.value)}
                    className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#171A18] mb-1">Tautan Tujuan</label>
                  <input
                    type="text"
                    value={bannerCtaHref}
                    onChange={(e) => setBannerCtaHref(e.target.value)}
                    placeholder="#products"
                    className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#171A18] mb-1">
                  {bi('URL Gambar Banner atau Unggah File', 'Banner Image URL or Upload')}
                </label>
                <input
                  type="text"
                  value={bannerImageUrl}
                  onChange={(e) => setBannerImageUrl(e.target.value)}
                  placeholder="/uploads/website/..."
                  className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                />
                <label className="mt-2 inline-flex items-center gap-2 rounded-[10px] border border-[#E7EBE8] bg-[#EAF6E5] px-3 py-1.5 text-xs font-semibold text-[#174B3D] cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{bannerUploading ? 'Mengunggah...' : 'Unggah Gambar Banner (PNG/JPG/WEBP)'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={(e) =>
                      void handleImageFileUpload(e.target.files?.[0] ?? null, setBannerImageUrl)
                    }
                  />
                </label>
              </div>
              <Button type="submit" variant="deep" fullWidth disabled={!canUpdate || busy}>
                <Plus className="h-4 w-4" />
                <span>{bi('Simpan Banner', 'Save Banner')}</span>
              </Button>
            </form>
          </Card>

          <Card className="lg:col-span-7" padding="md">
            <h2 className="font-display text-base font-bold text-[#171A18]">
              {bi(`Daftar Banner Beranda (${banners.length})`, `Homepage Banners (${banners.length})`)}
            </h2>
            <div className="mt-4 space-y-3">
              {banners.length === 0 ? (
                <p className="text-sm text-[#68716B]">
                  {bi(
                    'Belum ada banner kustom. Beranda menampilkan hero standar DGOINKS.',
                    'No custom banners yet. Homepage displays the default DGOINKS hero.'
                  )}
                </p>
              ) : (
                banners.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-col gap-3 rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <StatusBadge
                          tone={b.isActive ? 'success' : 'neutral'}
                          label={b.isActive ? 'Aktif' : 'Nonaktif'}
                        />
                        <span className="text-xs font-mono text-[#68716B]">#{b.sortOrder}</span>
                      </div>
                      <p className="mt-1.5 font-display text-sm font-bold text-[#171A18]">{b.title}</p>
                      {b.subtitle ? (
                        <p className="text-xs text-[#68716B] line-clamp-2">{b.subtitle}</p>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={!canUpdate || busy}
                        onClick={() => void handleToggleBanner(b)}
                      >
                        {b.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                      </Button>
                      <button
                        type="button"
                        disabled={!canUpdate || busy}
                        onClick={() => void handleDeleteBanner(b.id)}
                        aria-label="Hapus banner"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] text-[#9F303F] hover:bg-[#FCEEEF] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      ) : null}

      {/* Tab 2: Public Pages CMS */}
      {!loading && activeTab === 'pages' ? (
        <Card padding="md">
          <div className="flex flex-wrap gap-2 border-b border-[#E7EBE8] pb-4">
            {PUBLIC_PAGE_SLUGS.map((slug) => (
              <button
                key={slug}
                type="button"
                onClick={() => setSelectedSlug(slug)}
                className={`rounded-[10px] border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  selectedSlug === slug
                    ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                    : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18]'
                }`}
              >
                {DEFAULT_PUBLIC_PAGES[slug].titleId}
              </button>
            ))}
          </div>

          <form onSubmit={handleSavePublicPage} className="mt-5 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#171A18] mb-1">Judul Halaman *</label>
                <input
                  type="text"
                  required
                  value={pageTitle}
                  onChange={(e) => setPageTitle(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#171A18] mb-1">Subjudul</label>
                <input
                  type="text"
                  value={pageSubtitle}
                  onChange={(e) => setPageSubtitle(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#171A18] mb-1">Ringkasan Halaman</label>
              <input
                type="text"
                value={pageSummary}
                onChange={(e) => setPageSummary(e.target.value)}
                className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#171A18] mb-1">
                Isi Konten Halaman (mendukung ## Subjudul & **Tebal**) *
              </label>
              <textarea
                rows={10}
                required
                value={pageBody}
                onChange={(e) => setPageBody(e.target.value)}
                className="w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 text-sm font-mono"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#171A18] mb-1">SEO Meta Title</label>
                <input
                  type="text"
                  value={pageMetaTitle}
                  onChange={(e) => setPageMetaTitle(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#171A18] mb-1">SEO Meta Description</label>
                <input
                  type="text"
                  value={pageMetaDesc}
                  onChange={(e) => setPageMetaDesc(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#171A18] cursor-pointer">
                <input
                  type="checkbox"
                  checked={pagePublished}
                  onChange={(e) => setPagePublished(e.target.checked)}
                  className="h-4 w-4 accent-[#174B3D]"
                />
                <span>Publikasikan Halaman di Website</span>
              </label>
              <Button type="submit" variant="deep" disabled={!canUpdate || busy}>
                {bi('Simpan Perubahan Halaman', 'Save Page Changes')}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {/* Tab 3: Homepage CMS Sections & Contact Info */}
      {!loading && activeTab === 'sections' ? (
        <Card padding="md">
          <div className="flex flex-wrap gap-2 border-b border-[#E7EBE8] pb-4">
            {SECTION_EDIT_ORDER.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedSectionKey(key)}
                className={`rounded-[10px] border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  selectedSectionKey === key
                    ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                    : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18]'
                }`}
              >
                {key}
              </button>
            ))}
          </div>

          <form onSubmit={handleSaveSection} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#171A18] mb-1">Judul Bagian</label>
              <input
                type="text"
                value={secTitle}
                onChange={(e) => setSecTitle(e.target.value)}
                className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#171A18] mb-1">Subjudul / Pengantar</label>
              <textarea
                rows={3}
                value={secSubtitle}
                onChange={(e) => setSecSubtitle(e.target.value)}
                className="w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 text-sm"
              />
            </div>

            {selectedSectionKey === 'contact_info' ? (
              <div className="grid gap-4 sm:grid-cols-2 rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4">
                <div>
                  <label className="block text-xs font-semibold text-[#171A18] mb-1">Email Resmi</label>
                  <input
                    type="email"
                    value={secEmail}
                    onChange={(e) => setSecEmail(e.target.value)}
                    placeholder="cs@dgoinks.id"
                    className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#171A18] mb-1">WhatsApp Resmi</label>
                  <input
                    type="text"
                    value={secWhatsapp}
                    onChange={(e) => setSecWhatsapp(e.target.value)}
                    placeholder="0812xxxxxxxx"
                    className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#171A18] mb-1">Jam Operasional</label>
                  <input
                    type="text"
                    value={secHours}
                    onChange={(e) => setSecHours(e.target.value)}
                    className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#171A18] mb-1">Alamat Kantor Pusat</label>
                  <input
                    type="text"
                    value={secAddress}
                    onChange={(e) => setSecAddress(e.target.value)}
                    className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-sm"
                  />
                </div>
              </div>
            ) : null}

            <div className="flex justify-end">
              <Button type="submit" variant="deep" disabled={!canUpdate || busy}>
                {bi('Simpan Konten Bagian', 'Save Section Content')}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {/* Tab 4: Categories & Featured Showcase Flags */}
      {!loading && activeTab === 'catalog' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-5" padding="md">
            <h2 className="font-display text-base font-bold text-[#171A18]">
              {bi('Tambah Kategori Produk Publik', 'Add Public Product Category')}
            </h2>
            <form onSubmit={handleCreateCategory} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#171A18] mb-1">Nama Kategori *</label>
                <input
                  type="text"
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Contoh: Minuman Herbal"
                  className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#171A18] mb-1">Slug URL (opsional)</label>
                <input
                  type="text"
                  value={catSlug}
                  onChange={(e) => setCatSlug(e.target.value)}
                  placeholder="minuman-herbal"
                  className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#171A18] mb-1">Deskripsi</label>
                <textarea
                  rows={2}
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                  className="w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#171A18] mb-1">Gambar Kategori</label>
                <input
                  type="text"
                  value={catImg}
                  onChange={(e) => setCatImg(e.target.value)}
                  placeholder="URL atau unggah di bawah"
                  className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                />
                <label className="mt-2 inline-flex items-center gap-2 rounded-[10px] border border-[#E7EBE8] bg-[#EAF6E5] px-3 py-1.5 text-xs font-semibold text-[#174B3D] cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{bannerUploading ? 'Mengunggah...' : 'Unggah Gambar Kategori'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={(e) =>
                      void handleImageFileUpload(e.target.files?.[0] ?? null, setCatImg)
                    }
                  />
                </label>
              </div>
              <Button type="submit" variant="deep" fullWidth disabled={!canUpdate || busy}>
                <Plus className="h-4 w-4" />
                <span>{bi('Tambah Kategori', 'Create Category')}</span>
              </Button>
            </form>

            <div className="mt-5 border-t border-[#E7EBE8] pt-4">
              <p className="text-xs font-bold uppercase tracking-wider text-[#68716B]">
                Kategori Tersimpan ({categories.length})
              </p>
              <ul className="mt-2.5 space-y-1.5 text-xs">
                {categories.map((c) => (
                  <li
                    key={c.id}
                    className="flex items-center justify-between rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2"
                  >
                    <span className="font-semibold text-[#171A18]">{c.name}</span>
                    <span className="font-mono text-[#68716B]">{c.slug}</span>
                  </li>
                ))}
              </ul>
            </div>
          </Card>

          <Card className="lg:col-span-7" padding="md">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-base font-bold text-[#171A18]">
                  {bi('Tandai Produk Unggulan Beranda', 'Homepage Featured Products')}
                </h2>
                <p className="text-xs text-[#68716B]">
                  {bi(
                    'Hanya mengatur penayangan di Beranda. HPP dan harga resmi tetap dikelola terpusat di modul Produk & Harga.',
                    'Controls homepage showcase only. Official pricing & HPP remain centrally managed.'
                  )}
                </p>
              </div>
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#68716B]" />
                <input
                  type="search"
                  value={prodSearch}
                  onChange={(e) => setProdSearch(e.target.value)}
                  placeholder="Cari SKU/produk..."
                  className="h-9 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] pl-8 pr-3 text-xs"
                />
              </div>
            </div>

            <div className="mt-4 space-y-2.5 max-h-[480px] overflow-y-auto pr-1">
              {filteredProducts.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-display text-sm font-bold text-[#171A18]">
                        {p.name}
                      </span>
                      <StatusBadge
                        tone={p.status === 'active' ? 'success' : 'neutral'}
                        label={p.status}
                      />
                    </div>
                    <p className="text-xs text-[#68716B]">
                      {p.categoryName ?? 'Umum'} · {formatCurrencyAmount(p.priceAmount) ?? 'Harga belum diatur'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!canUpdate || busy}
                    onClick={() => void handleToggleFeaturedProduct(p)}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-[10px] border px-3 text-xs font-semibold cursor-pointer shrink-0 ${
                      p.isFeatured
                        ? 'border-[#174B3D] bg-[#EAF6E5] text-[#174B3D]'
                        : 'border-[#E7EBE8] bg-[#FFFFFF] text-[#68716B]'
                    }`}
                  >
                    <Star className={`h-3.5 w-3.5 ${p.isFeatured ? 'fill-[#174B3D]' : ''}`} />
                    <span>{p.isFeatured ? 'Unggulan' : 'Tandai'}</span>
                  </button>
                </div>
              ))}
            </div>
          </Card>
        </div>
      ) : null}

      {/* Tab 5: FAQs */}
      {!loading && activeTab === 'faqs' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-5" padding="md">
            <h2 className="font-display text-base font-bold text-[#171A18]">Tambah FAQ Publik</h2>
            <form onSubmit={handleCreateFaq} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#171A18] mb-1">Topik</label>
                <input
                  type="text"
                  value={faqCategory}
                  onChange={(e) => setFaqCategory(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#171A18] mb-1">Pertanyaan *</label>
                <input
                  type="text"
                  required
                  value={faqQuestion}
                  onChange={(e) => setFaqQuestion(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#171A18] mb-1">Jawaban *</label>
                <textarea
                  rows={4}
                  required
                  value={faqAnswer}
                  onChange={(e) => setFaqAnswer(e.target.value)}
                  className="w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 text-sm"
                />
              </div>
              <Button type="submit" variant="deep" fullWidth disabled={!canUpdate || busy}>
                <Plus className="h-4 w-4" />
                <span>Simpan FAQ</span>
              </Button>
            </form>
          </Card>

          <Card className="lg:col-span-7" padding="md">
            <h2 className="font-display text-base font-bold text-[#171A18]">Daftar FAQ ({faqs.length})</h2>
            <div className="mt-4 space-y-2.5">
              {faqs.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-3 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5"
                >
                  <div>
                    <span className="text-[11px] font-bold text-[#174B3D]">{item.category}</span>
                    <p className="text-sm font-semibold text-[#171A18]">{item.question}</p>
                    <p className="mt-1 text-xs text-[#68716B]">{item.answer}</p>
                  </div>
                  <button
                    type="button"
                    disabled={!canUpdate || busy}
                    onClick={() => void handleDeleteFaq(item.id)}
                    aria-label="Hapus FAQ"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] text-[#9F303F] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </Card>
        </div>
      ) : null}

      {/* Tab 6: SEO & Google Search Console */}
      {!loading && activeTab === 'seo' ? (
        <Card padding="md">
          <div className="flex items-start gap-3 rounded-[14px] border border-[#8FD85B]/45 bg-[#EAF6E5] p-4 text-xs leading-relaxed text-[#174B3D]">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-bold">Siap Terhubung ke Google Search Console & Google Analytics 4</p>
              <p className="mt-1">
                Sitemap XML (<code>/sitemap.xml</code>), <code>/robots.txt</code>, meta OpenGraph, dan JSON-LD terstruktur sudah aktif.
                Verifikasi kepemilikan Google Search Console hanya aktif setelah Admin memasukkan kode verifikasi resmi dari dashboard Google Search Console.
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveSeo} className="mt-5 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#171A18] mb-1">
                  Token Verifikasi Google Search Console (meta content)
                </label>
                <input
                  type="text"
                  value={gscToken}
                  onChange={(e) => setGscToken(e.target.value)}
                  placeholder="Contoh: google-site-verification token"
                  className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#171A18] mb-1">
                  Google Analytics 4 Measurement ID (opsional)
                </label>
                <input
                  type="text"
                  value={ga4Id}
                  onChange={(e) => setGa4Id(e.target.value)}
                  placeholder="G-XXXXXXXXXX"
                  className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#171A18] mb-1">Default Meta Title Beranda</label>
              <input
                type="text"
                value={defaultMetaTitle}
                onChange={(e) => setDefaultMetaTitle(e.target.value)}
                placeholder="DGOINKS — Natural Goodness | PT AINK JAYA SEJAHTERA"
                className="h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#171A18] mb-1">Default Meta Description Beranda</label>
              <textarea
                rows={3}
                value={defaultMetaDesc}
                onChange={(e) => setDefaultMetaDesc(e.target.value)}
                className="w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 text-sm"
              />
            </div>

            <div className="flex justify-end">
              <Button type="submit" variant="deep" disabled={!canUpdate || busy}>
                {bi('Simpan Pengaturan SEO', 'Save SEO Configuration')}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
