import { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { BellRing, ShieldAlert, X } from 'lucide-react';
import type { AdminDatasetTab } from './components/AdminDataManager';
import { CitizenPortal } from './components/CitizenPortal';
import { OfflineIndicator } from './components/PWAInstallButton';
import { StaffLoginModal } from './components/StaffLoginModal';
import { StaffWorkspace, type StaffModule } from './components/StaffWorkspace';
import { auth, formatAppError } from './lib/firebase';
import {
  ensurePublicSeeded,
  subscribeScopedCollection,
  syncSignedInStaffProfile,
} from './lib/firestoreService';
import { dispatchDevicePushNotification } from './lib/notifications';
import type { DepartmentName, MissionNotification, StaffMember } from './types';

function toIso(val: unknown): string {
  if (val && typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val.length > 0) return val;
  return new Date().toISOString();
}

export default function App() {
  const [viewMode, setViewMode] = useState<'citizen' | 'staff'>('citizen');
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [currentStaff, setCurrentStaff] = useState<StaffMember | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [liveBanner, setLiveBanner] = useState<MissionNotification | null>(null);
  const [staffJumpTarget, setStaffJumpTarget] = useState<{
    module?: StaffModule;
    adminTab?: AdminDatasetTab;
    nonce: number;
  }>({ nonce: 0 });
  const seenNotificationIds = useRef<Set<string>>(new Set());
  const initialNotifLoad = useRef(true);

  useEffect(() => {
    void ensurePublicSeeded();

    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setCurrentStaff(null);
        setAuthReady(true);
        return;
      }
      try {
        const profile = await syncSignedInStaffProfile(user);
        setCurrentStaff(profile);
        setAuthNotice(null);
      } catch (err) {
        console.error('Failed to sync staff profile:', err);
        setCurrentStaff(null);
        setAuthNotice(formatAppError(err, 'ไม่สามารถเข้าสู่ระบบเจ้าหน้าที่ได้'));
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, []);

  // Scoped real-time notification listener (Admin sees all; Officer/Dept Head sees own department + ทุกกอง)
  useEffect(() => {
    if (!authReady || !currentStaff) {
      initialNotifLoad.current = true;
      seenNotificationIds.current.clear();
      return;
    }

    const isAdminUser =
      currentStaff.role === 'executive' ||
      currentStaff.gmail.toLowerCase() === 'takhlisao@gmail.com';

    const unsub = subscribeScopedCollection<MissionNotification>(
      'notifications',
      isAdminUser
        ? null
        : {
            field: 'targetDepartment',
            op: 'in',
            value: [currentStaff.department, 'ทุกกอง'],
          },
      (id, d) => ({
        id,
        title: String(d.title ?? ''),
        message: String(d.message ?? ''),
        severity: (d.severity as MissionNotification['severity']) ?? 'info',
        category: (d.category as MissionNotification['category']) ?? 'ภารกิจด่วน',
        targetDepartment:
          (d.targetDepartment as DepartmentName | 'ทุกกอง') ?? 'ทุกกอง',
        createdAt: toIso(d.createdAt),
        readBy: Array.isArray(d.readBy) ? (d.readBy as string[]) : [],
      }),
      (items) => {
        if (initialNotifLoad.current) {
          for (const item of items) {
            seenNotificationIds.current.add(item.id);
          }
          initialNotifLoad.current = false;
          return;
        }

        const newest = items.find((item) => !seenNotificationIds.current.has(item.id));
        for (const item of items) {
          seenNotificationIds.current.add(item.id);
        }
        if (newest) {
          setLiveBanner(newest);
          const pushTitle =
            newest.category === 'ร้องเรียน'
              ? `[${newest.targetDepartment}] ${newest.title}`
              : newest.title;
          void dispatchDevicePushNotification(pushTitle, newest.message, newest.id);
          setTimeout(() => {
            setLiveBanner((curr) => (curr?.id === newest.id ? null : curr));
          }, 8000);
        }
      }
    );

    return () => unsub();
  }, [authReady, currentStaff?.id, currentStaff?.department, currentStaff?.role, currentStaff?.gmail]);

  function handleLoginSuccess(staff: StaffMember) {
    setAuthNotice(null);
    setCurrentStaff(staff);
    setViewMode('staff');
  }

  async function handleLogout() {
    await signOut(auth);
    setCurrentStaff(null);
    setViewMode('citizen');
  }

  function handleOpenCitizenEditor() {
    setStaffJumpTarget((prev) => ({
      module: 'admin',
      adminTab: 'citizen_portal',
      nonce: prev.nonce + 1,
    }));
    setViewMode('staff');
  }

  return (
    <>
      {viewMode === 'staff' && currentStaff ? (
        <StaffWorkspace
          currentStaff={currentStaff}
          requestedModule={staffJumpTarget.module}
          requestedAdminTab={staffJumpTarget.adminTab}
          navigationNonce={staffJumpTarget.nonce}
          onSwitchToCitizen={() => setViewMode('citizen')}
          onLogout={() => void handleLogout()}
        />
      ) : (
        <CitizenPortal
          currentStaff={currentStaff}
          onOpenStaffLogin={() => setLoginModalOpen(true)}
          onEnterStaffWorkspace={() => {
            setStaffJumpTarget((prev) => ({
              module:
                currentStaff?.role === 'executive' ||
                currentStaff?.gmail.toLowerCase() === 'takhlisao@gmail.com'
                  ? 'dashboard'
                  : 'personal',
              adminTab: undefined,
              nonce: prev.nonce + 1,
            }));
            setViewMode('staff');
          }}
          onOpenCitizenEditor={handleOpenCitizenEditor}
        />
      )}

      <StaffLoginModal
        isOpen={loginModalOpen}
        onClose={() => setLoginModalOpen(false)}
        onSuccess={handleLoginSuccess}
      />

      <OfflineIndicator />

      {authNotice && (
        <div className="fixed top-4 right-4 z-50 max-w-md w-[calc(100vw-2rem)] bg-red-900 text-white border border-red-700 rounded-xl shadow-xl p-4 no-print">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed">{authNotice}</div>
            </div>
            <button
              type="button"
              onClick={() => setAuthNotice(null)}
              className="p-1 text-red-200 hover:text-white cursor-pointer"
              aria-label="ปิดข้อความแจ้งเตือน"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {currentStaff && liveBanner && (
        <div className="fixed bottom-20 lg:bottom-5 right-4 z-50 max-w-sm w-[calc(100vw-2rem)] bg-[#0F294A] text-white border border-[#C59B27] rounded-xl shadow-xl p-4 no-print">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <BellRing className="w-5 h-5 text-[#D8B44B] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#D8B44B]">
                  {liveBanner.category} · {liveBanner.targetDepartment}
                </div>
                <div className="text-sm font-bold mt-0.5">{liveBanner.title}</div>
                <p className="text-xs text-slate-200 mt-1">{liveBanner.message}</p>
                {viewMode === 'citizen' && (
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('staff');
                      setLiveBanner(null);
                    }}
                    className="mt-2 text-xs font-semibold text-[#D8B44B] hover:underline cursor-pointer"
                  >
                    เปิดดูในศูนย์งานเจ้าหน้าที่
                  </button>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLiveBanner(null)}
              className="p-1 text-slate-300 hover:text-white cursor-pointer"
              aria-label="ปิดการแจ้งเตือน"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
