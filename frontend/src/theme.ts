import { createTheme } from '@mui/material/styles';
import branding from './branding';

declare module '@mui/material/styles' {
  interface Palette {
    header: {
      bg: string
      tabIndicator: string
      tabText: string
    }
    gradients: {
      primary: string
      warning: string
      info: string
      success: string
      blue: string
      neutral: string
      highlight: string
    }
    footer: {
      bg: string
      text: string
      muted: string
      divider: string
    }
    paytoday: {
      primary: string
      secondary: string
      accent: string
      neutral: string
    }
  }
  interface PaletteOptions {
    header?: Palette['header']
    gradients?: Palette['gradients']
    footer?: Palette['footer']
    paytoday?: Palette['paytoday']
  }
}

// Brand colors from branding config (env-driven)
const NB_DARK = branding.colors.primary;        // Primary brand color
const NB_HERITAGE = '#004d36';                   // Heritage (derived)
const NB_CONTRAST = branding.colors.contrast;    // Contrast/dark text
const NB_GOOD = branding.colors.secondary;       // Secondary brand color
const NB_GO = branding.colors.accent;            // Accent/CTA color
const NB_LIGHT = '#00ff6a';                      // Light variant (derived)
const NB_TINT = branding.colors.tint;            // Background tint

// Legacy PayToday brand (kept for backwards references)
const PAYTODAY_PRIMARY = NB_DARK;
const PAYTODAY_SECONDARY = NB_GOOD;
const PAYTODAY_ACCENT = NB_GO;
const PAYTODAY_NEUTRAL = '#95A5A6';

export const theme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: NB_DARK },
    secondary: { main: NB_GOOD },
    error: { main: '#D32F2F' },
    success: { main: NB_GO },
    warning: { main: '#ED6C02' },
    background: { default: NB_TINT, paper: '#FFFFFF' },
    text: { primary: NB_CONTRAST },
    header: {
      bg: NB_DARK,
      tabIndicator: '#fff',
      tabText: '#fff',
    },
    gradients: {
      primary: `linear-gradient(135deg, ${NB_DARK} 0%, ${NB_HERITAGE} 100%)`,
      warning: 'linear-gradient(135deg, #ff9800 0%, #f57c00 100%)',
      info: `linear-gradient(135deg, ${NB_GOOD} 0%, ${NB_DARK} 100%)`,
      success: `linear-gradient(135deg, ${NB_GOOD} 0%, ${NB_GO} 100%)`,
      blue: `linear-gradient(135deg, ${NB_GOOD} 0%, ${NB_DARK} 100%)`,
      neutral: 'linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%)',
      highlight: `linear-gradient(135deg, ${NB_GO} 0%, ${NB_LIGHT} 100%)`,
    },
    footer: {
      bg: NB_DARK,
      text: '#ffffff',
      muted: 'rgba(255,255,255,0.7)',
      divider: 'rgba(255,255,255,0.12)'
    },
    paytoday: {
      primary: PAYTODAY_PRIMARY,
      secondary: PAYTODAY_SECONDARY,
      accent: PAYTODAY_ACCENT,
      neutral: PAYTODAY_NEUTRAL
    },
  },
  shape: { borderRadius: 16 },
  typography: {
    fontFamily: `'Inter', 'Roboto', 'Helvetica', 'Arial', sans-serif`,
    h4: { fontWeight: 800, letterSpacing: 0.2 },
    button: { textTransform: 'none', fontWeight: 700 },
  },
  components: {
    MuiPaper: { defaultProps: { elevation: 1 }, styleOverrides: { root: { borderRadius: 16 } } },
    MuiCard: { 
      styleOverrides: { 
        root: { 
          borderRadius: 16,
          '@media (max-width: 600px)': {
            borderRadius: 12,
          },
        } 
      } 
    },
    MuiCardContent: {
      styleOverrides: {
        root: {
          '@media (max-width: 600px)': {
            padding: 16,
            '&:last-child': {
              paddingBottom: 16,
            },
          },
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: { 
          borderRadius: 14,
          '@media (max-width: 600px)': {
            minHeight: 44,
            minWidth: 44,
            padding: '10px 16px',
            fontSize: '0.9375rem',
          },
        },
        containedPrimary: {
          boxShadow: 'none',
          ':hover': { boxShadow: 'none' },
        },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          '@media (max-width: 600px)': {
            width: 44,
            height: 44,
            padding: 12,
          },
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          '@media (max-width: 600px)': {
            height: 28,
            fontSize: '0.8125rem',
          },
        },
      },
    },
    MuiContainer: {
      styleOverrides: {
        root: {
          paddingLeft: 16,
          paddingRight: 16,
          '@media (max-width: 600px)': {
            paddingLeft: 12,
            paddingRight: 12,
          },
        },
      },
    },
    MuiTableContainer: {
      styleOverrides: {
        root: {
          '@media (max-width: 900px)': {
            overflowX: 'auto',
            WebkitOverflowScrolling: 'touch',
            '&::-webkit-scrollbar': {
              height: 8,
            },
            '&::-webkit-scrollbar-track': {
              backgroundColor: 'rgba(0,0,0,0.05)',
            },
            '&::-webkit-scrollbar-thumb': {
              backgroundColor: 'rgba(0,0,0,0.2)',
              borderRadius: 4,
              '&:hover': {
                backgroundColor: 'rgba(0,0,0,0.3)',
              },
            },
          },
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          '@media (max-width: 600px)': {
            margin: 16,
            maxHeight: 'calc(100% - 32px)',
            width: 'calc(100% - 32px)',
          },
        },
      },
    },
    MuiStack: {
      defaultProps: {
        spacing: 2,
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          '& .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(0, 99, 65, 0.35)' },
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: NB_DARK },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: NB_DARK, borderWidth: 2 },
        },
      },
    },
    MuiInputLabel: { styleOverrides: { root: { '&.Mui-focused': { color: NB_DARK } } } },
    MuiTextField: { defaultProps: { variant: 'outlined', fullWidth: true } },
    MuiLink: { styleOverrides: { root: { color: NB_DARK } } },
  },
});

export default theme;


