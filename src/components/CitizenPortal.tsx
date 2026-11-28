import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  Landmark,
  MapPin,
  Megaphone,
  Newspaper,
  Phone,
  Printer,
  QrCode,
  Search,
  Send,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import { OfficialLogo } from './OfficialLogo';
import { PWAInstallButton } from './PWAInstallButton';
import { formatBaht, formatThaiDate, formatThaiDateTime, TAKHLI_VILLAGES } from '../lib/api';
import {
  createTaxAssessment,
  payTaxOnline,
  submitCitizenComplaint,
  subscribePublicComplaints,
  subscribePublicNews,
  subscribePublicTaxes,
} from '../lib/firestoreService';
import type {
  Complaint,
  ComplaintCategory,
  ComplaintStatus,
  ComplaintUrgency,
  NewsArticle,
  NewsCategory,
  StaffMember,
  TaxCategory,
  TaxRecord,
} from '../types';

type CitizenTab = 'complaint' | 'tax' | 'track' | 'news';

interface CitizenPortalProps {
  currentStaff: StaffMember | null;
  onOpenStaffLogin: () => void;
  onEnterStaffWorkspace: () => void;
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

function PromptPayQrGraphic({ refCode, amount }: { refCode: string; amount: number }) {
  const seed = `${refCode}-${amount}`;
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
      <div className="text-xs font-semibold text-[#0F294A] mb-2">
        PromptPay · องค์การบริหารส่วนตำบลตาคลี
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
}: CitizenPortalProps) {
  const [activeTab, setActiveTab] = useState<CitizenTab>('complaint');
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  // Live Firestore streams
  const [allComplaints, setAllComplaints] = useState<Complaint[]>([]);
  const [allTaxes, setAllTaxes] = useState<TaxRecord[]>([]);
  const [allNews, setAllNews] = useState<NewsArticle[]>([]);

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

  // News state
  const [newsQuery, setNewsQuery] = useState('');
  const [newsCategory, setNewsCategory] = useState<'ทั้งหมด' | NewsCategory>('ทั้งหมด');
  const [readingNews, setReadingNews] = useState<NewsArticle | null>(null);

  useEffect(() => {
    const unsubCmp = subscribePublicComplaints(setAllComplaints);
    const unsubTax = subscribePublicTaxes(setAllTaxes);
    const unsubNews = subscribePublicNews(setAllNews);
    return () => {
      unsubCmp();
      unsubTax();
      unsubNews();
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

  const newsList = useMemo(() => {
    const q = newsQuery.trim().toLowerCase();
    return allNews.filter((n) => {
      const matchCat = newsCategory === 'ทั้งหมด' || n.category === newsCategory;
      const matchText =
        !q ||
        n.title.toLowerCase().includes(q) ||
        n.summary.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        n.department.toLowerCase().includes(q);
      return matchCat && matchText;
    });
  }, [allNews, newsQuery, newsCategory]);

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
      setCmpError(err instanceof Error ? err.message : 'ไม่สามารถส่งเรื่องร้องเรียนได้');
    } finally {
      setCmpSubmitting(false);
    }
  }

  async function handleConfirmPayment(tax: TaxRecord) {
    try {
      const paid = await payTaxOnline(tax, stats.paidTaxesCount);
      setPayingTax(null);
      setReceiptTax(paid);
    } catch (err) {
      setTaxFeedback(err instanceof Error ? err.message : 'ชำระเงินไม่สำเร็จ');
    }
  }

  async function handleCreateAssessment(e: React.FormEvent) {
    e.preventDefault();
    setTaxFeedback(null);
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
      setPayingTax(created);
    } catch (err) {
      setTaxFeedback(err instanceof Error ? err.message : 'บันทึกการประเมินไม่สำเร็จ');
    }
  }

  function jumpToSection(tab: CitizenTab) {
    setActiveTab(tab);
    const el = document.getElementById('citizen-service-hub');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const featuredNews = useMemo(() => newsList.find((n) => n.pinned) ?? newsList[0] ?? null, [newsList]);
  const secondaryNews = useMemo(
    () => newsList.filter((n) => n.id !== featuredNews?.id),
    [newsList, featuredNews]
  );

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      {/* Top Bar Contract: 3 zones, 1 row, single-line controls */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center gap-3 whitespace-nowrap shrink-0"
          >
            <OfficialLogo size="sm" />
            <span className="text-lg font-bold tracking-tight text-[#0F294A] whitespace-nowrap shrink-0">
              อบต.ตาคลี
            </span>
          </a>

          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium text-slate-600">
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
                  ? 'text-[#0F294A] underline underline-offset-8 decoration-[#C59B27] decoration-2'
                  : ''
              }`}
            >
              แจ้งเหตุร้องเรียน
            </button>
            <button
              type="button"
              onClick={() => jumpToSection('tax')}
              className={`hover:text-[#0F294A] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'tax'
                  ? 'text-[#0F294A] underline underline-offset-8 decoration-[#C59B27] decoration-2'
                  : ''
              }`}
            >
              ชำระภาษีออนไลน์
            </button>
            <button
              type="button"
              onClick={() => jumpToSection('track')}
              className={`hover:text-[#0F294A] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'track'
                  ? 'text-[#0F294A] underline underline-offset-8 decoration-[#C59B27] decoration-2'
                  : ''
              }`}
            >
              ติดตามสถานะ
            </button>
            <button
              type="button"
              onClick={() => jumpToSection('news')}
              className={`hover:text-[#0F294A] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'news'
                  ? 'text-[#0F294A] underline underline-offset-8 decoration-[#C59B27] decoration-2'
                  : ''
              }`}
            >
              ข่าวสารประชาสัมพันธ์
            </button>
          </nav>

          <div className="shrink-0">
            {currentStaff ? (
              <button
                type="button"
                onClick={onEnterStaffWorkspace}
                className="px-4 py-2 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                ศูนย์งานเจ้าหน้าที่
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenStaffLogin}
                className="px-4 py-2 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                เข้าสู่ระบบเจ้าหน้าที่
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="top" className="flex-1 no-print">
        {/* Hero Section */}
        <section className="bg-slate-50 border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-8 py-10 lg:py-14">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-7 flex flex-col justify-between bg-white border border-slate-200 rounded-2xl p-8 lg:p-10">
                <div>
                  <div className="flex items-center gap-3 text-xs font-medium text-slate-500">
                    <span>องค์การบริหารส่วนตำบลตาคลี</span>
                    <span aria-hidden="true">·</span>
                    <span>อำเภอตาคลี จังหวัดนครสวรรค์</span>
                  </div>

                  <h1 className="mt-4 text-3xl sm:text-4xl lg:text-[2.6rem] font-bold tracking-tight text-[#0F294A] leading-tight text-balance">
                    ศูนย์บริการประชาชนเบ็ดเสร็จ องค์การบริหารส่วนตำบลตาคลี
                  </h1>

                  <p className="mt-4 text-base text-slate-600 leading-relaxed max-w-2xl">
                    รวมทุกบริการสาธารณะไว้ในจุดเดียวสำหรับประชาชนโดยไม่ต้องลงทะเบียน แจ้งเหตุสาธารณภัย
                    ความเสียหายของถนน ไฟฟ้าส่องสว่าง ชำระภาษีและค่าธรรมเนียมออนไลน์ พร้อมติดตามผลการดำเนินงานแบบเรียลไทม์
                  </p>
                </div>

                <div className="mt-8 pt-6 border-t border-slate-200 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => jumpToSection('complaint')}
                    className="inline-flex items-center gap-2 px-5 py-3 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Megaphone className="w-4 h-4 text-[#D8B44B]" />
                    <span>แจ้งเหตุร้องเรียนออนไลน์</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToSection('tax')}
                    className="inline-flex items-center gap-2 px-5 py-3 bg-white hover:bg-slate-50 text-[#0F294A] border border-slate-300 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <CreditCard className="w-4 h-4 text-[#9E7B16]" />
                    <span>ชำระภาษีและค่าธรรมเนียม</span>
                  </button>
                  <PWAInstallButton variant="light" />
                  <button
                    type="button"
                    onClick={() => jumpToSection('track')}
                    className="inline-flex items-center gap-1.5 px-4 py-3 text-sm font-medium text-slate-700 hover:text-[#0F294A] whitespace-nowrap cursor-pointer"
                  >
                    <span>ติดตามสถานะเรื่องร้องเรียน</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="lg:col-span-5 relative rounded-2xl overflow-hidden border border-slate-200 bg-[#0F294A] min-h-[280px]">
                {!heroImgFailed ? (
                  <img
                    src="/src/assets/images/hero_takhli_civic_center_1795879128986.jpg"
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
                <div className="absolute inset-0 bg-gradient-to-t from-[#091B33]/85 via-[#091B33]/25 to-transparent" />
                <div className="absolute bottom-0 inset-x-0 p-6 flex items-end justify-between gap-4">
                  <div className="text-white">
                    <div className="text-xs font-medium text-[#D8B44B]">
                      One-Stop Civic Service Center
                    </div>
                    <div className="text-base font-semibold mt-0.5">
                      ให้บริการประชาชน 24 หมู่บ้าน ตลอด 24 ชั่วโมง
                    </div>
                  </div>
                  <OfficialLogo size="lg" className="hidden sm:block" />
                </div>
              </div>
            </div>

            {/* 4-Column Operational Strip Below Hero */}
            <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500">เรื่องร้องเรียนในระบบทั้งหมด</div>
                <div className="mt-1.5 text-2xl font-bold text-[#0F294A] tabular-nums">
                  {stats.totalComplaints} เรื่อง
                </div>
                <div className="mt-1 text-xs text-slate-500">เชื่อมต่อ Cloud Firestore เรียลไทม์</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500">ดำเนินการเสร็จสิ้นแล้ว</div>
                <div className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums">
                  {stats.resolvedComplaints} เรื่อง
                </div>
                <div className="mt-1 text-xs text-slate-500">ตรวจสอบย้อนหลังได้ทุกขั้นตอน</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500">อยู่ระหว่างเร่งดำเนินการ</div>
                <div className="mt-1.5 text-2xl font-bold text-[#9E7B16] tabular-nums">
                  {stats.activeComplaints} เรื่อง
                </div>
                <div className="mt-1 text-xs text-slate-500">ติดตามสถานะแบบเรียลไทม์</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500">ใบเสร็จภาษีออนไลน์ที่ออกแล้ว</div>
                <div className="mt-1.5 text-2xl font-bold text-[#0F294A] tabular-nums">
                  {stats.paidTaxesCount} ฉบับ
                </div>
                <div className="mt-1 text-xs text-slate-500">รับ e-Receipt ทันทีหลังชำระ</div>
              </div>
            </div>
          </div>
        </section>

        {/* Main Citizen Service Hub */}
        <section id="citizen-service-hub" className="max-w-7xl mx-auto px-4 sm:px-8 py-12">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-slate-200">
            <div>
              <h2 className="text-2xl font-bold text-[#0F294A]">บริการออนไลน์สำหรับประชาชน</h2>
              <p className="text-sm text-slate-600 mt-1">
                เข้าใช้งานได้ทันทีโดยไม่ต้องสมัครสมาชิกหรือเข้าสู่ระบบ
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setActiveTab('complaint')}
                className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'complaint'
                    ? 'bg-[#0F294A] text-white shadow-xs'
                    : 'text-slate-700 hover:text-[#0F294A]'
                }`}
              >
                แจ้งเหตุร้องเรียน
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('tax')}
                className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'tax'
                    ? 'bg-[#0F294A] text-white shadow-xs'
                    : 'text-slate-700 hover:text-[#0F294A]'
                }`}
              >
                ชำระภาษีและค่าธรรมเนียม
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('track')}
                className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'track'
                    ? 'bg-[#0F294A] text-white shadow-xs'
                    : 'text-slate-700 hover:text-[#0F294A]'
                }`}
              >
                ติดตามสถานะเรียลไทม์
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('news')}
                className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'news'
                    ? 'bg-[#0F294A] text-white shadow-xs'
                    : 'text-slate-700 hover:text-[#0F294A]'
                }`}
              >
                ข่าวสารและกิจกรรม
              </button>
            </div>
          </div>

          {/* TAB 1: CITIZEN COMPLAINT FORM */}
          {activeTab === 'complaint' && (
            <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
                <div className="flex items-center justify-between gap-4 pb-5 border-b border-slate-200">
                  <div>
                    <h3 className="text-xl font-bold text-[#0F294A]">แบบฟอร์มแจ้งเหตุสาธารณภัยและเรื่องร้องเรียน</h3>
                    <p className="text-sm text-slate-600 mt-1">
                      ข้อมูลจะถูกบันทึกบน Cloud Firestore และแจ้งเตือนเจ้าหน้าที่ทันที
                    </p>
                  </div>
                </div>

                {submittedComplaint ? (
                  <div className="mt-6 bg-slate-50 border border-slate-200 rounded-xl p-6 space-y-4">
                    <div className="flex items-start gap-3">
                      <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
                      <div>
                        <h4 className="text-lg font-bold text-slate-900">
                          ส่งเรื่องร้องเรียนเข้าระบบเรียบร้อยแล้ว
                        </h4>
                        <p className="text-sm text-slate-600 mt-1">
                          กรุณาบันทึกเลขที่ติดตามเรื่องของท่านเพื่อใช้ตรวจสอบความคืบหน้าแบบเรียลไทม์
                        </p>
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <div className="text-xs text-slate-500">เลขที่ติดตามเรื่อง (Tracking ID)</div>
                        <div className="text-2xl font-bold font-mono text-[#0F294A] tabular-nums mt-0.5">
                          {submittedComplaint.trackingCode}
                        </div>
                      </div>
                      <div className="text-sm text-slate-700">
                        <div>หน่วยงานรับผิดชอบ: {submittedComplaint.assignedDepartment}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          สถานะปัจจุบัน: {STATUS_META[submittedComplaint.status].label}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setTrackQuery(submittedComplaint.trackingCode);
                          setSelectedComplaintId(submittedComplaint.id);
                          setActiveTab('track');
                        }}
                        className="px-4 py-2.5 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        ติดตามสถานะเรื่องนี้ทันที
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubmittedComplaint(null)}
                        className="px-4 py-2.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-sm font-medium rounded-lg transition-colors cursor-pointer"
                      >
                        แจ้งเรื่องร้องเรียนเพิ่มเติม
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmitComplaint} className="mt-6 space-y-6">
                    <div>
                      <label className="block text-sm font-semibold text-slate-800 mb-2.5">
                        ประเภทปัญหาหรือสาธารณภัย
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {COMPLAINT_CATEGORIES.map((item) => {
                          const selected = cmpCategory === item.value;
                          return (
                            <button
                              key={item.value}
                              type="button"
                              onClick={() => setCmpCategory(item.value)}
                              className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                                selected
                                  ? 'border-[#0F294A] bg-[#0F294A]/5 text-[#0F294A]'
                                  : 'border-slate-200 hover:border-slate-300 bg-white text-slate-800'
                              }`}
                            >
                              <div className="text-sm font-semibold">{item.label}</div>
                              <div className="text-xs text-slate-500 mt-0.5">{item.hint}</div>
                            </button>
                          );
                        })}
                      </div>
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
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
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
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                        >
                          <option value="normal">ปกติ (ดำเนินการตามคิวงาน)</option>
                          <option value="urgent">เร่งด่วน (กระทบความปลอดภัย)</option>
                          <option value="emergency">ฉุกเฉิน / สาธารณภัย (ส่งทีม ปภ. ทันที)</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="cmp-title" className="block text-sm font-medium text-slate-800 mb-1.5">
                        หัวข้อเรื่องร้องเรียน
                      </label>
                      <input
                        id="cmp-title"
                        type="text"
                        required
                        maxLength={200}
                        value={cmpTitle}
                        onChange={(e) => setCmpTitle(e.target.value)}
                        placeholder="เช่น ไฟส่องสว่างริมถนนดับ 2 ต้น บริเวณหน้าศาลาประชาคม"
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                      />
                    </div>

                    <div>
                      <label htmlFor="cmp-location" className="block text-sm font-medium text-slate-800 mb-1.5">
                        จุดสังเกต / พิกัดสถานที่
                      </label>
                      <input
                        id="cmp-location"
                        type="text"
                        maxLength={300}
                        value={cmpLocation}
                        onChange={(e) => setCmpLocation(e.target.value)}
                        placeholder="ระบุซอย จุดอ้างอิง หรือจุดสังเกตใกล้เคียง"
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                      />
                    </div>

                    <div>
                      <label htmlFor="cmp-desc" className="block text-sm font-medium text-slate-800 mb-1.5">
                        รายละเอียดเหตุการณ์หรือปัญหาที่พบ
                      </label>
                      <textarea
                        id="cmp-desc"
                        rows={3}
                        required
                        maxLength={2000}
                        value={cmpDescription}
                        onChange={(e) => setCmpDescription(e.target.value)}
                        placeholder="อธิบายลักษณะความเสียหายหรือความเดือดร้อนเพื่อให้เจ้าหน้าที่เตรียมอุปกรณ์เข้าแก้ไขได้ตรงจุด"
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                      />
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
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                        />
                      </div>
                      <div>
                        <label htmlFor="cmp-phone" className="block text-sm font-medium text-slate-800 mb-1.5">
                          เบอร์โทรศัพท์ติดต่อกลับ
                        </label>
                        <input
                          id="cmp-phone"
                          type="tel"
                          required
                          maxLength={32}
                          value={cmpPhone}
                          onChange={(e) => setCmpPhone(e.target.value)}
                          placeholder="08x-xxx-xxxx"
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                        />
                      </div>
                    </div>

                    {cmpError && (
                      <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
                        {cmpError}
                      </div>
                    )}

                    <div className="pt-2 flex items-center justify-end">
                      <button
                        type="submit"
                        disabled={cmpSubmitting}
                        className="inline-flex items-center gap-2 px-6 py-3 bg-[#0F294A] hover:bg-[#163A66] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        <Send className="w-4 h-4 text-[#D8B44B]" />
                        <span>{cmpSubmitting ? 'กำลังบันทึกข้อมูล...' : 'ส่งเรื่องร้องเรียนเข้าระบบ'}</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>

              <aside className="lg:col-span-4 space-y-5">
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6">
                  <h4 className="text-base font-bold text-[#0F294A]">ขั้นตอนการรับเรื่องและแก้ไขปัญหา</h4>
                  <ol className="mt-4 space-y-4 text-sm text-slate-700">
                    <li className="pb-3 border-b border-slate-200">
                      <div className="font-semibold text-slate-900">01. รับเรื่องและออกรหัสติดตาม</div>
                      <p className="text-xs text-slate-600 mt-1">
                        ระบบคัดแยกไปยังกองช่าง งาน ปภ. หรือกองสาธารณสุขโดยอัตโนมัติ
                      </p>
                    </li>
                    <li className="pb-3 border-b border-slate-200">
                      <div className="font-semibold text-slate-900">02. แจ้งเตือนเจ้าหน้าที่ลงพื้นที่</div>
                      <p className="text-xs text-slate-600 mt-1">
                        หัวหน้าส่วนและผู้ปฏิบัติการรับทราบพิกัดผ่านแจ้งเตือน Push Notification ทันที
                      </p>
                    </li>
                    <li>
                      <div className="font-semibold text-slate-900">03. รายงานผลการดำเนินงานโปร่งใส</div>
                      <p className="text-xs text-slate-600 mt-1">
                        ประชาชนตรวจสอบความคืบหน้าและบันทึกผลการแก้ไขได้ตลอดเวลา
                      </p>
                    </li>
                  </ol>
                </div>

                <div className="bg-[#0F294A] text-white rounded-2xl p-6 border border-[#0F294A]">
                  <div className="flex items-center gap-2 text-[#D8B44B] text-xs font-semibold">
                    <ShieldAlert className="w-4 h-4" />
                    <span>สายด่วนเหตุฉุกเฉินและสาธารณภัย 24 ชม.</span>
                  </div>
                  <div className="mt-3 text-2xl font-bold tabular-nums">056-261-199</div>
                  <p className="mt-2 text-xs text-slate-300 leading-relaxed">
                    ศูนย์ป้องกันและบรรเทาสาธารณภัย องค์การบริหารส่วนตำบลตาคลี พร้อมรถดับเพลิง รถกระเช้า และหน่วยกู้ภัยเคลื่อนที่เร็ว
                  </p>
                </div>
              </aside>
            </div>
          )}

          {/* TAB 2: ONLINE TAX & FEE PAYMENT */}
          {activeTab === 'tax' && (
            <div className="mt-8 space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-200">
                  <div>
                    <h3 className="text-xl font-bold text-[#0F294A]">ระบบชำระภาษีออนไลน์และค่าธรรมเนียม</h3>
                    <p className="text-sm text-slate-600 mt-1">
                      ตรวจสอบรายการภาษีที่ดินและสิ่งปลูกสร้าง ภาษีป้าย ค่าธรรมเนียมขยะมูลฝอย และรับใบเสร็จอิเล็กทรอนิกส์
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAssessForm((v) => !v)}
                    className="px-4 py-2.5 bg-white hover:bg-slate-50 text-[#0F294A] border border-slate-300 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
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
                    className="mt-6 bg-slate-50 border border-slate-200 rounded-xl p-6 space-y-4"
                  >
                    <h4 className="text-base font-bold text-[#0F294A]">ยื่นแบบคำนวณและชำระค่าธรรมเนียมออนไลน์</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">ประเภทภาษี / ค่าธรรมเนียม</label>
                        <select
                          value={assessCategory}
                          onChange={(e) => setAssessCategory(e.target.value as TaxCategory)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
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
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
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
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono"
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
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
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
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        className="px-5 py-2.5 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        สร้างรายการและแสดง QR ชำระเงิน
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
                      placeholder="ค้นหาด้วยเลขบัตรประชาชน (เช่น 1600400123821), ชื่อผู้เสียภาษี หรือรหัสอ้างอิง TAX-69-00418"
                      className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                    />
                  </div>
                </div>

                <div className="mt-6 overflow-x-auto border border-slate-200 rounded-xl">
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
                                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#0F294A] hover:bg-[#163A66] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                                >
                                  <QrCode className="w-3.5 h-3.5 text-[#D8B44B]" />
                                  <span>ชำระเงิน</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setReceiptTax(item)}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-white hover:bg-slate-50 text-[#0F294A] border border-slate-300 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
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
            <div className="mt-8 space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
                <div className="pb-6 border-b border-slate-200">
                  <h3 className="text-xl font-bold text-[#0F294A]">
                    ติดตามสถานะเรื่องร้องเรียนแบบเรียลไทม์
                  </h3>
                  <p className="text-sm text-slate-600 mt-1">
                    เชื่อมต่อฐานข้อมูล Cloud Firestore อัปเดตทันทีเมื่อเจ้าหน้าที่บันทึกผลการดำเนินงาน
                  </p>
                </div>

                <div className="mt-6 flex flex-col sm:flex-row gap-3">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={trackQuery}
                      onChange={(e) => setTrackQuery(e.target.value)}
                      placeholder="ค้นหาด้วยเลขที่เรื่อง (เช่น TK-2569-0101), ชื่อหมู่บ้าน หรือเบอร์โทรศัพท์ 4 ตัวท้าย"
                      className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                    />
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-5 border border-slate-200 rounded-xl divide-y divide-slate-200 max-h-[560px] overflow-y-auto">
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
                            className={`w-full text-left p-4 transition-colors cursor-pointer ${
                              active ? 'bg-[#0F294A]/5' : 'bg-white hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                              <span className="font-mono font-semibold text-[#0F294A] tabular-nums">
                                {c.trackingCode}
                              </span>
                              <span>{st.label}</span>
                            </div>
                            <div className="mt-1.5 text-sm font-semibold text-slate-900 line-clamp-2">
                              {c.title}
                            </div>
                            <div className="mt-1.5 text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                              <span>{c.village}</span>
                              <span aria-hidden="true">·</span>
                              <span>{c.assignedDepartment}</span>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>

                  <div className="lg:col-span-7 border border-slate-200 rounded-xl p-6 bg-slate-50/60">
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
                                  <div className={`text-xs font-medium ${done ? 'text-[#0F294A]' : 'text-slate-400'}`}>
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
                                className="bg-white border border-slate-200 rounded-xl p-3.5 flex items-start justify-between gap-4"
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
                        เลือกรายการทางด้านซ้ายเพื่อดูรายละเอียดและสถานะแบบเรียลไทม์
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: PUBLIC NEWS & COMMUNITY ACTIVITIES */}
          {activeTab === 'news' && (
            <div className="mt-8 space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-slate-200">
                  <div>
                    <h3 className="text-xl font-bold text-[#0F294A]">
                      ข่าวสารประชาสัมพันธ์และกิจกรรมองค์การบริหารส่วนตำบลตาคลี
                    </h3>
                    <p className="text-sm text-slate-600 mt-1">
                      ประกาศราชการ ประกาศจัดซื้อจัดจ้าง กิจกรรมชุมชน และการแจ้งเตือนสาธารณภัย
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200">
                    {(
                      ['ทั้งหมด', 'ข่าวประชาสัมพันธ์', 'ประกาศจัดซื้อจัดจ้าง', 'กิจกรรมชุมชน', 'แจ้งเตือนสาธารณภัย'] as const
                    ).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setNewsCategory(cat)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                          newsCategory === cat
                            ? 'bg-[#0F294A] text-white'
                            : 'text-slate-700 hover:text-[#0F294A]'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-6 flex flex-col sm:flex-row gap-3">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={newsQuery}
                      onChange={(e) => setNewsQuery(e.target.value)}
                      placeholder="ค้นหาข่าวสาร ประกาศจัดซื้อจัดจ้าง หรือกิจกรรม..."
                      className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
                    />
                  </div>
                </div>

                {featuredNews && (
                  <article className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-6 border border-slate-200 rounded-2xl overflow-hidden bg-slate-50">
                    <div className="lg:col-span-5 min-h-[240px] bg-slate-200">
                      {featuredNews.imageUrl ? (
                        <img
                          src={featuredNews.imageUrl}
                          alt={featuredNews.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full bg-[#0F294A] flex items-center justify-center text-[#D8B44B]">
                          <Newspaper className="w-12 h-12" />
                        </div>
                      )}
                    </div>
                    <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between bg-white">
                      <div>
                        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#9E7B16]">{featuredNews.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>{featuredNews.department}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatThaiDate(featuredNews.publishedAt)}</span>
                        </div>
                        <h4 className="mt-3 text-xl sm:text-2xl font-bold text-[#0F294A] text-balance">
                          {featuredNews.title}
                        </h4>
                        <p className="mt-3 text-sm text-slate-600 leading-relaxed">{featuredNews.summary}</p>
                      </div>
                      <div className="mt-6">
                        <button
                          type="button"
                          onClick={() => setReadingNews(featuredNews)}
                          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0F294A] hover:text-[#1E4E8C] cursor-pointer"
                        >
                          <span>อ่านรายละเอียดฉบับเต็ม</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </article>
                )}

                <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {secondaryNews.map((item) => (
                    <article
                      key={item.id}
                      className="border border-slate-200 rounded-xl overflow-hidden bg-white flex flex-col justify-between hover:border-slate-300 transition-colors"
                    >
                      <div>
                        {item.imageUrl && (
                          <div className="aspect-[4/3] bg-slate-100 overflow-hidden border-b border-slate-200">
                            <img
                              src={item.imageUrl}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}
                        <div className="p-5">
                          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-[#0F294A]">{item.category}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{formatThaiDate(item.publishedAt)}</span>
                          </div>
                          <h5 className="mt-2 text-base font-bold text-slate-900 line-clamp-2">{item.title}</h5>
                          <p className="mt-2 text-sm text-slate-600 line-clamp-3">{item.summary}</p>
                        </div>
                      </div>
                      <div className="px-5 pb-5 pt-2 flex items-center justify-between border-t border-slate-100">
                        <span className="text-xs text-slate-500">{item.department}</span>
                        <button
                          type="button"
                          onClick={() => setReadingNews(item)}
                          className="text-xs font-semibold text-[#0F294A] hover:underline cursor-pointer"
                        >
                          เปิดอ่านข่าว
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Footer */}
      <footer className="bg-[#091B33] text-slate-300 border-t border-[#C59B27]/40 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-10 grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="flex items-start gap-3.5">
            <OfficialLogo size="md" />
            <div>
              <div className="text-base font-bold text-white">องค์การบริหารส่วนตำบลตาคลี</div>
              <div className="text-xs text-slate-400 mt-1">
                อำเภอตาคลี จังหวัดนครสวรรค์ · ศูนย์บริการประชาชนและระบบบริหารองค์กรเบ็ดเสร็จ
              </div>
            </div>
          </div>

          <div className="text-xs space-y-2">
            <div className="font-semibold text-[#D8B44B]">ติดต่อราชการและแจ้งเหตุฉุกเฉิน</div>
            <div className="flex items-center gap-2">
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>หมู่ 1 ตำบลตาคลี อำเภอตาคลี จังหวัดนครสวรรค์ 60140</span>
            </div>
            <div className="flex items-center gap-2">
              <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>โทรศัพท์กลาง 056-261-100 · สายด่วน ปภ. 056-261-199</span>
            </div>
          </div>

          <div className="text-xs flex flex-col md:items-end justify-between gap-3">
            <div className="text-slate-400">
              เวลาทำการสำนักงาน: จันทร์–ศุกร์ 08:30–16:30 น. (บริการออนไลน์ 24 ชม.)
            </div>
            <button
              type="button"
              onClick={currentStaff ? onEnterStaffWorkspace : onOpenStaffLogin}
              className="inline-flex items-center gap-1.5 text-[#D8B44B] hover:text-white font-medium cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>
                {currentStaff
                  ? `เข้าสู่พื้นที่งาน (${currentStaff.fullName})`
                  : 'สำหรับพนักงานส่วนตำบล (Gmail Login)'}
              </span>
            </button>
          </div>
        </div>
      </footer>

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
                onClick={() => setPayingTax(null)}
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

              <PromptPayQrGraphic refCode={payingTax.referenceNo} amount={payingTax.amount} />

              <p className="text-xs text-slate-500">
                สแกน QR Code ผ่านแอปพลิเคชันธนาคารของท่าน แล้วกดยืนยันเพื่อออกใบเสร็จรับเงินอิเล็กทรอนิกส์ทันที
              </p>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setPayingTax(null)}
                  className="flex-1 py-2.5 px-4 border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmPayment(payingTax)}
                  className="flex-1 py-2.5 px-4 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  ยืนยันการชำระเงิน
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

            <div className="p-8 space-y-5">
              <div className="flex items-center justify-between border-b border-slate-200 pb-4">
                <div className="flex items-center gap-3">
                  <OfficialLogo size="md" />
                  <div>
                    <div className="text-base font-bold text-[#0F294A]">องค์การบริหารส่วนตำบลตาคลี</div>
                    <div className="text-xs text-slate-500">อำเภอตาคลี จังหวัดนครสวรรค์</div>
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

              <div className="flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-200">
                <span>ช่องทางชำระ: {receiptTax.paymentChannel}</span>
                <span>ลงลายมือชื่ออิเล็กทรอนิกส์โดย กองคลัง อบต.ตาคลี</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full News Reader Modal */}
      {readingNews && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print">
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="text-xs text-slate-600 flex items-center gap-2">
                <span className="font-semibold text-[#0F294A]">{readingNews.category}</span>
                <span aria-hidden="true">·</span>
                <span>{readingNews.department}</span>
              </div>
              <button
                type="button"
                onClick={() => setReadingNews(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto p-6 sm:p-8 space-y-5">
              {readingNews.imageUrl && (
                <img
                  src={readingNews.imageUrl}
                  alt={readingNews.title}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-72 object-cover rounded-xl border border-slate-200"
                />
              )}
              <h3 className="text-2xl font-bold text-[#0F294A] leading-snug">{readingNews.title}</h3>
              <div className="text-xs text-slate-500 flex items-center gap-2 border-b border-slate-200 pb-4">
                <span>เผยแพร่: {formatThaiDate(readingNews.publishedAt)}</span>
                <span aria-hidden="true">·</span>
                <span>โดย {readingNews.author}</span>
              </div>
              <p className="text-base text-slate-700 leading-relaxed whitespace-pre-line">{readingNews.content}</p>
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
