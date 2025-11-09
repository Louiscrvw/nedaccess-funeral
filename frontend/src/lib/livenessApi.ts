/**
 * AWS Amplify Liveness Backend Integration
 * Handles liveness session creation and result fetching
 */

import { api } from './api';

export interface LivenessCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken: string;
  expiration: string;
}

export interface LivenessSessionResponse {
  sessionId: string;
  credentials: LivenessCredentials;
  region: string;
  kycSessionId: number;
}

export interface LivenessComparison {
  comparedTo: string;
  similarity: number;
  threshold: number;
  passed: boolean;
}

export interface LivenessResultResponse {
  status: 'PASSED' | 'FAILED';
  confidence: number;
  referenceImage?: string;
  comparisons: LivenessComparison[];
}

/**
 * Start a new liveness session and get AWS credentials
 * This creates a KYC session and returns temporary AWS credentials
 */
export async function startLivenessSession(): Promise<LivenessSessionResponse> {
  const startTime = Date.now();
  console.log('[LIVENESS API] Calling POST /kyc/liveness/start', {
    timestamp: new Date().toISOString()
  });
  
  try {
    const response = await api.post('/kyc/liveness/start', {});
    const duration = Date.now() - startTime;
    console.log('[LIVENESS API] POST /kyc/liveness/start succeeded', {
      durationMs: duration,
      sessionId: response.data.sessionId,
      kycSessionId: response.data.kycSessionId
    });
    return response.data;
  } catch (error: any) {
    const duration = Date.now() - startTime;
    console.error('[LIVENESS API] POST /kyc/liveness/start failed', {
      durationMs: duration,
      status: error.response?.status,
      error: error.response?.data?.error || error.message
    });
    throw new Error(
      error.response?.data?.message || 
      'Failed to initialize face verification. Please try again.'
    );
  }
}

/**
 * Get liveness check results after completion
 * Polls the backend for results from AWS Rekognition
 */
export async function getLivenessResult(kycSessionId: number): Promise<LivenessResultResponse> {
  try {
    const response = await api.get(`/kyc/liveness/${kycSessionId}/result`);
    return response.data;
  } catch (error: any) {
    console.error('Failed to get liveness result:', error);
    throw new Error(
      error.response?.data?.message || 
      'Failed to retrieve verification results. Please try again.'
    );
  }
}

/**
 * Poll for liveness results with retry logic
 * AWS Rekognition may take a few seconds to process
 */
export async function pollLivenessResult(
  kycSessionId: number,
  options: {
    maxAttempts?: number;
    pollInterval?: number;
    onProgress?: (attempt: number) => void;
  } = {}
): Promise<LivenessResultResponse> {
  const maxAttempts = options.maxAttempts ?? 20; // 20 attempts = ~40 seconds
  const pollInterval = options.pollInterval ?? 2000; // 2 seconds
  
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      options.onProgress?.(attempt);
      
      const result = await getLivenessResult(kycSessionId);
      
      // If we got a result (PASSED or FAILED), return it
      if (result.status === 'PASSED' || result.status === 'FAILED') {
        return result;
      }
      
      // Still processing, wait and retry
      if (attempt < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, pollInterval));
      }
    } catch (error: any) {
      // If it's a 404 or "not found", the session might still be processing
      if (error.response?.status === 404 && attempt < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, pollInterval));
        continue;
      }
      
      // Other errors, throw
      throw error;
    }
  }
  
  throw new Error('Verification timeout. The check is still processing in the background.');
}

