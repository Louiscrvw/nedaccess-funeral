import type { DocumentType, KycRole } from './types';

export const roleToDocKey: Record<KycRole, string> = {
  selfie: 'kyc_selfie',
  id_front: 'kyc_id_front',
  id_back: 'kyc_id_back',
  id_hold: 'kyc_id_hold',
  drivers_front: 'kyc_id_front',
  passport: 'kyc_id_front',
};

export const typeToApiEnum = (t: DocumentType) =>
  t === 'id' ? 'ID_CARD' : t === 'drivers' ? 'DRIVER_LICENCE' : 'PASSPORT';

export const documentTypeLabels: Record<DocumentType, string> = {
  id: 'ID',
  drivers: "Drivers",
  passport: 'Passport',
};

