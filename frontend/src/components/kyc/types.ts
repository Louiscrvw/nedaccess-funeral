export type DocumentType = 'id' | 'drivers' | 'passport';

export type KycRole =
  | 'selfie'
  | 'id_front'
  | 'id_back'
  | 'id_hold'
  | 'drivers_front'
  | 'passport';

export interface UploadedDocs {
  id_front?: number;
  id_back?: number;
  selfie?: number;
  id_hold?: number;
}

export interface UploadedImages {
  id_front?: string;
  id_back?: string;
  selfie?: string;
  id_hold?: string;
}

