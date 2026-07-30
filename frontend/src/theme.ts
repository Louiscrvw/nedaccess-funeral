import { createTheme } from '@mui/material/styles';
import branding from './branding';

declare module '@mui/material/styles' {
  interface Palette {
    header: {
      bg: string
      tabIndicator: string
      tabText: string
      avatarBg: string
      avatarText: string
      verifiedBg: string
      verifiedText: string
      unverifiedBg: string
      unverifiedText: string
    }
    gradients: {
      primary: string
      hero: string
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
    /** Access mockup-derived surface tokens for cards, pills and banners (PRD 01). */
    surfaces: {
      cardBorder: string
      cardBorderStrong: string
      cardShadowSoft: string
      cardShadowMedium: string
      successPillBg: string
      successPillText: string
      warningBannerBg: string
      warningBannerBorder: string
      warningBannerText: string
      warningBannerIcon: string
      warningPillBg: string
      warningPillText: string
      infoPillBg: string
      infoPillText: string
      errorPillBg: string
      errorPillText: string
      neutralPillBg: string
      neutralPillText: string
      heroEyebrow: string
      heroSubtext: string
      tintBg: string
      ghostButtonBg: string
      ghostButtonHoverBg: string
      checklistBoxBg: string
      /** Dark, cinematic camera-capture modal chrome (PRD 06 §5.3) — a fixed dark
       *  treatment regardless of light/dark mode, so it's its own token trio rather
       *  than derived from the light-mode brand palette. */
      cameraModalBg: string
      cameraModalHintText: string
      cameraModalAccent: string
      cameraModalControlBg: string
      cameraModalControlHoverBg: string
      cameraModalGuideColor: string
      cameraModalDisabledBg: string
    }
  }
  interface PaletteOptions {
    header?: Palette['header']
    gradients?: Palette['gradients']
    footer?: Palette['footer']
    paytoday?: Palette['paytoday']
    surfaces?: Palette['surfaces']
  }
}

// Brand colors from branding config (env-driven)
const NB_DARK = branding.colors.primary;        // Primary brand color (header/deep chrome)
const NB_HERITAGE = '#002E20';                   // Heritage (derived, darker than NB_DARK)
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

// Access mockup-derived tokens (PRD 01). These are specific accent shades from the
// "Access" design (not brand-configurable like the NB_* tokens above, since the
// mockup calls out these exact hexes rather than deriving them from the brand primary).
const ACCESS_CTA = '#00654A';                 // Primary CTA button
const ACCESS_CTA_HOVER = '#004E38';           // Primary CTA button hover
const ACCESS_HERO_LIGHT = '#005A3D';          // Hero gradient light stop
const ACCESS_SUCCESS = '#00A06B';             // Success accent (progress bars, ticks, verified pill)
const ACCESS_WARNING_ICON = '#E1780C';        // Warning icon badge / "unverified" pill
const ACCESS_AVATAR_BG = '#7FD3AE';           // Header avatar / verified-pill background
const ACCESS_AVATAR_TEXT = '#00402C';         // Header avatar / verified-pill text
const ACCESS_TEXT_MUTED = '#4F6B60';          // Secondary/muted text
const ACCESS_BORDER_SUBTLE = '#EDF3EF';       // Card border / divider
const ACCESS_BORDER_STRONG = '#D9EBE1';       // Card border / divider (stronger)
const ACCESS_WARNING_BANNER_BG = '#FFF8EE';   // "Action needed" banner background
const ACCESS_WARNING_BANNER_BORDER = '#F3DFC2'; // "Action needed" banner border
const ACCESS_WARNING_BANNER_TEXT = '#6C5836'; // "Action needed" banner text
const ACCESS_SUCCESS_PILL_BG = '#E9F6EF';     // Success pill/badge background
const ACCESS_FOOTER_MUTED = '#A9D6C2';        // Footer muted mint text
const ACCESS_WARNING_PILL_BG = '#FDF0E0';     // "Pending"/"unverified" status pill background (dashboard hero card)
const ACCESS_WARNING_PILL_TEXT = '#A8560A';   // "Pending"/"unverified" status pill text
const ACCESS_INFO_PILL_BG = '#E5F1FB';        // "Submitted"/processing status pill background (PRD 05)
const ACCESS_INFO_PILL_TEXT = '#1D66A6';      // "Submitted"/processing status pill text (PRD 05)
const ACCESS_ERROR_PILL_BG = '#FBEAEA';       // "Cancelled"/declined status pill background (PRD 05)
const ACCESS_ERROR_PILL_TEXT = '#B23B3B';     // "Cancelled"/declined status pill text (PRD 05)
const ACCESS_NEUTRAL_PILL_TEXT = '#4F6B60';   // "Draft"/unknown status pill text (PRD 05, reuses tint bg)
const ACCESS_HERO_EYEBROW = '#8FD9B9';        // Hero banner eyebrow label ("Your account")
const ACCESS_HERO_SUBTEXT = '#C6E7D7';        // Hero banner subtext
const ACCESS_TINT_BG = '#F1F8F4';             // Muted tint background for tip/info boxes on cards
const ACCESS_GHOST_BUTTON_BG = '#F2F8F5';     // Secondary/ghost button background (e.g. "Edit my details")
const ACCESS_GHOST_BUTTON_HOVER_BG = '#E8F3ED'; // Secondary/ghost button hover background
const ACCESS_CHECKLIST_BOX_BG = '#F5FAF7';    // Verification checklist / pending panel background
const ACCESS_CAMERA_MODAL_BG = '#0B1F17';     // Camera capture modal chrome (dark, cinematic — fixed regardless of theme)
const ACCESS_CAMERA_HINT_TEXT = '#8FB8A5';    // Camera modal hint/subtitle text
const ACCESS_CAMERA_ACCENT = '#4FE3A6';       // Camera modal scanline / framing accent
const ACCESS_CAMERA_CONTROL_BG = 'rgba(255,255,255,0.12)';       // Camera modal close/icon button background
const ACCESS_CAMERA_CONTROL_HOVER_BG = 'rgba(255,255,255,0.2)'; // Camera modal close/icon button hover
const ACCESS_CAMERA_GUIDE_COLOR = 'rgba(255,255,255,0.65)';     // Camera modal dashed framing-guide border
const ACCESS_CAMERA_DISABLED_BG = 'rgba(255,255,255,0.15)';     // Camera modal disabled shutter button

export const theme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: ACCESS_CTA },
    secondary: { main: NB_GOOD },
    error: { main: '#D32F2F' },
    success: { main: ACCESS_SUCCESS },
    warning: { main: ACCESS_WARNING_ICON },
    background: { default: NB_TINT, paper: '#FFFFFF' },
    text: { primary: NB_CONTRAST, secondary: ACCESS_TEXT_MUTED },
    header: {
      bg: NB_DARK,
      tabIndicator: '#4FE3A6',
      tabText: '#fff',
      avatarBg: ACCESS_AVATAR_BG,
      avatarText: ACCESS_AVATAR_TEXT,
      verifiedBg: ACCESS_AVATAR_BG,
      verifiedText: ACCESS_AVATAR_TEXT,
      unverifiedBg: ACCESS_WARNING_ICON,
      unverifiedText: '#ffffff',
    },
    gradients: {
      primary: `linear-gradient(135deg, ${NB_DARK} 0%, ${NB_HERITAGE} 100%)`,
      hero: `linear-gradient(180deg, ${NB_DARK} 0%, ${ACCESS_HERO_LIGHT} 100%)`,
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
      muted: ACCESS_FOOTER_MUTED,
      divider: 'rgba(255,255,255,0.14)'
    },
    paytoday: {
      primary: PAYTODAY_PRIMARY,
      secondary: PAYTODAY_SECONDARY,
      accent: PAYTODAY_ACCENT,
      neutral: PAYTODAY_NEUTRAL
    },
    surfaces: {
      cardBorder: ACCESS_BORDER_SUBTLE,
      cardBorderStrong: ACCESS_BORDER_STRONG,
      cardShadowSoft: '0 6px 20px rgba(0,58,38,0.07)',
      cardShadowMedium: '0 18px 44px rgba(0,58,38,0.13)',
      successPillBg: ACCESS_SUCCESS_PILL_BG,
      successPillText: ACCESS_CTA,
      warningBannerBg: ACCESS_WARNING_BANNER_BG,
      warningBannerBorder: ACCESS_WARNING_BANNER_BORDER,
      warningBannerText: ACCESS_WARNING_BANNER_TEXT,
      warningBannerIcon: ACCESS_WARNING_ICON,
      warningPillBg: ACCESS_WARNING_PILL_BG,
      warningPillText: ACCESS_WARNING_PILL_TEXT,
      infoPillBg: ACCESS_INFO_PILL_BG,
      infoPillText: ACCESS_INFO_PILL_TEXT,
      errorPillBg: ACCESS_ERROR_PILL_BG,
      errorPillText: ACCESS_ERROR_PILL_TEXT,
      neutralPillBg: ACCESS_TINT_BG,
      neutralPillText: ACCESS_NEUTRAL_PILL_TEXT,
      heroEyebrow: ACCESS_HERO_EYEBROW,
      heroSubtext: ACCESS_HERO_SUBTEXT,
      tintBg: ACCESS_TINT_BG,
      ghostButtonBg: ACCESS_GHOST_BUTTON_BG,
      ghostButtonHoverBg: ACCESS_GHOST_BUTTON_HOVER_BG,
      checklistBoxBg: ACCESS_CHECKLIST_BOX_BG,
      cameraModalBg: ACCESS_CAMERA_MODAL_BG,
      cameraModalHintText: ACCESS_CAMERA_HINT_TEXT,
      cameraModalAccent: ACCESS_CAMERA_ACCENT,
      cameraModalControlBg: ACCESS_CAMERA_CONTROL_BG,
      cameraModalControlHoverBg: ACCESS_CAMERA_CONTROL_HOVER_BG,
      cameraModalGuideColor: ACCESS_CAMERA_GUIDE_COLOR,
      cameraModalDisabledBg: ACCESS_CAMERA_DISABLED_BG,
    },
  },
  shape: { borderRadius: 16 },
  typography: {
    fontFamily: `'Manrope', 'Inter', 'Roboto', 'Helvetica', 'Arial', sans-serif`,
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
          ':hover': { boxShadow: 'none', backgroundColor: ACCESS_CTA_HOVER },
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
          '& .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(0, 101, 74, 0.35)' },
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: ACCESS_CTA },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: ACCESS_CTA, borderWidth: 2 },
        },
      },
    },
    MuiInputLabel: { styleOverrides: { root: { '&.Mui-focused': { color: ACCESS_CTA } } } },
    MuiTextField: { defaultProps: { variant: 'outlined', fullWidth: true } },
    MuiLink: { styleOverrides: { root: { color: ACCESS_CTA, '&:hover': { color: ACCESS_CTA_HOVER } } } },
  },
});

export default theme;


