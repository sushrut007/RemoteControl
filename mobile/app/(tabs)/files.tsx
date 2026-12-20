import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Alert,
} from 'react-native';
import { colors, spacing, typography, borderRadius } from '../../src/theme';
import { Card, PrimaryButton, AppHeader, StatusPill } from '../../src/components';
import { useSessionStore } from '../../src/store/sessionStore';
import { coordinator } from '../../src/services/sessionCoordinator';

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export default function FilesTab() {
  const [picking, setPicking] = useState(false);
  const pendingOffers = useSessionStore((s) => s.pendingOffers);
  const activeTransfers = useSessionStore((s) => s.activeTransfers);
  const transferHistory = useSessionStore((s) => s.transferHistory);
  const roomId = useSessionStore((s) => s.roomId);
  const rtcConnected = useSessionStore((s) => s.rtcConnected);

  const handlePickAndSendFile = async () => {
    if (!roomId || !rtcConnected) {
      Alert.alert('Not Connected', 'Connect to a peer via WebRTC before sending files.');
      return;
    }
    setPicking(true);
    try {
      const res = await coordinator.pickAndSendFile();
      if (res.error) {
        Alert.alert('File Transfer Error', res.error);
      }
    } finally {
      setPicking(false);
    }
  };

  const handleSendTestFile = async () => {
    if (!roomId || !rtcConnected) {
      Alert.alert('No Session', 'Please connect to a PC or host a session first.');
      return;
    }
    const sampleText = `Darpan Remote File Transfer Test\nTimestamp: ${new Date().toISOString()}\nTransferred via darpan.files binary protocol.`;
    const encoder = new TextEncoder();
    const data = encoder.encode(sampleText);
    await coordinator.sendFile(`test_note_${Date.now().toString().slice(-4)}.txt`, data);
  };

  const handleOpenSaved = async (uri?: string) => {
    if (!uri) return;
    const ok = await coordinator.openSavedFile(uri);
    if (!ok) {
      Alert.alert('Cannot Open File', 'Saved in Downloads/Darpan. Open it from your Files app.');
    }
  };

  return (
    <View style={styles.container}>
      <AppHeader title="File Transfer" subtitle="Direct peer-to-peer transfers" />

      <ScrollView contentContainerStyle={styles.content}>
        <Card style={styles.statusRowCard}>
          <View style={styles.cardHeader}>
            <View>
              <Text style={styles.statusLabel}>DataChannel</Text>
              <Text style={styles.statusSub}>
                {roomId ? `Room ${roomId}` : 'No active room'}
              </Text>
            </View>
            <StatusPill
              status={rtcConnected ? 'connected' : roomId ? 'connecting' : 'disconnected'}
              label={rtcConnected ? 'Ready' : roomId ? 'Connecting' : 'Offline'}
            />
          </View>
          <View style={styles.sendActionsRow}>
            <PrimaryButton
              title="Pick & Send File"
              loading={picking}
              style={styles.flexBtn}
              onPress={handlePickAndSendFile}
            />
            <PrimaryButton
              title="Send Test Note"
              variant="outline"
              style={styles.flexBtn}
              onPress={handleSendTestFile}
            />
          </View>
        </Card>

        {pendingOffers.length > 0 && (
          <Card variant="elevated" style={styles.offerCard}>
            <Text style={styles.offerTitle}>Incoming File Offer</Text>
            {pendingOffers.map((offer) => (
              <View key={offer.id} style={styles.offerItem}>
                <View style={styles.offerMeta}>
                  <Text style={styles.fileName} numberOfLines={1}>{offer.name}</Text>
                  <Text style={styles.fileSize}>{formatBytes(offer.size)}</Text>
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

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Active Transfers</Text>

          {activeTransfers.length === 0 ? (
            <Text style={styles.mutedText}>No transfers in progress.</Text>
          ) : (
            activeTransfers.map((t) => (
              <View key={t.id} style={styles.transferRow}>
                <View style={styles.transferInfo}>
                  <Text style={styles.transferName} numberOfLines={1}>{t.name}</Text>
                  <Text style={styles.transferMeta}>
                    {t.isOutgoing ? 'Sending' : 'Receiving'} · {formatBytes(t.transferredBytes)} / {formatBytes(t.size)} ({t.progressPercent}%)
                    {t.speedBps > 0 ? ` · ${formatBytes(t.speedBps)}/s` : ''}
                  </Text>
                </View>

                <View style={styles.progressBarBg}>
                  <View style={[styles.progressBarFill, { width: `${t.progressPercent}%` }]} />
                </View>

                {(t.status === 'pending' || t.status === 'in_progress') && (
                  <PrimaryButton
                    title="Cancel"
                    variant="danger"
                    style={styles.cancelBtn}
                    onPress={() => coordinator.cancelFileTransfer(t.id)}
                  />
                )}
                {t.error && <Text style={styles.errorText}>{t.error}</Text>}
              </View>
            ))
          )}
        </Card>

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Transfer History</Text>
          {transferHistory.length === 0 ? (
            <Text style={styles.mutedText}>Completed transfers will appear here.</Text>
          ) : (
            transferHistory.map((h, i) => (
              <View key={`${h.id}-${i}`} style={styles.historyRow}>
                <View style={styles.historyMeta}>
                  <Text style={styles.historyName} numberOfLines={1}>
                    {h.isOutgoing ? 'Sent · ' : 'Received · '}{h.name}
                  </Text>
                  {h.savedPath && (
                    <Text style={styles.savedPathText} numberOfLines={1}>
                      {h.savedPath}
                    </Text>
                  )}
                  {h.error && <Text style={styles.errorText}>{h.error}</Text>}
                </View>
                <View style={styles.historyRight}>
                  <Text style={[styles.historyStatus, { color: h.success ? colors.success : colors.danger }]}>
                    {h.success ? 'Verified' : 'Failed'}
                  </Text>
                  {h.savedUri && (
                    <PrimaryButton
                      title="Open"
                      variant="outline"
                      style={styles.openBtn}
                      onPress={() => handleOpenSaved(h.savedUri)}
                    />
                  )}
                </View>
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
  statusRowCard: {
    gap: spacing.md,
  },
  statusLabel: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
  },
  statusSub: {
    color: colors.textMuted,
    fontSize: typography.fontSizes.xs,
    marginTop: 2,
  },
  sendActionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  flexBtn: {
    flex: 1,
  },
  offerCard: {
    backgroundColor: colors.infoBg,
    borderColor: 'rgba(59, 130, 246, 0.35)',
    gap: spacing.md,
  },
  offerTitle: {
    color: colors.primaryLight,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
  },
  offerItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  offerMeta: {
    flex: 1,
  },
  fileName: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.medium,
  },
  fileSize: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    fontVariant: ['tabular-nums'],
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
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  mutedText: {
    color: colors.textMuted,
    fontSize: typography.fontSizes.sm,
  },
  transferRow: {
    backgroundColor: colors.backgroundInput,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  transferInfo: {
    gap: 2,
  },
  transferName: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  transferMeta: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    fontVariant: ['tabular-nums'],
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
  cancelBtn: {
    height: 32,
    alignSelf: 'flex-end',
    paddingHorizontal: spacing.md,
  },
  historyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: spacing.sm,
  },
  historyMeta: {
    flex: 1,
    gap: 2,
  },
  historyName: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  savedPathText: {
    color: colors.textMuted,
    fontSize: typography.fontSizes.xs,
  },
  historyRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  historyStatus: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
  },
  openBtn: {
    height: 30,
    paddingHorizontal: spacing.sm,
  },
  errorText: {
    color: colors.danger,
    fontSize: typography.fontSizes.xs,
  },
});
