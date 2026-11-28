import { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ArrowRight, Lock, Mail, ShieldCheck, X } from 'lucide-react';
import { OfficialLogo } from './OfficialLogo';
import { auth, googleProvider } from '../lib/firebase';
import { syncSignedInStaffProfile } from '../lib/firestoreService';
import type { StaffMember } from '../types';

interface StaffLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (staff: StaffMember) => void;
}

export function StaffLoginModal({ isOpen, onClose, onSuccess }: StaffLoginModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  async function handleGoogleSignIn() {
    setLoading(true);
    setError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const staffProfile = await syncSignedInStaffProfile(cred.user);
      onSuccess(staffProfile);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถเข้าสู่ระบบด้วยบัญชี Google ได้';
      if (msg.includes('popup-closed-by-user')) {
        setError('ปิดหน้าต่างเข้าสู่ระบบ Google ก่อนดำเนินการเสร็จสิ้น กรุณาลองใหม่อีกครั้ง');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-login-title"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
        <div className="bg-[#0F294A] px-6 py-5 flex items-center justify-between border-b border-[#C59B27]/40">
          <div className="flex items-center gap-3.5">
            <OfficialLogo size="md" />
            <div>
              <h2 id="staff-login-title" className="text-lg font-semibold text-white">
                เข้าสู่ระบบเจ้าหน้าที่ด้วย Gmail
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                องค์การบริหารส่วนตำบลตาคลี · Google Authentication
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-300 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="ปิดหน้าต่างเข้าสู่ระบบ"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-sm text-slate-700">
            <div className="flex items-center gap-2 font-semibold text-[#0F294A]">
              <ShieldCheck className="w-4 h-4 text-[#9E7B16]" />
              <span>ยืนยันตัวตนผ่านบัญชี Google / Gmail</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              ระบบใช้บัญชี Google อย่างเป็นทางการในการยืนยันสิทธิ์เข้าถึงฐานข้อมูล Cloud Firestore
              บัญชีผู้บริหาร (<span className="font-mono text-[#0F294A]">takhlisao@gmail.com</span>)
              จะได้รับสิทธิ์ผู้ดูแลระบบสูงสุดโดยอัตโนมัติ
            </p>
          </div>

          {error && (
            <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGoogleSignIn()}
            className="w-full flex items-center justify-center gap-2.5 py-3 px-5 bg-[#0F294A] hover:bg-[#163A66] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
          >
            <Mail className="w-4 h-4 text-[#D8B44B]" />
            <span>{loading ? 'กำลังยืนยันตัวตนผ่าน Google...' : 'ดำเนินการต่อด้วยบัญชี Google (Gmail)'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <div className="flex items-center justify-center gap-1.5 text-xs text-slate-500">
            <Lock className="w-3.5 h-3.5" />
            <span>เชื่อมต่อผ่าน Firebase Authentication แบบเข้ารหัส</span>
          </div>
        </div>
      </div>
    </div>
  );
}
