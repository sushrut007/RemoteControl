const { withAndroidManifest, withDangerousMod, withStringsXml } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

// Safe accessibility config:
// - canPerformGestures="true": allows desktop mouse clicks/swipes
// - canRetrieveWindowContent="false": DOES NOT read private screen text/passwords (eliminates Play Protect warning)
// - accessibilityEventTypes="": DOES NOT monitor user keystrokes (eliminates keylogger warning)
const ACCESSIBILITY_SERVICE_XML = `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes=""
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagDefault"
    android:canPerformGestures="true"
    android:canRetrieveWindowContent="false"
    android:description="@string/accessibility_service_description"
    android:notificationTimeout="100" />
`;

const ACCESSIBILITY_KOTLIN_SERVICE = `package com.darpan.remote

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.view.accessibility.AccessibilityEvent
import android.util.Log

class DarpanAccessibilityService : AccessibilityService() {
    companion object {
        private const val TAG = "DarpanAccessibility"
        var instance: DarpanAccessibilityService? = null
            private set

        fun performClick(x: Float, y: Float, durationMs: Long = 50): Boolean {
            val svc = instance ?: return false
            val path = Path().apply { moveTo(x, y) }
            val stroke = GestureDescription.StrokeDescription(path, 0, durationMs)
            val gesture = GestureDescription.Builder().addStroke(stroke).build()
            return svc.dispatchGesture(gesture, null, null)
        }

        fun performSwipe(startX: Float, startY: Float, endX: Float, endY: Float, durationMs: Long = 300): Boolean {
            val svc = instance ?: return false
            val path = Path().apply {
                moveTo(startX, startY)
                lineTo(endX, endY)
            }
            val stroke = GestureDescription.StrokeDescription(path, 0, durationMs)
            val gesture = GestureDescription.Builder().addStroke(stroke).build()
            return svc.dispatchGesture(gesture, null, null)
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        Log.i(TAG, "DarpanAccessibilityService connected and ready for remote gestures")
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {}

    override fun onInterrupt() {
        Log.w(TAG, "DarpanAccessibilityService interrupted")
    }

    override fun onDestroy() {
        super.onDestroy()
        if (instance == this) {
            instance = null
        }
    }
}
`;

function withDarpanAccessibility(config) {
  // 1. Add string resource to strings.xml
  config = withStringsXml(config, (config) => {
    config.modResults = config.modResults || { resources: {} };
    config.modResults.resources = config.modResults.resources || {};
    const strings = config.modResults.resources.string || [];
    const exists = strings.some((s) => s.$ && s.$.name === 'accessibility_service_description');
    if (!exists) {
      strings.push({
        $: { name: 'accessibility_service_description' },
        _: 'Allows Darpan Desktop to remotely perform touch gestures.',
      });
    }
    config.modResults.resources.string = strings;
    return config;
  });

  // 2. Add Service entry to AndroidManifest.xml with android:exported="false"
  config = withAndroidManifest(config, (config) => {
    const mainApplication = config.modResults.manifest.application[0];

    if (!mainApplication.service) {
      mainApplication.service = [];
    }

    const hasService = mainApplication.service.some(
      (s) => s.$ && s.$['android:name'] === '.DarpanAccessibilityService'
    );

    if (!hasService) {
      mainApplication.service.push({
        $: {
          'android:name': '.DarpanAccessibilityService',
          'android:permission': 'android.permission.BIND_ACCESSIBILITY_SERVICE',
          'android:exported': 'false', // Crucial: must be false so only the OS can bind
        },
        'intent-filter': [
          {
            action: [
              {
                $: {
                  'android:name': 'android.accessibilityservice.AccessibilityService',
                },
              },
            ],
          },
        ],
        'meta-data': [
          {
            $: {
              'android:name': 'android.accessibilityservice',
              'android:resource': '@xml/accessibility_service_config',
            },
          },
        ],
      });
    }

    return config;
  });

  // 3. Write accessibility_service_config.xml and Kotlin class
  config = withDangerousMod(config, [
    'android',
    async (config) => {
      const resXmlDir = path.join(
        config.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
        'xml'
      );
      if (!fs.existsSync(resXmlDir)) {
        fs.mkdirSync(resXmlDir, { recursive: true });
      }
      fs.writeFileSync(
        path.join(resXmlDir, 'accessibility_service_config.xml'),
        ACCESSIBILITY_SERVICE_XML
      );

      const kotlinPkgDir = path.join(
        config.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        'com',
        'darpan',
        'remote'
      );
      if (!fs.existsSync(kotlinPkgDir)) {
        fs.mkdirSync(kotlinPkgDir, { recursive: true });
      }
      fs.writeFileSync(
        path.join(kotlinPkgDir, 'DarpanAccessibilityService.kt'),
        ACCESSIBILITY_KOTLIN_SERVICE
      );

      return config;
    },
  ]);

  return config;
}

module.exports = withDarpanAccessibility;
