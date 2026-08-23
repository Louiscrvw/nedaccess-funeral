export type BrandColors = {
  primary: string;
  secondary: string;
  accent: string;
  contrast: string;
  tint: string;
};

export type Branding = {
  brandName: string;
  brandShort: string;
  primaryDomain: string;
  supportEmail?: string;
  colors: BrandColors;
  assetPaths: {
    headerLogo: string;
    landingLogo: string;
    footerLogo: string;
    favicon: string;
  };
};

const BRAND_NAME = (import.meta as any)?.env?.VITE_BRAND_NAME || '';

// "Access" brand colors (default) — dark-green Access palette, powered by Nedbank Namibia.
// Still fully overridable via env vars for other white-label deployments.
const NB_COLORS: BrandColors = {
  primary: (import.meta as any)?.env?.VITE_BRAND_PRIMARY || '#00452F',    // Access Dark Green
  secondary: (import.meta as any)?.env?.VITE_BRAND_SECONDARY || '#10a867', // Good Green
  accent: (import.meta as any)?.env?.VITE_BRAND_ACCENT || '#00e677',       // Go Green
  contrast: (import.meta as any)?.env?.VITE_BRAND_CONTRAST || '#12291F',   // Contrast text
  tint: (import.meta as any)?.env?.VITE_BRAND_TINT || '#EAF5EF',           // Page background tint
};

export const branding: Branding = {
  brandName: BRAND_NAME,
  brandShort: BRAND_NAME.toUpperCase(),
  primaryDomain: (import.meta as any)?.env?.VITE_PUBLIC_BASE_HOST || 'nedaccess.today-ww.net',
  supportEmail: (import.meta as any)?.env?.VITE_SUPPORT_EMAIL || 'support@paytoday.com.na',
  colors: NB_COLORS,
  assetPaths: {
    headerLogo: '/NedAccess_Logo_head.svg',
    landingLogo: '/NedAccess_Logo.svg',
    footerLogo: '/footer-logo.svg',
    favicon: '/Nedbank.png',
  },
};

export default branding;


