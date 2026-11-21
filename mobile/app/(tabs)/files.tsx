import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { colors, spacing, typography, borderRadius } from '../../src/theme';
import { Card, PrimaryButton, AppHeader } from '../../src/components';
import { useSessionStore } from '../../src/store/sessionStore';
import { coordinator } from '../../src/services/sessionCoordinator';

export default function FilesTab() {
  const pendingOffers = useSessionStore((s) => s.pendingOffers);
  const activeTransfers = useSessionStore((s) => s.activeTransfers);
  const transferHistory = useSessionStore((s) => s.transferHistory);
  const roomId = useSessionStore((s) => s.roomId);

  const handleSendTestFile = async () => {
    if (!roomId) {
      Alert.alert('No Session', 'Please connect to a PC or host a session first.');
      return;
    }
    const sampleText = `Darpan Remote File Transfer Test\nTimestamp: ${new Date().toISOString()}\nTransferred via darpan.files binary protocol.`;
    const encoder = new TextEncoder();
    const data = encoder.encode(sampleText);
    await coordinator.sendFile(`test_note_${Date.now().toString().slice(-4)}.txt`, data);
  };

  return (
    <View style={styles.container}>
      <AppHeader title="File Transfer" subtitle="P2P DataChannel transfers" />

      <ScrollView contentContainerStyle={styles.content}>
        {/* Incoming File Offers */}
        {pendingOffers.length > 0 && (
          <Card variant="elevated" style={styles.offerCard}>
            <Text style={styles.offerTitle}>📥 Incoming File Offer</Text>
            {pendingOffers.map((offer) => (
              <View key={offer.id} style={styles.offerItem}>
                <View>
                  <Text style={styles.fileName}>{offer.name}</Text>
                  <Text style={styles.fileSize}>{(offer.size / 1024).toFixed(1)} KB</Text>
                </View>
                <View style={styles.offerActions}>
                  <PrimaryButton
                    title="Accept"
                    variant="primary"
                    style={styles.actionBtn}
                    onPress={() => coordinator.acceptFileOffer(offer.id)}
                  />
                  <PrimaryButton
                    title="Reject"
                    variant="danger"
                    style={styles.actionBtn}
                    onPress={() => coordinator.rejectFileOffer(offer.id)}
                  />
                </View>
              </View>
            ))}
          </Card>
        )}

        {/* Active Transfers */}
        <Card style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Active Transfers</Text>
            <PrimaryButton
              title="Send Test File"
              variant="outline"
              style={styles.sendBtn}
              onPress={handleSendTestFile}
            />
          </View>

          {activeTransfers.length === 0 ? (
            <Text style={styles.mutedText}>No transfers currently in progress.</Text>
          ) : (
            activeTransfers.map((t) => (
              <View key={t.id} style={styles.transferRow}>
                <View style={styles.transferInfo}>
                  <Text style={styles.transferName}>{t.name}</Text>
                  <Text style={styles.transferMeta}>
                    {t.isOutgoing ? 'Sending ⬆' : 'Receiving ⬇'} • {t.progressPercent}%
                  </Text>
                </View>

                {/* Progress Bar */}
                <View style={styles.progressBarBg}>
                  <View style={[styles.progressBarFill, { width: `${t.progressPercent}%` }]} />
                </View>
              </View>
            ))
          )}
        </Card>

        {/* Transfer History */}
        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Transfer History</Text>
          {transferHistory.length === 0 ? (
            <Text style={styles.mutedText}>Completed transfers will appear here.</Text>
          ) : (
            transferHistory.map((h, i) => (
              <View key={i} style={styles.historyRow}>
                <Text style={styles.historyName}>{h.name}</Text>
                <Text style={[styles.historyStatus, { color: h.success ? colors.success : colors.danger }]}>
                  {h.success ? 'Completed' : 'Failed'}
                </Text>
              </View>
            ))
          )}
        </Card>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  offerCard: {
    backgroundColor: colors.infoBg,
    borderColor: colors.info,
    gap: spacing.md,
  },
  offerTitle: {
    color: colors.info,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
  },
  offerItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  fileName: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
  },
  fileSize: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
  },
  offerActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionBtn: {
    height: 36,
    paddingHorizontal: spacing.md,
  },
  card: {
    gap: spacing.md,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardTitle: {
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.bold,
    color: colors.text,
  },
  sendBtn: {
    height: 36,
    paddingHorizontal: spacing.md,
  },
  mutedText: {
    color: colors.textMuted,
    fontSize: typography.fontSizes.sm,
  },
  transferRow: {
    backgroundColor: colors.backgroundInput,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    gap: spacing.sm,
  },
  transferInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  transferName: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  transferMeta: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
  },
  progressBarBg: {
    height: 6,
    backgroundColor: colors.border,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: colors.primary,
  },
  historyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  historyName: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
  },
  historyStatus: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
  },
});
