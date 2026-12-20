import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { colors, borderRadius, spacing, typography } from '../theme';

interface StatusPillProps {
  status: 'connected' | 'connecting' | 'reconnecting' | 'disconnected' | 'granted' | 'requested';
  label?: string;
}

export const StatusPill: React.FC<StatusPillProps> = ({ status, label }) => {
  const getConfig = () => {
    switch (status) {
      case 'connected':
      case 'granted':
        return { bg: colors.successBg, dot: colors.success, text: label || 'Connected' };
      case 'connecting':
      case 'reconnecting':
      case 'requested':
        return { bg: colors.warningBg, dot: colors.warning, text: label || 'Connecting' };
      case 'disconnected':
      default:
        return { bg: colors.dangerBg, dot: colors.danger, text: label || 'Offline' };
    }
  };

  const config = getConfig();

  return (
    <View style={[styles.container, { backgroundColor: config.bg }]}>
      <View style={[styles.dot, { backgroundColor: config.dot }]} />
      <Text style={[styles.label, { color: config.dot }]}>{config.text}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    gap: 6,
    alignSelf: 'flex-start',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  label: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },
});
