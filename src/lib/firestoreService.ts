import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  linkWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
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
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, getSecondaryAuth, googleProvider, handleFirestoreError, OperationType } from './firebase';
import type {
  AdminCredentialEntry,
  ApprovalDocument,
  AssetItem,
  AssetTransaction,
  CitizenPortalConfig,
  Complaint,
  ComplaintCategory,
  ComplaintStatus,
  ComplaintTimelineEntry,
  ComplaintUrgency,
  DepartmentName,
  DivisionContactItem,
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
// 2. Staff Auth Profile Sync, Admin Auth & Workspace Seed
// ==========================================
export function maskNationalId(digits: string): string {
  const clean = digits.replace(/\D/g, '');
  if (clean.length === 13) {
    return `${clean[0]}-${clean.slice(1, 5)}-xxxxx-${clean.slice(10, 12)}-${clean[12]}`;
  }
  return clean ? `${clean.slice(0, 4)}-xxxxx-${clean.slice(-2)}` : '-';
}

const inFlightProfileSyncs = new Map<string, Promise<StaffMember>>();

export function syncSignedInStaffProfile(user: User): Promise<StaffMember> {
  const existing = inFlightProfileSyncs.get(user.uid);
  if (existing) return existing;
  const run = runSyncSignedInStaffProfile(user).finally(() => {
    inFlightProfileSyncs.delete(user.uid);
  });
  inFlightProfileSyncs.set(user.uid, run);
  return run;
}

async function runSyncSignedInStaffProfile(user: User): Promise<StaffMember> {
  const uid = user.uid;
  const gmail = (user.email ?? '').toLowerCase();
  const isBootstrapped = gmail === 'takhlisao@gmail.com' && user.emailVerified;
  const adminDocRef = doc(db, 'admins', uid);

  try {
    let isExecutiveAdmin = isBootstrapped;
    const adminSnap = await getDoc(adminDocRef);
    if (isBootstrapped) {
      if (!adminSnap.exists()) {
        await setDoc(adminDocRef, {
          email: gmail,
          grantedAt: serverTimestamp(),
        });
      }
    } else if (adminSnap.exists()) {
      isExecutiveAdmin = true;
    }

    const staffPrivateRef = doc(db, 'staff', uid);
    const staffPublicRef = doc(db, 'staff_public', uid);
    const [privSnap, pubSnap] = await Promise.all([getDoc(staffPrivateRef), getDoc(staffPublicRef)]);

    // Only pre-provisioned staff (created by Admin) or Executive Admin can access the Staff Workspace
    if (!isExecutiveAdmin && (!privSnap.exists() || !pubSnap.exists())) {
      await signOut(auth);
      throw new Error(
        'ไม่พบข้อมูลบัญชีพนักงานของท่านในระบบ กรุณาติดต่อผู้ดูแลระบบ (Admin) เพื่อเพิ่มบัญชีและรหัสประชาชนเข้าใช้งาน'
      );
    }

    const role: StaffRole = isExecutiveAdmin ? 'executive' : 'officer';
    const displayName = clip(
      user.displayName || (isExecutiveAdmin ? 'ผู้บริหาร อบต.ตาคลี' : gmail.split('@')[0] || 'เจ้าหน้าที่ อบต.ตาคลี'),
      120
    );
    const position = isExecutiveAdmin ? 'ผู้บริหาร / ผู้ดูแลระบบ อบต.ตาคลี' : 'เจ้าหน้าที่ปฏิบัติการ อบต.ตาคลี';
    const department: DepartmentName = 'สำนักปลัด';

    if (isExecutiveAdmin && !privSnap.exists()) {
      await setDoc(staffPrivateRef, {
        uid,
        gmail,
        phone: '081-912-4401',
        role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (isExecutiveAdmin && !pubSnap.exists()) {
      await setDoc(staffPublicRef, {
        uid,
        employeeCode: 'TK-001',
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

    const [freshPub, freshPriv] = await Promise.all([getDoc(staffPublicRef), getDoc(staffPrivateRef)]);
    const pubData = freshPub.data() ?? {};
    const privData = freshPriv.data() ?? {};

    if (isExecutiveAdmin) {
      await seedStaffCollectionsIfEmpty(uid, String(pubData.fullName ?? displayName));
    }

    return {
      id: uid,
      employeeCode: String(pubData.employeeCode ?? 'TK-001'),
      fullName: String(pubData.fullName ?? displayName),
      position: String(pubData.position ?? position),
      department: (pubData.department as DepartmentName) ?? department,
      gmail: String(privData.gmail ?? gmail),
      nationalIdMasked: privData.nationalIdMasked ? String(privData.nationalIdMasked) : undefined,
      role: (pubData.role as StaffRole) ?? role,
      phone: String(privData.phone ?? ''),
      leaveQuotaAnnual: Number(pubData.leaveQuotaAnnual ?? 15),
      leaveUsedAnnual: Number(pubData.leaveUsedAnnual ?? 0),
      leaveQuotaPersonal: Number(pubData.leaveQuotaPersonal ?? 10),
      leaveUsedPersonal: Number(pubData.leaveUsedPersonal ?? 0),
      status: (pubData.status as StaffMember['status']) ?? 'active',
      joinedDate: String(pubData.joinedDate ?? new Date().toISOString().slice(0, 10)),
    };
  } catch (err) {
    if (err instanceof Error && err.message.includes('ไม่พบข้อมูลบัญชีพนักงาน')) {
      throw err;
    }
    return handleFirestoreError(err, OperationType.WRITE, `staff/${uid}`);
  }
}

export async function signInStaffWithNationalId(gmail: string, nationalId: string): Promise<StaffMember> {
  const cleanEmail = gmail.trim().toLowerCase();
  const cleanPass = nationalId.replace(/\D/g, '');
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('กรุณากรอกอีเมล Gmail ของพนักงานให้ถูกต้อง');
  }
  if (cleanPass.length !== 13) {
    throw new Error('กรุณากรอกรหัสผ่านเป็นเลขประจำตัวประชาชน 13 หลักให้ครบถ้วน');
  }
  const cred = await signInWithEmailAndPassword(auth, cleanEmail, cleanPass);
  return await syncSignedInStaffProfile(cred.user);
}

export async function loginAdminWithUsername(username: string, password: string): Promise<StaffMember> {
  const normalized = username.trim().toLowerCase();
  if (!/^[a-z0-9_-]{3,40}$/.test(normalized)) {
    throw new Error('Username ต้องประกอบด้วยตัวอักษรภาษาอังกฤษ ตัวเลข _ หรือ - (3–40 ตัวอักษร)');
  }
  if (!password || password.length < 6) {
    throw new Error('กรุณากรอกรหัสผ่านให้ถูกต้อง');
  }

  const lookupSnap = await getDoc(doc(db, 'admin_usernames', normalized));
  if (!lookupSnap.exists()) {
    throw new Error('ไม่พบชื่อผู้ใช้ Admin นี้ในระบบ หรือยังไม่ได้ตั้งค่า Username และ Password');
  }
  const authEmail = String(lookupSnap.data().authEmail ?? '').trim().toLowerCase();
  if (!authEmail) {
    throw new Error('ข้อมูลบัญชี Admin ไม่สมบูรณ์ กรุณาตั้งค่าใหม่อีกครั้ง');
  }

  const cred = await signInWithEmailAndPassword(auth, authEmail, password);
  const profile = await syncSignedInStaffProfile(cred.user);
  if (profile.role !== 'executive' && profile.gmail.toLowerCase() !== 'takhlisao@gmail.com') {
    await signOut(auth);
    throw new Error('บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ (Admin)');
  }
  return profile;
}

export async function setupInitialAdminCredentials(input: {
  username: string;
  password: string;
}): Promise<StaffMember> {
  const normalized = input.username.trim().toLowerCase();
  if (!/^[a-z0-9_-]{3,40}$/.test(normalized)) {
    throw new Error('Username ต้องใช้ภาษาอังกฤษพิมพ์เล็ก ตัวเลข _ หรือ - ความยาว 3–40 ตัวอักษร');
  }
  if (input.password.length < 8) {
    throw new Error('รหัสผ่าน Admin ต้องมีอย่างน้อย 8 ตัวอักษรเพื่อความปลอดภัย');
  }

  const cred = await signInWithPopup(auth, googleProvider);
  const email = (cred.user.email ?? '').toLowerCase();
  const isBootstrapped = email === 'takhlisao@gmail.com' && cred.user.emailVerified;

  if (!isBootstrapped) {
    const adminSnap = await getDoc(doc(db, 'admins', cred.user.uid));
    if (!adminSnap.exists()) {
      await signOut(auth);
      throw new Error('กรุณายืนยันด้วยบัญชีผู้บริหารสูงสุด (takhlisao@gmail.com) เพื่อตั้งค่า Admin ครั้งแรก');
    }
  }

  const hasPasswordProvider = cred.user.providerData.some((p) => p.providerId === 'password');
  if (hasPasswordProvider) {
    await updatePassword(cred.user, input.password);
  } else {
    await linkWithCredential(cred.user, EmailAuthProvider.credential(email, input.password));
  }

  await setDoc(doc(db, 'admins', cred.user.uid), {
    email: clip(email, 160),
    grantedAt: serverTimestamp(),
  });

  await setDoc(doc(db, 'admin_usernames', normalized), {
    username: normalized,
    authEmail: clip(email, 160),
    ownerUid: cred.user.uid,
    displayName: clip(cred.user.displayName || 'ผู้ดูแลระบบ อบต.ตาคลี', 120),
    updatedAt: serverTimestamp(),
  });

  return await syncSignedInStaffProfile(cred.user);
}

async function seedStaffCollectionsIfEmpty(actorUid: string, actorName: string): Promise<void> {
  try {
    const [roomsSnap, tasksSnap, docsSnap, assetsSnap] = await Promise.all([
      getDocs(query(collection(db, 'meeting_rooms'), limit(1))),
      getDocs(query(collection(db, 'tasks'), limit(1))),
      getDocs(query(collection(db, 'documents'), limit(1))),
      getDocs(query(collection(db, 'assets'), limit(1))),
    ]);

    const batch = writeBatch(db);
    let hasWrites = false;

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
  if (digits.length < 6) {
    throw new Error('กรุณาระบุเลขประจำตัวประชาชนหรือเลขผู้เสียภาษีอย่างน้อย 6 หลัก');
  }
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
export function subscribeStaffOwnProfile(
  uid: string,
  gmailFallback: string,
  onData: (profile: StaffMember) => void
): () => void {
  let latestPub: Record<string, unknown> | null = null;
  let latestPriv: Record<string, unknown> | null = null;

  function emit() {
    if (!latestPub) return;
    onData({
      id: uid,
      employeeCode: String(latestPub.employeeCode ?? 'TK-001'),
      fullName: String(latestPub.fullName ?? ''),
      position: String(latestPub.position ?? ''),
      department: (latestPub.department as DepartmentName) ?? 'สำนักปลัด',
      gmail: String(latestPriv?.gmail ?? gmailFallback),
      nationalIdMasked: latestPriv?.nationalIdMasked ? String(latestPriv.nationalIdMasked) : undefined,
      role: (latestPub.role as StaffRole) ?? 'officer',
      phone: String(latestPriv?.phone ?? ''),
      leaveQuotaAnnual: Number(latestPub.leaveQuotaAnnual ?? 15),
      leaveUsedAnnual: Number(latestPub.leaveUsedAnnual ?? 0),
      leaveQuotaPersonal: Number(latestPub.leaveQuotaPersonal ?? 10),
      leaveUsedPersonal: Number(latestPub.leaveUsedPersonal ?? 0),
      status: (latestPub.status as StaffMember['status']) ?? 'active',
      joinedDate: String(latestPub.joinedDate ?? ''),
    });
  }

  const unsubPub = onSnapshot(
    doc(db, 'staff_public', uid),
    (snap) => {
      if (snap.exists()) {
        latestPub = snap.data() as Record<string, unknown>;
        emit();
      }
    },
    (error) => handleFirestoreError(error, OperationType.GET, `staff_public/${uid}`)
  );

  const unsubPriv = onSnapshot(
    doc(db, 'staff', uid),
    (snap) => {
      if (snap.exists()) {
        latestPriv = snap.data() as Record<string, unknown>;
        emit();
      }
    },
    (error) => handleFirestoreError(error, OperationType.GET, `staff/${uid}`)
  );

  return () => {
    unsubPub();
    unsubPriv();
  };
}

export async function updateStaffOwnPhone(uid: string, phone: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'staff', uid), {
      phone: clip(phone, 32),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `staff/${uid}`);
  }
}

export function subscribeStaffComplaints(
  isAdmin: boolean,
  department: DepartmentName,
  onData: (items: Complaint[]) => void
): () => void {
  const q = isAdmin
    ? query(collection(db, 'complaints'), orderBy('createdAt', 'desc'), limit(80))
    : query(collection(db, 'complaints'), where('assignedDepartment', '==', department), limit(80));

  return onSnapshot(
    q,
    async (snap) => {
      const trackingQuery = isAdmin
        ? collection(db, 'complaint_tracking')
        : query(collection(db, 'complaint_tracking'), where('assignedDepartment', '==', department));
      const trackingSnap = await getDocs(trackingQuery);
      const trackingById = new Map(trackingSnap.docs.map((d) => [d.id, d.data()]));

      const items: Complaint[] = snap.docs
        .map((d) => {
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
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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
  actorName: string,
  actorUid?: string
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

    // Notify newly assigned department or status update when reassigned
    if (patch.assignedDepartment !== complaint.assignedDepartment) {
      batch.set(doc(db, 'notifications', makeDocId('ntf')), {
        title: clip(`โอน/มอบหมายเรื่องร้องเรียน ${complaint.trackingCode} มายัง${patch.assignedDepartment}`, 180),
        message: clip(`${complaint.title} (${complaint.village}) — มอบหมายโดย ${actorName}`, 500),
        severity: complaint.urgency === 'emergency' ? 'urgent' : 'warning',
        category: 'ร้องเรียน',
        targetDepartment: patch.assignedDepartment,
        senderUid: actorUid || 'system-dispatch',
        readBy: [],
        createdAt: serverTimestamp(),
      });
    }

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

export function subscribeScopedCollection<T extends { createdAt?: string }>(
  colName: string,
  filter: { field: string; op: '==' | 'in'; value: string | string[] } | null,
  mapper: (id: string, data: Record<string, unknown>) => T,
  onData: (items: T[]) => void
): () => void {
  const q = filter
    ? query(collection(db, colName), where(filter.field, filter.op, filter.value), limit(100))
    : query(collection(db, colName), orderBy('createdAt', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => mapper(d.id, d.data() as Record<string, unknown>));
      if (filter) {
        list.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
      }
      onData(list);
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

// ==========================================
// 5. Admin Data Management Operations
// ==========================================
export interface StaffPrivateRecord {
  uid: string;
  gmail: string;
  phone: string;
  nationalIdMasked?: string;
  role: StaffRole;
}

export function subscribeAdminStaffPrivate(
  onData: (items: Record<string, StaffPrivateRecord>) => void
): () => void {
  const q = query(collection(db, 'staff'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, StaffPrivateRecord> = {};
      for (const d of snap.docs) {
        const data = d.data();
        map[d.id] = {
          uid: d.id,
          gmail: String(data.gmail ?? ''),
          phone: String(data.phone ?? ''),
          nationalIdMasked: data.nationalIdMasked ? String(data.nationalIdMasked) : undefined,
          role: (data.role as StaffRole) ?? 'officer',
        };
      }
      onData(map);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'staff')
  );
}

export interface NewStaffProvisionInput {
  employeeCode: string;
  fullName: string;
  position: string;
  department: DepartmentName;
  gmail: string;
  nationalId: string;
  phone: string;
  role: StaffRole;
  leaveQuotaAnnual: number;
  leaveQuotaPersonal: number;
}

export async function adminCreateStaffAccount(input: NewStaffProvisionInput): Promise<void> {
  const cleanGmail = input.gmail.trim().toLowerCase();
  const cleanDigits = input.nationalId.replace(/\D/g, '');
  if (!cleanGmail || !cleanGmail.includes('@')) {
    throw new Error('กรุณาระบุอีเมล Gmail ที่ถูกต้อง');
  }
  if (cleanDigits.length !== 13) {
    throw new Error('เลขประจำตัวประชาชนต้องมี 13 หลัก (ใช้เป็นรหัสผ่านเข้าสู่ระบบ)');
  }

  const secAuth = getSecondaryAuth();
  let newUid = '';
  try {
    const cred = await createUserWithEmailAndPassword(secAuth, cleanGmail, cleanDigits);
    newUid = cred.user.uid;
  } finally {
    await signOut(secAuth).catch(() => {});
  }

  const maskedId = maskNationalId(cleanDigits);
  const batch = writeBatch(db);
  batch.set(doc(db, 'staff', newUid), {
    uid: newUid,
    gmail: clip(cleanGmail, 160),
    phone: clip(input.phone, 32),
    nationalIdMasked: clip(maskedId, 32),
    role: input.role,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'staff_public', newUid), {
    uid: newUid,
    employeeCode: clip(input.employeeCode || `TK-${newUid.slice(0, 4).toUpperCase()}`, 32),
    fullName: clip(input.fullName, 120),
    position: clip(input.position, 140),
    department: input.department,
    role: input.role,
    leaveQuotaAnnual: Math.max(0, Math.min(60, Math.floor(input.leaveQuotaAnnual))),
    leaveUsedAnnual: 0,
    leaveQuotaPersonal: Math.max(0, Math.min(60, Math.floor(input.leaveQuotaPersonal))),
    leaveUsedPersonal: 0,
    status: 'active',
    joinedDate: new Date().toISOString().slice(0, 10),
    updatedAt: serverTimestamp(),
  });
  if (input.role === 'executive') {
    batch.set(doc(db, 'admins', newUid), {
      email: clip(cleanGmail, 160),
      grantedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

export async function adminDeleteStaffProfile(staffUid: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'staff_public', staffUid));
    batch.delete(doc(db, 'staff', staffUid));
    batch.delete(doc(db, 'admins', staffUid));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `staff/${staffUid}`);
  }
}

export function subscribeAdminUsernames(onData: (items: AdminCredentialEntry[]) => void): () => void {
  const q = query(collection(db, 'admin_usernames'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            username: String(data.username ?? d.id),
            authEmail: String(data.authEmail ?? ''),
            ownerUid: String(data.ownerUid ?? ''),
            displayName: String(data.displayName ?? ''),
            updatedAt: toIso(data.updatedAt),
          };
        })
      );
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'admin_usernames')
  );
}

export async function adminCreateAdminUsernameAccount(input: {
  username: string;
  password: string;
  fullName: string;
  position: string;
  department: DepartmentName;
}): Promise<void> {
  const normalized = input.username.trim().toLowerCase();
  if (!/^[a-z0-9_-]{3,40}$/.test(normalized)) {
    throw new Error('Username ต้องเป็นตัวอักษรภาษาอังกฤษพิมพ์เล็ก ตัวเลข _ หรือ - (3–40 ตัวอักษร)');
  }
  if (input.password.length < 8) {
    throw new Error('รหัสผ่าน Admin ต้องมีความยาวอย่างน้อย 8 ตัวอักษร');
  }

  const existingDoc = await getDoc(doc(db, 'admin_usernames', normalized));
  if (existingDoc.exists()) {
    throw new Error(`Username "${normalized}" ถูกใช้งานแล้ว`);
  }

  const internalEmail = `${normalized}@admin.takhlisao.local`;
  const secAuth = getSecondaryAuth();
  let newUid = '';
  try {
    const cred = await createUserWithEmailAndPassword(secAuth, internalEmail, input.password);
    newUid = cred.user.uid;
  } finally {
    await signOut(secAuth).catch(() => {});
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'admins', newUid), {
    email: clip(internalEmail, 160),
    grantedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'admin_usernames', normalized), {
    username: normalized,
    authEmail: clip(internalEmail, 160),
    ownerUid: newUid,
    displayName: clip(input.fullName, 120),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'staff', newUid), {
    uid: newUid,
    gmail: clip(internalEmail, 160),
    phone: '',
    role: 'executive',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'staff_public', newUid), {
    uid: newUid,
    employeeCode: `ADM-${normalized.slice(0, 6).toUpperCase()}`,
    fullName: clip(input.fullName, 120),
    position: clip(input.position || 'ผู้ดูแลระบบ อบต.ตาคลี', 140),
    department: input.department,
    role: 'executive',
    leaveQuotaAnnual: 15,
    leaveUsedAnnual: 0,
    leaveQuotaPersonal: 10,
    leaveUsedPersonal: 0,
    status: 'active',
    joinedDate: new Date().toISOString().slice(0, 10),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function adminDeleteAdminUsername(username: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'admin_usernames', username));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `admin_usernames/${username}`);
  }
}

export async function adminUpdateStaffProfile(
  staffUid: string,
  patch: {
    fullName: string;
    position: string;
    department: DepartmentName;
    role: StaffRole;
    leaveQuotaAnnual: number;
    leaveQuotaPersonal: number;
    status: StaffMember['status'];
    phone?: string;
    gmail?: string;
  }
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'staff_public', staffUid), {
      fullName: clip(patch.fullName, 120),
      position: clip(patch.position, 140),
      department: patch.department,
      role: patch.role,
      leaveQuotaAnnual: Math.max(0, Math.min(60, Math.floor(patch.leaveQuotaAnnual))),
      leaveQuotaPersonal: Math.max(0, Math.min(60, Math.floor(patch.leaveQuotaPersonal))),
      status: patch.status,
      updatedAt: serverTimestamp(),
    });

    const privRef = doc(db, 'staff', staffUid);
    const privSnap = await getDoc(privRef);
    if (privSnap.exists()) {
      batch.update(privRef, {
        role: patch.role,
        ...(patch.phone !== undefined ? { phone: clip(patch.phone, 32) } : {}),
        updatedAt: serverTimestamp(),
      });
    }

    const emailForAdmin = (patch.gmail || privSnap.data()?.gmail || '').toLowerCase();
    if (patch.role === 'executive' && emailForAdmin) {
      batch.set(doc(db, 'admins', staffUid), {
        email: clip(emailForAdmin, 160),
        grantedAt: serverTimestamp(),
      });
    } else if (patch.role !== 'executive' && emailForAdmin !== 'takhlisao@gmail.com') {
      batch.delete(doc(db, 'admins', staffUid));
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `staff_public/${staffUid}`);
  }
}

export async function adminUpdateTaxRecord(
  tax: TaxRecord,
  patch: {
    taxpayerName: string;
    address: string;
    category: TaxCategory;
    fiscalYear: string;
    amount: number;
    dueDate: string;
  }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'taxes', tax.id), {
      taxpayerName: clip(patch.taxpayerName, 140),
      address: clip(patch.address, 250),
      category: patch.category,
      fiscalYear: clip(patch.fiscalYear, 10),
      amount: tax.status === 'pending' ? Math.max(1, Math.round(patch.amount * 100) / 100) : tax.amount,
      dueDate: clip(patch.dueDate, 20),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `taxes/${tax.id}`);
  }
}

export async function adminDeleteTaxRecord(taxId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'taxes', taxId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `taxes/${taxId}`);
  }
}

export async function adminUpdateNewsArticle(
  newsId: string,
  patch: {
    title: string;
    summary: string;
    content: string;
    category: NewsCategory;
    department: DepartmentName;
    pinned: boolean;
  }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'news', newsId), {
      title: clip(patch.title, 220),
      summary: clip(patch.summary, 500),
      content: clip(patch.content, 5000),
      category: patch.category,
      department: patch.department,
      pinned: patch.pinned,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `news/${newsId}`);
  }
}

export async function adminDeleteNewsArticle(newsId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'news', newsId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `news/${newsId}`);
  }
}

export async function adminDeleteComplaint(complaintId: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'complaints', complaintId));
    batch.delete(doc(db, 'complaint_tracking', complaintId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `complaints/${complaintId}`);
  }
}

export async function adminCreateMeetingRoom(input: {
  name: string;
  floor: string;
  capacity: number;
  equipment: string;
}): Promise<void> {
  const id = makeDocId('rm');
  try {
    await setDoc(doc(db, 'meeting_rooms', id), {
      name: clip(input.name, 140),
      floor: clip(input.floor, 80),
      capacity: Math.max(1, Math.min(500, Math.floor(input.capacity))),
      equipment: clip(input.equipment, 240),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `meeting_rooms/${id}`);
  }
}

export async function adminDeleteRecord(
  colName: 'tasks' | 'documents' | 'leaves' | 'assets' | 'meeting_rooms' | 'meetings' | 'notifications',
  docId: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, colName, docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${colName}/${docId}`);
  }
}

// ==========================================
// 6. Admin-Editable Citizen Portal Content & Contacts
// ==========================================
export const DEFAULT_CITIZEN_PORTAL_CONFIG: CitizenPortalConfig = {
  organizationName: 'องค์การบริหารส่วนตำบลตาคลี',
  locationSubtitle: 'อำเภอตาคลี จังหวัดนครสวรรค์',
  heroTitle: 'ศูนย์บริการประชาชนออนไลน์ อบต.ตาคลี',
  heroSubtitle:
    'บริการสำหรับประชาชนโดยตรง ไม่ต้องสมัครสมาชิก ใช้งานสะดวกทั้งบนมือถือและคอมพิวเตอร์ แจ้งเหตุร้องเรียน ชำระภาษีและค่าธรรมเนียม ติดตามสถานะคำร้อง และติดต่อเจ้าหน้าที่ประจำกองได้ทันที',
  heroBadgeText: 'One-Stop Civic Service · 24 หมู่บ้าน',
  heroSubCaption: 'โปร่งใส รวดเร็ว ตรวจสอบได้ทุกขั้นตอน',
  announcementEnabled: false,
  announcementText: '',
  officeAddress: 'หมู่ 1 ตำบลตาคลี อำเภอตาคลี จังหวัดนครสวรรค์ 60140',
  centralPhone: '056-261-100',
  emergencyPhone: '056-261-199',
  officialEmail: 'contact@takhlisao.go.th',
  lineId: '@takhlisao',
  officeHours: 'จันทร์–ศุกร์ 08:30–16:30 น. (บริการออนไลน์ 24 ชม.)',
  promptPayAccountName: 'องค์การบริหารส่วนตำบลตาคลี',
  promptPayNumber: '0994000160140',
  taxGuideNote:
    'ค้นหายอดภาษีด้วยเลขประจำตัวประชาชน ชื่อ หรือรหัสอ้างอิง ชำระผ่าน PromptPay และพิมพ์ใบเสร็จได้ทันที',
  divisions: [
    {
      department: 'สำนักปลัด',
      scope: 'งานรับเรื่องราวร้องทุกข์ งานธุรการ งานสวัสดิการสังคม และติดต่อราชการทั่วไป',
      phone: '056-261-100',
      extension: 'ต่อ 101–103',
      hours: 'จันทร์–ศุกร์ 08:30–16:30 น.',
    },
    {
      department: 'งานป้องกันและบรรเทาสาธารณภัย',
      scope: 'เหตุด่วนเพลิงไหม้ อุบัติภัย น้ำท่วม ต้นไม้ล้ม กู้ภัยเคลื่อนที่เร็ว',
      phone: '056-261-199',
      extension: 'สายด่วนฉุกเฉิน',
      hours: 'เปิดรับแจ้งเหตุตลอด 24 ชั่วโมง',
    },
    {
      department: 'กองคลัง',
      scope: 'ชำระภาษีที่ดินและสิ่งปลูกสร้าง ภาษีป้าย ค่าธรรมเนียมขยะ และใบเสร็จรับเงิน',
      phone: '056-261-104',
      extension: 'ต่อ 201–204',
      hours: 'จันทร์–ศุกร์ 08:30–16:30 น.',
    },
    {
      department: 'กองช่าง',
      scope: 'ซ่อมถนน ทางเท้า ไฟฟ้าส่องสว่าง ประปาหมู่บ้าน และขออนุญาตก่อสร้าง',
      phone: '056-261-105',
      extension: 'ต่อ 301–302',
      hours: 'จันทร์–ศุกร์ 08:30–16:30 น.',
    },
    {
      department: 'กองสาธารณสุขและสิ่งแวดล้อม',
      scope: 'จัดเก็บขยะมูลฝอย เหตุรำคาญด้านมลพิษ สุขาภิบาล และสิ่งแวดล้อม',
      phone: '056-261-106',
      extension: 'ต่อ 401',
      hours: 'จันทร์–ศุกร์ 08:30–16:30 น.',
    },
    {
      department: 'กองการศึกษา ศาสนา และวัฒนธรรม',
      scope: 'ศูนย์พัฒนาเด็กเล็ก กีฬาชุมชน ประเพณีท้องถิ่น และกิจกรรมเยาวชน',
      phone: '056-261-107',
      extension: 'ต่อ 501',
      hours: 'จันทร์–ศุกร์ 08:30–16:30 น.',
    },
  ],
};

function parseDivisions(raw: unknown): DivisionContactItem[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_CITIZEN_PORTAL_CONFIG.divisions;
  }
  const parsed = raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .slice(0, 15)
    .map((d) => ({
      department: clip(String(d.department ?? 'หน่วยงาน'), 100),
      scope: clip(String(d.scope ?? ''), 300),
      phone: clip(String(d.phone ?? ''), 32),
      extension: clip(String(d.extension ?? ''), 60),
      hours: clip(String(d.hours ?? ''), 120),
    }))
    .filter((d) => d.department.length > 0 && d.phone.length > 0);
  return parsed.length > 0 ? parsed : DEFAULT_CITIZEN_PORTAL_CONFIG.divisions;
}

export function subscribeCitizenPortalConfig(
  onData: (config: CitizenPortalConfig) => void
): () => void {
  return onSnapshot(
    doc(db, 'portal_config', 'citizen'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_CITIZEN_PORTAL_CONFIG);
        return;
      }
      const d = snap.data();
      onData({
        organizationName: String(d.organizationName || DEFAULT_CITIZEN_PORTAL_CONFIG.organizationName),
        locationSubtitle: String(d.locationSubtitle || DEFAULT_CITIZEN_PORTAL_CONFIG.locationSubtitle),
        heroTitle: String(d.heroTitle || DEFAULT_CITIZEN_PORTAL_CONFIG.heroTitle),
        heroSubtitle: String(d.heroSubtitle || DEFAULT_CITIZEN_PORTAL_CONFIG.heroSubtitle),
        heroBadgeText: String(d.heroBadgeText || DEFAULT_CITIZEN_PORTAL_CONFIG.heroBadgeText),
        heroSubCaption: String(d.heroSubCaption || DEFAULT_CITIZEN_PORTAL_CONFIG.heroSubCaption),
        announcementEnabled: Boolean(d.announcementEnabled),
        announcementText: String(d.announcementText ?? ''),
        officeAddress: String(d.officeAddress || DEFAULT_CITIZEN_PORTAL_CONFIG.officeAddress),
        centralPhone: String(d.centralPhone || DEFAULT_CITIZEN_PORTAL_CONFIG.centralPhone),
        emergencyPhone: String(d.emergencyPhone || DEFAULT_CITIZEN_PORTAL_CONFIG.emergencyPhone),
        officialEmail: String(d.officialEmail || DEFAULT_CITIZEN_PORTAL_CONFIG.officialEmail),
        lineId: String(d.lineId || DEFAULT_CITIZEN_PORTAL_CONFIG.lineId),
        officeHours: String(d.officeHours || DEFAULT_CITIZEN_PORTAL_CONFIG.officeHours),
        promptPayAccountName: String(
          d.promptPayAccountName || DEFAULT_CITIZEN_PORTAL_CONFIG.promptPayAccountName
        ),
        promptPayNumber: String(d.promptPayNumber || DEFAULT_CITIZEN_PORTAL_CONFIG.promptPayNumber),
        taxGuideNote: String(d.taxGuideNote ?? DEFAULT_CITIZEN_PORTAL_CONFIG.taxGuideNote),
        divisions: parseDivisions(d.divisions),
        updatedByName: d.updatedByName ? String(d.updatedByName) : undefined,
        updatedAt: d.updatedAt ? toIso(d.updatedAt) : undefined,
      });
    },
    (error) => {
      console.warn('Citizen portal config fallback:', error);
      onData(DEFAULT_CITIZEN_PORTAL_CONFIG);
    }
  );
}

export async function adminSaveCitizenPortalConfig(
  config: Omit<CitizenPortalConfig, 'updatedAt' | 'updatedByName'>,
  actorName: string
): Promise<void> {
  const cleanDivisions = config.divisions
    .map((div) => ({
      department: clip(div.department, 100),
      scope: clip(div.scope, 300),
      phone: clip(div.phone, 32),
      extension: clip(div.extension, 60),
      hours: clip(div.hours, 120),
    }))
    .filter((div) => div.department.length > 0 && div.phone.length > 0)
    .slice(0, 15);

  if (cleanDivisions.length === 0) {
    throw new Error('กรุณาระบุช่องทางติดต่ออย่างน้อย 1 กอง / หน่วยงาน');
  }

  try {
    await setDoc(doc(db, 'portal_config', 'citizen'), {
      organizationName: clip(config.organizationName || DEFAULT_CITIZEN_PORTAL_CONFIG.organizationName, 140),
      locationSubtitle: clip(config.locationSubtitle || DEFAULT_CITIZEN_PORTAL_CONFIG.locationSubtitle, 160),
      heroTitle: clip(config.heroTitle || DEFAULT_CITIZEN_PORTAL_CONFIG.heroTitle, 200),
      heroSubtitle: clip(config.heroSubtitle || DEFAULT_CITIZEN_PORTAL_CONFIG.heroSubtitle, 500),
      heroBadgeText: clip(config.heroBadgeText || DEFAULT_CITIZEN_PORTAL_CONFIG.heroBadgeText, 120),
      heroSubCaption: clip(config.heroSubCaption || DEFAULT_CITIZEN_PORTAL_CONFIG.heroSubCaption, 160),
      announcementEnabled: Boolean(config.announcementEnabled),
      announcementText: clip(config.announcementText, 400),
      officeAddress: clip(config.officeAddress || DEFAULT_CITIZEN_PORTAL_CONFIG.officeAddress, 250),
      centralPhone: clip(config.centralPhone || DEFAULT_CITIZEN_PORTAL_CONFIG.centralPhone, 32),
      emergencyPhone: clip(config.emergencyPhone || DEFAULT_CITIZEN_PORTAL_CONFIG.emergencyPhone, 32),
      officialEmail: clip(config.officialEmail || DEFAULT_CITIZEN_PORTAL_CONFIG.officialEmail, 120),
      lineId: clip(config.lineId || DEFAULT_CITIZEN_PORTAL_CONFIG.lineId, 80),
      officeHours: clip(config.officeHours || DEFAULT_CITIZEN_PORTAL_CONFIG.officeHours, 160),
      promptPayAccountName: clip(
        config.promptPayAccountName || DEFAULT_CITIZEN_PORTAL_CONFIG.promptPayAccountName,
        140
      ),
      promptPayNumber: clip(config.promptPayNumber || DEFAULT_CITIZEN_PORTAL_CONFIG.promptPayNumber, 40),
      taxGuideNote: clip(config.taxGuideNote, 400),
      divisions: cleanDivisions,
      updatedByName: clip(actorName || 'ผู้ดูแลระบบ', 120),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'portal_config/citizen');
  }
}
