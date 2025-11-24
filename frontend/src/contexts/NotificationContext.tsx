import { createContext, useContext, useState, useCallback, useMemo, type FC, type ReactNode, type ChangeEvent, type FormEvent, type MouseEvent, type KeyboardEvent, type ChangeEventHandler } from 'react';

export interface Notification {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message: string;
  duration?: number;
  actions?: Array<{ label: string; onClick: () => void }>;
}

interface NotificationContextType {
  notifications: Notification[];
  showNotification: (notification: Omit<Notification, 'id'>) => string;
  hideNotification: (id: string) => void;
  clearAllNotifications: () => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

export function useNotification() {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotification must be used within a NotificationProvider');
  }
  return context;
}

interface NotificationProviderProps {
  children: ReactNode;
}

const MAX_VISIBLE_NOTIFICATIONS = 3;

export function NotificationProvider({ children }: NotificationProviderProps) {
  const [notifications, setNotifications] = useState<Notification[]>([]);

  const showNotification = useCallback((notification: Omit<Notification, 'id'>) => {
    const id = Math.random().toString(36).substring(2, 11);
    const newNotification: Notification = {
      ...notification,
      id,
      duration: notification.duration ?? 5000,
    };

    setNotifications(prev => {
      const updated = [...prev, newNotification];
      // Keep only the most recent MAX_VISIBLE_NOTIFICATIONS
      if (updated.length > MAX_VISIBLE_NOTIFICATIONS) {
        return updated.slice(-MAX_VISIBLE_NOTIFICATIONS);
      }
      return updated;
    });

    // Auto-dismiss if duration is set
    if (newNotification.duration && newNotification.duration > 0) {
      setTimeout(() => {
        hideNotification(id);
      }, newNotification.duration);
    }

    return id;
  }, []);

  const hideNotification = useCallback((id: string) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  }, []);

  const clearAllNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  const value = useMemo(() => ({
    notifications,
    showNotification,
    hideNotification,
    clearAllNotifications,
  }), [notifications, showNotification, hideNotification, clearAllNotifications]);

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}

// Helper functions for common notification types
export function useNotificationHelpers() {
  const { showNotification } = useNotification();

  return useMemo(() => ({
    showSuccess: (title: string, message: string, duration = 5000) =>
      showNotification({ type: 'success', title, message, duration }),
    
    showError: (title: string, message: string, actions?: Notification['actions']) =>
      showNotification({ type: 'error', title, message, duration: 0, actions }),
    
    showWarning: (title: string, message: string, duration = 8000) =>
      showNotification({ type: 'warning', title, message, duration }),
    
    showInfo: (title: string, message: string, duration = 5000) =>
      showNotification({ type: 'info', title, message, duration }),
  }), [showNotification]);
}

