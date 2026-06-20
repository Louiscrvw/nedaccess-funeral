import { createContext, useContext, useState, type PropsWithChildren } from 'react';

interface CookieConsentContextValue {
  isPreferencesOpen: boolean;
  openPreferences: () => void;
  closePreferences: () => void;
}

const CookieConsentContext = createContext<CookieConsentContextValue>({
  isPreferencesOpen: false,
  openPreferences: () => {},
  closePreferences: () => {},
});

export function CookieConsentProvider({ children }: PropsWithChildren) {
  const [isPreferencesOpen, setIsPreferencesOpen] = useState(false);

  return (
    <CookieConsentContext.Provider
      value={{
        isPreferencesOpen,
        openPreferences: () => setIsPreferencesOpen(true),
        closePreferences: () => setIsPreferencesOpen(false),
      }}
    >
      {children}
    </CookieConsentContext.Provider>
  );
}

export function useCookieConsentContext() {
  return useContext(CookieConsentContext);
}
