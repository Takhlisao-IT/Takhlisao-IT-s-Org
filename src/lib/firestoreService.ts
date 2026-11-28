import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  ApprovalDocument,
  AssetItem,
  AssetTransaction,
  Complaint,
  ComplaintCategory,
  ComplaintStatus,
  ComplaintTimelineEntry,
  ComplaintUrgency,
  DepartmentName,
  InternalTask,
  LeaveRequest,
  LeaveType,
  MeetingBooking,
  MeetingRoom,
  MissionNotification,
  NewsArticle,
  NewsCategory,
  StaffMember,
  StaffRole,
  TaxCategory,
  TaxRecord,
  TaskStatus,
} from '../types';

function toIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val.length > 0) {
    return val;
  }
  return new Date().toISOString();
}

function clip(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

function makeDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, '').slice(0, 12)
      : `${Date.now()}${Math.floor(Math.random() * 10000)}`;
  return `${prefix}-${rand}`;
}

export function mapCategoryToDepartment(category: ComplaintCategory): DepartmentName {
  switch (category) {
    case 'ไฟฟ้าส่องสว่าง':
    case 'ถนนและทางเท้า':
    case 'ประปาและแหล่งน้ำ':
      return 'กองช่าง';
    case 'สาธารณภัย/น้ำท่วม':
      return 'งานป้องกันและบรรเทาสาธารณภัย';
    case 'ขยะและสิ่งแวดล้อม':
      return 'กองสาธารณสุขและสิ่งแวดล้อม';
    default:
      return 'สำนักปลัด';
  }
}

export const DEFAULT_NEWS_ARTICLES: NewsArticle[] = [
  {
    id: 'nws-default-1',
    title: 'อบต.ตาคลี เดินหน้าโครงการติดตั้งไฟส่องสว่างพลังงานแสงอาทิตย์ครอบคลุม 14 สายทางหลัก',
    summary:
      'กองช่างเร่งติดตั้งเสาไฟโซลาร์เซลล์มาตรฐาน มอก. เพื่อความปลอดภัยในการสัญจรยามค่ำคืนและลดภาระค่าไฟฟ้าองค์กร',
    content:
      'องค์การบริหารส่วนตำบลตาคลี โดยการอำนวยการของนายสมศักดิ์ รัตนากร นายก อบต.ตาคลี ได้ดำเนินโครงการยกระดับความปลอดภัยทางถนนประจำปีงบประมาณ 2569 ติดตั้งเสาไฟฟ้าส่องสว่างพลังงานแสงอาทิตย์แบบอัจฉริยะจำนวน 140 ต้น ครอบคลุมเส้นทางเชื่อมต่อหมู่ 1 ถึงหมู่ 14 โดยเฉพาะจุดเสี่ยงทางโค้งและหน้าสถานศึกษา เพื่อให้พี่น้องประชาชนสัญจรได้อย่างอุ่นใจ',
    category: 'ข่าวประชาสัมพันธ์',
    department: 'กองช่าง',
    publishedAt: '2026-11-27',
    author: 'งานประชาสัมพันธ์ สำนักปลัด',
    imageUrl: '/src/assets/images/news_road_solar_lighting_1795879128223.jpg',
    pinned: true,
  },
  {
    id: 'nws-default-2',
    title: 'เปิดให้บริการศูนย์รับชำระภาษีและค่าธรรมเนียมออนไลน์ 24 ชั่วโมง ลดขั้นตอนเดินทาง',
    summary:
      'ประชาชนในเขตตำบลตาคลีสามารถตรวจสอบยอดประเมินภาษีที่ดิน ป้าย และค่าขยะ พร้อมชำระผ่าน QR Code และรับใบเสร็จอิเล็กทรอนิกส์ได้ทันที',
    content:
      'กองคลัง องค์การบริหารส่วนตำบลตาคลี เปิดระบบบริการภาษีออนไลน์เต็มรูปแบบในศูนย์เบ็ดเสร็จดิจิทัล ประชาชนไม่ต้องรอคิวที่สำนักงาน สามารถกรอกเลขบัตรประชาชนหรือรหัสอ้างอิงเพื่อตรวจสอบยอดภาษีที่ดินและสิ่งปลูกสร้าง ภาษีป้าย และค่าธรรมเนียมเก็บขนขยะมูลฝอย พร้อมสแกนชำระผ่าน PromptPay และพิมพ์ใบเสร็จรับเงินอิเล็กทรอนิกส์ที่มีผลสมบูรณ์ตามระเบียบกระทรวงมหาดไทย',
    category: 'กิจกรรมชุมชน',
    department: 'กองคลัง',
    publishedAt: '2026-11-25',
    author: 'กองคลัง อบต.ตาคลี',
    imageUrl: '/src/assets/images/news_civic_service_hall_1795879129059.jpg',
    pinned: true,
  },
  {
    id: 'nws-default-3',
    title: 'แผนบริหารจัดการน้ำและขุดลอกคลองส่งน้ำเพื่อการเกษตร ประจำฤดูกาล 2569',
    summary:
      'บูรณาการร่วมกับผู้นำชุมชนเปิดประตูระบายน้ำและกำจัดวัชพืชในลำคลองสายหลัก เพิ่มประสิทธิภาพการกักเก็บน้ำสู่พื้นที่เกษตรกรรม',
    content:
      'งานป้องกันและบรรเทาสาธารณภัยร่วมกับกองช่างและผู้นำท้องที่ ดำเนินการขุดลอกตะกอนดินและกำจัดผักตบชวาตลอดแนวคลองส่งน้ำสายหลักในตำบลตาคลี พร้อมตรวจสอบความพร้อมประตูระบายน้ำทุกจุด เพื่อเตรียมกักเก็บน้ำไว้ใช้ในภาคการเกษตรช่วงฤดูแล้งที่กำลังจะมาถึง',
    category: 'ข่าวประชาสัมพันธ์',
    department: 'งานป้องกันและบรรเทาสาธารณภัย',
    publishedAt: '2026-11-23',
    author: 'สำนักปลัด อบต.ตาคลี',
    imageUrl: '/src/assets/images/news_irrigation_canal_1795879129160.jpg',
  },
  {
    id: 'nws-default-4',
    title: 'ประกาศประกวดราคาจ้างก่อสร้างรางระบายน้ำคอนกรีตเสริมเหล็ก หมู่ที่ 5 ตำบลตาคลี',
    summary:
      'เผยแพร่เอกสารประกวดราคาอิเล็กทรอนิกส์ (e-bidding) ราคากลาง 1,280,000 บาท ผู้สนใจยื่นข้อเสนอได้ถึงวันที่ 12 ธันวาคม 2569',
    content:
      'องค์การบริหารส่วนตำบลตาคลี มีความประสงค์จะประกวดราคาจ้างก่อสร้างรางระบายน้ำ คสล. พร้อมฝาปิด ความยาว 420 เมตร บริเวณหมู่ที่ 5 ด้วยวิธีประกวดราคาอิเล็กทรอนิกส์ ผู้ประกอบการที่มีคุณสมบัติครบถ้วนสามารถขอรับเอกสารและยื่นข้อเสนอผ่านระบบจัดซื้อจัดจ้างภาครัฐได้ตามกำหนดเวลา',
    category: 'ประกาศจัดซื้อจัดจ้าง',
    department: 'กองคลัง',
    publishedAt: '2026-11-21',
    author: 'งานพัสดุและทรัพย์สิน กองคลัง',
  },
  {
    id: 'nws-default-5',
    title: 'แจ้งเตือนเฝ้าระวังลมกระโชกแรงและฝนฟ้าคะนอง ช่วงวันที่ 28–30 พฤศจิกายน 2569',
    summary:
      'ขอความร่วมมือประชาชนตรวจสอบป้ายโฆษณา ต้นไม้ใหญ่ และหลังคาบ้านเรือน หากพบเหตุฉุกเฉินแจ้งผ่านศูนย์เบ็ดเสร็จได้ตลอด 24 ชั่วโมง',
    content:
      'งานป้องกันและบรรเทาสาธารณภัย อบต.ตาคลี แจ้งเตือนประชาชนในพื้นที่เฝ้าระวังพายุฝนฟ้าคะนองและลมกระโชกแรง ทีมกู้ภัยเคลื่อนที่เร็วเตรียมพร้อมรถดับเพลิง รถกระเช้า และเลื่อยยนต์ตลอด 24 ชั่วโมง หากพบเสาไฟฟ้าล้ม ต้นไม้ขวางถนน หรือน้ำท่วมฉับพลัน สามารถแจ้งเรื่องด่วนผ่านเมนูแจ้งเหตุร้องเรียนออนไลน์ได้ทันที',
    category: 'แจ้งเตือนสาธารณภัย',
    department: 'งานป้องกันและบรรเทาสาธารณภัย',
    publishedAt: '2026-11-28',
    author: 'ศูนย์ป้องกันและบรรเทาสาธารณภัย',
  },
];

// ==========================================
// 1. Seed Public Baseline Data (Idempotent)
// ==========================================
let publicSeedAttempted = false;
export async function ensurePublicSeeded(): Promise<void> {
  if (publicSeedAttempted) return;
  publicSeedAttempted = true;
  try {
    const existingTracking = await getDocs(query(collection(db, 'complaint_tracking'), limit(1)));
    if (existingTracking.empty) {
      const batch = writeBatch(db);
      const samples = [
        {
          id: 'cmp-seed-101',
          trackingCode: 'TK-2569-0101',
          category: 'ไฟฟ้าส่องสว่าง',
          title: 'หลอดไฟส่องสว่างริมถนนสายหลักหน้าวัดสว่างวงษ์ดับ 3 ต้น',
          description: 'เสาไฟส่องสว่างโซลาร์เซลล์บริเวณโค้งหน้าวัดสว่างวงษ์ดับต่อเนื่อง 2 คืน',
          village: 'หมู่ 4 บ้านโพธิ์งาม',
          locationDetail: 'ถนนสายตาคลี-หัวหวาย กม.ที่ 4 หน้าศาลาประชาคมหมู่ 4',
          reporterName: 'นายสมชาย ใจดี',
          reporterPhone: '0894512209',
          urgency: 'urgent',
          assignedDepartment: 'กองช่าง',
        },
        {
          id: 'cmp-seed-102',
          trackingCode: 'TK-2569-0102',
          category: 'สาธารณภัย/น้ำท่วม',
          title: 'กิ่งไม้ใหญ่พาดสายสื่อสารและกีดขวางทางสัญจรหลังลมกระโชกแรง',
          description: 'กิ่งก้ามปูขนาดใหญ่หักพาดข้ามถนนในหมู่บ้าน รถบรรทุกเกษตรไม่สามารถผ่านได้',
          village: 'หมู่ 11 บ้านหนองเต่า',
          locationDetail: 'สามแยกคลองชลประทาน หมู่ 11',
          reporterName: 'นายประสิทธิ์ มั่นคง',
          reporterPhone: '0859014422',
          urgency: 'emergency',
          assignedDepartment: 'งานป้องกันและบรรเทาสาธารณภัย',
        },
      ];

      for (const s of samples) {
        batch.set(doc(db, 'complaints', s.id), {
          trackingCode: s.trackingCode,
          category: s.category,
          title: s.title,
          description: s.description,
          village: s.village,
          locationDetail: s.locationDetail,
          reporterName: s.reporterName,
          reporterPhone: s.reporterPhone,
          urgency: s.urgency,
          status: 'received',
          assignedDepartment: s.assignedDepartment,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'complaint_tracking', s.id), {
          trackingCode: s.trackingCode,
          category: s.category,
          title: s.title,
          description: s.description,
          village: s.village,
          phoneLast4: s.reporterPhone.slice(-4),
          urgency: s.urgency,
          status: 'received',
          assignedDepartment: s.assignedDepartment,
          timeline: [
            {
              status: 'received',
              label: 'รับเรื่องเข้าระบบศูนย์เบ็ดเสร็จ',
              note: `ส่งต่อเรื่องไปยัง ${s.assignedDepartment} อัตโนมัติ`,
              actor: 'ระบบอัตโนมัติ อบต.ตาคลี',
              timestamp: new Date().toISOString(),
            },
          ],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    const existingTaxes = await getDocs(query(collection(db, 'taxes'), limit(1)));
    if (existingTaxes.empty) {
      const batch = writeBatch(db);
      const sampleTaxes = [
        {
          id: 'tax-seed-201',
          referenceNo: 'TAX-69-00418',
          citizenIdMasked: '1-6004-xxxxx-82-1',
          lookupKey: '16004-821',
          taxpayerName: 'นายสมชาย ใจดี',
          address: '88/4 หมู่ 4 ต.ตาคลี อ.ตาคลี จ.นครสวรรค์',
          category: 'ภาษีที่ดินและสิ่งปลูกสร้าง',
          fiscalYear: '2569',
          amount: 1450,
          dueDate: '2026-12-30',
        },
        {
          id: 'tax-seed-202',
          referenceNo: 'TAX-69-00419',
          citizenIdMasked: '1-6004-xxxxx-82-1',
          lookupKey: '16004-821',
          taxpayerName: 'นายสมชาย ใจดี',
          address: '88/4 หมู่ 4 ต.ตาคลี อ.ตาคลี จ.นครสวรรค์',
          category: 'ค่าธรรมเนียมเก็บขนขยะมูลฝอย',
          fiscalYear: '2569',
          amount: 240,
          dueDate: '2026-12-30',
        },
        {
          id: 'tax-seed-203',
          referenceNo: 'TAX-69-00305',
          citizenIdMasked: '3-6004-xxxxx-19-4',
          lookupKey: '36004-194',
          taxpayerName: 'หจก.ตาคลีรุ่งเรืองพานิชย์',
          address: '112 หมู่ 2 ต.ตาคลี อ.ตาคลี จ.นครสวรรค์',
          category: 'ภาษีป้าย',
          fiscalYear: '2569',
          amount: 2800,
          dueDate: '2026-12-15',
        },
      ];
      for (const t of sampleTaxes) {
        batch.set(doc(db, 'taxes', t.id), {
          ...t,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (err) {
    console.warn('Public seed check skipped:', err);
  }
}

// ==========================================
// 2. Staff Auth Profile Sync & Workspace Seed
// ==========================================
export async function syncSignedInStaffProfile(user: User): Promise<StaffMember> {
  const uid = user.uid;
  const gmail = (user.email ?? '').toLowerCase();
  const isExecutiveAdmin = gmail === 'takhlisao@gmail.com';
  const role: StaffRole = isExecutiveAdmin ? 'executive' : 'officer';
  const displayName = clip(
    user.displayName || (isExecutiveAdmin ? 'นายสมศักดิ์ รัตนากร' : gmail.split('@')[0] || 'เจ้าหน้าที่ อบต.ตาคลี'),
    120
  );
  const position = isExecutiveAdmin ? 'นายกองค์การบริหารส่วนตำบลตาคลี' : 'เจ้าหน้าที่ปฏิบัติการ อบต.ตาคลี';
  const department: DepartmentName = 'สำนักปลัด';

  try {
    if (isExecutiveAdmin) {
      const adminSnap = await getDoc(doc(db, 'admins', uid));
      if (!adminSnap.exists()) {
        await setDoc(doc(db, 'admins', uid), {
          email: gmail,
          grantedAt: serverTimestamp(),
        });
      }
    }

    const staffPrivateRef = doc(db, 'staff', uid);
    const staffPublicRef = doc(db, 'staff_public', uid);
    const [privSnap, pubSnap] = await Promise.all([getDoc(staffPrivateRef), getDoc(staffPublicRef)]);

    if (!privSnap.exists()) {
      await setDoc(staffPrivateRef, {
        uid,
        gmail,
        phone: '081-912-4401',
        role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (!pubSnap.exists()) {
      await setDoc(staffPublicRef, {
        uid,
        employeeCode: isExecutiveAdmin ? 'TK-001' : `TK-${uid.slice(0, 4).toUpperCase()}`,
        fullName: displayName,
        position,
        department,
        role,
        leaveQuotaAnnual: 15,
        leaveUsedAnnual: 0,
        leaveQuotaPersonal: 10,
        leaveUsedPersonal: 0,
        status: 'active',
        joinedDate: new Date().toISOString().slice(0, 10),
        updatedAt: serverTimestamp(),
      });
    }

    const freshPub = await getDoc(staffPublicRef);
    const pubData = freshPub.data() ?? {};
    const freshPriv = await getDoc(staffPrivateRef);
    const privData = freshPriv.data() ?? {};

    await seedStaffCollectionsIfEmpty(uid, displayName);

    return {
      id: uid,
      employeeCode: String(pubData.employeeCode ?? 'TK-001'),
      fullName: String(pubData.fullName ?? displayName),
      position: String(pubData.position ?? position),
      department: (pubData.department as DepartmentName) ?? department,
      gmail: String(privData.gmail ?? gmail),
      role: (pubData.role as StaffRole) ?? role,
      phone: String(privData.phone ?? '081-912-4401'),
      leaveQuotaAnnual: Number(pubData.leaveQuotaAnnual ?? 15),
      leaveUsedAnnual: Number(pubData.leaveUsedAnnual ?? 0),
      leaveQuotaPersonal: Number(pubData.leaveQuotaPersonal ?? 10),
      leaveUsedPersonal: Number(pubData.leaveUsedPersonal ?? 0),
      status: (pubData.status as StaffMember['status']) ?? 'active',
      joinedDate: String(pubData.joinedDate ?? new Date().toISOString().slice(0, 10)),
    };
  } catch (err) {
    return handleFirestoreError(err, OperationType.WRITE, `staff/${uid}`);
  }
}

async function seedStaffCollectionsIfEmpty(actorUid: string, actorName: string): Promise<void> {
  try {
    const [newsSnap, roomsSnap, tasksSnap, docsSnap, assetsSnap] = await Promise.all([
      getDocs(query(collection(db, 'news'), limit(1))),
      getDocs(query(collection(db, 'meeting_rooms'), limit(1))),
      getDocs(query(collection(db, 'tasks'), limit(1))),
      getDocs(query(collection(db, 'documents'), limit(1))),
      getDocs(query(collection(db, 'assets'), limit(1))),
    ]);

    const batch = writeBatch(db);
    let hasWrites = false;

    if (newsSnap.empty) {
      hasWrites = true;
      for (const n of DEFAULT_NEWS_ARTICLES) {
        batch.set(doc(db, 'news', n.id), {
          title: clip(n.title, 220),
          summary: clip(n.summary, 500),
          content: clip(n.content, 5000),
          category: n.category,
          department: n.department,
          publishedAt: n.publishedAt,
          author: n.author,
          authorUid: actorUid,
          ...(n.imageUrl ? { imageUrl: n.imageUrl } : {}),
          ...(n.pinned !== undefined ? { pinned: n.pinned } : {}),
          createdAt: serverTimestamp(),
        });
      }
    }

    if (roomsSnap.empty) {
      hasWrites = true;
      const rooms: MeetingRoom[] = [
        {
          id: 'rm-1',
          name: 'ห้องประชุมสภา อบต.ตาคลี (ห้องใหญ่)',
          floor: 'ชั้น 2 อาคารสำนักงานใหญ่',
          capacity: 60,
          equipment: 'โปรเจกเตอร์ 4K, ไมโครโฟนประชุม 24 ชุด, ระบบบันทึกเสียง',
        },
        {
          id: 'rm-2',
          name: 'ห้องประชุมผู้บริหาร "ทองกวาว"',
          floor: 'ชั้น 2 ปีกขวา',
          capacity: 18,
          equipment: 'จอ Smart TV 75", ระบบประชุมทางไกล Video Conference',
        },
        {
          id: 'rm-3',
          name: 'ห้องประชุมย่อย กองคลังและพัสดุ',
          floor: 'ชั้น 1 อาคารบริการประชาชน',
          capacity: 12,
          equipment: 'จอ LCD 65", กระดานไวท์บอร์ด',
        },
      ];
      for (const rm of rooms) {
        batch.set(doc(db, 'meeting_rooms', rm.id), {
          name: rm.name,
          floor: rm.floor,
          capacity: rm.capacity,
          equipment: rm.equipment,
        });
      }
      batch.set(doc(db, 'meetings', 'mtg-seed-1'), {
        roomId: 'rm-2',
        roomName: rooms[1].name,
        title: 'ประชุมติดตามความคืบหน้าเหตุร้องเรียนเร่งด่วนและแผนรับมือพายุฤดูหนาว',
        department: 'สำนักปลัด',
        organizerName: actorName,
        organizerUid: actorUid,
        date: '2026-11-28',
        startTime: '09:30',
        endTime: '11:00',
        attendeesCount: 12,
        agenda: '1. สรุปเรื่องร้องเรียนคงค้าง 2. ความพร้อมรถกระเช้าและทีม ปภ.',
        status: 'confirmed',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (tasksSnap.empty) {
      hasWrites = true;
      const seedTasks = [
        {
          id: 'tsk-seed-1',
          code: 'JOB-69-014',
          title: 'เปลี่ยนโคมไฟโซลาร์เซลล์ 3 จุด หน้าวัดสว่างวงษ์',
          description: 'นำรถกระเช้าเข้าเปลี่ยนแบตเตอรี่และโคมไฟ LED 60W พร้อมทดสอบระบบเซ็นเซอร์แสง',
          department: 'กองช่าง',
          assigneeName: actorName,
          assigneeUid: actorUid,
          priority: 'high',
          status: 'in_progress',
          progress: 70,
          dueDate: '2026-11-29',
        },
        {
          id: 'tsk-seed-2',
          code: 'JOB-69-015',
          title: 'สรุปยอดจัดเก็บภาษีที่ดินและสิ่งปลูกสร้าง ประจำเดือนพฤศจิกายน 2569',
          description: 'กระทบยอดใบเสร็จรับเงินออนไลน์กับบัญชีรับฝากคลังจังหวัด',
          department: 'กองคลัง',
          assigneeName: actorName,
          assigneeUid: actorUid,
          priority: 'medium',
          status: 'review',
          progress: 90,
          dueDate: '2026-11-30',
        },
      ];
      for (const t of seedTasks) {
        batch.set(doc(db, 'tasks', t.id), {
          ...t,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    if (docsSnap.empty) {
      hasWrites = true;
      batch.set(doc(db, 'documents', 'doc-seed-1'), {
        docNumber: 'นว 73503/1142',
        title: 'ขออนุมัติจัดซื้อหลอดไฟ LED 60W และแบตเตอรี่โซลาร์เซลล์สำรองคลังพัสดุ',
        docType: 'ขออนุมัติจัดซื้อจัดจ้าง',
        department: 'กองช่าง',
        requesterName: actorName,
        requesterUid: actorUid,
        budgetAmount: 185000,
        summary: 'เพื่อรองรับการซ่อมแซมไฟฟ้าส่องสว่างสาธารณะตามคำร้องเรียนของประชาชนทั้ง 24 หมู่บ้าน',
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'documents', 'doc-seed-2'), {
        docNumber: 'นว 73501/0891',
        title: 'ขออนุมัติโครงการรณรงค์คัดแยกขยะต้นทางและจัดตั้งธนาคารขยะชุมชน หมู่ 2',
        docType: 'บันทึกข้อความขออนุมัติโครงการ',
        department: 'กองสาธารณสุขและสิ่งแวดล้อม',
        requesterName: actorName,
        requesterUid: actorUid,
        budgetAmount: 64000,
        summary: 'จัดซื้อถังขยะคัดแยก 4 ประเภท 20 ชุด พร้อมจัดอบรมแกนนำ อถล.',
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (assetsSnap.empty) {
      hasWrites = true;
      const seedAssets = [
        {
          id: 'ast-seed-1',
          assetCode: 'ครภ-001-2567',
          name: 'รถกระเช้าซ่อมไฟฟ้าส่องสว่าง (6 ล้อ)',
          category: 'ยานพาหนะและเครื่องจักร',
          departmentOwner: 'กองช่าง',
          totalQuantity: 2,
          availableQuantity: 1,
          unit: 'คัน',
          condition: 'พร้อมใช้งาน',
          location: 'โรงจอดรถกลาง อบต.ตาคลี',
        },
        {
          id: 'ast-seed-2',
          assetCode: 'วสด-019-2569',
          name: 'ชุดโคมไฟถนน LED โซลาร์เซลล์ 60W พร้อมขาจับ',
          category: 'วัสดุสำนักงาน',
          departmentOwner: 'กองช่าง',
          totalQuantity: 25,
          availableQuantity: 19,
          unit: 'ชุด',
          condition: 'พร้อมใช้งาน',
          location: 'คลังพัสดุ อาคาร 2',
        },
        {
          id: 'ast-seed-3',
          assetCode: 'กภย-004-2568',
          name: 'เลื่อยยนต์ตัดกิ่งไม้และชุดอุปกรณ์ความปลอดภัย',
          category: 'อุปกรณ์กู้ภัย',
          departmentOwner: 'งานป้องกันและบรรเทาสาธารณภัย',
          totalQuantity: 4,
          availableQuantity: 2,
          unit: 'ชุด',
          condition: 'พร้อมใช้งาน',
          location: 'ศูนย์ ปภ. อบต.ตาคลี',
        },
      ];
      for (const a of seedAssets) {
        batch.set(doc(db, 'assets', a.id), {
          ...a,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      batch.set(doc(db, 'notifications', 'ntf-seed-1'), {
        title: 'ยินดีต้อนรับสู่ศูนย์บริหารงานรวมศูนย์ อบต.ตาคลี (Firebase Cloud)',
        message: 'เชื่อมต่อฐานข้อมูลเรียลไทม์และระบบแจ้งเตือน PWA เรียบร้อยแล้ว',
        severity: 'info',
        category: 'ภารกิจด่วน',
        targetDepartment: 'ทุกกอง',
        senderUid: actorUid,
        readBy: [],
        createdAt: serverTimestamp(),
      });
    }

    if (hasWrites) {
      await batch.commit();
    }
  } catch (err) {
    console.warn('Staff workspace initial seed skipped or partial:', err);
  }
}

// ==========================================
// 3. Public Listeners & Citizen Mutations
// ==========================================
export function subscribePublicComplaints(
  onData: (items: Complaint[]) => void
): () => void {
  const q = query(collection(db, 'complaint_tracking'), orderBy('createdAt', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const items: Complaint[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          trackingCode: String(data.trackingCode ?? ''),
          category: (data.category as ComplaintCategory) ?? 'ปัญหาความเดือดร้อนอื่นๆ',
          title: String(data.title ?? ''),
          description: String(data.description ?? ''),
          village: String(data.village ?? ''),
          locationDetail: String(data.village ?? ''),
          reporterName: 'ประชาชนผู้แจ้งเหตุ',
          reporterPhone: `xxx-xxx-${String(data.phoneLast4 ?? '0000')}`,
          urgency: (data.urgency as ComplaintUrgency) ?? 'normal',
          status: (data.status as ComplaintStatus) ?? 'received',
          assignedDepartment: (data.assignedDepartment as DepartmentName) ?? 'สำนักปลัด',
          assignedOfficer: data.assignedOfficer ? String(data.assignedOfficer) : undefined,
          resolutionNote: data.resolutionNote ? String(data.resolutionNote) : undefined,
          createdAt: toIso(data.createdAt),
          updatedAt: toIso(data.updatedAt),
          timeline: Array.isArray(data.timeline) ? (data.timeline as ComplaintTimelineEntry[]) : [],
        };
      });
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'complaint_tracking')
  );
}

export function subscribePublicTaxes(onData: (items: TaxRecord[]) => void): () => void {
  const q = query(collection(db, 'taxes'), orderBy('createdAt', 'desc'), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const items: TaxRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          referenceNo: String(data.referenceNo ?? ''),
          citizenIdMasked: String(data.citizenIdMasked ?? ''),
          citizenIdLookup: String(data.lookupKey ?? ''),
          taxpayerName: String(data.taxpayerName ?? ''),
          address: String(data.address ?? ''),
          category: (data.category as TaxCategory) ?? 'ภาษีที่ดินและสิ่งปลูกสร้าง',
          fiscalYear: String(data.fiscalYear ?? '2569'),
          amount: Number(data.amount ?? 0),
          dueDate: String(data.dueDate ?? '2026-12-30'),
          status: (data.status as TaxRecord['status']) ?? 'pending',
          paidAt: data.paidAt ? toIso(data.paidAt) : undefined,
          receiptNo: data.receiptNo ? String(data.receiptNo) : undefined,
          paymentChannel: data.paymentChannel ? String(data.paymentChannel) : undefined,
        };
      });
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'taxes')
  );
}

export function subscribePublicNews(onData: (items: NewsArticle[]) => void): () => void {
  const q = query(collection(db, 'news'), orderBy('createdAt', 'desc'), limit(40));
  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) {
        onData(DEFAULT_NEWS_ARTICLES);
        return;
      }
      const items: NewsArticle[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          title: String(data.title ?? ''),
          summary: String(data.summary ?? ''),
          content: String(data.content ?? ''),
          category: (data.category as NewsCategory) ?? 'ข่าวประชาสัมพันธ์',
          department: (data.department as DepartmentName) ?? 'สำนักปลัด',
          publishedAt: String(data.publishedAt ?? ''),
          author: String(data.author ?? ''),
          imageUrl: data.imageUrl ? String(data.imageUrl) : undefined,
          pinned: Boolean(data.pinned),
        };
      });
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'news')
  );
}

export async function submitCitizenComplaint(input: {
  category: ComplaintCategory;
  title: string;
  description: string;
  village: string;
  locationDetail: string;
  reporterName: string;
  reporterPhone: string;
  urgency: ComplaintUrgency;
  existingCount: number;
}): Promise<Complaint> {
  const id = makeDocId('cmp');
  const seq = 105 + input.existingCount;
  const trackingCode = `TK-2569-${String(seq).padStart(4, '0')}`;
  const assignedDepartment = mapCategoryToDepartment(input.category);
  const digits = input.reporterPhone.replace(/\D/g, '');
  const phoneLast4 = digits.slice(-4) || '0000';
  const nowStr = new Date().toISOString();

  const timelineEntry: ComplaintTimelineEntry = {
    status: 'received',
    label: 'รับเรื่องเข้าระบบศูนย์เบ็ดเสร็จ',
    note: `จัดส่งเรื่องไปยัง ${assignedDepartment} อัตโนมัติ`,
    actor: 'ระบบรับเรื่องอัตโนมัติ อบต.ตาคลี',
    timestamp: nowStr,
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'complaints', id), {
      trackingCode,
      category: clip(input.category, 64),
      title: clip(input.title, 200),
      description: clip(input.description, 2000),
      village: clip(input.village, 120),
      locationDetail: clip(input.locationDetail || input.village, 300),
      reporterName: clip(input.reporterName, 120),
      reporterPhone: clip(input.reporterPhone, 32),
      urgency: input.urgency,
      status: 'received',
      assignedDepartment,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'complaint_tracking', id), {
      trackingCode,
      category: clip(input.category, 64),
      title: clip(input.title, 200),
      description: clip(input.description, 2000),
      village: clip(input.village, 120),
      phoneLast4,
      urgency: input.urgency,
      status: 'received',
      assignedDepartment,
      timeline: [timelineEntry],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const ntfId = makeDocId('ntf');
    batch.set(doc(db, 'notifications', ntfId), {
      title: clip(
        `${input.urgency === 'emergency' ? 'แจ้งเหตุด่วนที่สุด' : 'มีคำร้องเรียนใหม่'}: ${trackingCode}`,
        180
      ),
      message: clip(`${input.title} (${input.village}) — ส่งต่อ ${assignedDepartment}`, 500),
      severity: input.urgency === 'emergency' ? 'urgent' : input.urgency === 'urgent' ? 'warning' : 'info',
      category: 'ร้องเรียน',
      targetDepartment: assignedDepartment,
      senderUid: 'citizen-portal',
      readBy: [],
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    return {
      id,
      trackingCode,
      category: input.category,
      title: input.title,
      description: input.description,
      village: input.village,
      locationDetail: input.locationDetail || input.village,
      reporterName: input.reporterName,
      reporterPhone: `xxx-xxx-${phoneLast4}`,
      urgency: input.urgency,
      status: 'received',
      assignedDepartment,
      createdAt: nowStr,
      updatedAt: nowStr,
      timeline: [timelineEntry],
    };
  } catch (err) {
    return handleFirestoreError(err, OperationType.CREATE, `complaints/${id}`);
  }
}

export async function createTaxAssessment(input: {
  taxpayerName: string;
  citizenId: string;
  address: string;
  category: TaxCategory;
  amount: number;
  existingCount: number;
}): Promise<TaxRecord> {
  const id = makeDocId('tax');
  const digits = input.citizenId.replace(/\D/g, '');
  const masked =
    digits.length === 13
      ? `${digits[0]}-${digits.slice(1, 5)}-xxxxx-${digits.slice(10, 12)}-${digits[12]}`
      : `${digits.slice(0, 4)}-xxxxx-${digits.slice(-2)}`;
  const referenceNo = `TAX-69-${String(425 + input.existingCount).padStart(5, '0')}`;
  const cleanAmount = Math.round(input.amount * 100) / 100;

  const maskedLookup =
    digits.length >= 8 ? `${digits.slice(0, 5)}-${digits.slice(-3)}` : digits;

  try {
    await setDoc(doc(db, 'taxes', id), {
      referenceNo,
      citizenIdMasked: clip(masked, 32),
      lookupKey: clip(maskedLookup, 32),
      taxpayerName: clip(input.taxpayerName, 140),
      address: clip(input.address, 250),
      category: clip(input.category, 100),
      fiscalYear: '2569',
      amount: cleanAmount,
      dueDate: '2026-12-30',
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      id,
      referenceNo,
      citizenIdMasked: masked,
      citizenIdLookup: maskedLookup,
      taxpayerName: input.taxpayerName,
      address: input.address,
      category: input.category,
      fiscalYear: '2569',
      amount: cleanAmount,
      dueDate: '2026-12-30',
      status: 'pending',
    };
  } catch (err) {
    return handleFirestoreError(err, OperationType.CREATE, `taxes/${id}`);
  }
}

export async function payTaxOnline(tax: TaxRecord, paidCount: number): Promise<TaxRecord> {
  const receiptNo = `REC-2569-${String(895 + paidCount).padStart(4, '0')}`;
  const channel = 'PromptPay QR ออนไลน์';
  try {
    await updateDoc(doc(db, 'taxes', tax.id), {
      status: 'paid',
      paidAt: serverTimestamp(),
      receiptNo,
      paymentChannel: channel,
      updatedAt: serverTimestamp(),
    });
    return {
      ...tax,
      status: 'paid',
      paidAt: new Date().toISOString(),
      receiptNo,
      paymentChannel: channel,
    };
  } catch (err) {
    return handleFirestoreError(err, OperationType.UPDATE, `taxes/${tax.id}`);
  }
}

// ==========================================
// 4. Staff Listeners & Mutations
// ==========================================
export function subscribeStaffComplaints(onData: (items: Complaint[]) => void): () => void {
  const q = query(collection(db, 'complaints'), orderBy('createdAt', 'desc'), limit(80));
  return onSnapshot(
    q,
    async (snap) => {
      const trackingSnap = await getDocs(collection(db, 'complaint_tracking'));
      const trackingById = new Map(trackingSnap.docs.map((d) => [d.id, d.data()]));

      const items: Complaint[] = snap.docs.map((d) => {
        const data = d.data();
        const tr = trackingById.get(d.id);
        return {
          id: d.id,
          trackingCode: String(data.trackingCode ?? ''),
          category: (data.category as ComplaintCategory) ?? 'ปัญหาความเดือดร้อนอื่นๆ',
          title: String(data.title ?? ''),
          description: String(data.description ?? ''),
          village: String(data.village ?? ''),
          locationDetail: String(data.locationDetail ?? ''),
          reporterName: String(data.reporterName ?? ''),
          reporterPhone: String(data.reporterPhone ?? ''),
          urgency: (data.urgency as ComplaintUrgency) ?? 'normal',
          status: (data.status as ComplaintStatus) ?? 'received',
          assignedDepartment: (data.assignedDepartment as DepartmentName) ?? 'สำนักปลัด',
          assignedOfficer: data.assignedOfficer ? String(data.assignedOfficer) : undefined,
          resolutionNote: data.resolutionNote ? String(data.resolutionNote) : undefined,
          createdAt: toIso(data.createdAt),
          updatedAt: toIso(data.updatedAt),
          timeline: Array.isArray(tr?.timeline) ? (tr.timeline as ComplaintTimelineEntry[]) : [],
        };
      });
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'complaints')
  );
}

export async function updateStaffComplaint(
  complaint: Complaint,
  patch: {
    status: ComplaintStatus;
    assignedDepartment: DepartmentName;
    assignedOfficer: string;
    resolutionNote: string;
  },
  actorName: string
): Promise<void> {
  const statusLabels: Record<ComplaintStatus, string> = {
    received: 'รับเรื่องเข้าระบบศูนย์เบ็ดเสร็จ',
    assigned: 'มอบหมายหน่วยงานรับผิดชอบ',
    in_progress: 'เจ้าหน้าที่กำลังดำเนินการแก้ไข',
    resolved: 'ดำเนินการเสร็จสิ้นเรียบร้อย',
  };

  const nextEntry: ComplaintTimelineEntry = {
    status: patch.status,
    label: statusLabels[patch.status],
    note: patch.resolutionNote.trim() || `อัปเดตสถานะโดย ${actorName} (${patch.assignedDepartment})`,
    actor: actorName,
    timestamp: new Date().toISOString(),
  };

  const nextTimeline = [...complaint.timeline, nextEntry].slice(-25);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'complaints', complaint.id), {
      status: patch.status,
      assignedDepartment: patch.assignedDepartment,
      assignedOfficer: clip(patch.assignedOfficer, 120),
      resolutionNote: clip(patch.resolutionNote, 1000),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'complaint_tracking', complaint.id), {
      status: patch.status,
      assignedDepartment: patch.assignedDepartment,
      assignedOfficer: clip(patch.assignedOfficer, 120),
      resolutionNote: clip(patch.resolutionNote, 1000),
      timeline: nextTimeline,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `complaints/${complaint.id}`);
  }
}

export function subscribeCollection<T>(
  colName: string,
  orderField: string | null,
  mapper: (id: string, data: Record<string, unknown>) => T,
  onData: (items: T[]) => void
): () => void {
  const q = orderField
    ? query(collection(db, colName), orderBy(orderField, 'desc'), limit(100))
    : query(collection(db, colName), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => mapper(d.id, d.data() as Record<string, unknown>)));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, colName)
  );
}

export async function createInternalTask(input: {
  title: string;
  description: string;
  department: DepartmentName;
  dueDate: string;
  priority: 'low' | 'medium' | 'high';
  actor: StaffMember;
  existingCount: number;
}): Promise<void> {
  const id = makeDocId('tsk');
  const code = `JOB-69-${String(15 + input.existingCount).padStart(3, '0')}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'tasks', id), {
      code,
      title: clip(input.title, 200),
      description: clip(input.description, 1500),
      department: input.department,
      assigneeName: clip(input.actor.fullName, 120),
      assigneeUid: input.actor.id,
      priority: input.priority,
      status: 'todo',
      progress: 0,
      dueDate: input.dueDate,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'notifications', makeDocId('ntf')), {
      title: clip(`มอบหมายภารกิจใหม่: ${code}`, 180),
      message: clip(`${input.title} — ผู้รับผิดชอบ: ${input.actor.fullName}`, 500),
      severity: input.priority === 'high' ? 'warning' : 'info',
      category: 'ภารกิจด่วน',
      targetDepartment: input.department,
      senderUid: input.actor.id,
      readBy: [],
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `tasks/${id}`);
  }
}

export async function updateInternalTask(
  taskId: string,
  patch: { status: TaskStatus; progress: number }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'tasks', taskId), {
      status: patch.status,
      progress: patch.status === 'done' ? 100 : Math.max(0, Math.min(100, patch.progress)),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `tasks/${taskId}`);
  }
}

export async function createApprovalDoc(input: {
  title: string;
  docType: ApprovalDocument['docType'];
  budgetAmount?: number;
  summary: string;
  actor: StaffMember;
  existingCount: number;
}): Promise<void> {
  const id = makeDocId('doc');
  const docNumber = `นว 73501/${String(1200 + input.existingCount).padStart(4, '0')}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'documents', id), {
      docNumber,
      title: clip(input.title, 220),
      docType: input.docType,
      department: input.actor.department,
      requesterName: clip(input.actor.fullName, 120),
      requesterUid: input.actor.id,
      ...(typeof input.budgetAmount === 'number' && input.budgetAmount > 0
        ? { budgetAmount: input.budgetAmount }
        : {}),
      summary: clip(input.summary, 2000),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'notifications', makeDocId('ntf')), {
      title: clip(`เสนอขออนุมัติเอกสาร: ${docNumber}`, 180),
      message: clip(`${input.title} โดย ${input.actor.fullName}`, 500),
      severity: 'warning',
      category: 'อนุมัติเอกสาร',
      targetDepartment: 'สำนักปลัด',
      senderUid: input.actor.id,
      readBy: [],
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `documents/${id}`);
  }
}

export async function decideApprovalDoc(
  docItem: ApprovalDocument,
  status: 'approved' | 'returned' | 'rejected',
  comment: string,
  actor: StaffMember
): Promise<void> {
  const statusText =
    status === 'approved' ? 'อนุมัติแล้ว' : status === 'returned' ? 'ส่งกลับแก้ไข' : 'ไม่อนุมัติ';
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'documents', docItem.id), {
      status,
      approverName: clip(actor.fullName, 120),
      approverComment: clip(comment.trim() || 'ดำเนินการตามสายบังคับบัญชา', 500),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'notifications', makeDocId('ntf')), {
      title: clip(`ผลการพิจารณา ${docItem.docNumber}: ${statusText}`, 180),
      message: clip(`${docItem.title} — โดย ${actor.fullName}`, 500),
      severity: status === 'approved' ? 'info' : 'warning',
      category: 'อนุมัติเอกสาร',
      targetDepartment: docItem.department,
      senderUid: actor.id,
      readBy: [],
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `documents/${docItem.id}`);
  }
}

export async function submitOnlineLeave(input: {
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
  actor: StaffMember;
}): Promise<void> {
  const id = makeDocId('lv');
  try {
    await setDoc(doc(db, 'leaves', id), {
      staffUid: input.actor.id,
      staffName: clip(input.actor.fullName, 120),
      department: input.actor.department,
      leaveType: input.leaveType,
      startDate: input.startDate,
      endDate: input.endDate,
      days: Math.max(1, input.days),
      reason: clip(input.reason, 500),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `leaves/${id}`);
  }
}

export async function decideOnlineLeave(
  leave: LeaveRequest,
  status: 'approved' | 'rejected',
  actor: StaffMember,
  staffDirectory: StaffMember[]
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'leaves', leave.id), {
      status,
      approverName: clip(actor.fullName, 120),
      updatedAt: serverTimestamp(),
    });

    if (status === 'approved') {
      const target = staffDirectory.find((s) => s.id === leave.staffId);
      if (target) {
        const nextAnnual =
          leave.leaveType === 'ลาพักผ่อน'
            ? target.leaveUsedAnnual + leave.days
            : target.leaveUsedAnnual;
        const nextPersonal =
          leave.leaveType === 'ลากิจส่วนตัว'
            ? target.leaveUsedPersonal + leave.days
            : target.leaveUsedPersonal;
        batch.update(doc(db, 'staff_public', target.id), {
          leaveUsedAnnual: nextAnnual,
          leaveUsedPersonal: nextPersonal,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `leaves/${leave.id}`);
  }
}

export async function createAssetRecord(input: {
  name: string;
  category: AssetItem['category'];
  totalQuantity: number;
  unit: string;
  location: string;
  actor: StaffMember;
  existingCount: number;
}): Promise<void> {
  const id = makeDocId('ast');
  const qty = Math.max(1, input.totalQuantity);
  try {
    await setDoc(doc(db, 'assets', id), {
      assetCode: `ครภ-${String(100 + input.existingCount)}-2569`,
      name: clip(input.name, 160),
      category: input.category,
      departmentOwner: input.actor.department,
      totalQuantity: qty,
      availableQuantity: qty,
      unit: clip(input.unit, 32),
      condition: 'พร้อมใช้งาน',
      location: clip(input.location, 140),
      createdByUid: input.actor.id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `assets/${id}`);
  }
}

export async function recordAssetTransaction(
  asset: AssetItem,
  action: AssetTransaction['action'],
  quantity: number,
  note: string,
  actor: StaffMember
): Promise<void> {
  const qty = Math.max(1, Math.floor(quantity));
  let nextTotal = asset.totalQuantity;
  let nextAvail = asset.availableQuantity;
  let nextCond = asset.condition;

  if (action === 'เบิกจ่าย' || action === 'ส่งซ่อม') {
    if (asset.availableQuantity < qty) {
      throw new Error(`จำนวนคงเหลือไม่เพียงพอ (คงเหลือ ${asset.availableQuantity} ${asset.unit})`);
    }
    nextAvail -= qty;
    if (action === 'ส่งซ่อม') nextCond = 'ซ่อมบำรุง';
  } else if (action === 'รับคืน') {
    nextAvail = Math.min(nextTotal, nextAvail + qty);
    nextCond = 'พร้อมใช้งาน';
  } else if (action === 'เพิ่มสต็อก') {
    nextTotal += qty;
    nextAvail += qty;
    nextCond = 'พร้อมใช้งาน';
  }

  if (nextAvail <= Math.max(2, Math.floor(nextTotal * 0.2)) && nextCond === 'พร้อมใช้งาน') {
    nextCond = 'ใกล้หมดคลัง';
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'assets', asset.id), {
      totalQuantity: nextTotal,
      availableQuantity: nextAvail,
      condition: nextCond,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'asset_transactions', makeDocId('atr')), {
      assetId: asset.id,
      assetName: clip(asset.name, 160),
      action,
      quantity: qty,
      officerUid: actor.id,
      officerName: clip(actor.fullName, 120),
      department: actor.department,
      note: clip(note.trim() || `${action}โดย ${actor.fullName}`, 400),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `assets/${asset.id}`);
  }
}

export async function bookMeetingRoom(input: {
  room: MeetingRoom;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  attendeesCount: number;
  agenda: string;
  actor: StaffMember;
  existingBookings: MeetingBooking[];
}): Promise<void> {
  if (input.startTime >= input.endTime) {
    throw new Error('เวลาสิ้นสุดต้องมากกว่าเวลาเริ่มต้น');
  }
  const conflict = input.existingBookings.find(
    (m) =>
      m.status === 'confirmed' &&
      m.roomId === input.room.id &&
      m.date === input.date &&
      !(input.endTime <= m.startTime || input.startTime >= m.endTime)
  );
  if (conflict) {
    throw new Error(
      `ห้อง ${input.room.name} ถูกจองในช่วงเวลา ${conflict.startTime}-${conflict.endTime} น. แล้ว (${conflict.title})`
    );
  }

  const id = makeDocId('mtg');
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'meetings', id), {
      roomId: input.room.id,
      roomName: clip(input.room.name, 140),
      title: clip(input.title, 200),
      department: input.actor.department,
      organizerName: clip(input.actor.fullName, 120),
      organizerUid: input.actor.id,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      attendeesCount: Math.max(1, input.attendeesCount),
      agenda: clip(input.agenda, 1000),
      status: 'confirmed',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'notifications', makeDocId('ntf')), {
      title: clip(`นัดหมายการประชุม: ${input.title}`, 180),
      message: clip(`${input.room.name} วันที่ ${input.date} เวลา ${input.startTime}-${input.endTime} น.`, 500),
      severity: 'info',
      category: 'ประชุม',
      targetDepartment: 'ทุกกอง',
      senderUid: input.actor.id,
      readBy: [],
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `meetings/${id}`);
  }
}

export async function cancelMeetingBooking(bookingId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'meetings', bookingId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `meetings/${bookingId}`);
  }
}

export async function broadcastStaffNotification(input: {
  title: string;
  message: string;
  severity: MissionNotification['severity'];
  targetDepartment: DepartmentName | 'ทุกกอง';
  actor: StaffMember;
}): Promise<void> {
  const id = makeDocId('ntf');
  try {
    await setDoc(doc(db, 'notifications', id), {
      title: clip(input.title, 180),
      message: clip(`${input.message} (แจ้งโดย ${input.actor.fullName})`, 500),
      severity: input.severity,
      category: 'ภารกิจด่วน',
      targetDepartment: input.targetDepartment,
      senderUid: input.actor.id,
      readBy: [],
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `notifications/${id}`);
  }
}

export async function markNotificationRead(ntf: MissionNotification, actorUidOrEmail: string): Promise<void> {
  if (ntf.readBy.includes(actorUidOrEmail)) return;
  const nextRead = [...ntf.readBy, actorUidOrEmail].slice(0, 100);
  try {
    await updateDoc(doc(db, 'notifications', ntf.id), {
      readBy: nextRead,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${ntf.id}`);
  }
}

export async function publishPublicNews(input: {
  title: string;
  category: NewsCategory;
  summary: string;
  content: string;
  actor: StaffMember;
}): Promise<void> {
  const id = makeDocId('nws');
  try {
    await setDoc(doc(db, 'news', id), {
      title: clip(input.title, 220),
      summary: clip(input.summary, 500),
      content: clip(input.content, 5000),
      category: input.category,
      department: input.actor.department,
      publishedAt: new Date().toISOString().slice(0, 10),
      author: clip(input.actor.fullName, 120),
      authorUid: input.actor.id,
      pinned: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `news/${id}`);
  }
}
