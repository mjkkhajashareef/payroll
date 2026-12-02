/**
 * Neutralizes CSV/Excel formula injection payloads (=, +, -, @, tab, CR)
 */
export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const trimmed = str.trimStart();
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function unsanitizeImportedCsvCell(value: string): string {
  const cleaned = value.trim();
  if (cleaned.startsWith("'") && /^[=+\-@\t\r]/.test(cleaned.slice(1))) {
    return cleaned.slice(1);
  }
  return cleaned;
}

/**
 * Haversine distance in meters between two lat/lng coordinates
 */
export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function formatCurrencyINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

export function formatMinutesAsHours(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
}

export function getLocalTodayDate(d: Date = new Date()): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatIstDateTime(input?: Date | string | number): { date: string; time: string } {
  let d: Date;
  if (input instanceof Date) {
    d = input;
  } else if (typeof input === 'number') {
    d = new Date(input);
  } else if (typeof input === 'string' && input.trim()) {
    const raw = input.trim();
    // If string has no explicit timezone offset (e.g. "2026-12-02 09:15:00"), interpret as IST
    const hasTz = /([Zz]|[+-]\d{2}:?\d{2})$/.test(raw);
    const isoLike = raw.includes('T') ? raw : raw.replace(' ', 'T');
    d = new Date(hasTz ? isoLike : `${isoLike}+05:30`);
  } else {
    d = new Date();
  }
  if (Number.isNaN(d.getTime())) d = new Date();

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${hour}:${get('minute')}`,
  };
}

export function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(unsanitizeImportedCsvCell(cur));
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(unsanitizeImportedCsvCell(cur));
  return cells;
}

export function calculateMonthLeaveBreakdown(
  leaves: Array<{ status?: string; leaveType?: string; fromDate?: string; toDate?: string }>,
  attLogs: Array<{ date?: string; status?: string }>,
  month: string
): { paidLeaveDays: number; unpaidLeaveDays: number } {
  const [yStr, mStr] = month.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m) return { paidLeaveDays: 0, unpaidLeaveDays: 0 };
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(daysInMonth).padStart(2, '0')}`;

  const workedDates = new Set(
    attLogs
      .filter((a) => a.date && (a.status === 'Present' || a.status === 'Late' || a.status === 'Half Day'))
      .map((a) => a.date as string)
  );

  const paidDates = new Set<string>();
  const unpaidDates = new Set<string>();

  for (const lv of leaves) {
    if (lv.status !== 'Approved' || !lv.fromDate) continue;
    const from = lv.fromDate;
    const to = !lv.toDate || lv.toDate < from ? from : lv.toDate;
    const effStart = from > monthStart ? from : monthStart;
    const effEnd = to < monthEnd ? to : monthEnd;
    if (effStart > effEnd) continue;

    const isUnpaid = lv.leaveType === 'Unpaid';
    const cur = new Date(`${effStart}T00:00:00Z`);
    const end = new Date(`${effEnd}T00:00:00Z`);
    while (!Number.isNaN(cur.getTime()) && cur.getTime() <= end.getTime()) {
      const ds = cur.toISOString().slice(0, 10);
      if (!workedDates.has(ds)) {
        if (isUnpaid) unpaidDates.add(ds);
        else paidDates.add(ds);
      }
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
  }

  return {
    paidLeaveDays: paidDates.size,
    unpaidLeaveDays: unpaidDates.size,
  };
}

export function validateStrongPassword(password: string): { valid: boolean; error?: string } {
  if (password.length < 8) {
    return { valid: false, error: 'Password must be at least 8 characters long.' };
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return {
      valid: false,
      error: 'Password must include uppercase, lowercase, number, and special symbol (e.g. Staff@2026).',
    };
  }
  return { valid: true };
}


