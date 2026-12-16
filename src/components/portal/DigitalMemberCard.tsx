import { Download, ExternalLink, Printer, QrCode, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatAccountStatusLabel,
  formatRoleLabel,
  type AppRoute,
  type AuthenticatedUser,
} from '../../shared/ecosystem';
import { DGOINKS_LOGO_SRC } from '../BrandMark';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { StatusBadge } from '../ui/StatusBadge';
import { ErrorState, LoadingState } from '../ui/StateViews';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';

export interface MemberCardPayload {
  memberId: string;
  fullName: string;
  memberCategory: string;
  roleCode: string;
  memberSince: string;
  accountStatus: string;
  emailVerified: boolean;
  partnerCode: string | null;
  verificationToken: string;
  verifyPath: string;
  verifyUrl: string;
  qrDataUrl: string;
}

interface DigitalMemberCardProps {
  user: AuthenticatedUser;
  onVerifyNavigate?: (verificationToken: string) => void;
  onNavigate?: (route: AppRoute) => void;
}

export function DigitalMemberCard({
  user,
  onVerifyNavigate,
  onNavigate,
}: DigitalMemberCardProps) {
  const { language, bi } = useLocalizedCopy();
  const [card, setCard] = useState<MemberCardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const loadCard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/members/me/card', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.card) {
        setError(
          data.message ??
            bi(
              'Kartu Member Digital saat ini belum tersedia.',
              'Digital Member Card is currently unavailable.'
            )
        );
        setCard(null);
        return;
      }
      setCard(data.card as MemberCardPayload);
    } catch {
      setError(
        bi(
          'Gagal terhubung ke server untuk membuat Kartu Member Digital.',
          'Unable to reach server to generate your Digital Member Card.'
        )
      );
    } finally {
      setLoading(false);
    }
  }, [user.id, user.roleCode, user.fullName, user.accountStatus]);

  useEffect(() => {
    loadCard();
  }, [loadCard]);

  const handleDownloadPng = async () => {
    if (!card) return;
    setDownloading(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1040;
      canvas.height = 600;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Crisp corporate white card background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Hairline border
      ctx.strokeStyle = '#DCE3DE';
      ctx.lineWidth = 4;
      ctx.strokeRect(12, 12, canvas.width - 24, canvas.height - 24);

      // Deep green top identity band
      ctx.fillStyle = '#28643B';
      ctx.fillRect(12, 12, canvas.width - 24, 132);

      // Fresh green hairline separator
      ctx.fillStyle = '#A8D92F';
      ctx.fillRect(12, 144, canvas.width - 24, 8);

      // Brand logo & company
      const logoImg = new Image();
      logoImg.crossOrigin = 'anonymous';
      await new Promise<void>((resolve) => {
        logoImg.onload = () => resolve();
        logoImg.onerror = () => resolve();
        logoImg.src = DGOINKS_LOGO_SRC;
      });
      let textOffsetX = 56;
      if (logoImg.complete && logoImg.naturalWidth > 0) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(52, 42, 64, 64);
        ctx.drawImage(logoImg, 56, 46, 56, 56);
        textOffsetX = 132;
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 38px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('DGOINKS', textOffsetX, 74);

      ctx.fillStyle = '#D7E9DE';
      ctx.font = '500 20px "DM Sans", sans-serif';
      ctx.fillText('PT AINK JAYA SEJAHTERA · Natural Goodness', textOffsetX, 110);

      // Official Digital Card label on right
      ctx.textAlign = 'right';
      ctx.fillStyle = '#A8D92F';
      ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('OFFICIAL DIGITAL MEMBER CARD', canvas.width - 56, 74);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 18px "JetBrains Mono", monospace';
      ctx.fillText(card.memberId, canvas.width - 56, 110);
      ctx.textAlign = 'left';

      // Left column member identity details
      ctx.fillStyle = '#5A695E';
      ctx.font = '600 16px "DM Sans", sans-serif';
      ctx.fillText('MEMBER FULL NAME', 56, 212);

      ctx.fillStyle = '#17211B';
      ctx.font = '700 34px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(card.fullName.slice(0, 34), 56, 254);

      ctx.fillStyle = '#5A695E';
      ctx.font = '600 16px "DM Sans", sans-serif';
      ctx.fillText('OFFICIAL MEMBER ID', 56, 316);

      ctx.fillStyle = '#28643B';
      ctx.font = '700 32px "JetBrains Mono", monospace';
      ctx.fillText(card.memberId, 56, 356);

      ctx.fillStyle = '#5A695E';
      ctx.font = '600 16px "DM Sans", sans-serif';
      ctx.fillText('ECOSYSTEM CATEGORY', 56, 414);

      ctx.fillStyle = '#17211B';
      ctx.font = '600 22px "DM Sans", sans-serif';
      const tierLine = card.partnerCode
        ? `${card.memberCategory} · ${card.partnerCode}`
        : card.memberCategory;
      ctx.fillText(tierLine, 56, 446);

      const memberSinceFormatted = card.memberSince.slice(0, 10);
      ctx.fillStyle = '#5A695E';
      ctx.font = '500 18px "DM Sans", sans-serif';
      ctx.fillText(
        `Member Since ${memberSinceFormatted}  ·  Status: ${card.accountStatus.toUpperCase()}`,
        56,
        526
      );

      // QR Code on right
      const qrImg = new Image();
      qrImg.crossOrigin = 'anonymous';
      await new Promise<void>((resolve) => {
        qrImg.onload = () => resolve();
        qrImg.onerror = () => resolve();
        qrImg.src = card.qrDataUrl;
      });
      if (qrImg.complete && qrImg.naturalWidth > 0) {
        ctx.fillStyle = '#FAFFF4';
        ctx.fillRect(720, 198, 260, 260);
        ctx.strokeStyle = '#DCE3DE';
        ctx.lineWidth = 2;
        ctx.strokeRect(720, 198, 260, 260);
        ctx.drawImage(qrImg, 738, 216, 224, 224);
      }

      ctx.textAlign = 'center';
      ctx.fillStyle = '#5A695E';
      ctx.font = '500 15px "DM Sans", sans-serif';
      ctx.fillText('Scan to verify active membership', 850, 492);
      ctx.textAlign = 'left';

      const pngUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = `DGOINKS-Member-${card.memberId}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      setDownloading(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  if (loading) {
    return <LoadingState rows={2} />;
  }

  if (error || !card) {
    return (
      <ErrorState
        message={error ?? bi('Gagal memuat Kartu Member Digital.', 'Unable to load Digital Member Card.')}
        onRetry={loadCard}
      />
    );
  }

  const memberSinceDate = card.memberSince.slice(0, 10);

  return (
    <Card padding="lg" className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#DCE8D0] no-print">
        <div>
          <h2 className="font-display text-lg font-bold text-[#17211B]">
            {bi('Kartu Member Digital', 'Digital Member Card')}
          </h2>
          <p className="mt-0.5 text-xs text-[#5A695E]">
            {bi(
              'Identitas resmi DGOINKS dengan kode QR verifikasi langsung yang tersimpan di sistem.',
              'Official DGOINKS identification with live verification QR code stored in Turso.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleDownloadPng}
            disabled={downloading}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>
              {downloading ? bi('Menyiapkan...', 'Preparing...') : bi('Unduh PNG', 'Download PNG')}
            </span>
          </Button>
          <Button variant="outline" size="sm" onClick={handlePrint}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Cetak / PDF', 'Print / PDF')}</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              if (onVerifyNavigate) {
                onVerifyNavigate(card.verificationToken);
              } else if (onNavigate) {
                window.location.hash = `verify/${encodeURIComponent(card.verificationToken)}`;
              }
            }}
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Halaman Verifikasi', 'Verify Page')}</span>
          </Button>
        </div>
      </div>

      {/* Rendered Digital Card */}
      <div
        id="digital-member-card-print-area"
        data-testid="digital-member-card"
        className="mt-5 overflow-hidden rounded-[18px] border border-[#B9DBA0] bg-[#FFFFFF]"
      >
        {/* Top corporate deep-green header band */}
        <div className="bg-[#174B3D] px-5 py-5 sm:px-6 text-[#FFFFFF] border-b-4 border-[#8FD85B]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-[#FFFFFF] p-1">
                <img
                  src={DGOINKS_LOGO_SRC}
                  alt="Logo resmi DGOINKS"
                  className="h-9 w-9 object-contain"
                />
              </div>
              <div>
                <p className="font-display text-xl font-bold tracking-tight">DGOINKS</p>
                <p className="mt-0.5 text-xs text-[#D7E9DE]">
                  PT AINK JAYA SEJAHTERA · Natural Goodness
                </p>
              </div>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-[11px] font-semibold tracking-wide text-[#8FD85B]">
                {bi('ID MEMBER RESMI', 'OFFICIAL MEMBER ID')}
              </p>
              <p
                data-testid="card-member-id"
                className="font-mono text-xl font-bold tabular-nums tracking-wide text-[#FFFFFF]"
              >
                {card.memberId}
              </p>
            </div>
          </div>
        </div>

        {/* Body: Identity left + QR verification right */}
        <div className="grid gap-6 p-5 sm:p-6 md:grid-cols-12 md:items-center">
          <div className="min-w-0 md:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              {user.profilePhotoUrl ? (
                <img
                  src={user.profilePhotoUrl}
                  alt={card.fullName}
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 rounded-[12px] border border-[#DCE8D0] object-cover"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[12px] bg-[#DDF2C5] font-display text-xl font-bold text-[#28643B]">
                  {card.fullName.trim().slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#5A695E]">
                  {bi('Nama Lengkap Member', 'Member Full Name')}
                </p>
                <h3 className="font-display text-xl font-bold text-[#17211B] break-words">
                  {card.fullName}
                </h3>
              </div>
            </div>

            <div className="grid gap-4 border-t border-[#DCE8D0] pt-4 sm:grid-cols-3 text-xs">
              <div>
                <p className="text-[#5A695E]">{bi('Kategori Member', 'Member Category')}</p>
                <p className="mt-1 font-semibold text-[#17211B]">
                  {formatRoleLabel(card.roleCode, card.memberCategory, language)}
                </p>
                {card.partnerCode ? (
                  <p className="mt-0.5 font-mono tabular-nums text-[#28643B]">
                    {card.partnerCode}
                  </p>
                ) : null}
              </div>
              <div>
                <p className="text-[#5A695E]">{bi('Terdaftar Sejak', 'Member Since')}</p>
                <p className="mt-1 font-mono font-semibold tabular-nums text-[#17211B]">
                  {memberSinceDate}
                </p>
              </div>
              <div>
                <p className="text-[#5A695E]">{bi('Status Akun', 'Account Status')}</p>
                <div className="mt-1 flex items-center gap-2">
                  <StatusBadge
                    tone={card.accountStatus === 'active' ? 'success' : 'error'}
                    label={formatAccountStatusLabel(card.accountStatus, language)}
                  />
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2 border-t border-[#DCE8D0] pt-3 text-xs text-[#5A695E]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#28643B]" aria-hidden="true" />
              <span className="min-w-0">
                {bi('ID Verifikasi:', 'Verification ID:')}{' '}
                <span className="font-mono break-all text-[#17211B]">{card.verificationToken}</span>
              </span>
            </div>
          </div>

          <div className="md:col-span-4 flex flex-col items-center justify-center rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
            <img
              src={card.qrDataUrl}
              alt={
                language === 'id'
                  ? `Kode QR verifikasi untuk ${card.memberId}`
                  : `Verification QR code for ${card.memberId}`
              }
              className="h-36 w-36 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-1"
            />
            <div className="mt-2.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#174B3D]">
              <QrCode className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{bi('Pindai untuk verifikasi keaktifan Member', 'Scan to verify active membership')}</span>
            </div>
            <p className="mt-1.5 text-center text-[10px] leading-relaxed text-[#68716B]">
              {bi(
                'QR Code ini hanya untuk verifikasi identitas & status aktif akun di server — bukan bukti pembayaran atau persetujuan otomatis kemitraan.',
                'This QR Code only verifies member identity & active account status — not proof of payment or automatic partner approval.'
              )}
            </p>
          </div>
        </div>
      </div>
    </Card>
  );
}
