import type { PropsWithChildren } from 'react';
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { useNavigate } from 'react-router-dom';
import { AuthApi, KycApi, refreshCsrfToken } from '../lib/api';
import logger from '../lib/logger';
import { startAutoRefresh, stopAutoRefresh, isAutoRefreshActive } from '../lib/authRefresh';


type User = { 
  id: string; 
  email: string; 
  cellPhone?: string | null; 
  roles?: string[]; 
  kycStatus?: 'NOT_STARTED' | 'ATTACHED' | 'PASSED' | 'FAILED'; 
  kycPassedAt?: string | null;
  profile?: {
    user_id: string;
    created_at: string;
    updated_at: string;
    kyc_data?: string;
    [key: string]: any;
  };
  kyc?: {
    first_names?: string;
    surname?: string;
    id_number?: string;
    dob?: string;
    nationality?: string;
    gender?: string;
  };
} | null;

type AuthState = {
  user: User;
  setUser: (user: User) => void;
  fetchMe: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  debugAuthState: () => AuthState;
  logout: () => Promise<void>;
  initialized: boolean;
  hydrate: () => void;
  currentApplicationId?: number | null;
  setCurrentApplication: (id: number | null) => void;
  currentProductKey?: string | null;
  setCurrentProductKey: (key: string | null) => void;
  setKycPassed: () => void;
  hasAttemptedAuth: boolean;
  setHasAttemptedAuth: (attempted: boolean) => void;
};

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  initialized: false,
  hasAttemptedAuth: false,
  currentApplicationId: null,
  currentProductKey: null,
  setUser: (user) => {
    logger.auth('Setting user in store', { userId: user?.id, email: user?.email, cellPhone: user?.cellPhone, roles: user?.roles });
    if (user) {
      try { localStorage.setItem('user', JSON.stringify(user)); } catch {}
    }
    set({ user });
  },
  setKycPassed: () => set((state) => {
    const nowIso = new Date().toISOString();
    const nextUser = state.user ? { ...state.user, kycStatus: 'PASSED', kycPassedAt: nowIso } : state.user;
    logger.auth('KYC status updated to PASSED', { userId: nextUser?.id, kycPassedAt: nowIso });
    try { if (nextUser) localStorage.setItem('user', JSON.stringify(nextUser)); } catch {}
    return { user: nextUser } as Partial<AuthState> as AuthState;
  }),
  setCurrentApplication: (id) => {
    set({ currentApplicationId: id });
    try { localStorage.setItem('currentApplicationId', id ? String(id) : ''); } catch {}
  },
  setCurrentProductKey: (key) => {
    set({ currentProductKey: key });
    try { localStorage.setItem('currentProductKey', key ?? ''); } catch {}
  },
  setHasAttemptedAuth: (attempted) => {
    set({ hasAttemptedAuth: attempted });
  },
  hydrate: () => {
    logger.auth('Hydrating auth state from localStorage');
    try {
      // One-time migration from VerifyToday* to NedAccess*
      try {
        const legacyUser = localStorage.getItem('VerifyToday:user');
        if (legacyUser && !localStorage.getItem('user')) {
          localStorage.setItem('user', legacyUser);
          localStorage.removeItem('VerifyToday:user');
        }
        // Clean up legacy tokens (no longer used)
        localStorage.removeItem('VerifyToday:accessToken');
        localStorage.removeItem('accessToken');
      } catch {}

      const raw = localStorage.getItem('user');
      if (raw) {
        const u = JSON.parse(raw);
        const appIdStored = localStorage.getItem('currentApplicationId');
        const prodKeyStored = localStorage.getItem('currentProductKey');
        logger.auth('Restored user from localStorage', { userId: u?.id, email: u?.email, cellPhone: u?.cellPhone, appId: appIdStored, productKey: prodKeyStored });
        set({ user: u, currentApplicationId: appIdStored ? Number(appIdStored) : null, currentProductKey: prodKeyStored || null, initialized: true, hasAttemptedAuth: false });
        return;
      }
    } catch (error) {
      logger.warn('AUTH', 'Failed to parse user from localStorage', { error });
    }
    const appIdStored = localStorage.getItem('currentApplicationId');
    const prodKeyStored = localStorage.getItem('currentProductKey');
    logger.auth('No user found in localStorage, setting defaults', { appId: appIdStored, productKey: prodKeyStored });
    set({ currentApplicationId: appIdStored ? Number(appIdStored) : null, currentProductKey: prodKeyStored || null, initialized: true, hasAttemptedAuth: false });
  },
  fetchMe: async () => {
    set({ hasAttemptedAuth: true });
    
    logger.auth('Fetching current user from API');
    try {
      const { data } = await AuthApi.me();
      let user = data;
      
      // Log the new structure
      logger.auth('User fetched successfully', { 
        userId: user?.id, 
        email: user?.email, 
        cellPhone: user?.cellPhone, 
        roles: user?.roles,
        hasProfile: !!user?.profile,
        hasKycData: !!user?.kyc
      });
      
      // If KYC data is present from profile, set status
      if (user?.kyc && Object.keys(user.kyc).length > 0) {
        user = { ...user, kycStatus: 'PASSED' };
        logger.auth('KYC data found in profile', { 
          kycData: user.kyc,
          firstName: user.kyc.first_names,
          surname: user.kyc.surname
        });
      }
      
      // Also check KYC status endpoint as fallback
      try {
        const status = await KycApi.status(90);
        if (status?.data?.verified || status?.data?.ok || status?.data?.withinWindow) {
          user = { ...user, kycStatus: 'PASSED', kycPassedAt: status?.data?.passedAt ?? new Date().toISOString() };
          logger.auth('KYC status verified from API', { userId: user?.id, kycPassedAt: user?.kycPassedAt });
        }
      } catch (kycError) {
        logger.debug('AUTH', 'KYC status check failed (non-critical)', { error: kycError });
      }
      
      set({ user });
      try { localStorage.setItem('user', JSON.stringify(data)); } catch {}
      
      // Start auto-refresh if user is authenticated
      if (user) {
        startAutoRefresh();
      }
    } catch (e) {
      logger.error('AUTH', 'Failed to fetch current user', { error: e });
      set({ user: null });
      try { 
        localStorage.removeItem('user');
      } catch {}
    }
  },
  refreshProfile: async () => {
    logger.auth('Manually refreshing profile');
    set({ hasAttemptedAuth: false }); // Reset to allow fetchMe to run
    await get().fetchMe();
  },
  debugAuthState: () => {
    const state = get();
    logger.auth('Auth state debug', {
      hasUser: !!state.user,
      userId: state.user?.id,
      initialized: state.initialized,
      hasAttemptedAuth: state.hasAttemptedAuth,
      authMethod: 'cookie-based',
      autoRefreshActive: isAutoRefreshActive(),
      userEmail: state.user?.email
    });
    return state;
  },
  logout: async () => {
    logger.auth('Logging out user');
    
    // Stop auto-refresh interval
    stopAutoRefresh();
    
    try {
      await AuthApi.logout();
      logger.auth('Logout API call successful');
    } catch (error) {
      logger.warn('AUTH', 'Logout API call failed', { error });
    } finally {
      logger.auth('Clearing auth state and localStorage');
      set({ user: null, hasAttemptedAuth: true, currentApplicationId: null, currentProductKey: null });
      try {
        localStorage.removeItem('user');
        localStorage.removeItem('currentApplicationId');
        localStorage.removeItem('currentProductKey');
      } catch {}
    }
  },
}));

export function RequireAuth({ children }: PropsWithChildren) {
  const { user, fetchMe, hydrate, initialized, hasAttemptedAuth } = useAuthStore();
  const navigate = useNavigate();

  useEffect(() => {
    logger.auth('RequireAuth: hydrating auth state');
    hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (initialized && !user && !hasAttemptedAuth) {
      logger.auth('RequireAuth: attempting to fetch user');
      fetchMe();
    }
  }, [initialized, user, hasAttemptedAuth, fetchMe]);

  useEffect(() => {
    // Start auto-refresh if user exists and auto-refresh is not already active
    if (user && !isAutoRefreshActive()) {
      logger.auth('RequireAuth: starting auto-refresh for authenticated user');
      startAutoRefresh();
    }
  }, [user]);

  useEffect(() => {
    if (initialized && user === null && hasAttemptedAuth) {
      logger.auth('RequireAuth: redirecting to login - no authenticated user');
      navigate('/login');
    }
  }, [initialized, user, hasAttemptedAuth, navigate]);

  if (!initialized) {
    logger.debug('AUTH', 'RequireAuth: not initialized yet');
    return null;
  }
  if (!user) {
    logger.debug('AUTH', 'RequireAuth: no user, not rendering children');
    return null;
  }
  logger.debug('AUTH', 'RequireAuth: rendering protected content', { userId: user.id });
  return children;
}

export function RequireKyc({ children }: PropsWithChildren) {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  useEffect(() => {
    if (user && user.kycStatus !== 'PASSED') {
      logger.auth('RequireKyc: redirecting to KYC - user not verified', { userId: user.id, kycStatus: user.kycStatus });
      navigate('/kyc');
    }
  }, [user, navigate]);
  if (!user || user.kycStatus !== 'PASSED') {
    logger.debug('AUTH', 'RequireKyc: not rendering children - KYC not passed', { userId: user?.id, kycStatus: user?.kycStatus });
    return null;
  }
  logger.debug('AUTH', 'RequireKyc: rendering KYC-protected content', { userId: user.id });
  return children;
}

export function RequireAdmin({ children }: PropsWithChildren) {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  useEffect(() => {
    const roles = user?.roles || [];
    if (!user || !roles.includes('admin')) {
      logger.auth('RequireAdmin: redirecting to home - user not admin', { userId: user?.id, roles: user?.roles });
      navigate('/');
    }
  }, [user, navigate]);
  if (!user || !(user.roles || []).includes('admin')) {
    logger.debug('AUTH', 'RequireAdmin: not rendering children - not admin', { userId: user?.id, roles: user?.roles });
    return null;
  }
  logger.debug('AUTH', 'RequireAdmin: rendering admin-protected content', { userId: user.id });
  return children;
}

/**
 * RequireAdminOrOps: Allow both admin and ops users
 * Used for admin panel routes that ops users can access
 */
export function RequireAdminOrOps({ children }: PropsWithChildren) {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  useEffect(() => {
    const roles = user?.roles || [];
    const isAdminOrOps = roles.includes('admin') || roles.includes('ops');
    if (!user || !isAdminOrOps) {
      logger.auth('RequireAdminOrOps: redirecting to home - user not admin/ops', { userId: user?.id, roles: user?.roles });
      navigate('/');
    }
  }, [user, navigate]);
  
  const roles = user?.roles || [];
  const isAdminOrOps = roles.includes('admin') || roles.includes('ops');
  if (!user || !isAdminOrOps) {
    logger.debug('AUTH', 'RequireAdminOrOps: not rendering children - not admin/ops', { userId: user?.id, roles: user?.roles });
    return null;
  }
  logger.debug('AUTH', 'RequireAdminOrOps: rendering admin/ops-protected content', { userId: user.id });
  return children;
}

// RequireUser: Block admins and ops from accessing regular user routes
export function RequireUser({ children }: PropsWithChildren) {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  useEffect(() => {
    const roles = user?.roles || [];
    const isAdmin = roles.includes('admin');
    const isOps = roles.includes('ops');
    
    if (user && (isAdmin || isOps)) {
      logger.auth('RequireUser: redirecting admin/ops to admin portal', { userId: user?.id, roles: user?.roles });
      if (isAdmin) {
        navigate('/admin');
      } else if (isOps) {
        navigate('/agent');
      }
    }
  }, [user, navigate]);
  
  const roles = user?.roles || [];
  if (user && (roles.includes('admin') || roles.includes('ops'))) {
    logger.debug('AUTH', 'RequireUser: not rendering children - user is admin/ops', { userId: user?.id, roles: user?.roles });
    return null;
  }
  
  logger.debug('AUTH', 'RequireUser: rendering user-protected content', { userId: user?.id });
  return children;
}

export function RequireAgent({ children }: PropsWithChildren) {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [csrfReady, setCsrfReady] = useState(false);
  const [csrfError, setCsrfError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  
  // Auto-refresh CSRF token on mount
  useEffect(() => {
    const initCsrf = async () => {
      try {
        logger.auth('RequireAgent: refreshing CSRF token', { attempt: retryCount + 1 });
        setCsrfError(false);
        await refreshCsrfToken();
        
        // Verify the cookie was actually set
        const csrfCookie = document.cookie.split(';').find(c => c.trim().startsWith('XSRF-TOKEN='));
        if (!csrfCookie) {
          logger.warn('AUTH', 'RequireAgent: CSRF token cookie not found after refresh');
          throw new Error('CSRF token cookie not set');
        }
        
        setCsrfReady(true);
        logger.auth('RequireAgent: CSRF token refreshed successfully', { 
          hasCookie: !!csrfCookie 
        });
      } catch (error) {
        logger.error('AUTH', 'RequireAgent: failed to refresh CSRF token', { 
          error,
          attempt: retryCount + 1 
        });
        setCsrfError(true);
        
        // Auto-retry up to 2 times with delay
        if (retryCount < 2) {
          setTimeout(() => {
            setRetryCount(retryCount + 1);
          }, 1000);
        }
      }
    };
    initCsrf();
  }, [retryCount]);
  
  useEffect(() => {
    const roles = user?.roles || [];
    const isAgent = roles.includes('agent') || roles.includes('ops');
    if (!user || !isAgent) {
      logger.auth('RequireAgent: redirecting to home - user not agent', { userId: user?.id, roles: user?.roles });
      navigate('/');
    }
  }, [user, navigate]);
  
  if (!user || !((user.roles || []).includes('agent') || (user.roles || []).includes('ops'))) {
    logger.debug('AUTH', 'RequireAgent: not rendering children - not agent', { userId: user?.id, roles: user?.roles });
    return null;
  }
  
  // Show error if CSRF token failed after retries
  if (csrfError && retryCount >= 2) {
    return (
      <div style={{ 
        display: 'flex', 
        flexDirection: 'column', 
        alignItems: 'center', 
        justifyContent: 'center', 
        minHeight: '50vh',
        padding: '2rem',
        textAlign: 'center'
      }}>
        <h2>Authentication Error</h2>
        <p>Failed to initialize security token. Please reload the page.</p>
        <button 
          onClick={() => window.location.reload()}
          style={{
            marginTop: '1rem',
            padding: '0.5rem 2rem',
            fontSize: '1rem',
            cursor: 'pointer'
          }}
        >
          Reload Page
        </button>
      </div>
    );
  }
  
  // Wait for CSRF token to be ready before rendering
  if (!csrfReady) {
    logger.debug('AUTH', 'RequireAgent: waiting for CSRF token', { attempt: retryCount + 1 });
    return (
      <div style={{ 
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'center', 
        minHeight: '50vh' 
      }}>
        <div>Loading...</div>
      </div>
    );
  }
  
  logger.debug('AUTH', 'RequireAgent: rendering agent-protected content', { userId: user.id });
  return children;
}

/**
 * Helper function to check if user is an agent
 * Note: This includes both 'agent' and 'ops' roles
 * Ops users have access to agent portal features
 */
export function isAgent(user: User): boolean {
  const roles = user?.roles || [];
  return roles.includes('agent') || roles.includes('ops');
}


