import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';

interface LoadingState {
  isLoading: boolean;
  message: string;
  variant: 'fullscreen' | 'overlay' | 'inline';
  size: 'small' | 'medium' | 'large';
}

interface LoadingContextType {
  loadingState: LoadingState;
  showLoading: (message?: string, variant?: LoadingState['variant'], size?: LoadingState['size']) => void;
  hideLoading: () => void;
  setLoadingMessage: (message: string) => void;
}

const LoadingContext = createContext<LoadingContextType | undefined>(undefined);

export function useLoading() {
  const context = useContext(LoadingContext);
  if (!context) {
    throw new Error('useLoading must be used within a LoadingProvider');
  }
  return context;
}

interface LoadingProviderProps {
  children: React.ReactNode;
}

export function LoadingProvider({ children }: LoadingProviderProps) {
  const [loadingState, setLoadingState] = useState<LoadingState>({
    isLoading: false,
    message: 'Loading...',
    variant: 'fullscreen',
    size: 'medium',
  });

  const showLoading = useCallback((
    message: string = 'Loading...',
    variant: LoadingState['variant'] = 'fullscreen',
    size: LoadingState['size'] = 'medium'
  ) => {
    setLoadingState({
      isLoading: true,
      message,
      variant,
      size,
    });
  }, []);

  const hideLoading = useCallback(() => {
    setLoadingState(prev => ({
      ...prev,
      isLoading: false,
    }));
  }, []);

  const setLoadingMessage = useCallback((message: string) => {
    setLoadingState(prev => ({
      ...prev,
      message,
    }));
  }, []);

  const value = useMemo(() => ({
    loadingState,
    showLoading,
    hideLoading,
    setLoadingMessage,
  }), [loadingState, showLoading, hideLoading, setLoadingMessage]);

  return (
    <LoadingContext.Provider value={value}>
      {children}
    </LoadingContext.Provider>
  );
}
