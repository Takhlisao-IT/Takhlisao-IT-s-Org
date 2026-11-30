import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Edit3,
  FileText,
  Landmark,
  Mail,
  MapPin,
  Megaphone,
  MessageSquare,
  Phone,
  PhoneCall,
  Printer,
  QrCode,
  Search,
  Send,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import heroCivicCenterImg from '../assets/images/hero_takhli_civic_center_1795879128986.jpg';
import { OfficialLogo } from './OfficialLogo';
import { PWAInstallButton } from './PWAInstallButton';
import { formatBaht, formatThaiDateTime, TAKHLI_VILLAGES } from '../lib/api';
import { formatAppError } from '../lib/firebase';
import {
  createTaxAssessment,
  DEFAULT_CITIZEN_PORTAL_CONFIG,
  payTaxOnline,
  submitCitizenComplaint,
  subscribeCitizenPortalConfig,
  subscribePublicComplaints,
  subscribePublicTaxes,
} from '../lib/firestoreService';
import type {
  CitizenPortalConfig,
  Complaint,
  ComplaintCategory,
  ComplaintStatus,
  ComplaintUrgency,
  StaffMember,
  TaxCategory,
  TaxRecord,
} from '../types';

type CitizenTab = 'complaint' | 'tax' | 'track' | 'contact';

interface CitizenPortalProps {
  currentStaff: StaffMember | null;
  onOpenStaffLogin: () => void;
  onEnterStaffWorkspace: () => void;
  onOpenCitizenEditor?: () => void;
}

const COMPLAINT_CATEGORIES: { value: ComplaintCategory; label: string; hint: string }[] = [
  { value: 'ไฟฟ้าส่องสว่าง', label: 'ไฟฟ้าส่องสว่าง', hint: 'หลอดไฟดับ เสาไฟชำรุด' },
  { value: 'ถนนและทางเท้า', label: 'ถนนและทางเท้า', hint: 'หลุมบ่อ ผิวทางชำรุด' },
  { value: 'สาธารณภัย/น้ำท่วม', label: 'สาธารณภัย / น้ำท่วม', hint: 'ต้นไม้ล้ม ไฟไหม้ น้ำท่วม' },
  { value: 'ขยะและสิ่งแวดล้อม', label: 'ขยะและสิ่งแวดล้อม', hint: 'จุดทิ้งขยะ กลิ่นรบกวน' },
  { value: 'ประปาและแหล่งน้ำ', label: 'ประปาและแหล่งน้ำ', hint: 'ท่อแตก คลองระบายน้ำ' },
  { value: 'ปัญหาความเดือดร้อนอื่นๆ', label: 'ความเดือดร้อนอื่นๆ', hint: 'ข้อร้องเรียนทั่วไป' },
];

const STATUS_META: Record<ComplaintStatus, { label: string; step: number; tone: string }> = {
  received: { label: 'รับเรื่องแล้ว', step: 1, tone: 'text-slate-700 bg-slate-100 border-slate-300' },
  assigned: { label: 'มอบหมายหน่วยงาน', step: 2, tone: 'text-[#0F294A] bg-blue-50 border-blue-200' },
  in_progress: { label: 'กำลังดำเนินการ', step: 3, tone: 'text-amber-800 bg-amber-50 border-amber-200' },
  resolved: { label: 'ดำเนินการเสร็จสิ้น', step: 4, tone: 'text-emerald-800 bg-emerald-50 border-emerald-200' },
};

const URGENCY_LABEL: Record<ComplaintUrgency, string> = {
  normal: 'ปกติ',
  urgent: 'เร่งด่วน',
  emergency: 'ฉุกเฉิน/สาธารณภัย',
};

function toTelHref(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits ? `tel:${digits}` : 'tel:056261100';
}

function PromptPayQrGraphic({
  refCode,
  amount,
  accountName,
  promptPayNumber,
}: {
  refCode: string;
  amount: number;
  accountName: string;
  promptPayNumber: string;
}) {
  const seed = `${refCode}-${amount}-${promptPayNumber}`;
  const cells = Array.from({ length: 121 }, (_, idx) => {
    const r = Math.floor(idx / 11);
    const c = idx % 11;
    const isCorner = (r < 3 && c < 3) || (r < 3 && c > 7) || (r > 7 && c < 3);
    if (isCorner) return true;
    const charCode = seed.charCodeAt(idx % seed.length) || 37;
    return (charCode * (idx + 7)) % 5 < 2;
  });

  return (
    <div className="inline-flex flex-col items-center p-4 bg-white border border-slate-200 rounded-xl">
      <div className="text-xs font-semibold text-[#0F294A] mb-1">
        PromptPay · {accountName}
      </div>
      <div className="text-[11px] font-mono text-slate-500 mb-2 tabular-nums">
        เลขที่บัญชี / PromptPay ID: {promptPayNumber}
      </div>
      <div className="grid grid-cols-11 gap-0.5 p-2 bg-white border border-slate-300 rounded-lg">
        {cells.map((filled, i) => (
          <div key={i} className={`w-3 h-3 ${filled ? 'bg-[#0F294A]' : 'bg-white'}`} />
        ))}
      </div>
      <div className="mt-2 text-xs font-mono text-slate-600 tabular-nums">
        REF: {refCode} · {formatBaht(amount)} บาท
      </div>
    </div>
  );
}

export function CitizenPortal({
  currentStaff,
  onOpenStaffLogin,
  onEnterStaffWorkspace,
  onOpenCitizenEditor,
}: CitizenPortalProps) {
  const [activeTab, setActiveTab] = useState<CitizenTab>('complaint');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Live Firestore streams
  const [portalConfig, setPortalConfig] = useState<CitizenPortalConfig>(DEFAULT_CITIZEN_PORTAL_CONFIG);
  const [allComplaints, setAllComplaints] = useState<Complaint[]>([]);
  const [allTaxes, setAllTaxes] = useState<TaxRecord[]>([]);

  const isAdminSignedIn = Boolean(
    currentStaff &&
      (currentStaff.role === 'executive' || currentStaff.gmail.toLowerCase() === 'takhlisao@gmail.com')
  );

  // Complaint form state
  const [cmpCategory, setCmpCategory] = useState<ComplaintCategory>('ไฟฟ้าส่องสว่าง');
  const [cmpTitle, setCmpTitle] = useState('');
  const [cmpDescription, setCmpDescription] = useState('');
  const [cmpVillage, setCmpVillage] = useState(TAKHLI_VILLAGES[0]);
  const [cmpLocation, setCmpLocation] = useState('');
  const [cmpName, setCmpName] = useState('');
  const [cmpPhone, setCmpPhone] = useState('');
  const [cmpUrgency, setCmpUrgency] = useState<ComplaintUrgency>('normal');
  const [cmpSubmitting, setCmpSubmitting] = useState(false);
  const [cmpError, setCmpError] = useState<string | null>(null);
  const [submittedComplaint, setSubmittedComplaint] = useState<Complaint | null>(null);

  // Tracker state
  const [trackQuery, setTrackQuery] = useState('');
  const [selectedComplaintId, setSelectedComplaintId] = useState<string | null>(null);

  // Tax payment state
  const [taxQuery, setTaxQuery] = useState('');
  const [payingTax, setPayingTax] = useState<TaxRecord | null>(null);
  const [receiptTax, setReceiptTax] = useState<TaxRecord | null>(null);
  const [showAssessForm, setShowAssessForm] = useState(false);
  const [assessName, setAssessName] = useState('');
  const [assessCitizenId, setAssessCitizenId] = useState('');
  const [assessAddress, setAssessAddress] = useState('');
  const [assessCategory, setAssessCategory] = useState<TaxCategory>('ภาษีที่ดินและสิ่งปลูกสร้าง');
  const [assessAmount, setAssessAmount] = useState('1200');
  const [taxFeedback, setTaxFeedback] = useState<string | null>(null);
  const [payingLoading, setPayingLoading] = useState(false);
  const [payModalError, setPayModalError] = useState<string | null>(null);
  const [assessLoading, setAssessLoading] = useState(false);

  useEffect(() => {
    const unsubCfg = subscribeCitizenPortalConfig(setPortalConfig);
    const unsubCmp = subscribePublicComplaints(setAllComplaints);
    const unsubTax = subscribePublicTaxes(setAllTaxes);
    return () => {
      unsubCfg();
      unsubCmp();
      unsubTax();
    };
  }, []);

  const stats = useMemo(() => {
    const totalComplaints = allComplaints.length;
    const resolvedComplaints = allComplaints.filter((c) => c.status === 'resolved').length;
    const activeComplaints = totalComplaints - resolvedComplaints;
    const paidTaxesCount = allTaxes.filter((t) => t.status === 'paid').length;
    return { totalComplaints, resolvedComplaints, activeComplaints, paidTaxesCount };
  }, [allComplaints, allTaxes]);

  const trackedComplaints = useMemo(() => {
    const q = trackQuery.trim().toLowerCase();
    if (!q) return allComplaints;
    const digits = q.replace(/\D/g, '');
    return allComplaints.filter((c) => {
      const codeMatch = c.trackingCode.toLowerCase().includes(q);
      const textMatch = c.title.toLowerCase().includes(q) || c.village.toLowerCase().includes(q);
      const phoneMatch = digits.length >= 4 && c.reporterPhone.includes(digits.slice(-4));
      return codeMatch || textMatch || phoneMatch;
    });
  }, [allComplaints, trackQuery]);

  const selectedComplaint = useMemo(() => {
    if (selectedComplaintId) {
      const found = trackedComplaints.find((c) => c.id === selectedComplaintId);
      if (found) return found;
    }
    return trackedComplaints[0] ?? null;
  }, [trackedComplaints, selectedComplaintId]);

  const taxRecords = useMemo(() => {
    const q = taxQuery.trim().toLowerCase();
    if (!q) return allTaxes;
    const digits = q.replace(/\D/g, '');
    return allTaxes.filter((t) => {
      return (
        t.referenceNo.toLowerCase().includes(q) ||
        t.taxpayerName.toLowerCase().includes(q) ||
        (digits.length >= 8
          ? t.citizenIdLookup === `${digits.slice(0, 5)}-${digits.slice(-3)}` ||
            t.citizenIdLookup.includes(digits)
          : digits.length >= 4 && t.citizenIdLookup.includes(digits))
      );
    });
  }, [allTaxes, taxQuery]);

  async function handleSubmitComplaint(e: React.FormEvent) {
    e.preventDefault();
    setCmpSubmitting(true);
    setCmpError(null);
    try {
      const created = await submitCitizenComplaint({
        category: cmpCategory,
        title: cmpTitle,
        description: cmpDescription,
        village: cmpVillage,
        locationDetail: cmpLocation,
        reporterName: cmpName,
        reporterPhone: cmpPhone,
        urgency: cmpUrgency,
        existingCount: allComplaints.length,
      });
      setSubmittedComplaint(created);
      setCmpTitle('');
      setCmpDescription('');
      setCmpLocation('');
      setCmpName('');
      setCmpPhone('');
    } catch (err) {
      setCmpError(formatAppError(err, 'ไม่สามารถส่งเรื่องร้องเรียนได้'));
    } finally {
      setCmpSubmitting(false);
    }
  }

  async function handleConfirmPayment(tax: TaxRecord) {
    setPayingLoading(true);
    setPayModalError(null);
    setTaxFeedback(null);
    try {
      const paid = await payTaxOnline(tax, stats.paidTaxesCount);
      setPayingTax(null);
      setReceiptTax(paid);
    } catch (err) {
      const msg = formatAppError(err, 'ชำระเงินไม่สำเร็จ');
      setPayModalError(msg);
      setTaxFeedback(msg);
    } finally {
      setPayingLoading(false);
    }
  }

  async function handleCreateAssessment(e: React.FormEvent) {
    e.preventDefault();
    setTaxFeedback(null);
    setAssessLoading(true);
    try {
      const created = await createTaxAssessment({
        taxpayerName: assessName,
        citizenId: assessCitizenId,
        address: assessAddress,
        category: assessCategory,
        amount: Number(assessAmount),
        existingCount: allTaxes.length,
      });
      setShowAssessForm(false);
      setAssessName('');
      setAssessCitizenId('');
      setAssessAddress('');
      setPayModalError(null);
      setPayingTax(created);
    } catch (err) {
      setTaxFeedback(formatAppError(err, 'บันทึกการประเมินไม่สำเร็จ'));
    } finally {
      setAssessLoading(false);
    }
  }

  function jumpToSection(tab: CitizenTab) {
    setActiveTab(tab);
    const el = document.getElementById('citizen-service-hub');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2200);
    } catch {
      // Clipboard fallback ignored quietly
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col pb-20 lg:pb-0">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4 sm:gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center gap-3 whitespace-nowrap shrink-0"
          >
            <OfficialLogo size="sm" />
            <div className="leading-tight">
              <div className="text-base sm:text-lg font-bold tracking-tight text-[#0F294A]">
                {portalConfig.organizationName}
              </div>
              <div className="text-[11px] text-slate-500 hidden sm:block">
                ศูนย์บริการประชาชนเบ็ดเสร็จ
              </div>
            </div>
          </a>

          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="hover:text-[#0F294A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              หน้าหลัก
            </button>
            <button
              type="button"
              onClick={() => jumpToSection('complaint')}
              className={`hover:text-[#0F294A] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'complaint'
                  ? 'text-[#0F294A] font-semibold underline underline-offset-8 decoration-[#C59B27] decoration-2'
                  : ''
              }`}
            >
              แจ้งร้องเรียน
            </button>
            <button
              type="button"
              onClick={() => jumpToSection('tax')}
              className={`hover:text-[#0F294A] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'tax'
                  ? 'text-[#0F294A] font-semibold underline underline-offset-8 decoration-[#C59B27] decoration-2'
                  : ''
              }`}
            >
              ชำระภาษีและค่าธรรมเนียม
            </button>
            <button
              type="button"
              onClick={() => jumpToSection('track')}
              className={`hover:text-[#0F294A] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'track'
                  ? 'text-[#0F294A] font-semibold underline underline-offset-8 decoration-[#C59B27] decoration-2'
                  : ''
              }`}
            >
              ติดตามสถานะคำร้อง
            </button>
            <button
              type="button"
              onClick={() => jumpToSection('contact')}
              className={`hover:text-[#0F294A] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'contact'
                  ? 'text-[#0F294A] font-semibold underline underline-offset-8 decoration-[#C59B27] decoration-2'
                  : ''
              }`}
            >
              ติดต่อเจ้าหน้าที่
            </button>
          </nav>

          <div className="shrink-0 flex items-center gap-2">
            <a
              href={toTelHref(portalConfig.emergencyPhone)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0F294A] bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <PhoneCall className="w-3.5 h-3.5 text-[#9E7B16]" />
              <span className="tabular-nums">สายด่วน {portalConfig.emergencyPhone}</span>
            </a>
            {currentStaff ? (
              <button
                type="button"
                onClick={onEnterStaffWorkspace}
                className="min-h-[44px] px-4 py-2 bg-[#0F294A] hover:bg-[#163A66] text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                ศูนย์งานเจ้าหน้าที่
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenStaffLogin}
                className="min-h-[44px] px-4 py-2 bg-[#0F294A] hover:bg-[#163A66] text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                เข้าสู่ระบบพนักงาน / Admin
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="top" className="flex-1 no-print">
        {portalConfig.announcementEnabled && portalConfig.announcementText.trim().length > 0 && (
          <div className="bg-[#C59B27] text-[#091B33] border-b border-[#9E7B16]">
            <div className="max-w-7xl mx-auto px-4 sm:px-8 py-2.5 flex items-center gap-2.5 text-xs sm:text-sm font-bold">
              <Megaphone className="w-4 h-4 shrink-0" />
              <span>{portalConfig.announcementText}</span>
            </div>
          </div>
        )}

        {/* Hero Banner + Direct Citizen Action Cards */}
        <section className="bg-[#0F294A] text-white border-b-4 border-[#C59B27]">
          <div className="max-w-7xl mx-auto px-4 sm:px-8 py-8 lg:py-12">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
              <div className="lg:col-span-7 flex flex-col justify-between">
                <div>
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#D8B44B] tracking-wide">
                    <span>{portalConfig.organizationName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{portalConfig.locationSubtitle}</span>
                  </div>

                  <h1 className="mt-3 text-2xl sm:text-4xl font-bold tracking-tight text-white leading-snug text-balance">
                    {portalConfig.heroTitle}
                  </h1>

                  <p className="mt-3 text-sm sm:text-base text-slate-200 leading-relaxed max-w-2xl">
                    {portalConfig.heroSubtitle}
                  </p>
                </div>

                {/* 3 Big Citizen Shortcut Cards */}
                <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => jumpToSection('complaint')}
                    className={`min-h-[84px] text-left p-4 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between ${
                      activeTab === 'complaint'
                        ? 'bg-white text-[#0F294A] border-[#C59B27]'
                        : 'bg-[#163A66] hover:bg-[#1E4E8C] text-white border-white/15'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <Megaphone
                        className={`w-5 h-5 ${activeTab === 'complaint' ? 'text-[#9E7B16]' : 'text-[#D8B44B]'}`}
                      />
                      <ArrowRight className="w-4 h-4 opacity-70" />
                    </div>
                    <div className="mt-2">
                      <div className="text-sm font-bold">1. แจ้งเรื่องร้องเรียน</div>
                      <div
                        className={`text-xs mt-0.5 ${
                          activeTab === 'complaint' ? 'text-slate-600' : 'text-slate-300'
                        }`}
                      >
                        ส่งถึงกองที่รับผิดชอบทันที
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => jumpToSection('tax')}
                    className={`min-h-[84px] text-left p-4 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between ${
                      activeTab === 'tax'
                        ? 'bg-white text-[#0F294A] border-[#C59B27]'
                        : 'bg-[#163A66] hover:bg-[#1E4E8C] text-white border-white/15'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <CreditCard
                        className={`w-5 h-5 ${activeTab === 'tax' ? 'text-[#9E7B16]' : 'text-[#D8B44B]'}`}
                      />
                      <ArrowRight className="w-4 h-4 opacity-70" />
                    </div>
                    <div className="mt-2">
                      <div className="text-sm font-bold">2. ชำระภาษี / ค่าธรรมเนียม</div>
                      <div
                        className={`text-xs mt-0.5 ${
                          activeTab === 'tax' ? 'text-slate-600' : 'text-slate-300'
                        }`}
                      >
                        สแกน PromptPay รับใบเสร็จทันที
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => jumpToSection('track')}
                    className={`min-h-[84px] text-left p-4 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between ${
                      activeTab === 'track'
                        ? 'bg-white text-[#0F294A] border-[#C59B27]'
                        : 'bg-[#163A66] hover:bg-[#1E4E8C] text-white border-white/15'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <Search
                        className={`w-5 h-5 ${activeTab === 'track' ? 'text-[#9E7B16]' : 'text-[#D8B44B]'}`}
                      />
                      <ArrowRight className="w-4 h-4 opacity-70" />
                    </div>
                    <div className="mt-2">
                      <div className="text-sm font-bold">3. ติดตามสถานะคำร้อง</div>
                      <div
                        className={`text-xs mt-0.5 ${
                          activeTab === 'track' ? 'text-slate-600' : 'text-slate-300'
                        }`}
                      >
                        เช็กความคืบหน้าเรียลไทม์
                      </div>
                    </div>
                  </button>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => jumpToSection('contact')}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 bg-[#C59B27] hover:bg-[#D8B44B] text-[#091B33] text-sm font-bold rounded-lg transition-colors cursor-pointer"
                  >
                    <Phone className="w-4 h-4" />
                    <span>ช่องทางติดต่อเจ้าหน้าที่ทุกกอง</span>
                  </button>
                  <PWAInstallButton variant="dark" />
                </div>
              </div>

              <div className="lg:col-span-5 relative rounded-2xl overflow-hidden border border-white/20 bg-[#091B33] min-h-[220px] sm:min-h-[270px]">
                {!heroImgFailed ? (
                  <img
                    src={heroCivicCenterImg}
                    alt="อาคารสำนักงานองค์การบริหารส่วนตำบลตาคลี จังหวัดนครสวรรค์"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#0F294A] to-[#163A66] flex items-center justify-center p-8">
                    <Building2 className="w-20 h-20 text-[#D8B44B]" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#091B33]/90 via-[#091B33]/25 to-transparent" />
                <div className="absolute bottom-0 inset-x-0 p-5 flex items-end justify-between gap-4">
                  <div className="text-white">
                    <div className="text-xs font-semibold text-[#D8B44B]">
                      {portalConfig.heroBadgeText}
                    </div>
                    <div className="text-sm sm:text-base font-bold mt-0.5">
                      {portalConfig.heroSubCaption}
                    </div>
                  </div>
                  <OfficialLogo size="md" className="hidden sm:block" />
                </div>
              </div>
            </div>

            {/* 4-Column Operational Summary Strip */}
            <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <div className="bg-white/10 border border-white/15 rounded-xl p-4">
                <div className="text-xs text-slate-300">เรื่องร้องเรียนทั้งหมด</div>
                <div className="mt-1 text-xl sm:text-2xl font-bold text-white tabular-nums">
                  {stats.totalComplaints} เรื่อง
                </div>
              </div>
              <div className="bg-white/10 border border-white/15 rounded-xl p-4">
                <div className="text-xs text-slate-300">แก้ไขเสร็จสิ้นแล้ว</div>
                <div className="mt-1 text-xl sm:text-2xl font-bold text-[#D8B44B] tabular-nums">
                  {stats.resolvedComplaints} เรื่อง
                </div>
              </div>
              <div className="bg-white/10 border border-white/15 rounded-xl p-4">
                <div className="text-xs text-slate-300">กำลังดำเนินการ</div>
                <div className="mt-1 text-xl sm:text-2xl font-bold text-white tabular-nums">
                  {stats.activeComplaints} เรื่อง
                </div>
              </div>
              <div className="bg-white/10 border border-white/15 rounded-xl p-4">
                <div className="text-xs text-slate-300">ใบเสร็จภาษีออนไลน์</div>
                <div className="mt-1 text-xl sm:text-2xl font-bold text-white tabular-nums">
                  {stats.paidTaxesCount} ฉบับ
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Main Citizen Service Hub */}
        <section id="citizen-service-hub" className="max-w-7xl mx-auto px-4 sm:px-8 py-8 sm:py-12">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-xl sm:text-2xl font-bold text-[#0F294A]">
                  เลือกบริการที่ต้องการดำเนินการ
                </h2>
                {isAdminSignedIn && onOpenCitizenEditor && (
                  <button
                    type="button"
                    onClick={onOpenCitizenEditor}
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#C59B27] hover:bg-[#D8B44B] text-[#091B33] text-xs font-bold rounded-lg transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>แก้ไขหน้าประชาชน (Admin)</span>
                  </button>
                )}
              </div>
              <p className="text-sm text-slate-600 mt-1">
                เข้าใช้งานได้ทันทีบนมือถือและคอมพิวเตอร์ ข้อมูลเชื่อมตรงกับเจ้าหน้าที่ผู้รับผิดชอบ
              </p>
            </div>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 p-1 bg-slate-200/70 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setActiveTab('complaint')}
                className={`min-h-[44px] px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'complaint'
                    ? 'bg-[#0F294A] text-white shadow-xs'
                    : 'text-slate-700 hover:text-[#0F294A]'
                }`}
              >
                แจ้งร้องเรียน
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('tax')}
                className={`min-h-[44px] px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'tax'
                    ? 'bg-[#0F294A] text-white shadow-xs'
                    : 'text-slate-700 hover:text-[#0F294A]'
                }`}
              >
                ชำระภาษี / ค่าธรรมเนียม
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('track')}
                className={`min-h-[44px] px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'track'
                    ? 'bg-[#0F294A] text-white shadow-xs'
                    : 'text-slate-700 hover:text-[#0F294A]'
                }`}
              >
                ติดตามสถานะคำร้อง
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('contact')}
                className={`min-h-[44px] px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'contact'
                    ? 'bg-[#0F294A] text-white shadow-xs'
                    : 'text-slate-700 hover:text-[#0F294A]'
                }`}
              >
                ติดต่อเจ้าหน้าที่
              </button>
            </div>
          </div>

          {/* TAB 1: CITIZEN COMPLAINT FORM */}
          {activeTab === 'complaint' && (
            <div className="mt-6 sm:mt-8 grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8">
              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-5 sm:p-8 shadow-xs">
                <div className="pb-4 border-b border-slate-200">
                  <h3 className="text-lg sm:text-xl font-bold text-[#0F294A]">
                    แจ้งเรื่องร้องเรียน / เหตุสาธารณภัยออนไลน์
                  </h3>
                  <p className="text-sm text-slate-600 mt-1">
                    กรอกรายละเอียด 3 ขั้นตอนง่ายๆ ระบบจะส่งแจ้งเตือนไปยังกองที่รับผิดชอบทันที
                  </p>
                </div>

                {submittedComplaint ? (
                  <div className="mt-6 bg-slate-50 border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
                    <div className="flex items-start gap-3">
                      <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
                      <div>
                        <h4 className="text-lg font-bold text-slate-900">
                          ส่งเรื่องร้องเรียนเข้าระบบเรียบร้อยแล้ว
                        </h4>
                        <p className="text-sm text-slate-600 mt-1">
                          ระบบได้แจ้งเตือนไปยัง <strong>{submittedComplaint.assignedDepartment}</strong> เพื่อดำเนินการแล้ว
                          กรุณาบันทึกรหัสติดตามเรื่องของท่านไว้
                        </p>
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <div className="text-xs text-slate-500">รหัสติดตามเรื่อง (Tracking ID)</div>
                        <div className="text-2xl font-bold font-mono text-[#0F294A] tabular-nums mt-0.5">
                          {submittedComplaint.trackingCode}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyText('cmp-code', submittedComplaint.trackingCode)}
                        className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-[#0F294A] hover:bg-slate-50 cursor-pointer"
                      >
                        {copiedKey === 'cmp-code' ? (
                          <>
                            <Check className="w-4 h-4 text-emerald-700" />
                            <span>คัดลอกรหัสแล้ว</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-4 h-4" />
                            <span>คัดลอกรหัสติดตาม</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setTrackQuery(submittedComplaint.trackingCode);
                          setSelectedComplaintId(submittedComplaint.id);
                          setActiveTab('track');
                        }}
                        className="min-h-[44px] flex-1 px-5 py-2.5 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        ติดตามสถานะเรื่องนี้ทันที
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubmittedComplaint(null)}
                        className="min-h-[44px] px-5 py-2.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        แจ้งเรื่องเพิ่มเติม
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmitComplaint} className="mt-6 space-y-6">
                    <div>
                      <div className="text-sm font-bold text-[#0F294A] mb-2.5">
                        ขั้นตอนที่ 1 · เลือกประเภทเรื่องที่ต้องการแจ้ง
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {COMPLAINT_CATEGORIES.map((item) => {
                          const selected = cmpCategory === item.value;
                          return (
                            <button
                              key={item.value}
                              type="button"
                              onClick={() => setCmpCategory(item.value)}
                              className={`min-h-[60px] text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                                selected
                                  ? 'border-[#0F294A] bg-[#0F294A] text-white'
                                  : 'border-slate-200 hover:border-slate-300 bg-white text-slate-800'
                              }`}
                            >
                              <div className="text-sm font-bold">{item.label}</div>
                              <div
                                className={`text-xs mt-0.5 ${
                                  selected ? 'text-[#D8B44B]' : 'text-slate-500'
                                }`}
                              >
                                {item.hint}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="text-sm font-bold text-[#0F294A]">
                        ขั้นตอนที่ 2 · ระบุสถานที่และรายละเอียดปัญหา
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="cmp-village" className="block text-sm font-medium text-slate-800 mb-1.5">
                            พื้นที่หมู่บ้าน
                          </label>
                          <select
                            id="cmp-village"
                            value={cmpVillage}
                            onChange={(e) => setCmpVillage(e.target.value)}
                            className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                          >
                            {TAKHLI_VILLAGES.map((v) => (
                              <option key={v} value={v}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label htmlFor="cmp-urgency" className="block text-sm font-medium text-slate-800 mb-1.5">
                            ระดับความเร่งด่วน
                          </label>
                          <select
                            id="cmp-urgency"
                            value={cmpUrgency}
                            onChange={(e) => setCmpUrgency(e.target.value as ComplaintUrgency)}
                            className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                          >
                            <option value="normal">ปกติ (ดำเนินการตามลำดับ)</option>
                            <option value="urgent">เร่งด่วน (กระทบความปลอดภัย)</option>
                            <option value="emergency">ฉุกเฉิน / สาธารณภัย (แจ้งทีม ปภ. ทันที)</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label htmlFor="cmp-title" className="block text-sm font-medium text-slate-800 mb-1.5">
                          หัวข้อปัญหาที่พบ
                        </label>
                        <input
                          id="cmp-title"
                          type="text"
                          required
                          maxLength={200}
                          value={cmpTitle}
                          onChange={(e) => setCmpTitle(e.target.value)}
                          placeholder="เช่น ไฟส่องสว่างริมถนนดับ 2 ต้น บริเวณหน้าศาลาประชาคม"
                          className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                        />
                      </div>

                      <div>
                        <label htmlFor="cmp-location" className="block text-sm font-medium text-slate-800 mb-1.5">
                          จุดสังเกต / พิกัดใกล้เคียง (ไม่บังคับ)
                        </label>
                        <input
                          id="cmp-location"
                          type="text"
                          maxLength={300}
                          value={cmpLocation}
                          onChange={(e) => setCmpLocation(e.target.value)}
                          placeholder="ระบุซอย หน้าบ้านเลขที่ หรือจุดอ้างอิงใกล้เคียง"
                          className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                        />
                      </div>

                      <div>
                        <label htmlFor="cmp-desc" className="block text-sm font-medium text-slate-800 mb-1.5">
                          รายละเอียดเพิ่มเติม
                        </label>
                        <textarea
                          id="cmp-desc"
                          rows={3}
                          required
                          maxLength={2000}
                          value={cmpDescription}
                          onChange={(e) => setCmpDescription(e.target.value)}
                          placeholder="อธิบายลักษณะปัญหาเพื่อให้เจ้าหน้าที่เตรียมอุปกรณ์เข้าแก้ไขได้รวดเร็ว"
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                        />
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="text-sm font-bold text-[#0F294A]">
                        ขั้นตอนที่ 3 · ข้อมูลผู้แจ้งเพื่อติดต่อกลับ
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="cmp-name" className="block text-sm font-medium text-slate-800 mb-1.5">
                            ชื่อ-นามสกุลผู้แจ้ง
                          </label>
                          <input
                            id="cmp-name"
                            type="text"
                            required
                            maxLength={120}
                            value={cmpName}
                            onChange={(e) => setCmpName(e.target.value)}
                            placeholder="ระบุชื่อผู้ติดต่อ"
                            className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                          />
                        </div>
                        <div>
                          <label htmlFor="cmp-phone" className="block text-sm font-medium text-slate-800 mb-1.5">
                            เบอร์โทรศัพท์มือถือ
                          </label>
                          <input
                            id="cmp-phone"
                            type="tel"
                            required
                            maxLength={32}
                            value={cmpPhone}
                            onChange={(e) => setCmpPhone(e.target.value)}
                            placeholder="08x-xxx-xxxx"
                            className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                          />
                        </div>
                      </div>
                    </div>

                    {cmpError && (
                      <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
                        {cmpError}
                      </div>
                    )}

                    <div className="pt-2 flex justify-end">
                      <button
                        type="submit"
                        disabled={cmpSubmitting}
                        className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2 px-7 py-3 bg-[#0F294A] hover:bg-[#163A66] disabled:opacity-60 text-white text-sm font-bold rounded-xl transition-colors cursor-pointer"
                      >
                        <Send className="w-4 h-4 text-[#D8B44B]" />
                        <span>{cmpSubmitting ? 'กำลังส่งข้อมูล...' : 'ส่งเรื่องร้องเรียนเข้าระบบ'}</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>

              <aside className="lg:col-span-4 space-y-5">
                <div className="bg-white border border-slate-200 rounded-2xl p-6">
                  <h4 className="text-base font-bold text-[#0F294A]">ขั้นตอนดำเนินการหลังแจ้งเรื่อง</h4>
                  <ol className="mt-4 space-y-4 text-sm text-slate-700">
                    <li className="pb-3 border-b border-slate-200">
                      <div className="font-bold text-slate-900">1. คัดแยกกองรับผิดชอบอัตโนมัติ</div>
                      <p className="text-xs text-slate-600 mt-1">
                        ส่งเรื่องพร้อมแจ้งเตือนตรงไปยังกองช่าง งาน ปภ. กองสาธารณสุข หรือสำนักปลัดทันที
                      </p>
                    </li>
                    <li className="pb-3 border-b border-slate-200">
                      <div className="font-bold text-slate-900">2. เจ้าหน้าที่ตรวจสอบและลงพื้นที่</div>
                      <p className="text-xs text-slate-600 mt-1">
                        หัวหน้ากองมอบหมายผู้รับผิดชอบและอัปเดตสถานะความคืบหน้าให้ประชาชนทราบทันที
                      </p>
                    </li>
                    <li>
                      <div className="font-bold text-slate-900">3. ตรวจสอบย้อนหลังด้วยรหัสติดตาม</div>
                      <p className="text-xs text-slate-600 mt-1">
                        ใช้รหัส TK-2569-xxxx หรือเลขท้ายเบอร์โทร 4 หลักตรวจสอบผลได้ตลอด 24 ชั่วโมง
                      </p>
                    </li>
                  </ol>
                </div>

                <div className="bg-[#0F294A] text-white rounded-2xl p-6 border border-[#C59B27]/40">
                  <div className="flex items-center gap-2 text-[#D8B44B] text-xs font-bold">
                    <ShieldAlert className="w-4 h-4" />
                    <span>แจ้งเหตุฉุกเฉินทางโทรศัพท์ 24 ชม.</span>
                  </div>
                  <div className="mt-3 text-2xl font-bold tabular-nums">{portalConfig.emergencyPhone}</div>
                  <p className="mt-2 text-xs text-slate-300 leading-relaxed">
                    ศูนย์ป้องกันและบรรเทาสาธารณภัย {portalConfig.organizationName} พร้อมรถดับเพลิง รถกระเช้า และทีมกู้ภัยเคลื่อนที่เร็ว
                  </p>
                  <a
                    href={toTelHref(portalConfig.emergencyPhone)}
                    className="mt-4 min-h-[44px] w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#C59B27] hover:bg-[#D8B44B] text-[#091B33] text-sm font-bold rounded-lg transition-colors"
                  >
                    <PhoneCall className="w-4 h-4" />
                    <span>โทรแจ้งเหตุฉุกเฉินทันที</span>
                  </a>
                </div>
              </aside>
            </div>
          )}

          {/* TAB 2: ONLINE TAX & FEE PAYMENT */}
          {activeTab === 'tax' && (
            <div className="mt-6 sm:mt-8 space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-8 shadow-xs">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200">
                  <div>
                    <h3 className="text-lg sm:text-xl font-bold text-[#0F294A]">
                      ชำระภาษีและค่าธรรมเนียมออนไลน์
                    </h3>
                    <p className="text-sm text-slate-600 mt-1">
                      {portalConfig.taxGuideNote}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAssessForm((v) => !v)}
                    className="min-h-[44px] px-4 py-2.5 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {showAssessForm ? 'ซ่อนแบบฟอร์มยื่นชำระใหม่' : '+ ยื่นชำระภาษี / ค่าธรรมเนียมด้วยตนเอง'}
                  </button>
                </div>

                {taxFeedback && (
                  <div className="mt-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
                    {taxFeedback}
                  </div>
                )}

                {showAssessForm && (
                  <form
                    onSubmit={handleCreateAssessment}
                    className="mt-6 bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4"
                  >
                    <h4 className="text-base font-bold text-[#0F294A]">ยื่นรายการและชำระค่าธรรมเนียมออนไลน์</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">ประเภทภาษี / ค่าธรรมเนียม</label>
                        <select
                          value={assessCategory}
                          onChange={(e) => setAssessCategory(e.target.value as TaxCategory)}
                          className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="ภาษีที่ดินและสิ่งปลูกสร้าง">ภาษีที่ดินและสิ่งปลูกสร้าง</option>
                          <option value="ภาษีป้าย">ภาษีป้าย</option>
                          <option value="ค่าธรรมเนียมเก็บขนขยะมูลฝอย">ค่าธรรมเนียมเก็บขนขยะมูลฝอย</option>
                          <option value="ค่าธรรมเนียมใบอนุญาต/อื่นๆ">ค่าธรรมเนียมใบอนุญาต / อื่นๆ</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">ชื่อ-นามสกุล / นิติบุคคล</label>
                        <input
                          type="text"
                          required
                          maxLength={140}
                          value={assessName}
                          onChange={(e) => setAssessName(e.target.value)}
                          placeholder="ระบุชื่อผู้ชำระ"
                          className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">เลขประจำตัวประชาชน (13 หลัก)</label>
                        <input
                          type="text"
                          required
                          value={assessCitizenId}
                          onChange={(e) => setAssessCitizenId(e.target.value)}
                          placeholder="1600400123821"
                          className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 mb-1">ที่อยู่ / ที่ตั้งทรัพย์สินในเขต ต.ตาคลี</label>
                        <input
                          type="text"
                          required
                          maxLength={250}
                          value={assessAddress}
                          onChange={(e) => setAssessAddress(e.target.value)}
                          placeholder="บ้านเลขที่ หมู่บ้าน ตำบลตาคลี"
                          className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">ยอดเงินที่ต้องชำระ (บาท)</label>
                        <input
                          type="number"
                          min={1}
                          step="0.01"
                          required
                          value={assessAmount}
                          onChange={(e) => setAssessAmount(e.target.value)}
                          className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={assessLoading}
                        className="min-h-[44px] px-5 py-2.5 bg-[#0F294A] hover:bg-[#163A66] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        {assessLoading ? 'กำลังสร้างรายการ...' : 'สร้างรายการและแสดง QR ชำระเงิน'}
                      </button>
                    </div>
                  </form>
                )}

                <div className="mt-6 flex flex-col sm:flex-row gap-3">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={taxQuery}
                      onChange={(e) => setTaxQuery(e.target.value)}
                      placeholder="ค้นหาด้วยเลขบัตรประชาชน (เช่น 1600400123821), ชื่อผู้เสียภาษี หรือรหัส TAX-69-00418"
                      className="w-full min-h-[46px] pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                    />
                  </div>
                </div>

                {/* Mobile Card List */}
                <div className="mt-5 space-y-3 md:hidden">
                  {taxRecords.length === 0 ? (
                    <div className="p-6 text-center text-sm text-slate-500 border border-slate-200 rounded-xl">
                      ไม่พบรายการภาษีตามเงื่อนไขที่ค้นหา
                    </div>
                  ) : (
                    taxRecords.map((item) => (
                      <div key={item.id} className="border border-slate-200 rounded-xl p-4 bg-white space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-mono font-bold text-[#0F294A] tabular-nums">
                              {item.referenceNo} · ปี {item.fiscalYear}
                            </div>
                            <div className="text-sm font-bold text-slate-900 mt-0.5">{item.taxpayerName}</div>
                            <div className="text-xs text-slate-600 mt-0.5">{item.category}</div>
                          </div>
                          <div className="text-right">
                            <div className="text-base font-bold font-mono text-[#0F294A] tabular-nums">
                              {formatBaht(item.amount)} ฿
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {item.status === 'paid' ? 'ชำระแล้ว' : `กำหนด ${item.dueDate}`}
                            </div>
                          </div>
                        </div>
                        <div className="pt-2 border-t border-slate-100">
                          {item.status === 'pending' ? (
                            <button
                              type="button"
                              onClick={() => setPayingTax(item)}
                              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-semibold rounded-lg cursor-pointer"
                            >
                              <QrCode className="w-4 h-4 text-[#D8B44B]" />
                              <span>สแกนชำระเงินทันที</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setReceiptTax(item)}
                              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-slate-50 hover:bg-slate-100 text-[#0F294A] border border-slate-300 text-sm font-semibold rounded-lg cursor-pointer"
                            >
                              <FileText className="w-4 h-4" />
                              <span>ดูใบเสร็จรับเงิน ({item.receiptNo})</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block mt-6 overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">รหัสอ้างอิง</th>
                        <th className="py-3 px-4">ผู้เสียภาษี</th>
                        <th className="py-3 px-4">รายการภาษี / ค่าธรรมเนียม</th>
                        <th className="py-3 px-4">ปีงบประมาณ</th>
                        <th className="py-3 px-4 text-right">จำนวนเงิน (บาท)</th>
                        <th className="py-3 px-4">สถานะ</th>
                        <th className="py-3 px-4 text-right">ดำเนินการ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {taxRecords.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-500">
                            ไม่พบรายการภาษีตามเงื่อนไขที่ค้นหา
                          </td>
                        </tr>
                      ) : (
                        taxRecords.map((item) => (
                          <tr key={item.id} className="hover:bg-slate-50/70">
                            <td className="py-3.5 px-4 font-mono text-xs text-[#0F294A] font-semibold tabular-nums">
                              {item.referenceNo}
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="font-medium text-slate-900">{item.taxpayerName}</div>
                              <div className="text-xs text-slate-500">
                                {item.citizenIdMasked} · {item.address}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-slate-700">{item.category}</td>
                            <td className="py-3.5 px-4 tabular-nums text-slate-700">{item.fiscalYear}</td>
                            <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                              {formatBaht(item.amount)}
                            </td>
                            <td className="py-3.5 px-4">
                              {item.status === 'paid' ? (
                                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800">
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                                  ชำระแล้ว
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800">
                                  <Clock className="w-3.5 h-3.5 text-amber-700" />
                                  รอชำระภายใน {item.dueDate}
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              {item.status === 'pending' ? (
                                <button
                                  type="button"
                                  onClick={() => setPayingTax(item)}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F294A] hover:bg-[#163A66] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                                >
                                  <QrCode className="w-3.5 h-3.5 text-[#D8B44B]" />
                                  <span>ชำระเงิน</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setReceiptTax(item)}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-[#0F294A] border border-slate-300 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                  <span>ดูใบเสร็จ</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: REAL-TIME COMPLAINT TRACKER */}
          {activeTab === 'track' && (
            <div className="mt-6 sm:mt-8">
              <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-8 shadow-xs">
                <div className="pb-5 border-b border-slate-200">
                  <h3 className="text-lg sm:text-xl font-bold text-[#0F294A]">
                    ติดตามสถานะคำร้องแบบเรียลไทม์
                  </h3>
                  <p className="text-sm text-slate-600 mt-1">
                    กรอกเลขที่ติดตามเรื่อง (เช่น TK-2569-0101), ชื่อหมู่บ้าน หรือเบอร์โทรศัพท์ 4 ตัวท้าย
                  </p>
                </div>

                <div className="mt-5 flex flex-col sm:flex-row gap-3">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={trackQuery}
                      onChange={(e) => setTrackQuery(e.target.value)}
                      placeholder="ค้นหาด้วยรหัสติดตาม TK-2569-0101, ชื่อหมู่บ้าน หรือเลขท้ายเบอร์โทร 4 หลัก"
                      className="w-full min-h-[46px] pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                    />
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-5 border border-slate-200 rounded-xl divide-y divide-slate-200 max-h-[420px] lg:max-h-[560px] overflow-y-auto">
                    {trackedComplaints.length === 0 ? (
                      <div className="p-8 text-center text-sm text-slate-500">
                        ไม่พบเรื่องร้องเรียนที่ตรงกับคำค้นหา
                      </div>
                    ) : (
                      trackedComplaints.map((c) => {
                        const active = selectedComplaint?.id === c.id;
                        const st = STATUS_META[c.status];
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setSelectedComplaintId(c.id)}
                            className={`w-full min-h-[72px] text-left p-4 transition-colors cursor-pointer ${
                              active ? 'bg-[#0F294A]/5 border-r-2 border-[#0F294A]' : 'bg-white hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                              <span className="font-mono font-bold text-[#0F294A] tabular-nums">
                                {c.trackingCode}
                              </span>
                              <span className="font-semibold">{st.label}</span>
                            </div>
                            <div className="mt-1 text-sm font-semibold text-slate-900 line-clamp-2">
                              {c.title}
                            </div>
                            <div className="mt-1 text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                              <span>{c.village}</span>
                              <span aria-hidden="true">·</span>
                              <span>{c.assignedDepartment}</span>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>

                  <div className="lg:col-span-7 border border-slate-200 rounded-xl p-5 sm:p-6 bg-slate-50/70">
                    {selectedComplaint ? (
                      <div className="space-y-6">
                        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                          <div>
                            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-[#0F294A] tabular-nums">
                                {selectedComplaint.trackingCode}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{selectedComplaint.category}</span>
                              <span aria-hidden="true">·</span>
                              <span>ความเร่งด่วน: {URGENCY_LABEL[selectedComplaint.urgency]}</span>
                            </div>
                            <h4 className="text-lg font-bold text-slate-900 mt-1.5">
                              {selectedComplaint.title}
                            </h4>
                          </div>
                          <div
                            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                              STATUS_META[selectedComplaint.status].tone
                            }`}
                          >
                            {STATUS_META[selectedComplaint.status].label}
                          </div>
                        </div>

                        <div className="grid grid-cols-4 gap-2">
                          {(['received', 'assigned', 'in_progress', 'resolved'] as ComplaintStatus[]).map(
                            (stepKey, idx) => {
                              const currentStep = STATUS_META[selectedComplaint.status].step;
                              const done = idx + 1 <= currentStep;
                              return (
                                <div key={stepKey} className="space-y-1.5">
                                  <div className={`h-2 rounded-full ${done ? 'bg-[#0F294A]' : 'bg-slate-200'}`} />
                                  <div className={`text-[11px] sm:text-xs font-medium ${done ? 'text-[#0F294A]' : 'text-slate-400'}`}>
                                    {STATUS_META[stepKey].label}
                                  </div>
                                </div>
                              );
                            }
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm bg-white border border-slate-200 rounded-xl p-4">
                          <div>
                            <div className="text-xs text-slate-500">สถานที่เกิดเหตุ</div>
                            <div className="font-medium text-slate-900 mt-0.5">{selectedComplaint.village}</div>
                          </div>
                          <div>
                            <div className="text-xs text-slate-500">หน่วยงานรับผิดชอบ</div>
                            <div className="font-medium text-slate-900 mt-0.5">
                              {selectedComplaint.assignedDepartment}
                              {selectedComplaint.assignedOfficer ? ` (${selectedComplaint.assignedOfficer})` : ''}
                            </div>
                          </div>
                          <div className="sm:col-span-2">
                            <div className="text-xs text-slate-500">รายละเอียดปัญหา</div>
                            <div className="text-slate-700 mt-0.5">{selectedComplaint.description}</div>
                          </div>
                          {selectedComplaint.resolutionNote && (
                            <div className="sm:col-span-2 pt-3 border-t border-slate-200">
                              <div className="text-xs font-semibold text-[#0F294A]">บันทึกผลการดำเนินงานล่าสุด</div>
                              <div className="text-slate-800 mt-0.5">{selectedComplaint.resolutionNote}</div>
                            </div>
                          )}
                        </div>

                        <div>
                          <h5 className="text-sm font-bold text-slate-900 mb-3">
                            ไทม์ไลน์การดำเนินการจากหน่วยงานที่เกี่ยวข้อง
                          </h5>
                          <div className="space-y-3">
                            {[...selectedComplaint.timeline].reverse().map((entry, idx) => (
                              <div
                                key={`${entry.timestamp}-${idx}`}
                                className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2"
                              >
                                <div>
                                  <div className="text-sm font-semibold text-[#0F294A]">{entry.label}</div>
                                  <div className="text-xs text-slate-600 mt-0.5">{entry.note}</div>
                                  <div className="text-xs text-slate-500 mt-1">ผู้บันทึก: {entry.actor}</div>
                                </div>
                                <div className="text-xs font-mono text-slate-500 whitespace-nowrap tabular-nums">
                                  {formatThaiDateTime(entry.timestamp)}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="py-12 text-center text-sm text-slate-500">
                        เลือกรายการเพื่อดูรายละเอียดและสถานะแบบเรียลไทม์
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: CONTACT STAFF & DEPARTMENTS */}
          {activeTab === 'contact' && (
            <div className="mt-6 sm:mt-8 space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-5 bg-[#0F294A] text-white rounded-2xl p-6 sm:p-7 space-y-5">
                  <div>
                    <div className="text-xs font-bold text-[#D8B44B]">
                      ช่องทางติดต่อสำนักงานหลัก
                    </div>
                    <h3 className="text-xl font-bold mt-1">
                      {portalConfig.organizationName}
                    </h3>
                    <p className="text-xs text-slate-300 mt-1">
                      {portalConfig.officeHours}
                    </p>
                  </div>

                  <div className="space-y-3 text-sm bg-white/10 border border-white/15 rounded-xl p-4">
                    <div className="flex items-start gap-3">
                      <MapPin className="w-4 h-4 text-[#D8B44B] shrink-0 mt-1" />
                      <div>
                        <div className="text-xs text-slate-300">ที่ตั้งสำนักงาน</div>
                        <div className="font-medium mt-0.5">
                          {portalConfig.officeAddress}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <Phone className="w-4 h-4 text-[#D8B44B] shrink-0 mt-1" />
                      <div>
                        <div className="text-xs text-slate-300">โทรศัพท์กลาง / สายด่วน ปภ.</div>
                        <div className="font-mono font-bold text-white tabular-nums mt-0.5">
                          {portalConfig.centralPhone} · สายด่วนฉุกเฉิน {portalConfig.emergencyPhone}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <Mail className="w-4 h-4 text-[#D8B44B] shrink-0 mt-1" />
                      <div>
                        <div className="text-xs text-slate-300">ไปรษณีย์อิเล็กทรอนิกส์ (E-mail)</div>
                        <div className="font-mono text-white mt-0.5">{portalConfig.officialEmail}</div>
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <MessageSquare className="w-4 h-4 text-[#D8B44B] shrink-0 mt-1" />
                      <div>
                        <div className="text-xs text-slate-300">LINE Official Account</div>
                        <div className="font-mono text-white mt-0.5">{portalConfig.lineId}</div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <a
                      href={toTelHref(portalConfig.centralPhone)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white text-[#0F294A] text-xs font-bold rounded-lg hover:bg-slate-100 transition-colors"
                    >
                      <PhoneCall className="w-4 h-4" />
                      <span>โทรสำนักงานกลาง</span>
                    </a>
                    <a
                      href={toTelHref(portalConfig.emergencyPhone)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#C59B27] hover:bg-[#D8B44B] text-[#091B33] text-xs font-bold rounded-lg transition-colors"
                    >
                      <ShieldAlert className="w-4 h-4" />
                      <span>โทรสายด่วน 24 ชม.</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => void copyText('line-id', portalConfig.lineId)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                    >
                      {copiedKey === 'line-id' ? <Check className="w-4 h-4 text-[#D8B44B]" /> : <Copy className="w-4 h-4" />}
                      <span>{copiedKey === 'line-id' ? `คัดลอก ${portalConfig.lineId} แล้ว` : `คัดลอก LINE ${portalConfig.lineId}`}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyText('email-id', portalConfig.officialEmail)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                    >
                      {copiedKey === 'email-id' ? <Check className="w-4 h-4 text-[#D8B44B]" /> : <Copy className="w-4 h-4" />}
                      <span>{copiedKey === 'email-id' ? 'คัดลอกอีเมลแล้ว' : 'คัดลอกอีเมลองค์กร'}</span>
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 shadow-xs">
                  <div className="pb-4 border-b border-slate-200">
                    <h3 className="text-lg font-bold text-[#0F294A]">
                      เบอร์ติดต่อเจ้าหน้าที่แยกตามส่วนราชการ (กอง / ฝ่าย)
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 mt-1">
                      กดปุ่มโทรศัพท์เพื่อโทรออกหาเจ้าหน้าที่ประจำกองได้โดยตรง หรือคัดลอกหมายเลข
                    </p>
                  </div>

                  <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                    {portalConfig.divisions.map((div, divIdx) => (
                      <div
                        key={`${div.department}-${divIdx}`}
                        className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 flex flex-col justify-between gap-3"
                      >
                        <div>
                          <div className="text-sm font-bold text-[#0F294A]">{div.department}</div>
                          <p className="text-xs text-slate-600 mt-1 leading-relaxed">{div.scope}</p>
                        </div>
                        <div className="space-y-2.5 pt-2 border-t border-slate-200">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono font-bold text-sm text-[#0F294A] tabular-nums">
                              {div.phone} {div.extension ? `(${div.extension})` : ''}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500">{div.hours}</div>
                          <div className="flex items-center gap-2">
                            <a
                              href={toTelHref(div.phone)}
                              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#0F294A] hover:bg-[#163A66] text-white text-xs font-semibold rounded-lg transition-colors"
                            >
                              <PhoneCall className="w-3.5 h-3.5 text-[#D8B44B]" />
                              <span>โทรติดต่อกองนี้</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => void copyText(`${div.department}-${divIdx}`, div.phone)}
                              className="min-h-[44px] px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                              aria-label={`คัดลอกเบอร์โทร ${div.department}`}
                            >
                              {copiedKey === `${div.department}-${divIdx}` ? (
                                <Check className="w-4 h-4 text-emerald-700" />
                              ) : (
                                <Copy className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Always-Visible Quick Contact Band */}
        <section className="bg-white border-t border-slate-200 py-8">
          <div className="max-w-7xl mx-auto px-4 sm:px-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="text-xs font-bold text-[#9E7B16]">
                ต้องการความช่วยเหลือหรือสอบถามเจ้าหน้าที่โดยตรง?
              </div>
              <div className="text-base sm:text-lg font-bold text-[#0F294A] mt-0.5">
                ติดต่อสำนักงาน {portalConfig.organizationName} โทร {portalConfig.centralPhone} · สายด่วนเหตุฉุกเฉิน{' '}
                {portalConfig.emergencyPhone}
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <a
                href={toTelHref(portalConfig.centralPhone)}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 bg-[#0F294A] hover:bg-[#163A66] text-white text-xs sm:text-sm font-semibold rounded-lg"
              >
                <PhoneCall className="w-4 h-4 text-[#D8B44B]" />
                <span>โทรสำนักงานกลาง</span>
              </a>
              <button
                type="button"
                onClick={() => jumpToSection('contact')}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 border border-slate-300 hover:bg-slate-50 text-[#0F294A] text-xs sm:text-sm font-semibold rounded-lg cursor-pointer"
              >
                <span>ดูเบอร์โทรครบทุกกอง</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="bg-[#091B33] text-slate-300 border-t border-[#C59B27]/50 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-8 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="flex items-start gap-3.5">
            <OfficialLogo size="md" />
            <div>
              <div className="text-base font-bold text-white">{portalConfig.organizationName}</div>
              <div className="text-xs text-slate-400 mt-1">
                {portalConfig.locationSubtitle} · ศูนย์บริการประชาชนและระบบบริหารองค์กรเบ็ดเสร็จ
              </div>
            </div>
          </div>

          <div className="text-xs space-y-2">
            <div className="font-semibold text-[#D8B44B]">ติดต่อราชการและแจ้งเหตุฉุกเฉิน</div>
            <div className="flex items-center gap-2">
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>{portalConfig.officeAddress}</span>
            </div>
            <div className="flex items-center gap-2">
              <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>
                โทร. {portalConfig.centralPhone} · สายด่วน ปภ. {portalConfig.emergencyPhone}
              </span>
            </div>
          </div>

          <div className="text-xs flex flex-col md:items-end justify-between gap-3">
            <div className="text-slate-400">
              {portalConfig.officeHours}
            </div>
            <button
              type="button"
              onClick={currentStaff ? onEnterStaffWorkspace : onOpenStaffLogin}
              className="min-h-[44px] inline-flex items-center gap-1.5 text-[#D8B44B] hover:text-white font-semibold cursor-pointer"
            >
              <UserCheck className="w-4 h-4" />
              <span>
                {currentStaff
                  ? `เข้าสู่พื้นที่งาน (${currentStaff.fullName})`
                  : 'สำหรับพนักงาน (Gmail + เลขประชาชน) / Admin'}
              </span>
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile Sticky Bottom Bar (<= 15% viewport height) */}
      <nav
        aria-label="เมนูลัดบริการประชาชนบนมือถือ"
        className="lg:hidden fixed bottom-0 inset-x-0 h-16 bg-white/95 backdrop-blur-sm border-t border-slate-200 z-30 grid grid-cols-4 no-print"
      >
        <button
          type="button"
          onClick={() => jumpToSection('complaint')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
            activeTab === 'complaint' ? 'text-[#0F294A] bg-slate-100' : 'text-slate-600'
          }`}
        >
          <Megaphone className={`w-4 h-4 ${activeTab === 'complaint' ? 'text-[#9E7B16]' : ''}`} />
          <span>ร้องเรียน</span>
        </button>
        <button
          type="button"
          onClick={() => jumpToSection('tax')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
            activeTab === 'tax' ? 'text-[#0F294A] bg-slate-100' : 'text-slate-600'
          }`}
        >
          <CreditCard className={`w-4 h-4 ${activeTab === 'tax' ? 'text-[#9E7B16]' : ''}`} />
          <span>ชำระภาษี</span>
        </button>
        <button
          type="button"
          onClick={() => jumpToSection('track')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
            activeTab === 'track' ? 'text-[#0F294A] bg-slate-100' : 'text-slate-600'
          }`}
        >
          <Search className={`w-4 h-4 ${activeTab === 'track' ? 'text-[#9E7B16]' : ''}`} />
          <span>ติดตาม</span>
        </button>
        <button
          type="button"
          onClick={() => jumpToSection('contact')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
            activeTab === 'contact' ? 'text-[#0F294A] bg-slate-100' : 'text-slate-600'
          }`}
        >
          <Phone className={`w-4 h-4 ${activeTab === 'contact' ? 'text-[#9E7B16]' : ''}`} />
          <span>ติดต่อ</span>
        </button>
      </nav>

      {/* PromptPay Payment Modal */}
      {payingTax && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
            <div className="bg-[#0F294A] px-6 py-4 flex items-center justify-between text-white">
              <div className="flex items-center gap-2.5">
                <Landmark className="w-5 h-5 text-[#D8B44B]" />
                <h3 className="text-base font-semibold">ชำระภาษีออนไลน์ผ่าน PromptPay</h3>
              </div>
              <button
                type="button"
                disabled={payingLoading}
                onClick={() => {
                  setPayingTax(null);
                  setPayModalError(null);
                }}
                className="p-1.5 text-slate-300 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-5 text-center">
              <div className="text-left bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm space-y-1">
                <div className="text-xs text-slate-500">ผู้ชำระ: {payingTax.taxpayerName}</div>
                <div className="font-semibold text-slate-900">{payingTax.category}</div>
                <div className="text-lg font-bold text-[#0F294A] font-mono tabular-nums pt-1">
                  ยอดชำระ {formatBaht(payingTax.amount)} บาท
                </div>
              </div>

              <PromptPayQrGraphic
                refCode={payingTax.referenceNo}
                amount={payingTax.amount}
                accountName={portalConfig.promptPayAccountName}
                promptPayNumber={portalConfig.promptPayNumber}
              />

              <p className="text-xs text-slate-500">
                สแกน QR Code ผ่านแอปพลิเคชันธนาคารของท่าน แล้วกดยืนยันเพื่อออกใบเสร็จรับเงินอิเล็กทรอนิกส์ทันที
              </p>

              {payModalError && (
                <div className="text-left text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
                  {payModalError}
                </div>
              )}

              <div className="flex gap-3">
                <button
                  type="button"
                  disabled={payingLoading}
                  onClick={() => {
                    setPayingTax(null);
                    setPayModalError(null);
                  }}
                  className="flex-1 min-h-[44px] py-2.5 px-4 border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={payingLoading}
                  onClick={() => void handleConfirmPayment(payingTax)}
                  className="flex-1 min-h-[44px] py-2.5 px-4 bg-[#0F294A] hover:bg-[#163A66] disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  {payingLoading ? 'กำลังออกใบเสร็จ...' : 'ยืนยันการชำระเงิน'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Official e-Receipt Modal */}
      {receiptTax && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between no-print">
              <span className="text-sm font-semibold text-[#0F294A]">ใบเสร็จรับเงินอิเล็กทรอนิกส์ (e-Receipt)</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F294A] text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>พิมพ์ใบเสร็จ</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptTax(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-800 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 sm:p-8 space-y-5">
              <div className="flex items-center justify-between border-b border-slate-200 pb-4">
                <div className="flex items-center gap-3">
                  <OfficialLogo size="md" />
                  <div>
                    <div className="text-base font-bold text-[#0F294A]">{portalConfig.organizationName}</div>
                    <div className="text-xs text-slate-500">{portalConfig.locationSubtitle}</div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-500">เลขที่ใบเสร็จ</div>
                  <div className="text-sm font-bold font-mono text-[#0F294A] tabular-nums">
                    {receiptTax.receiptNo}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <div className="text-xs text-slate-500">ได้รับเงินจาก</div>
                  <div className="font-semibold text-slate-900">{receiptTax.taxpayerName}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">วันที่ชำระเงิน</div>
                  <div className="font-medium text-slate-800 tabular-nums">
                    {receiptTax.paidAt ? formatThaiDateTime(receiptTax.paidAt) : '-'}
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="text-xs text-slate-500">ที่อยู่</div>
                  <div className="text-slate-700">{receiptTax.address}</div>
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      <th className="py-2.5 px-4 text-left">รายการ</th>
                      <th className="py-2.5 px-4 text-right">จำนวนเงิน (บาท)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="py-3 px-4">
                        {receiptTax.category} (ประจำปีงบประมาณ {receiptTax.fiscalYear})
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold tabular-nums">
                        {formatBaht(receiptTax.amount)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs text-slate-500 pt-2 border-t border-slate-200">
                <span>ช่องทางชำระ: {receiptTax.paymentChannel}</span>
                <span>ลงลายมือชื่ออิเล็กทรอนิกส์โดย กองคลัง อบต.ตาคลี</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {cmpUrgency === 'emergency' && activeTab === 'complaint' && !submittedComplaint && (
        <div className="sr-only" aria-live="polite">
          <AlertTriangle /> โหมดแจ้งเหตุฉุกเฉินเปิดใช้งาน
        </div>
      )}
    </div>
  );
}
