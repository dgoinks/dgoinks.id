import { AlertTriangle, ArrowLeft, CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  formatAccountStatusLabel,
  formatRoleLabel,
  type AppRoute,
} from '../shared/ecosystem';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { LoadingState } from '../components/ui/StateViews';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useLocalizedCopy } from '../utils/languageContext';

interface VerificationResponse {
  valid: boolean;
  isActive: boolean;
  status: string;
  message: string;
  member?: {
    memberId: string;
    fullName?: string;
    memberCategory?: string;
    roleCode?: string;
    memberSince?: string;
    accountStatus: string;
    partnerCode?: string | null;
    partnerTier?: string | null;
    businessName?: string | null;
    cityProvince?: string | null;
  };
}

interface MemberVerifyPageProps {
  verificationToken: string;
  onNavigate: (route: AppRoute) => void;
}

export function MemberVerifyPage({
  verificationToken,
  onNavigate,
}: MemberVerifyPageProps) {
  const { language, bi } = useLocalizedCopy();
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<VerificationResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function verify() {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/members/verify/${encodeURIComponent(verificationToken)}`
        );
        const data = (await res.json()) as VerificationResponse;
        if (!cancelled) {
          setResult(data);
        }
      } catch {
        if (!cancelled) {
          setResult({
            valid: false,
            isActive: false,
            status: 'error',
            message: bi(
              'Tidak dapat menghubungi layanan verifikasi member DGOINKS.',
              'Unable to reach DGOINKS verification service.'
            ),
          });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    if (verificationToken) {
      verify();
    } else {
      setLoading(false);
      setResult({
        valid: false,
        isActive: false,
        status: 'invalid',
        message: bi(
          'Token verifikasi tidak ditemukan di tautan ini.',
          'No verification token provided in URL.'
        ),
      });
    }
    return () => {
      cancelled = true;
    };
  }, [verificationToken, bi]);

  return (
    <div className="bg-[#FAFFF4] min-h-[75vh] py-10 sm:py-16">
      <div className="mx-auto max-w-2xl px-4 sm:px-6">
        <div className="mb-6">
          <Button variant="outline" size="sm" onClick={() => onNavigate('home')}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Kembali ke Beranda', 'Back to Home')}</span>
          </Button>
        </div>

        <Card padding="lg">
          <div className="flex items-center justify-between gap-3 border-b border-[#DCE8D0] pb-4">
            <div>
              <p className="text-xs font-semibold text-[#28643B]">
                {bi('PT AINK JAYA SEJAHTERA · Registrasi Keanggotaan', 'PT AINK JAYA SEJAHTERA · Membership Registry')}
              </p>
              <h1 className="mt-1 font-display text-2xl font-bold text-[#17211B]">
                {bi('Verifikasi Member DGOINKS', 'DGOINKS Member Verification')}
              </h1>
            </div>
            <ShieldCheck className="h-7 w-7 shrink-0 text-[#28643B]" aria-hidden="true" />
          </div>

          {loading ? (
            <div className="mt-6">
              <LoadingState rows={2} />
            </div>
          ) : !result || !result.valid ? (
            <div className="mt-6 rounded-[14px] border border-[#F4CCD1] bg-[#FCEEEF] p-5 text-sm text-[#9F303F]">
              <div className="flex items-start gap-3">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{bi('Verifikasi Gagal', 'Verification Failed')}</p>
                  <p className="mt-1 leading-relaxed">
                    {result?.message ??
                      bi(
                        'Token verifikasi tidak valid atau telah dicabut.',
                        'This verification token is invalid or has been revoked.'
                      )}
                  </p>
                </div>
              </div>
            </div>
          ) : !result.isActive ? (
            <div className="mt-6 space-y-4">
              <div className="rounded-[14px] border border-[#F5D6A7] bg-[#FEF7EC] p-5 text-sm text-[#8F5810]">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">
                      {bi('Keanggotaan Tidak Aktif atau Ditangguhkan', 'Membership Inactive or Suspended')}
                    </p>
                    <p className="mt-1 leading-relaxed">{result.message}</p>
                  </div>
                </div>
              </div>
              {result.member ? (
                <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FFFFFF] p-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#5A695E]">{bi('ID Member', 'Member ID')}</span>
                    <span className="font-mono font-bold tabular-nums text-[#17211B]">
                      {result.member.memberId}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[#5A695E]">{bi('Status Akun', 'Account Status')}</span>
                    <StatusBadge
                      tone="error"
                      label={formatAccountStatusLabel(result.member.accountStatus, language)}
                    />
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="mt-6 space-y-5">
              <div className="rounded-[14px] border border-[#B9DBA0] bg-[#DDF2C5] p-5 text-sm text-[#28643B]">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">
                      {bi('Keanggotaan Aktif Terverifikasi', 'Verified Active Membership')}
                    </p>
                    <p className="mt-1 leading-relaxed">{result.message}</p>
                  </div>
                </div>
              </div>

              {result.member ? (
                <dl className="divide-y divide-[#DCE8D0] rounded-[14px] border border-[#DCE8D0] bg-[#FFFFFF] text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5">
                    <dt className="text-[#5A695E]">{bi('ID Member Resmi', 'Official Member ID')}</dt>
                    <dd
                      data-testid="verify-member-id"
                      className="font-mono font-bold tabular-nums text-[#28643B]"
                    >
                      {result.member.memberId}
                    </dd>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5">
                    <dt className="text-[#5A695E]">{bi('Nama Lengkap', 'Full Name')}</dt>
                    <dd className="font-semibold text-[#17211B]">
                      {result.member.fullName}
                    </dd>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5">
                    <dt className="text-[#5A695E]">{bi('Kategori Ekosistem', 'Ecosystem Category')}</dt>
                    <dd className="font-medium text-[#17211B]">
                      {result.member.roleCode
                        ? formatRoleLabel(result.member.roleCode, result.member.memberCategory, language)
                        : result.member.memberCategory}
                    </dd>
                  </div>
                  {result.member.partnerCode ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5">
                      <dt className="text-[#5A695E]">{bi('Kode Mitra Resmi', 'Approved Partner Code')}</dt>
                      <dd className="font-mono font-semibold tabular-nums text-[#28643B]">
                        {result.member.partnerCode}
                      </dd>
                    </div>
                  ) : null}
                  {result.member.businessName ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5">
                      <dt className="text-[#5A695E]">{bi('Nama Mitra Publik', 'Public Partner Name')}</dt>
                      <dd className="font-medium text-[#17211B]">
                        {result.member.businessName}
                        {result.member.cityProvince ? ` · ${result.member.cityProvince}` : ''}
                      </dd>
                    </div>
                  ) : null}
                  {result.member.memberSince ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5">
                      <dt className="text-[#5A695E]">{bi('Terdaftar Sejak', 'Member Since')}</dt>
                      <dd className="font-mono tabular-nums text-[#17211B]">
                        {result.member.memberSince.slice(0, 10)}
                      </dd>
                    </div>
                  ) : null}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5">
                    <dt className="text-[#5A695E]">{bi('Status', 'Status')}</dt>
                    <dd>
                      <StatusBadge tone="success" label={bi('Aktif Terverifikasi', 'Active Verified')} />
                    </dd>
                  </div>
                </dl>
              ) : null}

              <p className="text-xs leading-relaxed text-[#5A695E]">
                {bi(
                  'Catatan privasi: Halaman verifikasi publik ini hanya menampilkan status keanggotaan yang sah. Kontak pribadi, email, dan data internal tidak pernah ditampilkan ke publik.',
                  'Privacy notice: This public verification page displays approved membership status only. Private contact details, email addresses, and personal records are never exposed publicly.'
                )}
              </p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
