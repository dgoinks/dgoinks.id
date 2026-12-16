import {
  ArrowLeft,
  BadgeCheck,
  Bell,
  Briefcase,
  Camera,
  Check,
  ChevronRight,
  Handshake,
  Heart,
  HelpCircle,
  KeyRound,
  LogOut,
  MapPin,
  Plus,
  Receipt,
  Trash2,
  UserCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  formatAccountStatusLabel,
  formatRoleLabel,
  validateAddressInput,
  type AddressRecord,
  type AppRoute,
  type AuthenticatedUser,
} from '../../../shared/ecosystem';
import { validateChangePasswordInput } from '../../../shared/portal';
import type { WorkspaceMembershipOption } from '../../../shared/unifiedPartnership';
import { useLocalizedCopy } from '../../../utils/languageContext';
import { apiFetch, setClientSessionToken } from '../../../utils/sessionClient';
import { NotificationCenterView } from '../../notifications/NotificationCenterView';
import { Button } from '../../ui/Button';
import { TextAreaField, TextField } from '../../ui/FormFields';
import { EmptyState } from '../../ui/StateViews';
import { StatusBadge } from '../../ui/StatusBadge';
import { DigitalMemberCard } from '../DigitalMemberCard';
import { KemitraanSayaPanel } from '../KemitraanSayaPanel';
import type { CustomerMemberTabKey } from './CustomerHomeView';

export type CustomerAccountSection =
  | 'menu'
  | 'profile'
  | 'digital_card'
  | 'addresses'
  | 'notifications'
  | 'kemitraan_saya'
  | 'affiliate_door'
  | 'hub_door'
  | 'help'
  | 'security';

interface CustomerAccountHubViewProps {
  user: AuthenticatedUser;
  section: CustomerAccountSection;
  addresses: AddressRecord[];
  unreadNotifCount: number;
  wishlistCount: number;
  availableWorkspaces: WorkspaceMembershipOption[];
  onChangeSection: (section: CustomerAccountSection) => void;
  onSwitchMainTab: (tab: CustomerMemberTabKey) => void;
  onSwitchWorkspace?: (roleCode: string) => void;
  onUserUpdated: (user: AuthenticatedUser) => void;
  onRefreshAll: () => Promise<void>;
  onUnreadNotifCountChange?: (count: number) => void;
  onVerifyNavigate?: (verificationToken: string) => void;
  onNavigate: (route: AppRoute) => void;
  onLogout: () => Promise<void>;
}

export function CustomerAccountHubView({
  user,
  section,
  addresses,
  unreadNotifCount,
  wishlistCount,
  availableWorkspaces,
  onChangeSection,
  onSwitchMainTab,
  onSwitchWorkspace,
  onUserUpdated,
  onRefreshAll,
  onUnreadNotifCountChange,
  onVerifyNavigate,
  onNavigate,
  onLogout,
}: CustomerAccountHubViewProps) {
  const { language, bi } = useLocalizedCopy();

  // Profile form state
  const [fullName, setFullName] = useState(user.fullName);
  const [email, setEmail] = useState(user.email);
  const [phoneWhatsapp, setPhoneWhatsapp] = useState(user.phoneWhatsapp ?? '');
  const [streetAddress, setStreetAddress] = useState(user.userProfile?.streetAddress ?? '');
  const [profileDistrict, setProfileDistrict] = useState(user.userProfile?.district ?? '');
  const [preferredCity, setPreferredCity] = useState(
    user.userProfile?.city ?? user.customerProfile?.preferredCity ?? ''
  );
  const [profileProvince, setProfileProvince] = useState(user.userProfile?.province ?? '');
  const [profilePostalCode, setProfilePostalCode] = useState(user.userProfile?.postalCode ?? '');
  const [notes, setNotes] = useState(user.userProfile?.bio ?? user.customerProfile?.notes ?? '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    setFullName(user.fullName);
    setEmail(user.email);
    setPhoneWhatsapp(user.phoneWhatsapp ?? '');
    setStreetAddress(user.userProfile?.streetAddress ?? '');
    setProfileDistrict(user.userProfile?.district ?? '');
    setPreferredCity(user.userProfile?.city ?? user.customerProfile?.preferredCity ?? '');
    setProfileProvince(user.userProfile?.province ?? '');
    setProfilePostalCode(user.userProfile?.postalCode ?? '');
    setNotes(user.userProfile?.bio ?? user.customerProfile?.notes ?? '');
  }, [user]);

  // Address form state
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

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});
  const [pwFeedback, setPwFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const partnerWorkspaces = availableWorkspaces.filter((w) => w.roleCode !== 'customer_member');

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    setProfileFeedback(null);
    try {
      const res = await apiFetch('/api/portal/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          fullName,
          email,
          phoneWhatsapp,
          streetAddress,
          district: profileDistrict,
          city: preferredCity,
          preferredCity,
          province: profileProvince,
          postalCode: profilePostalCode,
          notes,
        }),
      });
      const data = await res.json();
      if (res.ok && data.user) {
        onUserUpdated(data.user);
        setProfileFeedback({
          type: 'success',
          message:
            data.message ??
            bi('Detail profil berhasil disimpan.', 'Profile details updated.'),
        });
      } else {
        setProfileFeedback({
          type: 'error',
          message: data.message ?? bi('Gagal memperbarui profil.', 'Unable to update profile.'),
        });
      }
    } catch {
      setProfileFeedback({
        type: 'error',
        message: bi('Gangguan jaringan saat menyimpan profil.', 'Network error saving profile.'),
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
        reader.onerror = () => reject(new Error(bi('Gagal membaca file foto.', 'Failed reading file.')));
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
          message: uploadData.message ?? bi('Unggahan foto profil gagal.', 'Avatar upload failed.'),
        });
        return;
      }
      const patchRes = await apiFetch('/api/portal/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          fullName,
          email,
          phoneWhatsapp,
          streetAddress,
          district: profileDistrict,
          city: preferredCity,
          preferredCity,
          province: profileProvince,
          postalCode: profilePostalCode,
          notes,
          profilePhotoUrl: uploadData.secureUrl,
        }),
      });
      const patchData = await patchRes.json();
      if (patchRes.ok && patchData.user) {
        onUserUpdated(patchData.user);
        setProfileFeedback({
          type: 'success',
          message: bi('Foto profil berhasil diperbarui.', 'Profile photo saved.'),
        });
      }
    } finally {
      setAvatarUploading(false);
      e.target.value = '';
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
        await onRefreshAll();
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
    await onRefreshAll();
  };

  const handleDeleteAddress = async (id: string) => {
    await apiFetch(`/api/portal/addresses/${id}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    await onRefreshAll();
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
        body: JSON.stringify({ currentPassword, newPassword, confirmNewPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.errors) setPwErrors(data.errors);
        setPwFeedback({
          type: 'error',
          message: data.message ?? bi('Gagal mengubah kata sandi.', 'Password update failed.'),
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
        message: data.message ?? bi('Kata sandi berhasil diperbarui.', 'Password updated.'),
      });
    } finally {
      setPwSaving(false);
    }
  };

  if (section === 'menu') {
    return (
      <div className="space-y-4" data-testid="customer-account-menu">
        {/* Identity Header */}
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 flex items-center gap-3.5">
          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-[14px] border border-[#CBE7BA] bg-[#EAF6E5] flex items-center justify-center">
            {user.profilePhotoUrl ? (
              <img src={user.profilePhotoUrl} alt={user.fullName} className="h-full w-full object-cover" />
            ) : (
              <span className="font-display text-xl font-bold text-[#174B3D]">
                {user.fullName.slice(0, 1).toUpperCase()}
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-bold text-[#171A18] truncate">
              {user.fullName}
            </h2>
            <p className="text-xs text-[#68716B] truncate">{user.email}</p>
            <p className="mt-0.5 font-mono text-xs font-semibold text-[#174B3D] tabular-nums">
              {user.memberId} · {formatRoleLabel(user.roleCode, user.roleLabel, language)}
            </p>
          </div>
          <StatusBadge
            tone={user.accountStatus === 'active' ? 'success' : 'warning'}
            label={formatAccountStatusLabel(user.accountStatus, language)}
          />
        </section>

        {/* Conditional Partner Switcher (ONLY if user holds active partner role) */}
        {partnerWorkspaces.length > 0 && onSwitchWorkspace ? (
          <section className="rounded-[18px] border border-[#CBE7BA] bg-[#EAF6E5] overflow-hidden">
            <p className="px-4 pt-3 pb-1.5 text-[11px] font-bold tracking-wide text-[#174B3D]">
              {bi('RUANG KERJA MITRA AKTIF', 'ACTIVE PARTNER WORKSPACES')}
            </p>
            <div className="divide-y divide-[#CBE7BA]">
              {partnerWorkspaces.map((ws) => (
                <button
                  key={ws.roleCode}
                  type="button"
                  onClick={() => onSwitchWorkspace(ws.roleCode)}
                  className="flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left hover:bg-[#DDF2C5]/60 cursor-pointer"
                >
                  <span className="flex items-center gap-3 text-sm font-semibold text-[#174B3D]">
                    <Briefcase className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {ws.roleCode === 'reseller'
                        ? bi('Masuk ke Virtual Office Reseller', 'Enter Reseller Virtual Office')
                        : language === 'id'
                          ? ws.labelId
                          : ws.labelEn}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-[#174B3D]" />
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {/* Group 1: Profil & Identitas */}
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-hidden">
          <p className="px-4 pt-3.5 pb-2 text-[11px] font-bold tracking-wide text-[#68716B]">
            {bi('RUANG ANGGOTA & IDENTITAS', 'MEMBER SPACE & IDENTITY')}
          </p>
          <div className="divide-y divide-[#E7EBE8]">
            <button
              type="button"
              onClick={() => onSwitchMainTab('beranda')}
              className="flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left hover:bg-[#F8FAF8] cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-[#171A18]">
                <BadgeCheck className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                <span>{bi('Beranda', 'Home')}</span>
              </span>
              <ChevronRight className="h-4 w-4 text-[#68716B]" />
            </button>
            <button
              type="button"
              onClick={() => onChangeSection('profile')}
              className="flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left hover:bg-[#F8FAF8] cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-[#171A18]">
                <UserCircle className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                <span>{bi('Profil Saya', 'My Profile')}</span>
              </span>
              <ChevronRight className="h-4 w-4 text-[#68716B]" />
            </button>
            <button
              type="button"
              onClick={() => onChangeSection('digital_card')}
              className="flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left hover:bg-[#F8FAF8] cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-[#171A18]">
                <BadgeCheck className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                <span>{bi('Kartu Digital Member', 'Digital Member Card')}</span>
              </span>
              <ChevronRight className="h-4 w-4 text-[#68716B]" />
            </button>
            <button
              type="button"
              onClick={() => onChangeSection('addresses')}
              className="flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left hover:bg-[#F8FAF8] cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-[#171A18]">
                <MapPin className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                <span>{bi('Alamat Saya', 'My Addresses')}</span>
              </span>
              <span className="flex items-center gap-2 text-xs text-[#68716B] tabular-nums">
                {addresses.length}
                <ChevronRight className="h-4 w-4 text-[#68716B]" />
              </span>
            </button>
          </div>
        </section>

        {/* Group 2: Transaksi & Notifikasi */}
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-hidden">
          <p className="px-4 pt-3.5 pb-2 text-[11px] font-bold tracking-wide text-[#68716B]">
            {bi('PESANAN & AKTIVITAS', 'ORDERS & ACTIVITY')}
          </p>
          <div className="divide-y divide-[#E7EBE8]">
            <button
              type="button"
              onClick={() => onSwitchMainTab('pesanan')}
              className="flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left hover:bg-[#F8FAF8] cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-[#171A18]">
                <Receipt className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                <span>{bi('Riwayat Pesanan', 'Order History')}</span>
              </span>
              <ChevronRight className="h-4 w-4 text-[#68716B]" />
            </button>
            <button
              type="button"
              onClick={() => onSwitchMainTab('favorit')}
              className="flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left hover:bg-[#F8FAF8] cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-[#171A18]">
                <Heart className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                <span>{bi('Wishlist', 'Wishlist')}</span>
              </span>
              <span className="flex items-center gap-2 text-xs text-[#68716B] tabular-nums">
                {wishlistCount}
                <ChevronRight className="h-4 w-4 text-[#68716B]" />
              </span>
            </button>
            <button
              type="button"
              onClick={() => onChangeSection('notifications')}
              className="flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left hover:bg-[#F8FAF8] cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-[#171A18]">
                <Bell className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                <span>{bi('Notifikasi', 'Notifications')}</span>
              </span>
              <span className="flex items-center gap-2">
                {unreadNotifCount > 0 ? (
                  <span className="rounded-[6px] bg-[#174B3D] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#8FD85B]">
                    {unreadNotifCount}
                  </span>
                ) : null}
                <ChevronRight className="h-4 w-4 text-[#68716B]" />
              </span>
            </button>
          </div>
        </section>

        {/* Group 3: Pintu Kemitraan, Bantuan & Pengaturan Akun */}
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-hidden">
          <p className="px-4 pt-3.5 pb-2 text-[11px] font-bold tracking-wide text-[#68716B]">
            {bi('PINTU KEMITRAAN & AKUN', 'PARTNERSHIPS & ACCOUNT')}
          </p>
          <div className="divide-y divide-[#E7EBE8]">
            <button
              type="button"
              onClick={() => onChangeSection('affiliate_door')}
              className="flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left hover:bg-[#F8FAF8] cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-[#171A18]">
                <Handshake className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                <span>{bi('Affiliate Reseller', 'Affiliate Reseller')}</span>
              </span>
              <ChevronRight className="h-4 w-4 text-[#68716B]" />
            </button>
            <button
              type="button"
              onClick={() => onChangeSection('hub_door')}
              className="flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left hover:bg-[#F8FAF8] cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-[#171A18]">
                <Briefcase className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                <span>{bi('Kemitraan DGOINKS HUB', 'DGOINKS HUB Partnership')}</span>
              </span>
              <ChevronRight className="h-4 w-4 text-[#68716B]" />
            </button>
            <button
              type="button"
              onClick={() => onChangeSection('kemitraan_saya')}
              className="flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left hover:bg-[#F8FAF8] cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-[#171A18]">
                <Handshake className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                <span>{bi('Semua Kemitraan Saya', 'All My Partnerships')}</span>
              </span>
              <ChevronRight className="h-4 w-4 text-[#68716B]" />
            </button>
            <button
              type="button"
              onClick={() => onChangeSection('help')}
              className="flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left hover:bg-[#F8FAF8] cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-[#171A18]">
                <HelpCircle className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                <span>{bi('Pusat Bantuan', 'Help Center')}</span>
              </span>
              <ChevronRight className="h-4 w-4 text-[#68716B]" />
            </button>
            <button
              type="button"
              onClick={() => onChangeSection('security')}
              className="flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left hover:bg-[#F8FAF8] cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-[#171A18]">
                <KeyRound className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                <span>{bi('Pengaturan Akun', 'Account Settings')}</span>
              </span>
              <ChevronRight className="h-4 w-4 text-[#68716B]" />
            </button>
          </div>
        </section>

        {/* Logout */}
        <button
          type="button"
          onClick={() => void onLogout()}
          className="flex w-full min-h-[48px] items-center justify-center gap-2 rounded-[14px] border border-[#F4CCD1] bg-[#FFFFFF] px-4 py-3 text-sm font-semibold text-[#9F303F] hover:bg-[#FCEEEF] cursor-pointer"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span>{bi('Keluar', 'Sign Out')}</span>
        </button>
      </div>
    );
  }

  // Subviews inside Akun
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 lg:hidden">
        <button
          type="button"
          onClick={() => onChangeSection('menu')}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#174B3D] cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{bi('Kembali ke Menu Akun', 'Back to Account Menu')}</span>
        </button>
      </div>

      {section === 'profile' ? (
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-6 space-y-5" data-testid="member-profile-section">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-full border border-[#CBE7BA] bg-[#EAF6E5] flex items-center justify-center">
                {user.profilePhotoUrl ? (
                  <img src={user.profilePhotoUrl} alt={user.fullName} className="h-full w-full object-cover" />
                ) : (
                  <span className="font-display text-lg font-bold text-[#174B3D]">
                    {user.fullName.charAt(0).toUpperCase()}
                  </span>
                )}
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-[#171A18]">
                  {bi('Profil Saya', 'My Profile')}
                </h2>
                <p className="text-xs text-[#68716B]">
                  {user.email} · <span className="font-mono font-semibold text-[#174B3D]">{user.memberId}</span>
                </p>
              </div>
            </div>

            <label className="inline-flex min-h-[38px] items-center gap-2 rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer">
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{avatarUploading ? bi('Mengunggah...', 'Uploading...') : bi('Ganti Foto', 'Upload Photo')}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={avatarUploading}
                onChange={handleAvatarUpload}
                className="sr-only"
              />
            </label>
          </div>

          {/* Read-only Identity & Account Status Summary */}
          <div className="grid gap-3 rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 sm:grid-cols-3 text-xs">
            <div>
              <p className="font-semibold text-[#68716B]">{bi('ID Member (Permanen)', 'Member ID (Immutable)')}</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#174B3D]">{user.memberId}</p>
            </div>
            <div>
              <p className="font-semibold text-[#68716B]">{bi('Peran Saat Ini', 'Current Role')}</p>
              <p className="mt-0.5 font-semibold text-[#171A18]">
                {formatRoleLabel(user.roleCode, user.roleLabel, language)}
              </p>
            </div>
            <div>
              <p className="font-semibold text-[#68716B]">{bi('Tanggal Bergabung', 'Joined Date')}</p>
              <p className="mt-0.5 font-medium text-[#171A18] tabular-nums">
                {user.createdAt ? user.createdAt.slice(0, 10) : '-'}
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveProfile} className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="cust-profile-name"
              label={bi('Nama Lengkap', 'Full Name')}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
            <div className="space-y-1.5">
              <TextField
                id="cust-profile-email"
                type="email"
                label={bi('Email', 'Email')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                helperText={
                  email.trim().toLowerCase() !== user.email.trim().toLowerCase()
                    ? bi(
                        'Perubahan email akan mereset status verifikasi email menjadi Belum Terverifikasi.',
                        'Changing email resets email verification status.'
                      )
                    : undefined
                }
              />
              <div className="flex items-center justify-between text-[11px] text-[#68716B]">
                <span>{bi('Status Verifikasi Email', 'Email Verification')}</span>
                <StatusBadge
                  tone={user.emailVerified ? 'success' : 'warning'}
                  label={
                    user.emailVerified
                      ? bi('Terverifikasi', 'Verified')
                      : bi('Belum Terverifikasi', 'Unverified')
                  }
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <TextField
                id="cust-profile-wa"
                label={bi('Nomor HP / WhatsApp', 'Mobile / WhatsApp')}
                value={phoneWhatsapp}
                onChange={(e) => setPhoneWhatsapp(e.target.value)}
                helperText={
                  phoneWhatsapp.trim() !== (user.phoneWhatsapp ?? '').trim()
                    ? bi(
                        'Perubahan WhatsApp akan mereset status verifikasi WhatsApp dan tidak dapat dipakai login sampai terverifikasi.',
                        'Changing WhatsApp resets verification status.'
                      )
                    : undefined
                }
              />
              <div className="flex items-center justify-between text-[11px] text-[#68716B]">
                <span>{bi('Status Verifikasi WhatsApp', 'WhatsApp Verification')}</span>
                <StatusBadge
                  tone={user.phoneVerified ? 'success' : 'warning'}
                  label={
                    user.phoneVerified
                      ? bi('Terverifikasi', 'Verified')
                      : bi('Belum Terverifikasi', 'Unverified')
                  }
                />
              </div>
            </div>

            <TextField
              id="cust-profile-city"
              label={bi('Kota / Kabupaten', 'City / Regency')}
              value={preferredCity}
              onChange={(e) => setPreferredCity(e.target.value)}
            />

            <div className="sm:col-span-2">
              <TextField
                id="cust-profile-street"
                label={bi('Alamat Lengkap / Jalan', 'Street Address')}
                placeholder={bi('Nama jalan, nomor rumah, RT/RW', 'Street, house number')}
                value={streetAddress}
                onChange={(e) => setStreetAddress(e.target.value)}
              />
            </div>

            <TextField
              id="cust-profile-district"
              label={bi('Kecamatan', 'District')}
              value={profileDistrict}
              onChange={(e) => setProfileDistrict(e.target.value)}
            />
            <TextField
              id="cust-profile-province"
              label={bi('Provinsi', 'Province')}
              value={profileProvince}
              onChange={(e) => setProfileProvince(e.target.value)}
            />
            <TextField
              id="cust-profile-postal"
              label={bi('Kode Pos', 'Postal Code')}
              value={profilePostalCode}
              onChange={(e) => setProfilePostalCode(e.target.value)}
            />
            <div className="sm:col-span-2">
              <TextAreaField
                id="cust-profile-notes"
                label={bi('Catatan Profil', 'Profile Notes')}
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3">
              {profileFeedback ? (
                <p
                  role={profileFeedback.type === 'error' ? 'alert' : 'status'}
                  className={`text-xs font-medium ${
                    profileFeedback.type === 'success' ? 'text-[#174B3D]' : 'text-[#9F303F]'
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
        </section>
      ) : null}

      {section === 'digital_card' ? (
        <DigitalMemberCard
          user={user}
          onVerifyNavigate={onVerifyNavigate}
          onNavigate={onNavigate}
        />
      ) : null}

      {section === 'addresses' ? (
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#171A18]">
                {bi('Alamat Pengiriman', 'Delivery Addresses')}
              </h2>
              <p className="text-xs text-[#68716B]">
                {bi('Kelola alamat penerima tersimpan untuk checkout.', 'Manage saved delivery addresses.')}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => setShowAddrForm((p) => !p)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{showAddrForm ? bi('Tutup', 'Close') : bi('Tambah Alamat', 'Add Address')}</span>
            </Button>
          </div>

          {showAddrForm ? (
            <form
              onSubmit={handleAddAddress}
              className="grid gap-3 rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 sm:grid-cols-2"
            >
              <TextField
                id="cust-addr-label"
                label={bi('Label Alamat', 'Address Label')}
                placeholder={bi('Rumah / Kantor', 'Home / Office')}
                value={addrLabel}
                error={addrErrors.label}
                onChange={(e) => setAddrLabel(e.target.value)}
              />
              <TextField
                id="cust-addr-rec"
                label={bi('Nama Penerima', 'Recipient Name')}
                value={recipientName}
                error={addrErrors.recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
              />
              <TextField
                id="cust-addr-phone"
                label={bi('HP / WhatsApp', 'Phone / WhatsApp')}
                value={addrPhone}
                error={addrErrors.phoneWhatsapp}
                onChange={(e) => setAddrPhone(e.target.value)}
              />
              <TextField
                id="cust-addr-dist"
                label={bi('Kecamatan', 'District')}
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
              />
              <div className="sm:col-span-2">
                <TextField
                  id="cust-addr-street"
                  label={bi('Alamat Jalan', 'Street Address')}
                  value={streetLine}
                  error={addrErrors.streetLine}
                  onChange={(e) => setStreetLine(e.target.value)}
                />
              </div>
              <TextField
                id="cust-addr-city"
                label={bi('Kota / Kabupaten', 'City')}
                value={city}
                error={addrErrors.city}
                onChange={(e) => setCity(e.target.value)}
              />
              <TextField
                id="cust-addr-prov"
                label={bi('Provinsi', 'Province')}
                value={province}
                error={addrErrors.province}
                onChange={(e) => setProvince(e.target.value)}
              />
              <TextField
                id="cust-addr-postal"
                label={bi('Kode Pos', 'Postal Code')}
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
              />
              <div className="sm:col-span-2 flex justify-end pt-1">
                <Button type="submit" variant="primary" size="sm" disabled={addrSaving}>
                  {addrSaving ? bi('Menyimpan...', 'Saving...') : bi('Simpan Alamat', 'Save Address')}
                </Button>
              </div>
            </form>
          ) : null}

          {addresses.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Alamat Tersimpan', 'No Saved Addresses')}
              description={bi('Tambahkan alamat pengiriman agar transaksi lebih cepat.', 'Add an address for faster checkout.')}
            />
          ) : (
            <div className="divide-y divide-[#E7EBE8] rounded-[14px] border border-[#E7EBE8]">
              {addresses.map((addr) => (
                <div
                  key={addr.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#171A18]">
                      <MapPin className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                      <span>{addr.label}</span>
                      {addr.isDefault ? <StatusBadge tone="success" label={bi('Utama', 'Default')} /> : null}
                    </div>
                    <p className="mt-1 text-xs font-medium text-[#171A18]">
                      {addr.recipientName} · {addr.phoneWhatsapp}
                    </p>
                    <p className="mt-0.5 text-xs text-[#68716B]">
                      {addr.streetLine}
                      {addr.district ? `, ${addr.district}` : ''}, {addr.city}, {addr.province} {addr.postalCode ?? ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!addr.isDefault ? (
                      <Button variant="outline" size="sm" onClick={() => void handleSetDefaultAddress(addr.id)}>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{bi('Jadikan Utama', 'Set Default')}</span>
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={bi(`Hapus ${addr.label}`, `Delete ${addr.label}`)}
                      onClick={() => void handleDeleteAddress(addr.id)}
                    >
                      <Trash2 className="h-4 w-4 text-[#9F303F]" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {section === 'notifications' ? (
        <NotificationCenterView onUnreadCountChange={onUnreadNotifCountChange} />
      ) : null}

      {section === 'kemitraan_saya' || section === 'affiliate_door' || section === 'hub_door' ? (
        <KemitraanSayaPanel
          user={user}
          focusedTier={
            section === 'affiliate_door'
              ? 'reseller'
              : section === 'hub_door'
                ? 'dgoinks_hub'
                : null
          }
          onRefreshAccount={onRefreshAll}
          onSwitchWorkspace={onSwitchWorkspace}
        />
      ) : null}

      {section === 'help' ? (
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-6 space-y-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#171A18]">
              {bi('Pusat Bantuan Member DGOINKS', 'DGOINKS Member Help Center')}
            </h2>
            <p className="text-xs text-[#68716B]">
              {bi(
                'Panduan pesanan, pengiriman, pembayaran, serta pengajuan kemitraan resmi PT AINK JAYA SEJAHTERA.',
                'Guidance for orders, delivery, payments, and official PT AINK JAYA SEJAHTERA partnerships.'
              )}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 text-xs">
            <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-1.5">
              <p className="font-bold text-[#174B3D]">{bi('Pelacakan & Pembayaran Pesanan', 'Orders & Payments')}</p>
              <p className="text-[#68716B]">
                {bi(
                  'Masuk ke tab Pesanan untuk mengunggah kode referensi transfer atau QRIS, melihat nomor resi kurir, dan mengajukan retur jika kemasan rusak.',
                  'Open the Orders tab to upload transfer/QRIS references, track courier numbers, or request returns.'
                )}
              </p>
            </div>
            <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-1.5">
              <p className="font-bold text-[#174B3D]">{bi('Kemitraan Resmi DGOINKS', 'Official Partnerships')}</p>
              <p className="text-[#68716B]">
                {bi(
                  'Pelanggan aktif dapat mengajukan menjadi Affiliate Reseller, DGOINKS Hub, atau Supplier lewat menu Kemitraan Saya.',
                  'Active members can apply for Affiliate Reseller, DGOINKS Hub, or Supplier under My Partnerships.'
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => onNavigate('faq')}>
              {bi('Buka Halaman FAQ', 'Open FAQ Page')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => onNavigate('contact')}>
              {bi('Hubungi Layanan Pelanggan', 'Contact Customer Support')}
            </Button>
          </div>
        </section>
      ) : null}

      {section === 'security' ? (
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-6 space-y-4">
          <div className="flex items-start gap-2.5">
            <KeyRound className="mt-0.5 h-5 w-5 text-[#174B3D] shrink-0" aria-hidden="true" />
            <div>
              <h2 className="font-display text-lg font-bold text-[#171A18]">
                {bi('Pengaturan Keamanan Akun', 'Account Security Settings')}
              </h2>
              <p className="text-xs text-[#68716B]">
                {bi(
                  'Ubah kata sandi akun secara berkala. Perubahan kata sandi akan mengeluarkan sesi login pada perangkat lain.',
                  'Update your password periodically. Changing passwords invalidates sessions on other devices.'
                )}
              </p>
            </div>
          </div>

          <form onSubmit={handleChangePassword} className="grid gap-4 sm:grid-cols-3" noValidate>
            <TextField
              id="cust-pw-current"
              type="password"
              label={bi('Kata Sandi Saat Ini', 'Current Password')}
              value={currentPassword}
              error={pwErrors.currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
            <TextField
              id="cust-pw-new"
              type="password"
              label={bi('Kata Sandi Baru', 'New Password')}
              placeholder={bi('Min 8 karakter, huruf & angka', 'Min 8 chars, letters & digits')}
              value={newPassword}
              error={pwErrors.newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <TextField
              id="cust-pw-confirm"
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
                    pwFeedback.type === 'success' ? 'text-[#174B3D]' : 'text-[#9F303F]'
                  }`}
                >
                  {pwFeedback.message}
                </p>
              ) : (
                <span />
              )}
              <Button type="submit" variant="primary" size="sm" disabled={pwSaving}>
                {pwSaving ? bi('Memperbarui...', 'Updating...') : bi('Perbarui Kata Sandi', 'Update Password')}
              </Button>
            </div>
          </form>
        </section>
      ) : null}
    </div>
  );
}
