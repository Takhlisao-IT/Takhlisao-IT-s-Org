import { useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { OfficialLogo } from './OfficialLogo';

export function PWAInstallButton({ variant = 'light' }: { variant?: 'light' | 'dark' }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const buttonClasses =
    variant === 'dark'
      ? 'inline-flex items-center gap-2 px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer'
      : 'inline-flex items-center gap-2 px-4 py-2.5 bg-white hover:bg-slate-50 text-[#0F294A] border border-slate-300 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer';

  if (isInstallable) {
    return (
      <button type="button" onClick={() => void install()} className={buttonClasses}>
        <Download className="w-4 h-4 text-[#9E7B16]" />
        <span>ติดตั้งแอปลงมือถือ</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button type="button" onClick={() => setShowIOSGuide(true)} className={buttonClasses}>
          <Smartphone className="w-4 h-4 text-[#9E7B16]" />
          <span>ติดตั้งบน iPhone / iPad</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
            <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
              <div className="bg-[#0F294A] px-5 py-4 flex items-center justify-between text-white">
                <div className="flex items-center gap-2.5">
                  <OfficialLogo size="sm" />
                  <span className="text-sm font-semibold">ติดตั้งแอป อบต.ตาคลี บน iOS</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3 text-sm text-slate-700">
                <p>
                  1. แตะปุ่ม <span className="inline-flex items-center gap-1 font-semibold text-[#0F294A]"><Share className="w-3.5 h-3.5" /> แชร์ (Share)</span> ที่แถบเครื่องมือของ Safari
                </p>
                <p>
                  2. เลื่อนลงแล้วเลือก <strong className="text-[#0F294A]">เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)</strong>
                </p>
                <p>
                  3. แตะ <strong>เพิ่ม (Add)</strong> เพื่อใช้งานแบบเต็มหน้าจอและรับแจ้งเตือน
                </p>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="mt-2 w-full py-2.5 bg-[#0F294A] text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  เข้าใจแล้ว
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-[#0F294A] border border-[#C59B27] px-3.5 py-2 text-xs font-medium text-white shadow-lg no-print">
      <WifiOff className="w-4 h-4 text-[#D8B44B]" />
      <span>โหมดออฟไลน์ — กำลังแสดงข้อมูลที่แคชไว้</span>
    </div>
  );
}
