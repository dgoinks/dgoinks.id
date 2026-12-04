import { Camera, Check, Copy, KeyRound, MapPin, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  formatAccountStatusLabel,
  formatPartnerTierLabel,
  formatRoleLabel,
  validateAddressInput,
  type AddressRecord,
  type AppRoute,
  type AuthenticatedUser,
  type PartnerApplicationRecord,
} from '../../shared/ecosystem';
import { formatReviewStatusLabel, validateChangePasswordInput } from '../../shared/portal';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { TextAreaField, TextField } from '../ui/FormFields';
import { EmptyState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';
import { DigitalMemberCard } from './DigitalMemberCard';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch, setClientSessionToken } from '../../utils/sessionClient';

interface MemberOverviewPanelProps {
  user: AuthenticatedUser;
  addresses: AddressRecord[];
  applications: PartnerApplicationRecord[];
  onRefresh: () => Promise<void>;
  onUserUpdated: (user: AuthenticatedUser) => void;
  onNavigate: (route: AppRoute) => void;
  onVerifyNavigate?: (verificationToken: string) => void;
  onSwitchToPartnership?: () => void;
}

export function MemberOverviewPanel({
  user,
  addresses,
  applications,
  onRefresh,
  onUserUpdated,
  onNavigate,
  onVerifyNavigate,
  onSwitchToPartnership,
}: MemberOverviewPanelProps) {
  const { language, bi } = useLocalizedCopy();
  const [fullName, setFullName] = useState(user.fullName);
  const [phoneWhatsapp, setPhoneWhatsapp] = useState(user.phoneWhatsapp ?? '');
  const [preferredCity, setPreferredCity] = useState(user.customerProfile?.preferredCity ?? '');
  const [notes, setNotes] = useState(user.customerProfile?.notes ?? '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  // Password Change State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});
  const [pwFeedback, setPwFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Address form
  const [showAddrForm, setShowAddrForm] = useState(false);
  const [addrLabel, setAddrLabel] = useState('');
  const [recipientName, setRecipientName] = useState(user.fullName);
  const [addrPhone, setAddrPhone] = useState(user.phoneWhatsapp ?? '');
  const [streetLine, setStreetLine] = useState('');
  const [district, setDistrict] = useState('');
  const [city, setCity] = useState('');
  const [province, setProvince] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [addrErrors, setAddrErrors] = useState<Record<string, string>>({});
  const [addrSaving, setAddrSaving] = useState(false);

  const handleCopyMemberId = async () => {
    try {
      await navigator.clipboard.writeText(user.memberId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    setProfileFeedback(null);
    try {
      const res = await apiFetch('/api/portal/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ fullName, phoneWhatsapp, preferredCity, notes }),
      });
      const data = await res.json();
      if (res.ok && data.user) {
        onUserUpdated(data.user);
        setProfileFeedback({
          type: 'success',
          message: bi('Detail profil berhasil disimpan ke Turso.', 'Profile details saved to Turso.'),
        });
      } else {
        setProfileFeedback({
          type: 'error',
          message: data.message ?? bi('Profil gagal diperbarui.', 'Unable to update profile.'),
        });
      }
    } catch {
      setProfileFeedback({
        type: 'error',
        message: bi('Terjadi gangguan jaringan saat memperbarui profil.', 'Network error updating profile.'),
      });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarUploading(true);
    setProfileFeedback(null);

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error(bi('Gagal membaca berkas foto.', 'Unable to read photo file.')));
        reader.readAsDataURL(file);
      });

      const uploadRes = await apiFetch('/api/media/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          dataUrl,
          originalFilename: file.name,
          mimeType: file.type,
          entityType: 'profile',
          entityId: user.id,
          allowLocalFallback: true,
        }),
      });
      const uploadData = await uploadRes.json();
      if (!uploadRes.ok || !uploadData.secureUrl) {
        setProfileFeedback({
          type: 'error',
          message: uploadData.message ?? bi('Unggahan foto profil gagal.', 'Profile photo upload failed.'),
        });
        return;
      }

      const patchRes = await apiFetch('/api/portal/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          fullName,
          phoneWhatsapp,
          preferredCity,
          notes,
          profilePhotoUrl: uploadData.secureUrl,
        }),
      });
      const patchData = await patchRes.json();
      if (patchRes.ok && patchData.user) {
        onUserUpdated(patchData.user);
        setProfileFeedback({
          type: 'success',
          message:
            uploadData.storageProvider === 'cloudinary'
              ? bi('Foto profil berhasil diunggah ke Cloudinary.', 'Profile photo uploaded to Cloudinary.')
              : bi('Foto profil berhasil disimpan.', 'Profile photo saved.'),
        });
      } else {
        setProfileFeedback({
          type: 'error',
          message: patchData.message ?? bi('Gagal menautkan foto profil.', 'Unable to save profile photo.'),
        });
      }
    } catch {
      setProfileFeedback({
        type: 'error',
        message: bi('Terjadi gangguan saat mengunggah foto profil.', 'Network error uploading profile photo.'),
      });
    } finally {
      setAvatarUploading(false);
      e.target.value = '';
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwErrors({});
    setPwFeedback(null);

    const validation = validateChangePasswordInput({
      currentPassword,
      newPassword,
      confirmNewPassword,
    });
    if (!validation.valid) {
      setPwErrors(validation.errors as Record<string, string>);
      return;
    }

    setPwSaving(true);
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmNewPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.errors) setPwErrors(data.errors);
        setPwFeedback({
          type: 'error',
          message: data.message ?? bi('Kata sandi gagal diperbarui.', 'Unable to update password.'),
        });
        return;
      }
      if (typeof data.sessionToken === 'string') {
        setClientSessionToken(data.sessionToken);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwFeedback({
        type: 'success',
        message:
          data.message ??
          bi(
            'Kata sandi diperbarui dan sesi perangkat sebelumnya telah dikeluarkan.',
            'Password updated and previous sessions invalidated.'
          ),
      });
    } catch {
      setPwFeedback({
        type: 'error',
        message: bi('Terjadi gangguan jaringan saat memperbarui kata sandi.', 'Network error updating password.'),
      });
    } finally {
      setPwSaving(false);
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddrErrors({});
    const payload = {
      label: addrLabel,
      recipientName,
      phoneWhatsapp: addrPhone,
      streetLine,
      district,
      city,
      province,
      postalCode,
    };
    const check = validateAddressInput(payload);
    if (!check.valid) {
      setAddrErrors(check.errors as Record<string, string>);
      return;
    }

    setAddrSaving(true);
    try {
      const res = await apiFetch('/api/portal/addresses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok) {
        setAddrLabel('');
        setStreetLine('');
        setDistrict('');
        setCity('');
        setProvince('');
        setPostalCode('');
        setShowAddrForm(false);
        await onRefresh();
      } else if (data.errors) {
        setAddrErrors(data.errors);
      }
    } finally {
      setAddrSaving(false);
    }
  };

  const handleSetDefaultAddress = async (id: string) => {
    await apiFetch(`/api/portal/addresses/${id}/default`, {
      method: 'PATCH',
      credentials: 'same-origin',
    });
    await onRefresh();
  };

  const handleDeleteAddress = async (id: string) => {
    await apiFetch(`/api/portal/addresses/${id}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      {/* Member Identity & Referral Summary */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card padding="md">
          <p className="text-xs font-medium text-[#5A695E]">{bi('Member ID Resmi', 'Official Member ID')}</p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <p
              data-testid="overview-member-id"
              className="font-mono text-lg font-bold tabular-nums text-[#28643B]"
            >
              {user.memberId}
            </p>
            <button
              type="button"
              onClick={handleCopyMemberId}
              aria-label={bi('Salin Member ID', 'Copy Member ID')}
              className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 text-[11px] font-medium text-[#28643B] hover:bg-[#DDF2C5] cursor-pointer"
            >
              {copiedId ? (
                <>
                  <Check className="h-3 w-3" aria-hidden="true" />
                  <span>{bi('Tersalin', 'Copied')}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>{bi('Salin', 'Copy')}</span>
                </>
              )}
            </button>
          </div>
          <p className="mt-1 text-xs text-[#5A695E]">
            {bi('Terdaftar sejak', 'Since')} {user.createdAt.slice(0, 10)}
          </p>
        </Card>

        <Card padding="md">
          <p className="text-xs font-medium text-[#5A695E]">{bi('Kategori Akun', 'Assigned Category')}</p>
          <p className="mt-1 font-display text-base font-bold text-[#17211B]">
            {formatRoleLabel(user.roleCode, user.roleLabel, language)}
          </p>
          <p className="mt-1 text-xs text-[#5A695E]">
            {bi('Status Akun:', 'Account:')}{' '}
            <span className="font-medium text-[#28643B]">
              {formatAccountStatusLabel(user.accountStatus, language)}
            </span>
          </p>
        </Card>

        <Card padding="md">
          <p className="text-xs font-medium text-[#5A695E]">{bi('Verifikasi Email', 'Email Verification')}</p>
          <p className="mt-1 font-display text-base font-bold text-[#17211B]">
            {user.emailVerified ? bi('Terverifikasi', 'Verified') : bi('Menunggu', 'Pending')}
          </p>
          <p className="mt-1 text-xs text-[#5A695E]">
            {user.emailVerified
              ? bi('Email telah terkonfirmasi', 'Email confirmed')
              : bi('Penyedia email belum dikonfigurasi', 'Email provider not configured yet')}
          </p>
        </Card>

        <Card padding="md">
          <p className="text-xs font-medium text-[#5A695E]">{bi('Atribusi Referral Langsung', 'Direct Referral Attribution')}</p>
          <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#17211B]">
            {user.directReferralCount}
          </p>
          <p className="mt-1 text-xs text-[#5A695E]">
            {user.referredByMemberId
              ? bi(`Direferensikan oleh ${user.referredByMemberId}`, `Referred by ${user.referredByMemberId}`)
              : bi('Catatan langsung saja (tanpa MLM)', 'Direct record only (no MLM)')}
          </p>
        </Card>
      </div>

      {/* Digital Member Card with QR + PNG + Print */}
      <DigitalMemberCard
        user={user}
        onVerifyNavigate={onVerifyNavigate}
        onNavigate={onNavigate}
      />

      {/* Profile Settings */}
      <Card padding="lg" className="no-print">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-full border border-[#DCE8D0] bg-[#DDF2C5] flex items-center justify-center">
              {user.profilePhotoUrl ? (
                <img
                  src={user.profilePhotoUrl}
                  alt={user.fullName}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="font-display text-lg font-bold text-[#28643B]">
                  {user.fullName.charAt(0).toUpperCase()}
                </span>
              )}
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#17211B]">
                {bi('Informasi Profil Member', 'Member Profile Information')}
              </h2>
              <p className="mt-0.5 text-xs text-[#5A695E]">
                {bi('Masuk sebagai', 'Signed in as')}{' '}
                <span className="font-medium text-[#17211B]">{user.email}</span>
                {' · '}
                Member ID{' '}
                <span className="font-mono font-semibold text-[#28643B]">{user.memberId}</span>{' '}
                ({bi('baca-saja', 'read-only')})
              </p>
            </div>
          </div>

          <label className="inline-flex h-9 items-center gap-2 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 text-xs font-semibold text-[#28643B] hover:bg-[#DDF2C5] cursor-pointer">
            <Camera className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {avatarUploading
                ? bi('Mengunggah...', 'Uploading...')
                : bi('Ganti Foto Profil', 'Upload Profile Photo')}
            </span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={avatarUploading}
              onChange={handleAvatarUpload}
              className="sr-only"
              data-testid="member-avatar-input"
            />
          </label>
        </div>

        <form onSubmit={handleSaveProfile} className="mt-5 grid gap-4 sm:grid-cols-2">
          <TextField
            id="profile-fullname"
            label={bi('Nama Lengkap', 'Full Name')}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
          <TextField
            id="profile-whatsapp"
            label={bi('Nomor HP / WhatsApp', 'Mobile / WhatsApp Number')}
            placeholder="+62..."
            value={phoneWhatsapp}
            onChange={(e) => setPhoneWhatsapp(e.target.value)}
          />
          <TextField
            id="profile-city"
            label={bi('Kota / Wilayah Pilihan', 'Preferred City / Region')}
            placeholder={bi('Contoh: Bandung, Jawa Barat', 'e.g. Bandung, Jawa Barat')}
            value={preferredCity}
            onChange={(e) => setPreferredCity(e.target.value)}
          />
          <TextAreaField
            id="profile-notes"
            label={bi('Preferensi / Catatan Member', 'Member Preferences / Notes')}
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-1">
            {profileFeedback ? (
              <p
                role={profileFeedback.type === 'error' ? 'alert' : 'status'}
                className={`text-xs font-medium ${
                  profileFeedback.type === 'success' ? 'text-[#28643B]' : 'text-[#9F303F]'
                }`}
              >
                {profileFeedback.message}
              </p>
            ) : (
              <span />
            )}
            <Button type="submit" variant="primary" size="sm" disabled={profileSaving}>
              {profileSaving ? bi('Menyimpan...', 'Saving...') : bi('Simpan Profil', 'Save Profile')}
            </Button>
          </div>
        </form>
      </Card>

      {/* Change Password Security Card */}
      <Card padding="lg" className="no-print">
        <div className="flex items-start gap-2.5">
          <KeyRound className="mt-0.5 h-5 w-5 text-[#28643B] shrink-0" aria-hidden="true" />
          <div>
            <h2 className="font-display text-lg font-bold text-[#17211B]">
              {bi('Kata Sandi & Keamanan Sesi', 'Password & Session Security')}
            </h2>
            <p className="mt-0.5 text-xs text-[#5A695E]">
              {bi(
                'Mengubah kata sandi akan otomatis mengeluarkan sesi login pada perangkat lain.',
                'Changing your password invalidates previous browser sessions across devices.'
              )}
            </p>
          </div>
        </div>

        <form onSubmit={handleChangePassword} className="mt-5 grid gap-4 sm:grid-cols-3" noValidate>
          <TextField
            id="pw-current"
            type="password"
            label={bi('Kata Sandi Saat Ini', 'Current Password')}
            value={currentPassword}
            error={pwErrors.currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
          <TextField
            id="pw-new"
            type="password"
            label={bi('Kata Sandi Baru', 'New Password')}
            placeholder={bi('8+ karakter, huruf besar, kecil & angka', '8+ chars, upper, lower & digit')}
            value={newPassword}
            error={pwErrors.newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <TextField
            id="pw-confirm"
            type="password"
            label={bi('Konfirmasi Kata Sandi Baru', 'Confirm New Password')}
            value={confirmNewPassword}
            error={pwErrors.confirmNewPassword}
            onChange={(e) => setConfirmNewPassword(e.target.value)}
          />
          <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
            {pwFeedback ? (
              <p
                role={pwFeedback.type === 'error' ? 'alert' : 'status'}
                className={`text-xs font-medium ${
                  pwFeedback.type === 'success' ? 'text-[#28643B]' : 'text-[#9F303F]'
                }`}
              >
                {pwFeedback.message}
              </p>
            ) : (
              <span />
            )}
            <Button type="submit" variant="outline" size="sm" disabled={pwSaving}>
              {pwSaving ? bi('Memperbarui...', 'Updating...') : bi('Perbarui Kata Sandi', 'Update Password')}
            </Button>
          </div>
        </form>
      </Card>

      {/* Delivery Addresses */}
      <Card padding="lg" className="no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#17211B]">
              {bi('Alamat Pengiriman', 'Delivery Addresses')}
            </h2>
            <p className="mt-0.5 text-xs text-[#5A695E]">
              {bi(
                'Kelola alamat penerima tersimpan untuk pemesanan Anda.',
                'Manage your saved recipient addresses in Turso.'
              )}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowAddrForm((prev) => !prev)}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>
              {showAddrForm ? bi('Tutup Formulir', 'Close Form') : bi('Tambah Alamat', 'Add Address')}
            </span>
          </Button>
        </div>

        {showAddrForm ? (
          <form
            onSubmit={handleAddAddress}
            className="mt-5 grid gap-3 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:grid-cols-2"
          >
            <TextField
              id="addr-label"
              label={bi('Label Alamat', 'Address Label')}
              placeholder={bi('Rumah / Kantor / Toko', 'Home / Office / Store')}
              value={addrLabel}
              error={addrErrors.label}
              onChange={(e) => setAddrLabel(e.target.value)}
            />
            <TextField
              id="addr-recipient"
              label={bi('Nama Penerima', 'Recipient Name')}
              value={recipientName}
              error={addrErrors.recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
            />
            <TextField
              id="addr-phone"
              label={bi('HP / WhatsApp', 'Phone / WhatsApp')}
              value={addrPhone}
              error={addrErrors.phoneWhatsapp}
              onChange={(e) => setAddrPhone(e.target.value)}
            />
            <TextField
              id="addr-district"
              label={bi('Kecamatan', 'District (Kecamatan)')}
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
            />
            <div className="sm:col-span-2">
              <TextField
                id="addr-street"
                label={bi('Alamat Jalan', 'Street Address')}
                placeholder={bi('Nama jalan, nomor rumah/gedung', 'Street name, house/building number')}
                value={streetLine}
                error={addrErrors.streetLine}
                onChange={(e) => setStreetLine(e.target.value)}
              />
            </div>
            <TextField
              id="addr-city"
              label={bi('Kota / Kabupaten', 'City / Regency')}
              value={city}
              error={addrErrors.city}
              onChange={(e) => setCity(e.target.value)}
            />
            <TextField
              id="addr-province"
              label={bi('Provinsi', 'Province')}
              value={province}
              error={addrErrors.province}
              onChange={(e) => setProvince(e.target.value)}
            />
            <TextField
              id="addr-postal"
              label={bi('Kode Pos', 'Postal Code')}
              value={postalCode}
              onChange={(e) => setPostalCode(e.target.value)}
            />
            <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
              <Button type="submit" variant="primary" size="sm" disabled={addrSaving}>
                {addrSaving ? bi('Menyimpan...', 'Saving...') : bi('Simpan Alamat', 'Save Address')}
              </Button>
            </div>
          </form>
        ) : null}

        <div className="mt-5">
          {addresses.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Alamat Tersimpan', 'No Saved Addresses Yet')}
              description={bi(
                'Tambahkan alamat pengiriman atau titik koordinasi pengambilan agar tersimpan aman di akun Anda.',
                'Add a shipping or pickup coordination address to store it securely in your Turso account.'
              )}
            />
          ) : (
            <div className="divide-y divide-[#DCE8D0] rounded-[14px] border border-[#DCE8D0]">
              {addresses.map((addr) => (
                <div
                  key={addr.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#17211B]">
                      <MapPin className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                      <span>{addr.label}</span>
                      {addr.isDefault ? (
                        <StatusBadge tone="success" label={bi('Utama', 'Default')} />
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs font-medium text-[#17211B]">
                      {addr.recipientName} · {addr.phoneWhatsapp}
                    </p>
                    <p className="mt-0.5 text-xs text-[#5A695E]">
                      {addr.streetLine}
                      {addr.district ? `, ${addr.district}` : ''}, {addr.city}, {addr.province}{' '}
                      {addr.postalCode ?? ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!addr.isDefault ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleSetDefaultAddress(addr.id)}
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{bi('Jadikan Utama', 'Set Default')}</span>
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={bi(`Hapus alamat ${addr.label}`, `Delete address ${addr.label}`)}
                      onClick={() => handleDeleteAddress(addr.id)}
                    >
                      <Trash2 className="h-4 w-4 text-[#9F303F]" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* My Partner Applications & Approval History */}
      <Card padding="lg" className="no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#17211B]">
              {bi('Status Pengajuan Kemitraan', 'Partner Application Status')}
            </h2>
            <p className="mt-0.5 text-xs text-[#5A695E]">
              {bi(
                `Pantau progres peninjauan administratif dan riwayat keputusan untuk ${user.memberId}.`,
                `Track administrative review status and decision timeline for ${user.memberId}.`
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {user.roleCode === 'customer_member' ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => (onSwitchToPartnership ? onSwitchToPartnership() : onNavigate('portal'))}
              >
                {bi('Daftar Menjadi Affiliate Reseller', 'Apply for Affiliate Reseller')}
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              onClick={() => (onSwitchToPartnership ? onSwitchToPartnership() : onNavigate('portal'))}
            >
              {bi('Buka Kemitraan Saya', 'Open My Partnerships')}
            </Button>
          </div>
        </div>

        <div className="mt-4">
          {applications.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Pengajuan Kemitraan', 'No Applications Submitted')}
              description={bi(
                'Akun Pelanggan Terdaftar / Member tidak otomatis mendapat hak istimewa mitra. Ajukan kemitraan kapan pun Anda siap.',
                'Registered Customer / Member accounts do not automatically receive partner privileges. Apply when ready.'
              )}
            />
          ) : (
            <div className="divide-y divide-[#DCE8D0] rounded-[14px] border border-[#DCE8D0]">
              {applications.map((app) => (
                <div key={app.id} className="p-4 space-y-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-semibold text-[#17211B]">
                        {app.companyOrStoreName}
                      </p>
                      <p className="mt-0.5 text-xs text-[#5A695E]">
                        {bi('Kategori:', 'Tier:')} {formatPartnerTierLabel(app.partnershipTier, language)} ·{' '}
                        {app.cityProvince}
                        {app.district ? ` (${app.district})` : ''}
                      </p>
                      {app.reviewNotes ? (
                        <p className="mt-1 text-xs text-[#28643B]">
                          {bi('Catatan tinjauan:', 'Review note:')} {app.reviewNotes}
                        </p>
                      ) : null}
                    </div>
                    <StatusBadge
                      tone={
                        app.reviewStatus === 'approved'
                          ? 'success'
                          : app.reviewStatus === 'rejected'
                            ? 'error'
                            : 'warning'
                      }
                      label={formatReviewStatusLabel(app.reviewStatus, language)}
                    />
                  </div>

                  {app.history && app.history.length > 0 ? (
                    <div className="border-t border-[#DCE8D0] pt-2.5 space-y-1.5">
                      <p className="text-[11px] font-semibold text-[#5A695E]">
                        {bi('Riwayat Peninjauan', 'Review Timeline')}
                      </p>
                      {app.history.map((h) => (
                        <div
                          key={h.id}
                          className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A695E]"
                        >
                          <span className="flex items-center gap-1.5">
                            <ShieldCheck
                              className="h-3.5 w-3.5 text-[#28643B]"
                              aria-hidden="true"
                            />
                            <span className="font-medium text-[#17211B]">
                              {formatReviewStatusLabel(h.toStatus, language)}
                            </span>
                            {h.decisionReason ? ` — ${h.decisionReason}` : ''}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums">
                            {h.createdAt.slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
