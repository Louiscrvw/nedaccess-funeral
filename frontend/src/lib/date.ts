/**
 * Display timezone for NedAccess (Namibia).
 * Server timestamps are stored in UTC (GETUTCDATE); UI must show Windhoek local time.
 */
export const DISPLAY_TIMEZONE = 'Africa/Windhoek';

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const NAIVE_DATETIME_RE =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/;

/**
 * Parse an instant for display.
 * - Date-only (YYYY-MM-DD): calendar date, no timezone shift (noon UTC to avoid edge flips).
 * - Naive datetime (no Z/offset), including SQL "YYYY-MM-DD HH:mm:ss": treated as UTC.
 * - ISO with Z or offset: respected as-is.
 */
export function parseDisplayDate(
  dateInput: string | number | Date | null | undefined
): Date | null {
  if (dateInput === null || dateInput === undefined || dateInput === '') return null;

  if (dateInput instanceof Date) {
    return Number.isNaN(dateInput.getTime()) ? null : dateInput;
  }

  if (typeof dateInput === 'number') {
    const d = new Date(dateInput);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const raw = String(dateInput).trim();
  if (!raw) return null;

  // Calendar dates (DOB etc.) — do not treat as UTC midnight
  if (DATE_ONLY_RE.test(raw)) {
    const d = new Date(`${raw}T12:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Already has explicit timezone
  if (/[zZ]$/.test(raw) || /[+\-]\d{2}:\d{2}$/.test(raw)) {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Naive SQL / ISO datetime → UTC
  const naive = raw.match(NAIVE_DATETIME_RE);
  if (naive) {
    const d = new Date(`${naive[1]}T${naive[2]}Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function partsInTimeZone(
  date: Date,
  timeZone: string
): { day: string; month: string; year: string; hour: string; minute: string } {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  // en-GB 24h can yield "24" for midnight in some engines — normalise to 00
  let hour = get('hour');
  if (hour === '24') hour = '00';
  return {
    day: get('day'),
    month: get('month'),
    year: get('year'),
    hour,
    minute: get('minute'),
  };
}

/** Format as dd/MM/yyyy in Africa/Windhoek (or calendar date for YYYY-MM-DD). */
export function formatDateDMY(dateInput: string | number | Date | null | undefined): string {
  const d = parseDisplayDate(dateInput);
  if (!d) return '';

  // Pure calendar date: use the stored Y-M-D, not timezone conversion
  if (typeof dateInput === 'string' && DATE_ONLY_RE.test(dateInput.trim())) {
    const [y, m, day] = dateInput.trim().split('-');
    return `${day}/${m}/${y}`;
  }

  const { day, month, year } = partsInTimeZone(d, DISPLAY_TIMEZONE);
  return `${day}/${month}/${year}`;
}

/** Format as dd/MM/yyyy HH:mm in Africa/Windhoek. */
export function formatDateTimeDMY(dateInput: string | number | Date | null | undefined): string {
  const d = parseDisplayDate(dateInput);
  if (!d) return '';
  const { day, month, year, hour, minute } = partsInTimeZone(d, DISPLAY_TIMEZONE);
  return `${day}/${month}/${year} ${hour}:${minute}`;
}

export function formatDateLong(dateInput: string | number | Date | null | undefined): string {
  const d = parseDisplayDate(dateInput);
  if (!d) return '';
  if (typeof dateInput === 'string' && DATE_ONLY_RE.test(dateInput.trim())) {
    const [y, m, day] = dateInput.trim().split('-').map(Number);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${day} ${months[(m as number) - 1]} ${y}`;
  }
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const { day, month, year } = partsInTimeZone(d, DISPLAY_TIMEZONE);
  return `${Number(day)} ${months[Number(month) - 1]} ${year}`;
}

export function formatMonthYear(dateInput: string | number | Date | null | undefined): string {
  const d = parseDisplayDate(dateInput);
  if (!d) return '';
  if (typeof dateInput === 'string' && DATE_ONLY_RE.test(dateInput.trim())) {
    const [y, m] = dateInput.trim().split('-').map(Number);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[(m as number) - 1]} ${y}`;
  }
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const { month, year } = partsInTimeZone(d, DISPLAY_TIMEZONE);
  return `${months[Number(month) - 1]} ${year}`;
}
