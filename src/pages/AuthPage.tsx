import { AlertTriangle, KeyRound, Lock, RefreshCw, Shield, ShieldCheck, UserCheck, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  buildAuthErrorDisplayModel,
  type AuthErrorDisplayModel,
  type DatabaseConnectionSnapshot,
} from '../shared/dbDiagnostics';
import {
  getLocalizedRoleArchitecture,
  type AppRoute,
  type AuthenticatedUser,
} from '../shared/ecosystem';
import {
  validatePrompt3LoginInput,
  validatePrompt3RegistrationInput,
  validateResetPasswordInput,
} from '../shared/portal';
import { resolvePostAuthAppRoute } from '../shared/pwa';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { TextField } from '../components/ui/FormFields';
import { useLocalizedCopy } from '../utils/languageContext';
import { setClientSessionToken } from '../utils/sessionClient';

interface AuthPageProps {
  mode: 'login' | 'register' | 'forgot-password';
  initialResetToken?: string;
  hasAdminAccount: boolean;
  dbConfigured: boolean;
  dbDiagnostics?: DatabaseConnectionSnapshot;
  dbChecking?: boolean;
  onRefreshDatabaseStatus?: () => Promise<DatabaseConnectionSnapshot | null>;
  onNavigate: (route: AppRoute) => void;
  onAuthenticated: (user: AuthenticatedUser) => void;
}

export function AuthPage({
  mode,
  initialResetToken = '',
  hasAdminAccount,
  dbConfigured,
  dbDiagnostics,
  dbChecking = false,
  onRefreshDatabaseStatus,
  onNavigate,
  onAuthenticated,
}: AuthPageProps) {
  const { language, bi } = useLocalizedCopy();
  const normalizedMode: 'login' | 'register' = mode === 'forgot-password' ? 'login' : mode;
  const [authTab, setAuthTab] = useState<'login' | 'register' | 'bootstrap'>(normalizedMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [phoneWhatsapp, setPhoneWhatsapp] = useState('');
  const [preferredCity, setPreferredCity] = useState('');
  const [referralMemberId, setReferralMemberId] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const [showRecovery, setShowRecovery] = useState(
    mode === 'forgot-password' || Boolean(initialResetToken)
  );
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMessage, setForgotMessage] = useState<string | null>(null);
  const [resetToken, setResetToken] = useState(initialResetToken);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [recoverySubmitting, setRecoverySubmitting] = useState(false);
  const [recoveryFeedback, setRecoveryFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [authError, setAuthError] = useState<AuthErrorDisplayModel | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setAuthTab(mode === 'forgot-password' ? 'login' : mode);
    if (mode === 'forgot-password') {
      setShowRecovery(true);
    } else if (mode === 'register') {
      setShowRecovery(false);
    } else if (initialResetToken) {
      setShowRecovery(true);
    }
    if (initialResetToken) {
      setResetToken(initialResetToken);
    }
    setFieldErrors({});
    setAuthError(null);
  }, [mode, initialResetToken]);

  const canShowBootstrapTab = dbConfigured && !hasAdminAccount;
  const effectiveTab = authTab === 'bootstrap' && !canShowBootstrapTab ? normalizedMode : authTab;
  const isRegister = effectiveTab === 'register';
  const isBootstrap = effectiveTab === 'bootstrap';

  const switchTab = (next: 'login' | 'register' | 'bootstrap') => {
    setFieldErrors({});
    setAuthError(null);
    setShowRecovery(false);
    setAuthTab(next);
    if (next === 'login' || next === 'register') {
      onNavigate(next);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setAuthError(null);

    if (isRegister || isBootstrap) {
      const check = validatePrompt3RegistrationInput({
        fullName,
        email,
        phoneWhatsapp,
        password,
        confirmPassword,
        acceptTerms,
        acceptPrivacy,
        referralMemberId: isRegister ? referralMemberId : undefined,
        preferredCity,
      });
      if (!check.valid) {
        setFieldErrors(check.errors as Record<string, string>);
        return;
      }
    } else {
      const check = validatePrompt3LoginInput({
        identifier: loginIdentifier,
        password,
      });
      if (!check.valid) {
        setFieldErrors(check.errors as Record<string, string>);
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = isBootstrap
        ? '/api/auth/bootstrap-admin'
        : isRegister
          ? '/api/auth/register'
          : '/api/auth/login';

      const bodyPayload =
        isRegister || isBootstrap
          ? {
              fullName,
              email,
              phoneWhatsapp,
              password,
              confirmPassword,
              acceptTerms,
              acceptPrivacy,
              referralMemberId: isRegister ? referralMemberId : '',
              preferredCity,
            }
          : {
              identifier: loginIdentifier,
              password,
              rememberMe,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(bodyPayload),
      });
      const rawText = await res.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      if (!res.ok || !data?.ok || !data?.user) {
        if (data?.errors && typeof data.errors === 'object') {
          setFieldErrors(data.errors);
        }
        const isServerOrDbFailure = res.status >= 500 || !data;
        const liveSnapshot =
          isServerOrDbFailure && !data?.diagnosticCategory && onRefreshDatabaseStatus
            ? await onRefreshDatabaseStatus()
            : dbDiagnostics ?? null;

        setAuthError(
          buildAuthErrorDisplayModel({
            httpStatus: res.status,
            nonJsonResponse: !data,
            serverMessage: data?.message ?? null,
            diagnosticCategory: data?.diagnosticCategory ?? null,
            errorCode: data?.errorCode ?? null,
            guidanceId: data?.guidanceId ?? null,
            guidanceEn: data?.guidanceEn ?? null,
            liveSnapshot,
          })
        );
        return;
      }

      if (typeof data.sessionToken === 'string') {
        setClientSessionToken(data.sessionToken);
      }
      onAuthenticated(data.user as AuthenticatedUser);
      onNavigate(resolvePostAuthAppRoute({ user: data.user as AuthenticatedUser }));
    } catch {
      const liveSnapshot = onRefreshDatabaseStatus
        ? await onRefreshDatabaseStatus()
        : dbDiagnostics ?? null;
      setAuthError(
        buildAuthErrorDisplayModel({
          networkException: true,
          navigatorOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
          liveSnapshot,
        })
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotMessage(null);
    setRecoveryFeedback(null);
    setRecoverySubmitting(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: forgotEmail }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRecoveryFeedback({
          type: 'error',
          message: data.message ?? bi('Tidak dapat memproses permintaan atur ulang sandi.', 'Unable to request password reset.'),
        });
      } else {
        setForgotMessage(data.message);
      }
    } catch {
      setRecoveryFeedback({
        type: 'error',
        message: bi('Terjadi kesalahan jaringan saat meminta atur ulang sandi.', 'Network error requesting password reset.'),
      });
    } finally {
      setRecoverySubmitting(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryFeedback(null);
    const check = validateResetPasswordInput({
      token: resetToken,
      newPassword: resetNewPassword,
      confirmNewPassword: resetConfirmPassword,
    });
    if (!check.valid) {
      const firstErr =
        check.errors.token ||
        check.errors.newPassword ||
        check.errors.confirmNewPassword ||
        bi('Silakan periksa kembali kolom pemulihan kata sandi.', 'Please review reset password fields.');
      setRecoveryFeedback({ type: 'error', message: firstErr });
      return;
    }

    setRecoverySubmitting(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: resetToken,
          newPassword: resetNewPassword,
          confirmNewPassword: resetConfirmPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRecoveryFeedback({
          type: 'error',
          message: data.message ?? bi('Tidak dapat memperbarui kata sandi.', 'Unable to reset password.'),
        });
      } else {
        setRecoveryFeedback({
          type: 'success',
          message:
            data.message ??
            bi('Kata sandi berhasil diperbarui. Silakan masuk sekarang.', 'Password reset complete. You may sign in now.'),
        });
        setResetToken('');
        setResetNewPassword('');
        setResetConfirmPassword('');
      }
    } catch {
      setRecoveryFeedback({
        type: 'error',
        message: bi('Terjadi gangguan jaringan saat memperbarui kata sandi.', 'Network error submitting password reset.'),
      });
    } finally {
      setRecoverySubmitting(false);
    }
  };

  return (
    <div className="bg-[#FAFFF4] min-h-[75vh] py-10 sm:py-14">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-12">
          {/* Left: Self-Managed Auth Form Card */}
          <div className="lg:col-span-5">
            <Card padding="lg">
              <div className="flex items-center justify-between gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[#DDF2C5] text-[#28643B]">
                  {isBootstrap ? (
                    <KeyRound className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <Lock className="h-5 w-5" aria-hidden="true" />
                  )}
                </div>
                <span className="text-xs font-medium text-[#5A695E]">
                  {dbConfigured
                    ? bi('PT AINK JAYA SEJAHTERA · Akses Portal', 'PT AINK JAYA SEJAHTERA · Portal Access')
                    : bi('Layanan Sedang Disiapkan', 'Service Setup in Progress')}
                </span>
              </div>

              <h1 className="mt-4 font-display text-2xl font-bold text-[#17211B]">
                {isBootstrap
                  ? bi('Inisialisasi Super Admin', 'Initialize Super Admin')
                  : isRegister
                    ? bi('Daftar Akun Member', 'Create Member Account')
                    : bi('Masuk ke DGOINKS', 'Sign In to DGOINKS')}
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-[#5A695E]">
                {isBootstrap
                  ? bi(
                      'Belum ada administrator terdaftar. Buat akun Super Admin utama PT AINK JAYA SEJAHTERA.',
                      'No administrator is registered yet. Create the primary PT AINK JAYA SEJAHTERA Super Admin account.'
                    )
                  : isRegister
                    ? bi(
                        'Membuat ID Member otomatis (ID00001+) dan akun Pelanggan / Member resmi DGOINKS. Hak kemitraan diproses secara terpisah.',
                        'Generates an automatic Member ID (ID00001+) and official DGOINKS Customer / Member account. Partner privileges require separate review.'
                      )
                    : bi(
                        'Masuk menggunakan Email, nomor WhatsApp terverifikasi, atau ID Member resmi Anda (contoh: ID00001).',
                        'Sign in using your Email, verified WhatsApp number, or official Member ID (e.g. ID00001).'
                      )}
              </p>

              {/* Mode Switch Tabs */}
              <div
                role="tablist"
                aria-label={bi('Mode autentikasi', 'Authentication mode')}
                className={`mt-5 grid gap-1 rounded-[12px] bg-[#F1F3F2] p-1 ${
                  canShowBootstrapTab ? 'grid-cols-3' : 'grid-cols-2'
                }`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveTab === 'login'}
                  onClick={() => switchTab('login')}
                  className={`min-h-[38px] rounded-[9px] px-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    effectiveTab === 'login'
                      ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                      : 'text-[#5A695E] hover:text-[#17211B]'
                  }`}
                >
                  {bi('Masuk', 'Login')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveTab === 'register'}
                  onClick={() => switchTab('register')}
                  className={`min-h-[38px] rounded-[9px] px-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    effectiveTab === 'register'
                      ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                      : 'text-[#5A695E] hover:text-[#17211B]'
                  }`}
                >
                  {bi('Daftar', 'Register')}
                </button>
                {canShowBootstrapTab ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={effectiveTab === 'bootstrap'}
                    onClick={() => switchTab('bootstrap')}
                    className={`min-h-[38px] rounded-[9px] px-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      effectiveTab === 'bootstrap'
                        ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                        : 'text-[#5A695E] hover:text-[#17211B]'
                    }`}
                  >
                    {bi('Setup Admin', 'Admin Setup')}
                  </button>
                ) : null}
              </div>

              {showRecovery && !isRegister && !isBootstrap ? (
                <div className="mt-6 space-y-5">
                  <div className="flex items-center justify-between gap-2 border-b border-[#DCE8D0] pb-3">
                    <h2 className="font-display text-base font-bold text-[#17211B]">
                      {bi('Pemulihan Kata Sandi Akun', 'Account Password Recovery')}
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setShowRecovery(false);
                        if (mode === 'forgot-password') {
                          onNavigate('login');
                        }
                      }}
                      className="text-xs font-semibold text-[#28643B] hover:underline cursor-pointer shrink-0"
                    >
                      {bi('Kembali Masuk', 'Back to Sign In')}
                    </button>
                  </div>

                  <form onSubmit={handleForgotSubmit} className="space-y-3" noValidate>
                    <TextField
                      id="forgot-email"
                      type="email"
                      label={bi('Alamat Email Terdaftar', 'Registered Email Address')}
                      placeholder="nama@domain.com"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                    />
                    <Button
                      type="submit"
                      variant="outline"
                      size="sm"
                      disabled={recoverySubmitting}
                    >
                      {recoverySubmitting
                        ? bi('Memeriksa...', 'Checking...')
                        : bi('Minta Tautan Reset', 'Request Reset Link')}
                    </Button>
                  </form>

                  {forgotMessage ? (
                    <div
                      role="status"
                      className="rounded-[12px] border border-[#F5D6A7] bg-[#FEF7EC] px-3.5 py-2.5 text-xs leading-relaxed text-[#8F5810]"
                    >
                      {forgotMessage}
                    </div>
                  ) : null}

                  <form
                    onSubmit={handleResetPasswordSubmit}
                    className="space-y-3 border-t border-[#DCE8D0] pt-4"
                    noValidate
                  >
                    <p className="text-xs font-semibold text-[#17211B]">
                      {bi('Sudah punya token atur ulang sekali pakai?', 'Have a single-use reset token?')}
                    </p>
                    <TextField
                      id="reset-token"
                      label={bi('Token Reset', 'Reset Token')}
                      placeholder="dgr_..."
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                    />
                    <TextField
                      id="reset-new-pw"
                      type="password"
                      label={bi('Kata Sandi Baru', 'New Password')}
                      placeholder={bi(
                        'Min. 8 karakter, huruf besar, kecil & angka',
                        '8+ chars, upper, lower & number'
                      )}
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                    />
                    <TextField
                      id="reset-confirm-pw"
                      type="password"
                      label={bi('Konfirmasi Kata Sandi Baru', 'Confirm New Password')}
                      placeholder={bi('Masukkan ulang kata sandi baru', 'Re-enter new password')}
                      value={resetConfirmPassword}
                      onChange={(e) => setResetConfirmPassword(e.target.value)}
                    />

                    {recoveryFeedback ? (
                      <div
                        role={recoveryFeedback.type === 'error' ? 'alert' : 'status'}
                        className={`rounded-[12px] border px-3.5 py-2.5 text-xs leading-relaxed ${
                          recoveryFeedback.type === 'success'
                            ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#28643B]'
                            : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                        }`}
                      >
                        {recoveryFeedback.message}
                      </div>
                    ) : null}

                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      fullWidth
                      disabled={recoverySubmitting}
                    >
                      {recoverySubmitting
                        ? bi('Memperbarui...', 'Updating...')
                        : bi('Perbarui Kata Sandi', 'Reset Password')}
                    </Button>
                  </form>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
                  {isRegister || isBootstrap ? (
                    <>
                      <TextField
                        id="auth-fullname"
                        label={bi('Nama Lengkap', 'Full Name')}
                        placeholder={bi('Nama lengkap Anda', 'Your full name')}
                        value={fullName}
                        error={fieldErrors.fullName}
                        onChange={(e) => setFullName(e.target.value)}
                      />
                      <TextField
                        id="auth-email"
                        type="email"
                        label={bi('Alamat Email', 'Email Address')}
                        placeholder="nama@domain.com"
                        value={email}
                        error={fieldErrors.email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                      <TextField
                        id="auth-phone"
                        type="tel"
                        label={bi('Nomor HP / WhatsApp', 'Mobile / WhatsApp Number')}
                        placeholder="+62 812 3456 7890"
                        value={phoneWhatsapp}
                        error={fieldErrors.phoneWhatsapp}
                        onChange={(e) => setPhoneWhatsapp(e.target.value)}
                      />
                      <TextField
                        id="auth-password"
                        type="password"
                        label={bi('Kata Sandi', 'Password')}
                        placeholder={bi('Min. 8 karakter (huruf besar, kecil & angka)', '8+ chars with upper, lower & digit')}
                        value={password}
                        error={fieldErrors.password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                      <TextField
                        id="auth-confirm-password"
                        type="password"
                        label={bi('Konfirmasi Kata Sandi', 'Confirm Password')}
                        placeholder={bi('Masukkan ulang kata sandi', 'Re-enter your password')}
                        value={confirmPassword}
                        error={fieldErrors.confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                      />

                      {isRegister ? (
                        <div className="grid gap-4 sm:grid-cols-2">
                          <TextField
                            id="auth-city"
                            label={bi('Kota / Wilayah (Opsional)', 'City / Region (Optional)')}
                            placeholder={bi('Contoh: Bandung', 'e.g. Bandung')}
                            value={preferredCity}
                            onChange={(e) => setPreferredCity(e.target.value)}
                          />
                          <TextField
                            id="auth-referral"
                            label={bi('ID Referral Member (Opsional)', 'Referral Member ID (Optional)')}
                            placeholder={bi('Contoh: ID00001', 'e.g. ID00001')}
                            value={referralMemberId}
                            error={fieldErrors.referralMemberId}
                            onChange={(e) => setReferralMemberId(e.target.value.toUpperCase())}
                          />
                        </div>
                      ) : null}

                      <div className="space-y-2.5 rounded-[12px] border border-[#DCE8D0] bg-[#F8FAF8] p-3">
                        <label className="flex items-start gap-2.5 text-xs leading-relaxed text-[#5A695E] cursor-pointer">
                          <input
                            id="auth-accept-terms"
                            type="checkbox"
                            checked={acceptTerms}
                            onChange={(e) => setAcceptTerms(e.target.checked)}
                            className="mt-0.5 h-4 w-4 accent-[#174B3D]"
                          />
                          <span>
                            {bi('Saya menyetujui ', 'I agree to the ')}
                            <span className="font-semibold text-[#171A18]">
                              {bi('Syarat & Ketentuan DGOINKS', 'DGOINKS Terms & Conditions')}
                            </span>{' '}
                            (PT AINK JAYA SEJAHTERA).
                          </span>
                        </label>
                        {fieldErrors.acceptTerms ? (
                          <p className="text-xs text-[#9F303F]">{fieldErrors.acceptTerms}</p>
                        ) : null}

                        <label className="flex items-start gap-2.5 text-xs leading-relaxed text-[#5A695E] cursor-pointer">
                          <input
                            id="auth-accept-privacy"
                            type="checkbox"
                            checked={acceptPrivacy}
                            onChange={(e) => setAcceptPrivacy(e.target.checked)}
                            className="mt-0.5 h-4 w-4 accent-[#174B3D]"
                          />
                          <span>
                            {bi('Saya menyetujui ', 'I agree to the ')}
                            <span className="font-semibold text-[#171A18]">
                              {bi('Kebijakan Privasi DGOINKS', 'DGOINKS Privacy Policy')}
                            </span>{' '}
                            {bi('terkait pengelolaan data anggota.', 'for member data processing.')}
                          </span>
                        </label>
                        {fieldErrors.acceptPrivacy ? (
                          <p className="text-xs text-[#9F303F]">{fieldErrors.acceptPrivacy}</p>
                        ) : null}
                      </div>

                      <p className="rounded-[12px] border border-[#DCE8D0] bg-[#EAF6E5]/65 px-3 py-2 text-[11px] leading-relaxed text-[#174B3D]">
                        {bi(
                          'Catatan verifikasi: Status verifikasi email dan WhatsApp tetap tercatat Belum Terverifikasi sampai integrasi layanan kirim email / OTP WhatsApp aktif.',
                          'Verification note: Email & WhatsApp verification remains Unverified until outbound email / WhatsApp OTP delivery is configured.'
                        )}
                      </p>
                    </>
                  ) : (
                    <>
                      <TextField
                        id="auth-identifier"
                        type="text"
                        label={bi('Email, WhatsApp Terverifikasi, atau ID Member', 'Email, Verified WhatsApp, or Member ID')}
                        placeholder={bi('nama@domain.com, 0812..., atau ID00001', 'name@domain.com, 0812..., or ID00001')}
                        value={loginIdentifier}
                        error={fieldErrors.identifier}
                        onChange={(e) => setLoginIdentifier(e.target.value)}
                      />

                      <TextField
                        id="auth-password"
                        type="password"
                        label={bi('Kata Sandi', 'Password')}
                        placeholder="••••••••"
                        value={password}
                        error={fieldErrors.password}
                        onChange={(e) => setPassword(e.target.value)}
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-xs text-[#5A695E] cursor-pointer">
                          <input
                            id="auth-remember-me"
                            type="checkbox"
                            checked={rememberMe}
                            onChange={(e) => setRememberMe(e.target.checked)}
                            className="h-4 w-4 accent-[#174B3D]"
                          />
                          <span>{bi('Ingat sesi di perangkat ini', 'Keep session on this device')}</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setForgotEmail(
                              loginIdentifier.includes('@') ? loginIdentifier : ''
                            );
                            setShowRecovery(true);
                            onNavigate('forgot-password');
                          }}
                          className="text-xs font-semibold text-[#174B3D] hover:underline cursor-pointer"
                        >
                          {bi('Lupa Kata Sandi?', 'Forgot Password?')}
                        </button>
                      </div>
                    </>
                  )}

                  {authError ? (
                    <div
                      role="alert"
                      data-testid="auth-error-banner"
                      className={`rounded-[12px] border px-4 py-3 text-xs leading-relaxed ${
                        authError.kind === 'authentication_error'
                          ? 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                          : 'border-[#F5D6A7] bg-[#FEF7EC] text-[#8F5810]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        {authError.kind === 'network_error' ? (
                          <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        )}
                        <div className="space-y-1 min-w-0 flex-1">
                          <p className="font-semibold">
                            {language === 'en' ? authError.titleEn : authError.titleId}
                          </p>
                          <p>{language === 'en' ? authError.detailEn : authError.detailId}</p>
                          {authError.diagnosticCode ? (
                            <p className="font-mono text-[11px] opacity-90">
                              {bi('Kode', 'Code')}: {authError.diagnosticCode}
                            </p>
                          ) : null}
                          {authError.kind !== 'authentication_error' && onRefreshDatabaseStatus ? (
                            <button
                              type="button"
                              onClick={() => {
                                void onRefreshDatabaseStatus();
                              }}
                              disabled={dbChecking}
                              className="mt-1.5 inline-flex items-center gap-1.5 rounded-[8px] border border-current/25 bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#17211B] hover:bg-[#FAFFF4] disabled:opacity-60 cursor-pointer"
                            >
                              <RefreshCw
                                className={`h-3 w-3 ${dbChecking ? 'animate-spin' : ''}`}
                                aria-hidden="true"
                              />
                              {bi('Uji Koneksi Server', 'Test Server Connection')}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ) : null}

                  <Button type="submit" variant="primary" fullWidth size="lg" disabled={submitting}>
                    {submitting
                      ? bi('Memproses...', 'Authenticating...')
                      : isBootstrap
                        ? bi('Buat Akun Super Admin', 'Create Super Admin Account')
                        : isRegister
                          ? bi('Buat Akun Member', 'Create Member Account')
                          : bi('Masuk Sekarang', 'Sign In')}
                  </Button>
                </form>
              )}

              {isBootstrap ? (
                <div className="mt-4 flex items-start gap-2 rounded-[12px] bg-[#DDF2C5] px-3.5 py-2.5 text-xs text-[#28643B]">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {bi(
                      'Pengaturan satu kali: setelah Super Admin terdaftar, tab ini akan terkunci permanen.',
                      'One-time setup: once a Super Admin is registered, this setup tab locks permanently.'
                    )}
                  </span>
                </div>
              ) : (
                <p className="mt-4 text-xs leading-relaxed text-[#5A695E]">
                  {bi(
                    'Satu akun member DGOINKS (ID anggota otomatis) memberi akses belanja, pelacakan pesanan, serta pengajuan resmi Affiliate Reseller, DGOINKS Hub, dan Supplier di menu Kemitraan Saya setelah Anda masuk.',
                    'A single DGOINKS member account (sequential Member ID) unlocks shopping, order tracking, and official Affiliate Reseller, DGOINKS Hub, or Supplier applications inside Kemitraan Saya once signed in.'
                  )}
                </p>
              )}
            </Card>
          </div>

          {/* Right: Server-Enforced Role Access Architecture */}
          <div className="lg:col-span-7">
            <Card padding="lg" className="h-full">
              <div className="flex items-start justify-between gap-4 border-b border-[#DCE8D0] pb-4">
                <div>
                  <p className="text-sm font-semibold text-[#28643B]">
                    {bi('Tata Kelola Akses', 'Access Governance')}
                  </p>
                  <h2 className="mt-1 font-display text-xl font-bold text-[#17211B]">
                    {bi('Arsitektur Peran & RBAC Terkontrol Server', 'Server-Enforced Role & RBAC Architecture')}
                  </h2>
                </div>
                <Shield className="h-6 w-6 shrink-0 text-[#28643B]" aria-hidden="true" />
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {getLocalizedRoleArchitecture(language)
                  .filter((role) => role.code !== 'strategic_partner' && role.code !== 'distributor')
                  .map((role) => (
                  <div
                    key={role.code}
                    className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-bold text-[#17211B]">
                        {role.label}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-medium text-[#28643B]">
                      {role.tierGroup}
                      {' · '}
                      {role.publiclyRegistrable
                        ? bi('Standar Publik', 'Public Baseline')
                        : role.requiresAdminApproval
                          ? bi('Persetujuan Admin', 'Admin Controlled')
                          : bi('Akses Publik', 'Public Browsing')}
                    </p>
                    <p className="mt-2 text-xs leading-relaxed text-[#5A695E]">{role.summary}</p>
                  </div>
                ))}
              </div>

              <div className="mt-5 flex items-start gap-2.5 rounded-[12px] bg-[#DDF2C5] px-4 py-3 text-xs text-[#28643B]">
                <UserCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {bi(
                    'Kata sandi di-hash dengan Argon2id, sesi tersimpan pada cookie HTTP-only terenkripsi, Member ID dibuat secara otomatis, dan peran mitra/admin diverifikasi ketat di sisi server.',
                    'Passwords are hashed with Argon2id, sessions use encrypted HTTP-only cookies, Member IDs are assigned atomically, and privileged partner/admin roles are strictly enforced server-side.'
                  )}
                </span>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
