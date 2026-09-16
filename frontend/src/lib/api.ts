import axios from 'axios';
import logger from './logger';

// Prefer env overrides; otherwise default to relative /api behind Nginx proxy
const envApiUrl =
  (import.meta as any)?.env?.NEXT_PUBLIC_API_URL ||
  (import.meta as any)?.env?.VITE_API_BASE_URL ||
  (typeof window !== 'undefined' && (window as any).__API_URL__) ||
  '';

const apiBaseUrl = envApiUrl || '/api';

export const api = axios.create({
  baseURL: apiBaseUrl,
  withCredentials: true, // Enable httpOnly cookies
});

// Cookie-based authentication with httpOnly cookies
// CSRF token protection for state-changing requests

// Request queue for handling concurrent 401 errors during token refresh
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (value?: any) => void;
  reject: (reason?: any) => void;
}> = [];

function processQueue(error: Error | null, token: string | null = null) {
  failedQueue.forEach(prom => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
}

// Helper function to get CSRF token from cookies
function getCsrfTokenFromCookie(): string | null {
  if (typeof document === 'undefined') return null;
  
  const cookies = document.cookie.split(';');
  for (const cookie of cookies) {
    const [name, value] = cookie.trim().split('=');
    if (name === 'XSRF-TOKEN' || name === 'csrf-token' || name === 'csrfToken') {
      return decodeURIComponent(value);
    }
  }
  return null;
}

api.interceptors.request.use((config) => {
  config.headers = config.headers ?? {};
  
  // Add CSRF token for state-changing requests (POST, PUT, PATCH, DELETE)
  const method = config.method?.toUpperCase();
  if (method && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrfToken = getCsrfTokenFromCookie();
    if (csrfToken) {
      // Send CSRF token in multiple header formats for compatibility
      config.headers['X-CSRF-Token'] = csrfToken;
      config.headers['X-XSRF-TOKEN'] = csrfToken;
      config.headers['csrf-token'] = csrfToken;
      logger.debug('API', 'Added CSRF token to request', { 
        method, 
        url: config.url,
        hasToken: true,
        tokenPreview: csrfToken.substring(0, 10) + '...',
        allCookies: document.cookie
      });
    } else {
      logger.warn('API', 'No CSRF token found in cookies', { 
        method, 
        url: config.url,
        cookies: document.cookie
      });
    }
  }
  
  // Log API request
  logger.api(`Request: ${config.method?.toUpperCase()} ${config.url}`, {
    method: config.method,
    url: config.url,
    baseURL: config.baseURL,
    headers: config.headers,
    data: config.data,
    params: config.params,
  });
  
  return config;
});

// Redirect to login on unauthorized responses
let isRedirectingUnauthorized = false;
api.interceptors.response.use(
  (response) => {
    // Check for token expiry warning header and refresh proactively
    const tokenExpiringSoon = response.headers['x-token-expiring-soon'];
    if (tokenExpiringSoon === 'true') {
      // Import dynamically to avoid circular dependency
      import('../lib/authRefresh').then(({ handleTokenExpiringSoon }) => {
        handleTokenExpiringSoon();
      });
    }
    
    // Log successful API response
    logger.api(`Response: ${response.config.method?.toUpperCase()} ${response.config.url}`, {
      status: response.status,
      statusText: response.statusText,
      data: response.data,
      headers: response.headers,
    });
    return response;
  },
  (error) => {
    const status = error?.response?.status;
    const config = error?.config;
    const errorData = error?.response?.data;
    const url = config?.url || 'unknown';
    
    // Maintenance mode handling - 503 with maintenanceMode flag
    if (status === 503 && errorData?.maintenanceMode === true) {
      logger.warn('API', 'Maintenance mode detected - redirecting to maintenance page');
      // Redirect to maintenance page
      if (typeof window !== 'undefined' && !window.location.pathname.includes('/maintenance')) {
        window.location.href = '/maintenance';
      }
      return Promise.reject(error);
    }
    
    // OCR-specific error handling - 404 is expected when OCR not available yet
    if (status === 404 && url.includes('/ocr')) {
      // Don't log this as an error - it's expected when OCR processing hasn't started
      return Promise.reject(error);
    }
    
    // Create detailed error context
    const errorContext = {
      status,
      statusText: error?.response?.statusText,
      url,
      method: config?.method?.toUpperCase(),
      baseURL: config?.baseURL,
      requestData: config?.data,
      responseData: errorData,
      message: error?.message,
      timestamp: new Date().toISOString(),
      userAgent: typeof window !== 'undefined' ? window.navigator.userAgent : 'unknown',
    };
    
    // Log API error with full context
    logger.error('API', `Error: ${config?.method?.toUpperCase()} ${url}`, errorContext);
    
    // Additional debugging for 403 errors
    if (status === 403) {
      console.log('============================================');
      console.error('403 FORBIDDEN ERROR - AUTHENTICATION ISSUE');
      console.log('============================================');
      console.error('URL:', url);
      console.error('Method:', config?.method?.toUpperCase());
      console.error('Using cookie-based authentication');
      console.error('Error Data:', errorData);
      console.log('============================================');
    }
    
    // Persist critical errors for debugging (especially auth errors)
    if (status === 401 || status === 403 || status === 500) {
      logger.persistError('API_ERROR', `${status} ${config?.method?.toUpperCase()} ${url}`, errorContext);
    }
    
    // Check if it's a CSRF error (403 with specific message)
    const isCsrfError = status === 403 && (
      errorData?.error === 'csrf_invalid' || 
      errorData?.error === 'csrf_token_invalid' ||
      errorData?.error === 'invalid_csrf_token' ||
      errorData?.message?.toLowerCase().includes('csrf')
    );
    
    // Check if it's a business logic error (403 with specific error codes)
    const isBusinessLogicError = status === 403 && (
      errorData?.error === 'forbidden_state_edit' ||
      errorData?.error === 'forbidden_fields'  // Fields not visible in current state
    );
    
    // Check if it's a permission 403 error (resource access issues, not auth failures)
    // These endpoints can return 403 for ownership/permission issues, not authentication issues
    const isPermissionError = status === 403 && (
      url?.includes('/forms/') && url?.includes('/prefill') ||  // Prefill endpoint
      url?.includes('/applications/') ||                          // Application resources (ownership check) - unified endpoint
      url?.includes('/agents/') ||                                // Agent client management
      errorData?.error === 'forbidden' ||                         // Generic permission denied
      errorData?.error === 'insufficient_permissions'             // Fine-grained permission denied (admin features)
    );
    
    // Handle CSRF errors by refreshing CSRF token and retrying request
    if (isCsrfError) {
      const originalRequest = config as any;
      
      // Skip retry for CSRF refresh endpoint itself to prevent loops
      if (originalRequest._skipCsrfRetry || url?.includes('/auth/csrf-token')) {
        logger.warn('API', 'Skipping CSRF retry for CSRF refresh endpoint', { url });
        return Promise.reject(error);
      }
      
      if (originalRequest._csrfRetry) {
        // Already tried refreshing CSRF, don't retry again
        logger.error('API', 'CSRF token refresh failed, cannot retry', { url, method: config?.method });
        console.log('============================================');
        console.error('[SHIELD] CSRF TOKEN ERROR - REFRESH FAILED');
        console.log('============================================');
        console.error('URL:', url);
        console.error('Method:', config?.method?.toUpperCase());
        console.error('Current CSRF Cookie:', getCsrfTokenFromCookie()?.substring(0, 20) + '...');
        console.error('All Cookies:', document.cookie);
        console.error('');
        console.error('POSSIBLE CAUSES:');
        console.error('1. Backend CSRF cookie is httpOnly (cannot be read by JavaScript)');
        console.error('2. Backend is rotating CSRF tokens on each request');
        console.error('3. Cookie domain mismatch between frontend and backend');
        console.error('4. Backend CSRF middleware is not configured correctly');
        console.error('');
        console.error('SOLUTION: Contact backend team to verify:');
        console.error('  - CSRF cookie must have httpOnly: false');
        console.error('  - Cookie domain must match: ' + window.location.hostname);
        console.error('  - CSRF tokens should not rotate during active sessions');
        console.log('============================================');
        
        logger.persistError('CSRF_ERROR', 'CSRF token refresh failed', {
          ...errorContext,
          authMethod: 'cookie-based',
          cookies: typeof document !== 'undefined' ? document.cookie : 'N/A',
          csrfToken: getCsrfTokenFromCookie()?.substring(0, 20),
          domain: window.location.hostname,
        });
        
        return Promise.reject(error);
      }
      
      originalRequest._csrfRetry = true;
      
      logger.warn('API', 'CSRF error detected, attempting to refresh CSRF token', { url, method: config?.method });
      
      // Refresh CSRF token and retry original request
      return refreshCsrfToken()
        .then(() => {
          logger.info('API', 'CSRF token refreshed, retrying original request');
          // Remove the retry flag and try again
          delete originalRequest._csrfRetry;
          return api(originalRequest);
        })
        .catch(csrfError => {
          logger.error('API', 'Failed to refresh CSRF token', { error: csrfError });
          return Promise.reject(error);
        });
    }
    
    if (isBusinessLogicError) {
      console.log('============================================');
      console.error('[BLOCKED] BUSINESS LOGIC ERROR - APPLICATION STATE');
      console.log('============================================');
      console.error('This application cannot be edited in its current state.');
      console.error('URL:', url);
      console.error('Method:', config?.method?.toUpperCase());
      console.error('Error:', errorData);
      console.log('============================================');
      console.error('Possible reasons:');
      console.error('1. Application is already SUBMITTED');
      console.error('2. Application is APPROVED/CREDIT_DECLINED');
      console.error('3. Application is in a locked state');
      console.log('============================================');
      
      logger.persistError('BUSINESS_LOGIC_ERROR', 'Application state prevents editing', {
        ...errorContext,
        applicationState: errorData?.error,
      });
    }
    
    // Check if it's a deleted account (but skip for logout endpoint to prevent infinite loop)
    if (status === 401 && errorData?.error === 'account_deleted' && !url?.includes('/auth/logout')) {
      logger.warn('API', 'Account has been deleted - clearing state');
      
      // DON'T call logout API - just clear local state directly to avoid infinite loop
      import('../app/auth').then(({ useAuthStore }) => {
        const store = useAuthStore.getState();
        store.setUser(null);
        store.setHasAttemptedAuth(true);
        
        // Clear localStorage
        try {
          localStorage.removeItem('user');
          localStorage.removeItem('currentApplicationId');
          localStorage.removeItem('currentProductKey');
        } catch {}
      });
      
      // Only redirect with error message if NOT on login page
      // If already on login page, let them try to login and see the error from the login form
      if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
        setTimeout(() => {
          window.location.href = '/login?reason=account_deleted';
        }, 100);
      }
      return Promise.reject(error);
    }
    
    // Check if it's an absolute timeout (5-day session expiry)
    if (status === 401 && errorData?.reason === 'absolute_timeout') {
      logger.warn('API', 'Session expired due to absolute timeout - redirecting to login');
      
      // Clear any local state
      import('../app/auth').then(({ useAuthStore }) => {
        useAuthStore.getState().logout();
      });
      
      // Redirect with message
      if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
        window.location.href = '/login?reason=session_expired';
      }
      return Promise.reject(error);
    }
    
    // Handle 401 errors with automatic token refresh
    // Skip refresh endpoint, login endpoint, and logout endpoint to avoid loops
    // Also skip if this is a manual refresh attempt (marked in config)
    const isManualRefresh = (config as any)?._isManualRefresh === true;
    const isLogoutEndpoint = url.includes('/auth/logout');
    if (status === 401 && !url.includes('/auth/refresh') && !url.includes('/auth/login') && !isLogoutEndpoint && !isCsrfError && !isBusinessLogicError && !isManualRefresh) {
      const originalRequest = config as any;
      
      // Prevent infinite retry loops
      if (originalRequest._retry) {
        return Promise.reject(error);
      }
      
      // If already refreshing, queue this request
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then(() => {
          return api(originalRequest);
        }).catch(err => {
          return Promise.reject(err);
        });
      }
      
      originalRequest._retry = true;
      isRefreshing = true;
      
      logger.auth('[SEARCH]" 401 Unauthorized - Attempting token refresh', { url, method: config?.method });
      
      return new Promise((resolve, reject) => {
        // Use the imported AuthApi (will be defined below)
        api.post('/auth/refresh', {})
          .then(() => {
            isRefreshing = false;
            processQueue(null);
            logger.auth('[OK] Token refreshed successfully, retrying original request');
            resolve(api(originalRequest));
          })
          .catch(refreshError => {
            isRefreshing = false;
            processQueue(refreshError as Error);
            
            // Don't redirect if we're already on the login page
            const isOnLoginPage = typeof window !== 'undefined' && window.location.pathname === '/login';
            
            if (!isRedirectingUnauthorized && !isOnLoginPage) {
              isRedirectingUnauthorized = true;
              logger.warn('AUTH', 'Token refresh failed on 401, redirecting to login', {
                errorCode: refreshError?.response?.data?.error,
                errorMessage: refreshError?.response?.data?.message
              });
              
              // Small delay to prevent race conditions
              setTimeout(() => {
                // Clean up auth data
                try {
                  localStorage.removeItem('user');
                  localStorage.removeItem('currentApplicationId');
                  localStorage.removeItem('currentProductKey');
                } catch {}
                
                window.location.href = '/login?session_expired=true';
              }, 100);
            }
            
            reject(refreshError);
          });
      });
    }
    
    // Handle 403 errors (not CSRF, business logic, or permission errors)
    // Permission 403s are for specific resources, not authentication failures
    if (status === 403 && !isRedirectingUnauthorized && !isCsrfError && !isBusinessLogicError && !isPermissionError) {
      const isOnLoginPage = typeof window !== 'undefined' && window.location.pathname === '/login';
      
      if (!isOnLoginPage) {
        isRedirectingUnauthorized = true;
        
        logger.auth('[ALERT] FORBIDDEN ACCESS - Redirecting to login', { url, status });
        logger.persistError('AUTH_REDIRECT', 'Forbidden access detected', { status, url, error: errorData });
        
        // Clean up auth data
        try {
          localStorage.removeItem('user');
          localStorage.removeItem('currentApplicationId');
          localStorage.removeItem('currentProductKey');
        } catch {}
        
        setTimeout(() => {
          if (typeof window !== 'undefined') {
            window.location.href = '/login';
          }
        }, 2000);
      }
    }
    return Promise.reject(error);
  }
);

export type LoginBody = { email: string; password: string; authSource: 'local' | 'paytoday' };
export type RegisterBody = { email: string; password: string; cellPhone: string; privacyPolicyAccepted: boolean; awsConsentAccepted: boolean; role?: string; adminToken?: string; createdByAdminId?: number; firstName?: string; lastName?: string };

// Auth response types
export interface RegisterResponse {
  success?: boolean;
  token?: string;
  // Admin/agent/ops user response (immediate login)
  id?: number;
  email?: string;
  cellPhone?: string | null;
  roles?: string[];
  // OR for regular users (verification email)
  message?: string;
}

// Application types
export interface DraftApplication {
  id: number;
  product_id: number;
  status: string;
  created_at: string;
  updated_at: string;
  product_key: string;
  product_name: string;
  product_short_description: string;
}

export interface ApplicationsResponse {
  items: DraftApplication[];
}

// Error types for new API responses
export interface DuplicateDraftError {
  error: 'draft_exists_for_product';
  details: {
    applicationId: number;
    productId: number;
    createdAt: string;
  };
  message: string;
}

export interface ActiveApplicationExistsError {
  error: 'active_application_exists';
  details: {
    applicationId: number;
    productId: number;
    status: 'SUBMITTED' | 'APPROVED' | 'CREDIT_DECLINED' | string;
    createdAt: string;
  };
  message: string;
}

// Document interfaces
export interface Document {
  id: number;
  docKey: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  capture?: {
    live: boolean;
    cameraFacing: 'user' | 'environment';
    device: 'webcam' | 'mobile' | 'upload';
  };
}

export interface DocumentsResponse {
  items: Document[];
  count: number;
}

export interface KycProfileResponse {
  verified: boolean;
  status: string;
  profile?: {
    surname: string;
    first_names: string;
    id_type: string;
    id_number: string;
    dob: string;
    country: string;
    gender: string;
    verified_at: string;
    latest_kyc_session_id: number;
    updated_at: string;
  };
}

// Async KYC types
export interface KycStatusResponse {
  status: 'PROCESSING' | 'PASSED' | 'FAILED' | 'PENDING_REVIEW';
  completed: boolean;
  processedAt?: string;
  message?: string;
  result?: {
    identity: {
      first_name: string;
      middle_name?: string;
      last_name: string;
      date_of_birth: string;
      sex: 'M' | 'F' | 'Other';
      id_number: string;
      nationality?: string;
    };
    comparisons: any[];
    status?: string;
    notes?: string;
  };
}

export interface KycRunResponse {
  message: string;
  kycSessionId: number;
  jobId: string;
  status: 'PROCESSING';
}

export interface ApplicationAnswersResponse {
  answers: Record<string, any>;
}

export interface ApplicationDetails {
  id: number;
  userId: number | string;
  productId: number | string;
  productKey?: string;
  productName?: string;
  status: string;
  createdAt?: string;
  updatedAt?: string;
  submittedAt?: string | null;
  /** Number of times this application has been sent back to PENDING_CORRECTION. */
  correctionCount: number;
  /** Configured global maximum (system_settings.max_correction_cycles). */
  correctionsLimit: number;
  answers?: Record<string, any>;
}

export interface ApplicationDetailsResponse {
  application: ApplicationDetails;
}

export interface CorrectionsLimitExceededError {
  error: 'corrections_limit_exceeded';
  correctionCount: number;
  limit: number;
  message: string;
}

// Workflow types
export type WorkflowInstance = {
  id: number | string;
  product_key: string;
  application_id: number | string;
  current_state: string;
  updated_at: string;
};

export type WorkflowEvent = {
  id: number | string;
  from_state: string | null;
  to_state: string;
  action?: string | null;
  actor_id?: number | string | null;
  actor_roles_json?: string | null;
  created_at: string;
  snapshot_json?: any;
};

export type WorkflowTransitionResult = { from: string | null; to: string };

// Workflow form definition types
export interface WorkflowCondition {
  field: string;
  equals?: any;
  in?: any[];
}

export interface WorkflowTransition {
  to: string;
  action?: string;
  when?: WorkflowCondition;
}

export interface WorkflowState {
  key: string;
  label?: string;
  editableBy?: string[];
  terminal?: boolean;
  transitions?: WorkflowTransition[];
}

export interface WorkflowDefinition {
  initial: string;
  states: WorkflowState[];
}

// Workflow API response types
export interface WorkflowActionsResponse {
  applicationId: number;
  productKey: string;
  currentState: string;
  availableTransitions: Array<{
    action?: string;
    to: string;
    label?: string;
  }>;
  isTerminal: boolean;
  noWorkflow?: boolean;
}

export interface WorkflowStateResponse {
  productKey: string;
  instance: WorkflowInstance | null;
}

export interface WorkflowEventsResponse {
  events: WorkflowEvent[];
}

// Utility to fetch CSRF token from backend
export async function refreshCsrfToken(): Promise<void> {
  try {
    // Call CSRF endpoint - backend will set CSRF token as a cookie
    // Mark this request to skip CSRF retry logic to prevent infinite loops
    await api.get('/auth/csrf-token', { 
      withCredentials: true,
      headers: { 
        'X-Requested-With': 'XMLHttpRequest'
      },
      _skipCsrfRetry: true // Custom flag to prevent interceptor loops
    } as any);
    
    // Small delay to ensure cookie is set
    await new Promise(resolve => setTimeout(resolve, 100));
    
    // Cookie-based authentication requires CSRF tokens
    const csrfToken = getCsrfTokenFromCookie();
    if (!csrfToken) {
      throw new Error('CSRF token cookie not set after refresh');
    }
    
    logger.info('API', ' CSRF token refreshed successfully', { 
      endpoint: '/auth/csrf-token',
      timestamp: new Date().toISOString(),
      hasToken: !!csrfToken,
      tokenPreview: csrfToken ? csrfToken.substring(0, 10) + '...' : 'N/A'
    });
  } catch (error: any) {
    logger.error('API', ' Failed to fetch CSRF token', { 
      error: error?.message,
      status: error?.response?.status 
    });
    throw error;
  }
}

export const AuthApi = {
  login: (body: LoginBody) => api.post('/auth/login', body),
  register: (body: RegisterBody) => api.post<RegisterResponse>('/auth/register', body),
  // Use /profile instead of /auth/me (backend doesn't have /auth/me)
  // Force fresh data with cache-busting headers to prevent stale 304 responses
  me: () => api.get('/profile', {
    headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' }
  }),
  logout: () => api.post('/auth/logout', {}),
  refresh: (config?: any) => api.post('/auth/refresh', {}, config),
  verifyEmail: (body: { token: string }) => api.post<{ message: string; email: string }>('/auth/verify-email', body),
  changePassword: (body: { currentPassword: string; newPassword: string }) => api.post<{ ok: boolean }>('/auth/password/change', body),
  refreshCsrf: refreshCsrfToken,
  // OTP verification for inactive users
  verifyOtp: (body: { userId: string; otp: string }) => api.post('/auth/otp/verify', body),
  resendOtp: (body: { userId: string; email: string }) => api.post('/auth/otp/resend', body),
  // Password reset
  requestPasswordReset: (email: string) => api.post<{ ok: boolean; message: string }>('/auth/password/reset/request', { email }),
  confirmPasswordReset: (token: string, newPassword: string) => api.post<{ ok: boolean }>('/auth/password/reset/confirm', { token, newPassword }),
  // Public config (no auth required)
  getPublicConfig: () => api.get<{ paytodayForgotPasswordUrl: string | null }>('/auth/public-config'),
};

// OCR Result Interfaces
export interface OcrResult {
  id: number;
  documentId: number;
  documentKey: string;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  mode: 'DETECT_TEXT' | 'ANALYZE_DOCUMENT' | 'ANALYZE_ID' | 'QUERIES';
  pageCount: number | null;
  text: string | null;
  kvPairs: Record<string, unknown> | null;
  queryResults: Record<string, { text: string; confidence?: number }> | null;
  errorMessage: string | null;
  processedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationOcrSummary {
  applicationId: number;
  totalDocuments: number;
  processedDocuments: number;
  pendingDocuments: number;
  failedDocuments: number;
  documents: Array<{
    documentId: number;
    documentKey: string;
    mimeType: string;
    uploadedAt: string;
    ocr: OcrResult | null;
  }>;
}

// OCR Available Response
export interface OcrAvailableResponse {
  available: boolean;
  documents: Array<{
    documentKey: string;
    documentId: number;
    status: string;
    fields: Array<{ path: string; value: any; confidence: number }>;
    avgConfidence: number;
    needsReview: boolean;
  }>;
  canApply: boolean;
  needsReview: boolean;
  totalFields: number;
}

// OCR Preview Response
export interface OcrPreviewResponse {
  fields: Record<string, any>;
  confidence: Record<string, number>;
  warnings: string[];
  lowConfidenceFields: string[];
}

// OCR Apply Response
export interface OcrApplyResponse {
  ok: boolean;
  appliedCount: number;
  skippedCount: number;
}

// OCR Status Response
export interface OcrStatusResponse {
  statuses: Array<{ doc_key: string; status: string }>;
  summary: { 
    total: number; 
    processing: number; 
    completed: number; 
    failed: number;
  };
}

// OCR Review Item
export interface OcrReviewItem {
  review_id: number;
  application_id: number;
  product_name: string;
  user_email: string;
  confidence_score: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CORRECTED';
  created_at: string;
  reviewed_at?: string;
  reviewed_by?: string;
}

// OCR Review Detail
export interface OcrReviewDetail {
  review: {
    review_id: number;
    application_id: number;
    status: string;
    original_data: Record<string, any>;
    corrected_data?: Record<string, any>;
    notes?: string;
    created_at: string;
    reviewed_at?: string;
  };
  application: {
    id: number;
    product_name: string;
    user_email: string;
    status: string;
  };
  documents: Array<{
    document_id: number;
    doc_key: string;
    mime_type: string;
    query_results?: Record<string, { text: string; confidence?: number }>;
  }>;
}

// OCR Stats Response
/** KYC review row from GET /admin/kyc/reviews (manual review queue) */
export interface KycReviewListItem {
  id: number | string;
  kyc_session_id: number | string;
  user_id: number | string;
  review_status: string;
  review_type: string;
  risk_level?: string | null;
  review_notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface OcrStatsResponse {
  pending: number;
  approved: number;
  rejected: number;
  avgConfidence: number;
  totalProcessed: number;
}

// Upload response from blob storage
export interface UploadResponse {
  tempId: number | string; // Backend sometimes returns string
  mimeType: string;
  sizeBytes: number;
  originalName: string;
  message: string;
}

// Uploads & Documents
export const UploadsApi = {
  // Upload file and get tempId (blob stored in DB)
  uploadLocal: async (file: File): Promise<UploadResponse> => {
    console.log('============================================');
    console.log('[UPLOAD] STARTING FILE UPLOAD');
    console.log('============================================');
    console.log('File name:', file.name);
    console.log('File size:', file.size, 'bytes');
    console.log('File type:', file.type);
    console.log('Cookies:', document.cookie);
    const csrfToken = getCsrfTokenFromCookie();
    console.log('CSRF Token:', csrfToken ? csrfToken.substring(0, 10) + '...' : 'Not found');
    console.log('============================================');
    
    const form = new FormData();
    form.append('file', file);
    
    try {
      // DON'T manually set Content-Type for FormData - browser adds boundary automatically
      const response = await api.post('/uploads', form);
      
      console.log('============================================');
      console.log(' UPLOAD SUCCESS');
      console.log('============================================');
      console.log('Response:', response.data);
      console.log('============================================');
      
      // Backend now returns { tempId, mimeType, sizeBytes } instead of { filePath, mimeType, sizeBytes }
      return response.data;
    } catch (error: any) {
      console.log('============================================');
      console.error(' UPLOAD FAILED');
      console.log('============================================');
      console.error('Status Code:', error.response?.status);
      console.error('Status Text:', error.response?.statusText);
      console.error('Error Response:', JSON.stringify(error.response?.data, null, 2));
      console.error('Request URL:', error.config?.url);
      console.error('Request Method:', error.config?.method?.toUpperCase());
      console.error('Request Headers:', error.config?.headers);
      console.error('Error Message:', error.message);
      console.log('============================================');
      
      // Persist error for debugging
      logger.persistError('UPLOAD', `Upload failed: ${error.message}`, {
        status: error.response?.status,
        statusText: error.response?.statusText,
        data: error.response?.data,
        url: error.config?.url,
        method: error.config?.method,
        timestamp: new Date().toISOString(),
      });
      
      throw error;
    }
  },
};

export type RegisterDocumentBody =
  | { docKey: string; tempId: number | string; mimeType?: string; sizeBytes?: number; capture?: any }
  | { docKey: string; filePath: string; mimeType: string; sizeBytes: number } // Legacy support
  | { docKey: string; s3: { bucket: string; key: string }; mimeType: string; sizeBytes: number };

export const DocumentsApi = {
  register: (applicationId: number | string, body: RegisterDocumentBody) =>
    api.post(`/applications/${applicationId}/documents`, body),
};

// KYC - User-scoped model
export const KycApi = {
  // Upload KYC documents for the current user (now using tempId from blob storage)
  uploadDocument: (body: { docKey: string; tempId: number | string; mimeType?: string; sizeBytes?: number; capture?: any } | { docKey: string; filePath: string; mimeType: string; sizeBytes: number } | { docKey: string; s3: { bucket: string; key: string }; mimeType: string; sizeBytes: number }) =>
    api.post('/kyc/documents', body),
  
  // Create a user-scoped KYC session (no applicationId needed)
  createSession: () => api.post('/kyc/sessions', {}),
  // Get the current active KYC session with attached document IDs
  getCurrentSession: () => api.get<{
    id: number;
    documents: { selfie: number | null; idFront: number | null; idBack: number | null; idHold: number | null };
  }>('/kyc/sessions/current'),
  // Set the document type for this session
  setType: (sessionId: number | string, documentType: 'ID_CARD'|'DRIVER_LICENCE'|'PASSPORT') =>
    api.post(`/kyc/sessions/${sessionId}/type`, { documentType }),
  
  // Attach uploaded docs to session using kycDocumentId
  attach: (sessionId: number | string, role: 'selfie'|'id_front'|'id_back'|'id_hold'|'drivers_front'|'passport', kycDocumentId: number | string) =>
    api.post(`/kyc/sessions/${sessionId}/attach`, { role, kycDocumentId }),
  
  // Execute KYC (now returns 202 for async processing)
  // manualIdentityData is optional - if provided, it will be compared with Textract extraction
  // addressData, postalAddressData, contactData, employmentData are saved before KYC to prevent data loss
  run: (sessionId: number | string, payload?: {
    manualIdentityData?: {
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
    };
    addressData?: any;
    postalAddressData?: any;
    contactData?: any;
    employmentData?: any;
  }) => api.post(`/kyc/sessions/${sessionId}/run`, payload || {}),
  
  // NEW: Check KYC session status (async polling)
  getStatus: (sessionId: number | string) => api.get(`/kyc/sessions/${sessionId}/status`),
  
  // Read KYC outcome
  result: (sessionId: number | string) => api.get(`/kyc/sessions/${sessionId}/result`),
  
  // Generate PDF certificate (after PASSED)
  certificate: (sessionId: number | string) => api.post(`/kyc/sessions/${sessionId}/certificate`),

  // Download generated certificate PDF as blob
  downloadCertificate: (userId: number | string) =>
    api.get(`/certificates/download/${userId}`, { responseType: 'blob' }),

  // Pre-compute face comparisons in the background after liveness passes.
  // Fire-and-forget: always returns 202; errors are swallowed by the backend.
  precomputeFaceMatch: (sessionId: number | string) =>
    api.post(`/kyc/sessions/${sessionId}/precompute-face-match`, {}),
  
  // Check user's KYC status (legacy endpoint for compatibility)
  // Force fresh data with cache-busting headers to prevent stale 304 responses
  status: (days: number = 90) => api.get('/kyc/status', { 
    params: { days },
    headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' }
  }),
  
  // Liveness endpoints (AWS Amplify integration)
  startLivenessSession: () => api.post('/kyc/liveness/start', {}),
  getLivenessResult: (kycSessionId: number | string) => api.get(`/kyc/liveness/${kycSessionId}/result`),
  
  // Get user's KYC profile details
  // Force fresh data with cache-busting headers to prevent stale 304 responses
  profile: () => api.get('/kyc/profile', {
    headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' }
  }),
  
  // List user's KYC documents
  listDocuments: () => api.get<DocumentsResponse>('/kyc/documents'),
  
  // View/download a KYC document
  viewDocument: (documentId: number | string) => api.get(`/kyc/documents/${documentId}/content`, { responseType: 'blob' }),
};

export const MobileHandoffApi = {
  create: (kycSessionId: number | string) =>
    api.post<{ token: string; pin: string; url: string; expiresAt: string }>('/kyc/mobile-handoff/create', { kycSessionId }),

  authenticate: (token: string, pin: string) =>
    api.post<{ ok: boolean; kycSessionId: number; userId: string }>('/kyc/mobile-handoff/authenticate', { token, pin }),

  getStatus: (token: string) =>
    api.get<{ status: 'PENDING' | 'AUTHENTICATED' | 'COMPLETED' | 'EXPIRED'; expiresAt: string }>(`/kyc/mobile-handoff/${token}/status`),

  complete: (token: string) =>
    api.post<{ ok: boolean }>(`/kyc/mobile-handoff/${token}/complete`, {}),
};

export const ApplicationsApi = {
  // Create application - now blocks duplicates per product (409 error)
  create: (productKey: string) => api.post('/applications', { productKey }),
  
  patchAnswers: (
    applicationId: number | string,
    answers: Record<string, any>
  ) => api.patch(`/applications/${applicationId}/answers`, { answers }),
  putSection: (
    applicationId: number | string,
    sectionKey: string,
    data: any
  ) => api.put(`/applications/${applicationId}/section/${sectionKey}`, { data }),
  
  // List applications with optional status filter and pagination
  list: (status?: string, page?: number, size?: number) => {
    const params: any = {};
    if (status) params.status = status;
    if (page) params.page = page;
    if (size) params.size = size;
    return api.get<ApplicationsResponse>('/applications', { params });
  },
  
  // Convenience endpoint for draft applications
  getDrafts: () => api.get<ApplicationsResponse>('/applications/drafts'),
  
  // List documents for a specific application
  listDocuments: (applicationId: number | string) => api.get<DocumentsResponse>(`/applications/${applicationId}/documents`),
  
  // View/download an application document
  viewDocument: (applicationId: number | string, documentId: number | string) => api.get(`/applications/${applicationId}/documents/${documentId}/content`, { responseType: 'blob' }),
  
  // Preview signature document (before submission)
  previewSignatureDocument: (applicationId: number | string) => api.get(`/applications/${applicationId}/signature-preview`, { responseType: 'blob' }),
  
  // Get application details for continued editing
  getDetails: (applicationId: number | string) =>
    api.get<ApplicationDetailsResponse>(`/applications/${applicationId}`),
  
  // Get application answers for continued editing
  getAnswers: (applicationId: number | string) => api.get(`/applications/${applicationId}/answers`),
  // Get combined application state (answers + sections)
  getState: (applicationId: number | string) => api.get(`/applications/${applicationId}/state`),

  // Workflow endpoints
  getWorkflow: (applicationId: number | string) => api.get<WorkflowStateResponse>(`/applications/${applicationId}/workflow`),
  getWorkflowEvents: (applicationId: number | string) => api.get<WorkflowEventsResponse>(`/applications/${applicationId}/workflow/events`),
  getWorkflowActions: (applicationId: number | string) => api.get<WorkflowActionsResponse>(`/applications/${applicationId}/workflow/actions`),
  transitionWorkflow: (
    applicationId: number | string,
    body: { action?: string; to?: string }
  ) => api.post<WorkflowTransitionResult>(`/applications/${applicationId}/workflow/transition`, body),
  
  // Submit application (admin/ops can pass force=true to override the corrections limit)
  submit: (applicationId: number | string, opts?: { force?: boolean }) =>
    api.post<{ status: string; snapshot: any }>(
      `/applications/${applicationId}/submit${opts?.force ? '?force=true' : ''}`
    ),
  
  // Cancel application (user self-cancel, DRAFT/SUBMITTED only)
  cancel: (applicationId: number | string) => api.post<{ success: boolean; applicationId: number; status: string; message: string }>(`/applications/${applicationId}/cancel`),
  
  // Get application sections (for repeater/group data)
  getSections: (applicationId: number | string) => api.get<{ [sectionKey: string]: any }>(`/applications/${applicationId}/sections`),
  
  // Update application section (for repeater/group data)
  updateSection: (applicationId: number | string, sectionKey: string, data: any) => 
    api.put(`/applications/${applicationId}/section/${sectionKey}`, { data }),
  
  // Loan Offers (Client)
  getOffer: (applicationId: number | string) =>
    api.get<{ offer: any }>(`/applications/${applicationId}/offer`),
  respondToOffer: (applicationId: number | string, decision: 'ACCEPT' | 'REJECT') =>
    api.post<{ success: boolean; decision: string; new_status: string }>(`/applications/${applicationId}/offer/respond`, { decision }),
};

// Products
export interface ProductSummary {
  id?: string;
  key: string;
  name: string;
  description?: string;
  category?: string | null;
}

export interface ProductsListResult {
  products: ProductSummary[];
  /** Present when the accreditation check is enabled and either failed or the agent is not accredited. */
  accreditationStatus?: { error: string };
}

export const ProductsApi = {
  list: async (): Promise<ProductsListResult> => {
    const { data } = await api.get<{
      products: { id?: string; product_key: string; name: string; short_description?: string; category?: string | null }[];
      accreditationStatus?: { error: string };
    }>(
      '/products'
    );
    return {
      products: (data.products || []).map((p) => ({ id: p.id, key: p.product_key, name: p.name, description: p.short_description ?? '', category: p.category ?? null })),
      accreditationStatus: data.accreditationStatus,
    };
  },
  /** Fetch ALL products (including inactive/unlisted) for admin dashboard chips. */
  listAll: async (): Promise<ProductSummary[]> => {
    const { data } = await api.get<{ products: { id?: string; product_key: string; key_slug?: string; name: string; short_description?: string; category?: string | null }[] }>(
      '/products', { params: { active: false, listed: false } }
    );
    return (data.products || []).map((p) => ({
      id: p.id,
      key: p.product_key ?? p.key_slug ?? '',
      name: p.name,
      description: p.short_description ?? '',
      category: p.category ?? null,
    }));
  },
  form: async (productKey: string) => api.get(`/forms/${productKey}`),
};

export const LookupsApi = {
  /**
   * Fetch dropdown options by category
   * @param category - Dropdown category (e.g., 'bank_name', 'bank_branch')
   * @param q - Optional search string
   * @param parentValue - Optional parent value for dependent dropdowns (e.g., filter branches by bank)
   */
  list: (category: string, q: string = '', parentValue?: string) => 
    api.get(`/lookups/${category}`, { params: { q, parentValue } }),
};

// Workflow catalogue — state keys and labels aggregated from all product definitions
export const WorkflowApi = {
  /** Returns all unique workflow state keys and labels across all products. */
  getStates: () => api.get<Array<{ key: string; label: string }>>('/workflow/states'),
};

// Orchestration API for form workflows
export const OrchestrationApi = {
  /**
   * Execute an orchestration action
   * @param orchestratorKey - Orchestrator identifier (e.g., 'nedbank_funeral')
   * @param action - Action to execute (e.g., 'loadAccounts', 'generateQuote')
   * @param applicationId - Application ID
   * @param params - Optional action-specific parameters
   */
  execute: (orchestratorKey: string, action: string, applicationId: number, params?: Record<string, any>) =>
    api.post(`/orchestrate/${orchestratorKey}/${action}`, { applicationId, params }),
  
  /**
   * Get orchestrator information
   * @param orchestratorKey - Orchestrator identifier
   */
  getInfo: (orchestratorKey: string) =>
    api.get(`/orchestrate/${orchestratorKey}`),
};

// Metadata API for api_metadata field
export const MetadataApi = {
  /**
   * Get api_metadata for an application
   */
  get: (applicationId: number) =>
    api.get(`/applications/${applicationId}/metadata`),
  
  /**
   * Update (merge) api_metadata for an application
   */
  update: (applicationId: number, updates: Record<string, any>) =>
    api.patch(`/applications/${applicationId}/metadata`, { updates }),
  
  /**
   * Clear api_metadata for an application (admin only)
   */
  clear: (applicationId: number) =>
    api.delete(`/applications/${applicationId}/metadata`),
};

// Forms by application (filtered)
export interface FormPrefillResponse {
  prefilled: Record<string, any>;
  applied: string[];
  availableSources: string[];
}

export const FormsApi = {
  byApplication: (applicationId: number | string) => api.get(`/forms/by-application/${applicationId}`),
  byProductKey: (productKey: string) => api.get(`/forms/${productKey}`),
  kycOnboarding: () => api.get('/forms/kyc_onboarding'),
  getPrefill: (productKey: string, clientId?: string | number) => 
    api.get<FormPrefillResponse>(`/forms/${productKey}/prefill`, { 
      params: clientId ? { clientId } : undefined 
    }),
};

// ============================================
// Profile API Types (Normalized Structure)
// ============================================

export interface User {
  id: string;
  email: string;
  cellPhone: string | null;
  roles: string[];
  kycStatus: 'NONE' | 'PENDING' | 'PASSED' | 'FAILED';
  kycPassedAt: string | null;
  kycValidUntil: string | null;
  emailVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Identity {
  id: string;
  title?: string;
  first_name: string;
  middle_name?: string;
  last_name: string;
  date_of_birth: string;
  sex: 'M' | 'F' | 'Other';
  nationality: string;
  place_of_birth?: string;
  country_of_birth?: string;
  residence_status?: string;
  qualification_level?: string;
  id_type: string;
  id_number: string;
  passport_issue_date?: string;
  passport_expiry_date?: string;
  passport_issue_place?: string;
  passport_issue_country?: string;
  has_multiple_citizenships?: boolean | null;
  is_us_citizen?: boolean | null;
  has_foreign_tax_obligations?: boolean | null;
  compliance_details?: string | null;
  marital_status?: string | null;
  married_in_community_of_property?: boolean | null;
  spouse_first_name?: string | null;
  spouse_last_name?: string | null;
  spouse_id_number?: string | null;
  spouse_date_of_birth?: string | null;
  verification_source: 'AWS' | 'AGENT';
  verified_at: string;
  confidence_score?: number;
  created_at: string;
  updated_at: string;
}

export interface ContactDetails {
  id: string;
  mobile_country_code: string;
  mobile_number: string;
  email: string;
  allow_email: boolean;
  allow_sms: boolean;
  allow_phone: boolean;
  allow_direct_mail: boolean;
  created_at: string;
  updated_at: string;
}

export interface Address {
  id: string;
  address_type: 'POSTAL' | 'RESIDENTIAL';
  unit_number?: string;
  building_name?: string;
  street_number?: string;
  street_name?: string;
  address_line_1: string;
  address_line_2?: string;
  suburb?: string;
  city: string;
  region?: string;
  postal_code?: string;
  country: string;
  is_primary: boolean;
  created_at: string;
  updated_at: string;
}

export interface Employment {
  id: string;
  income_sources?: string | null; // comma-separated keys e.g. "PERMANENT_EMPLOYEE,COMMISSION_EARNER"
  employment_status: string;
  occupation?: string;
  designation?: string;
  employer_name?: string;
  income_frequency?: string;
  total_monthly_income?: number;
  married_in_community_of_property: boolean;
  srcfunds_salary: boolean;
  srcfunds_business: boolean;
  srcfunds_investment: boolean;
  srcfunds_pension: boolean;
  srcfunds_other: boolean;
  srcfunds_other_description?: string;
  created_at: string;
  updated_at: string;
}

export interface CompleteProfileResponse {
  user: User;
  identity: Identity | null;
  contact: ContactDetails | null;
  addresses: Address[];
  employment: Employment | null;
}

// Update request types
export interface IdentityUpdate {
  title?: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  dateOfBirth?: string;
  sex?: 'M' | 'F' | 'Other';
  nationality?: string;
  placeOfBirth?: string;
  countryOfBirth?: string;
  residenceStatus?: string;
  qualificationLevel?: string;
  idType?: string;
  idNumber?: string;
  passportIssueDate?: string;
  passportExpiryDate?: string;
  passportIssuePlace?: string;
  passportIssueCountry?: string;
  hasMultipleCitizenships?: boolean;
  isUsCitizen?: boolean;
  hasForeignTaxObligations?: boolean;
  complianceDetails?: string;
  maritalStatus?: string;
  marriedInCommunityOfProperty?: boolean;
  spouseFirstName?: string;
  spouseLastName?: string;
  spouseIdNumber?: string;
  spouseDateOfBirth?: string;
}

export interface ContactUpdate {
  mobileCountryCode?: string;
  mobileNumber?: string;
  email?: string;
  allowEmail?: boolean;
  allowSms?: boolean;
  allowPhone?: boolean;
  allowDirectMail?: boolean;
}

export interface AddressUpdate {
  addressType: 'POSTAL' | 'RESIDENTIAL';
  unitNumber?: string;
  buildingName?: string;
  streetNumber?: string;
  streetName?: string;
  addressLine1?: string;
  addressLine2?: string;
  suburb?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  country?: string;
  isPrimary?: boolean;
}

export interface EmploymentUpdate {
  incomeSources?: string[];       // new: array of income source keys
  employmentStatus?: string;      // legacy / backward compat
  occupation?: string;
  designation?: string;
  employerName?: string;
  incomeFrequency?: string;
  totalMonthlyIncome?: number;
  marriedInCommunityOfProperty?: boolean;
  srcfundsSalary?: boolean;
  srcfundsBusiness?: boolean;
  srcfundsInvestment?: boolean;
  srcfundsPension?: boolean;
  srcfundsOther?: boolean;
  srcfundsOtherDescription?: string;
}

export interface ApiSuccessResponse {
  ok: boolean;
  message: string;
  addressId?: number;
}

// AWS Configuration
export interface AwsConfig {
  key: string;
  value: any;
  valueType: 'string' | 'number' | 'boolean' | 'json';
  description: string | null;
  isSensitive: boolean;
  category: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

export interface AwsConfigListResponse {
  configs: AwsConfig[];
}

export interface SystemSetting {
  key: string;
  value: any;
  valueType: 'string' | 'number' | 'boolean' | 'json';
  description: string | null;
  isSensitive: boolean;
  category: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

export interface SystemSettingsListResponse {
  settings: SystemSetting[];
}

// SFTP Export
export interface SftpExport {
  id: string;
  applicationId: string | null;
  productKey: string;
  status: 'PENDING' | 'UPLOADING' | 'SUCCESS' | 'FAILED' | 'RETRYING';
  csvFilename: string;
  zipFilename: string | null;
  remoteCsvPath: string | null;
  remoteZipPath: string | null;
  fileSizeBytes: number | null;
  attemptCount: number;
  maxAttempts: number;
  lastAttemptAt: string | null;
  nextRetryAt: string | null;
  errorMessage: string | null;
  exportedAt: string | null;
  scheduleId?: string | null;
  isBatch?: boolean;
  rowCount?: number | null;
  sftpConfigId?: string | null;
  userEmail?: string | null;
  userId?: string | null;
  notificationSent: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SftpExportsResponse {
  items: SftpExport[];
  total: number;
  page: number;
  /** Page size (server uses `size` query param + response field). */
  size: number;
  hasNext: boolean;
}

export interface SftpBatchRun {
  id: string;
  scheduleId: string;
  scheduleName: string;
  status: string;
  rowCount: number | null;
  csvFilename: string | null;
  remoteCsvPath: string | null;
  errorMessage: string | null;
  createdAt: string;
  exportedAt: string | null;
  lastAttemptAt: string | null;
  attemptCount: number;
}

export interface SftpBatchRunsResponse {
  items: SftpBatchRun[];
  total: number;
  page: number;
  size: number;
  hasNext: boolean;
}

export interface SftpExportDetails {
  id: string;
  applicationId: string | null;
  productKey: string;
  sftpConfigId: string | null;
  status: string;
  csvFilename: string;
  zipFilename: string | null;
  remoteCsvPath: string | null;
  remoteZipPath: string | null;
  fileSizeBytes: number | null;
  attemptCount: number;
  maxAttempts: number;
  lastAttemptAt: string | null;
  nextRetryAt: string | null;
  errorMessage: string | null;
  scheduleId?: string | null;
  isBatch?: boolean;
  rowCount?: number | null;
  configName?: string | null;
  userEmail?: string | null;
  userId?: string | null;
  exportedAt: string | null;
  notificationSent: boolean;
  createdAt: string;
  updatedAt: string;
}

// SFTP Configuration
export interface SftpConfiguration {
  id: string;
  name: string;
  productKey: string | null;
  host: string;
  port: number;
  username: string;
  rootPath: string;
  enabled: boolean;
  usePasswordAuth: boolean;
  retryIntervalMinutes: number;
  maxRetryAttempts: number;
  failureNotificationEmail: string | null;
  successNotificationEmail: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SftpConfigurationsResponse {
  items: SftpConfiguration[];
}

export interface SftpConfigurationFormData {
  id?: string;
  name: string;
  productKey?: string | null;
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  rootPath: string;
  enabled: boolean;
  usePasswordAuth: boolean;
  retryIntervalMinutes: number;
  maxRetryAttempts: number;
  failureNotificationEmail?: string | null;
  successNotificationEmail?: string | null;
  ipWhitelist?: string[];
}

export interface SftpTestConnectionResponse {
  success: boolean;
  message: string;
  error?: string;
}

export interface SftpTestUploadStep {
  step: string;
  ok: boolean;
  ms: number;
  detail?: string;
}

export interface SftpTestUploadResponse {
  success: boolean;
  message: string;
  steps: SftpTestUploadStep[];
  error?: string;
}

// ============================================
// Scheduled SFTP exports
// ============================================

export type SftpScheduleLookbackMode = 'INCREMENTAL' | 'SNAPSHOT' | 'WINDOW';
export type SftpExportFormat = 'STANDARD' | 'NEDBANK_TCS';

export interface SftpSchedule {
  id: string;
  sftpConfigId: string;
  sftpConfigName: string | null;
  productKey: string;
  name: string;
  scheduleCron: string;
  timezone: string;
  statusFilter: string[];
  lookbackMode: SftpScheduleLookbackMode;
  lookbackHours: number | null;
  enabled: boolean;
  exportFormat: SftpExportFormat;
  fileExtension: string;
  fileNamePrefix: string | null;
  staticFilename: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastExportedSubmittedAt: string | null;
  lastRunStatus: string | null;
  lastRunExportId: string | null;
  lastRunRowCount: number | null;
  lastRunError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SftpScheduleFormData {
  sftpConfigId: string;
  productKey: string;
  name: string;
  scheduleCron: string;
  timezone: string;
  statusFilter?: string[] | null;
  lookbackMode: SftpScheduleLookbackMode;
  lookbackHours?: number | null;
  enabled: boolean;
  exportFormat: SftpExportFormat;
  fileExtension: string;
  fileNamePrefix: string | null;
  staticFilename: boolean;
}

export interface SftpScheduleListResponse {
  items: SftpSchedule[];
}

export interface SftpScheduleDetailResponse {
  schedule: SftpSchedule;
  recentRuns: Array<{
    id: string;
    status: string;
    row_count: number | null;
    error_message: string | null;
    csv_filename: string | null;
    remote_csv_path: string | null;
    attempt_count: number;
    last_attempt_at: string | null;
    exported_at: string | null;
    created_at: string;
  }>;
}

export interface SftpSchedulePreviewResponse {
  next: string[];
}

// Legacy profile types (deprecated)
export type UserProfile = {
  marital_status?: string | null;
  cellphone_number?: string | null;
  residential?: { line1?: string; line2?: string; city?: string; postal_code?: string; country?: string } | null;
  postal?: { line1?: string; line2?: string; city?: string; postal_code?: string; country?: string } | null;
  kycAnswers?: Record<string, any>;
  kyc_data?: string | null; // JSON string from legacy backend
};

export type GetProfileResponse = {
  id: number | string;
  email: string;
  cellPhone?: string | null;
  profile?: UserProfile | null;
  kyc?: Record<string, any> | null;
};

// ============================================
// Profile API
// ============================================

export const ProfileApi = {
  // Normalized endpoints (uses /profile/complete and specific resource updates)
  getComplete: () => api.get<CompleteProfileResponse>('/profile/complete', {
    headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' }
  }),
  updateIdentity: (body: IdentityUpdate) => api.put<ApiSuccessResponse>('/profile/identity', body),
  updateContact: (body: ContactUpdate) => api.put<ApiSuccessResponse>('/profile/contact', body),
  updateAddress: (body: AddressUpdate) => api.put<ApiSuccessResponse>('/profile/address', body),
  updateEmployment: (body: EmploymentUpdate) => api.put<ApiSuccessResponse>('/profile/employment', body),
  
  // Legacy endpoint for backward compatibility
  get: () => api.get<GetProfileResponse>('/profile', {
    headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' }
  }),
  update: (body: Partial<UserProfile> & { kycAnswers?: Record<string, any> }) => api.put('/profile', body),
  
  // Profile Security
  canChangePassword: () => api.get<{ canChangePassword: boolean; isPayTodayUser: boolean }>('/profile/can-change-password'),
  changePassword: (body: { currentPassword: string; newPassword: string }) => api.post<ApiSuccessResponse>('/profile/change-password', body),
  changeEmail: (body: { newEmail: string }) => api.post<{ ok: boolean; message: string; pendingEmail: string }>('/profile/change-email', body),
  verifyEmailChange: (body: { token: string }) => api.post<{ ok: boolean; message: string; newEmail: string }>('/profile/verify-email-change', body),
};

// Agent APIs
export const AgentApi = {
  // Client Management
  searchClient: (params: { email?: string; phone?: string; id_number?: string; id_type?: 'NATIONAL_ID' | 'PASSPORT' | 'DRIVER_LICENSE' }) =>
    api.get('/agents/clients/search', { params }),
  createClient: (body: { email?: string; useAliasEmail?: boolean; firstName: string; lastName: string; idNumber: string; metadata?: any }) =>
    api.post('/agents/clients', body),
  generateAliasEmail: (clientUserId: number) =>
    api.post<{ email: string }>('/agents/kyc/generate-alias-email', { clientUserId }),
  listClients: (params?: { search?: string; kycStatus?: string; page?: number; size?: number }) => api.get('/agents/clients', {
    params,
    headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' }
  }),
  getClient: (userId: string) => api.get(`/agents/clients/${userId}`, {
    headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' }
  }),
  setClientCisNumberIfMissing: (userId: string, cisNumber: string) =>
    api.post<{ ok: true }>(`/agents/clients/${userId}/cis-number`, { cisNumber }),

  resetClientKyc: (clientId: string) =>
    api.post(`/agent-clients/${clientId}/reset-kyc`),

  // Agent KYC Orchestration
  uploadKycDocument: (
    params: { clientUserId: string; role: string; file: File; fileName: string },
    onUploadProgress?: (percent: number) => void
  ) => {
    const formData = new FormData();
    formData.append('file', params.file, params.fileName);
    formData.append('clientUserId', params.clientUserId);
    formData.append('role', params.role);
    formData.append('fileName', params.fileName);
    return api.post('/agents/kyc/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (e) => {
        if (onUploadProgress && e.total) {
          onUploadProgress(Math.round((e.loaded / e.total) * 100));
        }
      },
    });
  },

  replaceKycDocument: (
    params: { clientUserId: string; role: 'ID_FRONT' | 'ID_BACK'; file: File; fileName: string },
    onUploadProgress?: (percent: number) => void
  ) => {
    const formData = new FormData();
    formData.append('file', params.file, params.fileName);
    formData.append('clientUserId', params.clientUserId);
    formData.append('role', params.role);
    formData.append('fileName', params.fileName);
    return api.post('/agents/kyc/replace-document', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (e) => {
        if (onUploadProgress && e.total) {
          onUploadProgress(Math.round((e.loaded / e.total) * 100));
        }
      },
    });
  },

  verifyTempUploads: (tempIds: number[]) =>
    api.get<{ valid: boolean; missing: number[] }>(
      `/agents/kyc/temp-uploads/verify?tempIds=${tempIds.join(',')}`
    ),
  runKyc: (body: { 
    clientUserId: string; 
    documentType: 'ID_CARD'|'DRIVER_LICENCE'|'PASSPORT'; 
    documents: Array<{ role: string; tempId: number; mimeType: string; sizeBytes: number }>;
    identity: {
      title?: string;
      firstName: string;
      lastName: string;
      middleName?: string;
      dateOfBirth: string;
      sex: 'M'|'F'|'';
      nationality: string;
      idType?: string;
      idNumber: string;
      maritalStatus?: string;
      qualificationLevel?: string;
      placeOfBirth?: string;
      countryOfBirth?: string;
      residenceStatus?: string;
      passportIssueDate?: string;
      passportExpiryDate?: string;
      passportIssuePlace?: string;
      passportIssueCountry?: string;
      hasMultipleCitizenships?: boolean;
      isUsCitizen?: boolean;
      hasForeignTaxObligations?: boolean;
      complianceDetails?: string;
      marriedInCommunityOfProperty?: boolean;
      spouseFirstName?: string;
      spouseLastName?: string;
      spouseIdNumber?: string;
      spouseDateOfBirth?: string;
      // Address fields (backward compatibility)
      unitNumber?: string;
      buildingName?: string;
      streetNumber?: string;
      streetName?: string;
      addressLine1?: string;
      address?: string;
      addressLine2?: string;
      suburb?: string;
      city?: string;
      region?: string;
      country?: string;
      postalCode?: string;
    };
    contact?: {
      mobileCountryCode?: string;
      mobileNumber?: string;
      email?: string;
      allowEmail?: boolean;
      allowSms?: boolean;
      allowPhone?: boolean;
      allowDirectMail?: boolean;
    };
    address?: {
      addressType: 'RESIDENTIAL' | 'POSTAL';
      unitNumber?: string;
      buildingName?: string;
      streetNumber?: string;
      streetName?: string;
      addressLine1?: string;
      addressLine2?: string;
      suburb?: string;
      city: string;
      region: string;
      postalCode?: string;
      country: string;
      isPrimary?: boolean;
    };
    employment?: {
      incomeSources?: string[];
      employmentStatus?: string;
      occupation?: string;
      designation?: string;
      employerName?: string;
      incomeFrequency?: string;
      totalMonthlyIncome?: number;
      marriedInCommunityOfProperty?: boolean;
      srcfundsSalary?: boolean;
      srcfundsBusiness?: boolean;
      srcfundsInvestment?: boolean;
      srcfundsPension?: boolean;
      srcfundsOther?: boolean;
      srcfundsOtherDescription?: string;
    };
    lifeHealthScreening: {
      cancelledPreviousFuneralPolicy: 'yes' | 'no';
      bpCholesterolDiabetes: 'yes' | 'no';
      tbOrHiv: 'yes' | 'no';
      declinedLifeMedical: 'yes' | 'no';
      lungsLiverKidneysEpilepsy: 'yes' | 'no';
      heartStrokeCancerParalysis: 'yes' | 'no';
    };
  }) =>
    api.post('/agents/kyc/run', body),
  getKycStatus: (userId: string) => api.get(`/agents/kyc/status/${userId}`),
  getKycDocuments: (clientUserId: string) => api.get(`/agents/kyc/documents/${clientUserId}`),
  
  // Agent KYC Verification (existing clients)
  getClientVerificationStatus: (clientUserId: number) => 
    api.get(`/agents/kyc/verify-status/${clientUserId}`),
  getLifeHealthScreening: (clientUserId: number) =>
    api.get<{
      complete: boolean;
      lifeCoverRestricted: boolean;
      reason: string | null;
      answers: {
        cancelledPreviousFuneralPolicy: 'yes' | 'no';
        bpCholesterolDiabetes: 'yes' | 'no';
        tbOrHiv: 'yes' | 'no';
        declinedLifeMedical: 'yes' | 'no';
        lungsLiverKidneysEpilepsy: 'yes' | 'no';
        heartStrokeCancerParalysis: 'yes' | 'no';
      } | null;
    }>(`/agents/clients/${clientUserId}/life-health-screening`),
  upsertLifeHealthScreening: (
    clientUserId: number,
    body: {
      cancelledPreviousFuneralPolicy: 'yes' | 'no';
      bpCholesterolDiabetes: 'yes' | 'no';
      tbOrHiv: 'yes' | 'no';
      declinedLifeMedical: 'yes' | 'no';
      lungsLiverKidneysEpilepsy: 'yes' | 'no';
      heartStrokeCancerParalysis: 'yes' | 'no';
    }
  ) =>
    api.put<{
      complete: boolean;
      lifeCoverRestricted: boolean;
      reason: string | null;
      answers: {
        cancelledPreviousFuneralPolicy: 'yes' | 'no';
        bpCholesterolDiabetes: 'yes' | 'no';
        tbOrHiv: 'yes' | 'no';
        declinedLifeMedical: 'yes' | 'no';
        lungsLiverKidneysEpilepsy: 'yes' | 'no';
        heartStrokeCancerParalysis: 'yes' | 'no';
      } | null;
    }>(`/agents/clients/${clientUserId}/life-health-screening`, body),
  verifyExistingClient: (body: { clientUserId: number; confirmed: boolean; notes?: string }) =>
    api.post('/agents/kyc/verify-existing', body),
  getClientDocumentUrl: (clientUserId: number, docKey: 'id_front' | 'id_back') =>
    `${apiBaseUrl}/agents/kyc/documents/${clientUserId}/${docKey}/view`,
  updateClientDetails: (clientUserId: number, body: {
    cellPhone?: string;
    residentialAddress?: {
      unitNumber?: string;
      buildingName?: string;
      streetNumber?: string;
      streetName?: string;
      addressLine1: string;
      addressLine2?: string;
      suburb?: string;
      city: string;
      region: string;
      postalCode?: string;
      country: string;
    };
    postalAddress?: {
      unitNumber?: string;
      buildingName?: string;
      streetNumber?: string;
      streetName?: string;
      addressLine1: string;
      addressLine2?: string;
      suburb?: string;
      city: string;
      region: string;
      postalCode?: string;
      country: string;
    };
    contact?: {
      mobileCountryCode?: string;
      mobileNumber?: string;
      email?: string;
      allowEmail?: boolean;
      allowSms?: boolean;
      allowPhone?: boolean;
      allowDirectMail?: boolean;
    };
    employment?: {
      incomeSources?: string[];
      occupation?: string;
      designation?: string;
      employerName?: string;
      incomeFrequency?: string;
      totalMonthlyIncome?: number;
      srcfundsOtherDescription?: string;
    };
  }) => api.post(`/agents/kyc/update-details/${clientUserId}`, body),

  // Agent Application Management
  listApplications: (params?: { 
    productKey?: string; 
    status?: string; 
    fromDate?: string; 
    toDate?: string;
    clientName?: string;
    page?: number;
    size?: number;
  }) => api.get('/agents/applications', { params }),
  getClientApplications: (clientId: string, includeCancelled = false) =>
    api.get(`/agents/clients/${clientId}/applications`, {
      params: includeCancelled ? { includeCancelled: true } : undefined,
    }),
  createApplication: (clientId: string, body: { productKey?: string; productId?: number }) =>
    api.post('/agents/applications', { clientUserId: clientId, ...body }),
  // Get full application details (answers, sections) for agent-created apps
  getApplication: (applicationId: string) => api.get(`/agents/applications/${applicationId}`),
  updateApplication: (applicationId: string, body: { answers?: any; status?: string; notes?: string }) => {
    // Normalize payload: if callers pass flat fields instead of { answers: {...} }, wrap them
    const allowedTopLevelKeys = new Set(['answers', 'status', 'notes']);
    const hasAnswersKey = Object.prototype.hasOwnProperty.call(body ?? {}, 'answers');
    let payload: any = body;

    if (!hasAnswersKey) {
      const otherKeys = Object.keys(body ?? {}).filter((k) => !allowedTopLevelKeys.has(k));
      if (otherKeys.length > 0) {
        payload = { answers: body };
      }
    }

    // Changed: /agent-applications route deleted, now uses unified /applications
    return api.put(`/applications/${applicationId}`, payload);
  },
  updateApplicationAnswers: (clientId: string, applicationId: string, body: { section_key: string; answers: any }) =>
    api.put(`/agents/applications/${applicationId}/answers`, { clientUserId: clientId, ...body }),
  // Agent submit uses unified /applications PUT with status
  submitApplication: (
    clientId: string,
    applicationId: string,
    body?: { notes?: string; answers?: Record<string, any> },
    opts?: { force?: boolean }
  ) =>
    api.put(
      `/applications/${applicationId}${opts?.force ? '?force=true' : ''}`,
      { status: 'SUBMITTED', clientUserId: clientId, ...(body || {}) }
    ),

  // Agent cancel application - now uses unified endpoint
  cancelApplication: (applicationId: string, body?: { reason?: string; notes?: string }) =>
    api.post<{ success: boolean; applicationId: number; status: string; message: string }>(`/applications/${applicationId}/cancel`, body || {}),
  
  // Agent Form Definitions
  listForms: () => api.get('/agents/forms'),
  getForm: (productKey: string) => api.get(`/agents/forms/${productKey}`),

  // Financial configuration for form calculations (prime rate etc.)
  getFinancialConfig: () => api.get<{ prime_rate: number }>('/agents/forms/financial-config'),
  
  // FATCA operations for clients
  getFatcaLookups: () => api.get('/fatca/lookups'),
  getFatcaData: (userId: string) => api.get(`/fatca/${userId}`),
  createFatcaData: (body: any) => api.post('/fatca', body),
  updateFatcaData: (fatcaId: string, body: any) => api.put(`/fatca/${fatcaId}`, body),
  
  // Client Profile Management (normalized)
  updateClientIdentity: (userId: string, data: any) =>
    api.put(`/agents/clients/${userId}/identity`, data),
  updateClientContact: (userId: string, data: any) => 
    api.put(`/agent/clients/${userId}/contact`, data),
  updateClientAddress: (userId: string, data: any) => 
    api.put(`/agent/clients/${userId}/address`, data),
  updateClientEmployment: (userId: string, data: any) => 
    api.put(`/agent/clients/${userId}/employment`, data),
  
  // Offer Management
  getClientApplicationOffer: async (applicationId: string | number) => {
    const response = await api.get(`/agents/applications/${applicationId}/offer`);
    return response.data;
  },
  respondToClientOffer: async (applicationId: string | number, decision: 'ACCEPT' | 'REJECT') => {
    const response = await api.post(`/agents/applications/${applicationId}/offer/respond`, { decision });
    return response.data;
  },

  // Self-stats dashboard
  getDashboardStats: (params?: { from?: string; to?: string; productKey?: string }) =>
    api.get('/agents/dashboard/stats', { params }),
};

// Admin APIs
export const AdminApi = {
  // Applications
  listApplications: (params?: { status?: string; product_id?: number; agent_id?: number; date_from?: string; date_to?: string; page?: number; limit?: number }) => 
    api.get('/admin/applications', { params }),
  listSubmittedApplications: (page = 1, size = 25, filters?: {
    status?: string;
    productKey?: string;
    agentId?: string;
    clientName?: string;
    fromDate?: string;
    toDate?: string;
    q?: string;
  }) => {
    const params: any = { page, size };
    if (filters?.status) params.status = filters.status;
    if (filters?.productKey) params.productKey = filters.productKey;
    if (filters?.agentId) params.agentId = filters.agentId;
    if (filters?.clientName) params.clientName = filters.clientName;
    if (filters?.fromDate) params.fromDate = filters.fromDate;
    if (filters?.toDate) params.toDate = filters.toDate;
    if (filters?.q) params.q = filters.q;
    
    return api.get('/admin/applications/submitted', { params });
  },
  getApplicationFull: (applicationId: number | string) => api.get(`/admin/applications/${applicationId}/full`),
  getApplicationDetails: (applicationId: number | string) => api.get(`/integrations/applications/${applicationId}/details`),
  updateApplicationStatus: (applicationId: number | string, body: { status: string }) => api.post(`/admin/applications/${applicationId}/status`, body),
  // Workflow-aware endpoints
  getWorkflowActions: (applicationId: number | string) => api.get<WorkflowActionsResponse>(`/admin/applications/${applicationId}/workflow-actions`),
  transitionApplication: (applicationId: number | string, body: { action: string; notes?: string }) => 
    api.post<{ ok: boolean; from: string; to: string; applicationId: number }>(`/admin/applications/${applicationId}/transition`, body),
  approveApplication: (applicationId: number | string, body?: { interest_rate?: number; monthly_payment?: number; approved_amount?: number; loan_term_months?: number; notes?: string; expires_at?: string }) =>
    api.post(`/admin/applications/${applicationId}/approve`, body),
  createOffer: (applicationId: number | string, body: { approved_amount: number; interest_rate: number; loan_term_months?: number; expires_at: string }) =>
    api.post(`/admin/applications/${applicationId}/offer`, body),
  rejectApplication: (applicationId: number | string, body: { reason: string; notes?: string; action?: string }) =>
    api.post(`/admin/applications/${applicationId}/transition`, { action: body.action || 'decline', notes: `${body.reason}${body.notes ? ` - ${body.notes}` : ''}` }),
  cancelApplication: (applicationId: number | string, body: { reason: string; notes?: string }) => api.post<{ success: boolean; applicationId: number; status: string; message: string }>(`/admin/applications/${applicationId}/cancel`, body),
  exportApplicationsCSV: (productKey?: string, agentId?: string, fromDate?: string, toDate?: string, planType?: string) => {
    const params = new URLSearchParams();
    if (productKey) params.append('product', productKey);
    if (agentId) params.append('agentId', agentId);
    if (fromDate) params.append('fromDate', fromDate);
    if (toDate) params.append('toDate', toDate);
    if (planType) params.append('planType', planType);
    const queryString = params.toString();
    return api.get(`/admin/applications/export/csv${queryString ? `?${queryString}` : ''}`, {
      responseType: 'text',
      headers: {
        'Accept': 'text/csv'
      }
    });
  },
  getProductsForExport: () => api.get('/admin/applications/products'),
  exportApplicationsZip: () => api.get('/admin/applications/export/csv-zip', {
    responseType: 'blob',
    headers: { Accept: 'application/zip' }
  }),
  
  // OCR
  retryOcr: (applicationId: number | string, body?: { docKeys?: string[]; clearExisting?: boolean }) => 
    api.post<{ success: boolean; message: string; stats: { documentsQueued: number; ocrRecordsCleared: number; verificationsCleared: number } }>(`/admin/applications/${applicationId}/retry-ocr`, body || {}),

  // Forms
  upsertForm: (product: string, body: any) => api.post(`/admin/forms/${product}/upsert`, body),
  activateForm: (product: string) => api.post(`/admin/forms/${product}/activate`, {}),

  // Product Visibility Management
  getProductVisibility: () => 
    api.get('/admin/products/visibility'),
  updateProductVisibility: (productId: number, data: {
    target_audience: string;
    show_in_listing?: boolean;
    is_active?: boolean;
  }) => 
    api.patch(`/admin/products/${productId}/visibility`, data),

  // Product Notification Settings
  getProductNotificationSettings: () =>
    api.get('/admin/products/notification-settings'),

  // Notifications
  sendNotification: (body: any) => api.post('/admin/notifications', body),
  sendNotificationsBulk: (body: any) => api.post('/admin/notifications/bulk', body),
  listUserNotifications: () => api.get('/notifications'),
  markNotificationRead: (deliveryId: number | string) => api.post(`/notifications/${deliveryId}/read`, {}),

  // Lookups
  upsertLookup: (category: string, body: any) => api.post(`/admin/lookups/${category}`, body),

  // KYC Reviews (manual review when automated KYC disabled)
  listKycReviews: (params?: { status?: string }) => api.get<{ items: KycReviewListItem[] }>('/admin/kyc/reviews', { params }),
  reviewKycSession: (sessionId: number | string, body: { action: 'APPROVE' | 'REJECT'; reason?: string; notes?: string }) =>
    api.post(`/admin/kyc/reviews/${sessionId}`, body),
  
  // User Management
  listUsers: (params?: { role?: string; kyc_status?: string; onboarded_by_agent_id?: number; email_search?: string; page?: number; limit?: number }) =>
    api.get('/admin/users', { params }),
  getUserDetail: (userId: string | number) =>
    api.get(`/admin/users/${userId}/detail`),
  updateUser: (userId: number | string, body: { roles?: string[]; kyc_status?: string; notes?: string }) => 
    api.put(`/admin/users/${userId}`, body),
  updateUserRoles: (userId: number | string, roles: string[]) => 
    api.put(`/admin/users/${userId}/roles`, { roles }),
  deleteUser: (userId: number | string) => api.delete(`/admin/users/${userId}`),
  resetUserPassword: (userId: number | string, body?: { sendEmail?: boolean; temporaryPassword?: string }) =>
    api.post(`/admin/users/${userId}/reset-password`, body || {}),
  unlockUser: (userId: number) => api.post(`/admin/users/${userId}/unlock`, {}),
  disableUser: (userId: number | string) => api.post(`/admin/users/${userId}/disable`, {}),
  enableUser: (userId: number | string) => api.post(`/admin/users/${userId}/enable`, {}),
  resetUserKyc: (userId: string | number) => api.post(`/admin/users/${userId}/kyc-reset`),

  // Client Maintenance
  searchClients: (params: { q?: string; page?: number; limit?: number }) =>
    api.get('/admin/clients', { params }),
  getClientDetail: (userId: string | number) =>
    api.get(`/admin/clients/${userId}`),
  getClientKycDocuments: (userId: string | number, sessionId: string | number) =>
    api.get(`/admin/clients/${userId}/kyc-sessions/${sessionId}/documents`),

  // Risk
  createRiskEvent: (body: any) => api.post('/admin/risk/events', body),

  // Reports
  getPerfReport: () => api.get('/admin/reports/perf'),
  getTimeOnTaskReport: () => api.get('/admin/reports/time-on-task'),
  getSummaryReport: () => api.get('/admin/reports/summary'),
  getApplicationsByDay: (params?: { from?: string; to?: string }) => api.get('/admin/reports/applications/by-day', { params }),
  getApplicationStats: (params?: { date_from?: string; date_to?: string }) => api.get('/admin/reports/applications', { params }),
  getKycStats: (params?: { date_from?: string; date_to?: string }) => api.get('/admin/reports/kyc', { params }),
  listApplicationsReport: (params?: { status?: string; q?: string; offset?: number; limit?: number; from?: string; to?: string }) => api.get('/admin/reports/applications', { params }),
  listUsersReport: (params?: { kycStatus?: string; role?: string; q?: string; locked?: string; offset?: number; limit?: number }) => api.get('/admin/reports/users', { params }),
  listKycSessionsReport: (params?: { status?: string; from?: string; to?: string; offset?: number; limit?: number }) => api.get('/admin/reports/kyc/sessions', { params }),
  listAuditRecent: (params?: { action?: string; userId?: string|number; limit?: number }) => api.get('/admin/audit/recent', { params }),

  getAgentDormantClients: (params?: {
    mode?: 'summary' | 'detail';
    fromDate?: string; toDate?: string;
    agentId?: string; kycStatus?: string; productId?: string;
    offset?: number; limit?: number;
  }) => api.get('/admin/reports/agent-dormant-clients', { params }),

  exportAgentDormantClientsCSV: (params?: {
    fromDate?: string; toDate?: string;
    agentId?: string; kycStatus?: string; productId?: string;
  }) => api.get('/admin/reports/agent-dormant-clients/export', {
    params,
    responseType: 'text' as const,
    headers: { Accept: 'text/csv' },
  }),

  getDraftApplicationsPerAgent: (params?: {
    mode?: 'summary' | 'detail';
    fromDate?: string; toDate?: string;
    productId?: string; agentId?: string;
    offset?: number; limit?: number;
  }) => api.get('/admin/reports/draft-applications', { params }),

  exportDraftApplicationsPerAgentCSV: (params?: {
    fromDate?: string; toDate?: string;
    productId?: string; agentId?: string;
  }) => api.get('/admin/reports/draft-applications/export', {
    params,
    responseType: 'text' as const,
    headers: { Accept: 'text/csv' },
  }),

  searchAgents: (q: string) =>
    api.get<{ items: Array<{ id: number; name: string; email: string }> }>('/admin/agents/search', { params: { q } }),

  getStuckApplications: (params?: {
    states?: string;
    productId?: string; agentId?: string;
    offset?: number; limit?: number;
  }) => api.get('/admin/reports/stuck-applications', { params }),

  exportStuckApplicationsCSV: (params?: {
    states?: string;
    productId?: string; agentId?: string;
  }) => api.get('/admin/reports/stuck-applications/export', {
    params,
    responseType: 'text' as const,
    headers: { Accept: 'text/csv' },
  }),

  getAgentActivity: (params?: {
    mode?: 'summary' | 'detail';
    fromDate?: string; toDate?: string;
    productId?: string; agentId?: string;
    offset?: number; limit?: number;
  }) => api.get('/admin/reports/agent-activity', { params }),

  exportAgentActivityCSV: (params?: {
    mode?: 'summary' | 'detail';
    fromDate?: string; toDate?: string;
    productId?: string; agentId?: string;
  }) => api.get('/admin/reports/agent-activity/export', {
    params,
    responseType: 'text' as const,
    headers: { Accept: 'text/csv' },
  }),

  getApprovalDecisions: (params?: {
    from?: string; to?: string;
    product_id?: number;
    decision?: 'APPROVED' | 'CREDIT_DECLINED' | 'REFERRED';
    actor_id?: string;
    page?: number;
    limit?: number;
  }) => api.get('/admin/reports/approval-decisions', { params }),

  exportApprovalDecisionsCSV: (params?: {
    from?: string; to?: string;
    product_id?: number;
    decision?: 'APPROVED' | 'CREDIT_DECLINED' | 'REFERRED';
    actor_id?: string;
  }) => api.get('/admin/reports/approval-decisions/export', {
    params,
    responseType: 'text' as const,
    headers: { Accept: 'text/csv' },
  }),

  // ── Dashboard endpoints ────────────────────────────────────────────────────
  getDashboardOverview: (params?: { from?: string; to?: string; productKey?: string; source?: string; status?: string; agentId?: number }) =>
    api.get('/admin/dashboard/overview', { params }),
  getDashboardTrend: (params?: { from?: string; to?: string; productKey?: string; source?: string }) =>
    api.get('/admin/dashboard/trend', { params }),
  getDashboardProcessingTimes: (params?: { from?: string; to?: string; productKey?: string }) =>
    api.get('/admin/dashboard/processing-times', { params }),
  getDashboardPortfolio: (params?: { from?: string; to?: string; productKey?: string; source?: string; status?: string }) =>
    api.get('/admin/dashboard/portfolio', { params }),
  getDashboardAgentPerf: (params?: { from?: string; to?: string; productKey?: string }) =>
    api.get('/admin/dashboard/agents', { params }),

  // Downloads (issue tokens)
  issueApplicationDocumentDownload: (body: { applicationId: number; documentId: number }) => api.post('/admin/downloads/application-document', body),
  issueKycDocumentDownload: (body: { kycDocumentId: number; ttlSec?: number }) => api.post('/admin/downloads/kyc-document', body),
  // Client will open GET /downloads/:token in new tab

  // AWS Credentials Management
  listAwsCredentials: () => api.get('/admin/aws/credentials'),
  createAwsCredentials: (body: { name: string; accessKeyId: string; secretAccessKey: string; region?: string; roleArn?: string }) => 
    api.post('/admin/aws/credentials', body),
  validateAwsCredentials: (body: { name: string; accessKeyId: string; secretAccessKey: string; region?: string; roleArn?: string }) => 
    api.post('/admin/aws/credentials/validate', body),
  activateAwsCredentials: (name: string) => api.post('/admin/aws/credentials/activate', { name }),
  deleteAwsCredentials: (name: string) => api.delete(`/admin/aws/credentials/${name}`),
  
  // AWS Configuration Management
  listAwsConfig: (category?: string) => api.get<AwsConfigListResponse>('/admin/aws-config', { params: category ? { category } : undefined }),
  getAwsConfig: (key: string) => api.get<AwsConfig>(`/admin/aws-config/${key}`),
  updateAwsConfig: (key: string, value: any) => api.put(`/admin/aws-config/${key}`, { value }),
  deleteAwsConfig: (key: string) => api.delete(`/admin/aws-config/${key}`),
  refreshAwsConfig: () => api.post('/admin/aws-config/refresh', {}),
  
  // System Settings Management (Feature Flags, App Config)
  listSystemSettings: (category?: string) => api.get<SystemSettingsListResponse>('/admin/system-settings', { params: category ? { category } : undefined }),
  getSystemSetting: (key: string) => api.get<SystemSetting>(`/admin/system-settings/${key}`),
  updateSystemSetting: (key: string, value: any) => api.put(`/admin/system-settings/${key}`, { value }),
  deleteSystemSetting: (key: string) => api.delete(`/admin/system-settings/${key}`),
  
  // API Key Management
  listApiKeys: () => api.get('/admin/api-keys'),
  getApiKey: (id: string | number) => api.get(`/admin/api-keys/${id}`),
  generateApiKey: (body: { name: string; scopes: string[]; expiresInDays?: number }) => 
    api.post('/admin/api-keys', body),
  updateApiKeyScopes: (id: string | number, body: { scopes: string[] }) =>
    api.patch(`/admin/api-keys/${id}/scopes`, body),
  revokeApiKey: (id: string | number, body?: { reason?: string }) =>
    api.patch(`/admin/api-keys/${id}/revoke`, body || {}),
  deactivateApiKey: (id: string | number) => 
    api.patch(`/admin/api-keys/${id}/deactivate`, {}),
  activateApiKey: (id: string | number) => 
    api.patch(`/admin/api-keys/${id}/activate`, {}),

  // OCR Methods (Admin/Ops only)
  getDocumentOcr: (applicationId: number | string, documentId: number | string) => 
    api.get(`/applications/${applicationId}/documents/${documentId}/ocr`),
  getApplicationOcr: (applicationId: number | string) => 
    api.get<ApplicationOcrSummary>(`/applications/${applicationId}/ocr`),
  retryDocumentOcr: (applicationId: number | string, documentId: number | string) => 
    api.post(`/applications/${applicationId}/documents/${documentId}/ocr/retry`, {}),
  
  // OCR Review Methods (Admin only)
  getOcrReviews: (params?: { status?: string; limit?: number; offset?: number }) =>
    api.get<{ reviews: OcrReviewItem[]; total: number }>('/admin/ocr-reviews', { params }),
  getOcrReviewDetail: (applicationId: number | string) =>
    api.get<OcrReviewDetail>(`/admin/applications/${applicationId}/ocr-review`),
  submitOcrReview: (applicationId: number | string, data: {
    status: 'APPROVED' | 'REJECTED' | 'CORRECTED';
    notes?: string;
    correctedData?: Record<string, any>;
  }) =>
    api.post<{ ok: boolean }>(`/admin/applications/${applicationId}/ocr-review`, data),
  getOcrStats: () =>
    api.get<OcrStatsResponse>('/admin/ocr-reviews/stats'),
  
  // SFTP Export Management
  listSftpExports: (params?: { status?: string; productKey?: string; applicationId?: string; page?: number; size?: number }) =>
    api.get<SftpExportsResponse>('/admin/sftp-exports', { params }),
  getSftpExportDetails: (id: string) =>
    api.get<SftpExportDetails>(`/admin/sftp-exports/${id}`),
  retrySftpExport: (id: string) =>
    api.post<{ success: boolean; message: string }>(`/admin/sftp-exports/${id}/retry`, {}),
  listBatchExportRuns: (params?: { scheduleId?: string; status?: string; page?: number; size?: number }) =>
    api.get<SftpBatchRunsResponse>('/admin/sftp-exports/batch-runs', { params }),
  manualExportApplication: (applicationId: string | number) =>
    api.post<{ success: boolean; message: string }>(`/admin/applications/${applicationId}/export-sftp`, {}),
  
  // SFTP Configuration Management
  listSftpConfigurations: () =>
    api.get<SftpConfigurationsResponse>('/admin/sftp-configurations'),
  createSftpConfiguration: (data: SftpConfigurationFormData) =>
    api.post<{ ok: boolean; message: string }>('/admin/sftp-configurations', data),
  updateSftpConfiguration: (id: string, data: SftpConfigurationFormData) =>
    api.post<{ ok: boolean; message: string }>('/admin/sftp-configurations', { ...data, id }),
  testSftpConnection: (id: string) =>
    api.post<SftpTestConnectionResponse>(`/admin/sftp-configurations/${id}/test`, {}),
  testSftpUpload: (id: string) =>
    api.post<SftpTestUploadResponse>(`/admin/sftp-configurations/${id}/test-upload`, {}),
  deleteSftpConfiguration: (id: string) =>
    api.delete(`/admin/sftp-configurations/${id}`),

  // Scheduled SFTP exports
  listSftpSchedules: (filters?: { enabled?: boolean; productKey?: string }) => {
    const params = new URLSearchParams();
    if (filters?.enabled !== undefined) params.set('enabled', String(filters.enabled));
    if (filters?.productKey) params.set('productKey', filters.productKey);
    const qs = params.toString();
    return api.get<SftpScheduleListResponse>(`/admin/sftp-schedules${qs ? `?${qs}` : ''}`);
  },
  getSftpSchedule: (id: string) =>
    api.get<SftpScheduleDetailResponse>(`/admin/sftp-schedules/${id}`),
  createSftpSchedule: (data: SftpScheduleFormData) =>
    api.post<{ success: boolean; id: string }>('/admin/sftp-schedules', data),
  updateSftpSchedule: (id: string, data: SftpScheduleFormData) =>
    api.put<{ success: boolean; id: string }>(`/admin/sftp-schedules/${id}`, data),
  deleteSftpSchedule: (id: string) =>
    api.delete(`/admin/sftp-schedules/${id}`),
  runSftpScheduleNow: (id: string) =>
    api.post<{ success: boolean; message: string }>(`/admin/sftp-schedules/${id}/run-now`, {}),
  previewSftpCron: (cron: string, timezone: string) =>
    api.post<SftpSchedulePreviewResponse>('/admin/sftp-schedules/preview-cron', { cron, timezone }),
  
  // Email Credentials Management
  listEmailCredentials: () =>
    api.get<{ items: any[] }>('/admin/email/credentials'),
  createEmailCredential: (data: {
    name: string;
    apiKey: string;
    fromEmail: string;
    fromName: string;
    active?: boolean;
  }) =>
    api.post<{ ok: boolean; reloaded: boolean }>('/admin/email/credentials', data),
  validateEmailCredential: (name: string) =>
    api.post<{ valid: boolean; testedAt: string }>('/admin/email/credentials/validate', { name }),
  activateEmailCredential: (name: string) =>
    api.post<{ ok: boolean; active: string; reloaded: boolean }>('/admin/email/credentials/activate', { name }),
  deleteEmailCredential: (name: string) =>
    api.delete(`/admin/email/credentials/${name}`),
  
  // Product Access Management
  listProducts: () =>
    api.get<{ products: any[] }>('/admin/products'),
  getUserProductAccess: (userId: number | string) =>
    api.get<{ userId: number; userEmail: string; products: any[]; totalCount: number }>(`/admin/users/${userId}/product-access`),
  grantProductAccess: (userId: number | string, productId: number) =>
    api.post<{ success: boolean; userId: number; productId: number; productName: string }>(`/admin/users/${userId}/product-access`, { productId }),
  revokeProductAccess: (userId: number | string, productId: number) =>
    api.delete<{ success: boolean; userId: number; productId: number }>(`/admin/users/${userId}/product-access/${productId}`),
  getProductUsers: (productId: number | string) =>
    api.get<{ productId: number; productName: string; users: any[]; totalCount: number }>(`/admin/products/${productId}/users`),

  // Email testing
  listEmailScenarios: () =>
    api.get<{ scenarios: { scenario: string; category: string; label: string; description: string }[] }>('/admin/email-tests/scenarios'),
  sendEmailTest: (payload: { scenario: string; email: string }) =>
    api.post<{ ok: boolean; scenario: string; email: string; sentAt: string }>('/admin/email-tests/send', payload),
  sendCustomEmailTest: (payload: { to: string; subject: string; html: string; text?: string; cc?: string[]; bcc?: string[] }) =>
    api.post<{ ok: boolean; success: boolean; messageId?: string; sentAt: string }>('/admin/email-tests/send-custom', payload),

  // Notifications API provider config
  listNotificationsConfig: () =>
    api.get<{ items: { name: string; baseUrl: string; isActive: boolean; testedAt: string | null; createdAt: string; updatedAt: string }[] }>('/admin/notifications/config'),
  upsertNotificationsConfig: (payload: { name: string; baseUrl: string; apiKey: string; active?: boolean }) =>
    api.post<{ ok: boolean }>('/admin/notifications/config', payload),
  activateNotificationsConfig: (name: string) =>
    api.post<{ ok: boolean; active: string }>('/admin/notifications/config/activate', { name }),
  deleteNotificationsConfig: (name: string) =>
    api.delete<void>(`/admin/notifications/config/${encodeURIComponent(name)}`),
  testNotificationsConnection: () =>
    api.post<{ ok: boolean; testedAt: string; error?: string; templates?: string[] }>('/admin/notifications/config/test-connection', {}),

  // Bulk user upload
  bulkUploadUsers: (users: Array<{ email: string; role: string; firstName?: string; lastName?: string; cellPhone?: string; agentProfile?: Record<string, string> }>) =>
    api.post<BulkUploadResponse>('/admin/users/bulk-upload', { users }),

  downloadBulkUploadTemplate: async () => {
    const response = await api.get('/admin/users/bulk-upload/template', { responseType: 'blob' });
    const blob = new Blob([response.data as BlobPart], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'bulk-upload-template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
  },
};

// ============================================
// User-facing OCR API
// ============================================

export const OcrApi = {
  // Check if OCR data is available for an application
  checkAvailable: (applicationId: number | string) => 
    api.get<OcrAvailableResponse>(`/applications/${applicationId}/ocr-available`),
  
  // Get OCR preview data for review
  getPreview: (applicationId: number | string, documentKey?: string) => 
    api.get<OcrPreviewResponse>(`/applications/${applicationId}/ocr-preview`, {
      params: documentKey ? { documentKey } : undefined
    }),
  
  // Apply OCR data to application answers
  applyData: (applicationId: number | string, options?: { 
    documentKeys?: string[]; 
    fields?: string[] 
  }) => 
    api.post<OcrApplyResponse>(
      `/applications/${applicationId}/apply-ocr`,
      options
    ),
  
  // Get detailed OCR status for all documents
  getStatus: (applicationId: number | string) => 
    api.get<OcrStatusResponse>(`/applications/${applicationId}/ocr-status`),
};

// ============================================
// Agent Profile API
// ============================================

export interface AgentProfileFieldDefinition {
  id: number;
  field_key: string;
  field_label: string;
  field_type: 'text' | 'dropdown' | 'boolean' | 'date' | 'numeric';
  options_category: string | null;
  required: boolean;
  helper_text: string | null;
  display_order: number;
  active: boolean;
}

export interface AgentProfileResponse {
  definitions: AgentProfileFieldDefinition[];
  values: Record<string, string | null>;
}

export interface AgentProfilePrefillResponse {
  values: Record<string, string | null>;
}

export const AgentProfileApi = {
  // Get agent's profile (field definitions + values)
  getProfile: () =>
    api.get<AgentProfileResponse>('/agent/profile'),
  
  // Update agent's profile values
  updateProfile: (values: Record<string, string | null>) =>
    api.patch<{ ok: boolean; updated: string[] }>('/agent/profile', { values }),
  
  // Get profile values for prefill (simple key-value map)
  getPrefill: () =>
    api.get<AgentProfilePrefillResponse>('/agent/profile/prefill'),
};

// ============================================
// Admin Agent Profile API
// ============================================

export interface AdminAgentProfileFieldsResponse {
  definitions: AgentProfileFieldDefinition[];
}

export interface AdminAgentProfileResponse {
  user: {
    id: number;
    email: string;
    username: string;
    role: string;
  };
  definitions: AgentProfileFieldDefinition[];
  values: Record<string, string | null>;
}

export interface BulkUploadResponse {
  created: Array<{ email: string; userId: number }>;
  skipped: Array<{ email: string; reason: string }>;
  errors: Array<{ email: string; error: string }>;
  summary: {
    total: number;
    created: number;
    skipped: number;
    errors: number;
  };
}

export interface AdminAgentsWithProfilesResponse {
  agents: Array<{
    id: number;
    email: string;
    username: string;
    profileCompletion: {
      total: number;
      filled: number;
      percentage: number;
      missingRequired: string[];
    };
  }>;
}

export const AdminAgentProfileApi = {
  // List all field definitions
  listFieldDefinitions: (activeOnly: boolean = true) =>
    api.get<AdminAgentProfileFieldsResponse>('/admin/agent-profile-fields', { 
      params: { activeOnly: activeOnly ? 'true' : 'false' } 
    }),
  
  // Create a new field definition
  createFieldDefinition: (data: {
    field_key: string;
    field_label: string;
    field_type?: string;
    options_category?: string | null;
    required?: boolean;
    helper_text?: string | null;
    display_order?: number;
  }) =>
    api.post<{ ok: boolean; id: number }>('/admin/agent-profile-fields', data),
  
  // Update a field definition
  updateFieldDefinition: (id: number, data: {
    field_label?: string;
    field_type?: string;
    options_category?: string | null;
    required?: boolean;
    helper_text?: string | null;
    display_order?: number;
    active?: boolean;
  }) =>
    api.patch<{ ok: boolean }>(`/admin/agent-profile-fields/${id}`, data),
  
  // Delete (soft) a field definition
  deleteFieldDefinition: (id: number) =>
    api.delete<{ ok: boolean }>(`/admin/agent-profile-fields/${id}`),
  
  // Get a specific agent's profile
  getAgentProfile: (userId: number) =>
    api.get<AdminAgentProfileResponse>(`/admin/agents/${userId}/profile`),
  
  // Update a specific agent's profile
  updateAgentProfile: (userId: number, values: Record<string, string | null>) =>
    api.patch<{ ok: boolean; updated: string[] }>(`/admin/agents/${userId}/profile`, { values }),
  
  // List all agents with their profile completion status
  listAgentsWithProfiles: () =>
    api.get<AdminAgentsWithProfilesResponse>('/admin/agents/with-profiles'),
};

// ============================================================
// Data Subject Rights API
// ============================================================

export interface DataExportResponse {
  success: boolean;
  exportId: string;
  message: string;
  expiresAt: string;
}

export interface ConsentResponse {
  consents: Array<{
    id: number;
    consent_type: string;
    consent_given: boolean;
    consent_version: string | null;
    consented_at: string;
    withdrawn_at: string | null;
    ip_address: string | null;
    user_agent: string | null;
  }>;
}

export interface CanDeleteResponse {
  canDelete: boolean;
  reason?: string;
  activeApplications?: number;
}

export interface DeleteAccountRequest {
  password: string;
  confirmDelete: boolean;
}

export const DataSubjectRightsApi = {
  requestDataExport: () => api.post<DataExportResponse>('/data-subject-rights/export'),
  downloadExport: (exportId: string) => api.get(`/data-subject-rights/export/${exportId}`, { responseType: 'blob' }),
  getConsents: () => api.get<ConsentResponse>('/data-subject-rights/consents'),
  createConsent: (data: { consentType: string; consentVersion?: string }) => api.post('/data-subject-rights/consents', data),
  withdrawConsent: (consentType: string) => api.post(`/data-subject-rights/consents/${consentType}/withdraw`),
  checkCanDelete: () => api.get<CanDeleteResponse>('/data-subject-rights/delete/check'),
  deleteAccount: (data: DeleteAccountRequest) => api.post('/data-subject-rights/delete', data),
};

// ============================================================
// Income Verification API
// ============================================================

export interface UnpaidDebitOrder {
  date: string;
  description: string;
  month: string;
}

export interface IncomeVerification {
  id: number;
  applicationId: number;
  userId?: number;
  userEmail?: string;
  incomeType: 'salary' | 'commission';
  declaredIncome: number | null;
  extractedAverage: number | null;
  variancePercent: number | null;
  monthlyCredits?: Array<{ month: string; amount: number }>;
  detectedBank: string;
  nameMatchStatus: 'MATCH' | 'MISMATCH' | 'UNKNOWN';
  declaredName?: string;
  extractedName?: string;
  status: 'PENDING' | 'PASSED' | 'FLAGGED' | 'REVIEWED' | 'ERROR';
  flags: string[];
  unpaidDebitOrderCount: number | null;
  unpaidDebitOrders?: UnpaidDebitOrder[];
  reviewNotes?: string;
  reviewedBy?: number;
  reviewedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ListIncomeVerificationsResponse {
  verifications: IncomeVerification[];
  pagination: {
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
  };
}

export interface IncomeVerificationStatsResponse {
  stats: {
    flagged: number;
    pending: number;
    passed: number;
    error: number;
  };
}

export interface IncomeVerificationDetailResponse {
  verification: IncomeVerification;
}

export const AdminIncomeVerificationApi = {
  // List income verifications with filters
  list: (params?: {
    status?: string;
    fromDate?: string;
    toDate?: string;
    limit?: number;
    offset?: number;
  }) =>
    api.get<ListIncomeVerificationsResponse>('/admin/income-verifications', { params }),

  // Get verification statistics
  getStats: () =>
    api.get<IncomeVerificationStatsResponse>('/admin/income-verifications/stats'),

  // Get verification details by ID
  getById: (id: number) =>
    api.get<IncomeVerificationDetailResponse>(`/admin/income-verifications/${id}`),

  // Get verification for a specific application
  getByApplicationId: (applicationId: number) =>
    api.get<IncomeVerificationDetailResponse>(`/admin/applications/${applicationId}/income-verification`),

  // Review a verification
  review: (id: number, data: { status: 'REVIEWED' | 'PASSED' | 'FLAGGED'; reviewNotes?: string }) =>
    api.post<{ ok: boolean; message: string }>(`/admin/income-verifications/${id}/review`, data),

  // Retry verification for an application
  retry: (applicationId: number) =>
    api.post<{ ok: boolean; result: any }>(`/admin/applications/${applicationId}/income-verification/retry`),

  // Get transaction data for debugging (parsed transactions; raw Textract blocks
  // are fetched separately via getRawTableData, on demand, since they can be huge)
  getTransactionData: (id: number) =>
    api.get<{
      allTransactions: any[];
      monthlyCredits: any[];
      calculationBreakdown: {
        bankDetected: string;
        totalTransactions: number;
        totalCredits: number;
        totalDebits: number;
        monthsFound: number;
        largestPerMonth: any[];
        /** False for records saved before calculation_metadata existed — no accurate weight/exclusion trace available. */
        hasDetailedBreakdown: boolean;
        streams?: Array<{
          streamIndex: number;
          medianValue: number;
          streamAverage: number;
          months: Array<{
            month: string;
            amount: number;
            weight: number;
            status: 'full' | 'soft_weighted' | 'hard_excluded';
            reason?: string;
          }>;
        }>;
        payCycleConfig?: { normalGapMaxDays: number; missedIncomeGapDays: number; minCycleGapDays: number };
        outlierConfig?: { softOutlierPercent: number; hardExcludePercent: number; minMonthsAfterExclusion: number };
        averageCalculation: {
          sum: number;
          count: number;
          average: number;
        };
      };
      detectedBank: string;
      unpaidDebitOrderCount: number;
      unpaidDebitOrders: UnpaidDebitOrder[];
      unpaidDebitOrderThreshold: number;
    }>(`/admin/income-verifications/${id}/transactions`),

  // Raw AWS Textract table blocks (TABLE/CELL/WORD only, trimmed for display) —
  // fetched lazily, only when the admin expands the "Raw Table Data" card.
  getRawTableData: (id: number) =>
    api.get<{
      rawTableData: any[] | null;
    }>(`/admin/income-verifications/${id}/raw-table-data`),
};

// Invoice Verification API
// ============================================================

export interface InvoiceVerification {
  id: number;
  applicationId: number;
  documentOcrId?: number | null;
  declaredMake: string | null;
  declaredModel: string | null;
  declaredYear: number | null;
  declaredPrice: number | null;
  declaredSupplier: string | null;
  extractedMake: string | null;
  extractedModel: string | null;
  extractedYear: number | null;
  extractedPrice: number | null;
  extractedSupplier: string | null;
  extractedInvoiceNumber: string | null;
  extractedInvoiceDate: string | null;
  extractedVin: string | null;
  priceVariancePercent: number | null;
  makeMatchStatus: 'MATCH' | 'PROBABLE_MATCH' | 'MISMATCH' | null;
  modelMatchStatus: 'MATCH' | 'PROBABLE_MATCH' | 'MISMATCH' | null;
  yearMatchStatus: 'MATCH' | 'MISMATCH' | null;
  supplierMatchStatus: 'MATCH' | 'PROBABLE_MATCH' | 'MISMATCH' | null;
  flags: string[];
  status: 'PENDING' | 'PASSED' | 'FLAGGED' | 'REVIEWED' | 'ERROR';
  reviewNotes?: string | null;
  reviewedBy?: number | null;
  reviewedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface InvoiceVerificationResponse {
  verification: InvoiceVerification;
}

export const AdminInvoiceVerificationApi = {
  getByApplicationId: (applicationId: number) =>
    api.get<InvoiceVerificationResponse>(`/admin/applications/${applicationId}/invoice-verification`),

  review: (id: number, data: { status: 'REVIEWED' | 'PASSED' | 'FLAGGED'; reviewNotes?: string }) =>
    api.post<{ ok: boolean; message: string }>(`/admin/invoice-verifications/${id}/review`, data),

  correct: (
    id: number,
    data: {
      correctedMake?: string;
      correctedModel?: string;
      correctedYear?: number;
      correctedPrice?: number;
      correctedSupplier?: string;
      notes?: string;
    }
  ) =>
    api.patch<{
      ok: boolean;
      status: 'PASSED' | 'FLAGGED';
      matches: {
        make: 'MATCH' | 'PROBABLE_MATCH' | 'MISMATCH';
        model: 'MATCH' | 'PROBABLE_MATCH' | 'MISMATCH';
        year: boolean;
        price: boolean;
        supplier: 'MATCH' | 'PROBABLE_MATCH' | 'MISMATCH';
      };
      flags: string[];
    }>(`/admin/invoice-verifications/${id}/correct`, data),
};

/**
 * Certificates API - Public certificate verification
 */
export const CertificatesApi = {
  /**
   * Verify a KYC certificate by certificateId and signature
   * @param certificateId - The UUID from the certificate
   * @param signature - The cryptographic signature from the QR code
   */
  verify: (certificateId: string, signature: string) => 
    api.get<{
      valid: boolean;
      message?: string;
      issued_at?: string;
      expires_at?: string;
      issuer?: string;
      revoked_at?: string;
      revoked_reason?: string;
      expired_at?: string;
    }>(`/certificates/verify/${certificateId}`, { params: { sig: signature } }),
};

/**
 * Feature Flags API - Runtime feature toggles
 */
export const FeatureFlagsApi = {
  /**
   * Get all feature flags
   * @returns Object with feature flag keys and boolean values
   */
  getFlags: () => api.get<{ flags: Record<string, boolean> }>('/feature-flags'),
};

/**
 * API Configuration Management (admin)
 */
export const ApiConfigApi = {
  getServices: () => api.get<{ services: string[] }>('/admin/api-configurations/services'),
  getConfig: (serviceKey: string, environment: string) =>
    api.get(`/admin/api-configurations/${serviceKey}/${environment}`),
  updateConfig: (serviceKey: string, environment: string, configKey: string, value: string, isSecret: boolean, changeReason?: string) =>
    api.put(`/admin/api-configurations/${serviceKey}/${environment}/${configKey}`, { value, isSecret, changeReason }),
  getAudit: (serviceKey: string, environment: string) =>
    api.get(`/admin/api-configurations/${serviceKey}/${environment}/audit`),
};

/**
 * Creditinfo Bureau API Testing (admin)
 */
export const CreditCheckApiTestApi = {
  runFullCheck: (
    environment: string,
    identity: {
      idNumber: string;
      firstName: string;
      surname: string;
      sex: 'M' | 'F';
      dateOfBirthIso: string;
      mobile: string;
      inquiryReason: string;
    }
  ) => api.post('/admin/credit-check-api-test/run-full-check', { environment, identity }),
};

/**
 * Funeral Insurance API Testing (admin)
 */
export const FuneralApiTestApi = {
  runTest: (endpoint: string, params: Record<string, unknown>, environment: string = 'QA', applicationId?: number) =>
    api.post('/admin/funeral-api-test', { endpoint, params, environment, ...(applicationId ? { applicationId } : {}) }),
};

/**
 * Outbound external API call logs (admin)
 */
export const ExternalApiLogsApi = {
  list: (params: {
    serviceKey?: string;
    environment?: string;
    operation?: string;
    applicationId?: number | string;
    trackingId?: string;
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
  }) => api.get('/admin/external-api-logs', { params }),
};

/**
 * Nedbank Funeral payload templates (admin)
 */
export const FuneralPayloadTemplatesApi = {
  list: (environment: string) => api.get(`/admin/funeral-payload-templates/${environment}`),
  upsert: (environment: string, operation: string, templateJson: string, description?: string | null) =>
    api.put(`/admin/funeral-payload-templates/${environment}/${operation}`, { templateJson, description }),
  preview: (environment: string, operation: string, applicationId: number | string, body?: unknown) =>
    api.post(`/admin/funeral-payload-templates/${environment}/${operation}/preview`, { applicationId, body }),
};

/**
 * Funeral Insurance API — client-facing endpoints
 */
export interface ClientLookupResult {
  isExistingClient: boolean;
  error?: string;
  identity?: {
    cisNumber?: string;
    title?: string;
    firstName?: string;
    middleName?: string;
    lastName?: string;
    idNumber?: string;
    idType?: string;
    dateOfBirth?: string;
    gender?: string;
    nationality?: string;
    countryOfCitizenship?: string;
    countryOfBirth?: string;
    countryOfResidence?: string;
    maritalStatus?: string;
    multipleNationality?: boolean;
  };
  contact?: {
    mobileCountryCode?: string;
    mobileNumber?: string;
    email?: string;
  };
  addresses?: {
    residential?: {
      addressLine1?: string;
      addressLine2?: string;
      addressLine3?: string;
      city?: string;
      region?: string;
      postalCode?: string;
      country?: string;
    };
    postal?: {
      addressLine1?: string;
      addressLine2?: string;
      addressLine3?: string;
      city?: string;
      region?: string;
      postalCode?: string;
      country?: string;
    };
  };
  employment?: {
    occupation?: string;
    employerName?: string;
    sourceOfFunds?: string;
    industry?: string;
    monthlyIncome?: string;
  };
}

/**
 * Result of a Nedbank cover-amount-details lookup.
 *
 * `checked: false` means the lookup itself succeeded but Nedbank holds no record
 * for the identifier — routine for dependants carrying a passport or birth
 * certificate number. A genuine failure surfaces as a rejected request instead,
 * so callers can tell "no cover on record" apart from "we couldn't find out".
 */
export type ConsumerCoverCheckResult =
  | {
      checked: true;
      existingAmount: number;
      allowedAmount: number;
      maxAmount: number;
      minAmount: number;
      resultCode: string;
      resultDescription: string;
    }
  | {
      checked: false;
      reason: 'no_details';
      resultCode: string;
      resultDescription: string;
    };

export const FuneralApi = {
  clientLookup: (idNumber: string) =>
    api.post<ClientLookupResult>('/funeral/client-lookup', { idNumber }),

  policySectionCount: (productCategoryId: string, clientId: string, applicationId?: number) =>
    api.post(`/funeral/products/${productCategoryId}/policysectioncounts`, { id: clientId }, { params: applicationId ? { applicationId } : undefined }),

  fixedSectionCheck: (params: { applicationId: number } | { clientId: number }) =>
    api.post('/funeral/fixed-section-check', params),

  coverAmountRanges: (productId: string, payload: any, applicationId?: number) =>
    api.post(`/funeral/products/${productId}/coveramountranges`, payload, { params: applicationId ? { applicationId } : undefined }),

  coverAmountDetails: (productId: string, idNumbers: string[]) =>
    api.post(`/funeral/products/${productId}/coveramountdetails`, idNumbers),

  maximumDependents: (productId: string, isMMCovered: boolean) =>
    api.get(`/funeral/products/${productId}/maximumdependents`, { params: { isMMCovered } }),

  dependentList: (payload: any, applicationId?: number) =>
    api.post(`/funeral/products/dependentlists`, payload, { params: applicationId ? { applicationId } : undefined }),

  getBanks: () =>
    api.get(`/funeral/banks`),

  generateQuote: (productCode: string, payload: any) =>
    api.post(`/funeral/quote/${productCode}`, payload),

  generateQuoteForApplication: (applicationId: number, productCode: string) =>
    api.post('/funeral/generate-quote-for-application', { applicationId, productCode }),

  issuePolicy: (productCode: string, payload: any) =>
    api.post(`/funeral/issue/${productCode}`, payload),

  issuePolicyForApplication: (applicationId: number, productCode: string) =>
    api.post('/funeral/issue-policy-for-application', { applicationId, productCode }),

  trackConsent: (productId: string, type: string, payload: any) =>
    api.put(`/funeral/products/${productId}/consents/${type}`, payload),

  educationContent: (productId: string, type: string) =>
    api.get(`/funeral/products/${productId}/education/${type}`),

  getProductConfig: () =>
    api.get<{
      productCategoryId:       string;
      epcProductIdTcs:         string;
      epcProductIdFixed30k:    string;
      epcProductIdFixedFamily: string;
    }>('/funeral/product-config'),

  consumerCoverCheck: (applicationId: number) =>
    api.post<ConsumerCoverCheckResult>('/funeral/consumer-cover-check', { applicationId }),

  consumerCoverCheckById: (idNumber: string) =>
    api.post<ConsumerCoverCheckResult>('/funeral/consumer-cover-check', { idNumber }),

  cisCheck: (params: { applicationId: number } | { clientId: number }) =>
    api.post<{ hasCisNumber: boolean; cisNumber: string }>(
      '/funeral/cis-check',
      params
    ),

  ageCheck: (params: { clientId: number; productKey: string }) =>
    api.post<{ eligible: true; age: number }>('/funeral/age-check', params),

  clearQuoteForApplication: (applicationId: number) =>
    api.post<{ ok: boolean }>('/funeral/clear-quote-for-application', { applicationId }),
};

export const LifeApi = {
  generateQuoteForApplication: (applicationId: number, productCode = 'LIFE') =>
    api.post('/life/generate-quote-for-application', { applicationId, productCode }),

  issuePolicyForApplication: (applicationId: number, productCode = 'LIFE') =>
    api.post('/life/issue-policy-for-application', { applicationId, productCode }),

  validateCoverOverMax: (applicationId: number, existingLifeCover = 0, existingFuneralCover = 0) =>
    api.post<{
      valid: boolean;
      failures: Array<{ path: string; message: string }>;
      limits: {
        lifeMaxAcrossPolicies: number;
        funeralMaxAcrossProducts: number;
        funeralExcludesFixedProducts?: boolean;
      };
      totals: { life: number; funeral: number };
      existing?: { life: number; funeral: number };
    }>('/life/validate-cover-over-max', {
      applicationId,
      existingLifeCover,
      existingFuneralCover,
    }),
};

// ─── Agent Groups API ─────────────────────────────────────────────────────────

export interface AgentGroupSummary {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  product_count: number;
  member_count: number;
}

export interface AgentGroupDetail extends Omit<AgentGroupSummary, 'product_count' | 'member_count'> {
  products: Array<{ group_id: string; product_id: string; product_key: string; product_name: string }>;
  memberCount: number;
}

export interface AgentGroupMember {
  id: string;
  email: string;
  username: string | null;
  agent_number: string | null;
  kyc_status: string;
  created_at: string;
}

export interface AgentSearchResult {
  id: string;
  email: string;
  username: string | null;
  agent_number: string | null;
  kyc_status: string;
  current_group_id: string | null;
  current_group_name: string | null;
}

export interface AdminCapabilityDetail {
  id: string;
  user_id: string;
  capability_slug: string;
  granted_by: string | null;
  granted_at: string;
}

export const AgentGroupsApi = {
  list: () =>
    api.get<{ groups: AgentGroupSummary[] }>('/admin/groups'),

  create: (body: { name: string; description?: string | null }) =>
    api.post<{ group: AgentGroupSummary }>('/admin/groups', body),

  getById: (id: string) =>
    api.get<{ group: AgentGroupDetail }>(`/admin/groups/${id}`),

  update: (id: string, body: { name?: string; description?: string | null; isActive?: boolean }) =>
    api.patch<{ group: AgentGroupSummary }>(`/admin/groups/${id}`, body),

  setProducts: (id: string, productIds: number[]) =>
    api.put<{ products: AgentGroupDetail['products'] }>(`/admin/groups/${id}/products`, { productIds }),

  getMembers: (id: string, page = 1, size = 25, search?: string) =>
    api.get<{ members: AgentGroupMember[]; total: number; page: number; size: number }>(
      `/admin/groups/${id}/members`,
      { params: { page, size, ...(search ? { search } : {}) } },
    ),

  listAllProducts: () =>
    api.get<{ products: Array<{ id: string; product_key: string; name: string }> }>('/admin/groups/products/all'),

  searchAgents: (q: string) =>
    api.get<{ users: AgentSearchResult[] }>('/admin/agents/search', { params: { q } }),

  assignUserGroup: (userId: string, groupId: number | null) =>
    api.patch<{ success: boolean; userId: string; groupId: number | null }>(
      `/admin/users/${userId}/group`,
      { groupId },
    ),

  getCapabilities: (userId: string) =>
    api.get<{ capabilities: AdminCapabilityDetail[] }>(`/admin/users/${userId}/capabilities`),

  setCapabilities: (userId: string, capabilities: string[]) =>
    api.put<{ capabilities: AdminCapabilityDetail[] }>(`/admin/users/${userId}/capabilities`, { capabilities }),
};

// ============================================
// Admin Dropdown Values Maintenance API
// ============================================

export interface DropdownCategory {
  category_key: string;
  label: string;
  description: string | null;
  parent_category: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

export interface DropdownValueRow {
  id: number | string;
  category: string;
  value: string;
  label: string;
  is_active: boolean;
  sort_order: number;
  parent_category: string | null;
  parent_value: string | null;
}

export interface DropdownBulkImportRowResult {
  rowNumber: number;
  value: string | null;
  label: string | null;
  isActive: boolean;
  sortOrder: number | null;
  parentValue: string | null;
  status: 'new' | 'updated' | 'unchanged' | 'error';
  error?: string;
}

export interface DropdownBulkImportSummary {
  totalRows: number;
  newCount: number;
  updatedCount: number;
  unchangedCount: number;
  errorCount: number;
  rows: DropdownBulkImportRowResult[];
}

export const AdminDropdownApi = {
  listCategories: () => api.get<{ categories: DropdownCategory[] }>('/admin/dropdown-categories'),

  createCategory: (data: { category_key: string; label: string; description?: string | null; parent_category?: string | null }) =>
    api.post<{ ok: boolean; category_key: string }>('/admin/dropdown-categories', data),

  listValues: (categoryKey: string) =>
    api.get<{ category: DropdownCategory; values: DropdownValueRow[] }>(
      `/admin/dropdown-categories/${encodeURIComponent(categoryKey)}/values`
    ),

  createValue: (
    categoryKey: string,
    data: { value: string; label: string; isActive?: boolean; parentValue?: string | null; sortOrder?: number }
  ) => api.post<{ ok: boolean }>(`/admin/dropdown-categories/${encodeURIComponent(categoryKey)}/values`, data),

  updateValue: (
    id: number | string,
    data: { value?: string; label?: string; isActive?: boolean; parentValue?: string | null; sortOrder?: number }
  ) => api.patch<{ ok: boolean }>(`/admin/dropdown-values/${id}`, data),

  reorderValues: (categoryKey: string, ids: Array<number | string>) =>
    api.post<{ ok: boolean }>(`/admin/dropdown-categories/${encodeURIComponent(categoryKey)}/values/reorder`, { ids }),

  previewBulkImport: (categoryKey: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api.post<{ summary: DropdownBulkImportSummary }>(
      `/admin/dropdown-categories/${encodeURIComponent(categoryKey)}/values/bulk-import/preview`,
      form,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
  },

  commitBulkImport: (categoryKey: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api.post<{ ok: boolean; inserted: number; updated: number; skipped: number; summary: DropdownBulkImportSummary }>(
      `/admin/dropdown-categories/${encodeURIComponent(categoryKey)}/values/bulk-import/commit`,
      form,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
  },
};

