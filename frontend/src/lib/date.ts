export function formatDateDMY(dateInput: string | number | Date | null | undefined): string {
  if (!dateInput) return '';
  const d = new Date(dateInput as string | number | Date);
  if (isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDateTimeDMY(dateInput: string | number | Date | null | undefined): string {
  if (!dateInput) return '';
  // Defensively append Z if the input is a bare ISO datetime string with no timezone info.
  // SQL Server datetime2 values can arrive without Z and would otherwise be treated as local time.
  let input: string | number | Date = dateInput as string | number | Date;
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(input) && !input.endsWith('Z') && !/[+\-]\d{2}:\d{2}$/.test(input)) {
    input = input + 'Z';
  }
  const d = new Date(input);
  if (isNaN(d.getTime())) return '';
  const ddmmyyyy = formatDateDMY(d);
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${ddmmyyyy} ${hh}:${min}`;
}

export function formatDateLong(dateInput: string | number | Date | null | undefined): string {
  if (!dateInput) return '';
  const d = new Date(dateInput as string | number | Date);
  if (isNaN(d.getTime())) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatMonthYear(dateInput: string | number | Date | null | undefined): string {
  if (!dateInput) return '';
  const d = new Date(dateInput as string | number | Date);
  if (isNaN(d.getTime())) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[d.getMonth()]} ${d.getFullYear()}`;
}
