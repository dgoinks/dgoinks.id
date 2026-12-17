import { Building, CheckCircle2, Clock, HelpCircle, Mail, MapPin, MessageCircle } from 'lucide-react';
import { useState } from 'react';
import {
  validateContactInquiry,
  type AppRoute,
  type ContactInquiryInput,
  type WebsiteSectionContent,
} from '../shared/ecosystem';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { TextAreaField, TextField } from '../components/ui/FormFields';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useLocalizedCopy } from '../utils/languageContext';

interface ContactPageProps {
  dbConfigured: boolean;
  dbConnected: boolean;
  dbMessage?: string;
  contactInfo?: WebsiteSectionContent | null;
  onNavigate: (route: AppRoute) => void;
}

export function ContactPage({
  dbConfigured: _dbConfigured,
  dbConnected: _dbConnected,
  dbMessage: _dbMessage,
  contactInfo,
  onNavigate,
}: ContactPageProps) {
  const { bi } = useLocalizedCopy();
  const [form, setForm] = useState<ContactInquiryInput>({
    senderName: '',
    senderEmail: '',
    organization: '',
    subject: '',
    message: '',
  });
  const [errors, setErrors] = useState<Partial<Record<keyof ContactInquiryInput, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const body = (contactInfo?.body ?? {}) as Record<string, unknown>;
  const supportEmail = typeof body.supportEmail === 'string' ? body.supportEmail.trim() : '';
  const supportWhatsapp =
    typeof body.supportWhatsapp === 'string' ? body.supportWhatsapp.trim() : '';
  const operationalHours =
    typeof body.operationalHours === 'string' ? body.operationalHours.trim() : '';
  const headOfficeAddress =
    typeof body.headOfficeAddress === 'string' ? body.headOfficeAddress.trim() : '';

  const waDigits = supportWhatsapp.replace(/[^0-9]/g, '');
  const normalizedWaHref =
    waDigits.length >= 8
      ? `https://wa.me/${waDigits.startsWith('0') ? `62${waDigits.slice(1)}` : waDigits}`
      : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const validation = validateContactInquiry(form);
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await response.json();

      if (!response.ok) {
        if (data.errors) setErrors(data.errors);
        setFeedback({
          type: 'error',
          message:
            data.message ??
            bi(
              'Tidak dapat menyimpan pesan saat ini. Silakan periksa kembali koneksi Anda.',
              'Unable to record inquiry right now. Please try again shortly.'
            ),
        });
        return;
      }

      setFeedback({
        type: 'success',
        message: data.message ?? bi('Pesan Anda berhasil dikirim.', 'Your message has been sent.'),
      });
      setForm({
        senderName: '',
        senderEmail: '',
        organization: '',
        subject: '',
        message: '',
      });
    } catch {
      setFeedback({
        type: 'error',
        message: bi(
          'Terjadi gangguan jaringan saat mengirim pesan Anda.',
          'Network error occurred while sending your inquiry.'
        ),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-[#F8FAF8] min-h-[75vh] py-10 sm:py-14">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-[#174B3D]">
              {bi('Layanan Pelanggan & Kontak Perusahaan', 'Customer Service & Corporate Contact')}
            </p>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#171A18] sm:text-4xl">
              {contactInfo?.title || bi('Hubungi PT AINK JAYA SEJAHTERA', 'Connect with PT AINK JAYA SEJAHTERA')}
            </h1>
            <p className="mt-3 text-base leading-relaxed text-[#68716B]">
              {contactInfo?.subtitle ||
                bi(
                  'Hubungi kami untuk informasi produk DGOINKS, bantuan pesanan, pengiriman melalui DGOINKS HUB, atau koordinasi kemitraan resmi.',
                  'Reach out for DGOINKS product information, order support, DGOINKS HUB fulfillment, or official partnership inquiries.'
                )}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => onNavigate('faq')}>
            <HelpCircle className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Lihat Bantuan & FAQ', 'Browse Help & FAQ')}</span>
          </Button>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-12">
          {/* Company Information & Admin-Configurable Contact Channels */}
          <div className="lg:col-span-5 space-y-5">
            <Card padding="md">
              <div className="flex items-start gap-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#EAF6E5] text-[#174B3D]">
                  <Building className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="font-display text-base font-bold text-[#171A18]">
                    {bi('Informasi Perusahaan', 'Company Information')}
                  </h2>
                  <p className="text-sm font-semibold text-[#174B3D]">PT AINK JAYA SEJAHTERA</p>
                  <p className="text-xs text-[#68716B]">
                    {bi('Merek Resmi: DGOINKS — Natural Goodness', 'Official Brand: DGOINKS — Natural Goodness')}
                  </p>
                  {headOfficeAddress ? (
                    <p className="flex items-start gap-1.5 pt-1 text-xs leading-relaxed text-[#171A18]">
                      <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#174B3D]" aria-hidden="true" />
                      <span>{headOfficeAddress}</span>
                    </p>
                  ) : null}
                  {operationalHours ? (
                    <p className="flex items-center gap-1.5 text-xs text-[#68716B]">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-[#174B3D]" aria-hidden="true" />
                      <span>{operationalHours}</span>
                    </p>
                  ) : null}
                  {supportEmail ? (
                    <p className="flex items-center gap-1.5 text-xs text-[#174B3D]">
                      <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <a href={`mailto:${supportEmail}`} className="underline">
                        {supportEmail}
                      </a>
                    </p>
                  ) : null}
                </div>
              </div>
            </Card>

            <Card padding="md">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#EAF6E5] text-[#174B3D]">
                    <MessageCircle className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-bold text-[#171A18]">
                      {bi('Layanan WhatsApp Pelanggan', 'WhatsApp Customer Support')}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-[#68716B]">
                      {normalizedWaHref
                        ? bi(
                            `Nomor resmi terhubung: ${supportWhatsapp}`,
                            `Official support desk number: ${supportWhatsapp}`
                          )
                        : bi(
                            'Nomor WhatsApp resmi belum dipublikasikan oleh Admin Perusahaan.',
                            'Official WhatsApp support number has not been published by Company Admin yet.'
                          )}
                    </p>
                  </div>
                </div>
                <StatusBadge
                  tone={normalizedWaHref ? 'success' : 'neutral'}
                  label={normalizedWaHref ? bi('Aktif', 'Active') : bi('Menunggu Admin', 'Pending Admin')}
                />
              </div>
              <div className="mt-4">
                {normalizedWaHref ? (
                  <a
                    href={normalizedWaHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-[12px] bg-[#8FD85B] px-4 py-2 text-sm font-semibold text-[#171A18] hover:bg-[#82CC4E] transition-colors"
                  >
                    <MessageCircle className="h-4 w-4" aria-hidden="true" />
                    <span>{bi('Hubungi via WhatsApp', 'Chat via WhatsApp')}</span>
                  </a>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled
                    aria-label={bi('Nomor WhatsApp resmi menunggu pengaturan admin', 'Official WhatsApp awaits admin configuration')}
                  >
                    <MessageCircle className="h-4 w-4" aria-hidden="true" />
                    <span>{bi('Gunakan Formulir Pesan di Samping', 'Use Inquiry Form')}</span>
                  </Button>
                )}
              </div>
            </Card>
          </div>

          {/* Contact Form */}
          <div className="lg:col-span-7">
            <Card padding="lg">
              <div className="flex items-center gap-3 border-b border-[#E7EBE8] pb-4">
                <div className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[#EAF6E5] text-[#174B3D]">
                  <Mail className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-display text-xl font-bold text-[#171A18]">
                    {bi('Kirim Pesan atau Pertanyaan', 'Send an Inquiry')}
                  </h2>
                  <p className="text-xs text-[#68716B]">
                    {bi(
                      'Pesan divalidasi dan disimpan aman di sistem resmi PT AINK JAYA SEJAHTERA.',
                      'Messages are validated and recorded securely by PT AINK JAYA SEJAHTERA.'
                    )}
                  </p>
                </div>
              </div>

              <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    id="contact-name"
                    label={bi('Nama Anda', 'Your Name')}
                    placeholder={bi('Nama lengkap', 'Full name')}
                    value={form.senderName}
                    onChange={(e) => setForm({ ...form, senderName: e.target.value })}
                    error={errors.senderName}
                  />
                  <TextField
                    id="contact-email"
                    type="email"
                    label={bi('Alamat Email', 'Email Address')}
                    placeholder="anda@domain.com"
                    value={form.senderEmail}
                    onChange={(e) => setForm({ ...form, senderEmail: e.target.value })}
                    error={errors.senderEmail}
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    id="contact-organization"
                    label={bi('Instansi / Usaha (Opsional)', 'Organization (Optional)')}
                    placeholder={bi('Perusahaan, hub, atau toko', 'Company, hub, or store')}
                    value={form.organization}
                    onChange={(e) => setForm({ ...form, organization: e.target.value })}
                  />
                  <TextField
                    id="contact-subject"
                    label={bi('Subjek Pesan', 'Subject')}
                    placeholder={bi('Contoh: Pertanyaan pesanan atau produk', 'e.g. Order or product inquiry')}
                    value={form.subject}
                    onChange={(e) => setForm({ ...form, subject: e.target.value })}
                    error={errors.subject}
                  />
                </div>

                <TextAreaField
                  id="contact-message"
                  label={bi('Isi Pesan', 'Message')}
                  rows={5}
                  placeholder={bi('Tuliskan hal yang dapat dibantu oleh tim kami...', 'Share how our team can assist you...')}
                  value={form.message}
                  onChange={(e) => setForm({ ...form, message: e.target.value })}
                  error={errors.message}
                />

                {feedback ? (
                  <div
                    role="status"
                    className={`rounded-[12px] border px-4 py-3 text-sm ${
                      feedback.type === 'success'
                        ? 'border-[#8FD85B]/60 bg-[#EAF6E5] text-[#174B3D]'
                        : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{feedback.message}</span>
                    </div>
                  </div>
                ) : null}

                <div className="pt-2">
                  <Button type="submit" variant="primary" size="lg" disabled={submitting}>
                    {submitting
                      ? bi('Mengirim Pesan...', 'Sending Message...')
                      : bi('Kirim Pesan', 'Send Inquiry')}
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
