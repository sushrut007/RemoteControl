import React from 'react';
import {
  TouchableOpacity,
  Text,
  ActivityIndicator,
  StyleSheet,
  TouchableOpacityProps,
} from 'react-native';
import { colors, borderRadius, spacing, typography } from '../theme';

interface ButtonProps extends TouchableOpacityProps {
  title: string;
  variant?: 'primary' | 'secondary' | 'danger' | 'outline';
  loading?: boolean;
  icon?: React.ReactNode;
}

export const PrimaryButton: React.FC<ButtonProps> = ({
  title,
  variant = 'primary',
  loading = false,
  disabled = false,
  icon,
  style,
  ...props
}) => {
  const getBackgroundColor = () => {
    if (disabled) return colors.backgroundCard;
    switch (variant) {
      case 'primary':
        return colors.primary;
      case 'secondary':
        return colors.backgroundCard;
      case 'danger':
        return colors.dangerBg;
      case 'outline':
        return colors.backgroundCard;
    }
  };

  const getTextColor = () => {
    if (disabled) return colors.textDisabled;
    switch (variant) {
      case 'primary':
        return colors.primaryText;
      case 'danger':
        return '#FCA5A5';
      case 'outline':
      case 'secondary':
      default:
        return colors.text;
    }
  };

  return (
    <TouchableOpacity
      activeOpacity={0.78}
      disabled={disabled || loading}
      style={[
        styles.button,
        { backgroundColor: getBackgroundColor() },
        variant === 'outline' && styles.outlineBorder,
        variant === 'danger' && styles.dangerBorder,
        disabled && styles.disabledBorder,
        style,
      ]}
      {...props}
    >
      {loading ? (
        <ActivityIndicator color={getTextColor()} size="small" />
      ) : (
        <>
          {icon}
          <Text style={[styles.text, { color: getTextColor() }]} numberOfLines={1}>
            {title}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 44,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.lg,
  },
  outlineBorder: {
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  dangerBorder: {
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
  },
  disabledBorder: {
    borderWidth: 1,
    borderColor: colors.border,
  },
  text: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
  },
});
