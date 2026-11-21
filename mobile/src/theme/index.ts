export const colors = {
  // Backgrounds
  background: '#0A0E13',
  backgroundElevated: '#121A24',
  backgroundCard: '#162232',
  backgroundInput: '#0F1722',
  backgroundOverlay: 'rgba(10, 14, 19, 0.85)',

  // Borders
  border: '#243044',
  borderLight: '#32435F',
  borderFocus: '#00ADB5',

  // Primary brand (Darpan Teal)
  primary: '#00ADB5',
  primaryDark: '#0E7490',
  primaryLight: '#39C5BB',
  primaryText: '#000000',

  // Status colors
  success: '#10B981',
  successBg: 'rgba(16, 185, 129, 0.15)',
  warning: '#F59E0B',
  warningBg: 'rgba(245, 158, 11, 0.15)',
  danger: '#EF4444',
  dangerBg: 'rgba(239, 68, 68, 0.15)',
  info: '#3B82F6',
  infoBg: 'rgba(59, 130, 246, 0.15)',

  // Text
  text: '#FFFFFF',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
  textDisabled: '#475569',

  // Accents
  accent: '#6366F1',
  cardShadow: 'rgba(0, 0, 0, 0.4)',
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
    md: 15,
    lg: 17,
    xl: 20,
    xxl: 24,
    xxxl: 30,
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
  md: 10,
  lg: 14,
  xl: 18,
  full: 9999,
};
