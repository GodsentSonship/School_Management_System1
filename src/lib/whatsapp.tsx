import React from 'react';
import type { PlatformPricingRules, School } from '../types/edugap';

/**
 * Safely converts a WhatsApp phone number OR full WhatsApp URL into an https:// URL.
 * Returns '' if empty or invalid (blocks javascript:, data:, or non-http(s) schemes).
 */
export function buildWhatsAppHref(rawInput?: string, defaultMessage?: string): string {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return '';

  // Case 1: Full URL (wa.me, api.whatsapp.com, chat.whatsapp.com, whatsapp.com/channel/...)
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
      const host = parsed.hostname.toLowerCase();
      const isWhatsAppHost =
        host === 'wa.me' ||
        host === 'api.whatsapp.com' ||
        host === 'chat.whatsapp.com' ||
        host === 'whatsapp.com' ||
        host.endsWith('.whatsapp.com');
      if (!isWhatsAppHost) return '';
      if (
        defaultMessage &&
        (host === 'wa.me' || host === 'api.whatsapp.com') &&
        !parsed.searchParams.has('text')
      ) {
        parsed.searchParams.set('text', defaultMessage);
      }
      return parsed.toString();
    } catch {
      return '';
    }
  }

  // Case 2: Phone number (strip non-digits, normalize Ghana local 0XXXXXXXXX -> 233XXXXXXXXX)
  let digits = trimmed.replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else if (digits.length === 10 && digits.startsWith('0')) {
    digits = `233${digits.slice(1)}`;
  }
  if (digits.length < 8 || digits.length > 16) return '';

  const base = `https://wa.me/${digits}`;
  if (!defaultMessage) return base;
  return `${base}?text=${encodeURIComponent(defaultMessage)}`;
}

/**
 * Validates that a user-entered WhatsApp number or link is safe to save.
 */
export function isValidWhatsAppInput(rawInput: string): boolean {
  const trimmed = rawInput.trim();
  if (!trimmed) return true;
  return Boolean(buildWhatsAppHref(trimmed));
}

export function resolveOwnerWhatsAppHref(
  pricingRules?: Partial<PlatformPricingRules> | null,
  defaultMessage?: string
): string {
  if (!pricingRules) return '';
  return (
    buildWhatsAppHref(pricingRules.ownerWhatsAppUrl, defaultMessage) ||
    buildWhatsAppHref(pricingRules.ownerWhatsAppPhone, defaultMessage)
  );
}

/**
 * Safely builds a tel: URI so tapping dials the phone number directly on mobile/desktop.
 * Returns '' if empty or invalid.
 */
export function buildTelHref(rawPhone?: string): string {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) return '';
  const hasPlus = trimmed.startsWith('+');
  let digits = trimmed.replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
    return digits.length >= 7 && digits.length <= 16 ? `tel:+${digits}` : '';
  }
  if (!hasPlus && digits.length === 10 && digits.startsWith('0')) {
    digits = `233${digits.slice(1)}`;
    return `tel:+${digits}`;
  }
  if (digits.length < 7 || digits.length > 16) return '';
  return hasPlus ? `tel:+${digits}` : `tel:${digits}`;
}

/**
 * Builds a Gmail compose URL that opens Gmail with the recipient email preloaded.
 */
export function buildGmailComposeHref(
  rawEmail?: string,
  subject = 'EDUGAP Inquiry',
  body?: string
): string {
  const email = String(rawEmail || '').trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '';
  const params = new URLSearchParams({
    view: 'cm',
    fs: '1',
    to: email,
  });
  if (subject) params.set('su', subject);
  if (body) params.set('body', body);
  return `https://mail.google.com/mail/?${params.toString()}`;
}

/**
 * Safely builds a Google Maps URL from either a trusted Google Maps share URL
 * or a plain address / place name / GPS coordinate string.
 * Returns '' for empty input or untrusted URL hosts.
 */
export function buildGoogleMapsHref(rawInput?: string): string {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return '';

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
      const host = parsed.hostname.toLowerCase();
      const pathname = parsed.pathname.toLowerCase();
      const isGoogleMapsHost =
        host === 'maps.app.goo.gl' ||
        host === 'maps.google.com' ||
        (host === 'goo.gl' && pathname.startsWith('/maps')) ||
        ((host === 'google.com' || host === 'www.google.com' || host.endsWith('.google.com')) &&
          pathname.startsWith('/maps'));
      if (!isGoogleMapsHost) return '';
      return parsed.toString();
    } catch {
      return '';
    }
  }

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`;
}

export function isValidGoogleMapsUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (!/^https?:\/\//i.test(trimmed)) return false;
  return Boolean(buildGoogleMapsHref(trimmed));
}

export function resolveOwnerTelHref(
  pricingRules?: Partial<PlatformPricingRules> | null
): string {
  if (!pricingRules) return '';
  return buildTelHref(pricingRules.ownerPhone) || buildTelHref(pricingRules.ownerWhatsAppPhone);
}

export function resolveOwnerPhoneDisplay(
  pricingRules?: Partial<PlatformPricingRules> | null
): string {
  if (!pricingRules) return '';
  return (pricingRules.ownerPhone || pricingRules.ownerWhatsAppPhone || '').trim();
}

export function resolveOwnerEmail(
  pricingRules?: Partial<PlatformPricingRules> | null,
  fallbackEmail = 'godsentbuz@gmail.com'
): string {
  const configured = (pricingRules?.ownerEmail || '').trim();
  if (configured && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(configured)) return configured;
  return fallbackEmail;
}

export function resolveOwnerGmailHref(
  pricingRules?: Partial<PlatformPricingRules> | null,
  fallbackEmail = 'godsentbuz@gmail.com',
  subject = 'EDUGAP Support Inquiry'
): string {
  return buildGmailComposeHref(resolveOwnerEmail(pricingRules, fallbackEmail), subject);
}

export function resolveOwnerMapsHref(
  pricingRules?: Partial<PlatformPricingRules> | null
): string {
  if (!pricingRules) return '';
  return (
    buildGoogleMapsHref(pricingRules.ownerMapUrl) ||
    buildGoogleMapsHref(pricingRules.ownerLocation)
  );
}

export function resolveSchoolWhatsAppHref(
  school?: Partial<School> | null,
  defaultMessage?: string
): string {
  if (!school) return '';
  return (
    buildWhatsAppHref(school.schoolWhatsAppUrl, defaultMessage) ||
    buildWhatsAppHref(school.schoolWhatsAppPhone, defaultMessage) ||
    buildWhatsAppHref(school.parentSupportPhone, defaultMessage) ||
    buildWhatsAppHref(school.parentWhatsAppUrl, defaultMessage)
  );
}

export function resolveSchoolParentGroupHref(school?: Partial<School> | null): string {
  if (!school) return '';
  return buildWhatsAppHref(school.parentWhatsAppGroupUrl || school.parentWhatsAppUrl);
}

export function resolveSchoolStaffGroupHref(school?: Partial<School> | null): string {
  if (!school) return '';
  return buildWhatsAppHref(school.staffWhatsAppGroupUrl);
}

export const WhatsAppIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.86 9.86 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm5.82 14.01c-.25.7-1.45 1.34-2 1.42-.51.08-1.15.11-1.85-.12-.43-.14-.98-.32-1.69-.63-2.98-1.29-4.92-4.3-5.07-4.5-.15-.2-1.21-1.61-1.21-3.07s.77-2.18 1.04-2.48c.27-.3.6-.37.8-.37h.58c.19 0 .44-.07.69.53.25.6.86 2.09.94 2.24.08.15.13.33.03.53-.1.2-.15.33-.3.5-.15.18-.32.4-.45.54-.15.15-.31.32-.13.62.18.3.78 1.29 1.68 2.09 1.15 1.03 2.12 1.35 2.42 1.5.3.15.48.13.65-.08.18-.2.75-.87.95-1.17.2-.3.4-.25.68-.15.27.1 1.74.82 2.04.97.3.15.5.22.57.35.08.12.08.73-.17 1.43Z" />
  </svg>
);

interface WhatsAppButtonProps {
  href: string;
  label: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  variant?: 'solid' | 'outline' | 'soft';
  className?: string;
  title?: string;
}

export const WhatsAppButton: React.FC<WhatsAppButtonProps> = ({
  href,
  label,
  size = 'sm',
  variant = 'solid',
  className = '',
  title,
}) => {
  if (!href) return null;

  const sizeClasses =
    size === 'xs'
      ? 'h-8 px-2.5 text-[11px] gap-1.5 rounded-lg'
      : size === 'sm'
        ? 'h-9 px-3.5 text-xs gap-1.5 rounded-lg'
        : size === 'lg'
          ? 'h-12 px-6 text-sm gap-2 rounded-xl'
          : 'h-10 px-4 text-sm gap-2 rounded-xl';

  const variantClasses =
    variant === 'outline'
      ? 'border border-emerald-600/40 bg-white text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/40 dark:bg-slate-900 dark:text-emerald-400 dark:hover:bg-emerald-950/50'
      : variant === 'soft'
        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800 dark:hover:bg-emerald-900/50'
        : 'bg-[#16a34a] text-white shadow-sm hover:bg-[#15803d] dark:bg-emerald-600 dark:hover:bg-emerald-500';

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={title || label}
      className={`inline-flex items-center justify-center font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-1 ${sizeClasses} ${variantClasses} ${className}`}
    >
      <WhatsAppIcon className={size === 'xs' ? 'h-3.5 w-3.5 shrink-0' : 'h-4 w-4 shrink-0'} />
      <span>{label}</span>
    </a>
  );
};
