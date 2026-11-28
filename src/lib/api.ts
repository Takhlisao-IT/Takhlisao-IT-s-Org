export function formatThaiDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatThaiDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatBaht(amount: number): string {
  return new Intl.NumberFormat('th-TH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export const TAKHLI_VILLAGES = Array.from({ length: 24 }, (_, idx) => {
  const names = [
    'บ้านตาคลี',
    'บ้านตลาดตาคลี',
    'บ้านสระแก้ว',
    'บ้านโพธิ์งาม',
    'บ้านหัวถนน',
    'บ้านเขาทอง',
    'บ้านหนองสีนวล',
    'บ้านหนองบัว',
    'บ้านชอนเดื่อ',
    'บ้านห้วยน้ำหอม',
    'บ้านหนองเต่า',
    'บ้านดงพลับ',
    'บ้านโคกเจริญ',
    'บ้านไร่ใหม่',
    'บ้านลาดทิพยรส',
    'บ้านเขาใบไม้',
    'บ้านหนองคูน้อย',
    'บ้านหนองจิก',
    'บ้านสว่างวงษ์',
    'บ้านหนองไผ่',
    'บ้านซับสมบูรณ์',
    'บ้านเขาชอนเดื่อ',
    'บ้านคลองพัฒนา',
    'บ้านสามัคคีธรรม',
  ];
  return `หมู่ ${idx + 1} ${names[idx]}`;
});

export async function apiFetch<T>(url: string, options: RequestInit = {}, token?: string | null): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(url, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `คำขอล้มเหลว (${res.status})`);
  }
  return data;
}
