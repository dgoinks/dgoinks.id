import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import {
  bootstrapTursoDatabase,
  loadGeneratedEcosystemSqlStatements,
} from '../db/bootstrap';
import {
  getDb,
  getFastTursoHealthReport,
  getTursoConfigStatus,
  inspectExistingDatabase,
} from '../db/client';
import {
  contactInquiries,
  faqs,
  hubProfiles,
  inventoryBalances,
  inventoryStocks,
  partnerProfiles,
  productCategories,
  productImages,
  productPrices,
  products,
  productVariants,
  warehouses,
} from '../db/schema';
import {
  filterCatalogProducts,
  filterPublicLocations,
  paginateItems,
  parseGalleryImages,
  sortCatalogProducts,
  toPublicLocationRecord,
  validateContactInquiry,
  type PartnershipTierCode,
  type ProductRecord,
  type ProductSortOption,
} from '../shared/ecosystem';
import { resolveEffectiveUnitPrice } from '../shared/operations';
import { registerPrompt3Routes } from './prompt3Routes';
import { registerPrompt4CatalogRoutes } from './prompt4CatalogRoutes';
import { registerPrompt4OperationsRoutes } from './prompt4OperationsRoutes';
import { registerStage2Routes, requireAdmin, resolveSessionUser } from './stage2Routes';
import {
  listRecentTursoDiagnostics,
  runTursoDiagnosticProbe,
} from './dbDiagnosticsService';
import { registerStage3Routes } from './stage3Routes';
import { registerWishlistRoutes } from './wishlistRoutes';
import { registerEnterpriseAdminRoutes } from './enterpriseAdminRoutes';
import { registerPrompt6FinanceRoutes } from './prompt6FinanceRoutes';
import { registerPrompt7BiRoutes } from './prompt7BiRoutes';
import { registerPrompt8CommRoutes, type Prompt8CommRouteOptions } from './prompt8CommRoutes';
import { registerResellerHybridRoutes } from './resellerHybridRoutes';
import { registerResellerPackageRoutes } from './resellerPackageRoutes';
import { registerDgoinksHubRoutes } from './dgoinksHubRoutes';
import { registerPosKasirRoutes } from './posKasirRoutes';
import { registerDgoinksHubAdminRoutes } from './dgoinksHubAdminRoutes';
import { registerUnifiedPartnershipRoutes } from './unifiedPartnershipRoutes';
import { registerHubPackageRoutes } from './hubPackageRoutes';
import { registerCentralPricingRoutes } from './centralPricingRoutes';
import { registerPwaPushRoutes } from './pwaPushRoutes';
import { registerAffiliateCenterRoutes } from './affiliateCenterRoutes';
import { loadActivePricingContext, resolveProductTierWithContext } from './centralPricingHelpers';
import {
  loadActiveCatalogProductsForPublic,
  registerPublicWebsiteRoutes,
} from './publicWebsiteRoutes';

function isMissingTableError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /no such table/i.test(message);
}

export function registerApiRoutes(
  app: Express,
  options?: {
    comm?: Prompt8CommRouteOptions;
  }
) {
  // 1. Health & Turso connectivity status (fast 2-query check)
  app.get('/api/health', async (_req: Request, res: Response) => {
    const report = await getFastTursoHealthReport();
    return res.json({
      ok: true,
      service: 'dgoinks-platform',
      turso: {
        configured: report.configured,
        connected: report.connected,
        tableCount: report.tableCount,
        missingStage1Tables: report.missingStage1Tables,
        latencyMs: report.latencyMs,
        category: report.category,
        errorCode: report.errorCode,
        message: report.message,
      },
    });
  });

  // 1b. Real-time Turso & Auth Server Diagnostic Endpoints
  app.get('/api/diagnostics/turso', async (req: Request, res: Response) => {
    const clientIp =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : req.ip) || null;
    const snapshot = await runTursoDiagnosticProbe({
      source: 'diagnostic_status_poll',
      logOnSuccess: false,
      clientIp,
    });
    return res.json({
      ok: true,
      ...snapshot,
    });
  });

  app.post('/api/diagnostics/turso/probe', async (req: Request, res: Response) => {
    const clientIp =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : req.ip) || null;
    const snapshot = await runTursoDiagnosticProbe({
      source: 'manual_diagnostic_probe',
      logOnSuccess: true,
      clientIp,
    });
    return res.json({
      ok: true,
      ...snapshot,
    });
  });

  app.get('/api/diagnostics/turso/logs', requireAdmin, async (req: Request, res: Response) => {
    const limitParam = Number(req.query.limit ?? 25);
    const entries = await listRecentTursoDiagnostics(
      Number.isFinite(limitParam) ? limitParam : 25
    );
    return res.json({
      ok: true,
      items: entries,
    });
  });

  // 2. Non-destructive Turso schema & record inspection
  app.get('/api/db/inspect', async (_req: Request, res: Response) => {
    const report = await inspectExistingDatabase();
    const statusCode = report.configured && !report.connected ? 503 : 200;
    return res.status(statusCode).json(report);
  });

  // 2b. Generated idempotent SQL & manual sync endpoint
  app.get('/api/db/sql', (_req: Request, res: Response) => {
    const statements = loadGeneratedEcosystemSqlStatements();
    return res.json({
      dialect: 'turso-libsql-sqlite',
      statementCount: statements.length,
      sql: statements.join(';\n\n') + (statements.length ? ';' : ''),
    });
  });

  app.post('/api/db/sync', async (_req: Request, res: Response) => {
    const result = await bootstrapTursoDatabase({ force: true });
    const statusCode = !result.configured || !result.connected ? 503 : 200;
    return res.status(statusCode).json(result);
  });

  // 3. Product Categories (server-side Turso query)
  app.get('/api/categories', async (_req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.json({
        configured: false,
        tableReady: false,
        items: [],
        message: config.message,
      });
    }

    try {
      const rows = await db
        .select()
        .from(productCategories)
        .where(eq(productCategories.isActive, true))
        .orderBy(asc(productCategories.sortOrder), asc(productCategories.name));

      return res.json({
        configured: true,
        tableReady: true,
        items: rows,
      });
    } catch (err) {
      if (isMissingTableError(err)) {
        return res.json({
          configured: true,
          tableReady: false,
          items: [],
          message:
            'Turso is connected, but the "product_categories" table has not been migrated yet. Run Drizzle migrations after inspecting existing tables.',
        });
      }
      return res.status(500).json({
        configured: true,
        tableReady: false,
        items: [],
        message: err instanceof Error ? err.message : 'Failed to load categories from Turso.',
      });
    }
  });

  // 4. Product Catalog (server-side Turso query with search, category, price range, sort, pagination & real stock)
  app.get('/api/products', async (req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.json({
        configured: false,
        tableReady: false,
        items: [],
        total: 0,
        page: 1,
        limit: 12,
        totalPages: 1,
        message: config.message,
      });
    }

    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const categorySlug = typeof req.query.category === 'string' ? req.query.category : 'all';
    const sortBy = (
      typeof req.query.sort === 'string' ? req.query.sort : 'featured'
    ) as ProductSortOption;
    const minPriceRaw = req.query.minPrice != null ? Number(req.query.minPrice) : null;
    const maxPriceRaw = req.query.maxPrice != null ? Number(req.query.maxPrice) : null;
    const minPrice = minPriceRaw != null && Number.isFinite(minPriceRaw) ? minPriceRaw : null;
    const maxPrice = maxPriceRaw != null && Number.isFinite(maxPriceRaw) ? maxPriceRaw : null;
    const featuredOnly = req.query.featured === '1' || req.query.featured === 'true';
    const inStockOnly = req.query.inStock === '1' || req.query.inStock === 'true';
    const pageParam = req.query.page != null ? Number(req.query.page) : null;
    const limitParam = req.query.limit != null ? Number(req.query.limit) : null;

    try {
      const sessionUser = await resolveSessionUser(req).catch(() => null);
      const mapped = await loadActiveCatalogProductsForPublic(db, sessionUser);

      const sorted = sortCatalogProducts(
        filterCatalogProducts(mapped, query, categorySlug, {
          minPrice,
          maxPrice,
          featuredOnly,
          inStockOnly,
        }),
        sortBy
      );

      if (pageParam != null && Number.isFinite(pageParam)) {
        const paged = paginateItems(sorted, pageParam, limitParam ?? 12);
        return res.json({
          configured: true,
          tableReady: true,
          ...paged,
        });
      }

      const items =
        limitParam != null && Number.isFinite(limitParam) && limitParam > 0
          ? sorted.slice(0, Math.floor(limitParam))
          : sorted;

      return res.json({
        configured: true,
        tableReady: true,
        items,
        total: sorted.length,
        page: 1,
        limit: items.length || 12,
        totalPages: 1,
      });
    } catch (err) {
      if (isMissingTableError(err)) {
        return res.json({
          configured: true,
          tableReady: false,
          items: [],
          total: 0,
          page: 1,
          limit: 12,
          totalPages: 1,
          message:
            'Turso is connected, but the "products" table has not been migrated yet. Run Drizzle migrations after inspecting existing tables.',
        });
      }
      return res.status(500).json({
        configured: true,
        tableReady: false,
        items: [],
        message: err instanceof Error ? err.message : 'Failed to load products from Turso.',
      });
    }
  });

  // 5. Product Detail by slug (strictly active products only, with related products & HUB stock info)
  app.get('/api/products/:slug', async (req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.status(503).json({
        configured: false,
        message: config.message,
      });
    }

    try {
      const slug = String(req.params.slug ?? '').trim();
      const sessionUser = await resolveSessionUser(req).catch(() => null);
      const activeCatalog = await loadActiveCatalogProductsForPublic(db, sessionUser);
      const item = activeCatalog.find((p) => p.slug === slug);

      if (!item) {
        return res.status(404).json({ message: 'Product record not found.' });
      }

      const sameCategory = activeCatalog.filter(
        (p) => p.id !== item.id && item.categoryId && p.categoryId === item.categoryId
      );
      const fallbackOthers = activeCatalog.filter(
        (p) => p.id !== item.id && (!item.categoryId || p.categoryId !== item.categoryId)
      );
      const relatedProducts = [...sameCategory, ...fallbackOthers].slice(0, 4);

      const [approvedHubs, hubProfileRows, whRows, balRows, legStockRows] = await Promise.all([
        db
          .select({
            id: partnerProfiles.id,
            businessName: partnerProfiles.businessName,
            cityProvince: partnerProfiles.cityProvince,
            publicAddress: partnerProfiles.publicAddress,
          })
          .from(partnerProfiles)
          .where(
            and(
              eq(partnerProfiles.partnerTier, 'dgoinks_hub'),
              eq(partnerProfiles.verificationStatus, 'approved'),
              eq(partnerProfiles.isPublicListed, true)
            )
          ),
        db.select().from(hubProfiles),
        db.select().from(warehouses).where(eq(warehouses.status, 'active')),
        db
          .select({
            warehouseId: inventoryBalances.warehouseId,
            qty: sql<number>`COALESCE(SUM(${inventoryBalances.quantityAvailable}), 0)`,
          })
          .from(inventoryBalances)
          .where(eq(inventoryBalances.productId, item.id))
          .groupBy(inventoryBalances.warehouseId),
        db
          .select({
            partnerProfileId: inventoryStocks.partnerProfileId,
            qty: sql<number>`COALESCE(SUM(${inventoryStocks.quantityAvailable}), 0)`,
          })
          .from(inventoryStocks)
          .where(eq(inventoryStocks.productId, item.id))
          .groupBy(inventoryStocks.partnerProfileId),
      ]);

      const hpByPartner = new Map(hubProfileRows.map((h) => [h.partnerProfileId, h]));
      const whByPartner = new Map(
        whRows.filter((w) => Boolean(w.partnerProfileId)).map((w) => [w.partnerProfileId!, w.id])
      );
      const balByWh = new Map(balRows.map((b) => [b.warehouseId, Number(b.qty ?? 0)]));
      const legByPartner = new Map(
        legStockRows.filter((s) => Boolean(s.partnerProfileId)).map((s) => [s.partnerProfileId!, Number(s.qty ?? 0)])
      );

      const hubAvailability = approvedHubs.map((hub) => {
        const hp = hpByPartner.get(hub.id);
        const whId = whByPartner.get(hub.id);
        const qty = Math.max(whId ? balByWh.get(whId) ?? 0 : 0, legByPartner.get(hub.id) ?? 0);
        return {
          id: hub.id,
          businessName: hub.businessName,
          cityProvince: hub.cityProvince,
          supportsPickup: hp ? Boolean(hp.pickupEnabled) : true,
          supportsLocalDelivery: hp ? Boolean(hp.deliveryEnabled) : true,
          availableQuantity: qty,
        };
      });

      return res.json({
        item,
        relatedProducts,
        hubAvailability,
      });
    } catch (err) {
      return res.status(500).json({
        message: err instanceof Error ? err.message : 'Unable to load product detail.',
      });
    }
  });

  // 5b. Public Approved Hub & Partner Directory (strictly privacy-filtered)
  app.get('/api/locations', async (req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.json({
        configured: false,
        tableReady: false,
        items: [],
        message: config.message,
      });
    }

    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const tier = (typeof req.query.tier === 'string' ? req.query.tier : 'all') as
      | PartnershipTierCode
      | 'all';

    try {
      const rows = await db
        .select({
          id: partnerProfiles.id,
          partnerCode: partnerProfiles.partnerCode,
          partnerTier: partnerProfiles.partnerTier,
          businessName: partnerProfiles.businessName,
          cityProvince: partnerProfiles.cityProvince,
          verificationStatus: partnerProfiles.verificationStatus,
          isPublicListed: partnerProfiles.isPublicListed,
          publicAddress: partnerProfiles.publicAddress,
          publicContact: partnerProfiles.publicContact,
          operatingHours: partnerProfiles.operatingHours,
          latitude: partnerProfiles.latitude,
          longitude: partnerProfiles.longitude,
        })
        .from(partnerProfiles)
        .where(
          and(
            eq(partnerProfiles.verificationStatus, 'approved'),
            eq(partnerProfiles.isPublicListed, true)
          )
        )
        .orderBy(asc(partnerProfiles.cityProvince), asc(partnerProfiles.businessName));

      const safeLocations = rows
        .map((r) => toPublicLocationRecord(r))
        .filter((r): r is NonNullable<typeof r> => r !== null);

      const filtered = filterPublicLocations(safeLocations, query, tier);
      return res.json({
        configured: true,
        tableReady: true,
        items: filtered,
      });
    } catch (err) {
      if (isMissingTableError(err)) {
        return res.json({
          configured: true,
          tableReady: false,
          items: [],
          message: 'The partner_profiles table is not yet available.',
        });
      }
      return res.status(500).json({
        configured: true,
        tableReady: false,
        items: [],
        message: err instanceof Error ? err.message : 'Unable to load public partner directory.',
      });
    }
  });

  // 5c. Published FAQs from Turso
  app.get('/api/faqs', async (_req: Request, res: Response) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.json({
        configured: false,
        tableReady: false,
        items: [],
      });
    }

    try {
      const rows = await db
        .select({
          id: faqs.id,
          category: faqs.category,
          question: faqs.question,
          answer: faqs.answer,
          sortOrder: faqs.sortOrder,
        })
        .from(faqs)
        .where(eq(faqs.isPublished, true))
        .orderBy(asc(faqs.sortOrder), asc(faqs.question));

      return res.json({
        configured: true,
        tableReady: true,
        items: rows,
      });
    } catch (err) {
      if (isMissingTableError(err)) {
        return res.json({
          configured: true,
          tableReady: false,
          items: [],
        });
      }
      return res.status(500).json({
        configured: true,
        tableReady: false,
        items: [],
        message: err instanceof Error ? err.message : 'Unable to load FAQs.',
      });
    }
  });

  // 7. Contact Inquiry Submission
  app.post('/api/contact', async (req: Request, res: Response) => {
    const payload = {
      senderName: String(req.body?.senderName ?? ''),
      senderEmail: String(req.body?.senderEmail ?? ''),
      organization: String(req.body?.organization ?? ''),
      subject: String(req.body?.subject ?? ''),
      message: String(req.body?.message ?? ''),
    };

    const validation = validateContactInquiry(payload);
    if (!validation.valid) {
      return res.status(400).json({
        ok: false,
        message: 'Please review the highlighted fields.',
        errors: validation.errors,
      });
    }

    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.status(503).json({
        ok: false,
        configured: false,
        message:
          'Inquiry validated, but Turso database credentials (TURSO_DATABASE_URL and TURSO_AUTH_TOKEN) are not configured on the server yet.',
      });
    }

    try {
      const id = crypto.randomUUID();
      await db.insert(contactInquiries).values({
        id,
        senderName: payload.senderName.trim(),
        senderEmail: payload.senderEmail.trim().toLowerCase(),
        organization: payload.organization.trim() || null,
        subject: payload.subject.trim(),
        message: payload.message.trim(),
        status: 'new',
      });

      return res.status(201).json({
        ok: true,
        id,
        message: 'Your inquiry has been stored in Turso for PT AINK JAYA SEJAHTERA follow-up.',
      });
    } catch (err) {
      if (isMissingTableError(err)) {
        return res.status(503).json({
          ok: false,
          configured: true,
          tableReady: false,
          message:
            'Turso is connected, but the "contact_inquiries" table has not been migrated yet. Run Drizzle migrations first.',
        });
      }
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to save contact inquiry.',
      });
    }
  });

  // 8. Stage-2 Self-Managed Auth, Member/Partner Portal & Admin Governance APIs
  registerStage2Routes(app);

  // 9. Stage-3 Digital Commerce, Ordering & Fulfillment APIs
  registerStage3Routes(app);

  // 10. Prompt 3 Digital Member Identity, Card QR, Verification & Partner Workflow APIs
  registerPrompt3Routes(app);

  // 11. Prompt 4 Enterprise Catalog, Inventory, Suppliers, Warehouses & Order Operations APIs
  registerPrompt4CatalogRoutes(app);
  registerPrompt4OperationsRoutes(app);

  // 12. Member Saved Wishlist APIs
  registerWishlistRoutes(app);

  // 13. Enterprise Administration & Management Control Center APIs
  registerEnterpriseAdminRoutes(app);

  // 14. Prompt 6 Commission Engine, Direct Referral & Partner Wallet APIs
  registerPrompt6FinanceRoutes(app);

  // 15. Prompt 7 Executive Dashboard, Business Intelligence, Advanced Reporting & Financial Reconciliation
  registerPrompt7BiRoutes(app);

  // 16. Prompt 8 Notification Center, Email/WhatsApp Integration, Activity Monitoring & Cloudinary Media
  registerPrompt8CommRoutes(app, options?.comm);

  // 17. Hybrid Reseller Pricing, Own-Stock Procurement, Dropship & Hybrid Cart Orders
  registerResellerHybridRoutes(app);

  // 18. Reseller Partnership Packages, Payments, Stock Reservations & Single-Account Activation
  registerResellerPackageRoutes(app);

  // 19. DGOINKS Hub Operations, Warehouse, Procurement, Pickup Point, POS & Admin Governance
  registerDgoinksHubRoutes(app);
  registerPosKasirRoutes(app);
  registerDgoinksHubAdminRoutes(app);

  // 20. Unified Account Profile, Kemitraan Saya, Affiliate Reseller 15-Menu, Supplier & Admin 13-Submenu Governance
  registerUnifiedPartnershipRoutes(app);

  // 21. DGOINKS HUB PARTNER Single Package Rp500.000 Settings & Lifecycle
  registerHubPackageRoutes(app);

  // 22. Centralized Super Admin Product & Pricing Management + Active Channel Price/Promo Engine
  registerCentralPricingRoutes(app);

  // 23. PWA Web Push Notification Subscription, Revocation & Dispatch
  registerPwaPushRoutes(app);

  // 24. Super Admin 18-Menu Affiliate Oversight Center & 8-Stage Traceability
  registerAffiliateCenterRoutes(app);

  // 25. Prompt 03 Public Website CMS, Persistent Server Cart, Hubs & Technical SEO
  registerPublicWebsiteRoutes(app);
}
