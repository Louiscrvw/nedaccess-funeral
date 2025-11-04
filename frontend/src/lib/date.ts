export function formatDateDMY(dateInput: string | number | Date): string {
  const d = new Date(dateInput);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDateTimeDMY(dateInput: string | number | Date): string {
  const d = new Date(dateInput);
  const ddmmyyyy = formatDateDMY(d);
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${ddmmyyyy} ${hh}:${min}`;
}


