import { Building, CheckCircle2, HelpCircle, Mail, MessageCircle, Share2 } from 'lucide-react';
import { useState } from 'react';
import {
  validateContactInquiry,
  type AppRoute,
  type ContactInquiryInput,
} from '../shared/ecosystem';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { TextAreaField, TextField } from '../components/ui/FormFields';
import { DatabaseStatusBanner } from '../components/ui/StateViews';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useLocalizedCopy } from '../utils/languageContext';

interface ContactPageProps {
  dbConfigured: boolean;
  dbConnected: boolean;
  dbMessage?: string;
  onNavigate: (route: AppRoute) => void;
}

export function ContactPage({
  dbConfigured,
  dbConnected,
  dbMessage,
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
              'Tidak dapat menyimpan pesan saat ini. Silakan periksa kembali koneksi server.',
              'Unable to record inquiry. Please verify Turso configuration.'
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
    <div className="bg-[#FAFFF4] min-h-[75vh] py-10 sm:py-14">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-[#28643B]">
              {bi('Layanan Pelanggan & Kontak Perusahaan', 'Customer Service & Corporate Contact')}
            </p>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#17211B] sm:text-4xl">
              {bi('Hubungi PT AINK JAYA SEJAHTERA', 'Connect with PT AINK JAYA SEJAHTERA')}
            </h1>
            <p className="mt-3 text-base leading-relaxed text-[#5A695E]">
              {bi(
                'Hubungi kami untuk pertanyaan dokumentasi produk, koordinasi Hub/mitra, atau dukungan pelanggan umum terkait ekosistem DGOINKS.',
                'Reach out for product documentation inquiries, hub/partner coordination, or general customer support regarding the DGOINKS ecosystem.'
              )}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => onNavigate('faq')}>
            <HelpCircle className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Lihat FAQ', 'Browse FAQ')}</span>
          </Button>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-12">
          {/* Company Information & Channel Placeholders */}
          <div className="lg:col-span-5 space-y-5">
            <Card padding="md">
              <div className="flex items-start gap-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#DDF2C5] text-[#28643B]">
                  <Building className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-[#17211B]">
                    {bi('Informasi Perusahaan', 'Company Information')}
                  </h2>
                  <p className="mt-1 text-sm font-medium text-[#28643B]">
                    PT AINK JAYA SEJAHTERA
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#5A695E]">
                    {bi('Ekosistem Merek: DGOINKS — Kebaikan Alami', 'Brand Ecosystem: DGOINKS — Natural Goodness')}
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-[#7F8D82]">
                    {bi(
                      'Alamat kantor resmi dan jam layanan pelanggan ditampilkan di sini sesuai pengaturan kontak perusahaan.',
                      'Official street address and support desk hours will be published here once corporate contact settings are finalized.'
                    )}
                  </p>
                </div>
              </div>
            </Card>

            <Card padding="md">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#DDF2C5] text-[#28643B]">
                    <MessageCircle className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-bold text-[#17211B]">
                      {bi('Layanan WhatsApp Pelanggan', 'WhatsApp Customer Support')}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-[#5A695E]">
                      {bi(
                        'Tautan resmi meja bantuan WhatsApp sedang disiapkan oleh tim admin.',
                        'Official WhatsApp desk link placeholder. Direct number not yet published.'
                      )}
                    </p>
                  </div>
                </div>
                <StatusBadge tone="neutral" label={bi('Segera Hadir', 'Coming Soon')} />
              </div>
              <div className="mt-4">
                <Button
                  variant="outline"
                  size="sm"
                  disabled
                  aria-label={bi('Kontak WhatsApp segera hadir', 'WhatsApp contact coming soon')}
                >
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />
                  <span>{bi('Tautan WhatsApp Disiapkan', 'WhatsApp Link Pending')}</span>
                </Button>
              </div>
            </Card>

            <Card padding="md">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#ECF9FE] text-[#0E5A75]">
                    <Share2 className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-bold text-[#17211B]">
                      {bi('Kanal Media Sosial Resmi', 'Official Social Channels')}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-[#5A695E]">
                      {bi(
                        'Akun resmi Instagram, LinkedIn, dan YouTube menunggu publikasi tautan terverifikasi.',
                        'Verified Instagram, LinkedIn, and YouTube placeholders awaiting official URLs.'
                      )}
                    </p>
                  </div>
                </div>
                <StatusBadge tone="neutral" label={bi('Persiapan', 'Pending')} />
              </div>
              <div className="mt-4 flex flex-wrap gap-2 text-xs text-[#5A695E]">
                <span className="rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-1.5">
                  Instagram ({bi('Disiapkan', 'Pending')})
                </span>
                <span className="rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-1.5">
                  LinkedIn ({bi('Disiapkan', 'Pending')})
                </span>
                <span className="rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-1.5">
                  YouTube ({bi('Disiapkan', 'Pending')})
                </span>
              </div>
            </Card>
          </div>

          {/* Contact Form */}
          <div className="lg:col-span-7">
            <Card padding="lg">
              <div className="flex items-center gap-3 border-b border-[#DCE8D0] pb-4">
                <div className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[#DDF2C5] text-[#28643B]">
                  <Mail className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-display text-xl font-bold text-[#17211B]">
                    {bi('Kirim Pesan atau Pertanyaan', 'Send an Inquiry')}
                  </h2>
                  <p className="text-xs text-[#5A695E]">
                    {bi(
                      'Pesan divalidasi dan disimpan aman di database kami untuk ditindaklanjuti.',
                      'Messages are validated and persisted securely in Turso for follow-up.'
                    )}
                  </p>
                </div>
              </div>

              <div className="mt-5">
                <DatabaseStatusBanner
                  configured={dbConfigured}
                  connected={dbConnected}
                  message={dbMessage}
                />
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
                    placeholder={bi('Contoh: Permintaan informasi pasokan produk', 'e.g. Product supply inquiry')}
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
                        ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#28643B]'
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
