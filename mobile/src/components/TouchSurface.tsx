import React, { useRef, useState } from 'react';
import {
  View,
  Image,
  PanResponder,
  StyleSheet,
  LayoutChangeEvent,
  Text,
} from 'react-native';
import { colors, typography } from '../theme';
import { ControlProtocol, MouseButton } from '../services/protocol/ControlProtocol';

interface TouchSurfaceProps {
  previewUri: string | null;
  streamWidth: number;
  streamHeight: number;
  controlEnabled: boolean;
  onSendControlPayload: (bytes: Uint8Array) => void;
}

export const TouchSurface: React.FC<TouchSurfaceProps> = ({
  previewUri,
  streamWidth,
  streamHeight,
  controlEnabled,
  onSendControlPayload,
}) => {
  const [viewWidth, setViewWidth] = useState(0);
  const [viewHeight, setViewHeight] = useState(0);
  const [touchPos, setTouchPos] = useState<{ x: number; y: number } | null>(null);

  const lastNormPos = useRef<{ nx: number; ny: number }>({ nx: 0, ny: 0 });
  const touchStartTime = useRef<number>(0);
  const lastTapTime = useRef<number>(0);

  // Computes the actual content rectangle with AspectRatio: Fit
  const getContentRect = () => {
    if (viewWidth <= 0 || viewHeight <= 0 || streamWidth <= 0 || streamHeight <= 0) {
      return { x: 0, y: 0, width: viewWidth, height: viewHeight };
    }
    const scale = Math.min(viewWidth / streamWidth, viewHeight / streamHeight);
    const contentW = streamWidth * scale;
    const contentH = streamHeight * scale;
    const padX = (viewWidth - contentW) / 2;
    const padY = (viewHeight - contentH) / 2;
    return { x: padX, y: padY, width: contentW, height: contentH };
  };

  const mapTouchToNormalized = (touchX: number, touchY: number) => {
    const rect = getContentRect();
    if (rect.width <= 0 || rect.height <= 0) return { nx: 0, ny: 0 };
    const relX = Math.max(0, Math.min(1, (touchX - rect.x) / rect.width));
    const relY = Math.max(0, Math.min(1, (touchY - rect.y) / rect.height));
    return {
      nx: Math.floor(relX * 65535),
      ny: Math.floor(relY * 65535),
    };
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => controlEnabled,
      onMoveShouldSetPanResponder: () => controlEnabled,

      onPanResponderGrant: (evt) => {
        if (!controlEnabled) return;
        const { locationX, locationY } = evt.nativeEvent;
        touchStartTime.current = Date.now();
        const { nx, ny } = mapTouchToNormalized(locationX, locationY);
        lastNormPos.current = { nx, ny };
        setTouchPos({ x: locationX, y: locationY });

        // Send mouse move to current position
        onSendControlPayload(ControlProtocol.packMouseMove(nx, ny));
      },

      onPanResponderMove: (evt) => {
        if (!controlEnabled) return;
        const { locationX, locationY } = evt.nativeEvent;
        const { nx, ny } = mapTouchToNormalized(locationX, locationY);
        lastNormPos.current = { nx, ny };
        setTouchPos({ x: locationX, y: locationY });

        onSendControlPayload(ControlProtocol.packMouseMove(nx, ny));
      },

      onPanResponderRelease: (evt) => {
        if (!controlEnabled) return;
        const { locationX, locationY } = evt.nativeEvent;
        const duration = Date.now() - touchStartTime.current;
        const { nx, ny } = mapTouchToNormalized(locationX, locationY);
        setTouchPos(null);

        // Check for double click
        const now = Date.now();
        const isDoubleTap = now - lastTapTime.current < 300;
        lastTapTime.current = now;

        if (duration < 250) {
          // Short tap -> Left click (down + up)
          onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.LEFT, true, nx, ny));
          setTimeout(() => {
            onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.LEFT, false, nx, ny));
            if (isDoubleTap) {
              // Second click for double tap
              setTimeout(() => {
                onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.LEFT, true, nx, ny));
                onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.LEFT, false, nx, ny));
              }, 40);
            }
          }, 30);
        } else if (duration > 600) {
          // Long press -> Right click
          onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.RIGHT, true, nx, ny));
          setTimeout(() => {
            onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.RIGHT, false, nx, ny));
          }, 40);
        }
      },
    })
  ).current;

  const handleLayout = (e: LayoutChangeEvent) => {
    setViewWidth(e.nativeEvent.layout.width);
    setViewHeight(e.nativeEvent.layout.height);
  };

  return (
    <View style={styles.container} onLayout={handleLayout} {...panResponder.panHandlers}>
      {previewUri ? (
        <Image
          source={{ uri: previewUri }}
          style={styles.image}
          resizeMode="contain"
        />
      ) : (
        <View style={styles.placeholder}>
          <Text style={styles.placeholderTitle}>Waiting for remote desktop screen...</Text>
          <Text style={styles.placeholderSub}>
            Make sure Darpan desktop is running in host mode.
          </Text>
        </View>
      )}

      {/* Visual touch pointer indicator */}
      {touchPos && controlEnabled && (
        <View
          style={[
            styles.touchDot,
            { left: touchPos.x - 12, top: touchPos.y - 12 },
          ]}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  placeholder: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 8,
  },
  placeholderTitle: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
  },
  placeholderSub: {
    color: colors.textMuted,
    fontSize: typography.fontSizes.sm,
    textAlign: 'center',
  },
  touchDot: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0, 173, 181, 0.45)',
    borderWidth: 2,
    borderColor: colors.primary,
    pointerEvents: 'none',
  },
});
