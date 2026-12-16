import { ArrowLeft, Home, LogIn, ShieldAlert } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { formatRoleLabel, type AppRoute, type AuthenticatedUser } from '../shared/ecosystem';
import { useLocalizedCopy } from '../utils/languageContext';

interface AccessDeniedPageProps {
  authUser: AuthenticatedUser | null;
  reason?: string | null;
  onNavigate: (route: AppRoute) => void;
}

export function AccessDeniedPage({
  authUser,
  reason,
  onNavigate,
}: AccessDeniedPageProps) {
  const { language, bi } = useLocalizedCopy();

  return (
    <div className="min-h-[75vh] flex items-center justify-center bg-[#FAFFF4] px-4 py-12 sm:py-16">
      <div className="w-full max-w-lg">
        <Card padding="lg" className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-[16px] bg-[#FCEEEF] text-[#9F303F] border border-[#F4CCD1]">
            <ShieldAlert className="h-7 w-7" aria-hidden="true" />
          </div>

          <p className="mt-4 text-xs font-bold uppercase tracking-wider text-[#9F303F]">
            403 · {bi('Akses Dibatasi', 'Access Denied')}
          </p>
          <h1 className="mt-1.5 font-display text-2xl font-bold text-[#17211B]">
            {bi('Akses Ditolak', 'Permission Required')}
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-[#5A695E]">
            {reason ||
              bi(
                'Akun atau peran Anda saat ini tidak memiliki izin untuk membuka halaman atau tindakan ini. Hak akses diverifikasi langsung di server PT AINK JAYA SEJAHTERA.',
                'Your current account or role does not have permission to access this page or action. Access permissions are enforced strictly server-side.'
              )}
          </p>

          {authUser ? (
            <div className="mt-5 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] px-4 py-3 text-left text-xs text-[#5A695E]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{bi('ID Anggota Aktif', 'Active Member ID')}</span>
                <span className="font-mono font-bold text-[#17211B]">{authUser.memberId}</span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                <span>{bi('Peran Saat Ini', 'Current Role')}</span>
                <span className="font-semibold text-[#28643B]">
                  {formatRoleLabel(authUser.roleCode, authUser.roleLabel, language)}
                </span>
              </div>
            </div>
          ) : null}

          <div className="mt-6 flex flex-col sm:flex-row justify-center gap-3">
            {authUser ? (
              <Button variant="deep" size="md" onClick={() => onNavigate('portal')}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                {bi('Buka Portal Saya', 'Open My Portal')}
              </Button>
            ) : (
              <Button variant="deep" size="md" onClick={() => onNavigate('login')}>
                <LogIn className="h-4 w-4" aria-hidden="true" />
                {bi('Masuk ke Akun', 'Sign In')}
              </Button>
            )}
            <Button variant="outline" size="md" onClick={() => onNavigate('home')}>
              <Home className="h-4 w-4" aria-hidden="true" />
              {bi('Kembali ke Beranda', 'Back to Home')}
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
