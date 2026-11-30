import { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Database,
  Download,
  Edit3,
  FileSpreadsheet,
  Globe,
  KeyRound,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { formatBaht, formatThaiDate, formatThaiDateTime } from '../lib/api';
import { formatAppError } from '../lib/firebase';
import {
  adminCreateAdminUsernameAccount,
  adminCreateMeetingRoom,
  adminCreateStaffAccount,
  adminDeleteAdminUsername,
  adminDeleteComplaint,
  adminDeleteRecord,
  adminDeleteStaffProfile,
  adminDeleteTaxRecord,
  adminSaveCitizenPortalConfig,
  adminUpdateStaffProfile,
  adminUpdateTaxRecord,
  createTaxAssessment,
  DEFAULT_CITIZEN_PORTAL_CONFIG,
  subscribeAdminStaffPrivate,
  subscribeAdminUsernames,
  subscribeCitizenPortalConfig,
  updateStaffComplaint,
  type NewStaffProvisionInput,
  type StaffPrivateRecord,
} from '../lib/firestoreService';
import type {
  AdminCredentialEntry,
  ApprovalDocument,
  AssetItem,
  CitizenPortalConfig,
  Complaint,
  ComplaintStatus,
  DepartmentName,
  DivisionContactItem,
  InternalTask,
  LeaveRequest,
  MeetingBooking,
  MeetingRoom,
  MissionNotification,
  StaffMember,
  StaffRole,
  TaxCategory,
  TaxRecord,
} from '../types';

export type AdminDatasetTab = 'staff' | 'admins' | 'citizen_portal' | 'taxes' | 'complaints' | 'operations';
type OpsSubCollection = 'tasks' | 'documents' | 'leaves' | 'assets' | 'meeting_rooms' | 'meetings' | 'notifications';

interface AdminDataManagerProps {
  currentStaff: StaffMember;
  staffDirectory: StaffMember[];
  taxes: TaxRecord[];
  complaints: Complaint[];
  tasks: InternalTask[];
  documents: ApprovalDocument[];
  leaves: LeaveRequest[];
  assets: AssetItem[];
  meetingRooms: MeetingRoom[];
  meetings: MeetingBooking[];
  notifications: MissionNotification[];
  departments: DepartmentName[];
  initialTab?: AdminDatasetTab;
  onFeedback: (type: 'ok' | 'err', text: string) => void;
}

const ROLE_LABEL: Record<StaffRole, string> = {
  executive: 'ผู้บริหาร / Admin สูงสุด',
  department_head: 'หัวหน้าส่วนราชการ',
  officer: 'เจ้าหน้าที่ปฏิบัติการ',
};

interface ParsedSheetRow {
  rowIndex: number;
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
  valid: boolean;
  error?: string;
}

function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escapeCell = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function splitDelimitedLine(line: string, delimiter: ',' | '\t'): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function normalizeDepartment(raw: string, validDepts: DepartmentName[]): DepartmentName {
  const clean = raw.trim();
  const exact = validDepts.find((d) => d === clean);
  if (exact) return exact;
  if (clean.includes('คลัง')) return 'กองคลัง';
  if (clean.includes('ช่าง')) return 'กองช่าง';
  if (clean.includes('สาธารณสุข') || clean.includes('สิ่งแวดล้อม')) return 'กองสาธารณสุขและสิ่งแวดล้อม';
  if (clean.includes('ป้องกัน') || clean.includes('ปภ')) return 'งานป้องกันและบรรเทาสาธารณภัย';
  if (clean.includes('ศึกษา') || clean.includes('วัฒนธรรม')) return 'กองการศึกษา ศาสนา และวัฒนธรรม';
  return 'สำนักปลัด';
}

function normalizeRole(raw: string): StaffRole {
  const r = raw.trim().toLowerCase();
  if (r === 'executive' || r.includes('บริหาร') || r.includes('admin')) return 'executive';
  if (r === 'department_head' || r.includes('หัวหน้า')) return 'department_head';
  return 'officer';
}

function normalizeGoogleSheetCsvUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const match = trimmed.match(/https:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (match && !trimmed.includes('output=csv') && !trimmed.includes('format=csv')) {
    const gidMatch = trimmed.match(/gid=(\d+)/);
    const gidParam = gidMatch ? `&gid=${gidMatch[1]}` : '';
    return `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=csv${gidParam}`;
  }
  return trimmed;
}

function parseStaffSheetText(rawText: string, validDepts: DepartmentName[]): ParsedSheetRow[] {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) return [];

  const delimiter: ',' | '\t' = lines[0].includes('\t') ? '\t' : ',';
  const rows: ParsedSheetRow[] = [];

  lines.forEach((line, idx) => {
    const cols = splitDelimitedLine(line, delimiter);
    const firstCellLower = (cols[0] ?? '').toLowerCase();
    // Skip header row
    if (
      idx === 0 &&
      (firstCellLower.includes('รหัส') ||
        firstCellLower.includes('employeecode') ||
        firstCellLower.includes('code') ||
        (cols[1] ?? '').includes('ชื่อ'))
    ) {
      return;
    }

    const employeeCode = (cols[0] ?? '').trim() || `TK-${String(rows.length + 10).padStart(3, '0')}`;
    const fullName = (cols[1] ?? '').trim();
    const position = (cols[2] ?? '').trim() || 'เจ้าหน้าที่ปฏิบัติการ';
    const department = normalizeDepartment(cols[3] ?? 'สำนักปลัด', validDepts);
    const gmail = (cols[4] ?? '').trim().toLowerCase();
    const nationalId = (cols[5] ?? '').replace(/\D/g, '');
    const phone = (cols[6] ?? '').trim();
    const role = normalizeRole(cols[7] ?? 'officer');
    const leaveQuotaAnnual = Number(cols[8] ?? 15) || 15;
    const leaveQuotaPersonal = Number(cols[9] ?? 10) || 10;

    let error: string | undefined;
    if (!fullName) {
      error = 'ไม่มีชื่อ-นามสกุล';
    } else if (!gmail || !gmail.includes('@')) {
      error = 'อีเมล Gmail ไม่ถูกต้อง';
    } else if (nationalId.length !== 13) {
      error = `เลขประชาชนต้องมี 13 หลัก (พบ ${nationalId.length} หลัก)`;
    }

    rows.push({
      rowIndex: idx + 1,
      employeeCode,
      fullName,
      position,
      department,
      gmail,
      nationalId,
      phone,
      role,
      leaveQuotaAnnual,
      leaveQuotaPersonal,
      valid: !error,
      error,
    });
  });

  return rows;
}

export function AdminDataManager({
  currentStaff,
  staffDirectory,
  taxes,
  complaints,
  tasks,
  documents,
  leaves,
  assets,
  meetingRooms,
  meetings,
  notifications,
  departments,
  initialTab,
  onFeedback,
}: AdminDataManagerProps) {
  const [activeTab, setActiveTab] = useState<AdminDatasetTab>(initialTab ?? 'staff');
  const [searchQuery, setSearchQuery] = useState('');
  const [staffPrivateMap, setStaffPrivateMap] = useState<Record<string, StaffPrivateRecord>>({});
  const [adminUsernames, setAdminUsernames] = useState<AdminCredentialEntry[]>([]);
  const [portalDraft, setPortalDraft] = useState<CitizenPortalConfig>(DEFAULT_CITIZEN_PORTAL_CONFIG);
  const [savingPortal, setSavingPortal] = useState(false);

  // Complaint Edit Modal State (Admin override/update)
  const [editingComplaint, setEditingComplaint] = useState<Complaint | null>(null);
  const [cmpEditStatus, setCmpEditStatus] = useState<ComplaintStatus>('in_progress');
  const [cmpEditDept, setCmpEditDept] = useState<DepartmentName>('สำนักปลัด');
  const [cmpEditOfficer, setCmpEditOfficer] = useState('');
  const [cmpEditNote, setCmpEditNote] = useState('');

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Create Single Staff Modal State
  const [showCreateStaff, setShowCreateStaff] = useState(false);
  const [newEmpCode, setNewEmpCode] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPosition, setNewPosition] = useState('');
  const [newDept, setNewDept] = useState<DepartmentName>('สำนักปลัด');
  const [newGmail, setNewGmail] = useState('');
  const [newNationalId, setNewNationalId] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState<StaffRole>('officer');
  const [newQuotaAnnual, setNewQuotaAnnual] = useState('15');
  const [newQuotaPersonal, setNewQuotaPersonal] = useState('10');

  // Google Sheet / CSV Batch Import Modal State
  const [showSheetImport, setShowSheetImport] = useState(false);
  const [sheetCsvUrl, setSheetCsvUrl] = useState('');
  const [sheetRawText, setSheetRawText] = useState('');
  const [sheetImporting, setSheetImporting] = useState(false);
  const [sheetProgress, setSheetProgress] = useState<string | null>(null);
  const [sheetFetchError, setSheetFetchError] = useState<string | null>(null);

  // Admin Username Create Modal State
  const [showCreateAdmin, setShowCreateAdmin] = useState(false);
  const [admUsername, setAdmUsername] = useState('');
  const [admPassword, setAdmPassword] = useState('');
  const [admFullName, setAdmFullName] = useState('');
  const [admPosition, setAdmPosition] = useState('ผู้ดูแลระบบ อบต.ตาคลี');
  const [admDept, setAdmDept] = useState<DepartmentName>('สำนักปลัด');

  // Staff Edit Modal State
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [stFullName, setStFullName] = useState('');
  const [stPosition, setStPosition] = useState('');
  const [stDept, setStDept] = useState<DepartmentName>('สำนักปลัด');
  const [stRole, setStRole] = useState<StaffRole>('officer');
  const [stPhone, setStPhone] = useState('');
  const [stQuotaAnnual, setStQuotaAnnual] = useState('15');
  const [stQuotaPersonal, setStQuotaPersonal] = useState('10');
  const [stStatus, setStStatus] = useState<StaffMember['status']>('active');

  // Tax Create / Edit Modal State
  const [showCreateTax, setShowCreateTax] = useState(false);
  const [newTaxName, setNewTaxName] = useState('');
  const [newTaxCid, setNewTaxCid] = useState('');
  const [newTaxAddr, setNewTaxAddr] = useState('');
  const [newTaxCat, setNewTaxCat] = useState<TaxCategory>('ภาษีที่ดินและสิ่งปลูกสร้าง');
  const [newTaxAmount, setNewTaxAmount] = useState('1000');

  const [editingTax, setEditingTax] = useState<TaxRecord | null>(null);
  const [txName, setTxName] = useState('');
  const [txAddr, setTxAddr] = useState('');
  const [txCat, setTxCat] = useState<TaxCategory>('ภาษีที่ดินและสิ่งปลูกสร้าง');
  const [txYear, setTxYear] = useState('2569');
  const [txAmount, setTxAmount] = useState('0');
  const [txDue, setTxDue] = useState('2026-12-30');

  // Operations Sub-tab & Meeting Room Create
  const [opsSub, setOpsSub] = useState<OpsSubCollection>('tasks');
  const [showCreateRoom, setShowCreateRoom] = useState(false);
  const [rmName, setRmName] = useState('');
  const [rmFloor, setRmFloor] = useState('');
  const [rmCapacity, setRmCapacity] = useState('20');
  const [rmEquip, setRmEquip] = useState('');

  // Confirm Delete Modal State
  const [pendingDelete, setPendingDelete] = useState<{
    label: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const unsubPriv = subscribeAdminStaffPrivate(setStaffPrivateMap);
    const unsubAdmins = subscribeAdminUsernames(setAdminUsernames);
    const unsubPortal = subscribeCitizenPortalConfig(setPortalDraft);
    return () => {
      unsubPriv();
      unsubAdmins();
      unsubPortal();
    };
  }, []);

  const mergedStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return staffDirectory
      .map((s) => {
        const priv = staffPrivateMap[s.id];
        return {
          ...s,
          gmail: priv?.gmail || s.gmail,
          phone: priv?.phone || s.phone || '-',
          nationalIdMasked: priv?.nationalIdMasked || s.nationalIdMasked,
        };
      })
      .filter(
        (s) =>
          !q ||
          s.fullName.toLowerCase().includes(q) ||
          s.employeeCode.toLowerCase().includes(q) ||
          s.department.toLowerCase().includes(q) ||
          s.gmail.toLowerCase().includes(q)
      );
  }, [staffDirectory, staffPrivateMap, searchQuery]);

  const parsedSheetRows = useMemo(
    () => parseStaffSheetText(sheetRawText, departments),
    [sheetRawText, departments]
  );

  const filteredTaxes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return taxes.filter(
      (t) =>
        !q ||
        t.referenceNo.toLowerCase().includes(q) ||
        t.taxpayerName.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
    );
  }, [taxes, searchQuery]);

  const filteredComplaints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return complaints.filter(
      (c) =>
        !q ||
        c.trackingCode.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.village.toLowerCase().includes(q) ||
        c.reporterName.toLowerCase().includes(q)
    );
  }, [complaints, searchQuery]);

  async function handleCreateStaffSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const payload: NewStaffProvisionInput = {
        employeeCode: newEmpCode.trim(),
        fullName: newFullName.trim(),
        position: newPosition.trim(),
        department: newDept,
        gmail: newGmail.trim().toLowerCase(),
        nationalId: newNationalId,
        phone: newPhone.trim(),
        role: newRole,
        leaveQuotaAnnual: Number(newQuotaAnnual) || 15,
        leaveQuotaPersonal: Number(newQuotaPersonal) || 10,
      };
      await adminCreateStaffAccount(payload);
      setShowCreateStaff(false);
      setNewEmpCode('');
      setNewFullName('');
      setNewPosition('');
      setNewGmail('');
      setNewNationalId('');
      setNewPhone('');
      onFeedback('ok', `สร้างบัญชีพนักงาน ${payload.fullName} (ใช้ Gmail + เลขบัตร 13 หลัก) เรียบร้อยแล้ว`);
    } catch (err) {
      onFeedback('err', formatAppError(err, 'สร้างบัญชีพนักงานไม่สำเร็จ'));
    } finally {
      setBusy(false);
    }
  }

  async function handleFetchGoogleSheetUrl() {
    if (!sheetCsvUrl.trim()) return;
    setSheetFetchError(null);
    const normalizedUrl = normalizeGoogleSheetCsvUrl(sheetCsvUrl);
    try {
      const res = await fetch(normalizedUrl);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const text = await res.text();
      if (text.trim().startsWith('<!DOCTYPE') || text.includes('<html')) {
        throw new Error('ลิงก์นี้ยังไม่เปิดแชร์สาธารณะแบบ CSV กรุณาเลือก Publish to web -> CSV หรือคัดลอกข้อมูลวางในช่องด้านล่าง');
      }
      setSheetRawText(text);
    } catch (err) {
      setSheetFetchError(
        err instanceof Error
          ? `ไม่สามารถดึงข้อมูลจากลิงก์ได้ (${err.message}) — แนะนำให้ Export เป็น .csv หรือคัดลอกแถวจาก Google Sheet มาวางในช่องด้านล่าง`
          : 'ดึงข้อมูลจากลิงก์ไม่สำเร็จ'
      );
    }
  }

  function handleCsvFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSheetFetchError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSheetRawText(reader.result);
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  async function handleRunSheetImport() {
    const validRows = parsedSheetRows.filter((r) => r.valid);
    if (validRows.length === 0) return;

    setSheetImporting(true);
    let successCount = 0;
    const errors: string[] = [];

    for (let i = 0; i < validRows.length; i++) {
      const row = validRows[i];
      setSheetProgress(`กำลังนำเข้า ${i + 1} / ${validRows.length}: ${row.fullName}`);
      try {
        await adminCreateStaffAccount({
          employeeCode: row.employeeCode,
          fullName: row.fullName,
          position: row.position,
          department: row.department,
          gmail: row.gmail,
          nationalId: row.nationalId,
          phone: row.phone,
          role: row.role,
          leaveQuotaAnnual: row.leaveQuotaAnnual,
          leaveQuotaPersonal: row.leaveQuotaPersonal,
        });
        successCount++;
      } catch (err) {
        errors.push(`${row.fullName} (${row.gmail}): ${formatAppError(err, 'นำเข้าไม่สำเร็จ')}`);
      }
    }

    setSheetImporting(false);
    setSheetProgress(null);

    if (errors.length === 0) {
      setShowSheetImport(false);
      setSheetRawText('');
      onFeedback('ok', `นำเข้าข้อมูลข้าราชการ/พนักงานจาก Google Sheet สำเร็จทั้งหมด ${successCount} ราย`);
    } else {
      onFeedback(
        successCount > 0 ? 'ok' : 'err',
        `นำเข้าสำเร็จ ${successCount} ราย, ไม่สำเร็จ ${errors.length} ราย (${errors[0]})`
      );
    }
  }

  async function handleCreateAdminSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await adminCreateAdminUsernameAccount({
        username: admUsername,
        password: admPassword,
        fullName: admFullName,
        position: admPosition,
        department: admDept,
      });
      setShowCreateAdmin(false);
      setAdmUsername('');
      setAdmPassword('');
      setAdmFullName('');
      onFeedback('ok', 'สร้างบัญชีผู้ดูแลระบบ (Username + Password) เรียบร้อยแล้ว');
    } catch (err) {
      onFeedback('err', formatAppError(err, 'สร้างบัญชี Admin ไม่สำเร็จ'));
    } finally {
      setBusy(false);
    }
  }

  function openEditStaff(s: StaffMember) {
    setEditingStaff(s);
    setStFullName(s.fullName);
    setStPosition(s.position);
    setStDept(s.department);
    setStRole(s.role);
    setStPhone(s.phone === '-' ? '' : s.phone);
    setStQuotaAnnual(String(s.leaveQuotaAnnual));
    setStQuotaPersonal(String(s.leaveQuotaPersonal));
    setStStatus(s.status);
  }

  async function handleSaveStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!editingStaff) return;
    setBusy(true);
    try {
      await adminUpdateStaffProfile(editingStaff.id, {
        fullName: stFullName,
        position: stPosition,
        department: stDept,
        role: stRole,
        leaveQuotaAnnual: Number(stQuotaAnnual),
        leaveQuotaPersonal: Number(stQuotaPersonal),
        status: stStatus,
        phone: stPhone,
        gmail: editingStaff.gmail,
      });
      setEditingStaff(null);
      onFeedback('ok', `อัปเดตข้อมูลและสิทธิ์ของ ${stFullName} เรียบร้อยแล้ว`);
    } catch (err) {
      onFeedback('err', formatAppError(err, 'อัปเดตข้อมูลเจ้าหน้าที่ไม่สำเร็จ'));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTax(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await createTaxAssessment({
        taxpayerName: newTaxName,
        citizenId: newTaxCid,
        address: newTaxAddr,
        category: newTaxCat,
        amount: Number(newTaxAmount),
        existingCount: taxes.length,
      });
      setShowCreateTax(false);
      setNewTaxName('');
      setNewTaxCid('');
      setNewTaxAddr('');
      onFeedback('ok', 'สร้างรายการประเมินภาษีในฐานข้อมูลเรียบร้อยแล้ว');
    } catch (err) {
      onFeedback('err', formatAppError(err, 'สร้างรายการภาษีไม่สำเร็จ'));
    } finally {
      setBusy(false);
    }
  }

  function openEditTax(t: TaxRecord) {
    setEditingTax(t);
    setTxName(t.taxpayerName);
    setTxAddr(t.address);
    setTxCat(t.category);
    setTxYear(t.fiscalYear);
    setTxAmount(String(t.amount));
    setTxDue(t.dueDate);
  }

  async function handleSaveTax(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTax) return;
    setBusy(true);
    try {
      await adminUpdateTaxRecord(editingTax, {
        taxpayerName: txName,
        address: txAddr,
        category: txCat,
        fiscalYear: txYear,
        amount: Number(txAmount),
        dueDate: txDue,
      });
      setEditingTax(null);
      onFeedback('ok', `อัปเดตข้อมูลภาษี ${editingTax.referenceNo} เรียบร้อยแล้ว`);
    } catch (err) {
      onFeedback('err', formatAppError(err, 'อัปเดตข้อมูลภาษีไม่สำเร็จ'));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await adminCreateMeetingRoom({
        name: rmName,
        floor: rmFloor,
        capacity: Number(rmCapacity),
        equipment: rmEquip,
      });
      setShowCreateRoom(false);
      setRmName('');
      setRmFloor('');
      setRmEquip('');
      onFeedback('ok', 'เพิ่มห้องประชุมใหม่เข้าระบบเรียบร้อยแล้ว');
    } catch (err) {
      onFeedback('err', formatAppError(err, 'เพิ่มห้องประชุมไม่สำเร็จ'));
    } finally {
      setBusy(false);
    }
  }

  async function executePendingDelete() {
    if (!pendingDelete) return;
    setBusy(true);
    try {
      await pendingDelete.onConfirm();
      setPendingDelete(null);
    } catch (err) {
      onFeedback('err', formatAppError(err, 'ลบข้อมูลไม่สำเร็จ'));
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePortalConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingPortal(true);
    try {
      await adminSaveCitizenPortalConfig(portalDraft, currentStaff.fullName);
      onFeedback('ok', 'บันทึกและอัปเดตข้อมูลหน้าให้บริการประชาชนเรียบร้อยแล้ว (แสดงผลทันที)');
    } catch (err) {
      onFeedback('err', formatAppError(err, 'บันทึกข้อมูลหน้าประชาชนไม่สำเร็จ'));
    } finally {
      setSavingPortal(false);
    }
  }

  function updateDivisionField(
    index: number,
    field: keyof DivisionContactItem,
    value: string
  ) {
    setPortalDraft((prev) => ({
      ...prev,
      divisions: prev.divisions.map((div, idx) =>
        idx === index ? { ...div, [field]: value } : div
      ),
    }));
  }

  function addDivisionContact() {
    setPortalDraft((prev) => {
      if (prev.divisions.length >= 15) return prev;
      return {
        ...prev,
        divisions: [
          ...prev.divisions,
          {
            department: 'หน่วยงานเพิ่มเติม',
            scope: 'ระบุขอบเขตงานบริการประชาชน',
            phone: prev.centralPhone || '056-261-100',
            extension: 'ต่อภายใน',
            hours: 'จันทร์–ศุกร์ 08:30–16:30 น.',
          },
        ],
      };
    });
  }

  function removeDivisionContact(index: number) {
    setPortalDraft((prev) => {
      if (prev.divisions.length <= 1) return prev;
      return {
        ...prev,
        divisions: prev.divisions.filter((_, idx) => idx !== index),
      };
    });
  }

  function openEditComplaint(c: Complaint) {
    setEditingComplaint(c);
    setCmpEditStatus(c.status);
    setCmpEditDept(c.assignedDepartment);
    setCmpEditOfficer(c.assignedOfficer ?? '');
    setCmpEditNote(c.resolutionNote ?? '');
  }

  async function handleSaveComplaintEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingComplaint) return;
    setBusy(true);
    try {
      await updateStaffComplaint(
        editingComplaint,
        {
          status: cmpEditStatus,
          assignedDepartment: cmpEditDept,
          assignedOfficer: cmpEditOfficer,
          resolutionNote: cmpEditNote,
        },
        currentStaff.fullName,
        currentStaff.id
      );
      setEditingComplaint(null);
      onFeedback('ok', `อัปเดตคำร้องเรียน ${editingComplaint.trackingCode} เรียบร้อยแล้ว`);
    } catch (err) {
      onFeedback('err', formatAppError(err, 'อัปเดตคำร้องเรียนไม่สำเร็จ'));
    } finally {
      setBusy(false);
    }
  }

  const tabs: { id: AdminDatasetTab; label: string; count?: number; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'staff', label: 'บุคลากร & Google Sheet', count: staffDirectory.length, icon: Users },
    { id: 'citizen_portal', label: 'แก้ไขหน้าประชาชน', icon: Globe },
    { id: 'admins', label: 'บัญชี Admin (Username)', count: adminUsernames.length, icon: KeyRound },
    { id: 'taxes', label: 'ฐานข้อมูลภาษี & ค่าธรรมเนียม', count: taxes.length, icon: Database },
    { id: 'complaints', label: 'จัดการคำร้องเรียน', count: complaints.length, icon: ShieldCheck },
    {
      id: 'operations',
      label: 'ข้อมูลงาน / เอกสาร / ลา / คลัง / ห้อง',
      count: tasks.length + documents.length + leaves.length + assets.length + meetingRooms.length + meetings.length,
      icon: Building2,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#9E7B16]">
            <ShieldCheck className="w-4 h-4" />
            <span>ศูนย์ควบคุมฐานข้อมูลเฉพาะผู้ดูแลระบบ (Admin Only) · {currentStaff.fullName}</span>
          </div>
          <h2 className="text-xl font-bold text-[#0F294A] mt-1">
            จัดการฐานข้อมูลบุคลากร ข้าราชการ และนำเข้าจาก Google Sheet
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            เฉพาะ Admin เท่านั้นที่เพิ่ม แก้ไข ลบข้อมูลบุคลากร (กำหนด Gmail + เลขบัตรประชาชน 13 หลัก) และตั้งค่าบัญชีผู้ดูแลระบบได้
          </p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0 text-right">
          <div className="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl">
            <div className="text-[11px] text-slate-500">บุคลากร</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#0F294A]">{staffDirectory.length}</div>
          </div>
          <div className="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl">
            <div className="text-[11px] text-slate-500">บัญชี Admin</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#0F294A]">{adminUsernames.length}</div>
          </div>
          <div className="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl">
            <div className="text-[11px] text-slate-500">รายการภาษี</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#0F294A]">{taxes.length}</div>
          </div>
          <div className="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl">
            <div className="text-[11px] text-slate-500">คำร้องเรียน</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#0F294A]">{complaints.length}</div>
          </div>
        </div>
      </div>

      {/* Dataset Navigation + Search Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTab(t.id);
                  setSearchQuery('');
                }}
                className={`min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active ? 'bg-[#0F294A] text-white' : 'text-slate-700 hover:text-[#0F294A]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
                {typeof t.count === 'number' && (
                  <span className={`font-mono tabular-nums ${active ? 'text-[#D8B44B]' : 'text-slate-500'}`}>
                    ({t.count})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {activeTab !== 'citizen_portal' ? (
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาข้อมูลในหมวดที่เลือก..."
                className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A]"
              />
            </div>
          ) : (
            <div className="text-xs text-slate-600">
              แก้ไขข้อความหัวเว็บ ประกาศด่วน เบอร์โทร/อีเมล/LINE ขององค์กร ข้อมูล PromptPay และเบอร์ติดต่อเจ้าหน้าที่รายกองได้ทันที
            </div>
          )}

          {activeTab === 'staff' && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    'takhli-staff-template.csv',
                    ['รหัสพนักงาน', 'ชื่อ-นามสกุล', 'ตำแหน่ง', 'กอง/ฝ่าย', 'Gmail', 'เลขประชาชน13หลัก', 'เบอร์โทร', 'สิทธิ์', 'วันลาพักผ่อน', 'วันลากิจ'],
                    [
                      ['TK-002', 'นางสาวสายฝน รักษาการ', 'นักทรัพยากรบุคคลชำนาญการ', 'สำนักปลัด', 'saifon.takhli@gmail.com', '1600400123456', '081-234-5678', 'officer', 15, 10],
                    ]
                  )
                }
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>โหลดไฟล์แม่แบบ CSV</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSheetImport(true)}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#C59B27] hover:bg-[#D8B44B] text-[#091B33] text-xs font-bold rounded-lg cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>นำเข้าจาก Google Sheet / CSV</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCreateStaff(true)}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F294A] hover:bg-[#163A66] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <UserPlus className="w-4 h-4 text-[#D8B44B]" />
                <span>+ เพิ่มบุคลากรใหม่</span>
              </button>
            </div>
          )}

          {activeTab === 'admins' && (
            <button
              type="button"
              onClick={() => setShowCreateAdmin(true)}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F294A] hover:bg-[#163A66] text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#D8B44B]" />
              <span>เพิ่มบัญชี Admin (Username / Password)</span>
            </button>
          )}

          {activeTab === 'taxes' && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `takhli-taxes-${new Date().toISOString().slice(0, 10)}.csv`,
                    ['รหัสอ้างอิง', 'ผู้เสียภาษี', 'เลขบัตร(ปกปิด)', 'ประเภท', 'ปีงบประมาณ', 'จำนวนเงิน', 'สถานะ', 'เลขใบเสร็จ'],
                    filteredTaxes.map((t) => [
                      t.referenceNo,
                      t.taxpayerName,
                      t.citizenIdMasked,
                      t.category,
                      t.fiscalYear,
                      t.amount,
                      t.status === 'paid' ? 'ชำระแล้ว' : 'รอชำระ',
                      t.receiptNo ?? '-',
                    ])
                  )
                }
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>ส่งออก CSV</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCreateTax((v) => !v)}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F294A] hover:bg-[#163A66] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#D8B44B]" />
                <span>เพิ่มรายการภาษี</span>
              </button>
            </div>
          )}

          {activeTab === 'complaints' && (
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  `takhli-complaints-${new Date().toISOString().slice(0, 10)}.csv`,
                  ['เลขที่เรื่อง', 'หมวดหมู่', 'หัวข้อ', 'หมู่บ้าน', 'กองรับผิดชอบ', 'ความเร่งด่วน', 'สถานะ', 'ผู้แจ้ง', 'วันที่แจ้ง'],
                  filteredComplaints.map((c) => [
                    c.trackingCode,
                    c.category,
                    c.title,
                    c.village,
                    c.assignedDepartment,
                    c.urgency,
                    c.status,
                    c.reporterName,
                    c.createdAt,
                  ])
                )
              }
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>ส่งออก CSV คำร้องเรียน</span>
            </button>
          )}
        </div>

        {/* Create Tax Form */}
        {activeTab === 'taxes' && showCreateTax && (
          <form onSubmit={handleCreateTax} className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="text-sm font-bold text-[#0F294A]">เพิ่มรายการประเมินภาษี / ค่าธรรมเนียมใหม่</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input
                type="text"
                required
                maxLength={140}
                value={newTaxName}
                onChange={(e) => setNewTaxName(e.target.value)}
                placeholder="ชื่อผู้เสียภาษี / นิติบุคคล"
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
              <input
                type="text"
                required
                value={newTaxCid}
                onChange={(e) => setNewTaxCid(e.target.value)}
                placeholder="เลขประจำตัวประชาชน 13 หลัก"
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono"
              />
              <select
                value={newTaxCat}
                onChange={(e) => setNewTaxCat(e.target.value as TaxCategory)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="ภาษีที่ดินและสิ่งปลูกสร้าง">ภาษีที่ดินและสิ่งปลูกสร้าง</option>
                <option value="ภาษีป้าย">ภาษีป้าย</option>
                <option value="ค่าธรรมเนียมเก็บขนขยะมูลฝอย">ค่าธรรมเนียมเก็บขนขยะมูลฝอย</option>
                <option value="ค่าธรรมเนียมใบอนุญาต/อื่นๆ">ค่าธรรมเนียมใบอนุญาต / อื่นๆ</option>
              </select>
              <input
                type="text"
                required
                maxLength={250}
                value={newTaxAddr}
                onChange={(e) => setNewTaxAddr(e.target.value)}
                placeholder="ที่อยู่ในเขตตำบลตาคลี"
                className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
              <input
                type="number"
                min={1}
                step="0.01"
                required
                value={newTaxAmount}
                onChange={(e) => setNewTaxAmount(e.target.value)}
                placeholder="ยอดเงิน (บาท)"
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateTax(false)}
                className="px-4 py-2 border border-slate-300 text-xs font-medium rounded-lg cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 bg-[#0F294A] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                บันทึกรายการภาษี
              </button>
            </div>
          </form>
        )}

        {/* TAB 1: STAFF & GOOGLE SHEET */}
        {activeTab === 'staff' && (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">รหัส</th>
                  <th className="py-3 px-4">ชื่อ-ตำแหน่ง</th>
                  <th className="py-3 px-4">กอง / ฝ่าย</th>
                  <th className="py-3 px-4">Gmail / เลขบัตร / เบอร์โทร</th>
                  <th className="py-3 px-4">สิทธิ์ระบบ</th>
                  <th className="py-3 px-4 text-right">โควตาลา (พักผ่อน/กิจ)</th>
                  <th className="py-3 px-4 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {mergedStaff.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      ไม่พบข้อมูลเจ้าหน้าที่ตามเงื่อนไขที่ค้นหา
                    </td>
                  </tr>
                ) : (
                  mergedStaff.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-xs text-[#0F294A] font-semibold tabular-nums">
                        {s.employeeCode}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{s.fullName}</div>
                        <div className="text-xs text-slate-500">{s.position}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">{s.department}</td>
                      <td className="py-3 px-4">
                        <div className="text-xs font-mono text-slate-800">{s.gmail}</div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums">
                          {s.nationalIdMasked ? `ID: ${s.nationalIdMasked} · ` : ''}
                          {s.phone}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold text-[#0F294A]">
                        {ROLE_LABEL[s.role]} · {s.status === 'active' ? 'ปฏิบัติงาน' : 'ลา'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                        {s.leaveQuotaAnnual - s.leaveUsedAnnual}/{s.leaveQuotaAnnual} ·{' '}
                        {s.leaveQuotaPersonal - s.leaveUsedPersonal}/{s.leaveQuotaPersonal}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditStaff(s)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 hover:bg-slate-50 text-[#0F294A] text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>แก้ไข</span>
                          </button>
                          {s.id !== currentStaff.id && (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingDelete({
                                  label: `ข้อมูลพนักงาน ${s.fullName} (${s.gmail})`,
                                  onConfirm: async () => {
                                    await adminDeleteStaffProfile(s.id);
                                    onFeedback('ok', `ลบข้อมูลบุคลากร ${s.fullName} เรียบร้อยแล้ว`);
                                  },
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-200 hover:bg-red-50 text-red-700 text-xs font-semibold rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 2: ADMIN USERNAME/PASSWORD ACCOUNTS */}
        {activeTab === 'admins' && (
          <div className="space-y-4">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-700 leading-relaxed">
              ผู้ดูแลระบบ (Admin) สามารถเข้าสู่ระบบด้วย <strong>Username และ Password</strong> ได้จากหน้าเข้าสู่ระบบ
              โดยบัญชีพนักงานทั่วไปจะเข้าด้วย Gmail + เลขบัตรประชาชน 13 หลักเท่านั้น และไม่สามารถเห็นเมนู Admin ได้
            </div>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Username</th>
                    <th className="py-3 px-4">ชื่อผู้ดูแลระบบ</th>
                    <th className="py-3 px-4">อัปเดตล่าสุด</th>
                    <th className="py-3 px-4 text-right">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {adminUsernames.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-slate-500">
                        ยังไม่มีบัญชี Username สำหรับ Admin (กดปุ่มเพิ่มบัญชี Admin ด้านบน)
                      </td>
                    </tr>
                  ) : (
                    adminUsernames.map((item) => (
                      <tr key={item.username} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono font-bold text-[#0F294A]">{item.username}</td>
                        <td className="py-3 px-4 font-medium text-slate-900">{item.displayName || '-'}</td>
                        <td className="py-3 px-4 text-xs font-mono text-slate-500 tabular-nums">
                          {formatThaiDateTime(item.updatedAt)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {item.ownerUid !== currentStaff.id ? (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingDelete({
                                  label: `Username Admin "${item.username}"`,
                                  onConfirm: async () => {
                                    await adminDeleteAdminUsername(item.username);
                                    onFeedback('ok', `ยกเลิก Username "${item.username}" เรียบร้อยแล้ว`);
                                  },
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-200 hover:bg-red-50 text-red-700 text-xs font-semibold rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>ลบสิทธิ์</span>
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">บัญชีปัจจุบัน</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB: CITIZEN PORTAL CONTENT & CONTACT EDITOR */}
        {activeTab === 'citizen_portal' && (
          <form onSubmit={handleSavePortalConfig} className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-700">
                <div className="font-bold text-[#0F294A] text-sm">
                  ตั้งค่าและอัปเดตข้อมูลหน้าให้บริการประชาชน
                </div>
                <div className="mt-0.5">
                  {portalDraft.updatedAt
                    ? `อัปเดตล่าสุดเมื่อ ${formatThaiDateTime(portalDraft.updatedAt)} โดย ${portalDraft.updatedByName ?? 'Admin'}`
                    : 'กำลังใช้ข้อมูลมาตรฐานขององค์กร (กดบันทึกเพื่อเผยแพร่ข้อมูลที่ปรับปรุง)'}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setPortalDraft(DEFAULT_CITIZEN_PORTAL_CONFIG)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>คืนค่าเริ่มต้น</span>
                </button>
                <button
                  type="submit"
                  disabled={savingPortal}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-5 py-2 bg-[#0F294A] hover:bg-[#163A66] disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Save className="w-4 h-4 text-[#D8B44B]" />
                  <span>{savingPortal ? 'กำลังบันทึก...' : 'บันทึกและอัปเดตหน้าประชาชน'}</span>
                </button>
              </div>
            </div>

            {/* Section 1: Announcement & Hero */}
            <div className="border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="text-sm font-bold text-[#0F294A] pb-2 border-b border-slate-200">
                1. ข้อความประกาศด่วน & แบนเนอร์หน้าแรก
              </div>

              <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 space-y-3">
                <label className="inline-flex items-center gap-2.5 text-sm font-semibold text-[#0F294A] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={portalDraft.announcementEnabled}
                    onChange={(e) =>
                      setPortalDraft((prev) => ({ ...prev, announcementEnabled: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#0F294A]"
                  />
                  <span>แสดงแถบประกาศแจ้งเตือนด่วนด้านบนสุดของหน้าประชาชน</span>
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={portalDraft.announcementText}
                  onChange={(e) =>
                    setPortalDraft((prev) => ({ ...prev, announcementText: e.target.value }))
                  }
                  placeholder="เช่น ขอเชิญประชาชนชำระภาษีที่ดินและสิ่งปลูกสร้าง ประจำปี 2569 ภายในวันที่ 30 ธันวาคม 2569"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ชื่อหน่วยงาน (หัวเว็บ & ท้ายเว็บ)</label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={portalDraft.organizationName}
                    onChange={(e) =>
                      setPortalDraft((prev) => ({ ...prev, organizationName: e.target.value }))
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">คำบรรยายที่ตั้ง (อำเภอ / จังหวัด)</label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={portalDraft.locationSubtitle}
                    onChange={(e) =>
                      setPortalDraft((prev) => ({ ...prev, locationSubtitle: e.target.value }))
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">หัวข้อหลักหน้าประชาชน (Hero Title)</label>
                  <input
                    type="text"
                    required
                    maxLength={200}
                    value={portalDraft.heroTitle}
                    onChange={(e) => setPortalDraft((prev) => ({ ...prev, heroTitle: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">คำอธิบายบริการหน้าแรก</label>
                  <textarea
                    rows={2}
                    required
                    maxLength={500}
                    value={portalDraft.heroSubtitle}
                    onChange={(e) => setPortalDraft((prev) => ({ ...prev, heroSubtitle: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ข้อความกำกับภาพแบนเนอร์ (บรรทัดบน)</label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={portalDraft.heroBadgeText}
                    onChange={(e) =>
                      setPortalDraft((prev) => ({ ...prev, heroBadgeText: e.target.value }))
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ข้อความกำกับภาพแบนเนอร์ (บรรทัดหลัก)</label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={portalDraft.heroSubCaption}
                    onChange={(e) =>
                      setPortalDraft((prev) => ({ ...prev, heroSubCaption: e.target.value }))
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Office Contacts */}
            <div className="border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="text-sm font-bold text-[#0F294A] pb-2 border-b border-slate-200">
                2. ข้อมูลติดต่อสำนักงานกลาง & ช่องทางออนไลน์
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1">ที่ตั้งสำนักงาน</label>
                  <input
                    type="text"
                    required
                    maxLength={250}
                    value={portalDraft.officeAddress}
                    onChange={(e) =>
                      setPortalDraft((prev) => ({ ...prev, officeAddress: e.target.value }))
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">เบอร์โทรศัพท์สำนักงานกลาง</label>
                  <input
                    type="text"
                    required
                    maxLength={32}
                    value={portalDraft.centralPhone}
                    onChange={(e) =>
                      setPortalDraft((prev) => ({ ...prev, centralPhone: e.target.value }))
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">สายด่วนฉุกเฉิน / ปภ. 24 ชม.</label>
                  <input
                    type="text"
                    required
                    maxLength={32}
                    value={portalDraft.emergencyPhone}
                    onChange={(e) =>
                      setPortalDraft((prev) => ({ ...prev, emergencyPhone: e.target.value }))
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">LINE Official Account</label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={portalDraft.lineId}
                    onChange={(e) => setPortalDraft((prev) => ({ ...prev, lineId: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">อีเมลองค์กร (E-mail)</label>
                  <input
                    type="email"
                    required
                    maxLength={120}
                    value={portalDraft.officialEmail}
                    onChange={(e) =>
                      setPortalDraft((prev) => ({ ...prev, officialEmail: e.target.value }))
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">วันและเวลาทำการ</label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={portalDraft.officeHours}
                    onChange={(e) =>
                      setPortalDraft((prev) => ({ ...prev, officeHours: e.target.value }))
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </div>

            {/* Section 3: Tax & PromptPay */}
            <div className="border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="text-sm font-bold text-[#0F294A] pb-2 border-b border-slate-200">
                3. ข้อมูลบัญชีรับชำระภาษี (PromptPay) และคำแนะนำประชาชน
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ชื่อบัญชีรับชำระ (PromptPay)</label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={portalDraft.promptPayAccountName}
                    onChange={(e) =>
                      setPortalDraft((prev) => ({ ...prev, promptPayAccountName: e.target.value }))
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">เลขประจำตัวผู้เสียภาษี / PromptPay ID</label>
                  <input
                    type="text"
                    required
                    maxLength={40}
                    value={portalDraft.promptPayNumber}
                    onChange={(e) =>
                      setPortalDraft((prev) => ({ ...prev, promptPayNumber: e.target.value }))
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">คำแนะนำในแท็บชำระภาษีและค่าธรรมเนียม</label>
                  <input
                    type="text"
                    maxLength={400}
                    value={portalDraft.taxGuideNote}
                    onChange={(e) =>
                      setPortalDraft((prev) => ({ ...prev, taxGuideNote: e.target.value }))
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </div>

            {/* Section 4: Divisions Contact Directory */}
            <div className="border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <div>
                  <div className="text-sm font-bold text-[#0F294A]">
                    4. ช่องทางติดต่อเจ้าหน้าที่แยกตามกอง / ฝ่าย ({portalDraft.divisions.length} หน่วยงาน)
                  </div>
                  <div className="text-xs text-slate-500">
                    ประชาชนจะเห็นรายการนี้ในแท็บ "ติดต่อเจ้าหน้าที่" และสามารถกดโทรออกหรือคัดลอกเบอร์ได้ทันที
                  </div>
                </div>
                <button
                  type="button"
                  onClick={addDivisionContact}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 hover:bg-slate-50 text-[#0F294A] text-xs font-semibold rounded-lg cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>เพิ่มช่องทางกอง/ฝ่าย</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {portalDraft.divisions.map((div, idx) => (
                  <div key={idx} className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#9E7B16]">หน่วยงานที่ {idx + 1}</span>
                      {portalDraft.divisions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeDivisionContact(idx)}
                          className="text-xs text-red-700 hover:underline cursor-pointer"
                        >
                          ลบรายการนี้
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={div.department}
                      onChange={(e) => updateDivisionField(idx, 'department', e.target.value)}
                      placeholder="ชื่อกอง / หน่วยงาน"
                      className="w-full min-h-[40px] px-3 py-1.5 text-sm font-semibold border border-slate-300 rounded-lg bg-white"
                    />
                    <textarea
                      rows={2}
                      maxLength={300}
                      value={div.scope}
                      onChange={(e) => updateDivisionField(idx, 'scope', e.target.value)}
                      placeholder="หน้าที่ความรับผิดชอบ / เรื่องที่ติดต่อได้"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        maxLength={32}
                        value={div.phone}
                        onChange={(e) => updateDivisionField(idx, 'phone', e.target.value)}
                        placeholder="เบอร์โทร 056-261-xxx"
                        className="w-full min-h-[40px] px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                      />
                      <input
                        type="text"
                        maxLength={60}
                        value={div.extension}
                        onChange={(e) => updateDivisionField(idx, 'extension', e.target.value)}
                        placeholder="เบอร์ต่อภายใน"
                        className="w-full min-h-[40px] px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                    <input
                      type="text"
                      maxLength={120}
                      value={div.hours}
                      onChange={(e) => updateDivisionField(idx, 'hours', e.target.value)}
                      placeholder="เวลาทำการของกอง"
                      className="w-full min-h-[40px] px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingPortal}
                className="min-h-[48px] inline-flex items-center gap-2 px-6 py-2.5 bg-[#0F294A] hover:bg-[#163A66] disabled:opacity-60 text-white text-sm font-semibold rounded-xl cursor-pointer"
              >
                <Save className="w-4 h-4 text-[#D8B44B]" />
                <span>{savingPortal ? 'กำลังอัปเดตฐานข้อมูล...' : 'บันทึกการอัปเดตหน้าประชาชนทันที'}</span>
              </button>
            </div>
          </form>
        )}

        {/* TAB 3: TAXES & FEES */}
        {activeTab === 'taxes' && (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">รหัสอ้างอิง</th>
                  <th className="py-3 px-4">ผู้เสียภาษี</th>
                  <th className="py-3 px-4">ประเภท / ปีงบ</th>
                  <th className="py-3 px-4 text-right">จำนวนเงิน</th>
                  <th className="py-3 px-4">สถานะ</th>
                  <th className="py-3 px-4 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredTaxes.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      ไม่พบข้อมูลภาษีตามเงื่อนไขที่ค้นหา
                    </td>
                  </tr>
                ) : (
                  filteredTaxes.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-xs text-[#0F294A] font-semibold tabular-nums">
                        {t.referenceNo}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{t.taxpayerName}</div>
                        <div className="text-xs text-slate-500">
                          {t.citizenIdMasked} · {t.address}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {t.category} · ปี {t.fiscalYear}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {formatBaht(t.amount)}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {t.status === 'paid' ? (
                          <span className="text-emerald-800 font-semibold">
                            ชำระแล้ว ({t.receiptNo ?? '-'})
                          </span>
                        ) : (
                          <span className="text-amber-800 font-semibold">รอชำระ ({t.dueDate})</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditTax(t)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 hover:bg-slate-50 text-[#0F294A] text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>แก้ไข</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                label: `รายการภาษี ${t.referenceNo} (${t.taxpayerName})`,
                                onConfirm: async () => {
                                  await adminDeleteTaxRecord(t.id);
                                  onFeedback('ok', `ลบรายการภาษี ${t.referenceNo} เรียบร้อยแล้ว`);
                                },
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-200 hover:bg-red-50 text-red-700 text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ลบ</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 4: COMPLAINTS */}
        {activeTab === 'complaints' && (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">เลขที่เรื่อง</th>
                  <th className="py-3 px-4">เรื่องร้องเรียน & พื้นที่</th>
                  <th className="py-3 px-4">ผู้แจ้ง / เบอร์ติดต่อ</th>
                  <th className="py-3 px-4">หน่วยงาน / สถานะ</th>
                  <th className="py-3 px-4 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredComplaints.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      ไม่พบข้อมูลคำร้องเรียน
                    </td>
                  </tr>
                ) : (
                  filteredComplaints.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-xs text-[#0F294A] font-semibold tabular-nums">
                        {c.trackingCode}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{c.title}</div>
                        <div className="text-xs text-slate-500">
                          {c.category} · {c.village}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        <div>{c.reporterName}</div>
                        <div className="font-mono text-slate-500 tabular-nums">{c.reporterPhone}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        <div>{c.assignedDepartment}</div>
                        <div className="text-slate-500">
                          {c.status} · {formatThaiDateTime(c.updatedAt)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditComplaint(c)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 hover:bg-slate-50 text-[#0F294A] text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>แก้ไขสถานะ</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                label: `คำร้องเรียน ${c.trackingCode} (${c.title})`,
                                onConfirm: async () => {
                                  await adminDeleteComplaint(c.id);
                                  onFeedback('ok', `ลบคำร้องเรียน ${c.trackingCode} ทั้ง 2 ส่วนเรียบร้อยแล้ว`);
                                },
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-200 hover:bg-red-50 text-red-700 text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ลบถาวร</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 5: OPERATIONS DATA */}
        {activeTab === 'operations' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['tasks', `งานภายใน (${tasks.length})`],
                    ['documents', `เอกสารอนุมัติ (${documents.length})`],
                    ['leaves', `ใบลา (${leaves.length})`],
                    ['assets', `ทรัพย์สิน/วัสดุ (${assets.length})`],
                    ['meeting_rooms', `ห้องประชุม (${meetingRooms.length})`],
                    ['meetings', `การจองห้อง (${meetings.length})`],
                    ['notifications', `แจ้งเตือน (${notifications.length})`],
                  ] as [OpsSubCollection, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setOpsSub(key)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                      opsSub === key
                        ? 'bg-[#0F294A] text-white border-[#0F294A]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {opsSub === 'meeting_rooms' && (
                <button
                  type="button"
                  onClick={() => setShowCreateRoom((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F294A] text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#D8B44B]" />
                  <span>เพิ่มห้องประชุมใหม่</span>
                </button>
              )}
            </div>

            {opsSub === 'meeting_rooms' && showCreateRoom && (
              <form onSubmit={handleCreateRoom} className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={rmName}
                    onChange={(e) => setRmName(e.target.value)}
                    placeholder="ชื่อห้องประชุม"
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  />
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={rmFloor}
                    onChange={(e) => setRmFloor(e.target.value)}
                    placeholder="ชั้น / อาคาร"
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  />
                  <input
                    type="number"
                    min={1}
                    max={500}
                    required
                    value={rmCapacity}
                    onChange={(e) => setRmCapacity(e.target.value)}
                    placeholder="ความจุ (คน)"
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono"
                  />
                  <input
                    type="text"
                    required
                    maxLength={240}
                    value={rmEquip}
                    onChange={(e) => setRmEquip(e.target.value)}
                    placeholder="อุปกรณ์ในห้อง"
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateRoom(false)}
                    className="px-3.5 py-1.5 border border-slate-300 text-xs rounded-lg cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-1.5 bg-[#0F294A] text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    บันทึกห้องประชุม
                  </button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">รหัส / หมวด</th>
                    <th className="py-3 px-4">รายละเอียดรายการ</th>
                    <th className="py-3 px-4">สถานะ / ผู้รับผิดชอบ</th>
                    <th className="py-3 px-4 text-right">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {opsSub === 'tasks' &&
                    tasks.map((item) => (
                      <tr key={item.id}>
                        <td className="py-3 px-4 font-mono text-xs text-[#0F294A]">{item.code}</td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{item.title}</div>
                          <div className="text-xs text-slate-500">{item.department}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 font-mono tabular-nums">
                          {item.status} ({item.progress}%) · {item.assigneeName}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                label: `งาน ${item.code} (${item.title})`,
                                onConfirm: async () => {
                                  await adminDeleteRecord('tasks', item.id);
                                  onFeedback('ok', `ลบงาน ${item.code} แล้ว`);
                                },
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-200 text-red-700 text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ลบ</span>
                          </button>
                        </td>
                      </tr>
                    ))}

                  {opsSub === 'documents' &&
                    documents.map((item) => (
                      <tr key={item.id}>
                        <td className="py-3 px-4 font-mono text-xs text-[#0F294A]">{item.docNumber}</td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{item.title}</div>
                          <div className="text-xs text-slate-500">
                            {item.docType} · {item.department}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700">
                          {item.status} · {item.requesterName}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                label: `เอกสาร ${item.docNumber}`,
                                onConfirm: async () => {
                                  await adminDeleteRecord('documents', item.id);
                                  onFeedback('ok', `ลบเอกสาร ${item.docNumber} แล้ว`);
                                },
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-200 text-red-700 text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ลบ</span>
                          </button>
                        </td>
                      </tr>
                    ))}

                  {opsSub === 'leaves' &&
                    leaves.map((item) => (
                      <tr key={item.id}>
                        <td className="py-3 px-4 text-xs font-semibold text-[#0F294A]">{item.leaveType}</td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{item.staffName}</div>
                          <div className="text-xs text-slate-500">
                            {formatThaiDate(item.startDate)} – {formatThaiDate(item.endDate)} ({item.days} วัน)
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700">
                          {item.status} · {item.department}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                label: `ใบลาของ ${item.staffName}`,
                                onConfirm: async () => {
                                  await adminDeleteRecord('leaves', item.id);
                                  onFeedback('ok', 'ลบใบลาเรียบร้อยแล้ว');
                                },
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-200 text-red-700 text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ลบ</span>
                          </button>
                        </td>
                      </tr>
                    ))}

                  {opsSub === 'assets' &&
                    assets.map((item) => (
                      <tr key={item.id}>
                        <td className="py-3 px-4 font-mono text-xs text-[#0F294A]">{item.assetCode}</td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{item.name}</div>
                          <div className="text-xs text-slate-500">
                            {item.category} · {item.location}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 font-mono tabular-nums">
                          คงเหลือ {item.availableQuantity}/{item.totalQuantity} {item.unit} · {item.condition}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                label: `ทรัพย์สิน ${item.assetCode} (${item.name})`,
                                onConfirm: async () => {
                                  await adminDeleteRecord('assets', item.id);
                                  onFeedback('ok', `ลบรายการ ${item.assetCode} แล้ว`);
                                },
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-200 text-red-700 text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ลบ</span>
                          </button>
                        </td>
                      </tr>
                    ))}

                  {opsSub === 'meeting_rooms' &&
                    meetingRooms.map((item) => (
                      <tr key={item.id}>
                        <td className="py-3 px-4 font-mono text-xs text-[#0F294A]">{item.id}</td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{item.name}</div>
                          <div className="text-xs text-slate-500">
                            {item.floor} · {item.equipment}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 font-mono tabular-nums">
                          รองรับ {item.capacity} คน
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                label: `ห้องประชุม ${item.name}`,
                                onConfirm: async () => {
                                  await adminDeleteRecord('meeting_rooms', item.id);
                                  onFeedback('ok', `ลบห้องประชุม ${item.name} แล้ว`);
                                },
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-200 text-red-700 text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ลบ</span>
                          </button>
                        </td>
                      </tr>
                    ))}

                  {opsSub === 'meetings' &&
                    meetings.map((item) => (
                      <tr key={item.id}>
                        <td className="py-3 px-4 font-mono text-xs text-[#0F294A] tabular-nums">{item.date}</td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{item.title}</div>
                          <div className="text-xs text-slate-500">
                            {item.roomName} · {item.startTime}–{item.endTime} น.
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700">
                          {item.status} · {item.organizerName}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                label: `การจองประชุม "${item.title}"`,
                                onConfirm: async () => {
                                  await adminDeleteRecord('meetings', item.id);
                                  onFeedback('ok', 'ลบรายการจองห้องประชุมแล้ว');
                                },
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-200 text-red-700 text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ลบ</span>
                          </button>
                        </td>
                      </tr>
                    ))}

                  {opsSub === 'notifications' &&
                    notifications.map((item) => (
                      <tr key={item.id}>
                        <td className="py-3 px-4 text-xs font-semibold text-[#0F294A]">{item.category}</td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{item.title}</div>
                          <div className="text-xs text-slate-500">{item.message}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700">
                          {item.targetDepartment} · {formatThaiDateTime(item.createdAt)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                label: `แจ้งเตือน "${item.title}"`,
                                onConfirm: async () => {
                                  await adminDeleteRecord('notifications', item.id);
                                  onFeedback('ok', 'ลบรายการแจ้งเตือนแล้ว');
                                },
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-200 text-red-700 text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ลบ</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Create Staff Modal */}
      {showCreateStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="bg-[#0F294A] px-6 py-4 flex items-center justify-between text-white">
              <span className="text-sm font-semibold">เพิ่มบัญชีพนักงาน / ข้าราชการใหม่</span>
              <button type="button" onClick={() => setShowCreateStaff(false)} className="p-1 text-slate-300">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateStaffSubmit} className="p-6 space-y-4 overflow-y-auto">
              <div className="text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 text-slate-700">
                ระบบจะสร้างบัญชีเข้าสู่ระบบด้วย <strong>Gmail + รหัสผ่านเป็นเลขประจำตัวประชาชน 13 หลัก</strong> ให้พนักงานคนนั้นทันที
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">รหัสพนักงาน</label>
                  <input
                    type="text"
                    placeholder="เช่น TK-012"
                    value={newEmpCode}
                    onChange={(e) => setNewEmpCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ชื่อ-นามสกุล *</label>
                  <input
                    type="text"
                    required
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ตำแหน่ง *</label>
                  <input
                    type="text"
                    required
                    value={newPosition}
                    onChange={(e) => setNewPosition(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">กอง / ส่วนราชการ</label>
                  <select
                    value={newDept}
                    onChange={(e) => setNewDept(e.target.value as DepartmentName)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {departments.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Gmail เข้าสู่ระบบ *</label>
                  <input
                    type="email"
                    required
                    placeholder="name@gmail.com"
                    value={newGmail}
                    onChange={(e) => setNewGmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">เลขประจำตัวประชาชน 13 หลัก *</label>
                  <input
                    type="text"
                    required
                    maxLength={13}
                    placeholder="1600400123456"
                    value={newNationalId}
                    onChange={(e) => setNewNationalId(e.target.value.replace(/\D/g, '').slice(0, 13))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">เบอร์โทรศัพท์</label>
                  <input
                    type="tel"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">บทบาท / สิทธิ์</label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as StaffRole)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="officer">เจ้าหน้าที่ปฏิบัติการ</option>
                    <option value="department_head">หัวหน้าส่วนราชการ</option>
                    <option value="executive">ผู้บริหาร / Admin</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">โควตาลาพักผ่อน (วัน)</label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={newQuotaAnnual}
                    onChange={(e) => setNewQuotaAnnual(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">โควตาลากิจ (วัน)</label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={newQuotaPersonal}
                    onChange={(e) => setNewQuotaPersonal(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateStaff(false)}
                  className="px-4 py-2 border border-slate-300 text-xs font-medium rounded-lg cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 bg-[#0F294A] text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {busy ? 'กำลังสร้างบัญชี...' : 'บันทึกและสร้างบัญชีพนักงาน'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Google Sheet / CSV Import Modal */}
      {showSheetImport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="bg-[#0F294A] px-6 py-4 flex items-center justify-between text-white">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-[#D8B44B]" />
                <span className="text-sm font-semibold">นำเข้าฐานข้อมูลข้าราชการจาก Google Sheet / CSV</span>
              </div>
              <button
                type="button"
                disabled={sheetImporting}
                onClick={() => setShowSheetImport(false)}
                className="p-1 text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 overflow-y-auto">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-700 space-y-1.5">
                <div className="font-bold text-[#0F294A]">เรียงคอลัมน์ใน Google Sheet ตามลำดับนี้:</div>
                <div className="font-mono text-[11px] bg-white border border-slate-200 rounded p-2 overflow-x-auto">
                  รหัสพนักงาน | ชื่อ-นามสกุล | ตำแหน่ง | กอง/ฝ่าย | Gmail | เลขประชาชน13หลัก | เบอร์โทร | สิทธิ์ (officer / department_head / executive) | วันลาพักผ่อน | วันลากิจ
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-7">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    วางลิงก์ Google Sheet (ที่ Publish เป็น CSV หรือตั้งค่าแชร์อ่านได้)
                  </label>
                  <input
                    type="url"
                    value={sheetCsvUrl}
                    onChange={(e) => setSheetCsvUrl(e.target.value)}
                    placeholder="https://docs.google.com/spreadsheets/d/..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div className="md:col-span-2">
                  <button
                    type="button"
                    onClick={() => void handleFetchGoogleSheetUrl()}
                    className="w-full px-3 py-2 bg-[#0F294A] text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    ดึงข้อมูลลิงก์
                  </button>
                </div>
                <div className="md:col-span-3">
                  <label className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>อัปโหลดไฟล์ .CSV</span>
                    <input type="file" accept=".csv,.tsv,text/csv" onChange={handleCsvFileUpload} className="hidden" />
                  </label>
                </div>
              </div>

              {sheetFetchError && (
                <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5">
                  {sheetFetchError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  หรือวางข้อมูลที่คัดลอกจาก Google Sheet โดยตรง (รองรับทั้ง Tab และ Comma)
                </label>
                <textarea
                  rows={5}
                  value={sheetRawText}
                  onChange={(e) => setSheetRawText(e.target.value)}
                  placeholder="TK-002,นางสาวสายฝน รักษาการ,นักทรัพยากรบุคคล,สำนักปลัด,saifon@gmail.com,1600400123456,0812345678,officer,15,10"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
              </div>

              {parsedSheetRows.length > 0 && (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 text-xs font-bold text-[#0F294A] flex justify-between">
                    <span>
                      ตรวจสอบข้อมูลก่อนนำเข้า: พร้อมนำเข้า {parsedSheetRows.filter((r) => r.valid).length} /{' '}
                      {parsedSheetRows.length} รายการ
                    </span>
                  </div>
                  <div className="max-h-52 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="py-2 px-3">รหัส</th>
                          <th className="py-2 px-3">ชื่อ-นามสกุล</th>
                          <th className="py-2 px-3">กอง/ฝ่าย</th>
                          <th className="py-2 px-3">Gmail</th>
                          <th className="py-2 px-3">สถานะ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {parsedSheetRows.map((r) => (
                          <tr key={`${r.rowIndex}-${r.gmail}`}>
                            <td className="py-2 px-3 font-mono">{r.employeeCode}</td>
                            <td className="py-2 px-3 font-semibold">{r.fullName || '-'}</td>
                            <td className="py-2 px-3">{r.department}</td>
                            <td className="py-2 px-3 font-mono">{r.gmail}</td>
                            <td className="py-2 px-3">
                              {r.valid ? (
                                <span className="text-emerald-700 font-semibold">พร้อมนำเข้า</span>
                              ) : (
                                <span className="text-red-700 font-semibold">{r.error}</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {sheetProgress && (
                <div className="text-xs font-semibold text-[#0F294A] bg-slate-100 px-4 py-2.5 rounded-lg">
                  {sheetProgress}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={sheetImporting}
                  onClick={() => setShowSheetImport(false)}
                  className="px-4 py-2 border border-slate-300 text-xs font-medium rounded-lg cursor-pointer"
                >
                  ปิด
                </button>
                <button
                  type="button"
                  disabled={sheetImporting || parsedSheetRows.filter((r) => r.valid).length === 0}
                  onClick={() => void handleRunSheetImport()}
                  className="px-5 py-2 bg-[#0F294A] disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {sheetImporting
                    ? 'กำลังสร้างบัญชีพนักงาน...'
                    : `ยืนยันนำเข้า (${parsedSheetRows.filter((r) => r.valid).length} รายการ)`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Admin Username Modal */}
      {showCreateAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
            <div className="bg-[#0F294A] px-6 py-4 flex items-center justify-between text-white">
              <span className="text-sm font-semibold">สร้างบัญชีผู้ดูแลระบบ (Username + Password)</span>
              <button type="button" onClick={() => setShowCreateAdmin(false)} className="p-1 text-slate-300">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateAdminSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Username *</label>
                <input
                  type="text"
                  required
                  placeholder="เช่น admin_takhli"
                  value={admUsername}
                  onChange={(e) => setAdmUsername(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Password (อย่างน้อย 8 ตัวอักษร) *</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={admPassword}
                  onChange={(e) => setAdmPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">ชื่อ-นามสกุลผู้ดูแล *</label>
                <input
                  type="text"
                  required
                  value={admFullName}
                  onChange={(e) => setAdmFullName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">ตำแหน่ง</label>
                <input
                  type="text"
                  value={admPosition}
                  onChange={(e) => setAdmPosition(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">สังกัด</label>
                <select
                  value={admDept}
                  onChange={(e) => setAdmDept(e.target.value as DepartmentName)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateAdmin(false)}
                  className="px-4 py-2 border border-slate-300 text-xs font-medium rounded-lg cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 bg-[#0F294A] text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {busy ? 'กำลังบันทึก...' : 'สร้างบัญชี Admin'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Staff Edit Modal */}
      {editingStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
            <div className="bg-[#0F294A] px-6 py-4 flex items-center justify-between text-white">
              <span className="text-sm font-semibold">แก้ไขข้อมูลและสิทธิ์ ({editingStaff.employeeCode})</span>
              <button type="button" onClick={() => setEditingStaff(null)} className="p-1 text-slate-300">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveStaff} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ชื่อ-นามสกุล</label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={stFullName}
                    onChange={(e) => setStFullName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ตำแหน่ง</label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={stPosition}
                    onChange={(e) => setStPosition(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">กอง / ส่วนราชการ</label>
                  <select
                    value={stDept}
                    onChange={(e) => setStDept(e.target.value as DepartmentName)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {departments.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">บทบาท / สิทธิ์ระบบ</label>
                  <select
                    value={stRole}
                    onChange={(e) => setStRole(e.target.value as StaffRole)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="executive">ผู้บริหาร / Admin สูงสุด</option>
                    <option value="department_head">หัวหน้าส่วนราชการ</option>
                    <option value="officer">เจ้าหน้าที่ปฏิบัติการ</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">เบอร์โทรศัพท์</label>
                  <input
                    type="text"
                    maxLength={32}
                    value={stPhone}
                    onChange={(e) => setStPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">สถานะปฏิบัติงาน</label>
                  <select
                    value={stStatus}
                    onChange={(e) => setStStatus(e.target.value as StaffMember['status'])}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="active">ปฏิบัติงาน</option>
                    <option value="on_leave">อยู่ระหว่างลา</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">โควตาลาพักผ่อน (วัน)</label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={stQuotaAnnual}
                    onChange={(e) => setStQuotaAnnual(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">โควตาลากิจ (วัน)</label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={stQuotaPersonal}
                    onChange={(e) => setStQuotaPersonal(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingStaff(null)}
                  className="px-4 py-2 border border-slate-300 text-xs font-medium rounded-lg cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 bg-[#0F294A] text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  บันทึกการเปลี่ยนแปลง
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Tax Edit Modal */}
      {editingTax && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
            <div className="bg-[#0F294A] px-6 py-4 flex items-center justify-between text-white">
              <span className="text-sm font-semibold">แก้ไขรายการภาษี ({editingTax.referenceNo})</span>
              <button type="button" onClick={() => setEditingTax(null)} className="p-1 text-slate-300">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveTax} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">ชื่อผู้เสียภาษี</label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={txName}
                    onChange={(e) => setTxName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">ที่อยู่</label>
                  <input
                    type="text"
                    required
                    maxLength={250}
                    value={txAddr}
                    onChange={(e) => setTxAddr(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ประเภทภาษี</label>
                  <select
                    value={txCat}
                    onChange={(e) => setTxCat(e.target.value as TaxCategory)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="ภาษีที่ดินและสิ่งปลูกสร้าง">ภาษีที่ดินและสิ่งปลูกสร้าง</option>
                    <option value="ภาษีป้าย">ภาษีป้าย</option>
                    <option value="ค่าธรรมเนียมเก็บขนขยะมูลฝอย">ค่าธรรมเนียมเก็บขนขยะมูลฝอย</option>
                    <option value="ค่าธรรมเนียมใบอนุญาต/อื่นๆ">ค่าธรรมเนียมใบอนุญาต / อื่นๆ</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ปีงบประมาณ</label>
                  <input
                    type="text"
                    required
                    maxLength={10}
                    value={txYear}
                    onChange={(e) => setTxYear(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    จำนวนเงิน (บาท) {editingTax.status === 'paid' && '— ชำระแล้วไม่สามารถแก้ยอดได้'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    disabled={editingTax.status === 'paid'}
                    value={txAmount}
                    onChange={(e) => setTxAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">กำหนดชำระ</label>
                  <input
                    type="date"
                    required
                    value={txDue}
                    onChange={(e) => setTxDue(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTax(null)}
                  className="px-4 py-2 border border-slate-300 text-xs font-medium rounded-lg cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 bg-[#0F294A] text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  บันทึกการแก้ไข
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin Complaint Edit Modal */}
      {editingComplaint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
            <div className="bg-[#0F294A] px-6 py-4 flex items-center justify-between text-white">
              <span className="text-sm font-semibold">
                อัปเดตสถานะคำร้องเรียน ({editingComplaint.trackingCode})
              </span>
              <button type="button" onClick={() => setEditingComplaint(null)} className="p-1 text-slate-300">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveComplaintEdit} className="p-6 space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700">
                <div className="font-bold text-[#0F294A]">{editingComplaint.title}</div>
                <div className="mt-0.5">{editingComplaint.village} · {editingComplaint.reporterName}</div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">สถานะล่าสุด</label>
                  <select
                    value={cmpEditStatus}
                    onChange={(e) => setCmpEditStatus(e.target.value as ComplaintStatus)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="received">รับเรื่องแล้ว</option>
                    <option value="assigned">มอบหมายหน่วยงาน</option>
                    <option value="in_progress">กำลังดำเนินการ</option>
                    <option value="resolved">ดำเนินการเสร็จสิ้น</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">กองที่รับผิดชอบ</label>
                  <select
                    value={cmpEditDept}
                    onChange={(e) => setCmpEditDept(e.target.value as DepartmentName)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {departments.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">ผู้รับผิดชอบ / ชื่อเจ้าหน้าที่</label>
                <input
                  type="text"
                  maxLength={120}
                  value={cmpEditOfficer}
                  onChange={(e) => setCmpEditOfficer(e.target.value)}
                  placeholder="ระบุชื่อเจ้าหน้าที่ผู้รับผิดชอบ"
                  className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">บันทึกการแก้ไขที่แสดงในหน้าติดตามสถานะประชาชน</label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={cmpEditNote}
                  onChange={(e) => setCmpEditNote(e.target.value)}
                  placeholder="ระบุความคืบหน้าหรือผลการแก้ไขปัญหาให้ประชาชนทราบ..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingComplaint(null)}
                  className="px-4 py-2 border border-slate-300 text-xs font-medium rounded-lg cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 bg-[#0F294A] text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {busy ? 'กำลังบันทึก...' : 'อัปเดตสถานะหน้าประชาชน'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {pendingDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
            <div className="bg-red-700 px-6 py-4 flex items-center justify-between text-white">
              <span className="text-sm font-semibold">ยืนยันการลบข้อมูลถาวร</span>
              <button type="button" onClick={() => setPendingDelete(null)} className="p-1 text-red-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-sm text-slate-700 leading-relaxed">
                คุณต้องการลบ <strong>{pendingDelete.label}</strong> ออกจากฐานข้อมูล Cloud Firestore ถาวรใช่หรือไม่? การดำเนินการนี้ไม่สามารถย้อนกลับได้
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingDelete(null)}
                  className="px-4 py-2 border border-slate-300 text-xs font-medium rounded-lg cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void executePendingDelete()}
                  className="px-4 py-2 bg-red-700 hover:bg-red-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {busy ? 'กำลังลบ...' : 'ยืนยันการลบถาวร'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
