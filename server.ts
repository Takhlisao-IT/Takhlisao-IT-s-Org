import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { dbStore } from './server/store.ts';
import type {
  ApprovalDocument,
  AssetItem,
  AssetTransaction,
  Complaint,
  ComplaintCategory,
  ComplaintStatus,
  ComplaintUrgency,
  DepartmentName,
  InternalTask,
  LeaveRequest,
  MeetingBooking,
  MissionNotification,
  NewsArticle,
  StaffMember,
  TaxCategory,
  TaxRecord,
} from './src/types.ts';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '2mb' }));

// In-memory SSE clients & active staff sessions
const sseClients = new Set<express.Response>();
const activeSessions = new Map<string, { gmail: string; staffId: string; issuedAt: number }>();

function broadcastEvent(eventType: string, payload: unknown): void {
  const frame = `event: ${eventType}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(frame);
    } catch {
      sseClients.delete(res);
    }
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return '***-****';
  return `${digits.slice(0, 3)}-xxx-${digits.slice(-4)}`;
}

function sanitizeComplaintForPublic(c: Complaint): Complaint {
  return {
    ...c,
    reporterPhone: maskPhone(c.reporterPhone),
  };
}

function mapCategoryToDepartment(category: ComplaintCategory): DepartmentName {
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

function getAuthStaff(req: express.Request): StaffMember | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  const session = activeSessions.get(token);
  if (!session) return null;
  const db = dbStore.getAll();
  return db.staff.find((s) => s.id === session.staffId) ?? null;
}

function requireStaff(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const staff = getAuthStaff(req);
  if (!staff) {
    res.status(401).json({ error: 'กรุณาเข้าสู่ระบบด้วยบัญชี Gmail ของเจ้าหน้าที่ก่อนดำเนินการ' });
    return;
  }
  (req as express.Request & { staff: StaffMember }).staff = staff;
  next();
}

// ==========================================
// Real-time Server-Sent Events (SSE)
// ==========================================
app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  sseClients.add(res);
  res.write(`event: connected\ndata: ${JSON.stringify({ timestamp: nowIso() })}\n\n`);

  const keepAlive = setInterval(() => {
    try {
      res.write(`: ping\n\n`);
    } catch {
      clearInterval(keepAlive);
      sseClients.delete(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
});

// ==========================================
// 1. PUBLIC CITIZEN ROUTES (NO LOGIN REQUIRED)
// ==========================================
app.get('/api/public/overview', (_req, res) => {
  const db = dbStore.getAll();
  const totalComplaints = db.complaints.length;
  const resolvedComplaints = db.complaints.filter((c) => c.status === 'resolved').length;
  const activeComplaints = totalComplaints - resolvedComplaints;
  const paidTaxesCount = db.taxes.filter((t) => t.status === 'paid').length;

  res.json({
    stats: {
      totalComplaints,
      resolvedComplaints,
      activeComplaints,
      paidTaxesCount,
      newsCount: db.news.length,
    },
    recentComplaints: db.complaints.slice(0, 8).map(sanitizeComplaintForPublic),
    news: db.news,
  });
});

app.get('/api/complaints/track', (req, res) => {
  const q = String(req.query.q ?? '').trim().toLowerCase();
  const db = dbStore.getAll();

  if (!q) {
    res.json({ items: db.complaints.slice(0, 12).map(sanitizeComplaintForPublic) });
    return;
  }

  const normalizedDigits = q.replace(/\D/g, '');
  const matched = db.complaints.filter((c) => {
    const codeMatch = c.trackingCode.toLowerCase().includes(q);
    const titleMatch = c.title.toLowerCase().includes(q) || c.village.toLowerCase().includes(q);
    const phoneDigits = c.reporterPhone.replace(/\D/g, '');
    const phoneMatch = normalizedDigits.length >= 4 && phoneDigits.includes(normalizedDigits);
    return codeMatch || titleMatch || phoneMatch;
  });

  res.json({ items: matched.map(sanitizeComplaintForPublic) });
});

app.post('/api/complaints', (req, res) => {
  const body = req.body as Partial<Complaint>;
  const title = String(body.title ?? '').trim();
  const description = String(body.description ?? '').trim();
  const category = (body.category ?? 'ปัญหาความเดือดร้อนอื่นๆ') as ComplaintCategory;
  const village = String(body.village ?? '').trim();
  const locationDetail = String(body.locationDetail ?? '').trim();
  const reporterName = String(body.reporterName ?? '').trim();
  const reporterPhone = String(body.reporterPhone ?? '').trim();
  const urgency = (['normal', 'urgent', 'emergency'].includes(String(body.urgency))
    ? body.urgency
    : 'normal') as ComplaintUrgency;

  if (!title || !description || !village || !reporterName || !reporterPhone) {
    res.status(400).json({ error: 'กรุณากรอกข้อมูลการแจ้งเหตุให้ครบถ้วน' });
    return;
  }

  const db = dbStore.getAll();
  const nextSeq = 101 + db.complaints.length;
  const trackingCode = `TK-2569-${String(nextSeq).padStart(4, '0')}`;
  const assignedDepartment = mapCategoryToDepartment(category);
  const timestamp = nowIso();

  const newComplaint: Complaint = {
    id: `cmp-${crypto.randomUUID().slice(0, 8)}`,
    trackingCode,
    category,
    title,
    description,
    village,
    locationDetail: locationDetail || village,
    reporterName,
    reporterPhone,
    urgency,
    status: 'received',
    assignedDepartment,
    createdAt: timestamp,
    updatedAt: timestamp,
    timeline: [
      {
        status: 'received',
        label: 'รับเรื่องเข้าระบบศูนย์เบ็ดเสร็จ',
        note: `จัดส่งเรื่องไปยัง ${assignedDepartment} อัตโนมัติ`,
        actor: 'ระบบรับเรื่องอัตโนมัติ อบต.ตาคลี',
        timestamp,
      },
    ],
  };

  db.complaints.unshift(newComplaint);

  // Create corresponding real-time staff mission notification
  const alert: MissionNotification = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    title: `${urgency === 'emergency' ? 'แจ้งเหตุด่วนที่สุด' : 'มีคำร้องเรียนใหม่'}: ${trackingCode}`,
    message: `${title} (${village}) — ส่งต่อ ${assignedDepartment}`,
    severity: urgency === 'emergency' ? 'urgent' : urgency === 'urgent' ? 'warning' : 'info',
    category: 'ร้องเรียน',
    targetDepartment: assignedDepartment,
    createdAt: timestamp,
    readBy: [],
  };
  db.notifications.unshift(alert);

  dbStore.commit();
  broadcastEvent('data_updated', { scope: 'complaints', trackingCode });
  broadcastEvent('notification', alert);

  res.status(201).json({ complaint: sanitizeComplaintForPublic(newComplaint) });
});

app.get('/api/taxes/lookup', (req, res) => {
  const q = String(req.query.q ?? '').trim().toLowerCase();
  const db = dbStore.getAll();

  if (!q) {
    res.json({ items: db.taxes });
    return;
  }

  const cleanDigits = q.replace(/\D/g, '');
  const matched = db.taxes.filter((t) => {
    return (
      t.referenceNo.toLowerCase().includes(q) ||
      t.taxpayerName.toLowerCase().includes(q) ||
      (cleanDigits.length >= 4 && t.citizenIdLookup.includes(cleanDigits))
    );
  });

  res.json({ items: matched });
});

app.post('/api/taxes/assess', (req, res) => {
  const body = req.body as {
    taxpayerName?: string;
    citizenId?: string;
    address?: string;
    category?: TaxCategory;
    amount?: number;
  };

  const taxpayerName = String(body.taxpayerName ?? '').trim();
  const citizenId = String(body.citizenId ?? '').replace(/\D/g, '');
  const address = String(body.address ?? '').trim();
  const category = (body.category ?? 'ภาษีที่ดินและสิ่งปลูกสร้าง') as TaxCategory;
  const amount = Number(body.amount ?? 0);

  if (!taxpayerName || citizenId.length < 10 || !address || !Number.isFinite(amount) || amount <= 0) {
    res.status(400).json({ error: 'กรุณาระบุชื่อผู้ชำระ เลขประจำตัวประชาชน ที่อยู่ และยอดเงินให้ถูกต้อง' });
    return;
  }

  const db = dbStore.getAll();
  const masked =
    citizenId.length === 13
      ? `${citizenId[0]}-${citizenId.slice(1, 5)}-xxxxx-${citizenId.slice(10, 12)}-${citizenId[12]}`
      : `${citizenId.slice(0, 4)}-xxxxx-${citizenId.slice(-2)}`;

  const seq = 425 + db.taxes.length;
  const record: TaxRecord = {
    id: `tax-${crypto.randomUUID().slice(0, 8)}`,
    referenceNo: `TAX-69-${String(seq).padStart(5, '0')}`,
    citizenIdMasked: masked,
    citizenIdLookup: citizenId,
    taxpayerName,
    address,
    category,
    fiscalYear: '2569',
    amount: Math.round(amount * 100) / 100,
    dueDate: '2026-12-30',
    status: 'pending',
  };

  db.taxes.unshift(record);
  dbStore.commit();
  broadcastEvent('data_updated', { scope: 'taxes' });

  res.status(201).json({ tax: record });
});

app.post('/api/taxes/:id/pay', (req, res) => {
  const db = dbStore.getAll();
  const tax = db.taxes.find((t) => t.id === req.params.id);
  if (!tax) {
    res.status(404).json({ error: 'ไม่พบรายการภาษีที่ต้องการชำระ' });
    return;
  }
  if (tax.status === 'paid') {
    res.json({ tax });
    return;
  }

  const timestamp = nowIso();
  const paidCount = db.taxes.filter((t) => t.status === 'paid').length + 895;
  tax.status = 'paid';
  tax.paidAt = timestamp;
  tax.receiptNo = `REC-2569-${String(paidCount).padStart(4, '0')}`;
  tax.paymentChannel = String((req.body as { channel?: string })?.channel ?? 'PromptPay QR ออนไลน์');

  const alert: MissionNotification = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    title: `รับชำระภาษีออนไลน์สำเร็จ: ${tax.receiptNo}`,
    message: `${tax.taxpayerName} ชำระ ${tax.category} จำนวน ${tax.amount.toLocaleString('th-TH')} บาท`,
    severity: 'info',
    category: 'จัดเก็บรายได้',
    targetDepartment: 'กองคลัง',
    createdAt: timestamp,
    readBy: [],
  };
  db.notifications.unshift(alert);

  dbStore.commit();
  broadcastEvent('data_updated', { scope: 'taxes' });
  broadcastEvent('notification', alert);

  res.json({ tax });
});

app.get('/api/news', (req, res) => {
  const q = String(req.query.q ?? '').trim().toLowerCase();
  const category = String(req.query.category ?? '').trim();
  const db = dbStore.getAll();

  const items = db.news.filter((n) => {
    const matchCategory = !category || category === 'ทั้งหมด' || n.category === category;
    const matchText =
      !q ||
      n.title.toLowerCase().includes(q) ||
      n.summary.toLowerCase().includes(q) ||
      n.content.toLowerCase().includes(q) ||
      n.department.toLowerCase().includes(q);
    return matchCategory && matchText;
  });

  res.json({ items });
});

// ==========================================
// 2. STAFF GMAIL AUTHENTICATION
// ==========================================
app.get('/api/auth/staff-directory-preview', (_req, res) => {
  const db = dbStore.getAll();
  res.json({
    accounts: db.staff.map((s) => ({
      gmail: s.gmail,
      fullName: s.fullName,
      position: s.position,
      department: s.department,
      role: s.role,
    })),
  });
});

app.post('/api/auth/gmail', (req, res) => {
  const rawEmail = String((req.body as { gmail?: string })?.gmail ?? '').trim().toLowerCase();
  if (!rawEmail || !rawEmail.endsWith('@gmail.com')) {
    res.status(400).json({ error: 'กรุณาระบุบัญชี Gmail (@gmail.com) ที่ถูกต้องสำหรับการเข้าสู่ระบบเจ้าหน้าที่' });
    return;
  }

  const db = dbStore.getAll();
  const member = db.staff.find((s) => s.gmail.toLowerCase() === rawEmail);
  if (!member) {
    res.status(403).json({
      error: `ไม่พบบัญชี ${rawEmail} ในทะเบียนบุคลากร อบต.ตาคลี กรุณาติดต่อผู้ดูแลระบบหรือเลือกบัญชีที่ลงทะเบียนไว้`,
    });
    return;
  }

  const token = crypto.randomBytes(24).toString('hex');
  activeSessions.set(token, {
    gmail: member.gmail,
    staffId: member.id,
    issuedAt: Date.now(),
  });

  res.json({ token, staff: member });
});

app.get('/api/auth/me', (req, res) => {
  const staff = getAuthStaff(req);
  if (!staff) {
    res.status(401).json({ error: 'ไม่ได้เข้าสู่ระบบ' });
    return;
  }
  res.json({ staff });
});

app.post('/api/auth/logout', (req, res) => {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    activeSessions.delete(header.slice('Bearer '.length).trim());
  }
  res.json({ ok: true });
});

// ==========================================
// 3. STAFF PROTECTED CENTRALIZED WORKSPACE APIs
// ==========================================
app.get('/api/staff/workspace', requireStaff, (_req, res) => {
  const db = dbStore.getAll();
  res.json(db);
});

app.patch('/api/complaints/:id', requireStaff, (req, res) => {
  const actor = (req as express.Request & { staff: StaffMember }).staff;
  const db = dbStore.getAll();
  const complaint = db.complaints.find((c) => c.id === req.params.id);
  if (!complaint) {
    res.status(404).json({ error: 'ไม่พบเรื่องร้องเรียน' });
    return;
  }

  const body = req.body as {
    status?: ComplaintStatus;
    assignedDepartment?: DepartmentName;
    assignedOfficer?: string;
    resolutionNote?: string;
  };

  const nextStatus = body.status ?? complaint.status;
  const timestamp = nowIso();

  complaint.status = nextStatus;
  if (body.assignedDepartment) complaint.assignedDepartment = body.assignedDepartment;
  if (body.assignedOfficer !== undefined) complaint.assignedOfficer = body.assignedOfficer;
  if (body.resolutionNote !== undefined) complaint.resolutionNote = body.resolutionNote;
  complaint.updatedAt = timestamp;

  const statusLabels: Record<ComplaintStatus, string> = {
    received: 'รับเรื่องเข้าระบบศูนย์เบ็ดเสร็จ',
    assigned: 'มอบหมายหน่วยงานรับผิดชอบ',
    in_progress: 'เจ้าหน้าที่กำลังดำเนินการแก้ไข',
    resolved: 'ดำเนินการเสร็จสิ้นเรียบร้อย',
  };

  complaint.timeline.push({
    status: nextStatus,
    label: statusLabels[nextStatus],
    note:
      body.resolutionNote?.trim() ||
      `อัปเดตสถานะโดย ${actor.fullName} (${complaint.assignedDepartment})`,
    actor: actor.fullName,
    timestamp,
  });

  dbStore.commit();
  broadcastEvent('data_updated', { scope: 'complaints', trackingCode: complaint.trackingCode });

  res.json({ complaint });
});

// Internal Tasks
app.post('/api/tasks', requireStaff, (req, res) => {
  const actor = (req as express.Request & { staff: StaffMember }).staff;
  const body = req.body as Partial<InternalTask>;
  const title = String(body.title ?? '').trim();
  if (!title) {
    res.status(400).json({ error: 'กรุณาระบุชื่องานหรือภารกิจ' });
    return;
  }

  const db = dbStore.getAll();
  const timestamp = nowIso();
  const task: InternalTask = {
    id: `tsk-${crypto.randomUUID().slice(0, 8)}`,
    code: `JOB-69-${String(14 + db.tasks.length + 1).padStart(3, '0')}`,
    title,
    description: String(body.description ?? '').trim(),
    department: (body.department ?? actor.department) as DepartmentName,
    assigneeName: String(body.assigneeName ?? actor.fullName),
    assigneeGmail: String(body.assigneeGmail ?? actor.gmail),
    priority: (body.priority ?? 'medium') as InternalTask['priority'],
    status: 'todo',
    progress: Number(body.progress ?? 0),
    dueDate: String(body.dueDate ?? '2026-12-05'),
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  db.tasks.unshift(task);
  const alert: MissionNotification = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    title: `มอบหมายภารกิจใหม่: ${task.code}`,
    message: `${task.title} — ผู้รับผิดชอบ: ${task.assigneeName}`,
    severity: task.priority === 'high' ? 'warning' : 'info',
    category: 'ภารกิจด่วน',
    targetDepartment: task.department,
    createdAt: timestamp,
    readBy: [],
  };
  db.notifications.unshift(alert);

  dbStore.commit();
  broadcastEvent('data_updated', { scope: 'tasks' });
  broadcastEvent('notification', alert);
  res.status(201).json({ task });
});

app.patch('/api/tasks/:id', requireStaff, (req, res) => {
  const db = dbStore.getAll();
  const task = db.tasks.find((t) => t.id === req.params.id);
  if (!task) {
    res.status(404).json({ error: 'ไม่พบภารกิจที่ต้องการแก้ไข' });
    return;
  }
  const body = req.body as Partial<InternalTask>;
  if (body.status) task.status = body.status;
  if (typeof body.progress === 'number') task.progress = Math.max(0, Math.min(100, body.progress));
  if (task.status === 'done') task.progress = 100;
  task.updatedAt = nowIso();

  dbStore.commit();
  broadcastEvent('data_updated', { scope: 'tasks' });
  res.json({ task });
});

// e-Document & Approvals
app.post('/api/documents', requireStaff, (req, res) => {
  const actor = (req as express.Request & { staff: StaffMember }).staff;
  const body = req.body as Partial<ApprovalDocument>;
  const title = String(body.title ?? '').trim();
  const summary = String(body.summary ?? '').trim();
  if (!title || !summary) {
    res.status(400).json({ error: 'กรุณาระบุชื่อเรื่องและรายละเอียดเอกสาร' });
    return;
  }

  const db = dbStore.getAll();
  const timestamp = nowIso();
  const docItem: ApprovalDocument = {
    id: `doc-${crypto.randomUUID().slice(0, 8)}`,
    docNumber: `นว 73501/${String(1200 + db.documents.length).padStart(4, '0')}`,
    title,
    docType: (body.docType ?? 'บันทึกข้อความขออนุมัติโครงการ') as ApprovalDocument['docType'],
    department: (body.department ?? actor.department) as DepartmentName,
    requesterName: actor.fullName,
    requesterGmail: actor.gmail,
    budgetAmount: body.budgetAmount ? Number(body.budgetAmount) : undefined,
    summary,
    status: 'pending',
    createdAt: timestamp,
  };

  db.documents.unshift(docItem);
  const alert: MissionNotification = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    title: `เสนอขออนุมัติเอกสาร: ${docItem.docNumber}`,
    message: `${docItem.title} โดย ${actor.fullName}`,
    severity: 'warning',
    category: 'อนุมัติเอกสาร',
    targetDepartment: 'สำนักปลัด',
    createdAt: timestamp,
    readBy: [],
  };
  db.notifications.unshift(alert);

  dbStore.commit();
  broadcastEvent('data_updated', { scope: 'documents' });
  broadcastEvent('notification', alert);
  res.status(201).json({ document: docItem });
});

app.patch('/api/documents/:id/decide', requireStaff, (req, res) => {
  const actor = (req as express.Request & { staff: StaffMember }).staff;
  const db = dbStore.getAll();
  const docItem = db.documents.find((d) => d.id === req.params.id);
  if (!docItem) {
    res.status(404).json({ error: 'ไม่พบเอกสารที่ต้องการพิจารณา' });
    return;
  }

  const body = req.body as { status: 'approved' | 'returned' | 'rejected'; comment?: string };
  if (!['approved', 'returned', 'rejected'].includes(body.status)) {
    res.status(400).json({ error: 'สถานะการอนุมัติไม่ถูกต้อง' });
    return;
  }

  const timestamp = nowIso();
  docItem.status = body.status;
  docItem.approverName = actor.fullName;
  docItem.approverComment = body.comment?.trim() || 'ดำเนินการตามสายบังคับบัญชา';
  docItem.decidedAt = timestamp;

  const statusText =
    body.status === 'approved' ? 'อนุมัติแล้ว' : body.status === 'returned' ? 'ส่งกลับแก้ไข' : 'ไม่อนุมัติ';

  const alert: MissionNotification = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    title: `ผลการพิจารณา ${docItem.docNumber}: ${statusText}`,
    message: `${docItem.title} — โดย ${actor.fullName}`,
    severity: body.status === 'approved' ? 'info' : 'warning',
    category: 'อนุมัติเอกสาร',
    targetDepartment: docItem.department,
    createdAt: timestamp,
    readBy: [],
  };
  db.notifications.unshift(alert);

  dbStore.commit();
  broadcastEvent('data_updated', { scope: 'documents' });
  broadcastEvent('notification', alert);
  res.json({ document: docItem });
});

// HR Staff & e-Leave
app.post('/api/staff', requireStaff, (req, res) => {
  const body = req.body as Partial<StaffMember>;
  const fullName = String(body.fullName ?? '').trim();
  const gmail = String(body.gmail ?? '').trim().toLowerCase();
  const position = String(body.position ?? '').trim();

  if (!fullName || !gmail.endsWith('@gmail.com') || !position) {
    res.status(400).json({ error: 'กรุณากรอกชื่อ-สกุล ตำแหน่ง และบัญชี Gmail (@gmail.com) ให้ครบถ้วน' });
    return;
  }

  const db = dbStore.getAll();
  if (db.staff.some((s) => s.gmail.toLowerCase() === gmail)) {
    res.status(409).json({ error: 'บัญชี Gmail นี้มีอยู่ในทำเนียบเจ้าหน้าที่แล้ว' });
    return;
  }

  const member: StaffMember = {
    id: `stf-${crypto.randomUUID().slice(0, 8)}`,
    employeeCode: `TK-${String(db.staff.length + 1).padStart(3, '0')}`,
    fullName,
    position,
    department: (body.department ?? 'สำนักปลัด') as DepartmentName,
    gmail,
    role: (body.role ?? 'officer') as StaffMember['role'],
    phone: String(body.phone ?? '081-000-0000'),
    leaveQuotaAnnual: 15,
    leaveUsedAnnual: 0,
    leaveQuotaPersonal: 10,
    leaveUsedPersonal: 0,
    status: 'active',
    joinedDate: nowIso().slice(0, 10),
  };

  db.staff.push(member);
  dbStore.commit();
  broadcastEvent('data_updated', { scope: 'staff' });
  res.status(201).json({ member });
});

app.post('/api/leaves', requireStaff, (req, res) => {
  const actor = (req as express.Request & { staff: StaffMember }).staff;
  const body = req.body as Partial<LeaveRequest>;
  const startDate = String(body.startDate ?? '');
  const endDate = String(body.endDate ?? '');
  const days = Math.max(1, Number(body.days ?? 1));
  const reason = String(body.reason ?? '').trim();

  if (!startDate || !endDate || !reason) {
    res.status(400).json({ error: 'กรุณาระบุวันที่ลาและเหตุผลการลาให้ครบถ้วน' });
    return;
  }

  const db = dbStore.getAll();
  const leave: LeaveRequest = {
    id: `lv-${crypto.randomUUID().slice(0, 8)}`,
    staffId: actor.id,
    staffName: actor.fullName,
    department: actor.department,
    leaveType: (body.leaveType ?? 'ลาพักผ่อน') as LeaveRequest['leaveType'],
    startDate,
    endDate,
    days,
    reason,
    status: 'pending',
    createdAt: nowIso(),
  };

  db.leaves.unshift(leave);
  dbStore.commit();
  broadcastEvent('data_updated', { scope: 'leaves' });
  res.status(201).json({ leave });
});

app.patch('/api/leaves/:id/decide', requireStaff, (req, res) => {
  const actor = (req as express.Request & { staff: StaffMember }).staff;
  const db = dbStore.getAll();
  const leave = db.leaves.find((l) => l.id === req.params.id);
  if (!leave) {
    res.status(404).json({ error: 'ไม่พบใบลา' });
    return;
  }

  const body = req.body as { status: 'approved' | 'rejected' };
  if (!['approved', 'rejected'].includes(body.status)) {
    res.status(400).json({ error: 'สถานะการอนุมัติใบลาไม่ถูกต้อง' });
    return;
  }

  if (leave.status === 'pending' && body.status === 'approved') {
    const targetStaff = db.staff.find((s) => s.id === leave.staffId);
    if (targetStaff) {
      if (leave.leaveType === 'ลาพักผ่อน') {
        targetStaff.leaveUsedAnnual += leave.days;
      } else if (leave.leaveType === 'ลากิจส่วนตัว') {
        targetStaff.leaveUsedPersonal += leave.days;
      }
    }
  }

  leave.status = body.status;
  leave.approverName = actor.fullName;
  dbStore.commit();
  broadcastEvent('data_updated', { scope: 'leaves' });
  res.json({ leave });
});

// Assets & Inventory
app.post('/api/assets', requireStaff, (req, res) => {
  const actor = (req as express.Request & { staff: StaffMember }).staff;
  const body = req.body as Partial<AssetItem>;
  const name = String(body.name ?? '').trim();
  const totalQuantity = Math.max(1, Number(body.totalQuantity ?? 1));
  if (!name) {
    res.status(400).json({ error: 'กรุณาระบุชื่อครุภัณฑ์หรือวัสดุ' });
    return;
  }

  const db = dbStore.getAll();
  const item: AssetItem = {
    id: `ast-${crypto.randomUUID().slice(0, 8)}`,
    assetCode: String(body.assetCode ?? `ครภ-${String(100 + db.assets.length)}-2569`),
    name,
    category: (body.category ?? 'วัสดุสำนักงาน') as AssetItem['category'],
    departmentOwner: (body.departmentOwner ?? actor.department) as DepartmentName,
    totalQuantity,
    availableQuantity: totalQuantity,
    unit: String(body.unit ?? 'ชิ้น'),
    condition: 'พร้อมใช้งาน',
    location: String(body.location ?? 'คลังพัสดุกลาง อบต.ตาคลี'),
    updatedAt: nowIso(),
  };

  db.assets.unshift(item);
  dbStore.commit();
  broadcastEvent('data_updated', { scope: 'assets' });
  res.status(201).json({ asset: item });
});

app.post('/api/assets/:id/transaction', requireStaff, (req, res) => {
  const actor = (req as express.Request & { staff: StaffMember }).staff;
  const db = dbStore.getAll();
  const asset = db.assets.find((a) => a.id === req.params.id);
  if (!asset) {
    res.status(404).json({ error: 'ไม่พบรายการทรัพย์สิน/วัสดุ' });
    return;
  }

  const body = req.body as {
    action: AssetTransaction['action'];
    quantity: number;
    note?: string;
  };
  const qty = Math.max(1, Math.floor(Number(body.quantity ?? 1)));

  if (body.action === 'เบิกจ่าย' || body.action === 'ส่งซ่อม') {
    if (asset.availableQuantity < qty) {
      res.status(400).json({ error: `จำนวนคงเหลือไม่เพียงพอ (คงเหลือ ${asset.availableQuantity} ${asset.unit})` });
      return;
    }
    asset.availableQuantity -= qty;
    if (body.action === 'ส่งซ่อม') asset.condition = 'ซ่อมบำรุง';
  } else if (body.action === 'รับคืน') {
    asset.availableQuantity = Math.min(asset.totalQuantity, asset.availableQuantity + qty);
    asset.condition = 'พร้อมใช้งาน';
  } else if (body.action === 'เพิ่มสต็อก') {
    asset.totalQuantity += qty;
    asset.availableQuantity += qty;
    asset.condition = 'พร้อมใช้งาน';
  }

  if (asset.availableQuantity <= Math.max(2, Math.floor(asset.totalQuantity * 0.2)) && asset.condition === 'พร้อมใช้งาน') {
    asset.condition = 'ใกล้หมดคลัง';
  }
  asset.updatedAt = nowIso();

  const log: AssetTransaction = {
    id: `atr-${crypto.randomUUID().slice(0, 8)}`,
    assetId: asset.id,
    assetName: asset.name,
    action: body.action,
    quantity: qty,
    officerName: actor.fullName,
    department: actor.department,
    note: String(body.note ?? '').trim() || `${body.action}โดย ${actor.fullName}`,
    timestamp: asset.updatedAt,
  };

  db.assetTransactions.unshift(log);
  dbStore.commit();
  broadcastEvent('data_updated', { scope: 'assets' });
  res.json({ asset, transaction: log });
});

// Meeting Room Bookings
app.post('/api/meetings', requireStaff, (req, res) => {
  const actor = (req as express.Request & { staff: StaffMember }).staff;
  const body = req.body as Partial<MeetingBooking>;
  const roomId = String(body.roomId ?? '');
  const title = String(body.title ?? '').trim();
  const date = String(body.date ?? '');
  const startTime = String(body.startTime ?? '');
  const endTime = String(body.endTime ?? '');

  if (!roomId || !title || !date || !startTime || !endTime || startTime >= endTime) {
    res.status(400).json({ error: 'กรุณาระบุห้องประชุม หัวข้อ วันที่ และช่วงเวลาให้ถูกต้อง' });
    return;
  }

  const db = dbStore.getAll();
  const room = db.meetingRooms.find((r) => r.id === roomId);
  if (!room) {
    res.status(404).json({ error: 'ไม่พบห้องประชุมที่เลือก' });
    return;
  }

  // Overlap validation
  const conflict = db.meetings.find(
    (m) =>
      m.status === 'confirmed' &&
      m.roomId === roomId &&
      m.date === date &&
      !(endTime <= m.startTime || startTime >= m.endTime)
  );
  if (conflict) {
    res.status(409).json({
      error: `ห้อง ${room.name} ถูกจองในช่วงเวลา ${conflict.startTime}-${conflict.endTime} น. แล้ว (${conflict.title})`,
    });
    return;
  }

  const timestamp = nowIso();
  const booking: MeetingBooking = {
    id: `mtg-${crypto.randomUUID().slice(0, 8)}`,
    roomId: room.id,
    roomName: room.name,
    title,
    department: actor.department,
    organizerName: actor.fullName,
    organizerGmail: actor.gmail,
    date,
    startTime,
    endTime,
    attendeesCount: Number(body.attendeesCount ?? 10),
    agenda: String(body.agenda ?? '').trim(),
    status: 'confirmed',
    createdAt: timestamp,
  };

  db.meetings.unshift(booking);
  const alert: MissionNotification = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    title: `นัดหมายการประชุม: ${title}`,
    message: `${room.name} วันที่ ${date} เวลา ${startTime}-${endTime} น.`,
    severity: 'info',
    category: 'ประชุม',
    targetDepartment: 'ทุกกอง',
    createdAt: timestamp,
    readBy: [],
  };
  db.notifications.unshift(alert);

  dbStore.commit();
  broadcastEvent('data_updated', { scope: 'meetings' });
  broadcastEvent('notification', alert);
  res.status(201).json({ booking });
});

app.patch('/api/meetings/:id/cancel', requireStaff, (req, res) => {
  const db = dbStore.getAll();
  const booking = db.meetings.find((m) => m.id === req.params.id);
  if (!booking) {
    res.status(404).json({ error: 'ไม่พบการจองห้องประชุม' });
    return;
  }
  booking.status = 'cancelled';
  dbStore.commit();
  broadcastEvent('data_updated', { scope: 'meetings' });
  res.json({ booking });
});

// Publish Public News from Staff Portal
app.post('/api/news', requireStaff, (req, res) => {
  const actor = (req as express.Request & { staff: StaffMember }).staff;
  const body = req.body as Partial<NewsArticle>;
  const title = String(body.title ?? '').trim();
  const summary = String(body.summary ?? '').trim();
  const content = String(body.content ?? '').trim();

  if (!title || !summary || !content) {
    res.status(400).json({ error: 'กรุณากรอกหัวข้อ สรุปย่อ และเนื้อหาข่าวสารให้ครบถ้วน' });
    return;
  }

  const db = dbStore.getAll();
  const article: NewsArticle = {
    id: `nws-${crypto.randomUUID().slice(0, 8)}`,
    title,
    summary,
    content,
    category: (body.category ?? 'ข่าวประชาสัมพันธ์') as NewsArticle['category'],
    department: actor.department,
    publishedAt: nowIso().slice(0, 10),
    author: actor.fullName,
    pinned: Boolean(body.pinned),
  };

  db.news.unshift(article);
  dbStore.commit();
  broadcastEvent('data_updated', { scope: 'news' });
  res.status(201).json({ article });
});

// Real-time Mission Notifications
app.post('/api/notifications/broadcast', requireStaff, (req, res) => {
  const actor = (req as express.Request & { staff: StaffMember }).staff;
  const body = req.body as Partial<MissionNotification>;
  const title = String(body.title ?? '').trim();
  const message = String(body.message ?? '').trim();
  if (!title || !message) {
    res.status(400).json({ error: 'กรุณาระบุหัวข้อและข้อความแจ้งเตือน' });
    return;
  }

  const db = dbStore.getAll();
  const alert: MissionNotification = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    title,
    message: `${message} (แจ้งโดย ${actor.fullName})`,
    severity: (body.severity ?? 'urgent') as MissionNotification['severity'],
    category: (body.category ?? 'ภารกิจด่วน') as MissionNotification['category'],
    targetDepartment: body.targetDepartment ?? 'ทุกกอง',
    createdAt: nowIso(),
    readBy: [],
  };

  db.notifications.unshift(alert);
  dbStore.commit();
  broadcastEvent('notification', alert);
  broadcastEvent('data_updated', { scope: 'notifications' });
  res.status(201).json({ notification: alert });
});

app.patch('/api/notifications/:id/read', requireStaff, (req, res) => {
  const actor = (req as express.Request & { staff: StaffMember }).staff;
  const db = dbStore.getAll();
  const ntf = db.notifications.find((n) => n.id === req.params.id);
  if (!ntf) {
    res.status(404).json({ error: 'ไม่พบรายการแจ้งเตือน' });
    return;
  }
  if (!ntf.readBy.includes(actor.gmail)) {
    ntf.readBy.push(actor.gmail);
    dbStore.commit();
  }
  res.json({ notification: ntf });
});

// ==========================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC
// ==========================================
async function startServer(): Promise<void> {
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Takhli SAO One-Stop Portal listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
