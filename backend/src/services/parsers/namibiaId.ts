type ParsedId = {
  surname?: string;
  firstNames?: string;
  idType: 'ID_CARD';
  idNumber?: string;
  dob?: string; // YYYY-MM-DD
  country?: string;
  gender?: string;
  fields: Record<string, string>;
  confidenceHints: string[];
};

function normalizeSpaces(s: string): string {
  return s.replace(/[\t\f\v\r ]+/g, ' ').trim();
}

function toYyyyMmDdFromYyMmDd(yyMMdd: string): string | undefined {
  if (!/^\d{6}$/.test(yyMMdd)) return undefined;
  const yy = parseInt(yyMMdd.slice(0, 2), 10);
  const mm = yyMMdd.slice(2, 4);
  const dd = yyMMdd.slice(4, 6);
  // crude century: assume 19xx for yy >= 50 else 20xx
  const century = yy >= 50 ? 1900 : 2000;
  const yyyy = century + yy;
  const pad = (n: string) => n.padStart(2, '0');
  return `${yyyy}-${pad(mm)}-${pad(dd)}`;
}

function extractLabel(text: string, label: string): string | undefined {
  const re = new RegExp(`${label}\s*[:\-]?\s*(.+)`, 'i');
  const m = text.match(re);
  if (!m) return undefined;
  const grp = m[1] ?? '';
  return normalizeSpaces(grp.split('\n')[0] || '');
}

function extractFromNextLine(text: string, label: string): string | undefined {
  const lines = text.split(/\r?\n/);
  const re = new RegExp(label, 'i');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (re.test(line)) {
      for (let j = i + 1; j < Math.min(i + 4, lines.length); j++) {
        const next = lines[j] ?? '';
        const cand = normalizeSpaces(next);
        if (cand) return cand;
      }
      break;
    }
  }
  return undefined;
}

function extractAnyLabel(text: string, labels: string[]): string | undefined {
  for (const lab of labels) {
    const v = extractLabel(text, lab);
    if (v) return v;
  }
  return undefined;
}

export function parseFront(text: string): ParsedId {
  const fields: Record<string, string> = {};
  const hints: string[] = [];
  const upper = text.toUpperCase();
  if (upper.includes('REPUBLIC OF NAMIBIA')) hints.push('has_header_country');
  if (upper.includes('NATIONAL IDENTITY CARD')) hints.push('has_header_idcard');

  let surname = extractAnyLabel(text, ['SURNAME']) || extractFromNextLine(text, 'SURNAME');
  let firstNames = extractAnyLabel(text, ['FIRST NAME\(S\)', 'FIRST NAMES', 'FIRST NAME']) || extractFromNextLine(text, 'FIRST NAME\(S\)|FIRST NAMES|FIRST NAME');

  if (firstNames) {
    firstNames = firstNames
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[^A-Z\s\-']/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (firstNames.length <= 2) {
      const alt = extractFromNextLine(text, 'FIRST NAME\(S\)|FIRST NAMES|FIRST NAME');
      if (alt) firstNames = alt.replace(/\([^)]*\)/g, ' ').replace(/[^A-Z\s\-']/gi, ' ').replace(/\s+/g, ' ').trim();
    }
  }

  if (surname) fields['SURNAME'] = surname;
  if (firstNames) fields['FIRST_NAMES'] = firstNames;

  // ID number pattern: prefer YYMMDD XXXX Z, but accept looser variants as fallback
  const idRe = /\b(\d{2})(\d{2})(\d{2})\s(\d{4})\s(\d)\b/;
  let idm = text.match(idRe);
  if (!idm) {
    // fallback: allow separators or no spaces: YYMMDD[-\s]?XXXX[-\s]?Z
    const loose = text.match(/\b(\d{2})(\d{2})(\d{2})[-\s]?(\d{4})[-\s]?(\d)\b/);
    if (loose) idm = loose as any;
  }
  let idNumber: string | undefined;
  let dob: string | undefined;
  if (idm) {
    idNumber = `${idm[1]}${idm[2]}${idm[3]} ${idm[4]} ${idm[5]}`;
    const six = `${idm[1]}${idm[2]}${idm[3]}`;
    dob = toYyyyMmDdFromYyMmDd(six);
    hints.push('id_format_match');
  }

  const base: ParsedId = { idType: 'ID_CARD', fields, confidenceHints: hints };
  return {
    ...base,
    ...(surname ? { surname } : {}),
    ...(firstNames ? { firstNames } : {}),
    ...(idNumber ? { idNumber } : {}),
    ...(dob ? { dob } : {}),
    country: 'NAMIBIA',
  };
}

export function parseBack(text: string): ParsedId {
  const fields: Record<string, string> = {};
  const hints: string[] = [];

  const dobRaw = extractLabel(text, 'DATE OF BIRTH');
  const place = extractLabel(text, 'PLACE(?:/COUNTRY)? OF BIRTH|COUNTRY OF BIRTH');
  let gender = extractLabel(text, 'GENDER');
  const height = extractLabel(text, 'HEIGHT');
  const doi = extractLabel(text, 'DATE OF ISSUE');
  const citizenship = extractLabel(text, 'CITIZENSHIP');
  const eye = extractLabel(text, 'EYE COLOUR|EYE COLOR');

  if (dobRaw) fields['DATE_OF_BIRTH'] = dobRaw;
  if (place) fields['PLACE_OF_BIRTH'] = place;
  if (height) fields['HEIGHT'] = height;
  if (doi) fields['DATE_OF_ISSUE'] = doi;
  if (citizenship) fields['CITIZENSHIP'] = citizenship;
  if (eye) fields['EYE_COLOUR'] = eye;

  // Try to normalize DOB if it looks like DD/MM/YYYY or YYYY-MM-DD
  let dob: string | undefined;
  if (dobRaw) {
    const m1 = dobRaw.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
    const m2 = dobRaw.match(/^(\d{4})[\/\-](\d{2})[\/\-](\d{2})$/);
    if (m1) dob = `${m1[3]}-${m1[2]}-${m1[1]}`; else if (m2) dob = `${m2[1]}-${m2[2]}-${m2[3]}`;
  }

  if (!gender) {
    // Look ahead a few lines after the GENDER label to find MALE/FEMALE (skip other labels)
    const lines = text.split(/\r?\n/);
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (/\bGENDER\b/i.test(lines[i] || '')) { idx = i; break; }
    }
    if (idx >= 0) {
      for (let j = idx + 1; j <= Math.min(idx + 5, lines.length - 1); j++) {
        const s = (lines[j] || '').toUpperCase().trim();
        if (!s) continue;
        if (/^(HEIGHT|EYE\s+COLOU?R|DATE\s+OF\s+ISSUE|CITIZENSHIP|PLACE|COUNTRY)/.test(s)) continue;
        if (/(^|\b)MALE(\b|$)/.test(s)) { gender = 'MALE'; break; }
        if (/(^|\b)FEMALE(\b|$)/.test(s)) { gender = 'FEMALE'; break; }
        if (/^M\b/.test(s)) { gender = 'MALE'; break; }
        if (/^F\b/.test(s)) { gender = 'FEMALE'; break; }
      }
    }
  }
  if (gender) {
    const token = (gender.split(/[\s\/;,]+/)[0] || '').toUpperCase();
    if (token === 'M' || token === 'MALE') gender = 'MALE';
    else if (token === 'F' || token === 'FEMALE') gender = 'FEMALE';
    else gender = undefined;
  }
  if (gender) fields['GENDER'] = gender;

  const base: ParsedId = { idType: 'ID_CARD', fields, confidenceHints: hints };
  return {
    ...base,
    ...(dob ? { dob } : {}),
    ...(place ? { country: place } : {}),
    ...(gender ? { gender } : {}),
  };
}


