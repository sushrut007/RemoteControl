import React, { useRef, useState, useEffect } from 'react';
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

export type ControlInputMode = 'direct' | 'trackpad';

interface TouchSurfaceProps {
  previewUri: string | null;
  streamWidth: number;
  streamHeight: number;
  controlEnabled: boolean;
  controlMode?: ControlInputMode;
  sensitivity?: number;
  onSendControlPayload: (bytes: Uint8Array) => void;
  onCursorChange?: (nx: number, ny: number) => void;
}

export const TouchSurface: React.FC<TouchSurfaceProps> = ({
  previewUri,
  streamWidth,
  streamHeight,
  controlEnabled,
  controlMode = 'trackpad',
  sensitivity = 1.35,
  onSendControlPayload,
  onCursorChange,
}) => {
  const [viewWidth, setViewWidth] = useState(0);
  const [viewHeight, setViewHeight] = useState(0);

  // Virtual cursor position in normalized space [0..65535]
  const [virtualCursor, setVirtualCursor] = useState<{ nx: number; ny: number }>({
    nx: 32768,
    ny: 32768,
  });

  const [directTouchPos, setDirectTouchPos] = useState<{ x: number; y: number } | null>(null);

  const prevTouchRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const touchStartPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const touchStartTime = useRef<number>(0);
  const lastTapTime = useRef<number>(0);
  const isDraggingRef = useRef<boolean>(false);
  const touchCountRef = useRef<number>(1);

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
    if (rect.width <= 0 || rect.height <= 0) return { nx: 32768, ny: 32768 };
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
        const touches = evt.nativeEvent.touches || [];
        touchCountRef.current = touches.length;
        const { locationX, locationY } = evt.nativeEvent;
        touchStartTime.current = Date.now();
        touchStartPos.current = { x: locationX, y: locationY };
        prevTouchRef.current = { x: locationX, y: locationY };

        if (controlMode === 'direct') {
          const { nx, ny } = mapTouchToNormalized(locationX, locationY);
          setDirectTouchPos({ x: locationX, y: locationY });
          onSendControlPayload(ControlProtocol.packMouseMove(nx, ny));
        }
      },

      onPanResponderMove: (evt) => {
        if (!controlEnabled) return;
        const touches = evt.nativeEvent.touches || [];
        touchCountRef.current = Math.max(touchCountRef.current, touches.length);
        const { locationX, locationY } = evt.nativeEvent;

        if (controlMode === 'trackpad') {
          const dx = locationX - prevTouchRef.current.x;
          const dy = locationY - prevTouchRef.current.y;
          prevTouchRef.current = { x: locationX, y: locationY };

          if (touches.length >= 2) {
            // Two-finger scroll
            const scrollDelta = Math.round(-dy * 8);
            if (Math.abs(scrollDelta) > 2) {
              setVirtualCursor((c) => {
                onSendControlPayload(ControlProtocol.packMouseWheel(scrollDelta, c.nx, c.ny));
                return c;
              });
            }
          } else {
            // Single finger relative cursor movement
            const rect = getContentRect();
            const factorX = (65535 / (rect.width || 400)) * sensitivity;
            const factorY = (65535 / (rect.height || 600)) * sensitivity;

            setVirtualCursor((prev) => {
              const nx = Math.max(0, Math.min(65535, Math.round(prev.nx + dx * factorX)));
              const ny = Math.max(0, Math.min(65535, Math.round(prev.ny + dy * factorY)));
              onSendControlPayload(ControlProtocol.packMouseMove(nx, ny));
              onCursorChange?.(nx, ny);
              return { nx, ny };
            });
          }
        } else {
          // Direct touch mode
          const { nx, ny } = mapTouchToNormalized(locationX, locationY);
          setDirectTouchPos({ x: locationX, y: locationY });
          onSendControlPayload(ControlProtocol.packMouseMove(nx, ny));
        }
      },

      onPanResponderRelease: (evt) => {
        if (!controlEnabled) return;
        const { locationX, locationY } = evt.nativeEvent;
        const duration = Date.now() - touchStartTime.current;
        const moveDist = Math.hypot(
          locationX - touchStartPos.current.x,
          locationY - touchStartPos.current.y
        );
        const touchesCount = touchCountRef.current;
        setDirectTouchPos(null);

        const now = Date.now();
        const isDoubleTap = now - lastTapTime.current < 280;
        lastTapTime.current = now;

        if (controlMode === 'trackpad') {
          if (duration < 280 && moveDist < 12) {
            if (touchesCount >= 2) {
              // Two-finger tap -> Right Click
              setVirtualCursor((c) => {
                onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.RIGHT, true, c.nx, c.ny));
                setTimeout(() => {
                  onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.RIGHT, false, c.nx, c.ny));
                }, 40);
                return c;
              });
            } else {
              // Single tap -> Left Click
              setVirtualCursor((c) => {
                onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.LEFT, true, c.nx, c.ny));
                setTimeout(() => {
                  onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.LEFT, false, c.nx, c.ny));
                  if (isDoubleTap) {
                    setTimeout(() => {
                      onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.LEFT, true, c.nx, c.ny));
                      onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.LEFT, false, c.nx, c.ny));
                    }, 40);
                  }
                }, 30);
                return c;
              });
            }
          }
        } else {
          // Direct Touch mode
          const { nx, ny } = mapTouchToNormalized(locationX, locationY);
          if (duration < 280) {
            onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.LEFT, true, nx, ny));
            setTimeout(() => {
              onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.LEFT, false, nx, ny));
              if (isDoubleTap) {
                setTimeout(() => {
                  onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.LEFT, true, nx, ny));
                  onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.LEFT, false, nx, ny));
                }, 40);
              }
            }, 30);
          } else if (duration > 550 && moveDist < 10) {
            // Long press -> Right Click
            onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.RIGHT, true, nx, ny));
            setTimeout(() => {
              onSendControlPayload(ControlProtocol.packMouseButton(MouseButton.RIGHT, false, nx, ny));
            }, 40);
          }
        }
      },
    })
  ).current;

  const handleLayout = (e: LayoutChangeEvent) => {
    setViewWidth(e.nativeEvent.layout.width);
    setViewHeight(e.nativeEvent.layout.height);
  };

  const rect = getContentRect();
  const cursorScreenX = rect.x + (virtualCursor.nx / 65535) * rect.width;
  const cursorScreenY = rect.y + (virtualCursor.ny / 65535) * rect.height;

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
          <Text style={styles.placeholderTitle}>Waiting for remote screen stream...</Text>
          <Text style={styles.placeholderSub}>
            Make sure the host is connected and sharing the screen.
          </Text>
        </View>
      )}

      {/* Direct touch indicator */}
      {controlMode === 'direct' && directTouchPos && controlEnabled && (
        <View
          style={[
            styles.touchDot,
            { left: directTouchPos.x - 14, top: directTouchPos.y - 14 },
          ]}
        />
      )}

      {/* Trackpad virtual cursor pointer */}
      {controlMode === 'trackpad' && controlEnabled && viewWidth > 0 && (
        <View
          pointerEvents="none"
          style={[
            styles.cursorContainer,
            {
              left: Math.max(0, Math.min(viewWidth - 16, cursorScreenX - 4)),
              top: Math.max(0, Math.min(viewHeight - 16, cursorScreenY - 4)),
            },
          ]}
        >
          <View style={styles.cursorArrow} />
          <View style={styles.cursorDot} />
        </View>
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
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0, 173, 181, 0.45)',
    borderWidth: 2,
    borderColor: colors.primary,
    pointerEvents: 'none',
  },
  cursorContainer: {
    position: 'absolute',
    width: 20,
    height: 20,
    zIndex: 999,
  },
  cursorArrow: {
    width: 0,
    height: 0,
    backgroundColor: 'transparent',
    borderStyle: 'solid',
    borderLeftWidth: 7,
    borderRightWidth: 7,
    borderBottomWidth: 14,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: '#FFFFFF',
    transform: [{ rotate: '-40deg' }],
    shadowColor: '#000',
    shadowOffset: { width: 1, height: 1 },
    shadowOpacity: 0.9,
    shadowRadius: 2,
    elevation: 4,
  },
  cursorDot: {
    position: 'absolute',
    top: 2,
    left: 2,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
});
