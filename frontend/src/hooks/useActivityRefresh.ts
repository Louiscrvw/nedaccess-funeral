import { useEffect, useCallback, useRef } from 'react';
import { markUserActive, manualRefresh } from '../lib/authRefresh';
import logger from '../lib/logger';

// Debounce delay for activity tracking (don't refresh on every event)
const ACTIVITY_DEBOUNCE_MS = 30 * 1000; // 30 seconds

/**
 * Hook to track user activity and trigger token refresh when active
 * 
 * Tracks:
 * - Mouse movements
 * - Clicks
 * - Keyboard input
 * - Scroll events
 * - Window focus/blur
 * 
 * Refreshes token if user is active and token expires soon
 */
export function useActivityRefresh() {
  const debounceTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Handle user activity
  const handleActivity = useCallback(() => {
    // Clear existing debounce timeout
    if (debounceTimeoutRef.current) {
      clearTimeout(debounceTimeoutRef.current);
    }

    // Debounce: mark user as active after a short delay
    debounceTimeoutRef.current = setTimeout(() => {
      markUserActive();
    }, 1000); // 1 second debounce
  }, []);

  // Manual refresh function (e.g., for "Stay Signed In" button)
  const refreshNow = useCallback(async () => {
    return await manualRefresh();
  }, []);

  useEffect(() => {
    // Track mouse movements
    const handleMouseMove = () => handleActivity();
    
    // Track clicks
    const handleClick = () => handleActivity();
    
    // Track keyboard input
    const handleKeyDown = () => handleActivity();
    
    // Track scroll
    const handleScroll = () => handleActivity();
    
    // Track window focus
    const handleFocus = () => {
      logger.auth('Window focused, checking token refresh');
      handleActivity();
    };
    
    // Track window blur (user switched tabs)
    const handleBlur = () => {
      logger.auth('Window blurred');
      // Don't refresh when user switches away
    };

    // Add event listeners
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('click', handleClick, { passive: true });
    window.addEventListener('keydown', handleKeyDown, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);

    // Cleanup
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('click', handleClick);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
      
      if (debounceTimeoutRef.current) {
        clearTimeout(debounceTimeoutRef.current);
      }
    };
  }, [handleActivity]);

  return {
    refreshNow
  };
}

