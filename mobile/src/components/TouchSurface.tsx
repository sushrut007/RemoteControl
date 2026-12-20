import React, { useRef, useState, useEffect } from 'react';
import {
  View,
  PanResponder,
  StyleSheet,
  LayoutChangeEvent,
  Text,
  Animated,
} from 'react-native';
import { colors, typography } from '../theme';
import { ControlProtocol, MouseButton } from '../services/protocol/ControlProtocol';
import {
  computeContainRect,
  mapPointToNormalized,
  mapNormalizedToPoint,
  ContentRect,
} from '../utils/touchMapping';
import { SmoothFrameImage } from './SmoothFrameImage';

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

const RemoteScreen = React.memo<{ previewUri: string | null }>(
  ({ previewUri }) => {
    if (!previewUri) {
      return (
        <View style={styles.placeholder} pointerEvents="none">
          <Text style={styles.placeholderTitle}>Waiting for remote screen stream...</Text>
          <Text style={styles.placeholderSub}>
            Make sure the host is connected and sharing the screen.
          </Text>
        </View>
      );
    }
    return (
      <View style={styles.imageWrapper} pointerEvents="none">
        <SmoothFrameImage uri={previewUri} style={styles.image} />
      </View>
    );
  },
  (prev, next) => prev.previewUri === next.previewUri
);

export const TouchSurface: React.FC<TouchSurfaceProps> = ({
  previewUri,
  streamWidth,
  streamHeight,
  controlEnabled,
  controlMode = 'direct',
  sensitivity = 1.35,
  onSendControlPayload,
  onCursorChange,
}) => {
  const [layoutDims, setLayoutDims] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const containerRef = useRef<React.ComponentRef<typeof View> | null>(null);

  // Refs synced on every render so PanResponder never suffers from stale closures
  const layoutDimsRef = useRef(layoutDims);
  layoutDimsRef.current = layoutDims;

  const streamWidthRef = useRef(streamWidth);
  streamWidthRef.current = streamWidth;

  const streamHeightRef = useRef(streamHeight);
  streamHeightRef.current = streamHeight;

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

  const winOffsetRef = useRef<{ x: number; y: number } | null>(null);

  // Virtual cursor state
  const cursorPosRef = useRef<{ nx: number; ny: number }>({ nx: 32768, ny: 32768 });
  const cursorAnim = useRef(new Animated.ValueXY({ x: 200, y: 300 })).current;

  // Direct touch feedback indicator
  const directTouchAnim = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const directTouchOpacity = useRef(new Animated.Value(0)).current;

  const prevTouchRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const touchStartPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const touchStartNorm = useRef<{ nx: number; ny: number }>({ nx: 32768, ny: 32768 });
  const touchStartTime = useRef<number>(0);
  const lastTapTime = useRef<number>(0);
  const touchCountRef = useRef<number>(1);
  const lastMoveSentTime = useRef<number>(0);
  const directDraggingRef = useRef<boolean>(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFiredRef = useRef<boolean>(false);

  const getContentRect = (): ContentRect => {
    return computeContainRect(
      layoutDimsRef.current.width,
      layoutDimsRef.current.height,
      streamWidthRef.current,
      streamHeightRef.current
    );
  };

  const refreshWindowOffset = () => {
    const node = containerRef.current as any;
    if (node && typeof node.measureInWindow === 'function') {
      node.measureInWindow((wx: number, wy: number) => {
        if (Number.isFinite(wx) && Number.isFinite(wy)) {
          winOffsetRef.current = { x: wx, y: wy };
        }
      });
    }
  };

  const getLocalCoords = (nativeEvent: any): { x: number; y: number } => {
    const offset = winOffsetRef.current;
    if (
      offset &&
      typeof nativeEvent.pageX === 'number' &&
      typeof nativeEvent.pageY === 'number' &&
      Number.isFinite(nativeEvent.pageX) &&
      Number.isFinite(nativeEvent.pageY)
    ) {
      return {
        x: nativeEvent.pageX - offset.x,
        y: nativeEvent.pageY - offset.y,
      };
    }
    return {
      x: typeof nativeEvent.locationX === 'number' ? nativeEvent.locationX : 0,
      y: typeof nativeEvent.locationY === 'number' ? nativeEvent.locationY : 0,
    };
  };

  const mapTouchToNormalized = (touchX: number, touchY: number) => {
    return mapPointToNormalized(touchX, touchY, getContentRect());
  };

  const updateScreenCursor = (nx: number, ny: number) => {
    const dims = layoutDimsRef.current;
    if (dims.width <= 0 || dims.height <= 0) return;
    const pt = mapNormalizedToPoint(nx, ny, getContentRect());
    cursorAnim.setValue({
      x: Math.max(0, Math.min(dims.width - 16, pt.x - 4)),
      y: Math.max(0, Math.min(dims.height - 16, pt.y - 4)),
    });
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (layoutDims.width > 0 && layoutDims.height > 0) {
      updateScreenCursor(cursorPosRef.current.nx, cursorPosRef.current.ny);
      refreshWindowOffset();
    }
  }, [layoutDims.width, layoutDims.height, streamWidth, streamHeight]);

  useEffect(() => {
    return () => clearLongPressTimer();
  }, []);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,

      onPanResponderGrant: (evt) => {
        refreshWindowOffset();
        if (!controlEnabledRef.current) return;

        clearLongPressTimer();
        longPressFiredRef.current = false;
        directDraggingRef.current = false;

        const touches = evt.nativeEvent.touches || [];
        touchCountRef.current = touches.length || 1;
        const { x, y } = getLocalCoords(evt.nativeEvent);
        touchStartTime.current = Date.now();
        touchStartPos.current = { x, y };
        prevTouchRef.current = { x, y };

        if (controlModeRef.current === 'direct') {
          const { nx, ny } = mapTouchToNormalized(x, y);
          touchStartNorm.current = { nx, ny };
          cursorPosRef.current = { nx, ny };
          directTouchAnim.setValue({ x: x - 14, y: y - 14 });
          directTouchOpacity.setValue(1);
          onSendControlPayloadRef.current(ControlProtocol.packMouseMove(nx, ny));
          onCursorChangeRef.current?.(nx, ny);

          if (touchCountRef.current === 1) {
            longPressTimerRef.current = setTimeout(() => {
              if (!controlEnabledRef.current || directDraggingRef.current || touchCountRef.current > 1) return;
              longPressFiredRef.current = true;
              const target = touchStartNorm.current;
              onSendControlPayloadRef.current(ControlProtocol.packMouseMove(target.nx, target.ny));
              onSendControlPayloadRef.current(
                ControlProtocol.packMouseButton(MouseButton.RIGHT, true, target.nx, target.ny)
              );
              setTimeout(() => {
                onSendControlPayloadRef.current(
                  ControlProtocol.packMouseButton(MouseButton.RIGHT, false, target.nx, target.ny)
                );
              }, 35);
            }, 550);
          }
        }
      },

      onPanResponderMove: (evt) => {
        if (!controlEnabledRef.current) return;
        const touches = evt.nativeEvent.touches || [];
        touchCountRef.current = Math.max(touchCountRef.current, touches.length || 1);
        const { x, y } = getLocalCoords(evt.nativeEvent);

        if (touches.length >= 2) {
          clearLongPressTimer();
          const dy = y - prevTouchRef.current.y;
          prevTouchRef.current = { x, y };
          const scrollDelta = Math.round(-dy * 8);
          if (Math.abs(scrollDelta) > 2) {
            const { nx, ny } = cursorPosRef.current;
            onSendControlPayloadRef.current(ControlProtocol.packMouseWheel(scrollDelta, nx, ny));
          }
          return;
        }

        if (controlModeRef.current === 'trackpad') {
          const dx = x - prevTouchRef.current.x;
          const dy = y - prevTouchRef.current.y;
          prevTouchRef.current = { x, y };

          const rect = getContentRect();
          const sens = sensitivityRef.current;
          const factorX = (65535 / Math.max(1, rect.width || layoutDimsRef.current.width || 400)) * sens;
          const factorY = (65535 / Math.max(1, rect.height || layoutDimsRef.current.height || 600)) * sens;

          const prev = cursorPosRef.current;
          const nx = Math.max(0, Math.min(65535, Math.round(prev.nx + dx * factorX)));
          const ny = Math.max(0, Math.min(65535, Math.round(prev.ny + dy * factorY)));
          cursorPosRef.current = { nx, ny };

          updateScreenCursor(nx, ny);

          const now = Date.now();
          if (now - lastMoveSentTime.current > 25) {
            lastMoveSentTime.current = now;
            onSendControlPayloadRef.current(ControlProtocol.packMouseMove(nx, ny));
            onCursorChangeRef.current?.(nx, ny);
          }
        } else {
          // Direct Touch mode: initiate left-button drag once finger moves beyond slop
          const moveDist = Math.hypot(x - touchStartPos.current.x, y - touchStartPos.current.y);
          const { nx, ny } = mapTouchToNormalized(x, y);
          directTouchAnim.setValue({ x: x - 14, y: y - 14 });
          prevTouchRef.current = { x, y };

          if (!longPressFiredRef.current && moveDist >= 10 && !directDraggingRef.current) {
            clearLongPressTimer();
            directDraggingRef.current = true;
            const start = touchStartNorm.current;
            onSendControlPayloadRef.current(ControlProtocol.packMouseMove(start.nx, start.ny));
            onSendControlPayloadRef.current(
              ControlProtocol.packMouseButton(MouseButton.LEFT, true, start.nx, start.ny)
            );
          }

          cursorPosRef.current = { nx, ny };
          const now = Date.now();
          if (directDraggingRef.current && now - lastMoveSentTime.current > 25) {
            lastMoveSentTime.current = now;
            onSendControlPayloadRef.current(ControlProtocol.packMouseMove(nx, ny));
            onCursorChangeRef.current?.(nx, ny);
          }
        }
      },

      onPanResponderRelease: (evt) => {
        clearLongPressTimer();
        directTouchOpacity.setValue(0);
        if (!controlEnabledRef.current) return;

        const { x, y } = getLocalCoords(evt.nativeEvent);
        const duration = Date.now() - touchStartTime.current;
        const moveDist = Math.hypot(x - touchStartPos.current.x, y - touchStartPos.current.y);
        const touchesCount = touchCountRef.current;

        const now = Date.now();
        const isDoubleTap = now - lastTapTime.current < 280;
        lastTapTime.current = now;

        if (controlModeRef.current === 'trackpad') {
          const { nx, ny } = cursorPosRef.current;
          onSendControlPayloadRef.current(ControlProtocol.packMouseMove(nx, ny));
          onCursorChangeRef.current?.(nx, ny);

          if (duration < 280 && moveDist < 12) {
            if (touchesCount >= 2) {
              onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.RIGHT, true, nx, ny));
              setTimeout(() => {
                onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.RIGHT, false, nx, ny));
              }, 35);
            } else {
              onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.LEFT, true, nx, ny));
              setTimeout(() => {
                onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.LEFT, false, nx, ny));
                if (isDoubleTap) {
                  setTimeout(() => {
                    onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.LEFT, true, nx, ny));
                    onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.LEFT, false, nx, ny));
                  }, 35);
                }
              }, 25);
            }
          }
        } else {
          // Direct Touch release
          if (longPressFiredRef.current || touchesCount >= 2) {
            directDraggingRef.current = false;
            return;
          }

          if (directDraggingRef.current) {
            directDraggingRef.current = false;
            const { nx, ny } = mapTouchToNormalized(x, y);
            cursorPosRef.current = { nx, ny };
            onCursorChangeRef.current?.(nx, ny);
            onSendControlPayloadRef.current(ControlProtocol.packMouseMove(nx, ny));
            onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.LEFT, false, nx, ny));
            return;
          }

          // Use exact touch-down coordinate if user tapped without dragging so finger lift jitter cannot shift target
          const target = moveDist < 12 ? touchStartNorm.current : mapTouchToNormalized(x, y);
          cursorPosRef.current = target;
          onCursorChangeRef.current?.(target.nx, target.ny);

          onSendControlPayloadRef.current(ControlProtocol.packMouseMove(target.nx, target.ny));
          onSendControlPayloadRef.current(
            ControlProtocol.packMouseButton(MouseButton.LEFT, true, target.nx, target.ny)
          );
          setTimeout(() => {
            onSendControlPayloadRef.current(
              ControlProtocol.packMouseButton(MouseButton.LEFT, false, target.nx, target.ny)
            );
            if (isDoubleTap) {
              setTimeout(() => {
                onSendControlPayloadRef.current(
                  ControlProtocol.packMouseButton(MouseButton.LEFT, true, target.nx, target.ny)
                );
                onSendControlPayloadRef.current(
                  ControlProtocol.packMouseButton(MouseButton.LEFT, false, target.nx, target.ny)
                );
              }, 35);
            }
          }, 25);
        }
      },

      onPanResponderTerminate: () => {
        clearLongPressTimer();
        directTouchOpacity.setValue(0);
        if (directDraggingRef.current) {
          directDraggingRef.current = false;
          const { nx, ny } = cursorPosRef.current;
          onSendControlPayloadRef.current(ControlProtocol.packMouseButton(MouseButton.LEFT, false, nx, ny));
        }
      },
    })
  ).current;

  const handleLayout = (e: LayoutChangeEvent) => {
    setLayoutDims({
      width: e.nativeEvent.layout.width,
      height: e.nativeEvent.layout.height,
    });
    refreshWindowOffset();
  };

  return (
    <View
      ref={containerRef}
      style={styles.container}
      onLayout={handleLayout}
      {...panResponder.panHandlers}
    >
      <RemoteScreen previewUri={previewUri} />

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
  imageWrapper: {
    width: '100%',
    height: '100%',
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
