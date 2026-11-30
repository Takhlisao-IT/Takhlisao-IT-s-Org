export type DepartmentName =
  | 'สำนักปลัด'
  | 'กองคลัง'
  | 'กองช่าง'
  | 'กองสาธารณสุขและสิ่งแวดล้อม'
  | 'งานป้องกันและบรรเทาสาธารณภัย'
  | 'กองการศึกษา ศาสนา และวัฒนธรรม';

export type StaffRole = 'executive' | 'department_head' | 'officer';

export interface StaffMember {
  id: string;
  employeeCode: string;
  fullName: string;
  position: string;
  department: DepartmentName;
  gmail: string;
  nationalIdMasked?: string;
  role: StaffRole;
  phone: string;
  leaveQuotaAnnual: number;
  leaveUsedAnnual: number;
  leaveQuotaPersonal: number;
  leaveUsedPersonal: number;
  status: 'active' | 'on_leave';
  joinedDate: string;
}

export interface AdminCredentialEntry {
  username: string;
  authEmail: string;
  ownerUid: string;
  displayName: string;
  updatedAt: string;
}

export type ComplaintCategory =
  | 'ไฟฟ้าส่องสว่าง'
  | 'ถนนและทางเท้า'
  | 'สาธารณภัย/น้ำท่วม'
  | 'ขยะและสิ่งแวดล้อม'
  | 'ประปาและแหล่งน้ำ'
  | 'ปัญหาความเดือดร้อนอื่นๆ';

export type ComplaintStatus = 'received' | 'assigned' | 'in_progress' | 'resolved';
export type ComplaintUrgency = 'normal' | 'urgent' | 'emergency';

export interface ComplaintTimelineEntry {
  status: ComplaintStatus;
  label: string;
  note: string;
  actor: string;
  timestamp: string;
}

export interface Complaint {
  id: string;
  trackingCode: string;
  category: ComplaintCategory;
  title: string;
  description: string;
  village: string;
  locationDetail: string;
  reporterName: string;
  reporterPhone: string;
  urgency: ComplaintUrgency;
  status: ComplaintStatus;
  assignedDepartment: DepartmentName;
  assignedOfficer?: string;
  resolutionNote?: string;
  createdAt: string;
  updatedAt: string;
  timeline: ComplaintTimelineEntry[];
}

export type TaxCategory =
  | 'ภาษีที่ดินและสิ่งปลูกสร้าง'
  | 'ภาษีป้าย'
  | 'ค่าธรรมเนียมเก็บขนขยะมูลฝอย'
  | 'ค่าธรรมเนียมใบอนุญาต/อื่นๆ';

export interface TaxRecord {
  id: string;
  referenceNo: string;
  citizenIdMasked: string;
  citizenIdLookup: string;
  taxpayerName: string;
  address: string;
  category: TaxCategory;
  fiscalYear: string;
  amount: number;
  dueDate: string;
  status: 'pending' | 'paid';
  paidAt?: string;
  receiptNo?: string;
  paymentChannel?: string;
}

export type NewsCategory =
  | 'ข่าวประชาสัมพันธ์'
  | 'ประกาศจัดซื้อจัดจ้าง'
  | 'กิจกรรมชุมชน'
  | 'แจ้งเตือนสาธารณภัย';

export interface NewsArticle {
  id: string;
  title: string;
  summary: string;
  content: string;
  category: NewsCategory;
  department: DepartmentName;
  publishedAt: string;
  author: string;
  imageUrl?: string;
  pinned?: boolean;
}

export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done';

export interface InternalTask {
  id: string;
  code: string;
  title: string;
  description: string;
  department: DepartmentName;
  assigneeName: string;
  assigneeGmail: string;
  priority: 'low' | 'medium' | 'high';
  status: TaskStatus;
  progress: number;
  dueDate: string;
  createdAt: string;
  updatedAt: string;
}

export type DocumentType =
  | 'บันทึกข้อความขออนุมัติโครงการ'
  | 'ขออนุมัติจัดซื้อจัดจ้าง'
  | 'หนังสือราชการภายนอก'
  | 'คำสั่งแต่งตั้ง/มอบหมายงาน';

export type ApprovalStatus = 'pending' | 'approved' | 'returned' | 'rejected';

export interface ApprovalDocument {
  id: string;
  docNumber: string;
  title: string;
  docType: DocumentType;
  department: DepartmentName;
  requesterName: string;
  requesterGmail: string;
  budgetAmount?: number;
  summary: string;
  status: ApprovalStatus;
  approverName?: string;
  approverComment?: string;
  createdAt: string;
  decidedAt?: string;
}

export type LeaveType = 'ลาพักผ่อน' | 'ลากิจส่วนตัว' | 'ลาป่วย' | 'ลาไปราชการ';

export interface LeaveRequest {
  id: string;
  staffId: string;
  staffName: string;
  department: DepartmentName;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  approverName?: string;
  createdAt: string;
}

export interface AssetItem {
  id: string;
  assetCode: string;
  name: string;
  category: 'ยานพาหนะและเครื่องจักร' | 'ครุภัณฑ์สำนักงาน' | 'วัสดุสำนักงาน' | 'อุปกรณ์กู้ภัย';
  departmentOwner: DepartmentName;
  totalQuantity: number;
  availableQuantity: number;
  unit: string;
  condition: 'พร้อมใช้งาน' | 'ซ่อมบำรุง' | 'ใกล้หมดคลัง';
  location: string;
  updatedAt: string;
}

export interface AssetTransaction {
  id: string;
  assetId: string;
  assetName: string;
  action: 'เบิกจ่าย' | 'รับคืน' | 'ส่งซ่อม' | 'เพิ่มสต็อก';
  quantity: number;
  officerName: string;
  department: DepartmentName;
  note: string;
  timestamp: string;
}

export interface MeetingRoom {
  id: string;
  name: string;
  floor: string;
  capacity: number;
  equipment: string;
}

export interface MeetingBooking {
  id: string;
  roomId: string;
  roomName: string;
  title: string;
  department: DepartmentName;
  organizerName: string;
  organizerGmail: string;
  date: string;
  startTime: string;
  endTime: string;
  attendeesCount: number;
  agenda: string;
  status: 'confirmed' | 'cancelled';
  createdAt: string;
}

export interface MissionNotification {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'urgent';
  category: 'ร้องเรียน' | 'อนุมัติเอกสาร' | 'ประชุม' | 'จัดเก็บรายได้' | 'ภารกิจด่วน';
  targetDepartment?: DepartmentName | 'ทุกกอง';
  createdAt: string;
  readBy: string[];
}

export interface DivisionContactItem {
  department: string;
  scope: string;
  phone: string;
  extension: string;
  hours: string;
}

export interface CitizenPortalConfig {
  organizationName: string;
  locationSubtitle: string;
  heroTitle: string;
  heroSubtitle: string;
  heroBadgeText: string;
  heroSubCaption: string;
  announcementEnabled: boolean;
  announcementText: string;
  officeAddress: string;
  centralPhone: string;
  emergencyPhone: string;
  officialEmail: string;
  lineId: string;
  officeHours: string;
  promptPayAccountName: string;
  promptPayNumber: string;
  taxGuideNote: string;
  divisions: DivisionContactItem[];
  updatedByName?: string;
  updatedAt?: string;
}

export interface TakhliDatabase {
  staff: StaffMember[];
  complaints: Complaint[];
  taxes: TaxRecord[];
  news: NewsArticle[];
  tasks: InternalTask[];
  documents: ApprovalDocument[];
  leaves: LeaveRequest[];
  assets: AssetItem[];
  assetTransactions: AssetTransaction[];
  meetingRooms: MeetingRoom[];
  meetings: MeetingBooking[];
  notifications: MissionNotification[];
}
