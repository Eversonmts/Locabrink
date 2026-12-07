import { useState, type CSSProperties } from 'react';
import {
  darkenHexColor,
  getContrastTextColor,
  hexToRgba,
  normalizePrimaryColor,
} from '../../lib/formatters';

export function getBrandThemeStyle(primaryColor?: string | null): CSSProperties {
  const base = normalizePrimaryColor(primaryColor);
  return {
    '--brand-primary': base,
    '--brand-primary-hover': darkenHexColor(base, 0.84),
    '--brand-primary-soft': hexToRgba(base, 0.08),
    '--brand-primary-border': hexToRgba(base, 0.32),
    '--brand-primary-contrast': getContrastTextColor(base),
  } as CSSProperties;
}

interface StorefrontBrandLogoProps {
  logoUrl?: string | null;
  companyName?: string;
  primaryColor?: string | null;
  size?: 'sm' | 'md';
}

export function StorefrontBrandLogo({
  logoUrl,
  companyName = 'LocaBrink',
  primaryColor,
  size = 'md',
}: StorefrontBrandLogoProps) {
  const [imgError, setImgError] = useState(false);
  const accent = normalizePrimaryColor(primaryColor);

  if (logoUrl && !imgError) {
    return (
      <img
        src={logoUrl}
        alt={companyName}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`w-auto shrink-0 rounded-lg object-contain ${
          size === 'sm' ? 'h-7 max-w-[110px]' : 'h-8 max-w-[130px] sm:h-9'
        }`}
      />
    );
  }

  return (
    <svg
      width={size === 'sm' ? 28 : 32}
      height={size === 'sm' ? 28 : 32}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="8" fill={accent} />
      <path
        d="M8 21V13.5C8 10.7386 10.2386 8.5 13 8.5H19C21.7614 8.5 24 10.7386 24 13.5V21"
        stroke="#ffffff"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle cx="12.5" cy="17.5" r="2.5" fill="#f59e0b" />
      <circle cx="19.5" cy="17.5" r="2.5" fill="#ef4444" />
      <path
        d="M7 22.5H25"
        stroke="#ffffff"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
