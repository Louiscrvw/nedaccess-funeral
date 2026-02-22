import { AppDataSource } from '../config/typeorm.ops';

export async function loadApplication(appId: number): Promise<{ id:number; status:string; product: { keySlug:string } } | null> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  const rows = await AppDataSource.query(`
    SELECT TOP 1 a.id, wi.current_state AS status, p.key_slug as product_key
    FROM applications a
    JOIN products p ON p.id = a.product_id
    LEFT JOIN workflow_instances wi ON wi.application_id = a.id
    WHERE a.id=@0
  `, [appId]);
  if (!rows.length) return null;
  return { id: rows[0].id, status: rows[0].status, product: { keySlug: rows[0].product_key } };
}

export async function loadLatestKycSummary(appId: number): Promise<{ id:number; status:'PASSED'|'FAILED'; face_similarity:number; selfieQuality?: any; notes?:string; docs:Array<{key:string;label:string;mimeType:string}> } | null> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  const kyc = await AppDataSource.query(`
    SELECT TOP 1 id, status, notes, created_at
    FROM kyc_sessions
    WHERE application_id=@0
    ORDER BY created_at DESC
  `, [appId]);
  if (!kyc.length) return null;
  const sessionId = kyc[0].id;
  const comp = await AppDataSource.query(`
    SELECT TOP 1 similarity
    FROM selfie_comparisons
    WHERE kyc_session_id=@0
    ORDER BY similarity DESC
  `, [sessionId]);
  const face_similarity = comp.length ? Number(comp[0].similarity) : 0;
  const docs = await AppDataSource.query(
    `SELECT doc_key as [key], doc_key as label, mime_type as mimeType
     FROM application_documents
     WHERE application_id=@0 AND doc_key IN ('selfie','id_front','id_back','id_hold')`,
    [appId]
  );
  return { id: sessionId, status: kyc[0].status, face_similarity, selfieQuality: null, notes: kyc[0].notes || null, docs } as any;
}

export async function loadIdentityForApp(appId: number): Promise<{ surname:string; first_names:string; id_type:string; id_number:string; dob?:string; country?:string } | null> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  const rows = await AppDataSource.query(`
    SELECT TOP 1 i.surname, i.first_names, i.id_type, i.id_number, i.dob, i.country
    FROM identities i
    JOIN kyc_sessions k ON k.id = i.kyc_session_id
    WHERE k.application_id=@0
    ORDER BY i.id DESC
  `, [appId]);
  return rows[0] || null;
}


