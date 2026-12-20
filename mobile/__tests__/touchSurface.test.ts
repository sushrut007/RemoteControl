import React, { act } from 'react';
import { PanResponder } from 'react-native';
import { createRoot, Root } from 'test-renderer';
import { TouchSurface } from '../src/components/TouchSurface';
import { ControlProtocol, ControlType, MouseButton } from '../src/services/protocol/ControlProtocol';

describe('TouchSurface component regression tests', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  test('uses latest layout and stream dimensions in direct touch mode (no stale closure)', () => {
    jest.useFakeTimers();
    let capturedCallbacks: any = null;
    const origCreate = PanResponder.create;
    jest.spyOn(PanResponder, 'create').mockImplementation((config) => {
      capturedCallbacks = config;
      return origCreate(config);
    });

    const sentPayloads: Uint8Array[] = [];
    let root!: Root;

    act(() => {
      root = createRoot();
      root.render(
        React.createElement(TouchSurface, {
          previewUri: 'data:image/jpeg;base64,AA==',
          streamWidth: 1280,
          streamHeight: 720,
          controlEnabled: true,
          controlMode: 'direct',
          onSendControlPayload: (bytes) => sentPayloads.push(bytes),
        })
      );
    });

    const rootViews = root.container.queryAll((inst) => typeof inst.props.onLayout === 'function');
    expect(rootViews.length).toBeGreaterThan(0);

    // Update layout AFTER initial mount (800x600) and stream size (1920x1080 -> rect y=75..525, h=450)
    act(() => {
      rootViews[0].props.onLayout({
        nativeEvent: { layout: { x: 0, y: 0, width: 800, height: 600 } },
      });
      root.render(
        React.createElement(TouchSurface, {
          previewUri: 'data:image/jpeg;base64,AA==',
          streamWidth: 1920,
          streamHeight: 1080,
          controlEnabled: true,
          controlMode: 'direct',
          onSendControlPayload: (bytes) => sentPayloads.push(bytes),
        })
      );
    });

    // Tap at (200, 187.5) -> x = 200/800 = 0.25 (16384), y = (187.5-75)/450 = 0.25 (16384)
    act(() => {
      capturedCallbacks.onPanResponderGrant({
        nativeEvent: { locationX: 200, locationY: 187.5, touches: [{}] },
      });
    });

    act(() => {
      capturedCallbacks.onPanResponderRelease({
        nativeEvent: { locationX: 200, locationY: 187.5, touches: [] },
      });
      jest.runAllTimers();
    });

    const decoded = sentPayloads.map((p) => ControlProtocol.unpackControlMessage(p)!);
    const downBtn = decoded.find((m) => m.type === ControlType.MOUSE_BUTTON && m.down === true);
    const upBtn = decoded.find((m) => m.type === ControlType.MOUSE_BUTTON && m.down === false);

    expect(downBtn).toBeDefined();
    expect(downBtn?.button).toBe(MouseButton.LEFT);
    expect(downBtn?.nx).toBe(16384);
    expect(downBtn?.ny).toBe(16384);

    expect(upBtn).toBeDefined();
    expect(upBtn?.nx).toBe(16384);
    expect(upBtn?.ny).toBe(16384);

    act(() => {
      root.unmount();
    });
  });

  test('sends drag press -> move -> release in direct touch mode', () => {
    let capturedCallbacks: any = null;
    const origCreate = PanResponder.create;
    jest.spyOn(PanResponder, 'create').mockImplementation((config) => {
      capturedCallbacks = config;
      return origCreate(config);
    });

    const sentPayloads: Uint8Array[] = [];
    let root!: Root;

    act(() => {
      root = createRoot();
      root.render(
        React.createElement(TouchSurface, {
          previewUri: 'data:image/jpeg;base64,AA==',
          streamWidth: 800,
          streamHeight: 400,
          controlEnabled: true,
          controlMode: 'direct',
          onSendControlPayload: (bytes) => sentPayloads.push(bytes),
        })
      );
    });

    const rootViews = root.container.queryAll((inst) => typeof inst.props.onLayout === 'function');
    act(() => {
      rootViews[0].props.onLayout({
        nativeEvent: { layout: { x: 0, y: 0, width: 800, height: 400 } },
      });
    });

    act(() => {
      capturedCallbacks.onPanResponderGrant({
        nativeEvent: { locationX: 100, locationY: 100, touches: [{}] },
      });
      capturedCallbacks.onPanResponderMove({
        nativeEvent: { locationX: 400, locationY: 200, touches: [{}] },
      });
      capturedCallbacks.onPanResponderRelease({
        nativeEvent: { locationX: 400, locationY: 200, touches: [] },
      });
    });

    const decoded = sentPayloads.map((p) => ControlProtocol.unpackControlMessage(p)!);
    const downBtn = decoded.find((m) => m.type === ControlType.MOUSE_BUTTON && m.down === true);
    const upBtn = decoded.find((m) => m.type === ControlType.MOUSE_BUTTON && m.down === false);

    expect(downBtn?.nx).toBe(Math.round((100 / 800) * 65535));
    expect(downBtn?.ny).toBe(Math.round((100 / 400) * 65535));
    expect(upBtn?.nx).toBe(Math.round((400 / 800) * 65535));
    expect(upBtn?.ny).toBe(Math.round((200 / 400) * 65535));

    act(() => {
      root.unmount();
    });
  });

  test('sends two-finger wheel scroll events', () => {
    let capturedCallbacks: any = null;
    const origCreate = PanResponder.create;
    jest.spyOn(PanResponder, 'create').mockImplementation((config) => {
      capturedCallbacks = config;
      return origCreate(config);
    });

    const sentPayloads: Uint8Array[] = [];
    let root!: Root;

    act(() => {
      root = createRoot();
      root.render(
        React.createElement(TouchSurface, {
          previewUri: 'data:image/jpeg;base64,AA==',
          streamWidth: 800,
          streamHeight: 400,
          controlEnabled: true,
          controlMode: 'direct',
          onSendControlPayload: (bytes) => sentPayloads.push(bytes),
        })
      );
    });

    const rootViews = root.container.queryAll((inst) => typeof inst.props.onLayout === 'function');
    act(() => {
      rootViews[0].props.onLayout({
        nativeEvent: { layout: { x: 0, y: 0, width: 800, height: 400 } },
      });
    });

    act(() => {
      capturedCallbacks.onPanResponderGrant({
        nativeEvent: { locationX: 400, locationY: 200, touches: [{}, {}] },
      });
      capturedCallbacks.onPanResponderMove({
        nativeEvent: { locationX: 400, locationY: 160, touches: [{}, {}] },
      });
      capturedCallbacks.onPanResponderRelease({
        nativeEvent: { locationX: 400, locationY: 160, touches: [] },
      });
    });

    const decoded = sentPayloads.map((p) => ControlProtocol.unpackControlMessage(p)!);
    const wheel = decoded.find((m) => m.type === ControlType.MOUSE_WHEEL);
    expect(wheel).toBeDefined();
    expect(wheel?.delta).toBe(320); // -(160 - 200) * 8

    act(() => {
      root.unmount();
    });
  });
});
