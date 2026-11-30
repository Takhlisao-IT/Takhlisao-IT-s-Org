import { useState } from 'react';
import { Download, ExternalLink, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { OfficialLogo } from './OfficialLogo';

export function PWAInstallButton({ variant = 'light' }: { variant?: 'light' | 'dark' }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const buttonClasses =
    variant === 'dark'
      ? 'inline-flex items-center gap-2 px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer'
      : 'inline-flex items-center gap-2 px-4 py-2.5 bg-white hover:bg-slate-50 text-[#0F294A] border border-slate-300 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer';

  async function handleClick() {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowGuide(true);
  }

  const inIframe = typeof window !== 'undefined' && window.self !== window.top;

  return (
    <>
      <button type="button" onClick={() => void handleClick()} className={buttonClasses}>
        {isIOS ? (
          <Smartphone className="w-4 h-4 text-[#9E7B16]" />
        ) : (
          <Download className="w-4 h-4 text-[#9E7B16]" />
        )}
        <span>{isIOS ? 'ติดตั้งบน iPhone / iPad' : 'ติดตั้งแอปลงมือถือ'}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
            <div className="bg-[#0F294A] px-5 py-4 flex items-center justify-between text-white">
              <div className="flex items-center gap-2.5">
                <OfficialLogo size="sm" />
                <span className="text-sm font-semibold">ติดตั้งแอป อบต.ตาคลี (PWA)</span>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
                aria-label="ปิดหน้าต่าง"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-sm text-slate-700">
              {isIOS ? (
                <>
                  <p>
                    1. แตะปุ่ม{' '}
                    <span className="inline-flex items-center gap-1 font-semibold text-[#0F294A]">
                      <Share className="w-3.5 h-3.5" /> แชร์ (Share)
                    </span>{' '}
                    ที่แถบเครื่องมือของ Safari
                  </p>
                  <p>
                    2. เลื่อนลงแล้วเลือก <strong className="text-[#0F294A]">เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)</strong>
                  </p>
                  <p>
                    3. แตะ <strong>เพิ่ม (Add)</strong> เพื่อใช้งานแบบเต็มหน้าจอและรับแจ้งเตือน
                  </p>
                </>
              ) : (
                <>
                  <p>
                    1. เปิดเมนูเบราว์เซอร์ (จุด 3 จุดมุมขวาบนใน Chrome / Edge)
                  </p>
                  <p>
                    2. เลือก <strong className="text-[#0F294A]">ติดตั้งแอป (Install App)</strong> หรือ{' '}
                    <strong className="text-[#0F294A]">เพิ่มลงหน้าจอหลัก (Add to Home screen)</strong>
                  </p>
                  {inIframe && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex items-center justify-center gap-1.5 w-full py-2 px-3 bg-slate-100 hover:bg-slate-200 text-[#0F294A] text-xs font-semibold rounded-lg transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>เปิดหน้าเว็บแบบเต็มหน้าจอเพื่อติดตั้ง</span>
                    </a>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-2 w-full py-2.5 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-semibold rounded-lg cursor-pointer"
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
