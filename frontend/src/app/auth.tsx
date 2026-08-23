import type { PropsWithChildren } from 'react';
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { useNavigate } from 'react-router-dom';
import { AuthApi, KycApi, refreshCsrfToken } from '../lib/api';
import logger from '../lib/logger';
import { startAutoRefresh, stopAutoRefresh, isAutoRefreshActive } from '../lib/authRefresh';
import { useActivityRefresh } from '../hooks/useActivityRefresh';
import { NedAccessSpinner } from '../components/NedAccessLoadingScreen';
import { canViewIncomeVerifications } from '../lib/permissions';
import { queryClient } from './router';


export type User = {
  id: string;
  email: string;
  cellPhone?: string | null;
  roles?: string[];
  /** Product key slugs the user is authorized for. OPS only; admins get undefined (= all). */
  authorizedProductKeys?: string[];
  /** Agent-only: product key slugs the agent is allowed to sell (from their group). */
  allowedProductSlugs?: string[] | null;
  /** Agent-only: the agent's group ID. */
  agentGroupId?: string | null;
  /** Agent-only: whether the agent's group is currently active. */
  agentGroupActive?: boolean | null;
  /** Admin-only (non-super_admin): capability slugs granted to this admin. */
  adminCapabilities?: string[] | null;
  kycStatus?: 'NOT_STARTED' | 'ATTACHED' | 'PASSED' | 'FAILED';
  kycPassedAt?: string | null;
  passwordResetRequired?: boolean;
  profile?: {
    user_id: string;
    created_at: string;
    updated_at: string;
    kyc_data?: string;
    [key: string]: unknown;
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
    // SECURITY: Do not persist user data to localStorage - rely on server-side session validation
    set({ user });
  },
  setKycPassed: () => set((state) => {
    const nowIso = new Date().toISOString();
    const nextUser = state.user ? { ...state.user, kycStatus: 'PASSED', kycPassedAt: nowIso } : state.user;
    logger.auth('KYC status updated to PASSED', { userId: nextUser?.id, kycPassedAt: nowIso });
    // SECURITY: Do not persist user data to localStorage - rely on server-side session validation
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
      // SECURITY: Clear any legacy user data from localStorage
      // User authentication state should only come from server-side session validation
      try {
        localStorage.removeItem('nedaccess:user');
        localStorage.removeItem('user');
        localStorage.removeItem('nedaccess:accessToken');
        localStorage.removeItem('accessToken');
      } catch {}

      // Only restore non-sensitive application state (currentApplicationId, currentProductKey)
      const appIdStored = localStorage.getItem('currentApplicationId');
      const prodKeyStored = localStorage.getItem('currentProductKey');
      
      // Get current state to preserve user if already set (e.g., after login)
      const currentState = get();
      const hasExistingUser = !!currentState.user;
      
      logger.auth('Hydrating non-sensitive state', { 
        appId: appIdStored, 
        productKey: prodKeyStored,
        hasExistingUser,
        preserveUser: hasExistingUser
      });
      
      // Only clear user state if store is truly uninitialized (first page load/hard refresh)
      // Preserve user state if it exists (e.g., after successful login before navigation)
      set({ 
        user: hasExistingUser ? currentState.user : null, // Preserve existing user, or null if uninitialized
        currentApplicationId: appIdStored ? Number(appIdStored) : null, 
        currentProductKey: prodKeyStored || null, 
        initialized: true, 
        hasAttemptedAuth: hasExistingUser ? currentState.hasAttemptedAuth : false // Preserve hasAttemptedAuth if user exists
      });
    } catch (error) {
      logger.warn('AUTH', 'Failed to hydrate auth state', { error });
      const currentState = get();
      const hasExistingUser = !!currentState.user;
      set({ 
        initialized: true, 
        hasAttemptedAuth: hasExistingUser ? currentState.hasAttemptedAuth : false,
        user: hasExistingUser ? currentState.user : null
      });
    }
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
      // SECURITY: Do not persist user data to localStorage - rely on server-side session validation
      
      // Start auto-refresh if user is authenticated
      if (user) {
        startAutoRefresh();
      }
    } catch (e: any) {
      const errorCode = e?.response?.data?.error;
      const status = e?.response?.status;
      
      // ONLY redirect for account_deleted - not for regular 401s
      if (status === 401 && errorCode === 'account_deleted') {
        logger.warn('AUTH', 'Account deleted detected - forcing logout and redirect', { 
          error: errorCode, 
          message: e?.response?.data?.message 
        });
        
        set({ user: null, hasAttemptedAuth: true });
        stopAutoRefresh();
        
        // Clear all state
        try {
          localStorage.removeItem('user');
          localStorage.removeItem('currentApplicationId');
          localStorage.removeItem('currentProductKey');
          queryClient.clear();
        } catch {}
        
        // Only redirect with error message if NOT on login page
        // If already on login page, let them try to login and see the error from the login form
        if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
          window.location.href = '/login?reason=account_deleted';
        }
        return;
      }
      
      logger.error('AUTH', 'Failed to fetch current user', { 
        error: e,
        errorCode,
        status,
        message: e?.response?.data?.message 
      });
      set({ user: null });
      // SECURITY: Ensure no user data remains in localStorage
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
      logger.auth('Clearing auth state, localStorage, and React Query cache');
      
      // Clear React Query cache to prevent stale data
      try {
        queryClient.clear();
        logger.auth('React Query cache cleared successfully');
      } catch (cacheError) {
        logger.warn('AUTH', 'Failed to clear React Query cache', { error: cacheError });
      }
      
      set({ user: null, hasAttemptedAuth: true, currentApplicationId: null, currentProductKey: null });
      try {
        // SECURITY: Clear all auth-related data from localStorage
        localStorage.removeItem('user');
        localStorage.removeItem('currentApplicationId');
        localStorage.removeItem('currentProductKey');
      } catch {}
    }
  },
}));

export function RequireAuth({ children }: PropsWithChildren) {
  const { user, fetchMe, hydrate, initialized, hasAttemptedAuth, setHasAttemptedAuth } = useAuthStore();
  const navigate = useNavigate();
  const [isLoading, setIsLoading] = useState(true);
  // Initialize activity tracking hook (tracks user activity for smart refresh)
  useActivityRefresh();

  // SECURITY: Clear localStorage user data on page load (handles hard refresh)
  useEffect(() => {
    logger.auth('RequireAuth: clearing localStorage user data on page load');
    try {
      localStorage.removeItem('user');
    } catch {}
  }, []);

  // SECURITY: Clear sensitive auth state before page unload
  useEffect(() => {
    const handleBeforeUnload = () => {
      logger.auth('RequireAuth: clearing auth state on page unload');
      try {
        localStorage.removeItem('user');
      } catch {}
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  useEffect(() => {
    // Only hydrate if not already initialized
    // Skip hydration if user is already set (e.g., after successful login) to prevent clearing state
    if (!initialized) {
      logger.auth('RequireAuth: hydrating auth state (not initialized)');
      hydrate();
    } else if (user) {
      logger.auth('RequireAuth: skipping hydration - user already set', { userId: user.id });
    } else {
      logger.auth('RequireAuth: hydrating auth state (initialized but no user)');
      hydrate();
    }
  }, [hydrate, initialized, user]);

  // SECURITY: Always validate with server on mount, regardless of localStorage state
  // BUT: Skip validation if user is already set (e.g., after successful login)
  useEffect(() => {
    if (initialized && !hasAttemptedAuth && !user) {
      logger.auth('RequireAuth: validating session with server (no user found)');
      setIsLoading(true);
      fetchMe().finally(() => {
        setIsLoading(false);
      });
    } else if (initialized) {
      setIsLoading(false);
      // If user is already set, mark as attempted to prevent unnecessary re-validation
      if (user && !hasAttemptedAuth) {
        logger.auth('RequireAuth: user already set, skipping server validation');
        setHasAttemptedAuth(true);
      }
    }
  }, [initialized, hasAttemptedAuth, user, fetchMe, setHasAttemptedAuth]);

  useEffect(() => {
    // Start auto-refresh if user exists and auto-refresh is not already active
    if (user && !isAutoRefreshActive()) {
      logger.auth('RequireAuth: starting auto-refresh for authenticated user');
      startAutoRefresh();
    }
  }, [user]);

  useEffect(() => {
    if (initialized && !isLoading && user === null && hasAttemptedAuth) {
      logger.auth('RequireAuth: redirecting to login - no authenticated user');
      navigate('/login');
    }
  }, [initialized, isLoading, user, hasAttemptedAuth, navigate]);

  // Check if password reset is required and redirect to change password page
  useEffect(() => {
    if (initialized && !isLoading && user && user.passwordResetRequired) {
      const currentPath = window.location.pathname;
      // Only redirect if not already on change-password page
      if (currentPath !== '/change-password') {
        logger.auth('RequireAuth: redirecting to change password - password reset required', { userId: user.id });
        navigate('/change-password?required=true');
      }
    }
  }, [initialized, isLoading, user, navigate]);

  // Show loading state while validating session
  if (!initialized || isLoading) {
    logger.debug('AUTH', 'RequireAuth: validating session', { initialized, isLoading });
    return (
      <div style={{ 
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'center', 
        minHeight: '50vh',
        flexDirection: 'column',
        gap: '1rem'
      }}>
        <NedAccessSpinner size="medium" />
      </div>
    );
  }
  
  // Only render children after successful server validation
  if (!user) {
    logger.debug('AUTH', 'RequireAuth: no user after validation, not rendering children');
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
      navigate('/kyc-verify');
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
    if (!user || (!roles.includes('admin') && !roles.includes('super_admin'))) {
      logger.auth('RequireAdmin: redirecting to home - user not admin', { userId: user?.id, roles: user?.roles });
      navigate('/');
    }
  }, [user, navigate]);
  const roles = user?.roles || [];
  if (!user || (!roles.includes('admin') && !roles.includes('super_admin'))) {
    logger.debug('AUTH', 'RequireAdmin: not rendering children - not admin', { userId: user?.id, roles: user?.roles });
    return null;
  }
  logger.debug('AUTH', 'RequireAdmin: rendering admin-protected content', { userId: user.id });
  return children;
}

/**
 * RequireIncomeVerificationAccess: Gate the Income Verifications admin
 * route. Admins always pass; OPS users must have at least one of the
 * income-verification product key slugs in their authorizedProductKeys
 * (mirrors the backend `requireIncomeVerificationAccess` middleware).
 * Anyone else is sent to /admin/dashboard.
 */
export function RequireIncomeVerificationAccess({ children }: PropsWithChildren) {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  useEffect(() => {
    if (user && !canViewIncomeVerifications(user)) {
      logger.auth('RequireIncomeVerificationAccess: redirecting - no access', {
        userId: user.id,
        roles: user.roles,
        authorizedProductKeys: user.authorizedProductKeys,
      });
      navigate('/admin/dashboard');
    }
  }, [user, navigate]);

  if (!user || !canViewIncomeVerifications(user)) {
    logger.debug('AUTH', 'RequireIncomeVerificationAccess: not rendering children', {
      userId: user?.id,
      roles: user?.roles,
    });
    return null;
  }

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
    const isAdminOrOps = roles.includes('admin') || roles.includes('super_admin') || roles.includes('ops');
    if (!user || !isAdminOrOps) {
      logger.auth('RequireAdminOrOps: redirecting to home - user not admin/ops', { userId: user?.id, roles: user?.roles });
      navigate('/');
    }
  }, [user, navigate]);
  
  const roles = user?.roles || [];
  const isAdminOrOps = roles.includes('admin') || roles.includes('super_admin') || roles.includes('ops');
  if (!user || !isAdminOrOps) {
    logger.debug('AUTH', 'RequireAdminOrOps: not rendering children - not admin/ops', { userId: user?.id, roles: user?.roles });
    return null;
  }
  logger.debug('AUTH', 'RequireAdminOrOps: rendering admin/ops-protected content', { userId: user.id });
  return children;
}

// RequireUser: Block admins and ops from accessing regular user routes.
// Both admins and ops are sent to the admin portal (/admin/dashboard).
// Ops are NEVER sent to /agent — they are backoffice users only.
export function RequireUser({ children }: PropsWithChildren) {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  useEffect(() => {
    const roles = user?.roles || [];
    const isAdmin = roles.includes('admin') || roles.includes('super_admin');
    const isOps = roles.includes('ops');

    if (user && (isAdmin || isOps)) {
      logger.auth('RequireUser: redirecting admin/ops to admin dashboard', { userId: user?.id, roles: user?.roles });
      navigate('/admin/dashboard');
    }
  }, [user, navigate]);

  const roles = user?.roles || [];
  if (user && (roles.includes('admin') || roles.includes('super_admin') || roles.includes('ops'))) {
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
  
  // Redirect non-agents (only check on user change, not navigate changes).
  // OPS users are explicitly NOT agents and get redirected to the admin
  // dashboard so they can't access any agent portal pages directly via URL.
  useEffect(() => {
    const roles = user?.roles || [];
    const isAgent = roles.includes('agent');
    const isOps = roles.includes('ops');
    if (!user) {
      logger.auth('RequireAgent: redirecting to home - no user', { roles });
      navigate('/');
    } else if (isOps && !isAgent) {
      logger.auth('RequireAgent: redirecting ops to admin dashboard', { userId: user.id, roles: user.roles });
      navigate('/admin/dashboard');
    } else if (!isAgent) {
      logger.auth('RequireAgent: redirecting to home - user not agent', { userId: user.id, roles: user.roles });
      navigate('/');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]); // Only depend on user, not navigate

  if (!user || !(user.roles || []).includes('agent')) {
    logger.debug('AUTH', 'RequireAgent: not rendering children - not agent', { userId: user?.id, roles: user?.roles });
    return null;
  }

  // Block agents whose group has been suspended
  if (user.agentGroupActive === false) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '50vh', padding: '2rem', textAlign: 'center' }}>
        <h2>Account Suspended</h2>
        <p>Your agent group has been suspended. Please contact support for assistance.</p>
      </div>
    );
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
        minHeight: '50vh',
        flexDirection: 'column',
        gap: '1rem'
      }}>
        <NedAccessSpinner size="medium" />
      </div>
    );
  }
  
  logger.debug('AUTH', 'RequireAgent: rendering agent-protected content', { userId: user.id });
  return children;
}

/**
 * Helper function to check if user is an agent.
 * OPS users are NOT considered agents - they're backoffice only and cannot
 * onboard clients or use agent portal features.
 */
export function isAgent(user: User): boolean {
  const roles = user?.roles || [];
  return roles.includes('agent');
}

/**
 * Helper: check if a user has the super_admin role (full access, bypasses
 * all capability checks).
 */
export function isSuperAdmin(user: User): boolean {
  const roles = user?.roles || [];
  return roles.includes('super_admin');
}

/**
 * Route guard: allows access only if the user has the given admin capability
 * OR has the super_admin role. Redirects to /admin/dashboard otherwise.
 */
export function RequireCapability({ capability, children }: PropsWithChildren<{ capability: string }>) {
  const { user } = useAuthStore();
  const navigate = useNavigate();

  useEffect(() => {
    if (!user) {
      navigate('/');
      return;
    }
    const roles = user.roles || [];
    if (roles.includes('super_admin')) return;
    if (!(user.adminCapabilities ?? []).includes(capability)) {
      navigate('/admin/dashboard');
    }
  }, [user, capability, navigate]);

  if (!user) return null;
  const roles = user.roles || [];
  if (roles.includes('super_admin')) return children;
  if (!(user.adminCapabilities ?? []).includes(capability)) return null;
  return children;
}


