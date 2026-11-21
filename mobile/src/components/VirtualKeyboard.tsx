import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { colors, borderRadius, spacing, typography } from '../theme';
import { WindowsVK, ControlProtocol } from '../services/protocol/ControlProtocol';

interface VirtualKeyboardProps {
  onSendKey: (down: boolean, vk: number, extended?: boolean) => void;
  onSendText?: (text: string) => void;
  onClose: () => void;
}

export const VirtualKeyboard: React.FC<VirtualKeyboardProps> = ({
  onSendKey,
  onSendText,
  onClose,
}) => {
  const [ctrlActive, setCtrlActive] = useState(false);
  const [altActive, setAltActive] = useState(false);
  const [shiftActive, setShiftActive] = useState(false);
  const [inputText, setInputText] = useState('');

  const sendTapKey = (vk: number, extended = false) => {
    // If modifiers are active, keep them down or send with them
    if (ctrlActive) onSendKey(true, WindowsVK.CONTROL);
    if (altActive) onSendKey(true, WindowsVK.ALT);
    if (shiftActive) onSendKey(true, WindowsVK.SHIFT);

    onSendKey(true, vk, extended);
    setTimeout(() => {
      onSendKey(false, vk, extended);
      if (ctrlActive) onSendKey(false, WindowsVK.CONTROL);
      if (altActive) onSendKey(false, WindowsVK.ALT);
      if (shiftActive) onSendKey(false, WindowsVK.SHIFT);
    }, 50);
  };

  const handleTextSubmit = () => {
    if (!inputText) return;
    if (onSendText) {
      onSendText(inputText);
    } else {
      // Send each character as VK code
      for (let i = 0; i < inputText.length; i++) {
        const char = inputText[i].toUpperCase();
        const code = char.charCodeAt(0);
        sendTapKey(code);
      }
    }
    setInputText('');
  };

  const toggleModifier = (mod: 'ctrl' | 'alt' | 'shift') => {
    if (mod === 'ctrl') {
      const next = !ctrlActive;
      setCtrlActive(next);
      onSendKey(next, WindowsVK.CONTROL);
    } else if (mod === 'alt') {
      const next = !altActive;
      setAltActive(next);
      onSendKey(next, WindowsVK.ALT);
    } else if (mod === 'shift') {
      const next = !shiftActive;
      setShiftActive(next);
      onSendKey(next, WindowsVK.SHIFT);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.topBar}>
        <Text style={styles.headerTitle}>Remote Windows Keyboard</Text>
        <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
          <Text style={styles.closeText}>✕</Text>
        </TouchableOpacity>
      </View>

      {/* Direct text input field */}
      <View style={styles.inputRow}>
        <TextInput
          style={styles.textInput}
          placeholder="Type here to send keystrokes to PC..."
          placeholderTextColor={colors.textMuted}
          value={inputText}
          onChangeText={setInputText}
          onSubmitEditing={handleTextSubmit}
          returnKeyType="send"
        />
        <TouchableOpacity style={styles.sendBtn} onPress={handleTextSubmit}>
          <Text style={styles.sendBtnText}>Send</Text>
        </TouchableOpacity>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.keyRow}>
        {/* Modifier keys */}
        <TouchableOpacity
          style={[styles.key, ctrlActive && styles.keyActive]}
          onPress={() => toggleModifier('ctrl')}
        >
          <Text style={[styles.keyText, ctrlActive && styles.keyTextActive]}>Ctrl</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.key, altActive && styles.keyActive]}
          onPress={() => toggleModifier('alt')}
        >
          <Text style={[styles.keyText, altActive && styles.keyTextActive]}>Alt</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.key, shiftActive && styles.keyActive]}
          onPress={() => toggleModifier('shift')}
        >
          <Text style={[styles.keyText, shiftActive && styles.keyTextActive]}>Shift</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.key}
          onPress={() => sendTapKey(WindowsVK.LWIN, true)}
        >
          <Text style={styles.keyText}>Win</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.key}
          onPress={() => sendTapKey(WindowsVK.ESCAPE)}
        >
          <Text style={styles.keyText}>Esc</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.key}
          onPress={() => sendTapKey(WindowsVK.TAB)}
        >
          <Text style={styles.keyText}>Tab</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.key}
          onPress={() => sendTapKey(WindowsVK.ENTER)}
        >
          <Text style={styles.keyText}>Enter</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.key}
          onPress={() => sendTapKey(WindowsVK.BACKSPACE)}
        >
          <Text style={styles.keyText}>⌫</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.key}
          onPress={() => sendTapKey(WindowsVK.SPACE)}
        >
          <Text style={styles.keyText}>Space</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Common Shortcuts */}
      <View style={styles.shortcutRow}>
        <TouchableOpacity
          style={styles.shortcutBtn}
          onPress={() => {
            onSendKey(true, WindowsVK.CONTROL);
            onSendKey(true, WindowsVK.C);
            setTimeout(() => {
              onSendKey(false, WindowsVK.C);
              onSendKey(false, WindowsVK.CONTROL);
            }, 50);
          }}
        >
          <Text style={styles.shortcutText}>Copy (Ctrl+C)</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.shortcutBtn}
          onPress={() => {
            onSendKey(true, WindowsVK.CONTROL);
            onSendKey(true, WindowsVK.V);
            setTimeout(() => {
              onSendKey(false, WindowsVK.V);
              onSendKey(false, WindowsVK.CONTROL);
            }, 50);
          }}
        >
          <Text style={styles.shortcutText}>Paste (Ctrl+V)</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.shortcutBtn}
          onPress={() => {
            onSendKey(true, WindowsVK.ALT);
            onSendKey(true, WindowsVK.TAB);
            setTimeout(() => {
              onSendKey(false, WindowsVK.TAB);
              onSendKey(false, WindowsVK.ALT);
            }, 50);
          }}
        >
          <Text style={styles.shortcutText}>Alt+Tab</Text>
        </TouchableOpacity>

        {/* Arrow keys */}
        <View style={styles.arrowGroup}>
          <TouchableOpacity style={styles.arrowKey} onPress={() => sendTapKey(WindowsVK.LEFT, true)}>
            <Text style={styles.keyText}>◀</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.arrowKey} onPress={() => sendTapKey(WindowsVK.UP, true)}>
            <Text style={styles.keyText}>▲</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.arrowKey} onPress={() => sendTapKey(WindowsVK.DOWN, true)}>
            <Text style={styles.keyText}>▼</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.arrowKey} onPress={() => sendTapKey(WindowsVK.RIGHT, true)}>
            <Text style={styles.keyText}>▶</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.backgroundElevated,
    borderTopWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTitle: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  closeBtn: {
    padding: spacing.xs,
  },
  closeText: {
    color: colors.textMuted,
    fontSize: typography.fontSizes.md,
  },
  inputRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  textInput: {
    flex: 1,
    height: 40,
    backgroundColor: colors.backgroundInput,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    color: colors.text,
    fontSize: typography.fontSizes.sm,
  },
  sendBtn: {
    backgroundColor: colors.primary,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendBtnText: {
    color: colors.primaryText,
    fontWeight: typography.fontWeights.semibold,
    fontSize: typography.fontSizes.sm,
  },
  keyRow: {
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  key: {
    backgroundColor: colors.backgroundCard,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    minWidth: 44,
    alignItems: 'center',
  },
  keyActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  keyText: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  keyTextActive: {
    color: colors.primaryText,
    fontWeight: typography.fontWeights.bold,
  },
  shortcutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  shortcutBtn: {
    backgroundColor: colors.backgroundCard,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  shortcutText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
  },
  arrowGroup: {
    flexDirection: 'row',
    marginLeft: 'auto',
    gap: 4,
  },
  arrowKey: {
    backgroundColor: colors.backgroundCard,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
