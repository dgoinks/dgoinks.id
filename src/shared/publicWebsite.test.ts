import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  filterCatalogProducts,
  paginateItems,
  sortCatalogProducts,
  type ProductCategoryRecord,
  type ProductRecord,
} from './ecosystem';
import {
  buildBreadcrumbJsonLd,
  buildOrganizationJsonLd,
  buildProductJsonLd,
  buildRobotsTxt,
  buildRouteSeoMetadata,
  buildSitemapXml,
  buildWebsiteJsonLd,
  sanitizeCmsText,
  sanitizeCmsUrl,
} from './publicWebsite';
import { parseAppRouteLocation } from './routing';

function makeProduct(overrides: Partial<ProductRecord> = {}): ProductRecord {
  return {
    id: overrides.id ?? 'p1',
    categoryId: overrides.categoryId ?? 'c1',
    categoryName: overrides.categoryName ?? 'Minuman Herbal',
    categorySlug: overrides.categorySlug ?? 'minuman-herbal',
    slug: overrides.slug ?? 'rosella-drink',
    sku: overrides.sku ?? 'DG-RS-01',
    name: overrides.name ?? 'Rosella Drink',
    shortDescription: overrides.shortDescription ?? 'Minuman bunga rosella alami.',
    description: overrides.description ?? 'Rosella pilihan diproses higienis.',
    naturalIngredients: overrides.naturalIngredients ?? 'Bunga Rosella, Gula Tebu Alami',
    nutritionInfo: overrides.nutritionInfo ?? 'Energi 80 kkal',
    verifiedBenefits: overrides.verifiedBenefits ?? 'Segar dan kaya antioksidan alami',
    intendedUse: overrides.intendedUse ?? 'Konsumsi harian',
    packagingInfo: overrides.packagingInfo ?? 'Botol Kaca 250ml',
    storageInstructions: overrides.storageInstructions ?? 'Simpan di tempat sejuk',
    originInfo: overrides.originInfo ?? 'Indonesia',
    halalReference: overrides.halalReference ?? 'Halal Terdaftar',
    unitLabel: overrides.unitLabel ?? 'botol',
    weightVolumeLabel: overrides.weightVolumeLabel ?? '250ml',
    priceAmount: overrides.priceAmount !== undefined ? overrides.priceAmount : 45000,
    currency: 'IDR',
    imageUrl: overrides.imageUrl ?? '/uploads/rosella.png',
    galleryImages: overrides.galleryImages ?? ['/uploads/rosella.png'],
    availableStock: overrides.availableStock !== undefined ? overrides.availableStock : 25,
    status: overrides.status ?? 'active',
    isFeatured: overrides.isFeatured ?? false,
    createdAt: overrides.createdAt ?? '2026-01-10T00:00:00.000Z',
  };
}

describe('DGOINKS Prompt 03 — Public Website, Catalog, Clean Routing & SEO Unit Tests', () => {
  test('parses Indonesian & English clean public website paths cleanly', () => {
    assert.equal(parseAppRouteLocation({ pathname: '/semua-produk' }).route, 'products');
    assert.equal(parseAppRouteLocation({ pathname: '/kategori' }).route, 'categories');
    assert.equal(parseAppRouteLocation({ pathname: '/komitmen' }).route, 'commitment');
    assert.equal(parseAppRouteLocation({ pathname: '/tentang' }).route, 'about');
    assert.equal(parseAppRouteLocation({ pathname: '/hub' }).route, 'locations');
    assert.equal(parseAppRouteLocation({ pathname: '/hubungi-kami' }).route, 'contact');
    assert.equal(parseAppRouteLocation({ pathname: '/faq' }).route, 'faq');
    assert.equal(parseAppRouteLocation({ pathname: '/kebijakan-privasi' }).route, 'privacy');
    assert.equal(parseAppRouteLocation({ pathname: '/syarat-ketentuan' }).route, 'terms');
    assert.equal(
      parseAppRouteLocation({ pathname: '/kebijakan-pengiriman' }).route,
      'shipping-policy'
    );
    assert.equal(
      parseAppRouteLocation({ pathname: '/kebijakan-pengembalian' }).route,
      'return-policy'
    );

    const catPath = parseAppRouteLocation({ pathname: '/kategori/minuman-herbal' });
    assert.equal(catPath.route, 'products');
    assert.equal(catPath.categoryQuery, 'minuman-herbal');

    const pdpPath = parseAppRouteLocation({ pathname: '/product/rosella-drink' });
    assert.equal(pdpPath.route, 'products');
    assert.equal(pdpPath.productQuery, 'rosella-drink');
  });

  test('sanitizes CMS text and blocks unsafe URL schemes', () => {
    assert.equal(
      sanitizeCmsText('Halo <script>alert(1)</script><b>DGOINKS</b> javascript:xss'),
      'Halo DGOINKS xss'
    );
    assert.equal(sanitizeCmsUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeCmsUrl('data:text/html,<script>'), null);
    assert.equal(sanitizeCmsUrl('https://dgoinks.id/promo'), 'https://dgoinks.id/promo');
    assert.equal(sanitizeCmsUrl('#products'), '#products');
    assert.equal(sanitizeCmsUrl('/uploads/website/banner.webp'), '/uploads/website/banner.webp');
  });

  test('filters, sorts, and paginates catalog products accurately', () => {
    const items: ProductRecord[] = [
      makeProduct({
        id: 'p1',
        name: 'Almond Milk 250ml',
        slug: 'almond-milk',
        categorySlug: 'minuman-herbal',
        priceAmount: 75000,
        availableStock: 10,
        isFeatured: false,
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
      makeProduct({
        id: 'p2',
        name: 'Rosella Drink',
        slug: 'rosella-drink',
        categorySlug: 'minuman-herbal',
        priceAmount: 45000,
        availableStock: 0,
        isFeatured: true,
        createdAt: '2026-02-01T00:00:00.000Z',
      }),
      makeProduct({
        id: 'p3',
        name: 'Madu Hutan Murni',
        slug: 'madu-hutan',
        categorySlug: 'madu-alami',
        priceAmount: 120000,
        availableStock: 5,
        isFeatured: true,
        createdAt: '2026-03-01T00:00:00.000Z',
      }),
    ];

    const herbalInStock = filterCatalogProducts(items, '', 'minuman-herbal', {
      inStockOnly: true,
      minPrice: 40000,
      maxPrice: 80000,
    });
    assert.equal(herbalInStock.length, 1);
    assert.equal(herbalInStock[0].id, 'p1');

    const featured = filterCatalogProducts(items, '', 'all', { featuredOnly: true });
    assert.equal(featured.length, 2);

    const byPriceAsc = sortCatalogProducts(items, 'price_asc');
    assert.deepEqual(
      byPriceAsc.map((i) => i.id),
      ['p2', 'p1', 'p3']
    );

    const byNewest = sortCatalogProducts(items, 'newest');
    assert.deepEqual(
      byNewest.map((i) => i.id),
      ['p3', 'p2', 'p1']
    );

    const page1 = paginateItems(byPriceAsc, 1, 2);
    assert.equal(page1.total, 3);
    assert.equal(page1.totalPages, 2);
    assert.equal(page1.items.length, 2);
  });

  test('generates honest SEO metadata, Schema.org Product JSON-LD (zero fake reviews), sitemap.xml, and robots.txt', () => {
    const product = makeProduct();
    const category: ProductCategoryRecord = {
      id: 'c1',
      slug: 'minuman-herbal',
      name: 'Minuman Herbal',
      description: 'Pilihan minuman alami.',
      sortOrder: 1,
      isActive: true,
    };

    const pdpSeo = buildRouteSeoMetadata({ route: 'products', product });
    assert.equal(pdpSeo.ogType, 'product');
    assert.equal(pdpSeo.canonicalPath, '/product/rosella-drink');
    assert.equal(pdpSeo.robots, 'index, follow');

    const adminSeo = buildRouteSeoMetadata({ route: 'admin' });
    assert.equal(adminSeo.robots, 'noindex, nofollow');

    const catSeo = buildRouteSeoMetadata({ route: 'categories', category });
    assert.equal(catSeo.canonicalPath, '/kategori/minuman-herbal');

    const jsonLd = buildProductJsonLd('https://dgoinks.id', product);
    assert.equal(jsonLd['@type'], 'Product');
    assert.equal((jsonLd.offers as Record<string, unknown>).price, '45000');
    assert.equal(jsonLd.aggregateRating, undefined);
    assert.equal(jsonLd.review, undefined);

    const orgLd = buildOrganizationJsonLd('https://dgoinks.id');
    assert.equal(orgLd['@type'], 'Organization');
    const siteLd = buildWebsiteJsonLd('https://dgoinks.id');
    assert.equal(siteLd['@type'], 'WebSite');
    const crumbsLd = buildBreadcrumbJsonLd('https://dgoinks.id', pdpSeo.breadcrumbs);
    assert.equal(crumbsLd['@type'], 'BreadcrumbList');

    const xml = buildSitemapXml({
      baseUrl: 'https://dgoinks.id',
      activeProducts: [{ slug: 'rosella-drink', updatedAt: '2026-03-01T10:00:00.000Z' }],
      activeCategories: [{ slug: 'minuman-herbal' }],
      publicPages: [{ slug: 'about', isPublished: true }],
    });
    assert.ok(xml.includes('https://dgoinks.id/semua-produk'));
    assert.ok(xml.includes('https://dgoinks.id/product/rosella-drink'));
    assert.ok(xml.includes('https://dgoinks.id/kategori/minuman-herbal'));

    const robots = buildRobotsTxt('https://dgoinks.id');
    assert.ok(robots.includes('Disallow: /admin'));
    assert.ok(robots.includes('Sitemap: https://dgoinks.id/sitemap.xml'));
  });
});
