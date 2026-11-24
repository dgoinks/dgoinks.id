import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  formatAccountStatusLabel,
  formatRoleLabel,
  getLocalizedRoleArchitecture,
  type AdminUserRecord,
  type AuditLogRecord,
  type AuthenticatedUser,
  type ContactInquiryRecord,
  type FaqRecord,
} from '../../shared/ecosystem';
import { useLocalizedCopy } from '../../utils/languageContext';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { TextAreaField, TextField } from '../ui/FormFields';
import { StatusBadge } from '../ui/StatusBadge';
import { EmptyState, LoadingState } from '../ui/StateViews';
import { apiFetch } from '../../utils/sessionClient';

interface AdminGovernancePanelProps {
  currentUser: AuthenticatedUser;
  onPublicDataChanged: () => Promise<void>;
}

export function AdminGovernancePanel({
  currentUser,
  onPublicDataChanged,
}: AdminGovernancePanelProps) {
  const { language, bi } = useLocalizedCopy();
  const [faqs, setFaqs] = useState<FaqRecord[]>([]);
  const [inquiries, setInquiries] = useState<ContactInquiryRecord[]>([]);
  const [usersList, setUsersList] = useState<AdminUserRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  // FAQ form
  const [faqCategory, setFaqCategory] = useState(bi('Umum', 'General'));
  const [faqQuestion, setFaqQuestion] = useState('');
  const [faqAnswer, setFaqAnswer] = useState('');

  const isSuperAdmin = currentUser.roleCode === 'super_admin';
  const roleOptions = getLocalizedRoleArchitecture(language).filter(
    (r) => r.code !== 'guest_customer'
  );

  const loadGovernance = async () => {
    setLoading(true);
    try {
      const [faqRes, inqRes, usrRes, auditRes] = await Promise.all([
        apiFetch('/api/admin/faqs', { credentials: 'same-origin' }),
        apiFetch('/api/admin/inquiries', { credentials: 'same-origin' }),
        apiFetch('/api/admin/users', { credentials: 'same-origin' }),
        apiFetch('/api/admin/audit-logs', { credentials: 'same-origin' }),
      ]);
      const faqData = await faqRes.json();
      const inqData = await inqRes.json();
      const usrData = await usrRes.json();
      const auditData = await auditRes.json();

      setFaqs(Array.isArray(faqData.items) ? faqData.items : []);
      setInquiries(Array.isArray(inqData.items) ? inqData.items : []);
      setUsersList(Array.isArray(usrData.items) ? usrData.items : []);
      setAuditLogs(Array.isArray(auditData.items) ? auditData.items : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadGovernance();
  }, []);

  const handleAddFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await apiFetch('/api/admin/faqs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        category: faqCategory,
        question: faqQuestion,
        answer: faqAnswer,
        sortOrder: faqs.length + 1,
      }),
    });
    const data = await res.json();
    setFeedback(data.message ?? bi('Tersimpan.', 'Saved.'));
    if (res.ok) {
      setFaqQuestion('');
      setFaqAnswer('');
      await loadGovernance();
      await onPublicDataChanged();
    }
  };

  const handleDeleteFaq = async (id: string) => {
    await apiFetch(`/api/admin/faqs/${id}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    await loadGovernance();
    await onPublicDataChanged();
  };

  const handleInquiryStatus = async (id: string, status: 'new' | 'in_progress' | 'resolved') => {
    await apiFetch(`/api/admin/inquiries/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ status }),
    });
    await loadGovernance();
  };

  const handleUpdateUserAccess = async (
    id: string,
    payload: { roleCode?: string; accountStatus?: string }
  ) => {
    setFeedback(null);
    const res = await apiFetch(`/api/admin/users/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    setFeedback(data.message ?? bi('Diperbarui.', 'Updated.'));
    await loadGovernance();
  };

  if (loading) {
    return <LoadingState rows={3} />;
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <div
          role="status"
          className="rounded-[12px] border border-[#B9DBA0] bg-[#DDF2C5] px-4 py-3 text-xs font-medium text-[#28643B]"
        >
          {feedback}
        </div>
      ) : null}

      {/* FAQs Manager */}
      <Card padding="lg">
        <h2 className="font-display text-lg font-bold text-[#17211B]">
          {bi('Pengelola Penerbitan FAQ', 'FAQ Publishing Manager')}
        </h2>
        <p className="mt-0.5 text-xs text-[#5A695E]">
          {bi(
            'FAQ khusus yang diterbitkan akan tampil berdampingan dengan kebijakan dasar di halaman Beranda dan FAQ.',
            'Custom published FAQs appear alongside baseline platform policies on the Home and FAQ pages.'
          )}
        </p>

        <form onSubmit={handleAddFaq} className="mt-4 grid gap-3 sm:grid-cols-2">
          <TextField
            id="admin-faq-cat"
            label={bi('Kategori', 'Category')}
            value={faqCategory}
            onChange={(e) => setFaqCategory(e.target.value)}
          />
          <TextField
            id="admin-faq-q"
            label={bi('Pertanyaan', 'Question')}
            placeholder={bi(
              'Bagaimana cara menyimpan produk DGOINKS?',
              'How are DGOINKS products stored?'
            )}
            value={faqQuestion}
            onChange={(e) => setFaqQuestion(e.target.value)}
          />
          <div className="sm:col-span-2">
            <TextAreaField
              id="admin-faq-a"
              label={bi('Jawaban', 'Answer')}
              rows={2}
              value={faqAnswer}
              onChange={(e) => setFaqAnswer(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2 flex justify-end">
            <Button type="submit" variant="primary" size="sm">
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Terbitkan FAQ', 'Publish FAQ')}</span>
            </Button>
          </div>
        </form>

        <div className="mt-4">
          {faqs.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada FAQ Khusus di Database', 'No Custom Database FAQs Yet')}
              description={bi(
                'Situs publik saat ini menampilkan FAQ standar resmi sampai entri FAQ khusus diterbitkan di sini.',
                'The public site currently serves verified platform baseline FAQs until custom records are published here.'
              )}
            />
          ) : (
            <div className="divide-y divide-[#DCE8D0] rounded-[12px] border border-[#DCE8D0]">
              {faqs.map((item) => (
                <div key={item.id} className="flex items-start justify-between gap-3 p-3.5 text-xs">
                  <div>
                    <p className="font-semibold text-[#17211B]">
                      [{item.category}] {item.question}
                    </p>
                    <p className="mt-1 text-[#5A695E]">{item.answer}</p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={bi(`Hapus FAQ ${item.question}`, `Delete FAQ ${item.question}`)}
                    onClick={() => handleDeleteFaq(item.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[#9F303F]" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* Customer Service Inquiries */}
      <Card padding="lg">
        <h2 className="font-display text-lg font-bold text-[#17211B]">
          {bi('Pesan Layanan Pelanggan', 'Customer Service Inquiries')}
        </h2>
        <div className="mt-4">
          {inquiries.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Pesan Pelanggan', 'No Customer Inquiries Yet')}
              description={bi(
                'Pesan yang dikirim melalui formulir Layanan Pelanggan & Kontak akan muncul di sini.',
                'Messages submitted from the Customer Service & Contact form appear here.'
              )}
            />
          ) : (
            <div className="space-y-3">
              {inquiries.map((inq) => (
                <div
                  key={inq.id}
                  className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3.5 text-xs space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-[#17211B]">{inq.subject}</p>
                      <p className="text-[#5A695E]">
                        {inq.senderName} ({inq.senderEmail})
                        {inq.organization ? ` · ${inq.organization}` : ''}
                      </p>
                    </div>
                    <select
                      aria-label={bi(
                        `Status pesan untuk ${inq.subject}`,
                        `Inquiry status for ${inq.subject}`
                      )}
                      value={inq.status}
                      onChange={(e) =>
                        handleInquiryStatus(
                          inq.id,
                          e.target.value as 'new' | 'in_progress' | 'resolved'
                        )
                      }
                      className="h-9 rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                    >
                      <option value="new">{bi('Baru', 'New')}</option>
                      <option value="in_progress">{bi('Diproses', 'In Progress')}</option>
                      <option value="resolved">{bi('Selesai', 'Resolved')}</option>
                    </select>
                  </div>
                  <p className="text-[#5A695E]">{inq.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* User & RBAC Governance */}
      <Card padding="lg">
        <h2 className="font-display text-lg font-bold text-[#17211B]">
          {bi('Akun Pengguna & Tata Kelola Hak Akses (RBAC)', 'User Accounts & RBAC Governance')}
        </h2>
        <p className="mt-0.5 text-xs text-[#5A695E]">
          {bi(
            'Hanya Super Admin yang dapat menetapkan peran Admin/Super Admin internal atau menangguhkan akun.',
            'Only Super Admin may assign internal Admin/Super Admin roles or suspend accounts.'
          )}
        </p>

        <div className="mt-4 overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#FAFFF4] text-[#5A695E]">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Member ID</th>
                <th className="px-4 py-2.5 font-semibold">{bi('Pengguna', 'User')}</th>
                <th className="px-4 py-2.5 font-semibold">{bi('Peran', 'Role')}</th>
                <th className="px-4 py-2.5 font-semibold">{bi('Status', 'Status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE8D0]">
              {usersList.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3 font-mono font-semibold tabular-nums text-[#28643B]">
                    {u.memberId ?? '—'}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[#17211B]">{u.fullName}</p>
                    <p className="text-[#5A695E]">
                      {u.email}
                      {u.referredByMemberId ? ` · Ref: ${u.referredByMemberId}` : ''}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    {isSuperAdmin && u.id !== currentUser.id ? (
                      <select
                        aria-label={bi(`Peran untuk ${u.email}`, `Role for ${u.email}`)}
                        value={u.roleCode}
                        onChange={(e) => handleUpdateUserAccess(u.id, { roleCode: e.target.value })}
                        className="h-9 rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                      >
                        {roleOptions.map((r) => (
                          <option key={r.code} value={r.code}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="font-medium text-[#28643B]">
                        {formatRoleLabel(u.roleCode, u.roleLabel, language)}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {isSuperAdmin && u.id !== currentUser.id ? (
                      <select
                        aria-label={bi(`Status akun untuk ${u.email}`, `Account status for ${u.email}`)}
                        value={u.accountStatus}
                        onChange={(e) =>
                          handleUpdateUserAccess(u.id, { accountStatus: e.target.value })
                        }
                        className="h-9 rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                      >
                        <option value="active">{formatAccountStatusLabel('active', language)}</option>
                        <option value="pending_verification">
                          {formatAccountStatusLabel('pending_verification', language)}
                        </option>
                        <option value="suspended">{formatAccountStatusLabel('suspended', language)}</option>
                      </select>
                    ) : (
                      <StatusBadge
                        tone={u.accountStatus === 'active' ? 'success' : 'warning'}
                        label={formatAccountStatusLabel(u.accountStatus, language)}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Audit Logs */}
      <Card padding="lg">
        <h2 className="font-display text-lg font-bold text-[#17211B]">
          {bi('Log Audit Sistem', 'System Audit Logs')}
        </h2>
        <div className="mt-4">
          {auditLogs.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Catatan Audit', 'No Audit Entries')}
              description={bi('Tindakan administratif akan tercatat otomatis di sini.', 'Administrative actions are logged here.')}
            />
          ) : (
            <div className="overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFFF4] text-[#5A695E]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">{bi('Waktu', 'Timestamp')}</th>
                    <th className="px-4 py-2.5 font-semibold">{bi('Aktor', 'Actor')}</th>
                    <th className="px-4 py-2.5 font-semibold">{bi('Aksi', 'Action')}</th>
                    <th className="px-4 py-2.5 font-semibold">{bi('Target', 'Target')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE8D0]">
                  {auditLogs.slice(0, 20).map((log) => (
                    <tr key={log.id}>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-[#5A695E]">
                        {log.createdAt.slice(0, 19).replace('T', ' ')}
                      </td>
                      <td className="px-4 py-2.5 text-[#17211B]">
                        {log.actorEmail ?? bi('Sistem', 'System')}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-[#28643B]">{log.action}</td>
                      <td className="px-4 py-2.5 text-[#5A695E]">{log.targetTable}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
