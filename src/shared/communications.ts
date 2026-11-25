import crypto from 'node:crypto';

export const NOTIFICATION_CHANNELS = ['in_app', 'email', 'whatsapp'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_PRIORITIES = ['low', 'normal', 'high', 'critical'] as const;
export type NotificationPriority = (typeof NOTIFICATION_PRIORITIES)[number];

export const DELIVERY_STATUSES = [
  'QUEUED',
  'PROCESSING',
  'SENT',
  'DELIVERED',
  'READ',
  'FAILED',
  'CANCELLED',
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const INTEGRATION_STATUSES = ['NOT_CONFIGURED', 'CONFIGURED', 'FAILED'] as const;
export type IntegrationStatus = (typeof INTEGRATION_STATUSES)[number];

export const TEMPLATE_APPROVAL_STATUSES = [
  'APPROVED',
  'PENDING_APPROVAL',
  'NOT_CONFIGURED',
  'DRAFT',
] as const;
export type TemplateApprovalStatus = (typeof TEMPLATE_APPROVAL_STATUSES)[number];

export const NOTIFICATION_CATEGORIES = [
  'transactional',
  'order',
  'payment',
  'partner',
  'inventory',
  'commission',
  'wallet',
  'settlement',
  'finance',
  'security',
  'system',
  'marketing',
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export interface NotificationPreferenceState {
  inAppEnabled: boolean;
  emailEnabled: boolean;
  whatsappEnabled: boolean;
  transactionalEnabled: boolean;
  securityEnabled: boolean;
  marketingEnabled: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferenceState = {
  inAppEnabled: true,
  emailEnabled: true,
  whatsappEnabled: false, // Explicit opt-in required for WhatsApp
  transactionalEnabled: true,
  securityEnabled: true,
  marketingEnabled: false, // Explicit opt-in required for marketing
};

export interface ConsentSnapshot {
  channel: 'email' | 'whatsapp';
  consentType: 'transactional' | 'marketing';
  status: 'opted_in' | 'opted_out';
}

export interface ChannelEligibilityResult {
  allowed: boolean;
  reason: string;
}

/**
 * Evaluates whether a notification may be delivered through a specific channel
 * respecting user preferences, explicit consent opt-in/opt-out, and strict
 * separation between transactional/security vs marketing messages.
 */
export function evaluateChannelEligibility(params: {
  channel: NotificationChannel;
  messageGroup: 'transactional' | 'security' | 'operational' | 'marketing';
  preferences: NotificationPreferenceState;
  whatsappOptInConsent?: boolean;
  marketingEmailOptInConsent?: boolean;
  recipientAddress?: string | null;
}): ChannelEligibilityResult {
  const {
    channel,
    messageGroup,
    preferences,
    whatsappOptInConsent = false,
    marketingEmailOptInConsent = false,
    recipientAddress,
  } = params;

  // Security alerts cannot be silently disabled for in_app, and email security alerts honor email channel unless explicitly blocked
  if (channel === 'in_app') {
    if (messageGroup === 'security') {
      return { allowed: true, reason: 'Mandatory in-app security notification.' };
    }
    if (!preferences.inAppEnabled) {
      return { allowed: false, reason: 'In-app notifications disabled by user.' };
    }
    if (messageGroup === 'marketing' && !preferences.marketingEnabled) {
      return { allowed: false, reason: 'Marketing notifications disabled by user preference.' };
    }
    return { allowed: true, reason: 'Eligible for in-app delivery.' };
  }

  if (channel === 'email') {
    if (!recipientAddress || !recipientAddress.includes('@')) {
      return { allowed: false, reason: 'Recipient email address unavailable.' };
    }
    if (messageGroup === 'security') {
      return { allowed: true, reason: 'Security alerts prioritized over optional email toggles.' };
    }
    if (!preferences.emailEnabled) {
      return { allowed: false, reason: 'Email channel disabled by user preference.' };
    }
    if (messageGroup === 'marketing') {
      if (!preferences.marketingEnabled || !marketingEmailOptInConsent) {
        return { allowed: false, reason: 'Marketing email requires explicit opt-in consent.' };
      }
      return { allowed: true, reason: 'Marketing email opt-in verified.' };
    }
    if (!preferences.transactionalEnabled && messageGroup === 'transactional') {
      return { allowed: false, reason: 'Transactional notifications disabled by user preference.' };
    }
    return { allowed: true, reason: 'Eligible for email delivery.' };
  }

  // WhatsApp strictly enforces opt-in consent and user preference toggle
  if (channel === 'whatsapp') {
    if (!recipientAddress || recipientAddress.replace(/\D/g, '').length < 8) {
      return { allowed: false, reason: 'Valid recipient WhatsApp phone number unavailable.' };
    }
    if (!preferences.whatsappEnabled) {
      return { allowed: false, reason: 'WhatsApp notifications disabled in user preferences.' };
    }
    if (!whatsappOptInConsent) {
      return { allowed: false, reason: 'WhatsApp Business requires explicit opt-in consent.' };
    }
    if (messageGroup === 'marketing' && !preferences.marketingEnabled) {
      return { allowed: false, reason: 'Marketing messages opted out by user.' };
    }
    return { allowed: true, reason: 'WhatsApp opt-in consent verified.' };
  }

  return { allowed: false, reason: 'Unsupported notification channel.' };
}

export function normalizeE164IndonesianPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 16) return null;
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  if (digits.startsWith('8')) {
    return `62${digits}`;
  }
  return digits;
}

export function maskPhoneForDisplay(raw: string | null | undefined): string {
  if (!raw) return '-';
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 6) return '***';
  return `${digits.slice(0, 4)}****${digits.slice(-3)}`;
}

export function maskEmailForDisplay(raw: string | null | undefined): string {
  if (!raw || !raw.includes('@')) return '-';
  const [local, domain] = raw.split('@');
  const safeLocal = local.length <= 2 ? `${local[0] ?? '*'}*` : `${local.slice(0, 2)}***`;
  return `${safeLocal}@${domain}`;
}

export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderTemplatePlaceholders(
  template: string,
  variables: Record<string, string | number | null | undefined>,
  escapeForHtml = false
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key: string) => {
    const val = variables[key] ?? '';
    return escapeForHtml ? escapeHtml(val) : String(val);
  });
}

export function wrapDgoinksEmailHtml(params: {
  title: string;
  preheader: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
}): string {
  const safeTitle = escapeHtml(params.title);
  const safePreheader = escapeHtml(params.preheader);
  const ctaBlock =
    params.ctaLabel && params.ctaUrl
      ? `<p style="margin:24px 0 8px 0;"><a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;background-color:#174B3D;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;">${escapeHtml(params.ctaLabel)}</a></p>`
      : '';

  return `<!doctype html>
<html lang="id">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>${safeTitle}</title></head>
<body style="margin:0;padding:0;background-color:#F8FAF8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#171A18;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${safePreheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F8FAF8;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#FFFFFF;border:1px solid #E7EBE8;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background-color:#174B3D;padding:20px 24px;border-bottom:3px solid #8FD85B;">
              <p style="margin:0;font-size:20px;font-weight:800;letter-spacing:-0.02em;color:#FFFFFF;">DGOINKS</p>
              <p style="margin:4px 0 0 0;font-size:12px;color:#EAF6E5;">Natural Goodness · PT AINK JAYA SEJAHTERA</p>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 24px;">
              <h1 style="margin:0 0 12px 0;font-size:18px;line-height:1.35;color:#171A18;">${safeTitle}</h1>
              <div style="font-size:14px;line-height:1.6;color:#171A18;">${params.bodyHtml}</div>
              ${ctaBlock}
            </td>
          </tr>
          <tr>
            <td style="background-color:#F1F3F2;padding:16px 24px;border-top:1px solid #E7EBE8;font-size:12px;color:#68716B;line-height:1.5;">
              Email resmi sistem DGOINKS (PT AINK JAYA SEJAHTERA). Anda dapat mengatur preferensi komunikasi di Portal Member Anda.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export interface SeedTemplateSpec {
  templateKey: string;
  channel: 'email' | 'whatsapp';
  category: 'transactional' | 'security' | 'operational' | 'marketing';
  name: string;
  subject: string | null;
  bodyText: string;
  bodyHtml: string | null;
  providerTemplateName: string | null;
  variables: string[];
}

export const EMAIL_TEMPLATE_SPECS: SeedTemplateSpec[] = [
  {
    templateKey: 'welcome_member',
    channel: 'email',
    category: 'transactional',
    name: 'Welcome Email',
    subject: 'Selamat Datang di Ekosistem Resmi DGOINKS ({{memberId}})',
    bodyText:
      'Halo {{fullName}}, akun member DGOINKS Anda ({{memberId}}) telah aktif di PT AINK JAYA SEJAHTERA. Gunakan portal resmi untuk katalog produk alami dan pelacakan pesanan.',
    bodyHtml: wrapDgoinksEmailHtml({
      title: 'Selamat Datang di DGOINKS ({{memberId}})',
      preheader: 'Akun resmi DGOINKS Anda telah terdaftar.',
      bodyHtml:
        '<p>Halo <strong>{{fullName}}</strong>,</p><p>Terima kasih telah bergabung dengan ekosistem resmi <strong>DGOINKS — Natural Goodness</strong> (PT AINK JAYA SEJAHTERA).</p><p><strong>Member ID Anda:</strong> {{memberId}}</p><p>Anda sekarang dapat mengakses katalog resmi, melakukan pemesanan, dan mengelola profil melalui Portal Member.</p>',
      ctaLabel: 'Buka Portal Member',
      ctaUrl: '{{portalUrl}}',
    }),
    providerTemplateName: null,
    variables: ['fullName', 'memberId', 'portalUrl'],
  },
  {
    templateKey: 'account_verification',
    channel: 'email',
    category: 'security',
    name: 'Account Verification',
    subject: 'Verifikasi Akun DGOINKS Anda ({{memberId}})',
    bodyText:
      'Halo {{fullName}}, silakan verifikasi alamat email akun DGOINKS ({{memberId}}) menggunakan kode/tautan resmi: {{verificationUrl}}',
    bodyHtml: wrapDgoinksEmailHtml({
      title: 'Verifikasi Email Akun DGOINKS',
      preheader: 'Konfirmasi kepemilikan email akun DGOINKS Anda.',
      bodyHtml:
        '<p>Halo <strong>{{fullName}}</strong>,</p><p>Silakan konfirmasi alamat email untuk akun <strong>{{memberId}}</strong> agar fitur keamanan dan pemberitahuan transaksi berjalan penuh.</p><p>Kode verifikasi: <code>{{verificationToken}}</code></p>',
      ctaLabel: 'Verifikasi Akun',
      ctaUrl: '{{verificationUrl}}',
    }),
    providerTemplateName: null,
    variables: ['fullName', 'memberId', 'verificationToken', 'verificationUrl'],
  },
  {
    templateKey: 'password_reset',
    channel: 'email',
    category: 'security',
    name: 'Password Reset',
    subject: 'Permintaan Reset Kata Sandi Akun DGOINKS',
    bodyText:
      'Halo {{fullName}}, ada permintaan reset kata sandi untuk akun {{memberId}}. Token sekali pakai berlaku {{ttlMinutes}} menit: {{resetUrl}}. Abaikan jika bukan Anda.',
    bodyHtml: wrapDgoinksEmailHtml({
      title: 'Reset Kata Sandi DGOINKS',
      preheader: 'Tautan reset kata sandi sekali pakai.',
      bodyHtml:
        '<p>Halo <strong>{{fullName}}</strong>,</p><p>Kami menerima permintaan pengaturan ulang kata sandi untuk akun <strong>{{memberId}}</strong>. Tautan ini hanya berlaku <strong>{{ttlMinutes}} menit</strong> dan dapat digunakan satu kali.</p><p>Jika Anda tidak meminta ini, segera amankan akun Anda.</p>',
      ctaLabel: 'Atur Ulang Kata Sandi',
      ctaUrl: '{{resetUrl}}',
    }),
    providerTemplateName: null,
    variables: ['fullName', 'memberId', 'resetUrl', 'ttlMinutes'],
  },
  {
    templateKey: 'order_confirmation',
    channel: 'email',
    category: 'transactional',
    name: 'Order Confirmation',
    subject: 'Konfirmasi Pesanan DGOINKS {{orderNumber}}',
    bodyText:
      'Halo {{buyerName}}, pesanan Anda {{orderNumber}} senilai {{totalAmountFormatted}} berhasil tercatat dengan status {{orderStatus}}.',
    bodyHtml: wrapDgoinksEmailHtml({
      title: 'Pesanan {{orderNumber}} Tercatat',
      preheader: 'Pesanan Anda sedang menunggu tindak lanjut pembayaran/verifikasi.',
      bodyHtml:
        '<p>Halo <strong>{{buyerName}}</strong>,</p><p>Pesanan resmi Anda telah masuk ke sistem kami.</p><ul><li><strong>No. Pesanan:</strong> {{orderNumber}}</li><li><strong>Total Tagihan:</strong> {{totalAmountFormatted}}</li><li><strong>Unit Pemenuhan:</strong> {{fulfillmentLabel}}</li><li><strong>Status:</strong> {{orderStatus}}</li></ul>',
      ctaLabel: 'Lacak Pesanan',
      ctaUrl: '{{trackUrl}}',
    }),
    providerTemplateName: null,
    variables: ['buyerName', 'orderNumber', 'totalAmountFormatted', 'fulfillmentLabel', 'orderStatus', 'trackUrl'],
  },
  {
    templateKey: 'payment_confirmation',
    channel: 'email',
    category: 'transactional',
    name: 'Payment Confirmation',
    subject: 'Pembayaran Terverifikasi untuk Pesanan {{orderNumber}}',
    bodyText:
      'Halo {{buyerName}}, pembayaran untuk pesanan {{orderNumber}} sebesar {{amountFormatted}} telah terverifikasi oleh tim keuangan DGOINKS.',
    bodyHtml: wrapDgoinksEmailHtml({
      title: 'Pembayaran Terverifikasi ({{orderNumber}})',
      preheader: 'Pembayaran pesanan Anda telah dikonfirmasi.',
      bodyHtml:
        '<p>Halo <strong>{{buyerName}}</strong>,</p><p>Pembayaran Anda untuk pesanan <strong>{{orderNumber}}</strong> sebesar <strong>{{amountFormatted}}</strong> telah resmi diverifikasi.</p><p>Referensi pembayaran: <code>{{paymentReference}}</code></p>',
      ctaLabel: 'Lihat Invoice',
      ctaUrl: '{{trackUrl}}',
    }),
    providerTemplateName: null,
    variables: ['buyerName', 'orderNumber', 'amountFormatted', 'paymentReference', 'trackUrl'],
  },
  {
    templateKey: 'order_status_update',
    channel: 'email',
    category: 'transactional',
    name: 'Order Status Update',
    subject: 'Pembaruan Status Pesanan {{orderNumber}}: {{orderStatus}}',
    bodyText:
      'Halo {{buyerName}}, status pesanan {{orderNumber}} Anda kini: {{orderStatus}}. {{extraNote}}',
    bodyHtml: wrapDgoinksEmailHtml({
      title: 'Pembaruan Pesanan {{orderNumber}}',
      preheader: 'Status pesanan Anda diperbarui menjadi {{orderStatus}}.',
      bodyHtml:
        '<p>Halo <strong>{{buyerName}}</strong>,</p><p>Pesanan Anda <strong>{{orderNumber}}</strong> telah diperbarui ke status: <strong>{{orderStatus}}</strong>.</p><p>{{extraNote}}</p>',
      ctaLabel: 'Lihat Detail Pesanan',
      ctaUrl: '{{trackUrl}}',
    }),
    providerTemplateName: null,
    variables: ['buyerName', 'orderNumber', 'orderStatus', 'extraNote', 'trackUrl'],
  },
  {
    templateKey: 'partner_application_status',
    channel: 'email',
    category: 'operational',
    name: 'Partner Application Status',
    subject: 'Status Pengajuan Kemitraan DGOINKS: {{reviewStatus}}',
    bodyText:
      'Halo {{applicantName}}, pengajuan kemitraan {{companyName}} ({{tierLabel}}) saat ini berstatus: {{reviewStatus}}. Catatan: {{reviewNotes}}',
    bodyHtml: wrapDgoinksEmailHtml({
      title: 'Pembaruan Pengajuan Kemitraan DGOINKS',
      preheader: 'Status kemitraan {{companyName}}: {{reviewStatus}}.',
      bodyHtml:
        '<p>Halo <strong>{{applicantName}}</strong>,</p><p>Pengajuan kemitraan atas nama <strong>{{companyName}}</strong> (Kategori: <strong>{{tierLabel}}</strong>) memiliki pembaruan status: <strong>{{reviewStatus}}</strong>.</p><p>Catatan peninjauan: {{reviewNotes}}</p>',
      ctaLabel: 'Lihat Portal Mitra',
      ctaUrl: '{{portalUrl}}',
    }),
    providerTemplateName: null,
    variables: ['applicantName', 'companyName', 'tierLabel', 'reviewStatus', 'reviewNotes', 'portalUrl'],
  },
  {
    templateKey: 'commission_status',
    channel: 'email',
    category: 'operational',
    name: 'Commission Status',
    subject: 'Status Komisi Mitra DGOINKS ({{commissionNumber}}): {{status}}',
    bodyText:
      'Halo {{partnerName}}, catatan komisi {{commissionNumber}} senilai {{amountFormatted}} berstatus {{status}}.',
    bodyHtml: wrapDgoinksEmailHtml({
      title: 'Pembaruan Komisi {{commissionNumber}}',
      preheader: 'Status komisi Anda: {{status}}.',
      bodyHtml:
        '<p>Halo <strong>{{partnerName}}</strong>,</p><p>Catatan komisi langsung terverifikasi <strong>{{commissionNumber}}</strong> senilai <strong>{{amountFormatted}}</strong> saat ini berstatus: <strong>{{status}}</strong>.</p><p>{{notes}}</p>',
      ctaLabel: 'Buka Dompet & Komisi',
      ctaUrl: '{{portalUrl}}',
    }),
    providerTemplateName: null,
    variables: ['partnerName', 'commissionNumber', 'amountFormatted', 'status', 'notes', 'portalUrl'],
  },
  {
    templateKey: 'settlement_status',
    channel: 'email',
    category: 'operational',
    name: 'Settlement Status',
    subject: 'Status Settlement Mitra {{batchNumber}}: {{status}}',
    bodyText:
      'Halo {{partnerName}}, batch settlement {{batchNumber}} senilai {{amountFormatted}} telah diperbarui ke status {{status}}.',
    bodyHtml: wrapDgoinksEmailHtml({
      title: 'Pembaruan Settlement {{batchNumber}}',
      preheader: 'Batch settlement {{batchNumber}} berstatus {{status}}.',
      bodyHtml:
        '<p>Halo <strong>{{partnerName}}</strong>,</p><p>Permintaan settlement <strong>{{batchNumber}}</strong> senilai <strong>{{amountFormatted}}</strong> telah diperbarui menjadi: <strong>{{status}}</strong>.</p><p>{{notes}}</p>',
      ctaLabel: 'Periksa Riwayat Settlement',
      ctaUrl: '{{portalUrl}}',
    }),
    providerTemplateName: null,
    variables: ['partnerName', 'batchNumber', 'amountFormatted', 'status', 'notes', 'portalUrl'],
  },
  {
    templateKey: 'security_alert',
    channel: 'email',
    category: 'security',
    name: 'Security Alert',
    subject: 'Peringatan Keamanan Akun DGOINKS ({{memberId}})',
    bodyText:
      'Halo {{fullName}}, terdeteksi aktivitas keamanan pada akun {{memberId}}: {{eventSummary}} pada {{timestamp}}.',
    bodyHtml: wrapDgoinksEmailHtml({
      title: 'Peringatan Keamanan Akun DGOINKS',
      preheader: 'Terdeteksi perubahan atau aktivitas keamanan akun Anda.',
      bodyHtml:
        '<p>Halo <strong>{{fullName}}</strong>,</p><p>Sistem keamanan kami mencatat aktivitas penting pada akun <strong>{{memberId}}</strong>:</p><p><strong>{{eventSummary}}</strong></p><p>Waktu: {{timestamp}}</p><p>Jika Anda tidak mengenali aktivitas ini, segera ganti kata sandi Anda dan hubungi administrator PT AINK JAYA SEJAHTERA.</p>',
      ctaLabel: 'Periksa Keamanan Akun',
      ctaUrl: '{{portalUrl}}',
    }),
    providerTemplateName: null,
    variables: ['fullName', 'memberId', 'eventSummary', 'timestamp', 'portalUrl'],
  },
];

export const WHATSAPP_TEMPLATE_SPECS: SeedTemplateSpec[] = [
  {
    templateKey: 'wa_order_created',
    channel: 'whatsapp',
    category: 'transactional',
    name: 'Pesanan Dibuat',
    subject: null,
    providerTemplateName: 'dgoinks_order_created',
    bodyText:
      'Halo {{buyerName}}, pesanan DGOINKS *{{orderNumber}}* total *{{totalAmountFormatted}}* telah tercatat ({{orderStatus}}). Lacak pesanan Anda melalui Portal DGOINKS.',
    bodyHtml: null,
    variables: ['buyerName', 'orderNumber', 'totalAmountFormatted', 'orderStatus'],
  },
  {
    templateKey: 'wa_payment_verified',
    channel: 'whatsapp',
    category: 'transactional',
    name: 'Pembayaran Diverifikasi',
    subject: null,
    providerTemplateName: 'dgoinks_payment_verified',
    bodyText:
      'Halo {{buyerName}}, pembayaran pesanan DGOINKS *{{orderNumber}}* senilai *{{amountFormatted}}* telah terverifikasi. Tim kami segera memproses pesanan Anda.',
    bodyHtml: null,
    variables: ['buyerName', 'orderNumber', 'amountFormatted'],
  },
  {
    templateKey: 'wa_order_shipped',
    channel: 'whatsapp',
    category: 'transactional',
    name: 'Pesanan Dikirim',
    subject: null,
    providerTemplateName: 'dgoinks_order_shipped',
    bodyText:
      'Halo {{buyerName}}, pesanan *{{orderNumber}}* sedang dikirim melalui {{courierName}} (Resi: {{trackingNumber}}).',
    bodyHtml: null,
    variables: ['buyerName', 'orderNumber', 'courierName', 'trackingNumber'],
  },
  {
    templateKey: 'wa_order_completed',
    channel: 'whatsapp',
    category: 'transactional',
    name: 'Pesanan Selesai',
    subject: null,
    providerTemplateName: 'dgoinks_order_completed',
    bodyText:
      'Halo {{buyerName}}, pesanan DGOINKS *{{orderNumber}}* telah selesai. Terima kasih telah mempercayai PT AINK JAYA SEJAHTERA.',
    bodyHtml: null,
    variables: ['buyerName', 'orderNumber'],
  },
  {
    templateKey: 'wa_partner_app_status',
    channel: 'whatsapp',
    category: 'operational',
    name: 'Status Pengajuan Mitra',
    subject: null,
    providerTemplateName: 'dgoinks_partner_application_status',
    bodyText:
      'Halo {{applicantName}}, status pengajuan kemitraan *{{companyName}}* ({{tierLabel}}) kini: *{{reviewStatus}}*. Catatan: {{reviewNotes}}',
    bodyHtml: null,
    variables: ['applicantName', 'companyName', 'tierLabel', 'reviewStatus', 'reviewNotes'],
  },
  {
    templateKey: 'wa_commission_recorded',
    channel: 'whatsapp',
    category: 'operational',
    name: 'Komisi Tercatat / Disetujui',
    subject: null,
    providerTemplateName: 'dgoinks_commission_update',
    bodyText:
      'Halo {{partnerName}}, komisi *{{commissionNumber}}* senilai *{{amountFormatted}}* kini berstatus *{{status}}*.',
    bodyHtml: null,
    variables: ['partnerName', 'commissionNumber', 'amountFormatted', 'status'],
  },
  {
    templateKey: 'wa_settlement_status',
    channel: 'whatsapp',
    category: 'operational',
    name: 'Status Settlement',
    subject: null,
    providerTemplateName: 'dgoinks_settlement_update',
    bodyText:
      'Halo {{partnerName}}, settlement *{{batchNumber}}* senilai *{{amountFormatted}}* diperbarui ke status *{{status}}*.',
    bodyHtml: null,
    variables: ['partnerName', 'batchNumber', 'amountFormatted', 'status'],
  },
  {
    templateKey: 'wa_security_alert',
    channel: 'whatsapp',
    category: 'security',
    name: 'Peringatan Keamanan',
    subject: null,
    providerTemplateName: 'dgoinks_security_alert',
    bodyText:
      '[KEAMANAN DGOINKS] Akun {{memberId}}: {{eventSummary}} ({{timestamp}}). Jika bukan Anda, segera ganti kata sandi di Portal.',
    bodyHtml: null,
    variables: ['memberId', 'eventSummary', 'timestamp'],
  },
];

const SENSITIVE_KEY_PATTERN =
  /password|passphrase|secret|token|apikey|api_key|authorization|cookie|credential|privatekey|private_key|smtp_pass/i;

/**
 * Strips any secrets, passwords, auth tokens, or credential fields before storing
 * metadata into `activity_logs` or `audit_logs`.
 */
export function sanitizeActivityMetadata(
  input: unknown,
  depth = 0
): Record<string, unknown> | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return null;
  }
  if (depth > 3) return { truncated: true };

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = '[REDACTED]';
      continue;
    }
    if (val === null || val === undefined) {
      out[key] = null;
    } else if (typeof val === 'string') {
      out[key] = val.length > 300 ? `${val.slice(0, 297)}...` : val;
    } else if (typeof val === 'number' || typeof val === 'boolean') {
      out[key] = val;
    } else if (Array.isArray(val)) {
      out[key] = val.slice(0, 20).map((item) =>
        typeof item === 'object' && item !== null ? sanitizeActivityMetadata(item, depth + 1) : item
      );
    } else if (typeof val === 'object') {
      out[key] = sanitizeActivityMetadata(val, depth + 1);
    }
  }
  return out;
}

/**
 * Computes privacy-safe truncated/hashed representation of an IP address
 * (preserves network prefix for anomaly tracking without storing unnecessary raw detail).
 */
export function normalizePrivacySafeIp(rawIp: string | null | undefined): string | null {
  if (!rawIp) return null;
  const clean = rawIp.trim();
  if (!clean) return null;
  // IPv4: mask last octet
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) {
    const parts = clean.split('.');
    return `${parts[0]}.${parts[1]}.${parts[2]}.0`;
  }
  // IPv6 or other: keep prefix up to first 4 blocks
  if (clean.includes(':')) {
    const blocks = clean.split(':').slice(0, 4).join(':');
    return `${blocks}::`;
  }
  return clean.slice(0, 32);
}

/**
 * Verifies Meta WhatsApp Cloud API `X-Hub-Signature-256` HMAC-SHA256 header
 * using constant-time comparison.
 */
export function verifyMetaWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  appSecret: string | undefined
): boolean {
  if (!appSecret || !signatureHeader) return false;
  const match = signatureHeader.trim().match(/^sha256=([0-9a-fA-F]{64})$/);
  if (!match) return false;
  const expectedHex = crypto
    .createHmac('sha256', appSecret)
    .update(typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody)
    .digest('hex');
  try {
    return crypto.timingSafeEqual(
      Buffer.from(match[1].toLowerCase(), 'hex'),
      Buffer.from(expectedHex.toLowerCase(), 'hex')
    );
  } catch {
    return false;
  }
}

/**
 * Validates that a webhook timestamp is within an acceptable replay window (default 5 minutes).
 */
export function isWithinReplayWindow(
  unixTimestampSeconds: number | null | undefined,
  nowMs: number = Date.now(),
  maxSkewSeconds = 300
): boolean {
  if (!unixTimestampSeconds || !Number.isFinite(unixTimestampSeconds)) return false;
  const diffSeconds = Math.abs(nowMs / 1000 - unixTimestampSeconds);
  return diffSeconds <= maxSkewSeconds;
}

export function computeNextRetryTimestamp(
  attemptNumber: number,
  nowMs: number = Date.now()
): string {
  // Exponential backoff: 60s, 300s (5m), 900s (15m), capped at 1h
  const seconds = Math.min(3600, 60 * Math.pow(3, Math.max(0, attemptNumber - 1)));
  return new Date(nowMs + seconds * 1000).toISOString();
}

export function shouldRetryDelivery(attemptCount: number, maxRetries: number): boolean {
  return attemptCount < Math.max(0, maxRetries);
}

export interface DetectedMediaSignature {
  resourceType: 'image' | 'video' | 'raw';
  ext: string;
  mime: string;
}

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_DOCUMENT_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_VIDEO_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

/**
 * Magic-byte detector for uploaded images, videos, and PDF documents.
 * Rejects spoofed file extensions or unsupported executable payloads.
 */
export function detectMediaUploadSignature(
  buffer: Buffer,
  declaredMime?: string | null
): DetectedMediaSignature | null {
  if (!buffer || buffer.length < 12) return null;

  // PNG
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { resourceType: 'image', ext: 'png', mime: 'image/png' };
  }
  // JPEG
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { resourceType: 'image', ext: 'jpg', mime: 'image/jpeg' };
  }
  // GIF
  const ascii4 = buffer.subarray(0, 4).toString('ascii');
  if (ascii4 === 'GIF8') {
    return { resourceType: 'image', ext: 'gif', mime: 'image/gif' };
  }
  // WEBP (RIFF....WEBP)
  if (ascii4 === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { resourceType: 'image', ext: 'webp', mime: 'image/webp' };
  }
  // PDF (%PDF-)
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { resourceType: 'raw', ext: 'pdf', mime: 'application/pdf' };
  }
  // MP4 / MOV (....ftyp)
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii').trim();
    if (brand === 'qt') {
      return { resourceType: 'video', ext: 'mov', mime: 'video/quicktime' };
    }
    return { resourceType: 'video', ext: 'mp4', mime: 'video/mp4' };
  }
  // WEBM / MKV EBML header (1A 45 DF A3)
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return { resourceType: 'video', ext: 'webm', mime: 'video/webm' };
  }
  // Plain UTF-8 CSV/TXT only if explicitly declared as text/csv or text/plain and contains no null bytes
  if (
    (declaredMime === 'text/csv' || declaredMime === 'text/plain') &&
    !buffer.includes(0x00)
  ) {
    return {
      resourceType: 'raw',
      ext: declaredMime === 'text/csv' ? 'csv' : 'txt',
      mime: declaredMime,
    };
  }

  return null;
}

export function buildMediaUploadValidationError(detected: DetectedMediaSignature, bytes: number): string | null {
  if (detected.resourceType === 'image' && bytes > MAX_IMAGE_UPLOAD_BYTES) {
    return 'File gambar maksimal 5 MB.';
  }
  if (detected.resourceType === 'raw' && bytes > MAX_DOCUMENT_UPLOAD_BYTES) {
    return 'File dokumen maksimal 10 MB.';
  }
  if (detected.resourceType === 'video' && bytes > MAX_VIDEO_UPLOAD_BYTES) {
    return 'File video maksimal 25 MB.';
  }
  return null;
}

export function formatDeliveryStatusLabel(status: string, language: 'id' | 'en' = 'id'): string {
  const s = status.toUpperCase();
  const labels: Record<string, { id: string; en: string }> = {
    QUEUED: { id: 'Dalam Antrean', en: 'Queued' },
    PROCESSING: { id: 'Diproses', en: 'Processing' },
    SENT: { id: 'Terkirim ke Provider', en: 'Sent to Provider' },
    DELIVERED: { id: 'Terkirim', en: 'Delivered' },
    READ: { id: 'Dibaca', en: 'Read' },
    FAILED: { id: 'Gagal', en: 'Failed' },
    CANCELLED: { id: 'Dibatalkan', en: 'Cancelled' },
  };
  return labels[s]?.[language] ?? status;
}

export function formatNotificationCategoryLabel(category: string, language: 'id' | 'en' = 'id'): string {
  const c = category.toLowerCase();
  const labels: Record<string, { id: string; en: string }> = {
    transactional: { id: 'Transaksional', en: 'Transactional' },
    order: { id: 'Pesanan', en: 'Orders' },
    payment: { id: 'Pembayaran', en: 'Payments' },
    partner: { id: 'Kemitraan', en: 'Partnership' },
    inventory: { id: 'Stok & Gudang', en: 'Inventory & Stock' },
    commission: { id: 'Komisi', en: 'Commissions' },
    wallet: { id: 'Dompet Mitra', en: 'Partner Wallet' },
    settlement: { id: 'Settlement', en: 'Settlements' },
    finance: { id: 'Keuangan & Rekonsiliasi', en: 'Finance & Reconciliation' },
    security: { id: 'Keamanan', en: 'Security' },
    system: { id: 'Sistem', en: 'System' },
    marketing: { id: 'Promosi', en: 'Marketing' },
  };
  return labels[c]?.[language] ?? category;
}
