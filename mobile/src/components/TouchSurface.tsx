import React, { useRef, useState, useEffect } from 'react';
import {
  View,
  Image,
  PanResponder,
  StyleSheet,
  LayoutChangeEvent,
  Text,
  Animated,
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

// Memoized screen image display to guarantee zero flickering during cursor moves
const RemoteScreen = React.memo<{ previewUri: string | null }>(
  ({ previewUri }) => {
    if (!previewUri) {
      return (
        <View style={styles.placeholder}>
          <Text style={styles.placeholderTitle}>Waiting for remote screen stream...</Text>
          <Text style={styles.placeholderSub}>
            Make sure the host is connected and sharing the screen.
          </Text>
        </View>
      );
    }
    return (
      <Image
        source={{ uri: previewUri }}
        style={styles.image}
        resizeMode="contain"
      />
    );
  },
  (prev, next) => prev.previewUri === next.previewUri
);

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
  const [layoutDims, setLayoutDims] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  // Refs for props to guarantee PanResponder callbacks always see the freshest values (fixes stale closure bugs)
  const controlEnabledRef = useRef(controlEnabled);
  controlEnabledRef.current = controlEnabled;

  const controlModeRef = useRef(controlMode);
  controlModeRef.current = controlMode;

  const sensitivityRef = useRef(sensitivity);
  sensitivityRef.current = sensitivity;

  const onSendControlPayloadRef = useRef(onSendControlPayload);
  onSendControlPayloadRef.current = onSendControlPayload;

  const onCursorChangeRef = useRef(onCursorChange);
  onCursorChangeRef.current = onCursorChange;

  // Virtual cursor state stored in ref to prevent re-rendering the Image component on every touch move
  const cursorPosRef = useRef<{ nx: number; ny: number }>({ nx: 32768, ny: 32768 });
  const cursorAnim = useRef(new Animated.ValueXY({ x: 200, y: 300 })).current;

  // Direct touch pointer animation values
  const directTouchAnim = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const directTouchOpacity = useRef(new Animated.Value(0)).current;

  const prevTouchRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const touchStartPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const touchStartTime = useRef<number>(0);
  const lastTapTime = useRef<number>(0);
  const touchCountRef = useRef<number>(1);
  const lastMoveSentTime = useRef<number>(0);

  // Computes the actual content rectangle with AspectRatio: Fit
  const getContentRect = () => {
    const { width: viewWidth, height: viewHeight } = layoutDims;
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

  const updateScreenCursor = (nx: number, ny: number) => {
    const rect = getContentRect();
    const screenX = rect.x + (nx / 65535) * rect.width;
    const screenY = rect.y + (ny / 65535) * rect.height;
    cursorAnim.setValue({
      x: Math.max(0, Math.min(layoutDims.width - 16, screenX - 4)),
      y: Math.max(0, Math.min(layoutDims.height - 16, screenY - 4)),
    });
  };

  useEffect(() => {
    if (layoutDims.width > 0 && layoutDims.height > 0) {
      updateScreenCursor(cursorPosRef.current.nx, cursorPosRef.current.ny);
    }
  }, [layoutDims.width, layoutDims.height]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,

      onPanResponderGrant: (evt) => {
        if (!controlEnabledRef.current) return;
        const touches = evt.nativeEvent.touches || [];
        touchCountRef.current = touches.length;
        const { locationX, locationY } = evt.nativeEvent;
        touchStartTime.current = Date.now();
        touchStartPos.current = { x: locationX, y: locationY };
        prevTouchRef.current = { x: locationX, y: locationY };

        if (controlModeRef.current === 'direct') {
          const { nx, ny } = mapTouchToNormalized(locationX, locationY);
          cursorPosRef.current = { nx, ny };
          directTouchAnim.setValue({ x: locationX - 14, y: locationY - 14 });
          directTouchOpacity.setValue(1);
          onSendControlPayloadRef.current(ControlProtocol.packMouseMove(nx, ny));
          onCursorChangeRef.current?.(nx, ny);
        }
      },

      onPanResponderMove: (evt) => {
        if (!controlEnabledRef.current) return;
        const touches = evt.nativeEvent.touches || [];
        touchCountRef.current = Math.max(touchCountRef.current, touches.length);
        const { locationX, locationY } = evt.nativeEvent;

        if (controlModeRef.current === 'trackpad') {
          const dx = locationX - prevTouchRef.current.x;
          const dy = locationY - prevTouchRef.current.y;
          prevTouchRef.current = { x: locationX, y: locationY };

          if (touches.length >= 2) {
            // Two-finger scroll
            const scrollDelta = Math.round(-dy * 8);
            if (Math.abs(scrollDelta) > 2) {
              const { nx, ny } = cursorPosRef.current;
              onSendControlPayloadRef.current(ControlProtocol.packMouseWheel(scrollDelta, nx, ny));
            }
          } else {
            // Single finger relative cursor movement
            const rect = getContentRect();
            const sens = sensitivityRef.current;
            const factorX = (65535 / (rect.width || 400)) * sens;
            const factorY = (65535 / (rect.height || 600)) * sens;

            const prev = cursorPosRef.current;
            const nx = Math.max(0, Math.min(65535, Math.round(prev.nx + dx * factorX)));
            const ny = Math.max(0, Math.min(65535, Math.round(prev.ny + dy * factorY)));
            cursorPosRef.current = { nx, ny };

            updateScreenCursor(nx, ny);

            // Throttle network packet to ~30ms to avoid flooding peer and capture loops
            const now = Date.now();
            if (now - lastMoveSentTime.current > 30) {
              lastMoveSentTime.current = now;
              onSendControlPayloadRef.current(ControlProtocol.packMouseMove(nx, ny));
              onCursorChangeRef.current?.(nx, ny);
            }
          }
        } else {
          // Direct touch mode
          const { nx, ny } = mapTouchToNormalized(locationX, locationY);
          cursorPosRef.current = { nx, ny };
          directTouchAnim.setValue({ x: locationX - 14, y: locationY - 14 });
          const now = Date.now();
          if (now - lastMoveSentTime.current > 30) {
            lastMoveSentTime.current = now;
            onSendControlPayloadRef.current(ControlProtocol.packMouseMove(nx, ny));
            onCursorChangeRef.current?.(nx, ny);
          }
        }
      },

      onPanResponderRelease: (evt) => {
        if (!controlEnabledRef.current) return;
        const { locationX, locationY } = evt.nativeEvent;
        const duration = Date.now() - touchStartTime.current;
        const moveDist = Math.hypot(
          locationX - touchStartPos.current.x,
          locationY - touchStartPos.current.y
        );
        const touchesCount = touchCountRef.current;
        directTouchOpacity.setValue(0);

        const now = Date.now();
        const isDoubleTap = now - lastTapTime.current < 280;
        lastTapTime.current = now;

        if (controlModeRef.current === 'trackpad') {
          const { nx, ny } = cursorPosRef.current;
          // Send final mouse position
          onSendControlPayloadRef.current(ControlProtocol.packMouseMove(nx, ny));
          onCursorChangeRef.current?.(nx, ny);

          if (duration < 280 && moveDist < 12) {
            if (touchesCount >= 2) {
              // Two-finger tap -> Right Click
              onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.RIGHT, true, nx, ny));
              setTimeout(() => {
                onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.RIGHT, false, nx, ny));
              }, 40);
            } else {
              // Single tap -> Left Click
              onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.LEFT, true, nx, ny));
              setTimeout(() => {
                onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.LEFT, false, nx, ny));
                if (isDoubleTap) {
                  setTimeout(() => {
                    onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.LEFT, true, nx, ny));
                    onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.LEFT, false, nx, ny));
                  }, 40);
                }
              }, 30);
            }
          }
        } else {
          // Direct Touch mode
          const { nx, ny } = mapTouchToNormalized(locationX, locationY);
          cursorPosRef.current = { nx, ny };
          onCursorChangeRef.current?.(nx, ny);

          if (duration < 280) {
            onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.LEFT, true, nx, ny));
            setTimeout(() => {
              onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.LEFT, false, nx, ny));
              if (isDoubleTap) {
                setTimeout(() => {
                  onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.LEFT, true, nx, ny));
                  onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.LEFT, false, nx, ny));
                }, 40);
              }
            }, 30);
          } else if (duration > 550 && moveDist < 10) {
            // Long press -> Right Click
            onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.RIGHT, true, nx, ny));
            setTimeout(() => {
              onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.RIGHT, false, nx, ny));
            }, 40);
          }
        }
      },
    })
  ).current;

  const handleLayout = (e: LayoutChangeEvent) => {
    setLayoutDims({
      width: e.nativeEvent.layout.width,
      height: e.nativeEvent.layout.height,
    });
  };

  return (
    <View style={styles.container} onLayout={handleLayout} {...panResponder.panHandlers}>
      {/* Remote screen image */}
      <RemoteScreen previewUri={previewUri} />

      {/* Direct touch indicator */}
      {controlMode === 'direct' && controlEnabled && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.touchDot,
            {
              opacity: directTouchOpacity,
              transform: directTouchAnim.getTranslateTransform(),
            },
          ]}
        />
      )}

      {/* Trackpad virtual cursor pointer */}
      {controlMode === 'trackpad' && controlEnabled && layoutDims.width > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.cursorContainer,
            {
              transform: cursorAnim.getTranslateTransform(),
            },
          ]}
        >
          <View style={styles.cursorArrow} />
          <View style={styles.cursorDot} />
        </Animated.View>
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
    left: 0,
    top: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0, 173, 181, 0.45)',
    borderWidth: 2,
    borderColor: colors.primary,
  },
  cursorContainer: {
    position: 'absolute',
    left: 0,
    top: 0,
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
