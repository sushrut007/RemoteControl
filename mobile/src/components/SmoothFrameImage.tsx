import React, { useEffect, useRef, useState } from 'react';
import { View, Image, StyleSheet, StyleProp, ImageStyle } from 'react-native';

interface SmoothFrameImageProps {
  uri: string | null;
  style?: StyleProp<ImageStyle>;
}

/**
 * Double-buffered Image renderer for streaming DPJ1 base64 JPEG frames.
 * Eliminates Android Image flicker by keeping the previous decoded frame
 * visible on top while the next frame decodes off-screen with fadeDuration={0}.
 */
export const SmoothFrameImage: React.FC<SmoothFrameImageProps> = ({ uri, style }) => {
  const [slotAUri, setSlotAUri] = useState<string | null>(uri);
  const [slotBUri, setSlotBUri] = useState<string | null>(null);
  const [frontSlot, setFrontSlot] = useState<'A' | 'B'>('A');
  const frontSlotRef = useRef<'A' | 'B'>('A');
  const latestUriRef = useRef<string | null>(uri);

  useEffect(() => {
    latestUriRef.current = uri;
    if (!uri) {
      setSlotAUri(null);
      setSlotBUri(null);
      return;
    }
    if (frontSlotRef.current === 'A') {
      setSlotBUri(uri);
    } else {
      setSlotAUri(uri);
    }
  }, [uri]);

  const handleLoadA = () => {
    if (slotAUri && slotAUri === latestUriRef.current) {
      frontSlotRef.current = 'A';
      setFrontSlot('A');
    }
  };

  const handleLoadB = () => {
    if (slotBUri && slotBUri === latestUriRef.current) {
      frontSlotRef.current = 'B';
      setFrontSlot('B');
    }
  };

  return (
    <View style={[styles.root, style]} pointerEvents="none">
      {slotAUri ? (
        <Image
          source={{ uri: slotAUri }}
          style={[styles.layer, frontSlot === 'A' ? styles.front : styles.back]}
          resizeMode="contain"
          fadeDuration={0}
          onLoad={handleLoadA}
        />
      ) : null}
      {slotBUri ? (
        <Image
          source={{ uri: slotBUri }}
          style={[styles.layer, frontSlot === 'B' ? styles.front : styles.back]}
          resizeMode="contain"
          fadeDuration={0}
          onLoad={handleLoadB}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
  },
  front: {
    zIndex: 2,
    opacity: 1,
  },
  back: {
    zIndex: 1,
    opacity: 0.01,
  },
});
