import { useEffect, useMemo, useState } from 'react';
import { Timestamp } from 'firebase/firestore';
import {
  AlertCircle,
  Bell,
  BellRing,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  FileSpreadsheet,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareWarning,
  Newspaper,
  Package,
  Plus,
  Printer,
  Send,
  Smartphone,
  Users,
  X,
} from 'lucide-react';
import { OfficialLogo } from './OfficialLogo';
import { PWAInstallButton } from './PWAInstallButton';
import { formatBaht, formatThaiDate, formatThaiDateTime } from '../lib/api';
import {
  bookMeetingRoom,
  broadcastStaffNotification,
  cancelMeetingBooking,
  createApprovalDoc,
  createAssetRecord,
  createInternalTask,
  decideApprovalDoc,
  decideOnlineLeave,
  markNotificationRead,
  publishPublicNews,
  recordAssetTransaction,
  submitOnlineLeave,
  subscribeCollection,
  subscribePublicTaxes,
  subscribeStaffComplaints,
  updateInternalTask,
  updateStaffComplaint,
} from '../lib/firestoreService';
import { dispatchDevicePushNotification, requestPushPermission } from '../lib/notifications';
import type {
  ApprovalDocument,
  AssetItem,
  AssetTransaction,
  Complaint,
  ComplaintStatus,
  DepartmentName,
  DocumentType,
  InternalTask,
  LeaveRequest,
  LeaveType,
  MeetingBooking,
  MeetingRoom,
  MissionNotification,
  NewsCategory,
  StaffMember,
  StaffRole,
  TaxRecord,
  TaskStatus,
} from '../types';

type StaffModule =
  | 'dashboard'
  | 'complaints'
  | 'tasks'
  | 'documents'
  | 'hr'
  | 'assets'
  | 'meetings'
  | 'alerts_news';

interface StaffWorkspaceProps {
  currentStaff: StaffMember;
  onSwitchToCitizen: () => void;
  onLogout: () => void;
}

const DEPARTMENTS: DepartmentName[] = [
  'สำนักปลัด',
  'กองคลัง',
  'กองช่าง',
  'กองสาธารณสุขและสิ่งแวดล้อม',
  'งานป้องกันและบรรเทาสาธารณภัย',
  'กองการศึกษา ศาสนา และวัฒนธรรม',
];

const COMPLAINT_STATUS_TH: Record<ComplaintStatus, string> = {
  received: 'รับเรื่องแล้ว',
  assigned: 'มอบหมายงานแล้ว',
  in_progress: 'กำลังดำเนินการ',
  resolved: 'เสร็จสิ้น',
};

const TASK_STATUS_TH: Record<TaskStatus, string> = {
  todo: 'รอดำเนินการ',
  in_progress: 'กำลังปฏิบัติงาน',
  review: 'รอตรวจรับ',
  done: 'แล้วเสร็จ',
};

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string' && val.length > 0) return val;
  return new Date().toISOString();
}

export function StaffWorkspace({
  currentStaff,
  onSwitchToCitizen,
  onLogout,
}: StaffWorkspaceProps) {
  const [activeModule, setActiveModule] = useState<StaffModule>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Live Firestore Collections
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [taxes, setTaxes] = useState<TaxRecord[]>([]);
  const [tasks, setTasks] = useState<InternalTask[]>([]);
  const [documents, setDocuments] = useState<ApprovalDocument[]>([]);
  const [staffDirectory, setStaffDirectory] = useState<StaffMember[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [assetTransactions, setAssetTransactions] = useState<AssetTransaction[]>([]);
  const [meetingRooms, setMeetingRooms] = useState<MeetingRoom[]>([]);
  const [meetings, setMeetings] = useState<MeetingBooking[]>([]);
  const [notifications, setNotifications] = useState<MissionNotification[]>([]);

  // Complaint management state
  const [cmpFilterStatus, setCmpFilterStatus] = useState<'all' | ComplaintStatus>('all');
  const [cmpFilterDept, setCmpFilterDept] = useState<'all' | DepartmentName>('all');
  const [selectedCmpId, setSelectedCmpId] = useState<string | null>(null);
  const [editCmpStatus, setEditCmpStatus] = useState<ComplaintStatus>('in_progress');
  const [editCmpDept, setEditCmpDept] = useState<DepartmentName>('กองช่าง');
  const [editCmpOfficer, setEditCmpOfficer] = useState('');
  const [editCmpNote, setEditCmpNote] = useState('');

  // Tasks & Auto Report state
  const [showNewTask, setShowNewTask] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskDept, setNewTaskDept] = useState<DepartmentName>(currentStaff.department);
  const [newTaskDue, setNewTaskDue] = useState('2026-12-05');
  const [newTaskPriority, setNewTaskPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [showAutoReport, setShowAutoReport] = useState(false);

  // Documents state
  const [showNewDoc, setShowNewDoc] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState<DocumentType>('บันทึกข้อความขออนุมัติโครงการ');
  const [docBudget, setDocBudget] = useState('');
  const [docSummary, setDocSummary] = useState('');
  const [decidingDoc, setDecidingDoc] = useState<ApprovalDocument | null>(null);
  const [decisionComment, setDecisionComment] = useState('');

  // Leave state
  const [showNewLeave, setShowNewLeave] = useState(false);
  const [lvType, setLvType] = useState<LeaveType>('ลาพักผ่อน');
  const [lvStart, setLvStart] = useState('2026-12-04');
  const [lvEnd, setLvEnd] = useState('2026-12-05');
  const [lvDays, setLvDays] = useState('2');
  const [lvReason, setLvReason] = useState('');

  // Assets state
  const [showNewAsset, setShowNewAsset] = useState(false);
  const [astName, setAstName] = useState('');
  const [astCategory, setAstCategory] = useState<AssetItem['category']>('วัสดุสำนักงาน');
  const [astQty, setAstQty] = useState('10');
  const [astUnit, setAstUnit] = useState('ชิ้น');
  const [astLocation, setAstLocation] = useState('คลังพัสดุกลาง อบต.ตาคลี');
  const [txAsset, setTxAsset] = useState<AssetItem | null>(null);
  const [txAction, setTxAction] = useState<AssetTransaction['action']>('เบิกจ่าย');
  const [txQty, setTxQty] = useState('1');
  const [txNote, setTxNote] = useState('');

  // Meetings state
  const [mtgRoomId, setMtgRoomId] = useState('');
  const [mtgTitle, setMtgTitle] = useState('');
  const [mtgDate, setMtgDate] = useState('2026-11-30');
  const [mtgStart, setMtgStart] = useState('10:00');
  const [mtgEnd, setMtgEnd] = useState('12:00');
  const [mtgAttendees, setMtgAttendees] = useState('15');
  const [mtgAgenda, setMtgAgenda] = useState('');

  // Notifications & News state
  const [alertTitle, setAlertTitle] = useState('');
  const [alertMessage, setAlertMessage] = useState('');
  const [alertSeverity, setAlertSeverity] = useState<'info' | 'warning' | 'urgent'>('urgent');
  const [alertDept, setAlertDept] = useState<DepartmentName | 'ทุกกอง'>('ทุกกอง');
  const [pushStatus, setPushStatus] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const [newsTitle, setNewsTitle] = useState('');
  const [newsCategory, setNewsCategory] = useState<NewsCategory>('ข่าวประชาสัมพันธ์');
  const [newsSummary, setNewsSummary] = useState('');
  const [newsContent, setNewsContent] = useState('');

  useEffect(() => {
    const unsubs = [
      subscribeStaffComplaints(setComplaints),
      subscribePublicTaxes(setTaxes),
      subscribeCollection<InternalTask>(
        'tasks',
        'createdAt',
        (id, d) => ({
          id,
          code: String(d.code ?? ''),
          title: String(d.title ?? ''),
          description: String(d.description ?? ''),
          department: (d.department as DepartmentName) ?? 'สำนักปลัด',
          assigneeName: String(d.assigneeName ?? ''),
          assigneeGmail: '',
          priority: (d.priority as InternalTask['priority']) ?? 'medium',
          status: (d.status as TaskStatus) ?? 'todo',
          progress: Number(d.progress ?? 0),
          dueDate: String(d.dueDate ?? ''),
          createdAt: toIso(d.createdAt),
          updatedAt: toIso(d.updatedAt),
        }),
        setTasks
      ),
      subscribeCollection<ApprovalDocument>(
        'documents',
        'createdAt',
        (id, d) => ({
          id,
          docNumber: String(d.docNumber ?? ''),
          title: String(d.title ?? ''),
          docType: (d.docType as DocumentType) ?? 'บันทึกข้อความขออนุมัติโครงการ',
          department: (d.department as DepartmentName) ?? 'สำนักปลัด',
          requesterName: String(d.requesterName ?? ''),
          requesterGmail: '',
          budgetAmount: typeof d.budgetAmount === 'number' ? d.budgetAmount : undefined,
          summary: String(d.summary ?? ''),
          status: (d.status as ApprovalDocument['status']) ?? 'pending',
          approverName: d.approverName ? String(d.approverName) : undefined,
          approverComment: d.approverComment ? String(d.approverComment) : undefined,
          createdAt: toIso(d.createdAt),
          decidedAt: d.updatedAt ? toIso(d.updatedAt) : undefined,
        }),
        setDocuments
      ),
      subscribeCollection<StaffMember>(
        'staff_public',
        null,
        (id, d) => ({
          id,
          employeeCode: String(d.employeeCode ?? ''),
          fullName: String(d.fullName ?? ''),
          position: String(d.position ?? ''),
          department: (d.department as DepartmentName) ?? 'สำนักปลัด',
          gmail: id === currentStaff.id ? currentStaff.gmail : 'verified@gmail.com',
          role: (d.role as StaffRole) ?? 'officer',
          phone: '',
          leaveQuotaAnnual: Number(d.leaveQuotaAnnual ?? 15),
          leaveUsedAnnual: Number(d.leaveUsedAnnual ?? 0),
          leaveQuotaPersonal: Number(d.leaveQuotaPersonal ?? 10),
          leaveUsedPersonal: Number(d.leaveUsedPersonal ?? 0),
          status: (d.status as StaffMember['status']) ?? 'active',
          joinedDate: String(d.joinedDate ?? ''),
        }),
        setStaffDirectory
      ),
      subscribeCollection<LeaveRequest>(
        'leaves',
        'createdAt',
        (id, d) => ({
          id,
          staffId: String(d.staffUid ?? ''),
          staffName: String(d.staffName ?? ''),
          department: (d.department as DepartmentName) ?? 'สำนักปลัด',
          leaveType: (d.leaveType as LeaveType) ?? 'ลาพักผ่อน',
          startDate: String(d.startDate ?? ''),
          endDate: String(d.endDate ?? ''),
          days: Number(d.days ?? 1),
          reason: String(d.reason ?? ''),
          status: (d.status as LeaveRequest['status']) ?? 'pending',
          approverName: d.approverName ? String(d.approverName) : undefined,
          createdAt: toIso(d.createdAt),
        }),
        setLeaves
      ),
      subscribeCollection<AssetItem>(
        'assets',
        'createdAt',
        (id, d) => ({
          id,
          assetCode: String(d.assetCode ?? ''),
          name: String(d.name ?? ''),
          category: (d.category as AssetItem['category']) ?? 'วัสดุสำนักงาน',
          departmentOwner: (d.departmentOwner as DepartmentName) ?? 'สำนักปลัด',
          totalQuantity: Number(d.totalQuantity ?? 0),
          availableQuantity: Number(d.availableQuantity ?? 0),
          unit: String(d.unit ?? 'ชิ้น'),
          condition: (d.condition as AssetItem['condition']) ?? 'พร้อมใช้งาน',
          location: String(d.location ?? ''),
          updatedAt: toIso(d.updatedAt),
        }),
        setAssets
      ),
      subscribeCollection<AssetTransaction>(
        'asset_transactions',
        'createdAt',
        (id, d) => ({
          id,
          assetId: String(d.assetId ?? ''),
          assetName: String(d.assetName ?? ''),
          action: (d.action as AssetTransaction['action']) ?? 'เบิกจ่าย',
          quantity: Number(d.quantity ?? 1),
          officerName: String(d.officerName ?? ''),
          department: (d.department as DepartmentName) ?? 'สำนักปลัด',
          note: String(d.note ?? ''),
          timestamp: toIso(d.createdAt),
        }),
        setAssetTransactions
      ),
      subscribeCollection<MeetingRoom>(
        'meeting_rooms',
        null,
        (id, d) => ({
          id,
          name: String(d.name ?? ''),
          floor: String(d.floor ?? ''),
          capacity: Number(d.capacity ?? 10),
          equipment: String(d.equipment ?? ''),
        }),
        (rooms) => {
          setMeetingRooms(rooms);
          if (rooms.length > 0 && !mtgRoomId) {
            setMtgRoomId(rooms[0].id);
          }
        }
      ),
      subscribeCollection<MeetingBooking>(
        'meetings',
        'createdAt',
        (id, d) => ({
          id,
          roomId: String(d.roomId ?? ''),
          roomName: String(d.roomName ?? ''),
          title: String(d.title ?? ''),
          department: (d.department as DepartmentName) ?? 'สำนักปลัด',
          organizerName: String(d.organizerName ?? ''),
          organizerGmail: '',
          date: String(d.date ?? ''),
          startTime: String(d.startTime ?? ''),
          endTime: String(d.endTime ?? ''),
          attendeesCount: Number(d.attendeesCount ?? 10),
          agenda: String(d.agenda ?? ''),
          status: (d.status as MeetingBooking['status']) ?? 'confirmed',
          createdAt: toIso(d.createdAt),
        }),
        setMeetings
      ),
      subscribeCollection<MissionNotification>(
        'notifications',
        'createdAt',
        (id, d) => ({
          id,
          title: String(d.title ?? ''),
          message: String(d.message ?? ''),
          severity: (d.severity as MissionNotification['severity']) ?? 'info',
          category: (d.category as MissionNotification['category']) ?? 'ภารกิจด่วน',
          targetDepartment: (d.targetDepartment as MissionNotification['targetDepartment']) ?? 'ทุกกอง',
          createdAt: toIso(d.createdAt),
          readBy: Array.isArray(d.readBy) ? (d.readBy as string[]) : [],
        }),
        setNotifications
      ),
    ];

    return () => {
      for (const unsub of unsubs) unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentStaff.id]);

  function notifyFeedback(type: 'ok' | 'err', text: string) {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 5000);
  }

  const filteredComplaints = useMemo(() => {
    return complaints.filter((c) => {
      const matchSt = cmpFilterStatus === 'all' || c.status === cmpFilterStatus;
      const matchDept = cmpFilterDept === 'all' || c.assignedDepartment === cmpFilterDept;
      return matchSt && matchDept;
    });
  }, [complaints, cmpFilterStatus, cmpFilterDept]);

  const selectedCmp = useMemo(() => {
    if (selectedCmpId) {
      const found = complaints.find((c) => c.id === selectedCmpId);
      if (found) return found;
    }
    return filteredComplaints[0] ?? null;
  }, [complaints, filteredComplaints, selectedCmpId]);

  function selectComplaintForEdit(c: Complaint) {
    setSelectedCmpId(c.id);
    setEditCmpStatus(c.status);
    setEditCmpDept(c.assignedDepartment);
    setEditCmpOfficer(c.assignedOfficer ?? '');
    setEditCmpNote(c.resolutionNote ?? '');
  }

  async function handleUpdateComplaint(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCmp) return;
    try {
      await updateStaffComplaint(
        selectedCmp,
        {
          status: editCmpStatus,
          assignedDepartment: editCmpDept,
          assignedOfficer: editCmpOfficer,
          resolutionNote: editCmpNote,
        },
        currentStaff.fullName
      );
      notifyFeedback('ok', `อัปเดตเรื่อง ${selectedCmp.trackingCode} บน Firestore เรียบร้อยแล้ว`);
    } catch (err) {
      notifyFeedback('err', err instanceof Error ? err.message : 'อัปเดตไม่สำเร็จ');
    }
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    try {
      await createInternalTask({
        title: newTaskTitle,
        description: newTaskDesc,
        department: newTaskDept,
        dueDate: newTaskDue,
        priority: newTaskPriority,
        actor: currentStaff,
        existingCount: tasks.length,
      });
      setShowNewTask(false);
      setNewTaskTitle('');
      setNewTaskDesc('');
      notifyFeedback('ok', 'เพิ่มภารกิจภายในองค์กรเรียบร้อยแล้ว');
    } catch (err) {
      notifyFeedback('err', err instanceof Error ? err.message : 'สร้างงานไม่สำเร็จ');
    }
  }

  async function handleCreateDoc(e: React.FormEvent) {
    e.preventDefault();
    try {
      await createApprovalDoc({
        title: docTitle,
        docType,
        budgetAmount: docBudget ? Number(docBudget) : undefined,
        summary: docSummary,
        actor: currentStaff,
        existingCount: documents.length,
      });
      setShowNewDoc(false);
      setDocTitle('');
      setDocBudget('');
      setDocSummary('');
      notifyFeedback('ok', 'ส่งเอกสารเข้าสู่ระบบขออนุมัติออนไลน์แล้ว');
    } catch (err) {
      notifyFeedback('err', err instanceof Error ? err.message : 'ส่งเอกสารไม่สำเร็จ');
    }
  }

  async function handleDecideDoc(docItem: ApprovalDocument, status: 'approved' | 'returned' | 'rejected') {
    try {
      await decideApprovalDoc(docItem, status, decisionComment, currentStaff);
      setDecidingDoc(null);
      setDecisionComment('');
      notifyFeedback('ok', `บันทึกผลการพิจารณาเอกสาร ${docItem.docNumber} เรียบร้อยแล้ว`);
    } catch (err) {
      notifyFeedback('err', err instanceof Error ? err.message : 'ดำเนินการไม่สำเร็จ');
    }
  }

  async function handleSubmitLeave(e: React.FormEvent) {
    e.preventDefault();
    try {
      await submitOnlineLeave({
        leaveType: lvType,
        startDate: lvStart,
        endDate: lvEnd,
        days: Number(lvDays),
        reason: lvReason,
        actor: currentStaff,
      });
      setShowNewLeave(false);
      setLvReason('');
      notifyFeedback('ok', 'ยื่นใบลาออนไลน์เรียบร้อยแล้ว');
    } catch (err) {
      notifyFeedback('err', err instanceof Error ? err.message : 'ยื่นใบลาไม่สำเร็จ');
    }
  }

  async function handleDecideLeave(leave: LeaveRequest, status: 'approved' | 'rejected') {
    try {
      await decideOnlineLeave(leave, status, currentStaff, staffDirectory);
      notifyFeedback('ok', status === 'approved' ? 'อนุมัติใบลาและตัดยอดวันลาแล้ว' : 'ปฏิเสธใบลาแล้ว');
    } catch (err) {
      notifyFeedback('err', err instanceof Error ? err.message : 'ดำเนินการไม่สำเร็จ');
    }
  }

  async function handleAddAsset(e: React.FormEvent) {
    e.preventDefault();
    try {
      await createAssetRecord({
        name: astName,
        category: astCategory,
        totalQuantity: Number(astQty),
        unit: astUnit,
        location: astLocation,
        actor: currentStaff,
        existingCount: assets.length,
      });
      setShowNewAsset(false);
      setAstName('');
      notifyFeedback('ok', 'เพิ่มรายการทรัพย์สิน/วัสดุเข้าคลังแล้ว');
    } catch (err) {
      notifyFeedback('err', err instanceof Error ? err.message : 'เพิ่มรายการไม่สำเร็จ');
    }
  }

  async function handleAssetTx(e: React.FormEvent) {
    e.preventDefault();
    if (!txAsset) return;
    try {
      await recordAssetTransaction(txAsset, txAction, Number(txQty), txNote, currentStaff);
      setTxAsset(null);
      setTxNote('');
      notifyFeedback('ok', 'บันทึกการเบิกจ่าย/รับคืนคลังทรัพย์สินเรียบร้อยแล้ว');
    } catch (err) {
      notifyFeedback('err', err instanceof Error ? err.message : 'บันทึกรายการคลังไม่สำเร็จ');
    }
  }

  async function handleBookMeeting(e: React.FormEvent) {
    e.preventDefault();
    const room = meetingRooms.find((r) => r.id === mtgRoomId) ?? meetingRooms[0];
    if (!room) {
      notifyFeedback('err', 'ไม่พบข้อมูลห้องประชุม');
      return;
    }
    try {
      await bookMeetingRoom({
        room,
        title: mtgTitle,
        date: mtgDate,
        startTime: mtgStart,
        endTime: mtgEnd,
        attendeesCount: Number(mtgAttendees),
        agenda: mtgAgenda,
        actor: currentStaff,
        existingBookings: meetings,
      });
      setMtgTitle('');
      setMtgAgenda('');
      notifyFeedback('ok', 'จองห้องประชุมและแจ้งเตือนผู้เกี่ยวข้องเรียบร้อยแล้ว');
    } catch (err) {
      notifyFeedback('err', err instanceof Error ? err.message : 'ไม่สามารถจองห้องประชุมได้');
    }
  }

  async function handleBroadcastAlert(e: React.FormEvent) {
    e.preventDefault();
    try {
      await broadcastStaffNotification({
        title: alertTitle,
        message: alertMessage,
        severity: alertSeverity,
        targetDepartment: alertDept,
        actor: currentStaff,
      });
      await dispatchDevicePushNotification(alertTitle, alertMessage);
      setAlertTitle('');
      setAlertMessage('');
      notifyFeedback('ok', 'ส่งแจ้งเตือนภารกิจแบบเรียลไทม์ไปยังทุกอุปกรณ์แล้ว');
    } catch (err) {
      notifyFeedback('err', err instanceof Error ? err.message : 'ส่งแจ้งเตือนไม่สำเร็จ');
    }
  }

  async function handlePublishNews(e: React.FormEvent) {
    e.preventDefault();
    try {
      await publishPublicNews({
        title: newsTitle,
        category: newsCategory,
        summary: newsSummary,
        content: newsContent,
        actor: currentStaff,
      });
      setNewsTitle('');
      setNewsSummary('');
      setNewsContent('');
      notifyFeedback('ok', 'เผยแพร่ข่าวสารสู่หน้าเว็บไซต์ประชาชนเรียบร้อยแล้ว');
    } catch (err) {
      notifyFeedback('err', err instanceof Error ? err.message : 'เผยแพร่ข่าวไม่สำเร็จ');
    }
  }

  async function handleEnablePush() {
    const res = await requestPushPermission();
    setPushStatus(res);
    if (res === 'granted') {
      await dispatchDevicePushNotification(
        'เปิดใช้งานการแจ้งเตือน อบต.ตาคลี สำเร็จ',
        'ระบบจะส่งแจ้งเตือนภารกิจสำคัญและเหตุสาธารณภัยเร่งด่วนไปยังอุปกรณ์นี้ทันที'
      );
    }
  }

  // Computed Analytics
  const analytics = useMemo(() => {
    const totalCmp = complaints.length;
    const resolvedCmp = complaints.filter((c) => c.status === 'resolved').length;
    const resolveRate = totalCmp ? Math.round((resolvedCmp / totalCmp) * 100) : 0;
    const paidTaxAmount = taxes.filter((t) => t.status === 'paid').reduce((sum, t) => sum + t.amount, 0);
    const pendingTaxAmount = taxes.filter((t) => t.status === 'pending').reduce((sum, t) => sum + t.amount, 0);
    const avgTaskProgress = tasks.length
      ? Math.round(tasks.reduce((sum, t) => sum + t.progress, 0) / tasks.length)
      : 0;
    const pendingDocs = documents.filter((d) => d.status === 'pending').length;
    const pendingLeaves = leaves.filter((l) => l.status === 'pending').length;
    const unreadAlerts = notifications.filter((n) => !n.readBy.includes(currentStaff.id)).length;

    const deptBreakdown = DEPARTMENTS.map((dept) => {
      const deptComplaints = complaints.filter((c) => c.assignedDepartment === dept);
      const deptResolved = deptComplaints.filter((c) => c.status === 'resolved').length;
      const deptTasks = tasks.filter((t) => t.department === dept);
      const deptTaskAvg = deptTasks.length
        ? Math.round(deptTasks.reduce((s, t) => s + t.progress, 0) / deptTasks.length)
        : 100;
      return {
        dept,
        complaintsCount: deptComplaints.length,
        resolvedCount: deptResolved,
        tasksCount: deptTasks.length,
        taskProgress: deptTaskAvg,
      };
    });

    return {
      totalCmp,
      resolvedCmp,
      resolveRate,
      paidTaxAmount,
      pendingTaxAmount,
      avgTaskProgress,
      pendingDocs,
      pendingLeaves,
      unreadAlerts,
      deptBreakdown,
    };
  }, [complaints, taxes, tasks, documents, leaves, notifications, currentStaff.id]);

  const NAV_ITEMS: { id: StaffModule; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }[] = [
    { id: 'dashboard', label: 'Executive Dashboard', icon: LayoutDashboard },
    {
      id: 'complaints',
      label: 'จัดการคำร้องเรียน',
      icon: MessageSquareWarning,
      badge: complaints.filter((c) => c.status !== 'resolved').length,
    },
    { id: 'tasks', label: 'ติดตามงาน & รายงาน', icon: ClipboardCheck },
    {
      id: 'documents',
      label: 'เอกสาร & อนุมัติออนไลน์',
      icon: FileCheck2,
      badge: analytics.pendingDocs,
    },
    {
      id: 'hr',
      label: 'เจ้าหน้าที่ & การลาออนไลน์',
      icon: Users,
      badge: analytics.pendingLeaves,
    },
    { id: 'assets', label: 'คลังทรัพย์สินและวัสดุ', icon: Package },
    { id: 'meetings', label: 'จัดการประชุม & จองห้อง', icon: Calendar },
    {
      id: 'alerts_news',
      label: 'แจ้งเตือนเรียลไทม์ & ข่าว',
      icon: BellRing,
      badge: analytics.unreadAlerts,
    },
  ];

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeModule)?.label ?? '';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-66 bg-[#0F294A] text-white shrink-0 border-r border-[#091B33] no-print">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-white/10">
          <OfficialLogo size="sm" />
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-tight truncate">อบต.ตาคลี</div>
            <div className="text-[11px] text-[#D8B44B] truncate">ศูนย์งานเจ้าหน้าที่รวมศูนย์</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveModule(item.id)}
                className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active ? 'bg-white text-[#0F294A]' : 'text-slate-200 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#0F294A]' : 'text-[#D8B44B]'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`text-xs font-mono tabular-nums px-1.5 py-0.5 rounded ${
                      active ? 'bg-[#0F294A] text-white' : 'bg-[#C59B27] text-[#091B33] font-semibold'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3">
          <PWAInstallButton variant="dark" />
          <div className="bg-white/5 rounded-xl p-3">
            <div className="text-xs font-semibold text-white truncate">{currentStaff.fullName}</div>
            <div className="text-[11px] text-slate-300 truncate mt-0.5">{currentStaff.position}</div>
            <div className="text-[11px] font-mono text-[#D8B44B] truncate mt-1">{currentStaff.gmail}</div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onSwitchToCitizen}
              className="flex-1 flex items-center justify-center gap-1.5 py-2 px-2.5 text-xs font-medium bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>หน้าประชาชน</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium bg-red-500/20 hover:bg-red-500/30 text-red-100 rounded-lg transition-colors cursor-pointer"
              title="ออกจากระบบ"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] bg-[#0F294A] text-white flex flex-col z-10">
            <div className="h-16 px-4 flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <OfficialLogo size="sm" />
                <span className="text-sm font-bold">อบต.ตาคลี</span>
              </div>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-2 text-slate-300">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeModule === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveModule(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium ${
                      active ? 'bg-white text-[#0F294A]' : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="text-xs font-mono tabular-nums">{item.badge}</span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-white/10 space-y-2">
              <PWAInstallButton variant="dark" />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onSwitchToCitizen}
                  className="flex-1 py-2 text-xs font-medium bg-white/10 rounded-lg"
                >
                  หน้าประชาชน
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="py-2 px-3 text-xs font-medium bg-red-500/20 rounded-lg"
                >
                  ออก
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-20 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 text-slate-700 hover:bg-slate-100 rounded-lg"
              aria-label="เปิดเมนู"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 flex items-center gap-2 truncate">
              <span className="hidden sm:inline">ศูนย์งานเจ้าหน้าที่ อบต.ตาคลี</span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold text-[#0F294A] truncate">{activeNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActiveModule('alerts_news')}
              className="relative inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:text-[#0F294A] border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <Bell className="w-4 h-4 text-[#0F294A]" />
              <span className="hidden sm:inline">แจ้งเตือน</span>
              {analytics.unreadAlerts > 0 && (
                <span className="px-1.5 py-0.5 text-[11px] font-mono font-semibold bg-[#0F294A] text-white rounded tabular-nums">
                  {analytics.unreadAlerts}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={onSwitchToCitizen}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F294A] border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>สลับไปหน้าประชาชน</span>
            </button>
          </div>
        </header>

        {feedback && (
          <div className="mx-4 sm:mx-8 mt-4 no-print">
            <div
              className={`px-4 py-3 rounded-xl border text-sm font-medium flex items-center justify-between ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              <span>{feedback.text}</span>
              <button type="button" onClick={() => setFeedback(null)} className="p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto space-y-6">
          {/* MODULE 1: EXECUTIVE DASHBOARD */}
          {activeModule === 'dashboard' && (
            <div className="space-y-6">
              <div className="bg-[#0F294A] text-white rounded-2xl p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-[#091B33]">
                <div className="flex items-center gap-4">
                  <OfficialLogo size="lg" />
                  <div>
                    <div className="text-xs text-[#D8B44B] font-medium">
                      Executive Information Dashboard · องค์การบริหารส่วนตำบลตาคลี
                    </div>
                    <h1 className="text-xl sm:text-2xl font-bold mt-1">
                      ภาพรวมการบริหารราชการและบริการประชาชนแบบรวมศูนย์
                    </h1>
                    <p className="text-xs text-slate-300 mt-1">
                      ผู้ใช้งานปัจจุบัน: {currentStaff.fullName} ({currentStaff.position})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModule('tasks');
                    setShowAutoReport(true);
                  }}
                  className="px-4 py-2.5 bg-[#C59B27] hover:bg-[#D8B44B] text-[#091B33] text-sm font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  ดูรายงานสรุปอัตโนมัติ
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">อัตราการแก้ไขเรื่องร้องเรียน</div>
                  <div className="mt-2 text-2xl font-bold text-[#0F294A] tabular-nums">
                    {analytics.resolveRate}% ({analytics.resolvedCmp}/{analytics.totalCmp})
                  </div>
                  <div className="mt-1 text-xs text-slate-500">เชื่อมต่อ Cloud Firestore</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">รายรับภาษีออนไลน์ที่จัดเก็บแล้ว</div>
                  <div className="mt-2 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
                    {formatBaht(analytics.paidTaxAmount)} ฿
                  </div>
                  <div className="mt-1 text-xs text-slate-500 tabular-nums">
                    รอจัดเก็บอีก {formatBaht(analytics.pendingTaxAmount)} ฿
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">ความคืบหน้าภารกิจภายในเฉลี่ย</div>
                  <div className="mt-2 text-2xl font-bold text-[#0F294A] tabular-nums">
                    {analytics.avgTaskProgress}%
                  </div>
                  <div className="mt-1 text-xs text-slate-500 tabular-nums">
                    จากภารกิจทั้งหมด {tasks.length} โครงการ/งาน
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">เรื่องรออนุมัติ (เอกสาร & การลา)</div>
                  <div className="mt-2 text-2xl font-bold text-[#9E7B16] tabular-nums">
                    {analytics.pendingDocs + analytics.pendingLeaves} รายการ
                  </div>
                  <div className="mt-1 text-xs text-slate-500 tabular-nums">
                    เอกสาร {analytics.pendingDocs} · ใบลา {analytics.pendingLeaves}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6">
                  <h2 className="text-base font-bold text-[#0F294A]">
                    ประสิทธิภาพการดำเนินงานแยกตามส่วนราชการ
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    เปรียบเทียบภาระงานร้องเรียนและความคืบหน้าภารกิจของแต่ละกอง
                  </p>

                  <div className="mt-5 space-y-4">
                    {analytics.deptBreakdown.map((row) => (
                      <div key={row.dept} className="space-y-1.5 pb-3 border-b border-slate-100 last:border-0">
                        <div className="flex items-center justify-between text-sm">
                          <span className="font-semibold text-slate-800">{row.dept}</span>
                          <span className="text-xs text-slate-600 tabular-nums">
                            ร้องเรียนปิดแล้ว {row.resolvedCount}/{row.complaintsCount} · งานภายใน {row.taskProgress}%
                          </span>
                        </div>
                        <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#0F294A] rounded-full transition-all"
                            style={{ width: `${Math.max(8, row.taskProgress)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-bold text-[#0F294A]">เรื่องเร่งด่วนและรออนุมัติ</h2>
                      <button
                        type="button"
                        onClick={() => setActiveModule('documents')}
                        className="text-xs font-semibold text-[#0F294A] hover:underline cursor-pointer"
                      >
                        ไปหน้าอนุมัติทั้งหมด
                      </button>
                    </div>

                    <div className="mt-4 space-y-3">
                      {documents
                        .filter((d) => d.status === 'pending')
                        .slice(0, 3)
                        .map((docItem) => (
                          <div
                            key={docItem.id}
                            className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2"
                          >
                            <div className="flex items-center justify-between text-xs text-slate-500">
                              <span className="font-mono font-semibold text-[#0F294A]">{docItem.docNumber}</span>
                              <span>{docItem.department}</span>
                            </div>
                            <div className="text-sm font-semibold text-slate-900 line-clamp-1">{docItem.title}</div>
                            <div className="flex items-center justify-between pt-1">
                              <span className="text-xs font-mono text-slate-600 tabular-nums">
                                {docItem.budgetAmount ? `${formatBaht(docItem.budgetAmount)} บาท` : docItem.docType}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveModule('documents');
                                  setDecidingDoc(docItem);
                                }}
                                className="px-3 py-1 bg-[#0F294A] text-white text-xs font-semibold rounded-lg cursor-pointer"
                              >
                                พิจารณาอนุมัติ
                              </button>
                            </div>
                          </div>
                        ))}

                      {complaints
                        .filter((c) => c.status !== 'resolved')
                        .slice(0, 2)
                        .map((c) => (
                          <div
                            key={c.id}
                            className="p-3.5 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-xs text-slate-500 font-mono">
                                {c.trackingCode} · {c.assignedDepartment}
                              </div>
                              <div className="text-sm font-semibold text-slate-900 truncate mt-0.5">{c.title}</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveModule('complaints');
                                selectComplaintForEdit(c);
                              }}
                              className="px-3 py-1.5 border border-slate-300 text-xs font-semibold text-[#0F294A] rounded-lg hover:bg-slate-50 shrink-0 cursor-pointer"
                            >
                              จัดการ
                            </button>
                          </div>
                        ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* MODULE 2: CENTRALIZED COMPLAINT MANAGEMENT */}
          {activeModule === 'complaints' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-[#0F294A]">
                    ศูนย์บริหารจัดการคำร้องเรียนและข้อมูลประชาชนแบบรวมศูนย์
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    รับเรื่องจากประชาชนโดยตรง มอบหมายกองรับผิดชอบ และอัปเดตผลแบบเรียลไทม์
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={cmpFilterStatus}
                    onChange={(e) => setCmpFilterStatus(e.target.value as 'all' | ComplaintStatus)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="all">ทุกสถานะ</option>
                    <option value="received">รับเรื่องแล้ว</option>
                    <option value="assigned">มอบหมายงานแล้ว</option>
                    <option value="in_progress">กำลังดำเนินการ</option>
                    <option value="resolved">เสร็จสิ้น</option>
                  </select>
                  <select
                    value={cmpFilterDept}
                    onChange={(e) => setCmpFilterDept(e.target.value as 'all' | DepartmentName)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="all">ทุกหน่วยงาน</option>
                    {DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="divide-y divide-slate-200 max-h-[620px] overflow-y-auto">
                    {filteredComplaints.map((c) => {
                      const active = selectedCmp?.id === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => selectComplaintForEdit(c)}
                          className={`w-full text-left p-4 transition-colors cursor-pointer ${
                            active ? 'bg-[#0F294A]/5' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs text-slate-500">
                            <span className="font-mono font-bold text-[#0F294A] tabular-nums">
                              {c.trackingCode} · {c.category}
                            </span>
                            <span className="font-semibold text-slate-700">{COMPLAINT_STATUS_TH[c.status]}</span>
                          </div>
                          <div className="mt-1.5 text-sm font-semibold text-slate-900">{c.title}</div>
                          <div className="mt-1.5 text-xs text-slate-600 flex flex-wrap items-center gap-2">
                            <span>
                              ผู้แจ้ง: {c.reporterName} ({c.reporterPhone})
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{c.village}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6">
                  {selectedCmp ? (
                    <form onSubmit={handleUpdateComplaint} className="space-y-4">
                      <div className="pb-4 border-b border-slate-200">
                        <div className="text-xs font-mono font-bold text-[#0F294A] tabular-nums">
                          {selectedCmp.trackingCode}
                        </div>
                        <h3 className="text-base font-bold text-slate-900 mt-1">{selectedCmp.title}</h3>
                        <p className="text-xs text-slate-600 mt-1.5">{selectedCmp.description}</p>
                        <div className="mt-3 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
                          <div>
                            ผู้แจ้ง: {selectedCmp.reporterName} · โทร {selectedCmp.reporterPhone}
                          </div>
                          <div>
                            สถานที่: {selectedCmp.village} ({selectedCmp.locationDetail})
                          </div>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          สถานะการดำเนินการ
                        </label>
                        <select
                          value={editCmpStatus}
                          onChange={(e) => setEditCmpStatus(e.target.value as ComplaintStatus)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="received">1. รับเรื่องแล้ว</option>
                          <option value="assigned">2. มอบหมายหน่วยงาน</option>
                          <option value="in_progress">3. กำลังลงพื้นที่แก้ไข</option>
                          <option value="resolved">4. ดำเนินการเสร็จสิ้น</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          กอง/ฝ่ายที่รับผิดชอบ
                        </label>
                        <select
                          value={editCmpDept}
                          onChange={(e) => setEditCmpDept(e.target.value as DepartmentName)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                        >
                          {DEPARTMENTS.map((d) => (
                            <option key={d} value={d}>
                              {d}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          เจ้าหน้าที่ผู้รับผิดชอบลงพื้นที่
                        </label>
                        <input
                          type="text"
                          value={editCmpOfficer}
                          onChange={(e) => setEditCmpOfficer(e.target.value)}
                          placeholder="ระบุชื่อเจ้าหน้าที่ผู้ปฏิบัติงาน"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          บันทึกผลการดำเนินงาน (แสดงผลบนหน้าติดตามสถานะประชาชน)
                        </label>
                        <textarea
                          rows={3}
                          value={editCmpNote}
                          onChange={(e) => setEditCmpNote(e.target.value)}
                          placeholder="ระบุความคืบหน้าหรือผลการแก้ไข..."
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>

                      <button
                        type="submit"
                        className="w-full py-2.5 px-4 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        บันทึกและอัปเดตสถานะเรียลไทม์
                      </button>
                    </form>
                  ) : (
                    <div className="py-12 text-center text-sm text-slate-500">
                      เลือกคำร้องเรียนทางซ้ายเพื่อดำเนินการ
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* MODULE 3: INTERNAL TASKS & AUTO PERFORMANCE REPORT */}
          {activeModule === 'tasks' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
                <div>
                  <h2 className="text-xl font-bold text-[#0F294A]">
                    ระบบติดตามงานภายในองค์กรและสรุปรายงานอัตโนมัติ
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    ติดตามความคืบหน้าภารกิจรายกอง และประมวลผลรายงานผลการปฏิบัติงานทันที
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowAutoReport((v) => !v)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#C59B27] hover:bg-[#D8B44B] text-[#091B33] text-sm font-bold rounded-lg transition-colors cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>{showAutoReport ? 'ซ่อนรายงานสรุป' : 'สร้างรายงานสรุปอัตโนมัติ'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowNewTask((v) => !v)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>มอบหมายงานใหม่</span>
                  </button>
                </div>
              </div>

              {showAutoReport && (
                <div className="bg-white border border-slate-300 rounded-2xl p-8 space-y-6">
                  <div className="flex items-start justify-between border-b border-slate-200 pb-5">
                    <div className="flex items-center gap-4">
                      <OfficialLogo size="lg" />
                      <div>
                        <h3 className="text-lg font-bold text-[#0F294A]">
                          รายงานสรุปผลการปฏิบัติงานอัตโนมัติ — องค์การบริหารส่วนตำบลตาคลี
                        </h3>
                        <div className="text-xs text-slate-500 mt-1">
                          ประมวลผลจากฐานข้อมูล Cloud Firestore ณ วันที่ {formatThaiDateTime(new Date().toISOString())}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="no-print inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F294A] text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>พิมพ์รายงาน</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl">
                      <div className="text-xs text-slate-500">คำร้องเรียนปิดงานแล้ว</div>
                      <div className="text-xl font-bold text-[#0F294A] mt-1 tabular-nums">
                        {analytics.resolvedCmp} / {analytics.totalCmp} เรื่อง ({analytics.resolveRate}%)
                      </div>
                    </div>
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl">
                      <div className="text-xs text-slate-500">จัดเก็บรายได้ออนไลน์</div>
                      <div className="text-xl font-bold text-emerald-700 mt-1 font-mono tabular-nums">
                        {formatBaht(analytics.paidTaxAmount)} ฿
                      </div>
                    </div>
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl">
                      <div className="text-xs text-slate-500">ความคืบหน้างานภายใน</div>
                      <div className="text-xl font-bold text-[#0F294A] mt-1 tabular-nums">
                        {analytics.avgTaskProgress}%
                      </div>
                    </div>
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl">
                      <div className="text-xs text-slate-500">รายการเบิกจ่ายพัสดุ</div>
                      <div className="text-xl font-bold text-[#0F294A] mt-1 tabular-nums">
                        {assetTransactions.length} รายการ
                      </div>
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                        <tr>
                          <th className="py-2.5 px-4">ส่วนราชการ</th>
                          <th className="py-2.5 px-4 text-right">คำร้องรับผิดชอบ</th>
                          <th className="py-2.5 px-4 text-right">ปิดงานแล้ว</th>
                          <th className="py-2.5 px-4 text-right">งานภายใน</th>
                          <th className="py-2.5 px-4 text-right">ความคืบหน้าเฉลี่ย</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 tabular-nums">
                        {analytics.deptBreakdown.map((d) => (
                          <tr key={d.dept}>
                            <td className="py-2.5 px-4 font-medium text-slate-900">{d.dept}</td>
                            <td className="py-2.5 px-4 text-right">{d.complaintsCount}</td>
                            <td className="py-2.5 px-4 text-right">{d.resolvedCount}</td>
                            <td className="py-2.5 px-4 text-right">{d.tasksCount}</td>
                            <td className="py-2.5 px-4 text-right font-semibold text-[#0F294A]">
                              {d.taskProgress}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {showNewTask && (
                <form
                  onSubmit={handleCreateTask}
                  className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 no-print"
                >
                  <h3 className="text-base font-bold text-[#0F294A]">เพิ่มภารกิจภายในองค์กร</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">ชื่องาน / โครงการ</label>
                      <input
                        type="text"
                        required
                        maxLength={200}
                        value={newTaskTitle}
                        onChange={(e) => setNewTaskTitle(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">หน่วยงานรับผิดชอบ</label>
                      <select
                        value={newTaskDept}
                        onChange={(e) => setNewTaskDept(e.target.value as DepartmentName)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        {DEPARTMENTS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">กำหนดแล้วเสร็จ</label>
                        <input
                          type="date"
                          value={newTaskDue}
                          onChange={(e) => setNewTaskDue(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">ความสำคัญ</label>
                        <select
                          value={newTaskPriority}
                          onChange={(e) => setNewTaskPriority(e.target.value as 'low' | 'medium' | 'high')}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="low">ปกติ</option>
                          <option value="medium">ปานกลาง</option>
                          <option value="high">เร่งด่วน</option>
                        </select>
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">รายละเอียด</label>
                      <textarea
                        rows={2}
                        maxLength={1500}
                        value={newTaskDesc}
                        onChange={(e) => setNewTaskDesc(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNewTask(false)}
                      className="px-4 py-2 border border-slate-300 text-sm rounded-lg cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 bg-[#0F294A] text-white text-sm font-semibold rounded-lg cursor-pointer"
                    >
                      บันทึกภารกิจ
                    </button>
                  </div>
                </form>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 no-print">
                {tasks.map((task) => (
                  <div
                    key={task.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-mono font-semibold text-[#0F294A] tabular-nums">
                          {task.code} · {task.department}
                        </span>
                        <span className="tabular-nums">กำหนดส่ง {formatThaiDate(task.dueDate)}</span>
                      </div>
                      <h4 className="mt-2 text-base font-bold text-slate-900">{task.title}</h4>
                      <p className="mt-1 text-xs text-slate-600">{task.description}</p>
                    </div>

                    <div className="space-y-3 pt-3 border-t border-slate-100">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-600">ผู้รับผิดชอบ: {task.assigneeName}</span>
                        <span className="font-mono font-semibold text-[#0F294A] tabular-nums">{task.progress}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={task.progress}
                        onChange={(e) => {
                          const nextProgress = Number(e.target.value);
                          void updateInternalTask(task.id, {
                            progress: nextProgress,
                            status:
                              nextProgress === 100
                                ? 'done'
                                : task.status === 'done'
                                  ? 'in_progress'
                                  : task.status,
                          });
                        }}
                        className="w-full accent-[#0F294A] cursor-pointer"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <select
                          value={task.status}
                          onChange={(e) =>
                            void updateInternalTask(task.id, {
                              status: e.target.value as TaskStatus,
                              progress: e.target.value === 'done' ? 100 : task.progress,
                            })
                          }
                          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          {(['todo', 'in_progress', 'review', 'done'] as TaskStatus[]).map((s) => (
                            <option key={s} value={s}>
                              {TASK_STATUS_TH[s]}
                            </option>
                          ))}
                        </select>
                        <span className="text-xs text-slate-500">{TASK_STATUS_TH[task.status]}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* MODULE 4: E-DOCUMENT & ONLINE APPROVALS */}
          {activeModule === 'documents' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-[#0F294A]">
                    ระบบจัดการเอกสารและอนุมัติเรื่องออนไลน์ (e-Document)
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    ลดขั้นตอนงานกระดาษ เสนอหนังสือและพิจารณาอนุมัติตามสายบังคับบัญชาแบบดิจิทัล
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowNewDoc((v) => !v)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>สร้างเรื่องขออนุมัติใหม่</span>
                </button>
              </div>

              {showNewDoc && (
                <form
                  onSubmit={handleCreateDoc}
                  className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
                >
                  <h3 className="text-base font-bold text-[#0F294A]">ยื่นเอกสารขออนุมัติออนไลน์</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">ประเภทเอกสาร</label>
                      <select
                        value={docType}
                        onChange={(e) => setDocType(e.target.value as DocumentType)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="บันทึกข้อความขออนุมัติโครงการ">บันทึกข้อความขออนุมัติโครงการ</option>
                        <option value="ขออนุมัติจัดซื้อจัดจ้าง">ขออนุมัติจัดซื้อจัดจ้าง</option>
                        <option value="หนังสือราชการภายนอก">หนังสือราชการภายนอก</option>
                        <option value="คำสั่งแต่งตั้ง/มอบหมายงาน">คำสั่งแต่งตั้ง/มอบหมายงาน</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">วงเงินงบประมาณ (ถ้ามี)</label>
                      <input
                        type="number"
                        value={docBudget}
                        onChange={(e) => setDocBudget(e.target.value)}
                        placeholder="0"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">เรื่อง / ชื่อบันทึกข้อความ</label>
                      <input
                        type="text"
                        required
                        maxLength={220}
                        value={docTitle}
                        onChange={(e) => setDocTitle(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">สาระสำคัญประกอบการพิจารณา</label>
                      <textarea
                        rows={3}
                        required
                        maxLength={2000}
                        value={docSummary}
                        onChange={(e) => setDocSummary(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNewDoc(false)}
                      className="px-4 py-2 border border-slate-300 text-sm rounded-lg cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 bg-[#0F294A] text-white text-sm font-semibold rounded-lg cursor-pointer"
                    >
                      ส่งเสนอพิจารณา
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-3">
                {documents.map((docItem) => (
                  <div
                    key={docItem.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5">
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-[#0F294A] tabular-nums">
                          {docItem.docNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{docItem.docType}</span>
                        <span aria-hidden="true">·</span>
                        <span>{docItem.department}</span>
                      </div>
                      <h4 className="text-base font-bold text-slate-900">{docItem.title}</h4>
                      <p className="text-sm text-slate-600">{docItem.summary}</p>
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 pt-1">
                        <span>ผู้เสนอ: {docItem.requesterName}</span>
                        {docItem.budgetAmount && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono font-semibold text-[#0F294A] tabular-nums">
                              วงเงิน {formatBaht(docItem.budgetAmount)} บาท
                            </span>
                          </>
                        )}
                      </div>
                      {docItem.approverName && (
                        <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 mt-2">
                          ผลการพิจารณาโดย {docItem.approverName}: {docItem.approverComment}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {docItem.status === 'pending' || docItem.status === 'returned' ? (
                        <button
                          type="button"
                          onClick={() => setDecidingDoc(docItem)}
                          className="px-4 py-2 bg-[#0F294A] hover:bg-[#163A66] text-white text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          พิจารณา / อนุมัติ
                        </button>
                      ) : (
                        <span
                          className={`text-xs font-semibold px-3 py-1.5 rounded-lg border ${
                            docItem.status === 'approved'
                              ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                              : 'text-amber-800 bg-amber-50 border-amber-200'
                          }`}
                        >
                          {docItem.status === 'approved' ? 'อนุมัติแล้ว' : 'ไม่อนุมัติ'}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* MODULE 5: HR STAFF DIRECTORY & E-LEAVE */}
          {activeModule === 'hr' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-[#0F294A]">
                    ระบบฐานข้อมูลเจ้าหน้าที่และการลาออนไลน์ (HR & e-Leave)
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    เจ้าหน้าที่ที่เข้าสู่ระบบด้วยบัญชี Gmail จะเชื่อมโยงเข้าทำเนียบอัตโนมัติพร้อมคำนวณวันลาคงเหลือ
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowNewLeave((v) => !v)}
                  className="px-4 py-2.5 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  + ยื่นใบลาออนไลน์
                </button>
              </div>

              {showNewLeave && (
                <form
                  onSubmit={handleSubmitLeave}
                  className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
                >
                  <h3 className="text-base font-bold text-[#0F294A]">แบบฟอร์มขอลาออนไลน์ ({currentStaff.fullName})</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">ประเภทการลา</label>
                      <select
                        value={lvType}
                        onChange={(e) => setLvType(e.target.value as LeaveType)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="ลาพักผ่อน">ลาพักผ่อน</option>
                        <option value="ลากิจส่วนตัว">ลากิจส่วนตัว</option>
                        <option value="ลาป่วย">ลาป่วย</option>
                        <option value="ลาไปราชการ">ลาไปราชการ</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">ตั้งแต่วันที่</label>
                      <input
                        type="date"
                        value={lvStart}
                        onChange={(e) => setLvStart(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">ถึงวันที่</label>
                      <input
                        type="date"
                        value={lvEnd}
                        onChange={(e) => setLvEnd(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">จำนวน (วัน)</label>
                      <input
                        type="number"
                        min={1}
                        value={lvDays}
                        onChange={(e) => setLvDays(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block text-xs font-medium text-slate-700 mb-1">เหตุผลการลา</label>
                      <input
                        type="text"
                        required
                        maxLength={500}
                        value={lvReason}
                        onChange={(e) => setLvReason(e.target.value)}
                        placeholder="ระบุเหตุผลประกอบการพิจารณา"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNewLeave(false)}
                      className="px-4 py-2 border border-slate-300 text-sm rounded-lg cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 bg-[#0F294A] text-white text-sm font-semibold rounded-lg cursor-pointer"
                    >
                      ส่งใบลาออนไลน์
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <h3 className="text-base font-bold text-[#0F294A]">รายการคำขอลาออนไลน์</h3>
                <div className="divide-y divide-slate-200">
                  {leaves.length === 0 ? (
                    <div className="py-6 text-center text-sm text-slate-500">ยังไม่มีรายการยื่นใบลาออนไลน์</div>
                  ) : (
                    leaves.map((lv) => (
                      <div
                        key={lv.id}
                        className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-sm font-semibold text-slate-900">
                            {lv.staffName} · {lv.leaveType} ({lv.days} วัน)
                          </div>
                          <div className="text-xs text-slate-600 mt-0.5 tabular-nums">
                            {lv.department} · วันที่ {formatThaiDate(lv.startDate)} ถึง {formatThaiDate(lv.endDate)} · เหตุผล: {lv.reason}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {lv.status === 'pending' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleDecideLeave(lv, 'approved')}
                                className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                              >
                                อนุมัติ
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDecideLeave(lv, 'rejected')}
                                className="px-3 py-1.5 border border-slate-300 text-slate-700 text-xs font-semibold rounded-lg hover:bg-slate-50 cursor-pointer"
                              >
                                ไม่อนุมัติ
                              </button>
                            </>
                          ) : (
                            <span className="text-xs font-semibold text-slate-700">
                              {lv.status === 'approved' ? `อนุมัติแล้ว (${lv.approverName})` : 'ไม่อนุมัติ'}
                            </span>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200">
                  <h3 className="text-base font-bold text-[#0F294A]">ทำเนียบบุคลากรที่ยืนยันตัวตนแล้ว</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                      <tr>
                        <th className="py-3 px-4">รหัส</th>
                        <th className="py-3 px-4">ชื่อ-นามสกุล / ตำแหน่ง</th>
                        <th className="py-3 px-4">สังกัด</th>
                        <th className="py-3 px-4 text-right">วันลาพักผ่อนคงเหลือ</th>
                        <th className="py-3 px-4 text-right">ลากิจคงเหลือ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 tabular-nums">
                      {staffDirectory.map((s) => (
                        <tr key={s.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono text-xs text-[#0F294A] font-semibold">
                            {s.employeeCode}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900">{s.fullName}</div>
                            <div className="text-xs text-slate-500">{s.position}</div>
                          </td>
                          <td className="py-3 px-4 text-slate-700">{s.department}</td>
                          <td className="py-3 px-4 text-right font-semibold text-[#0F294A]">
                            {s.leaveQuotaAnnual - s.leaveUsedAnnual}/{s.leaveQuotaAnnual} วัน
                          </td>
                          <td className="py-3 px-4 text-right text-slate-700">
                            {s.leaveQuotaPersonal - s.leaveUsedPersonal}/{s.leaveQuotaPersonal} วัน
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* MODULE 6: ASSET & INVENTORY MANAGEMENT */}
          {activeModule === 'assets' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-[#0F294A]">
                    ระบบคลังทรัพย์สิน ครุภัณฑ์ และวัสดุสำนักงาน
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    ติดตามจำนวนคงเหลือแบบแม่นยำ พร้อมประวัติการเบิกจ่ายและรับคืนทุกรายการ
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowNewAsset((v) => !v)}
                  className="px-4 py-2.5 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  + ลงทะเบียนพัสดุใหม่
                </button>
              </div>

              {showNewAsset && (
                <form
                  onSubmit={handleAddAsset}
                  className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
                >
                  <h3 className="text-base font-bold text-[#0F294A]">เพิ่มรายการทรัพย์สิน / วัสดุสำนักงาน</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">ชื่อรายการ</label>
                      <input
                        type="text"
                        required
                        maxLength={160}
                        value={astName}
                        onChange={(e) => setAstName(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">หมวดหมู่</label>
                      <select
                        value={astCategory}
                        onChange={(e) => setAstCategory(e.target.value as AssetItem['category'])}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="วัสดุสำนักงาน">วัสดุสำนักงาน</option>
                        <option value="ครุภัณฑ์สำนักงาน">ครุภัณฑ์สำนักงาน</option>
                        <option value="ยานพาหนะและเครื่องจักร">ยานพาหนะและเครื่องจักร</option>
                        <option value="อุปกรณ์กู้ภัย">อุปกรณ์กู้ภัย</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">จำนวน</label>
                        <input
                          type="number"
                          min={1}
                          value={astQty}
                          onChange={(e) => setAstQty(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">หน่วยนับ</label>
                        <input
                          type="text"
                          value={astUnit}
                          onChange={(e) => setAstUnit(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block text-xs font-medium text-slate-700 mb-1">สถานที่จัดเก็บ</label>
                      <input
                        type="text"
                        value={astLocation}
                        onChange={(e) => setAstLocation(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNewAsset(false)}
                      className="px-4 py-2 border border-slate-300 text-sm rounded-lg cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 bg-[#0F294A] text-white text-sm font-semibold rounded-lg cursor-pointer"
                    >
                      บันทึกเข้าคลัง
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                      <tr>
                        <th className="py-3 px-4">รหัสพัสดุ</th>
                        <th className="py-3 px-4">รายการทรัพย์สิน / วัสดุ</th>
                        <th className="py-3 px-4">หมวดหมู่</th>
                        <th className="py-3 px-4 text-right">คงเหลือ / ทั้งหมด</th>
                        <th className="py-3 px-4">สถานะ</th>
                        <th className="py-3 px-4 text-right">เบิก-จ่าย / คืน</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 tabular-nums">
                      {assets.map((a) => (
                        <tr key={a.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono text-xs text-[#0F294A] font-semibold">
                            {a.assetCode}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900">{a.name}</div>
                            <div className="text-xs text-slate-500">
                              {a.departmentOwner} · {a.location}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-slate-700">{a.category}</td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-[#0F294A]">
                            {a.availableQuantity} / {a.totalQuantity} {a.unit}
                          </td>
                          <td className="py-3 px-4 text-xs font-medium text-slate-700">{a.condition}</td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setTxAsset(a);
                                setTxAction('เบิกจ่าย');
                                setTxQty('1');
                              }}
                              className="px-3 py-1.5 bg-[#0F294A] hover:bg-[#163A66] text-white text-xs font-semibold rounded-lg cursor-pointer"
                            >
                              ทำรายการคลัง
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6">
                <h3 className="text-base font-bold text-[#0F294A] mb-4">ประวัติการเบิกจ่ายและรับคืนล่าสุด</h3>
                <div className="divide-y divide-slate-200 text-sm">
                  {assetTransactions.length === 0 ? (
                    <div className="py-4 text-center text-slate-500">ยังไม่มีรายการเคลื่อนไหวพัสดุ</div>
                  ) : (
                    assetTransactions.slice(0, 8).map((log) => (
                      <div key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-[#0F294A]">{log.action}</span>{' '}
                          <span className="font-medium text-slate-900">{log.assetName}</span>{' '}
                          <span className="font-mono text-xs text-slate-600 tabular-nums">
                            (จำนวน {log.quantity})
                          </span>
                          <div className="text-xs text-slate-500 mt-0.5">
                            โดย {log.officerName} ({log.department}) · {log.note}
                          </div>
                        </div>
                        <div className="text-xs font-mono text-slate-500 tabular-nums">
                          {formatThaiDateTime(log.timestamp)}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* MODULE 7: MEETING & ROOM BOOKING */}
          {activeModule === 'meetings' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6">
                <h2 className="text-xl font-bold text-[#0F294A]">
                  ระบบจัดการประชุมและจองห้องประชุมออนไลน์
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  ตรวจสอบสถานะห้องประชุมและบันทึกการจองพร้อมระบบป้องกันเวลาซ้ำซ้อนอัตโนมัติ
                </p>

                <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-4">
                  {meetingRooms.map((rm) => (
                    <div key={rm.id} className="p-4 border border-slate-200 rounded-xl bg-slate-50">
                      <div className="flex items-center gap-2 text-sm font-bold text-[#0F294A]">
                        <Building2 className="w-4 h-4 text-[#C59B27]" />
                        <span>{rm.name}</span>
                      </div>
                      <div className="text-xs text-slate-600 mt-1.5">
                        {rm.floor} · รองรับ {rm.capacity} ที่นั่ง
                      </div>
                      <div className="text-xs text-slate-500 mt-1">{rm.equipment}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleBookMeeting}
                  className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
                >
                  <h3 className="text-base font-bold text-[#0F294A]">จองห้องประชุมออนไลน์</h3>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">เลือกห้องประชุม</label>
                    <select
                      value={mtgRoomId}
                      onChange={(e) => setMtgRoomId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {meetingRooms.map((rm) => (
                        <option key={rm.id} value={rm.id}>
                          {rm.name} ({rm.capacity} ที่นั่ง)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">หัวข้อการประชุม</label>
                    <input
                      type="text"
                      required
                      maxLength={200}
                      value={mtgTitle}
                      onChange={(e) => setMtgTitle(e.target.value)}
                      placeholder="เช่น ประชุมติดตามงานประจำสัปดาห์"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">วันที่</label>
                      <input
                        type="date"
                        required
                        value={mtgDate}
                        onChange={(e) => setMtgDate(e.target.value)}
                        className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">เวลาเริ่ม</label>
                      <input
                        type="time"
                        required
                        value={mtgStart}
                        onChange={(e) => setMtgStart(e.target.value)}
                        className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">เวลาสิ้นสุด</label>
                      <input
                        type="time"
                        required
                        value={mtgEnd}
                        onChange={(e) => setMtgEnd(e.target.value)}
                        className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">จำนวนผู้เข้าร่วม (คน)</label>
                    <input
                      type="number"
                      min={2}
                      value={mtgAttendees}
                      onChange={(e) => setMtgAttendees(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">วาระการประชุม</label>
                    <textarea
                      rows={2}
                      maxLength={1000}
                      value={mtgAgenda}
                      onChange={(e) => setMtgAgenda(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2.5 px-4 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-semibold rounded-lg cursor-pointer"
                  >
                    ยืนยันการจองห้องประชุม
                  </button>
                </form>

                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                  <h3 className="text-base font-bold text-[#0F294A]">ตารางการใช้ห้องประชุม</h3>
                  <div className="divide-y divide-slate-200">
                    {meetings.map((m) => (
                      <div key={m.id} className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div>
                          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 tabular-nums">
                            <span className="font-semibold text-[#0F294A]">{m.roomName}</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {formatThaiDate(m.date)} เวลา {m.startTime}–{m.endTime} น.
                            </span>
                          </div>
                          <div className="text-sm font-bold text-slate-900 mt-1">{m.title}</div>
                          <div className="text-xs text-slate-600 mt-1">
                            ผู้จอง: {m.organizerName} ({m.department}) · {m.attendeesCount} คน
                          </div>
                          {m.agenda && <div className="text-xs text-slate-500 mt-1">วาระ: {m.agenda}</div>}
                        </div>
                        <div className="shrink-0">
                          {m.status === 'confirmed' ? (
                            <button
                              type="button"
                              onClick={() => void cancelMeetingBooking(m.id)}
                              className="px-3 py-1.5 border border-slate-300 text-xs text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
                            >
                              ยกเลิกการจอง
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">ยกเลิกแล้ว</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* MODULE 8: REAL-TIME MOBILE PUSH ALERTS & PUBLIC NEWS PUBLISHING */}
          {activeModule === 'alerts_news' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
                  <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
                    <div>
                      <h2 className="text-lg font-bold text-[#0F294A]">
                        ระบบแจ้งเตือนภารกิจสำคัญแบบเรียลไทม์ (PWA Push)
                      </h2>
                      <p className="text-xs text-slate-600 mt-1">
                        ส่งการแจ้งเตือนผ่าน Service Worker และ Cloud Firestore ไปยังมือถือเจ้าหน้าที่ทันที
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleEnablePush()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-[#0F294A] text-xs font-semibold rounded-lg shrink-0 cursor-pointer"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>
                        {pushStatus === 'granted' ? 'เปิดรับ Push Notification แล้ว' : 'เปิดแจ้งเตือนมือถือ/เบราว์เซอร์'}
                      </span>
                    </button>
                  </div>

                  <form onSubmit={handleBroadcastAlert} className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
                    <div className="text-xs font-bold text-[#0F294A]">ส่งสัญญาณแจ้งเตือนภารกิจเร่งด่วน</div>
                    <div className="grid grid-cols-2 gap-3">
                      <select
                        value={alertDept}
                        onChange={(e) => setAlertDept(e.target.value as DepartmentName | 'ทุกกอง')}
                        className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="ทุกกอง">แจ้งเตือนทุกกอง/ทุกฝ่าย</option>
                        {DEPARTMENTS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                      <select
                        value={alertSeverity}
                        onChange={(e) => setAlertSeverity(e.target.value as 'info' | 'warning' | 'urgent')}
                        className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="urgent">ด่วนที่สุด (Urgent)</option>
                        <option value="warning">สำคัญ (Priority)</option>
                        <option value="info">ประกาศทั่วไป (Info)</option>
                      </select>
                    </div>
                    <input
                      type="text"
                      required
                      maxLength={180}
                      value={alertTitle}
                      onChange={(e) => setAlertTitle(e.target.value)}
                      placeholder="หัวข้อแจ้งเตือนภารกิจ..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                    <textarea
                      rows={2}
                      required
                      maxLength={500}
                      value={alertMessage}
                      onChange={(e) => setAlertMessage(e.target.value)}
                      placeholder="รายละเอียดคำสั่งการหรือภารกิจที่ต้องดำเนินการทันที..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                    <button
                      type="submit"
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 bg-[#0F294A] hover:bg-[#163A66] text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5 text-[#D8B44B]" />
                      <span>ส่งแจ้งเตือนเรียลไทม์ทันที</span>
                    </button>
                  </form>

                  <div className="space-y-2.5 max-h-80 overflow-y-auto">
                    {notifications.map((n) => {
                      const isRead = n.readBy.includes(currentStaff.id);
                      return (
                        <div
                          key={n.id}
                          className={`p-3.5 rounded-xl border ${
                            isRead ? 'border-slate-200 bg-white' : 'border-[#C59B27] bg-[#FBF6E6]/50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs font-semibold text-[#0F294A]">
                              {n.severity === 'urgent' ? (
                                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                              ) : (
                                <CheckCircle2 className="w-4 h-4 text-[#9E7B16] shrink-0" />
                              )}
                              <span>{n.title}</span>
                            </div>
                            {!isRead && (
                              <button
                                type="button"
                                onClick={() => void markNotificationRead(n, currentStaff.id)}
                                className="text-[11px] font-semibold text-[#0F294A] hover:underline shrink-0 cursor-pointer"
                              >
                                รับทราบ
                              </button>
                            )}
                          </div>
                          <p className="text-xs text-slate-600 mt-1">{n.message}</p>
                          <div className="text-[11px] text-slate-400 mt-1.5 font-mono tabular-nums">
                            {n.category} · {n.targetDepartment} · {formatThaiDateTime(n.createdAt)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
                  <div className="border-b border-slate-200 pb-4">
                    <h2 className="text-lg font-bold text-[#0F294A]">
                      เผยแพร่ข่าวสารประชาสัมพันธ์และกิจกรรมสู่ประชาชน
                    </h2>
                    <p className="text-xs text-slate-600 mt-1">
                      ข่าวที่เผยแพร่จะปรากฏบนหน้าศูนย์บริการประชาชนทันที
                    </p>
                  </div>

                  <form onSubmit={handlePublishNews} className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">หมวดหมู่ข่าว</label>
                      <select
                        value={newsCategory}
                        onChange={(e) => setNewsCategory(e.target.value as NewsCategory)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="ข่าวประชาสัมพันธ์">ข่าวประชาสัมพันธ์</option>
                        <option value="ประกาศจัดซื้อจัดจ้าง">ประกาศจัดซื้อจัดจ้าง</option>
                        <option value="กิจกรรมชุมชน">กิจกรรมชุมชน</option>
                        <option value="แจ้งเตือนสาธารณภัย">แจ้งเตือนสาธารณภัย</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">หัวข้อข่าว / ประกาศ</label>
                      <input
                        type="text"
                        required
                        maxLength={220}
                        value={newsTitle}
                        onChange={(e) => setNewsTitle(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">สรุปย่อ</label>
                      <input
                        type="text"
                        required
                        maxLength={500}
                        value={newsSummary}
                        onChange={(e) => setNewsSummary(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">เนื้อหาข่าวฉบับเต็ม</label>
                      <textarea
                        rows={4}
                        required
                        maxLength={5000}
                        value={newsContent}
                        onChange={(e) => setNewsContent(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 bg-[#0F294A] hover:bg-[#163A66] text-white text-sm font-semibold rounded-lg cursor-pointer"
                    >
                      <Newspaper className="w-4 h-4 text-[#D8B44B]" />
                      <span>เผยแพร่ข่าวสู่หน้าประชาชน</span>
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Document Decision Modal */}
      {decidingDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
            <div className="bg-[#0F294A] px-6 py-4 flex items-center justify-between text-white">
              <span className="text-sm font-semibold">พิจารณาอนุมัติเอกสาร ({decidingDoc.docNumber})</span>
              <button type="button" onClick={() => setDecidingDoc(null)} className="p-1 text-slate-300">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <div className="text-xs text-slate-500">
                  {decidingDoc.docType} · {decidingDoc.department}
                </div>
                <h4 className="text-base font-bold text-slate-900 mt-1">{decidingDoc.title}</h4>
                <p className="text-sm text-slate-600 mt-2">{decidingDoc.summary}</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">ความเห็นผู้บังคับบัญชา</label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={decisionComment}
                  onChange={(e) => setDecisionComment(e.target.value)}
                  placeholder="ระบุข้อสั่งการหรือเหตุผล..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => void handleDecideDoc(decidingDoc, 'approved')}
                  className="flex-1 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  อนุมัติเรื่อง
                </button>
                <button
                  type="button"
                  onClick={() => void handleDecideDoc(decidingDoc, 'returned')}
                  className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  ส่งกลับแก้ไข
                </button>
                <button
                  type="button"
                  onClick={() => void handleDecideDoc(decidingDoc, 'rejected')}
                  className="flex-1 py-2.5 bg-red-700 hover:bg-red-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  ไม่อนุมัติ
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Asset Transaction Modal */}
      {txAsset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
            <div className="bg-[#0F294A] px-6 py-4 flex items-center justify-between text-white">
              <span className="text-sm font-semibold">บันทึกรายการคลัง ({txAsset.name})</span>
              <button type="button" onClick={() => setTxAsset(null)} className="p-1 text-slate-300">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAssetTx} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">ประเภทรายการ</label>
                <select
                  value={txAction}
                  onChange={(e) => setTxAction(e.target.value as AssetTransaction['action'])}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="เบิกจ่าย">เบิกจ่ายใช้งาน</option>
                  <option value="รับคืน">รับคืนเข้าคลัง</option>
                  <option value="ส่งซ่อม">ส่งซ่อมบำรุง</option>
                  <option value="เพิ่มสต็อก">เพิ่มสต็อกเข้าคลัง</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">จำนวน</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={txQty}
                  onChange={(e) => setTxQty(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">หมายเหตุ / โครงการที่นำไปใช้</label>
                <input
                  type="text"
                  maxLength={400}
                  value={txNote}
                  onChange={(e) => setTxNote(e.target.value)}
                  placeholder="เช่น เบิกใช้ซ่อมไฟส่องสว่างหมู่ 4"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTxAsset(null)}
                  className="flex-1 py-2 border border-slate-300 text-sm rounded-lg cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-[#0F294A] text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  ยืนยันรายการ
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
