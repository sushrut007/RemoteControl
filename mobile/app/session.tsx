import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { colors, spacing, typography, borderRadius } from '../src/theme';
import { TouchSurface } from '../src/components/TouchSurface';
import { VirtualKeyboard } from '../src/components/VirtualKeyboard';
import { StatusPill } from '../src/components/StatusPill';
import { useSessionStore } from '../src/store/sessionStore';
import { coordinator } from '../src/services/sessionCoordinator';
import { ControlProtocol, MouseButton, WindowsVK } from '../src/services/protocol/ControlProtocol';

export default function SessionScreen() {
  const router = useRouter();
  const [showKeyboard, setShowKeyboard] = useState(false);

  const previewBase64 = useSessionStore((s) => s.previewBase64);
  const streamWidth = useSessionStore((s) => s.streamWidth);
  const streamHeight = useSessionStore((s) => s.streamHeight);
  const rtcConnected = useSessionStore((s) => s.rtcConnected);
  const controlState = useSessionStore((s) => s.controlState);
  const roomId = useSessionStore((s) => s.roomId);

  const isControlGranted = controlState === 'granted';

  const handleSendControl = (bytes: Uint8Array) => {
    coordinator.sendControlPayload(bytes);
  };

  const handleToggleControl = () => {
    if (isControlGranted) {
      coordinator.revokeControl(useSessionStore.getState().deviceId);
    } else {
      coordinator.requestControl();
      Alert.alert('Request Sent', 'Approval prompt shown on Desktop screen.');
    }
  };

  const handleQuickClick = (button: MouseButton) => {
    if (!isControlGranted) {
      Alert.alert('Control Required', 'Request control from the Desktop first.');
      return;
    }
    // Click center of screen
    const nx = 32768;
    const ny = 32768;
    handleSendControl(ControlProtocol.packMouseButton(button, true, nx, ny));
    setTimeout(() => {
      handleSendControl(ControlProtocol.packMouseButton(button, false, nx, ny));
    }, 40);
  };

  const handleSendKey = (down: boolean, vk: number, extended: boolean = false) => {
    if (!isControlGranted) return;
    handleSendControl(ControlProtocol.packKey(down, vk, extended));
  };

  const handleLeaveSession = () => {
    coordinator.leaveRoom();
    router.replace('/(tabs)/join');
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Top Floating Control Bar */}
      <View style={styles.topBar}>
        <View style={styles.topBarLeft}>
          <Text style={styles.roomCodeBadge}>Room: {roomId || '---'}</Text>
          <StatusPill
            status={rtcConnected ? (isControlGranted ? 'granted' : 'connected') : 'connecting'}
            label={isControlGranted ? 'Control Granted' : rtcConnected ? 'View Only' : 'Connecting...'}
          />
        </View>

        <TouchableOpacity onPress={handleLeaveSession} style={styles.exitBtn}>
          <Text style={styles.exitText}>Exit Room</Text>
        </TouchableOpacity>
      </View>

      {/* Interactive Remote Desktop Display */}
      <View style={styles.canvasContainer}>
        <TouchSurface
          previewUri={previewBase64}
          streamWidth={streamWidth}
          streamHeight={streamHeight}
          controlEnabled={isControlGranted}
          onSendControlPayload={handleSendControl}
        />
      </View>

      {/* Bottom Floating Control Bar */}
      <View style={styles.bottomBar}>
        <TouchableOpacity
          style={[styles.toolBtn, isControlGranted && styles.toolBtnActive]}
          onPress={handleToggleControl}
        >
          <Text style={[styles.toolBtnText, isControlGranted && styles.toolBtnTextActive]}>
            {isControlGranted ? '✓ Controlling' : '✋ Request Control'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.toolBtn}
          onPress={() => handleQuickClick(MouseButton.LEFT)}
        >
          <Text style={styles.toolBtnText}>Left Click</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.toolBtn}
          onPress={() => handleQuickClick(MouseButton.RIGHT)}
        >
          <Text style={styles.toolBtnText}>Right Click</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.toolBtn, showKeyboard && styles.toolBtnActive]}
          onPress={() => setShowKeyboard(!showKeyboard)}
        >
          <Text style={[styles.toolBtnText, showKeyboard && styles.toolBtnTextActive]}>
            ⌨ Keyboard
          </Text>
        </TouchableOpacity>
      </View>

      {/* Virtual Keyboard Overlay */}
      {showKeyboard && (
        <VirtualKeyboard
          onSendKey={handleSendKey}
          onClose={() => setShowKeyboard(false)}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  topBar: {
    position: 'absolute',
    top: 10,
    left: 16,
    right: 16,
    zIndex: 100,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: 'rgba(18, 26, 36, 0.85)',
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  topBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  roomCodeBadge: {
    color: colors.primary,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: 1,
  },
  exitBtn: {
    backgroundColor: colors.dangerBg,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  exitText: {
    color: colors.danger,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
  },
  canvasContainer: {
    flex: 1,
  },
  bottomBar: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.backgroundElevated,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  toolBtn: {
    backgroundColor: colors.backgroundCard,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  toolBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  toolBtnText: {
    color: colors.text,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },
  toolBtnTextActive: {
    color: colors.primaryText,
    fontWeight: typography.fontWeights.bold,
  },
});
