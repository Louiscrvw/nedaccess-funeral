import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KycApi, UploadsApi } from '../lib/api';
import type { DocumentType, KycRole, UploadedDocs, UploadedImages } from '../components/kyc/types';
import { roleToDocKey, typeToApiEnum } from '../components/kyc/config';
import logger from '../lib/logger';
import { validateFile, validateDocumentUpload, createDocumentUploadBody, type DocKey } from '../lib/documentValidation';
import { useAuthStore } from '../app/auth';
import { useFeatureFlag } from './useFeatureFlags';

export function useKycSession(setKycPassed: () => void) {
  const kycAutomatedEnabled = useFeatureFlag('kyc_automated_enabled', true);
  const queryClient = useQueryClient();
  const fetchMe = useAuthStore((s) => s.fetchMe);

  const [sessionId, setSessionId] = useState<number | null>(null);
  const [documentType, setDocumentType] = useState<DocumentType | null>(null);
  const [uploadedDocs, setUploadedDocs] = useState<UploadedDocs>({});
  const [uploadedImages, setUploadedImages] = useState<UploadedImages>({});
  const [error, setError] = useState<string | null>(null);
  const [canFetchResult, setCanFetchResult] = useState<boolean>(false);
  const [consent, setConsent] = useState<boolean>(false);
  const [errorDetails, setErrorDetails] = useState<any>(null);
  const [lastErrorCode, setLastErrorCode] = useState<string | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  // Staged (queued) files - uploaded on Continue instead of immediately
  const [stagedFront, setStagedFront] = useState<File | null>(null);
  const [stagedBack, setStagedBack] = useState<File | null>(null);
  const [stagedSelfie, setStagedSelfie] = useState<File | null>(null);
  const [stagedHold, setStagedHold] = useState<File | null>(null);
  
  // Staged capture metadata for each file type
  const [stagedFiles, setStagedFiles] = useState<{
    frontCapture?: { live: boolean; cameraFacing: 'user' | 'environment'; device: 'webcam' | 'mobile' | 'upload' };
    backCapture?: { live: boolean; cameraFacing: 'user' | 'environment'; device: 'webcam' | 'mobile' | 'upload' };
    selfieCapture?: { live: boolean; cameraFacing: 'user' | 'environment'; device: 'webcam' | 'mobile' | 'upload' };
    holdCapture?: { live: boolean; cameraFacing: 'user' | 'environment'; device: 'webcam' | 'mobile' | 'upload' };
  }>({});

  // Busy indicator for UX
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [busyMessage, setBusyMessage] = useState<string>('');

  const createSession = useMutation({
    mutationFn: async () => {
      logger.kyc('Creating KYC session');
      const { data } = await KycApi.createSession();
      const sessionIdNum = Number(data.id);
      setSessionId(sessionIdNum);
      logger.kyc('KYC session created', { sessionId: sessionIdNum });
      return data;
    },
  });

  const ensureSession = async () => {
    if (!sessionId && !createSession.isPending) {
      const created = await createSession.mutateAsync();
      setSessionId(Number(created.id));
      return Number(created.id);
    }
    return sessionId!;
  };

  const selectType = async (type: DocumentType) => {
    logger.kyc('Document type selected', { documentType: type });
    setDocumentType(type);
    setError(null);
    try {
      const sid = await ensureSession();
      await KycApi.setType(sid, typeToApiEnum(type));
      logger.kyc('Document type set in session', { sessionId: sid, documentType: type });
    } catch (error) {
      logger.error('KYC', 'Failed to set document type', { error, documentType: type });
    }
  };

  const uploadKycDocument = async (file: File, role: KycRole, capture?: { live: boolean; cameraFacing: 'user' | 'environment'; device: 'webcam' | 'mobile' | 'upload' }) => {
    setIsBusy(true);
    setBusyMessage('Uploading photo...');
    console.log('============================================');
    console.log('[PHOTO] STEP 1: UPLOAD FILE TO GET TEMPID');
    console.log('============================================');
    console.log('Role:', role);
    console.log('File:', file.name, file.size, 'bytes');
    console.log('Capture metadata:', capture);
    
    logger.kyc('Uploading KYC document', { role, fileName: file.name, fileSize: file.size, fileType: file.type, capture });
    
    // Validate file before upload
    const fileValidation = validateFile(file, roleToDocKey[role] as DocKey);
    if (!fileValidation.isValid) {
      throw new Error(`File [X] VALIDATION FAILED: ${fileValidation.errors.join(', ')}`);
    }

    const up = await UploadsApi.uploadLocal(file);
    
    console.log('============================================');
    console.log('[OK] STEP 1 COMPLETE - GOT TEMPID');
    console.log('============================================');
    console.log('Upload result:', JSON.stringify(up, null, 2));
    console.log('tempId:', up.tempId);
    
    // Create properly formatted document upload body with capture metadata
    const documentBody = createDocumentUploadBody(roleToDocKey[role] as DocKey, up, capture);
    
    console.log('============================================');
    console.log('[PHOTO] STEP 2: REGISTER DOCUMENT WITH TEMPID');
    console.log('============================================');
    console.log('Document body:', JSON.stringify(documentBody, null, 2));
    console.log('API call: POST /kyc/documents');
    
    // Validate the complete document upload body
    const bodyValidation = validateDocumentUpload(documentBody);
    if (!bodyValidation.isValid) {
      console.error('[X] VALIDATION FAILED:', bodyValidation.errors);
      throw new Error(`Document body validation failed: ${bodyValidation.errors.join(', ')}`);
    }
    
    console.log('[OK] Validation passed, calling API...');

    const { data } = await KycApi.uploadDocument(documentBody);
    
    console.log('============================================');
    console.log('[OK] STEP 2 COMPLETE - DOCUMENT REGISTERED');
    console.log('============================================');
    console.log('API Response:', JSON.stringify(data, null, 2));
    console.log('kycDocumentId:', data.kycDocumentId);
    console.log('============================================');
    
    logger.kyc('KYC document uploaded successfully with validation', { 
      role, 
      kycDocumentId: data.kycDocumentId,
      docKey: documentBody.docKey,
      tempId: up.tempId,
      sizeBytes: documentBody.sizeBytes,
      mimeType: documentBody.mimeType,
      capture: documentBody.capture
    });
    setIsBusy(false);
    setBusyMessage('');
    return data;
  };

  // Deprecated: direct mutation wrapper not used anymore; we attach explicitly to control 409 recovery
  
  // Queue APIs - called on file select only (no network)
  const queueFront = (file: File, capture?: { live: boolean; cameraFacing: 'user' | 'environment'; device: 'webcam' | 'mobile' | 'upload' }) => {
    logger.kyc('Queuing front document', { fileName: file.name, fileSize: file.size, capture });
    setStagedFront(file);
    // Store capture metadata for later use
    if (capture) {
      setStagedFiles(prev => ({ ...prev, frontCapture: capture }));
    }
  };
  const queueBack = (file: File, capture?: { live: boolean; cameraFacing: 'user' | 'environment'; device: 'webcam' | 'mobile' | 'upload' }) => {
    logger.kyc('Queuing back document', { fileName: file.name, fileSize: file.size, capture });
    setStagedBack(file);
    if (capture) {
      setStagedFiles(prev => ({ ...prev, backCapture: capture }));
    }
  };
  const queueSelfie = (file: File, capture?: { live: boolean; cameraFacing: 'user' | 'environment'; device: 'webcam' | 'mobile' | 'upload' }) => {
    logger.kyc('Queuing selfie', { fileName: file.name, fileSize: file.size, capture });
    setStagedSelfie(file);
    if (capture) {
      setStagedFiles(prev => ({ ...prev, selfieCapture: capture }));
    }
  };
  const queueHold = (file: File, capture?: { live: boolean; cameraFacing: 'user' | 'environment'; device: 'webcam' | 'mobile' | 'upload' }) => {
    logger.kyc('Queuing hold document', { fileName: file.name, fileSize: file.size, capture });
    setStagedHold(file);
    if (capture) {
      setStagedFiles(prev => ({ ...prev, holdCapture: capture }));
    }
  };

  // Commit APIs - upload queued file(s) and persist IDs
  const commitFront = async () => {
    if (!stagedFront) return;
    setError(null);
    setIsBusy(true);
    setBusyMessage('Attaching ID front...');
    const sid = await ensureSession();
    if (documentType) {
      try { await KycApi.setType(sid, typeToApiEnum(documentType)); } catch {}
    }
    // Only National ID cards are supported
    const role: KycRole = 'id_front';
    
    // Step 1 & 2: Upload and register
    const reg = await uploadKycDocument(stagedFront, role, stagedFiles?.frontCapture);
    const kycDocId = Number(reg.kycDocumentId);
    
    console.log('============================================');
    console.log('[PHOTO] STEP 3: ATTACH DOCUMENT TO SESSION');
    console.log('============================================');
    console.log('Session ID:', sid);
    console.log('Role:', role);
    console.log('KYC Document ID:', kycDocId);
    
    // Step 3: Attach to session
    await KycApi.attach(sid, role, kycDocId);
    
    console.log('[OK] STEP 3 COMPLETE - DOCUMENT ATTACHED TO SESSION');
    console.log('============================================');
    
    setUploadedDocs((prev) => ({ ...prev, id_front: kycDocId } as any));
    const imageUrl = URL.createObjectURL(stagedFront);
    setUploadedImages((prev) => ({ ...prev, id_front: imageUrl } as any));
    setStagedFront(null);
    setIsBusy(false);
    setBusyMessage('');
  };

  const commitBack = async () => {
    if (!stagedBack) return;
    setError(null);
    setIsBusy(true);
    setBusyMessage('Attaching ID back...');
    const sid = await ensureSession();
    if (documentType) {
      try { await KycApi.setType(sid, typeToApiEnum(documentType)); } catch {}
    }
    
    // Step 1 & 2: Upload and register
    const reg = await uploadKycDocument(stagedBack, 'id_back', stagedFiles?.backCapture);
    const kycDocId = Number(reg.kycDocumentId);
    
    console.log('============================================');
    console.log('[PHOTO] STEP 3: ATTACH DOCUMENT TO SESSION');
    console.log('============================================');
    console.log('Session ID:', sid);
    console.log('Role: id_back');
    console.log('KYC Document ID:', kycDocId);
    
    // Step 3: Attach to session
    await KycApi.attach(sid, 'id_back', kycDocId);
    
    console.log('[OK] STEP 3 COMPLETE - DOCUMENT ATTACHED TO SESSION');
    console.log('============================================');
    
    setUploadedDocs((prev) => ({ ...prev, id_back: kycDocId } as any));
    const imageUrl = URL.createObjectURL(stagedBack);
    setUploadedImages((prev) => ({ ...prev, id_back: imageUrl } as any));
    setStagedBack(null);
    setIsBusy(false);
    setBusyMessage('');
  };

  const commitSelfie = async () => {
    if (!stagedSelfie) return;
    setError(null);
    setIsBusy(true);
    setBusyMessage('Attaching selfie...');
    const sid = await ensureSession();
    if (documentType) {
      try { await KycApi.setType(sid, typeToApiEnum(documentType)); } catch {}
    }
    
    // Step 1 & 2: Upload and register
    const reg = await uploadKycDocument(stagedSelfie, 'selfie', stagedFiles?.selfieCapture);
    const kycDocId = Number(reg.kycDocumentId);
    
    console.log('============================================');
    console.log('[PHOTO] STEP 3: ATTACH DOCUMENT TO SESSION');
    console.log('============================================');
    console.log('Session ID:', sid);
    console.log('Role: selfie');
    console.log('KYC Document ID:', kycDocId);
    
    // Step 3: Attach to session
    await KycApi.attach(sid, 'selfie', kycDocId);
    
    console.log('[OK] STEP 3 COMPLETE - DOCUMENT ATTACHED TO SESSION');
    console.log('============================================');
    
    setUploadedDocs((prev) => ({ ...prev, selfie: kycDocId } as any));
    const imageUrl = URL.createObjectURL(stagedSelfie);
    setUploadedImages((prev) => ({ ...prev, selfie: imageUrl } as any));
    setStagedSelfie(null);
    setIsBusy(false);
    setBusyMessage('');
  };

  const commitHold = async () => {
    if (!stagedHold) return;
    setError(null);
    setIsBusy(true);
    setBusyMessage('Attaching selfie with ID...');
    const sid = await ensureSession();
    if (documentType) {
      try { await KycApi.setType(sid, typeToApiEnum(documentType)); } catch {}
    }
    
    // Step 1 & 2: Upload and register
    const reg = await uploadKycDocument(stagedHold, 'id_hold', stagedFiles?.holdCapture);
    const kycDocId = Number(reg.kycDocumentId);
    
    console.log('============================================');
    console.log('[PHOTO] [PHOTO] STEP 3: ATTACH DOCUMENT TO SESSION');
    console.log('============================================');
    console.log('Session ID:', sid);
    console.log('Role: id_hold');
    console.log('KYC Document ID:', kycDocId);
    
    // [PHOTO] STEP 3: ATTACH DOCUMENT TO SESSION
    await KycApi.attach(sid, 'id_hold', kycDocId);
    
    console.log('[OK] [PHOTO] STEP 3: ATTACH DOCUMENT TO SESSION');
    console.log('============================================');
    
    setUploadedDocs((prev) => ({ ...prev, id_hold: kycDocId } as any));
    const imageUrl = URL.createObjectURL(stagedHold);
    setUploadedImages((prev) => ({ ...prev, id_hold: imageUrl } as any));
    setStagedHold(null);
    setIsBusy(false);
    setBusyMessage('');
  };

  const commitAllStaged = async () => {
    // Commit any staged files in a deterministic order
    if (stagedFront) await commitFront();
    if (stagedBack) await commitBack();
    if (stagedSelfie) await commitSelfie();
    if (stagedHold) await commitHold();
  };

  // State to hold manual identity data for verification
  const [pendingManualData, setPendingManualData] = useState<{
    firstName?: string;
    lastName?: string;
    middleName?: string;
    dateOfBirth?: string;
    sex?: string;
    nationality?: string;
    idNumber?: string;
    maritalStatus?: string;
    placeOfBirth?: string;
    countryOfBirth?: string;
    residenceStatus?: string;
    title?: string;
    passportIssueDate?: string;
    passportExpiryDate?: string;
    passportIssuePlace?: string;
    passportIssueCountry?: string;
  } | undefined>(undefined);

  const runKyc = useMutation({
    mutationFn: async (payload?: {
      manualIdentityData?: typeof pendingManualData;
      addressData?: any;
      postalAddressData?: any;
      contactData?: any;
      employmentData?: any;
    }) => {
      if (!sessionId) throw new Error('No session');
      logger.kyc('Starting KYC verification', { sessionId, hasManualData: !!payload?.manualIdentityData });
      try {
        // Ensure manualIdentityData is undefined if null for type compatibility
        const sanitizedPayload = payload ? {
          ...payload,
          manualIdentityData: payload.manualIdentityData ?? undefined
        } : undefined;
        const { data } = await KycApi.run(sessionId, sanitizedPayload);
        // Some backends may return 200 with an error payload - normalize as throw
        if (data && (data as any).error) {
          logger.error('KYC', 'KYC run returned error in response', { sessionId, error: (data as any).error });
          const err: any = new Error((data as any).error);
          err.response = { data };
          throw err;
        }
        logger.kyc('KYC verification started successfully', { sessionId });
        
        // Only enable old polling for sync flow (not async 202)
        // If backend returns async response with status=PROCESSING, don't enable old polling
        if (data && (data as any).status === 'PROCESSING') {
          logger.kyc('Async verification detected - old polling disabled', { sessionId });
          // Don't set canFetchResult - let the new async polling handle it
        } else {
          // Sync flow - enable old polling
          setCanFetchResult(true);
        }
        
        await queryClient.invalidateQueries({ queryKey: ['kyc', sessionId] });
        return data;
      } catch (error: any) {
        // Handle 422 validation errors specifically
        if (error?.response?.status === 422) {
          const errorData = error.response.data;
          logger.error('KYC', 'Document [X] VALIDATION FAILED', { sessionId, error: errorData });
          
          // Set detailed error information for display
          setErrorDetails(errorData);
          setError(`Document [X] VALIDATION FAILED: ${errorData.error || 'Unknown validation error'}`);
          
          // Don't set canFetchResult to true since [X] VALIDATION FAILED
          throw error;
        }
        
        // Handle 500 Internal Server Errors with message
        if (error?.response?.status === 500) {
          const errorData = error.response.data;
          const errorMessage = errorData?.message || errorData?.error || 'Internal server error occurred';
          logger.error('KYC', 'Server error during verification', { sessionId, error: errorData });
          
          setLastErrorCode(errorData?.error || 'server_error');
          setError(`Verification failed: ${errorMessage}`);
          
          throw error;
        }
        
        // Handle other errors
        if (error?.response?.data) {
          const errorData = error.response.data;
          const errorMessage = errorData?.message || errorData?.error || 'An unexpected error occurred';
          logger.error('KYC', 'Verification error', { sessionId, status: error.response.status, error: errorData });
          
          setLastErrorCode(errorData?.error || 'unknown_error');
          setError(errorMessage);
        }
        
        // Re-throw other errors
        throw error;
      }
    },
  });

  const resultQuery = useQuery({
    queryKey: ['kyc', sessionId],
    queryFn: async () => {
      if (!sessionId) return null as any;
      try {
        logger.debug('KYC', 'Polling KYC result', { sessionId });
        const { data } = await KycApi.result(sessionId);
        logger.kyc('KYC result received', { sessionId, status: data?.status, passed: data?.compare?.passed });
        return data;
      } catch (e: any) {
        if (e?.response?.status === 404) {
          logger.debug('KYC', 'KYC result not ready yet (404)', { sessionId });
          return null as any;
        }
        logger.error('KYC', 'Failed to fetch KYC result', { sessionId, error: e });
        throw e;
      }
    },
    enabled: !!sessionId && canFetchResult,
    refetchInterval: canFetchResult ? 2000 : false,
    refetchOnWindowFocus: false,
    retry: (failureCount, error: any) => {
      if (error?.response?.status === 404) return failureCount < 10;
      return failureCount < 3;
    },
  });

  const comparisons = resultQuery.data?.comparisons as any[] | undefined;
  const anyComparisonPassed = Array.isArray(comparisons) && comparisons.some((c: any) => {
    const p = c?.passed;
    if (p === true || p === 1 || p === '1' || p === 'true') return true;
    const sim = typeof c?.similarity === 'number' ? c.similarity : NaN;
    const thr = typeof c?.threshold === 'number' ? c.threshold : NaN;
    return Number.isFinite(sim) && Number.isFinite(thr) && sim >= thr;
  });
  const allComparisonsFailed = Array.isArray(comparisons) && comparisons.length > 0 && comparisons.every((c: any) => {
    const p = c?.passed;
    if (p === false || p === 0 || p === '0' || p === 'false') return true;
    const sim = typeof c?.similarity === 'number' ? c.similarity : NaN;
    const thr = typeof c?.threshold === 'number' ? c.threshold : NaN;
    return Number.isFinite(sim) && Number.isFinite(thr) && sim < thr;
  });

  const kycPassed = resultQuery.data?.status === 'PASSED'
                    || resultQuery.data?.compare?.passed === true
                    || resultQuery.data?.compare?.passed === 1
                    || anyComparisonPassed;
  const kycFailed = resultQuery.data?.status === 'FAILED' || allComparisonsFailed;
  const kycInProgress = runKyc.isPending || (canFetchResult && !resultQuery.data && !resultQuery.isError);

  useEffect(() => {
    if (kycPassed) {
      logger.kyc('KYC verification passed!', { sessionId });
      setKycPassed();
      
      // Invalidate ALL KYC-related queries to force fresh data
      queryClient.invalidateQueries({ queryKey: ['kycStatus'] });
      queryClient.invalidateQueries({ queryKey: ['kycProfile'] });
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      queryClient.invalidateQueries({ queryKey: ['draftApplications'] });
      queryClient.invalidateQueries({ queryKey: ['submittedApplicationsSummary'] });
      
      // Refetch user profile from API to get updated KYC data
      logger.kyc('Invalidating all KYC and profile caches, refetching user data');
      fetchMe().then(() => {
        logger.kyc('User profile refreshed with new KYC data');
      }).catch((err) => {
        logger.error('KYC', 'Failed to refresh user profile after KYC pass', { error: err });
      });
    }
  }, [kycPassed, setKycPassed, queryClient, fetchMe]);

  useEffect(() => () => {
    Object.values(uploadedImages).forEach((url) => { if (url) URL.revokeObjectURL(url); });
  }, []);

  const resetUploads = () => {
    Object.values(uploadedImages).forEach((url) => { if (url) URL.revokeObjectURL(url); });
    setUploadedDocs({});
    setUploadedImages({});
    setStagedFront(null);
    setStagedBack(null);
    setStagedSelfie(null);
    setStagedHold(null);
    setError(null);
    setErrorDetails(null);
    setLastErrorCode(null);
    setCooldownUntil(null);
    setCanFetchResult(false); // Also reset polling state
  };

  /**
   * Reset session and create a fresh one
   * Use this when KYC fails and user wants to start completely over
   * This creates a new session with fresh expiration time
   */
  const resetSession = async () => {
    logger.kyc('Resetting KYC session - creating fresh session');
    
    // Clean up old session data
    Object.values(uploadedImages).forEach((url) => { if (url) URL.revokeObjectURL(url); });
    
    // Reset all state (including old polling mechanism)
    setSessionId(null);
    setDocumentType(null);
    setUploadedDocs({});
    setUploadedImages({});
    setStagedFront(null);
    setStagedBack(null);
    setStagedSelfie(null);
    setStagedHold(null);
    setStagedFiles({});
    setError(null);
    setErrorDetails(null);
    setLastErrorCode(null);
    setCooldownUntil(null);
    setCanFetchResult(false); // Disable old polling
    setConsent(false);
    
    // Create a new session
    try {
      setIsBusy(true);
      setBusyMessage('Creating new session...');
      const { data } = await KycApi.createSession();
      const newSessionId = Number(data.id);
      setSessionId(newSessionId);
      logger.kyc('New KYC session created', { 
        sessionId: newSessionId,
        status: data.status,
        expiresAt: data.expiresAt 
      });
      return newSessionId;
    } catch (error) {
      logger.error('KYC', 'Failed to create new session', { error });
      setError('Failed to create new session. Please try again.');
      throw error;
    } finally {
      setIsBusy(false);
      setBusyMessage('');
    }
  };

  const startVerification = async (
    manualIdentityData?: typeof pendingManualData,
    addressData?: any,
    postalAddressData?: any,
    contactData?: any,
    employmentData?: any
  ) => {
    logger.kyc('Starting verification process', { 
      documentType, 
      uploadedDocs, 
      hasManualData: !!manualIdentityData,
      hasAddress: !!addressData,
      hasPostalAddress: !!postalAddressData,
      hasContact: !!contactData,
      hasEmployment: !!employmentData
    });
    setError(null);
    setErrorDetails(null);
    setLastErrorCode(null);
    setCanFetchResult(false); // Reset old polling mechanism
    setIsBusy(true);
    setBusyMessage('Preparing verification...');
    if (cooldownUntil && Date.now() < cooldownUntil) {
      const waitTime = Math.ceil((cooldownUntil - Date.now()) / 1000);
      logger.warn('KYC', 'Verification blocked by cooldown', { waitTime });
      setError(`Please wait ${waitTime}s before trying again.`);
      setIsBusy(false);
      setBusyMessage('');
      return;
    }
    await ensureSession();
    // Only National ID cards are supported
    if (!uploadedDocs.id_front || !uploadedDocs.id_back || !uploadedDocs.selfie || !uploadedDocs.id_hold) {
      logger.error('KYC', 'Missing required documents for National ID verification', { uploadedDocs });
      throw new Error('Please upload ID front, ID back, a selfie, and a selfie holding your ID');
    }

    // National ID document attachment list
    const toAttach: Array<{ role: KycRole; id?: number }> = [
      { role: 'id_front', id: uploadedDocs.id_front },
      { role: 'id_back', id: uploadedDocs.id_back },
      { role: 'selfie', id: uploadedDocs.selfie },
      { role: 'id_hold', id: uploadedDocs.id_hold },
    ];

    // Helper to attach all docs to a specific session id
    const attachAllToSession = async (sid: number) => {
      for (const d of toAttach) {
        if (!d?.id) continue;
        logger.kyc('Attaching document', { sessionId: sid, role: d.role, kycDocumentId: d.id });
        setBusyMessage(`Attaching ${d.role.replace('_', ' ')}...`);
        await KycApi.attach(sid, d.role, d.id);
        await new Promise((r) => setTimeout(r, 200));
      }
    };

    // Try attaching; if session expired or not found, create a fresh session and re-attach all
    try {
      if (sessionId == null) {
        const created = await createSession.mutateAsync();
        setSessionId(Number(created.id));
        if (documentType) { try { await KycApi.setType(Number(created.id), typeToApiEnum(documentType)); } catch {} }
      }
      await attachAllToSession(sessionId!);
    } catch (e: any) {
      const status = e?.response?.status;
      const errCode = e?.response?.data?.error;
      if (status === 409 && (errCode === 'expired' || errCode === 'session_not_found')) {
        logger.warn('KYC', 'Session inactive, creating a fresh KYC session', { previousSessionId: sessionId, errCode });
        const created = await createSession.mutateAsync();
        const newSid = Number(created.id);
        setSessionId(newSid);
        if (documentType) { try { await KycApi.setType(newSid, typeToApiEnum(documentType)); } catch {} }
        await attachAllToSession(newSid);
      } else {
        throw e;
      }
    }

    try {
      setBusyMessage('Starting verification...');
      const result = await runKyc.mutateAsync({
        manualIdentityData: manualIdentityData || undefined,
        addressData,
        postalAddressData,
        contactData,
        employmentData
      } as any);
      setBusyMessage('Waiting for results...');
      return result; // Return the response for async flow detection
    } catch (e: any) {
      const errCode = e?.response?.data?.error;
      setLastErrorCode(errCode || null);
      logger.error('KYC', 'Verification failed', { errorCode: errCode, error: e?.response?.data || e?.message });
      
      if (errCode === 'id_already_linked') {
        logger.warn('KYC', 'ID already linked to another user', { sessionId });
        setError('This ID is already linked to another user. Please contact support if you believe this is an error.');
        setIsBusy(false);
        setBusyMessage('');
        return;
      }
      if (errCode === 'required_documents_missing') {
        const missing = e?.response?.data?.missing || [];
        logger.warn('KYC', 'Required documents missing', { sessionId, missing });
        setError(`Some required documents are missing: ${missing.join(', ')}. Please upload them and try again.`);
        setIsBusy(false);
        setBusyMessage('');
        return;
      }
      if (errCode === 'document_validation_failed') {
        logger.warn('KYC', 'Document [X] VALIDATION FAILED', { sessionId, details: e?.response?.data?.details });
        setError('Document [X] VALIDATION FAILED. Please retake the indicated photos.');
        setErrorDetails(e?.response?.data?.details);
        setIsBusy(false);
        setBusyMessage('');
        throw e; // Re-throw the error so KycFlow can catch it
      }
      if (errCode === 'attempt_limit_reached') {
        const limit = e?.response?.data?.limit;
        // default cooldown 60s if backend did not provide more detail
        const waitMs = typeof limit === 'number' ? Math.max(30, limit) * 1000 : 60000;
        setCooldownUntil(Date.now() + waitMs);
        logger.warn('KYC', 'Attempt limit reached', { sessionId, limit, waitMs });
        setError(`Too many attempts. Please wait ${Math.ceil(waitMs / 1000)}s and try again.`);
        setIsBusy(false);
        setBusyMessage('');
        return;
      }
      setError(e?.message || 'Verification failed');
      setIsBusy(false);
      setBusyMessage('');
    }
  };

  const hydrateUploadedDocs = (docs: {
    id_front?: number | null;
    id_back?: number | null;
    selfie?: number | null;
    id_hold?: number | null;
  }) => {
    setUploadedDocs(prev => ({
      ...prev,
      ...(docs.id_front != null && { id_front: docs.id_front }),
      ...(docs.id_back  != null && { id_back:  docs.id_back  }),
      ...(docs.selfie   != null && { selfie:   docs.selfie   }),
      ...(docs.id_hold  != null && { id_hold:  docs.id_hold  }),
    } as any));
  };

  const hydrateUploadedImages = (images: {
    id_front?: string;
    id_back?: string;
    selfie?: string;
    id_hold?: string;
  }) => {
    setUploadedImages(prev => ({
      ...prev,
      ...(images.id_front && { id_front: images.id_front }),
      ...(images.id_back  && { id_back:  images.id_back  }),
      ...(images.selfie   && { selfie:   images.selfie   }),
      ...(images.id_hold  && { id_hold:  images.id_hold  }),
    }));
  };

  return {
    // state
    sessionId,
    documentType,
    uploadedDocs,
    uploadedImages,
    error,
    setError,
    canFetchResult,
    consent,
    setConsent,
    kycPassed,
    kycFailed,
    kycInProgress,
    result: resultQuery.data,
    errorDetails,
    lastErrorCode,
    cooldownUntil,
    isBusy,
    busyMessage,
    staged: {
      frontReady: !!stagedFront || !!uploadedDocs.id_front,
      backReady: !!stagedBack || !!uploadedDocs.id_back,
      selfieReady: !!stagedSelfie || !!uploadedDocs.selfie,
      holdReady: !!stagedHold || !!uploadedDocs.id_hold,
    },
    hasStaged: {
      front: !!stagedFront,
      back: !!stagedBack,
      selfie: !!stagedSelfie,
      hold: !!stagedHold,
    },
    stagedFiles: {
      front: stagedFront,
      back: stagedBack,
      selfie: stagedSelfie,
      hold: stagedHold,
    },
    // actions
    selectType,
    queueFront,
    queueBack,
    queueSelfie,
    queueHold,
    commitFront,
    commitBack,
    commitSelfie,
    commitHold,
    commitAllStaged,
    startVerification,
    hydrateUploadedDocs,
    hydrateUploadedImages,
    resetUploads,
    resetSession,
  } as const;
}





