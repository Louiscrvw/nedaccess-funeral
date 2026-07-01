import { applications as QApplications, kycSessions as QKycSessions, documents as QDocuments, identities as QIdentities } from '../queries';

export async function loadApplication(appId: number): Promise<{ id:number; status:string; product: { keySlug:string } } | null> {
  const rows = await QApplications.getApplicationStatusWithProductKey(appId);
  if (!rows.length) return null;
  return { id: rows[0].id, status: rows[0].status, product: { keySlug: rows[0].product_key } };
}

export async function loadLatestKycSummary(appId: number): Promise<{ id:number; status:'PASSED'|'FAILED'; face_similarity:number; selfieQuality?: any; notes?:string; docs:Array<{key:string;label:string;mimeType:string}> } | null> {
  const kyc = await QKycSessions.getLatestKycSessionByApplicationId(appId);
  if (!kyc.length) return null;
  const sessionId = kyc[0].id;
  const comp = await QKycSessions.getTopSelfieComparison(sessionId);
  const face_similarity = comp.length ? Number(comp[0].similarity) : 0;
  const docs = await QDocuments.getKycApplicationDocuments(appId);
  return { id: sessionId, status: kyc[0].status, face_similarity, selfieQuality: null, notes: kyc[0].notes || null, docs } as any;
}

export async function loadIdentityForApp(appId: number): Promise<{ surname:string; first_names:string; id_type:string; id_number:string; dob?:string; country?:string } | null> {
  const rows = await QIdentities.getIdentityByApplicationId(appId);
  return rows[0] || null;
}
