import { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { BellRing, X } from 'lucide-react';
import { CitizenPortal } from './components/CitizenPortal';
import { OfflineIndicator } from './components/PWAInstallButton';
import { StaffLoginModal } from './components/StaffLoginModal';
import { StaffWorkspace } from './components/StaffWorkspace';
import { auth } from './lib/firebase';
import {
  ensurePublicSeeded,
  subscribeCollection,
  syncSignedInStaffProfile,
} from './lib/firestoreService';
import { dispatchDevicePushNotification } from './lib/notifications';
import type { MissionNotification, StaffMember } from './types';

export default function App() {
  const [viewMode, setViewMode] = useState<'citizen' | 'staff'>('citizen');
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [currentStaff, setCurrentStaff] = useState<StaffMember | null>(null);
  const [liveBanner, setLiveBanner] = useState<MissionNotification | null>(null);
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
      } catch (err) {
        console.error('Failed to sync staff profile:', err);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, []);

  // Real-time Firestore notification listener for authenticated staff (triggers PWA push + toast)
  useEffect(() => {
    if (!authReady || !currentStaff) {
      initialNotifLoad.current = true;
      seenNotificationIds.current.clear();
      return;
    }

    const unsub = subscribeCollection<MissionNotification>(
      'notifications',
      'createdAt',
      (id, d) => ({
        id,
        title: String(d.title ?? ''),
        message: String(d.message ?? ''),
        severity: (d.severity as MissionNotification['severity']) ?? 'info',
        category: (d.category as MissionNotification['category']) ?? 'ภารกิจด่วน',
        targetDepartment: (d.targetDepartment as MissionNotification['targetDepartment']) ?? 'ทุกกอง',
        createdAt:
          d.createdAt && typeof (d.createdAt as { toDate?: () => Date }).toDate === 'function'
            ? (d.createdAt as { toDate: () => Date }).toDate().toISOString()
            : new Date().toISOString(),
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
          void dispatchDevicePushNotification(newest.title, newest.message, newest.id);
          setTimeout(() => {
            setLiveBanner((curr) => (curr?.id === newest.id ? null : curr));
          }, 7000);
        }
      }
    );

    return () => unsub();
  }, [authReady, currentStaff]);

  function handleLoginSuccess(staff: StaffMember) {
    setCurrentStaff(staff);
    setViewMode('staff');
  }

  async function handleLogout() {
    await signOut(auth);
    setCurrentStaff(null);
    setViewMode('citizen');
  }

  return (
    <>
      {viewMode === 'staff' && currentStaff ? (
        <StaffWorkspace
          currentStaff={currentStaff}
          onSwitchToCitizen={() => setViewMode('citizen')}
          onLogout={() => void handleLogout()}
        />
      ) : (
        <CitizenPortal
          currentStaff={currentStaff}
          onOpenStaffLogin={() => setLoginModalOpen(true)}
          onEnterStaffWorkspace={() => setViewMode('staff')}
        />
      )}

      <StaffLoginModal
        isOpen={loginModalOpen}
        onClose={() => setLoginModalOpen(false)}
        onSuccess={handleLoginSuccess}
      />

      <OfflineIndicator />

      {currentStaff && liveBanner && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm w-[calc(100vw-2rem)] bg-[#0F294A] text-white border border-[#C59B27] rounded-xl shadow-xl p-4 no-print">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <BellRing className="w-5 h-5 text-[#D8B44B] shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold text-[#D8B44B]">{liveBanner.category}</div>
                <div className="text-sm font-bold mt-0.5">{liveBanner.title}</div>
                <p className="text-xs text-slate-200 mt-1">{liveBanner.message}</p>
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
