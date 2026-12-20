export const colors = {
  // Refined Zinc / Graphite surfaces
  background: '#09090B',
  backgroundElevated: '#111114',
  backgroundCard: '#18181B',
  backgroundInput: '#0E0E11',
  backgroundOverlay: 'rgba(9, 9, 11, 0.90)',

  // Hairline borders
  border: '#27272A',
  borderLight: '#3F3F46',
  borderFocus: '#3B82F6',

  // Controlled Cobalt primary accent
  primary: '#3B82F6',
  primaryDark: '#2563EB',
  primaryLight: '#60A5FA',
  primaryText: '#FFFFFF',

  // Restrained semantic states
  success: '#22C55E',
  successBg: 'rgba(34, 197, 94, 0.12)',
  warning: '#EAB308',
  warningBg: 'rgba(234, 179, 8, 0.12)',
  danger: '#EF4444',
  dangerBg: 'rgba(239, 68, 68, 0.12)',
  info: '#3B82F6',
  infoBg: 'rgba(59, 130, 246, 0.12)',

  // Text
  text: '#FAFAFA',
  textSecondary: '#A1A1AA',
  textMuted: '#71717A',
  textDisabled: '#52525B',

  accent: '#60A5FA',
  cardShadow: 'rgba(0, 0, 0, 0.35)',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
};

export const typography = {
  fontSizes: {
    xs: 11,
    sm: 13,
    md: 14,
    lg: 16,
    xl: 19,
    xxl: 24,
    xxxl: 28,
  },
  fontWeights: {
    regular: '400' as const,
    medium: '500' as const,
    semibold: '600' as const,
    bold: '700' as const,
  },
};

export const borderRadius = {
  sm: 6,
  md: 8,
  lg: 10,
  xl: 14,
  full: 9999,
};
