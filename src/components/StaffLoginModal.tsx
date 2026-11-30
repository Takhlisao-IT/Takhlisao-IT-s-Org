import { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, Mail, ShieldCheck, UserCheck, UserCog, X } from 'lucide-react';
import { OfficialLogo } from './OfficialLogo';
import { formatAppError } from '../lib/firebase';
import {
  loginAdminWithUsername,
  setupInitialAdminCredentials,
  signInStaffWithNationalId,
} from '../lib/firestoreService';
import type { StaffMember } from '../types';

interface StaffLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (staff: StaffMember) => void;
}

type LoginTab = 'staff' | 'admin';

export function StaffLoginModal({ isOpen, onClose, onSuccess }: StaffLoginModalProps) {
  const [tab, setTab] = useState<LoginTab>('staff');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Staff form (Gmail + 13-digit National ID)
  const [staffGmail, setStaffGmail] = useState('');
  const [staffCitizenId, setStaffCitizenId] = useState('');
  const [showStaffPass, setShowStaffPass] = useState(false);

  // Admin form (Username + Password only)
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);

  // First-time Admin Username/Password binding flow
  const [setupMode, setSetupMode] = useState(false);
  const [setupUsername, setSetupUsername] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  if (!isOpen) return null;

  function resetErrorsAndSwitch(nextTab: LoginTab) {
    setTab(nextTab);
    setError(null);
    setSetupMode(false);
  }

  async function handleStaffLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const profile = await signInStaffWithNationalId(staffGmail, staffCitizenId);
      setStaffCitizenId('');
      onSuccess(profile);
      onClose();
    } catch (err) {
      setError(formatAppError(err, 'ไม่สามารถเข้าสู่ระบบพนักงานได้ กรุณาตรวจสอบ Gmail และเลขบัตรประชาชน'));
    } finally {
      setLoading(false);
    }
  }

  async function handleAdminLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const profile = await loginAdminWithUsername(adminUsername, adminPassword);
      setAdminPassword('');
      onSuccess(profile);
      onClose();
    } catch (err) {
      setError(formatAppError(err, 'ไม่สามารถเข้าสู่ระบบผู้ดูแลระบบได้'));
    } finally {
      setLoading(false);
    }
  }

  async function handleFirstTimeAdminSetup(e: React.FormEvent) {
    e.preventDefault();
    if (setupPassword !== setupConfirm) {
      setError('รหัสผ่านและยืนยันรหัสผ่านไม่ตรงกัน');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const profile = await setupInitialAdminCredentials({
        username: setupUsername,
        password: setupPassword,
      });
      setSetupPassword('');
      setSetupConfirm('');
      setSetupMode(false);
      onSuccess(profile);
      onClose();
    } catch (err) {
      setError(formatAppError(err, 'ไม่สามารถตั้งค่าบัญชีผู้ดูแลระบบได้'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-login-title"
    >
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto bg-white border border-slate-200 rounded-2xl shadow-xl">
        {/* Header */}
        <div className="bg-[#0F294A] px-6 py-5 flex items-center justify-between border-b-2 border-[#C59B27]">
          <div className="flex items-center gap-3.5 min-w-0">
            <OfficialLogo size="md" />
            <div className="min-w-0">
              <h2 id="staff-login-title" className="text-base sm:text-lg font-bold text-white truncate">
                เข้าสู่ระบบเจ้าหน้าที่ / ผู้บริหาร
              </h2>
              <p className="text-xs text-slate-300 mt-0.5 truncate">
                องค์การบริหารส่วนตำบลตาคลี
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-300 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            aria-label="ปิดหน้าต่างเข้าสู่ระบบ"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-6 pt-5">
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 border border-slate-200 rounded-xl">
            <button
              type="button"
              onClick={() => resetErrorsAndSwitch('staff')}
              className={`min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                tab === 'staff'
                  ? 'bg-[#0F294A] text-white shadow-xs'
                  : 'text-slate-700 hover:text-[#0F294A]'
              }`}
            >
              <UserCheck className="w-4 h-4 shrink-0 text-[#C59B27]" />
              <span>พนักงาน / ข้าราชการ</span>
            </button>
            <button
              type="button"
              onClick={() => resetErrorsAndSwitch('admin')}
              className={`min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                tab === 'admin'
                  ? 'bg-[#0F294A] text-white shadow-xs'
                  : 'text-slate-700 hover:text-[#0F294A]'
              }`}
            >
              <UserCog className="w-4 h-4 shrink-0 text-[#C59B27]" />
              <span>ผู้ดูแลระบบ (Admin)</span>
            </button>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {error && (
            <div className="text-xs sm:text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl px-4 py-3 leading-relaxed">
              {error}
            </div>
          )}

          {/* TAB 1: STAFF LOGIN (Gmail + 13-digit National ID) */}
          {tab === 'staff' && (
            <form onSubmit={handleStaffLogin} className="space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-600 leading-relaxed">
                เข้าสู่ระบบด้วย <strong className="text-[#0F294A]">Gmail ประจำตัว</strong> และรหัสผ่านเป็น{' '}
                <strong className="text-[#0F294A]">เลขประจำตัวประชาชน 13 หลัก</strong> ระบบจะแสดงเฉพาะข้อมูลและสถิติส่วนตัวของท่านเท่านั้น
              </div>

              <div>
                <label htmlFor="staff-gmail" className="block text-xs font-semibold text-slate-800 mb-1.5">
                  อีเมล Gmail ของพนักงาน
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="staff-gmail"
                    type="email"
                    required
                    autoComplete="email"
                    value={staffGmail}
                    onChange={(e) => setStaffGmail(e.target.value)}
                    placeholder="example@gmail.com"
                    className="w-full min-h-[44px] pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="staff-citizen-id" className="block text-xs font-semibold text-slate-800 mb-1.5">
                  รหัสผ่าน (เลขประจำตัวประชาชน 13 หลัก)
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="staff-citizen-id"
                    type={showStaffPass ? 'text' : 'password'}
                    required
                    inputMode="numeric"
                    maxLength={17}
                    autoComplete="current-password"
                    value={staffCitizenId}
                    onChange={(e) => setStaffCitizenId(e.target.value)}
                    placeholder="กรอกเลขประชาชน 13 หลัก"
                    className="w-full min-h-[44px] pl-10 pr-11 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowStaffPass((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-[#0F294A] cursor-pointer"
                    aria-label={showStaffPass ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                  >
                    {showStaffPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] flex items-center justify-center gap-2 py-3 px-5 bg-[#0F294A] hover:bg-[#163A66] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
              >
                <Lock className="w-4 h-4 text-[#D8B44B]" />
                <span>{loading ? 'กำลังตรวจสอบข้อมูลพนักงาน...' : 'เข้าสู่ระบบพนักงาน'}</span>
              </button>
            </form>
          )}

          {/* TAB 2: ADMIN LOGIN (Username + Password only) */}
          {tab === 'admin' && !setupMode && (
            <form onSubmit={handleAdminLogin} className="space-y-4">
              <div className="bg-[#FBF6E6] border border-[#C59B27]/50 rounded-xl p-3.5 text-xs text-[#0F294A] leading-relaxed">
                ส่วนผู้ดูแลระบบ (Admin) เข้าสู่ระบบด้วย <strong>Username และ Password</strong> ที่กำหนดไว้เท่านั้น เพื่อจัดการข้อมูลบุคลากรและดูสถิติผู้บริหาร
              </div>

              <div>
                <label htmlFor="admin-username" className="block text-xs font-semibold text-slate-800 mb-1.5">
                  ชื่อผู้ใช้ (Username)
                </label>
                <div className="relative">
                  <ShieldCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="admin-username"
                    type="text"
                    required
                    autoComplete="username"
                    value={adminUsername}
                    onChange={(e) => setAdminUsername(e.target.value)}
                    placeholder="เช่น admin"
                    className="w-full min-h-[44px] pl-10 pr-4 py-2.5 text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="admin-password" className="block text-xs font-semibold text-slate-800 mb-1.5">
                  รหัสผ่าน (Password)
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="admin-password"
                    type={showAdminPass ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="กรอกรหัสผ่านผู้ดูแลระบบ"
                    className="w-full min-h-[44px] pl-10 pr-11 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPass((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-[#0F294A] cursor-pointer"
                    aria-label={showAdminPass ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                  >
                    {showAdminPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] flex items-center justify-center gap-2 py-3 px-5 bg-[#0F294A] hover:bg-[#163A66] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 text-[#D8B44B]" />
                <span>{loading ? 'กำลังยืนยันสิทธิ์ Admin...' : 'เข้าสู่ระบบผู้ดูแลระบบ (Admin)'}</span>
              </button>

              <div className="pt-2 border-t border-slate-200 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setSetupMode(true);
                  }}
                  className="text-xs font-medium text-[#0F294A] hover:underline py-2 cursor-pointer"
                >
                  ยังไม่เคยตั้ง Username/Password? ตั้งค่าผู้ดูแลระบบครั้งแรก
                </button>
              </div>
            </form>
          )}

          {/* FIRST-TIME ADMIN CREDENTIAL SETUP */}
          {tab === 'admin' && setupMode && (
            <form onSubmit={handleFirstTimeAdminSetup} className="space-y-3.5">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-700 leading-relaxed">
                <strong>ตั้งค่า Username & Password สำหรับ Admin:</strong> กำหนดชื่อผู้ใช้และรหัสผ่านที่ต้องการ
                จากนั้นระบบจะเปิดหน้าต่างยืนยันสิทธิ์ผู้บริหารสูงสุด (<span className="font-mono">takhlisao@gmail.com</span>) เพียงครั้งเดียว
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">
                  กำหนด Username (a-z, 0-9, _ หรือ -)
                </label>
                <input
                  type="text"
                  required
                  value={setupUsername}
                  onChange={(e) => setSetupUsername(e.target.value)}
                  placeholder="เช่น admin_takhli"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">
                  กำหนดรหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  placeholder="อย่างน้อย 8 ตัวอักษร"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">
                  ยืนยันรหัสผ่านอีกครั้ง
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={setupConfirm}
                  onChange={(e) => setSetupConfirm(e.target.value)}
                  placeholder="กรอกรหัสผ่านซ้ำ"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setSetupMode(false);
                  }}
                  className="min-h-[44px] px-4 py-2 border border-slate-300 text-xs font-semibold text-slate-700 rounded-xl cursor-pointer"
                >
                  กลับ
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 min-h-[44px] py-2.5 px-4 bg-[#0F294A] hover:bg-[#163A66] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-xl cursor-pointer"
                >
                  {loading ? 'กำลังบันทึกและยืนยัน...' : 'ยืนยันสิทธิ์และบันทึก Admin'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
