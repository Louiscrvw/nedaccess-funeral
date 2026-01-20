import { useTheme, useMediaQuery } from '@mui/material';

/**
 * useResponsive - Comprehensive responsive utilities hook
 * 
 * Returns boolean flags for different screen sizes based on MUI breakpoints:
 * - isMobile: < 600px (phones)
 * - isTablet: 600px - 900px (tablets)
 * - isDesktop: >= 900px (desktop)
 * - isSmallMobile: < 400px (very small phones like iPhone SE)
 */
export function useResponsive() {
  const theme = useTheme();
  
  return {
    isMobile: useMediaQuery(theme.breakpoints.down('sm')), // < 600px
    isTablet: useMediaQuery(theme.breakpoints.between('sm', 'md')), // 600px - 900px
    isDesktop: useMediaQuery(theme.breakpoints.up('md')), // >= 900px
    isSmallMobile: useMediaQuery('(max-width:400px)'), // Very small phones
  };
}

/**
 * useIsMobile - Simple mobile detection hook
 * 
 * Returns true if viewport is < 600px (mobile phone)
 * Use this for simple mobile vs desktop checks
 */
export function useIsMobile() {
  const theme = useTheme();
  return useMediaQuery(theme.breakpoints.down('sm'));
}
