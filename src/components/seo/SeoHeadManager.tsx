import { useEffect } from 'react';
import type {
  AppRoute,
  ProductCategoryRecord,
  ProductRecord,
  PublicPageRecord,
  PublicSeoConfig,
} from '../../shared/ecosystem';
import {
  buildBreadcrumbJsonLd,
  buildOrganizationJsonLd,
  buildProductJsonLd,
  buildRouteSeoMetadata,
  buildWebsiteJsonLd,
} from '../../shared/publicWebsite';

interface SeoHeadManagerProps {
  route: AppRoute;
  product?: ProductRecord | null;
  category?: ProductCategoryRecord | null;
  publicPage?: PublicPageRecord | null;
  seoConfig?: PublicSeoConfig | null;
  language?: 'id' | 'en';
}

function upsertMetaTag(
  attrName: 'name' | 'property',
  attrValue: string,
  content: string | null
) {
  const selector = `meta[${attrName}="${attrValue}"]`;
  const existing = document.head.querySelector<HTMLMetaElement>(selector);
  if (!content) {
    if (existing) existing.remove();
    return;
  }
  if (existing) {
    existing.setAttribute('content', content);
  } else {
    const meta = document.createElement('meta');
    meta.setAttribute(attrName, attrValue);
    meta.setAttribute('content', content);
    document.head.appendChild(meta);
  }
}

function upsertCanonicalLink(href: string) {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function upsertJsonLdScript(id: string, payload: Record<string, unknown> | null) {
  const existing = document.getElementById(id);
  if (!payload) {
    if (existing) existing.remove();
    return;
  }
  const jsonStr = JSON.stringify(payload);
  if (existing) {
    existing.textContent = jsonStr;
  } else {
    const script = document.createElement('script');
    script.id = id;
    script.type = 'application/ld+json';
    script.textContent = jsonStr;
    document.head.appendChild(script);
  }
}

export function SeoHeadManager({
  route,
  product,
  category,
  publicPage,
  seoConfig,
  language = 'id',
}: SeoHeadManagerProps) {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const baseUrl = window.location.origin;

    const meta = buildRouteSeoMetadata({
      route,
      product,
      category,
      publicPage,
      lang: language,
    });

    const finalTitle =
      route === 'home' && seoConfig?.defaultMetaTitle?.trim()
        ? seoConfig.defaultMetaTitle.trim()
        : meta.title;
    const finalDescription =
      route === 'home' && seoConfig?.defaultMetaDescription?.trim()
        ? seoConfig.defaultMetaDescription.trim()
        : meta.description;

    const canonicalUrl = `${baseUrl}${meta.canonicalPath}`;
    const ogImagePath = product?.imageUrl
      ? /^https?:\/\//i.test(product.imageUrl)
        ? product.imageUrl
        : `${baseUrl}${product.imageUrl.startsWith('/') ? product.imageUrl : `/${product.imageUrl}`}`
      : `${baseUrl}/assets/aistudio/Logo_Goink_2_c7a959f8.png`;

    document.title = finalTitle;
    upsertCanonicalLink(canonicalUrl);
    upsertMetaTag('name', 'description', finalDescription);
    upsertMetaTag('name', 'robots', meta.robots);

    upsertMetaTag('property', 'og:title', finalTitle);
    upsertMetaTag('property', 'og:description', finalDescription);
    upsertMetaTag('property', 'og:type', meta.ogType);
    upsertMetaTag('property', 'og:url', canonicalUrl);
    upsertMetaTag('property', 'og:image', ogImagePath);

    upsertMetaTag('name', 'twitter:card', 'summary_large_image');
    upsertMetaTag('name', 'twitter:title', finalTitle);
    upsertMetaTag('name', 'twitter:description', finalDescription);

    // Optional Google Search Console verification tag (only injected if configured in Admin)
    const gscToken = seoConfig?.googleSiteVerification?.trim() || null;
    upsertMetaTag('name', 'google-site-verification', gscToken);

    // Structured JSON-LD (never fabricates ratings or fake reviews)
    upsertJsonLdScript('dgoinks-jsonld-org', buildOrganizationJsonLd(baseUrl));
    upsertJsonLdScript('dgoinks-jsonld-website', buildWebsiteJsonLd(baseUrl));
    upsertJsonLdScript(
      'dgoinks-jsonld-breadcrumbs',
      meta.breadcrumbs.length > 0 ? buildBreadcrumbJsonLd(baseUrl, meta.breadcrumbs) : null
    );
    upsertJsonLdScript(
      'dgoinks-jsonld-product',
      route === 'products' && product ? buildProductJsonLd(baseUrl, product) : null
    );
  }, [route, product, category, publicPage, seoConfig, language]);

  // Inject Google Analytics 4 tag strictly when Admin configures a valid GA4 Measurement ID
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const gaId = seoConfig?.ga4MeasurementId?.trim() ?? '';
    const validGa4 = /^G-[A-Z0-9]{6,20}$/i.test(gaId);
    const existingScript = document.getElementById('dgoinks-ga4-gtag');
    const existingInit = document.getElementById('dgoinks-ga4-init');

    if (!validGa4) {
      if (existingScript) existingScript.remove();
      if (existingInit) existingInit.remove();
      return;
    }

    if (!existingScript) {
      const s = document.createElement('script');
      s.id = 'dgoinks-ga4-gtag';
      s.async = true;
      s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
      document.head.appendChild(s);
    }

    if (!existingInit) {
      const init = document.createElement('script');
      init.id = 'dgoinks-ga4-init';
      init.textContent = `window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date()); gtag('config', '${gaId}');`;
      document.head.appendChild(init);
    }
  }, [seoConfig?.ga4MeasurementId]);

  return null;
}
