# DGOINKS Affiliate Reseller — Master Rebuild & System Reorganization Walkthrough

## Ringkasan Implementasi

Penataan ulang penuh modul **Affiliate Reseller Tanpa Stok** di atas arsitektur tunggal DGOINKS (`React + TypeScript + Node.js/Express + Turso/libSQL + Drizzle ORM + RBAC server-side + PWA`), menjaga seluruh data produksi dan modul **DGOINKS HUB** tetap utuh.

### Kebijakan Inti yang Diterapkan
1. **Zero-Stock Affiliate Reseller Policy**:
   - Reseller tidak memiliki gudang, tidak wajib membeli stok awal, tidak mengelola stok, dan tidak mengatur HPP/harga jual/komisi.
   - Endpoint & rute warisan stock-reseller (`reseller_stock_purchase`, `/api/reseller/customers`, `/api/reseller/orders`, `/api/operations/reseller-pricing`, `/api/reseller-packages`) dinonaktifkan penuh dengan `410 Gone` (`DEPRECATED_STOCK_RESELLER`).
2. **Alur Pendaftaran Ketat 4 Gerbang (Rp50.000)**:
   - `SUBMITTED` -> Gerbang 1 (`initial_approve` -> `APPROVED_PENDING_PAYMENT`) -> Gerbang 2 (Pemohon unggah bukti bayar Rp50.000 -> `PAYMENT_PENDING_VERIFICATION`) -> Gerbang 3 (Finance/Admin `verify_payment` -> `PAYMENT_VERIFIED` / `PAID`) -> Gerbang 4 (Super Admin/Admin `activate` -> `ACTIVE` & provisi profil/kode `DGA-...` + link default tanpa membuat `warehouses`).
3. **Mesin Atribusi & Komisi 5% PT AINK JAYA SEJAHTERA**:
   - Mendukung Guest Checkout & Member Checkout serta pemenuhan oleh DGOINKS HUB (`delivery`, `pickup`, maupun `hub_pos`).
   - Komisi 5% dibayar dari PT AINK JAYA SEJAHTERA atas nilai penjualan bersih produk yang memenuhi syarat (`product_order`), tidak memotong margin kotor HUB, menolak self-referral (email/WA/userId), menolak komisi atas biaya pendaftaran Rp50.000, menolak komisi ganda (idempoten), dan melakukan koreksi/rekening balik (`reversal`) otomatis saat pesanan dibatalkan atau diretur.
4. **Affiliate Virtual Office Mobile-First (15 Menu & 5 Tab Bawah)**:
   - Terdiri dari 15 menu terstruktur dengan 14 elemen Beranda, tab bawah (`Beranda`, `Produk`, `Link`, `Komisi`, `Menu`), generator link + QR Code PNG (`/api/affiliate/links/:id/qr`), tombol bagikan WhatsApp, dompet komisi, dan pengajuan pencairan ke rekening bank pribadi.
5. **Pusat Pengawasan Affiliate Super Admin (18 Menu)**:
   - `AdminAffiliateCenterView.tsx` + `/api/enterprise/affiliate-center/*`: Daftar Affiliate, Pendaftaran 4 Gerbang, Pembayaran Rp50.000, Aktivasi, Link Affiliate, Klik & Tracking, Pesanan Referral, Penjualan Affiliate, Komisi Affiliate, Dompet & Saldo, Permintaan Pencairan, Pembayaran Pencairan, Aturan & Tarif Komisi, Audit & Anti-Fraud, Penelusuran 8 Tahap, Kesehatan DB (6 pemeriksaan integritas), Log Aktivitas, dan Rekonsiliasi & Kebijakan.
6. **DGOINKS HUB Tetap Utuh**:
   - Pendaftaran Hub tunggal Rp500.000, pengadaan stok PO/GRN, pickup point PKP/QR, delivery fulfillment, opname, dan POS Hub berjalan 100%.

## Hasil Pengujian & Verifikasi Terbaru
- `src/shared/unifiedPartnership.test.ts` + `src/shared/historicalCommissionReconciliation.test.ts`: **12/12 subtest PASS (0 gagal)**
- `src/server/affiliateMasterRebuild30Scenarios.test.ts` (30 Skenario Master Rebuild): **5/5 grup / 30 skenario PASS (0 gagal)**
- `src/server/affiliateAudit20Scenarios.integration.test.ts` (20 Skenario Audit): **7/7 subtest PASS (0 gagal)**
- `src/server/dgoinksHub.integration.test.ts` (Regresi DGOINKS HUB): **6/6 subtest PASS (0 gagal)**
- `compile_applet` & `lint_applet`: **Lulus tanpa galat**
- Verifikasi browser Playwright (`http://localhost:3000`, `1440x900` & `390x844`):
  - `#home`, `#partnership`, `#login`, dan `/?ref=DGA-DEMO#products` dirender responsif (`scrollWidth: 390 === innerWidth: 390`), zero horizontal overflow, dan 0 galat server `5xx`.
