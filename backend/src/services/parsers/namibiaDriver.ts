type ParsedLicence = {
  licenceNumber?: string;
  surname?: string;
  firstNames?: string;
  idNumber?: string;
  idType: 'DRIVER_LICENCE';
  dob?: string;
  country?: string;
  fields: Record<string, string>;
  confidenceHints: string[];
};

function norm(s: string): string { return s.replace(/[\t\f\v\r ]+/g, ' ').trim(); }
function label(text: string, k: string): string | undefined {
  const re = new RegExp(`${k}\\s*[:\-]?\\s*(.+)`, 'i');
  const m = text.match(re);
  const grp = m?.[1] ?? '';
  if (!m) return undefined;
  const first = (grp || '').split('\n')[0] ?? '';
  return norm(first);
}

export function parseDriver(text: string): ParsedLicence {
  const fields: Record<string, string> = {};
  const hints: string[] = [];
  const upper = text.toUpperCase();
  if (upper.includes('REPUBLIC OF NAMIBIA')) hints.push('has_header_country');
  if (upper.includes('DRIVING LICENCE') || upper.includes('DRIVER')) hints.push('has_header_licence');

  const licenceNumber = label(text, 'LICENCE NO\.|LICENCE NO|LICENCE NUMBER|LICENSE NUMBER');
  const surname = label(text, 'SURNAME');
  const first = label(text, 'FIRST NAME\(S\)|FIRST NAMES|NAME\(S\)');
  const dobRaw = label(text, 'DATE OF BIRTH');
  const idRaw = label(text, 'ID\s*NO\.?|IDENTITY NO\.?');

  if (licenceNumber) fields['LICENCE_NO'] = licenceNumber;
  if (surname) fields['SURNAME'] = surname;
  if (first) fields['FIRST_NAMES'] = first;
  if (dobRaw) fields['DATE_OF_BIRTH'] = dobRaw;
  if (idRaw) fields['ID_NO'] = idRaw;

  let dob: string | undefined;
  if (dobRaw) {
    const m1 = dobRaw.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
    const m2 = dobRaw.match(/^(\d{4})[\/\-](\d{2})[\/\-](\d{2})$/);
    if (m1) dob = `${m1[3]}-${m1[2]}-${m1[1]}`; else if (m2) dob = `${m2[1]}-${m2[2]}-${m2[3]}`;
  }
  let idNumber: string | undefined;
  if (idRaw) {
    idNumber = idRaw.replace(/\s+/g, '');
  }

  const base: ParsedLicence = { idType: 'DRIVER_LICENCE', fields, confidenceHints: hints };
  return {
    ...base,
    ...(licenceNumber ? { licenceNumber } : {}),
    ...(surname ? { surname } : {}),
    ...(first ? { firstNames: first } : {}),
    ...(idNumber ? { idNumber } : {}),
    ...(dob ? { dob } : {}),
    country: 'NAMIBIA',
  };
}


