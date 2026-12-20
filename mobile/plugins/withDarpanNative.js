const { withAndroidManifest, withDangerousMod, withStringsXml, withAppBuildGradle, withMainApplication } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const ACCESSIBILITY_SERVICE_XML = `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeWindowStateChanged|typeViewFocused"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagDefault|flagRetrieveInteractiveWindows"
    android:canPerformGestures="true"
    android:canRetrieveWindowContent="true"
    android:description="@string/accessibility_service_description"
    android:notificationTimeout="100" />
`;

const FILE_PATHS_XML = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <cache-path name="clipboard" path="clipboard/" />
</paths>
`;

const ACCESSIBILITY_KOTLIN_SERVICE = `package com.darpan.remote

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Path
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

class DarpanAccessibilityService : AccessibilityService() {
    companion object {
        private const val TAG = "DarpanAccessibility"
        @Volatile
        var instance: DarpanAccessibilityService? = null
            private set

        fun performClick(x: Float, y: Float, durationMs: Long = 50): Boolean {
            val svc = instance ?: return false
            val sx = x.coerceAtLeast(1f)
            val sy = y.coerceAtLeast(1f)
            val path = Path().apply { moveTo(sx, sy) }
            val stroke = GestureDescription.StrokeDescription(path, 0, durationMs.coerceAtLeast(20L))
            val gesture = GestureDescription.Builder().addStroke(stroke).build()
            return svc.dispatchGesture(gesture, null, null)
        }

        fun performSwipe(startX: Float, startY: Float, endX: Float, endY: Float, durationMs: Long = 280): Boolean {
            val svc = instance ?: return false
            val sx = startX.coerceAtLeast(1f)
            val sy = startY.coerceAtLeast(1f)
            val ex = endX.coerceAtLeast(1f)
            val ey = endY.coerceAtLeast(1f)
            val path = Path().apply {
                moveTo(sx, sy)
                lineTo(ex, ey)
            }
            val stroke = GestureDescription.StrokeDescription(path, 0, durationMs.coerceIn(50L, 1000L))
            val gesture = GestureDescription.Builder().addStroke(stroke).build()
            return svc.dispatchGesture(gesture, null, null)
        }

        fun performBack(): Boolean {
            val svc = instance ?: return false
            return svc.performGlobalAction(GLOBAL_ACTION_BACK)
        }

        fun performHome(): Boolean {
            val svc = instance ?: return false
            return svc.performGlobalAction(GLOBAL_ACTION_HOME)
        }

        fun performRecents(): Boolean {
            val svc = instance ?: return false
            return svc.performGlobalAction(GLOBAL_ACTION_RECENTS)
        }

        private fun findEditableRecursive(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
            node ?: return null
            if (node.isEditable && node.isFocused) return node
            for (i in 0 until node.childCount) {
                val found = findEditableRecursive(node.getChild(i))
                if (found != null) return found
            }
            return null
        }

        private fun findFocusedInputNode(svc: AccessibilityService): AccessibilityNodeInfo? {
            val root = svc.rootInActiveWindow
            val direct = root?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
            if (direct != null && direct.isEditable) return direct

            try {
                for (win in svc.windows) {
                    val wRoot = win.root ?: continue
                    val focused = wRoot.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
                    if (focused != null && focused.isEditable) return focused
                    val rec = findEditableRecursive(wRoot)
                    if (rec != null) return rec
                }
            } catch (_: Throwable) {}

            if (direct != null) return direct
            return findEditableRecursive(root)
        }

        private fun readActualText(node: AccessibilityNodeInfo): String {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && node.isShowingHintText) {
                return ""
            }
            return node.text?.toString() ?: ""
        }

        private fun setTextAndCursor(node: AccessibilityNodeInfo, newText: String, cursorPos: Int): Boolean {
            val args = Bundle().apply {
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, newText)
            }
            val ok = node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
            if (ok) {
                val clamped = cursorPos.coerceIn(0, newText.length)
                val selArgs = Bundle().apply {
                    putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, clamped)
                    putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, clamped)
                }
                node.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, selArgs)
            }
            return ok
        }

        fun insertText(text: String): Boolean {
            val svc = instance ?: return false
            val node = findFocusedInputNode(svc) ?: return false
            val current = readActualText(node)
            val rawStart = node.textSelectionStart
            val rawEnd = node.textSelectionEnd
            val start = if (rawStart in 0..current.length) rawStart else current.length
            val end = if (rawEnd in start..current.length) rawEnd else start
            val updated = current.substring(0, start) + text + current.substring(end)
            return setTextAndCursor(node, updated, start + text.length)
        }

        fun backspace(deleteWord: Boolean = false): Boolean {
            val svc = instance ?: return false
            val node = findFocusedInputNode(svc) ?: return false
            val current = readActualText(node)
            if (current.isEmpty()) return false
            val rawStart = node.textSelectionStart
            val rawEnd = node.textSelectionEnd
            val start = if (rawStart in 0..current.length) rawStart else current.length
            val end = if (rawEnd in start..current.length) rawEnd else start

            if (end > start) {
                val updated = current.substring(0, start) + current.substring(end)
                return setTextAndCursor(node, updated, start)
            }
            if (start <= 0) return false
            val cutFrom = if (deleteWord) {
                var idx = start - 1
                while (idx > 0 && current[idx].isWhitespace()) idx--
                while (idx > 0 && !current[idx - 1].isWhitespace()) idx--
                idx
            } else {
                start - 1
            }
            val updated = current.substring(0, cutFrom) + current.substring(start)
            return setTextAndCursor(node, updated, cutFrom)
        }

        fun forwardDelete(): Boolean {
            val svc = instance ?: return false
            val node = findFocusedInputNode(svc) ?: return false
            val current = readActualText(node)
            if (current.isEmpty()) return false
            val rawStart = node.textSelectionStart
            val rawEnd = node.textSelectionEnd
            val start = if (rawStart in 0..current.length) rawStart else current.length
            val end = if (rawEnd in start..current.length) rawEnd else start

            if (end > start) {
                val updated = current.substring(0, start) + current.substring(end)
                return setTextAndCursor(node, updated, start)
            }
            if (start >= current.length) return false
            val updated = current.substring(0, start) + current.substring(start + 1)
            return setTextAndCursor(node, updated, start)
        }

        fun performEnter(): Boolean {
            val svc = instance ?: return false
            val node = findFocusedInputNode(svc) ?: return false
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                if (node.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)) {
                    return true
                }
            }
            if (node.isMultiLine) {
                return insertText("\\n")
            }
            return node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
        }

        fun selectAll(): Boolean {
            val svc = instance ?: return false
            val node = findFocusedInputNode(svc) ?: return false
            val current = readActualText(node)
            val args = Bundle().apply {
                putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, 0)
                putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, current.length)
            }
            return node.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, args)
        }

        fun copySelection(): Boolean {
            val svc = instance ?: return false
            val node = findFocusedInputNode(svc) ?: svc.rootInActiveWindow ?: return false
            return node.performAction(AccessibilityNodeInfo.ACTION_COPY)
        }

        fun cutSelection(): Boolean {
            val svc = instance ?: return false
            val node = findFocusedInputNode(svc) ?: return false
            return node.performAction(AccessibilityNodeInfo.ACTION_CUT)
        }

        fun pasteClipboard(context: Context): Boolean {
            val svc = instance ?: return false
            val node = findFocusedInputNode(svc)
            if (node != null && node.performAction(AccessibilityNodeInfo.ACTION_PASTE)) {
                return true
            }
            return try {
                val cm = context.getSystemService(ClipboardManager::class.java)
                val clip = cm?.primaryClip
                if (clip != null && clip.itemCount > 0) {
                    val txt = clip.getItemAt(0).coerceToText(context)?.toString()
                    if (!txt.isNullOrEmpty()) {
                        return insertText(txt)
                    }
                }
                false
            } catch (_: Throwable) {
                false
            }
        }

        fun moveCursor(delta: Int, extendSelection: Boolean): Boolean {
            val svc = instance ?: return false
            val node = findFocusedInputNode(svc) ?: return false
            val current = readActualText(node)
            val rawStart = node.textSelectionStart
            val rawEnd = node.textSelectionEnd
            val start = if (rawStart in 0..current.length) rawStart else current.length
            val end = if (rawEnd in start..current.length) rawEnd else start
            val nextEnd = (end + delta).coerceIn(0, current.length)
            val nextStart = if (extendSelection) start else nextEnd
            val args = Bundle().apply {
                putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, minOf(nextStart, nextEnd))
                putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, maxOf(nextStart, nextEnd))
            }
            return node.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, args)
        }

        fun moveHomeEnd(toEnd: Boolean, extendSelection: Boolean): Boolean {
            val svc = instance ?: return false
            val node = findFocusedInputNode(svc) ?: return false
            val current = readActualText(node)
            val rawStart = node.textSelectionStart
            val start = if (rawStart in 0..current.length) rawStart else current.length
            val target = if (toEnd) current.length else 0
            val nextStart = if (extendSelection) start else target
            val args = Bundle().apply {
                putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, minOf(nextStart, target))
                putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, maxOf(nextStart, target))
            }
            return node.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, args)
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        Log.i(TAG, "DarpanAccessibilityService connected")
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

const SCREEN_CAPTURE_SERVICE = `package com.darpan.remote

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat

class DarpanScreenCaptureService : Service() {
    companion object {
        private const val TAG = "DarpanCaptureService"
        const val CHANNEL_ID = "darpan_capture_channel"
        const val NOTIFICATION_ID = 4040

        @Volatile
        var instance: DarpanScreenCaptureService? = null
            private set

        @Volatile
        var isForegroundReady: Boolean = false
            private set

        private val mainHandler = Handler(Looper.getMainLooper())
        private val pendingCallbacks = mutableListOf<(Boolean) -> Unit>()

        fun startAndAwaitForeground(context: Context, onReady: (Boolean) -> Unit) {
            mainHandler.post {
                if (instance != null && isForegroundReady) {
                    onReady(true)
                    return@post
                }
                pendingCallbacks.add(onReady)
                val intent = Intent(context, DarpanScreenCaptureService::class.java)
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        context.startForegroundService(intent)
                    } else {
                        context.startService(intent)
                    }
                } catch (e: Throwable) {
                    Log.e(TAG, "startForegroundService failed", e)
                    notifyPending(false)
                }
            }
        }

        fun stop(context: Context) {
            mainHandler.post {
                notifyPending(false)
                isForegroundReady = false
                try {
                    context.stopService(Intent(context, DarpanScreenCaptureService::class.java))
                } catch (e: Throwable) {
                    Log.w(TAG, "stopService error", e)
                }
            }
        }

        private fun notifyPending(ready: Boolean) {
            val copy = pendingCallbacks.toList()
            pendingCallbacks.clear()
            for (cb in copy) {
                try {
                    cb(ready)
                } catch (e: Throwable) {
                    Log.w(TAG, "Callback error", e)
                }
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        ensureForeground()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureForeground()
        mainHandler.post {
            notifyPending(isForegroundReady)
        }
        return START_STICKY
    }

    override fun onDestroy() {
        super.onDestroy()
        isForegroundReady = false
        if (instance == this) {
            instance = null
        }
        mainHandler.post {
            notifyPending(false)
        }
    }

    private fun ensureForeground() {
        if (isForegroundReady) return
        createNotificationChannel()
        val notification = createNotification()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
            isForegroundReady = true
        } catch (e: Throwable) {
            Log.e(TAG, "startForeground failed", e)
            isForegroundReady = false
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Darpan Screen Sharing",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Active screen sharing session"
            }
            val manager = getSystemService(NotificationManager::class.java)
            manager?.createNotificationChannel(channel)
        }
    }

    private fun createNotification(): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Darpan Screen Sharing")
            .setContentText("Sharing screen with remote session")
            .setSmallIcon(android.R.drawable.ic_menu_camera)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }
}
`;

const WEBRTC_BRIDGE = `package com.darpan.remote

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Base64
import android.util.DisplayMetrics
import android.util.Log
import android.view.WindowManager
import org.json.JSONObject
import org.webrtc.*
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import kotlin.math.hypot

class DarpanWebRtcBridge(
    private val context: Context,
    private val listener: Listener
) {
    interface Listener {
        fun onLocalOffer(sdp: String, targetDeviceId: String)
        fun onLocalAnswer(sdp: String, targetDeviceId: String)
        fun onLocalIce(targetDeviceId: String, candidate: JSONObject)
        fun onPreviewFrame(base64Jpeg: String, width: Int, height: Int)
        fun onConnected()
        fun onDisconnected()
        fun onControlPayload(payloadBase64: String)
        fun onFileBinary(bytes: ByteArray)
        fun onCaptureStopped(needsReauth: Boolean)
        fun onCaptureResumed()
        fun onError(message: String)
    }

    companion object {
        private const val TAG = "DarpanWebRtcBridge"
        private const val DEFAULT_STUN_URL = "stun:stun.l.google.com:19302"
        private const val MAX_CAPTURE_DIM = 1024
        private const val MAX_DPJ1_BYTES = 56 * 1024
        private const val FRAME_INTERVAL_MS = 90L
        private const val KEEPALIVE_FRAME_MS = 900L
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private var captureThread: HandlerThread? = null
    private var captureHandler: Handler? = null

    private var factory: PeerConnectionFactory? = null
    private var pc: PeerConnection? = null
    private var previewChannel: DataChannel? = null
    private var controlChannel: DataChannel? = null
    private var filesChannel: DataChannel? = null

    private var stunUrl: String = DEFAULT_STUN_URL
    private var turnUrl: String = ""
    private var turnUser: String = ""
    private var turnPass: String = ""

    private var remoteDeviceId: String = ""
    @Volatile
    private var isHost = false
    @Volatile
    private var hostControlGranted = false
    @Volatile
    private var screenShareActive = true

    private var projection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var captureWidth = 540
    private var captureHeight = 960
    private var lastDisplayWidth = 0
    private var lastDisplayHeight = 0
    private var lastDisplayDpi = DisplayMetrics.DENSITY_DEFAULT
    @Volatile
    private var captureRunning = false
    @Volatile
    private var captureNeedsReauth = false
    @Volatile
    private var screenReceiverRegistered = false
    @Volatile
    private var lastCaptureEmitMs = 0L
    @Volatile
    private var lastLocalPreviewMs = 0L
    @Volatile
    private var lastLocalPreviewHash = 0
    @Volatile
    private var lastPreviewSendMs = 0L
    @Volatile
    private var lastPreviewPacket: ByteArray? = null

    // Touch/drag tracking for Desktop -> Android Accessibility injection
    private var isPointerDown = false
    private var pointerDownX = 0f
    private var pointerDownY = 0f
    private var pointerDownTimeMs = 0L
    private var maxMoveDistPx = 0f

    // Keyboard modifier tracking for Windows VK -> Android Accessibility input
    private var shiftDown = false
    private var ctrlDown = false
    private var altDown = false
    private var metaDown = false
    private var metaUsedWithOtherKey = false
    private var capsLockOn = false

    private val pendingLocalCandidates = mutableListOf<IceCandidate>()
    private val pendingRemoteCandidates = mutableListOf<IceCandidate>()

    private val screenStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context?, intent: Intent?) {
            if (!isHost) return
            val action = intent?.action ?: return
            when (action) {
                Intent.ACTION_SCREEN_OFF -> {
                    Log.i(TAG, "Screen locked/off while hosting - keeping WebRTC session alive")
                }
                Intent.ACTION_SCREEN_ON, Intent.ACTION_USER_PRESENT -> {
                    val km = context.getSystemService(KeyguardManager::class.java)
                    val locked = km?.isKeyguardLocked == true
                    if (action == Intent.ACTION_SCREEN_ON && locked) {
                        return
                    }
                    Log.i(TAG, "Device unlocked/awake (action=$action, hasProjection=\${projection != null}, needsReauth=$captureNeedsReauth)")
                    if (projection != null) {
                        captureHandler?.post {
                            restartCaptureKeepingProjection()
                        }
                        mainHandler.post { listener.onCaptureResumed() }
                    } else if (captureNeedsReauth) {
                        mainHandler.post { listener.onCaptureStopped(true) }
                    }
                }
            }
        }
    }

    private val heartbeatRunnable = object : Runnable {
        override fun run() {
            if (!captureRunning) return
            try {
                checkDisplayRotation()
                val now = SystemClock.uptimeMillis()
                val pkt = lastPreviewPacket
                val ch = previewChannel
                if (screenShareActive && pkt != null && ch != null && ch.state() == DataChannel.State.OPEN) {
                    if (now - lastPreviewSendMs >= KEEPALIVE_FRAME_MS && ch.bufferedAmount() < 256 * 1024) {
                        sendPreviewPacket(ch, pkt)
                    }
                }
            } catch (e: Throwable) {
                Log.w(TAG, "heartbeatRunnable error", e)
            }
            captureHandler?.postDelayed(this, 400L)
        }
    }

    init {
        try {
            PeerConnectionFactory.initialize(
                PeerConnectionFactory.InitializationOptions.builder(context).createInitializationOptions()
            )
            val encoderFactory = DefaultVideoEncoderFactory(null, false, false)
            val decoderFactory = DefaultVideoDecoderFactory(null)
            factory = PeerConnectionFactory.builder()
                .setVideoEncoderFactory(encoderFactory)
                .setVideoDecoderFactory(decoderFactory)
                .createPeerConnectionFactory()
        } catch (e: Throwable) {
            Log.e(TAG, "Failed to initialize PeerConnectionFactory", e)
        }
    }

    fun configureIce(stun: String, turn: String, user: String, pass: String) {
        stunUrl = stun.ifBlank { DEFAULT_STUN_URL }
        turnUrl = turn.trim()
        turnUser = user
        turnPass = pass
    }

    fun setRemoteDeviceId(id: String) {
        remoteDeviceId = id
    }

    fun setHostControlEnabled(enabled: Boolean) {
        hostControlGranted = enabled
        if (!enabled) {
            isPointerDown = false
        }
    }

    fun setScreenShareActive(active: Boolean) {
        screenShareActive = active
    }

    fun startAsHost(resultCode: Int, data: Intent): Boolean {
        stop()
        isHost = true
        hostControlGranted = false
        screenShareActive = true
        captureNeedsReauth = false
        registerScreenReceiver()

        return try {
            setupPeerConnection()
            createHostChannels()
            attachMediaProjectionAndStartCapture(resultCode, data)
        } catch (e: Throwable) {
            Log.e(TAG, "startAsHost failed", e)
            stop()
            mainHandler.post { listener.onError("MediaProjection error: " + (e.message ?: "Unknown error")) }
            false
        }
    }

    fun resumeHostCapture(resultCode: Int, data: Intent): Boolean {
        if (!isHost) return false
        stopCaptureOnly()
        captureNeedsReauth = false
        val ok = attachMediaProjectionAndStartCapture(resultCode, data)
        if (ok) {
            mainHandler.post { listener.onCaptureResumed() }
        }
        return ok
    }

    fun isHostCaptureActive(): Boolean {
        return isHost && captureRunning && projection != null && !captureNeedsReauth
    }

    private fun attachMediaProjectionAndStartCapture(resultCode: Int, data: Intent): Boolean {
        val mgr = context.getSystemService(MediaProjectionManager::class.java)
        val proj = mgr?.getMediaProjection(resultCode, data)
        if (proj == null) {
            mainHandler.post { listener.onError("MediaProjection unavailable") }
            return false
        }
        projection = proj

        ensureCaptureThread()

        // Register MediaProjection.Callback BEFORE createVirtualDisplay (required on Android 14+)
        proj.registerCallback(object : MediaProjection.Callback() {
            override fun onStop() {
                super.onStop()
                Log.i(TAG, "MediaProjection stopped by system (keeping WebRTC peer alive)")
                if (projection !== proj) return
                captureNeedsReauth = true
                stopCaptureOnly()
                mainHandler.post {
                    listener.onCaptureStopped(true)
                }
            }
        }, captureHandler)

        val started = startPreviewCaptureLoop()
        if (!started) {
            stopCaptureOnly()
            return false
        }
        return true
    }

    private fun registerScreenReceiver() {
        if (screenReceiverRegistered) return
        try {
            val filter = IntentFilter().apply {
                addAction(Intent.ACTION_SCREEN_OFF)
                addAction(Intent.ACTION_SCREEN_ON)
                addAction(Intent.ACTION_USER_PRESENT)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.registerReceiver(screenStateReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                context.registerReceiver(screenStateReceiver, filter)
            }
            screenReceiverRegistered = true
        } catch (e: Throwable) {
            Log.w(TAG, "registerScreenReceiver failed", e)
        }
    }

    private fun unregisterScreenReceiver() {
        if (!screenReceiverRegistered) return
        try {
            context.unregisterReceiver(screenStateReceiver)
        } catch (_: Throwable) {}
        screenReceiverRegistered = false
    }

    private fun restartCaptureKeepingProjection() {
        val proj = projection ?: return
        captureRunning = false
        captureHandler?.removeCallbacks(heartbeatRunnable)
        try { virtualDisplay?.release() } catch (_: Throwable) {}
        try {
            imageReader?.setOnImageAvailableListener(null, null)
            imageReader?.close()
        } catch (_: Throwable) {}
        virtualDisplay = null
        imageReader = null
        if (projection === proj) {
            startPreviewCaptureLoop()
        }
    }

    fun resetPeerConnectionForHost() {
        if (!isHost || projection == null) return
        closePeerConnectionOnly()
        remoteDeviceId = ""
        hostControlGranted = false
        setupPeerConnection()
        createHostChannels()
    }

    fun startAsClient(targetDeviceId: String) {
        stop()
        isHost = false
        hostControlGranted = false
        remoteDeviceId = targetDeviceId
        setupPeerConnection()
        flushLocalCandidates()
    }

    fun createOfferToPeer(targetDeviceId: String) {
        if (isHost && pc == null) {
            setupPeerConnection()
            createHostChannels()
        }
        remoteDeviceId = targetDeviceId
        flushLocalCandidates()
        createOffer()
    }

    private fun flushLocalCandidates() {
        if (remoteDeviceId.isEmpty()) return
        for (cand in pendingLocalCandidates) {
            val json = JSONObject()
                .put("candidate", cand.sdp)
                .put("sdpMid", cand.sdpMid)
                .put("sdpMLineIndex", cand.sdpMLineIndex)
            mainHandler.post { listener.onLocalIce(remoteDeviceId, json) }
        }
        pendingLocalCandidates.clear()
    }

    private fun flushRemoteCandidates() {
        for (cand in pendingRemoteCandidates) {
            try {
                pc?.addIceCandidate(cand)
            } catch (e: Throwable) {
                Log.w(TAG, "Error adding queued remote ICE candidate", e)
            }
        }
        pendingRemoteCandidates.clear()
    }

    fun handleRemoteOffer(sdp: String) {
        if (pc == null) {
            setupPeerConnection()
        }
        val desc = SessionDescription(SessionDescription.Type.OFFER, sdp)
        pc?.setRemoteDescription(object : SdpObserver by simpleSdpObserver("setRemoteOffer") {
            override fun onSetSuccess() {
                flushRemoteCandidates()
                createAnswer()
            }
        }, desc)
    }

    fun handleRemoteAnswer(sdp: String) {
        val desc = SessionDescription(SessionDescription.Type.ANSWER, sdp)
        pc?.setRemoteDescription(object : SdpObserver by simpleSdpObserver("setRemoteAnswer") {
            override fun onSetSuccess() {
                flushRemoteCandidates()
            }
        }, desc)
    }

    fun handleRemoteIce(candidate: JSONObject) {
        try {
            var candStr = candidate.optString("candidate", "").trim()
            if (candStr.startsWith("a=")) {
                candStr = candStr.substring(2)
            }
            if (candStr.isEmpty()) return
            val ice = IceCandidate(
                candidate.optString("sdpMid", "0"),
                candidate.optInt("sdpMLineIndex", 0),
                candStr
            )
            if (pc?.remoteDescription != null) {
                pc?.addIceCandidate(ice)
            } else {
                pendingRemoteCandidates.add(ice)
            }
        } catch (e: Throwable) {
            Log.w(TAG, "Error adding remote ICE candidate", e)
        }
    }

    fun sendControlPayload(payload: ByteArray): Boolean {
        val ch = controlChannel
        if (ch != null && ch.state() == DataChannel.State.OPEN) {
            return try {
                ch.send(DataChannel.Buffer(ByteBuffer.wrap(payload), true))
            } catch (e: Throwable) {
                Log.w(TAG, "sendControlPayload failed: \${e.message}")
                false
            }
        }
        return false
    }

    fun sendFileBinary(payload: ByteArray): Boolean {
        val ch = filesChannel
        if (ch != null && ch.state() == DataChannel.State.OPEN) {
            return try {
                ch.send(DataChannel.Buffer(ByteBuffer.wrap(payload), true))
            } catch (e: Throwable) {
                Log.w(TAG, "sendFileBinary failed: \${e.message}")
                false
            }
        }
        return false
    }

    fun getFilesBufferedAmount(): Long {
        return filesChannel?.bufferedAmount() ?: 0L
    }

    fun isFilesChannelOpen(): Boolean {
        return filesChannel?.state() == DataChannel.State.OPEN
    }

    private fun closePeerConnectionOnly() {
        pendingLocalCandidates.clear()
        pendingRemoteCandidates.clear()
        try {
            previewChannel?.close()
            controlChannel?.close()
            filesChannel?.close()
            pc?.close()
        } catch (_: Throwable) {}
        previewChannel = null
        controlChannel = null
        filesChannel = null
        pc = null
    }

    private fun stopCaptureOnly() {
        captureRunning = false
        captureHandler?.removeCallbacks(heartbeatRunnable)
        try {
            virtualDisplay?.release()
        } catch (_: Throwable) {}
        try {
            imageReader?.setOnImageAvailableListener(null, null)
            imageReader?.close()
        } catch (_: Throwable) {}
        val proj = projection
        projection = null
        virtualDisplay = null
        imageReader = null
        try {
            proj?.stop()
        } catch (_: Throwable) {}
    }

    fun stop() {
        unregisterScreenReceiver()
        isHost = false
        captureNeedsReauth = false
        isPointerDown = false
        hostControlGranted = false
        lastPreviewPacket = null
        stopCaptureOnly()
        try {
            captureThread?.quitSafely()
        } catch (_: Throwable) {}
        captureThread = null
        captureHandler = null
        closePeerConnectionOnly()
    }

    private fun buildIceServers(): List<PeerConnection.IceServer> {
        val list = mutableListOf(
            PeerConnection.IceServer.builder(stunUrl.ifBlank { DEFAULT_STUN_URL }).createIceServer()
        )
        if (turnUrl.isNotBlank()) {
            val turnBuilder = PeerConnection.IceServer.builder(turnUrl)
            if (turnUser.isNotBlank()) turnBuilder.setUsername(turnUser)
            if (turnPass.isNotBlank()) turnBuilder.setPassword(turnPass)
            list.add(turnBuilder.createIceServer())
        }
        return list
    }

    private fun setupPeerConnection() {
        val servers = buildIceServers()
        val config = PeerConnection.RTCConfiguration(servers).apply {
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
        }

        pc = factory?.createPeerConnection(config, object : PeerConnection.Observer {
            override fun onSignalingChange(state: PeerConnection.SignalingState?) {}
            override fun onIceConnectionChange(state: PeerConnection.IceConnectionState?) {
                when (state) {
                    PeerConnection.IceConnectionState.CONNECTED,
                    PeerConnection.IceConnectionState.COMPLETED -> {
                        mainHandler.post {
                            listener.onConnected()
                        }
                    }
                    PeerConnection.IceConnectionState.DISCONNECTED,
                    PeerConnection.IceConnectionState.FAILED,
                    PeerConnection.IceConnectionState.CLOSED -> {
                        mainHandler.post { listener.onDisconnected() }
                    }
                    else -> {}
                }
            }
            override fun onIceConnectionReceivingChange(receiving: Boolean) {}
            override fun onIceGatheringChange(state: PeerConnection.IceGatheringState?) {}
            override fun onIceCandidate(candidate: IceCandidate?) {
                candidate ?: return
                if (remoteDeviceId.isEmpty()) {
                    pendingLocalCandidates.add(candidate)
                    return
                }
                val json = JSONObject()
                    .put("candidate", candidate.sdp)
                    .put("sdpMid", candidate.sdpMid)
                    .put("sdpMLineIndex", candidate.sdpMLineIndex)
                mainHandler.post { listener.onLocalIce(remoteDeviceId, json) }
            }
            override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) {}
            override fun onAddStream(stream: MediaStream?) {}
            override fun onRemoveStream(stream: MediaStream?) {}
            override fun onDataChannel(channel: DataChannel?) {
                channel ?: return
                mainHandler.post { wireDataChannel(channel) }
            }
            override fun onRenegotiationNeeded() {}
            override fun onAddTrack(receiver: RtpReceiver?, streams: Array<out MediaStream>?) {}
        })
    }

    private fun createHostChannels() {
        val init = DataChannel.Init().apply { ordered = true }
        previewChannel = pc?.createDataChannel("darpan.preview", init)
        wireDataChannel(previewChannel)
        controlChannel = pc?.createDataChannel("darpan.control", init)
        wireDataChannel(controlChannel)
        filesChannel = pc?.createDataChannel("darpan.files", init)
        wireDataChannel(filesChannel)
    }

    private fun wireDataChannel(channel: DataChannel?) {
        channel ?: return
        val label = channel.label()
        Log.d(TAG, "wireDataChannel: label=$label isHost=$isHost state=\${channel.state()}")
        when (label) {
            "darpan.preview" -> {
                previewChannel = channel
                if (isHost) {
                    channel.registerObserver(object : DataChannel.Observer {
                        override fun onBufferedAmountChange(amount: Long) {}
                        override fun onStateChange() {
                            val state = channel.state()
                            Log.d(TAG, "previewChannel state -> $state")
                            if (state == DataChannel.State.OPEN) {
                                val pkt = lastPreviewPacket
                                if (pkt != null && screenShareActive) {
                                    sendPreviewPacket(channel, pkt)
                                }
                            }
                        }
                        override fun onMessage(buffer: DataChannel.Buffer?) {}
                    })
                } else {
                    channel.registerObserver(object : DataChannel.Observer {
                        override fun onBufferedAmountChange(amount: Long) {}
                        override fun onStateChange() {
                            if (channel.state() == DataChannel.State.OPEN) {
                                mainHandler.post { listener.onConnected() }
                            }
                        }
                        override fun onMessage(buffer: DataChannel.Buffer?) {
                            buffer ?: return
                            val bytes = ByteArray(buffer.data.remaining())
                            buffer.data.get(bytes)
                            parsePreview(bytes)
                        }
                    })
                }
            }
            "darpan.control" -> {
                controlChannel = channel
                channel.registerObserver(object : DataChannel.Observer {
                    override fun onBufferedAmountChange(amount: Long) {}
                    override fun onStateChange() {
                        if (channel.state() == DataChannel.State.OPEN) {
                            mainHandler.post { listener.onConnected() }
                        }
                    }
                    override fun onMessage(buffer: DataChannel.Buffer?) {
                        buffer ?: return
                        val bytes = ByteArray(buffer.data.remaining())
                        buffer.data.get(bytes)
                        handleIncomingControl(bytes)
                    }
                })
            }
            "darpan.files" -> {
                filesChannel = channel
                channel.registerObserver(object : DataChannel.Observer {
                    override fun onBufferedAmountChange(amount: Long) {}
                    override fun onStateChange() {}
                    override fun onMessage(buffer: DataChannel.Buffer?) {
                        buffer ?: return
                        val bytes = ByteArray(buffer.data.remaining())
                        buffer.data.get(bytes)
                        mainHandler.post { listener.onFileBinary(bytes) }
                    }
                })
            }
        }
    }

    private fun parsePreview(bytes: ByteArray) {
        if (bytes.size < 8 || !bytes.copyOfRange(0, 4).contentEquals("DPJ1".toByteArray())) return
        val w = (bytes[4].toInt() and 0xff) or ((bytes[5].toInt() and 0xff) shl 8)
        val h = (bytes[6].toInt() and 0xff) or ((bytes[7].toInt() and 0xff) shl 8)
        val jpeg = bytes.copyOfRange(8, bytes.size)
        val base64 = Base64.encodeToString(jpeg, Base64.NO_WRAP)
        mainHandler.post { listener.onPreviewFrame(base64, w, h) }
    }

    private fun handleIncomingControl(bytes: ByteArray) {
        if (bytes.size < 2 || bytes[0] != 0x01.toByte()) return
        val type = bytes[1]
        val payloadBase64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
        mainHandler.post { listener.onControlPayload(payloadBase64) }

        if (!isHost || !hostControlGranted) return

        mainHandler.post {
            val (swInt, shInt, _) = getDisplayMetricsInfo()
            val sw = swInt.toFloat()
            val sh = shInt.toFloat()

            when (type) {
                0x10.toByte() -> {
                    if (bytes.size >= 6 && isPointerDown) {
                        val nx = (bytes[2].toInt() and 0xff) or ((bytes[3].toInt() and 0xff) shl 8)
                        val ny = (bytes[4].toInt() and 0xff) or ((bytes[5].toInt() and 0xff) shl 8)
                        val x = (nx.toFloat() / 65535f) * sw
                        val y = (ny.toFloat() / 65535f) * sh
                        val dist = hypot((x - pointerDownX).toDouble(), (y - pointerDownY).toDouble()).toFloat()
                        if (dist > maxMoveDistPx) maxMoveDistPx = dist
                    }
                }
                0x11.toByte() -> {
                    if (bytes.size >= 8) {
                        val button = bytes[2].toInt() and 0xff
                        val down = bytes[3] != 0.toByte()
                        val nx = (bytes[4].toInt() and 0xff) or ((bytes[5].toInt() and 0xff) shl 8)
                        val ny = (bytes[6].toInt() and 0xff) or ((bytes[7].toInt() and 0xff) shl 8)
                        val x = (nx.toFloat() / 65535f) * sw
                        val y = (ny.toFloat() / 65535f) * sh

                        if (button == 0) {
                            if (down) {
                                isPointerDown = true
                                pointerDownX = x
                                pointerDownY = y
                                pointerDownTimeMs = SystemClock.uptimeMillis()
                                maxMoveDistPx = 0f
                            } else if (isPointerDown) {
                                isPointerDown = false
                                val elapsed = (SystemClock.uptimeMillis() - pointerDownTimeMs).coerceAtLeast(40L)
                                val dist = hypot((x - pointerDownX).toDouble(), (y - pointerDownY).toDouble()).toFloat()
                                val finalDist = maxOf(dist, maxMoveDistPx)
                                if (finalDist >= 18f) {
                                    DarpanAccessibilityService.performSwipe(
                                        pointerDownX,
                                        pointerDownY,
                                        x,
                                        y,
                                        elapsed.coerceIn(120L, 800L)
                                    )
                                } else if (elapsed >= 500L) {
                                    DarpanAccessibilityService.performClick(x, y, 600L)
                                } else {
                                    DarpanAccessibilityService.performClick(x, y, 50L)
                                }
                            } else {
                                DarpanAccessibilityService.performClick(x, y, 50L)
                            }
                        } else if (button == 1 && !down) {
                            DarpanAccessibilityService.performBack()
                        } else if (button == 2 && !down) {
                            DarpanAccessibilityService.performHome()
                        }
                    }
                }
                0x12.toByte() -> {
                    if (bytes.size >= 8) {
                        val rawDelta = (bytes[2].toInt() and 0xff) or ((bytes[3].toInt() and 0xff) shl 8)
                        val delta = rawDelta.toShort().toInt()
                        val nx = (bytes[4].toInt() and 0xff) or ((bytes[5].toInt() and 0xff) shl 8)
                        val ny = (bytes[6].toInt() and 0xff) or ((bytes[7].toInt() and 0xff) shl 8)
                        val x = ((nx.toFloat() / 65535f) * sw).coerceIn(40f, sw - 40f)
                        val y = ((ny.toFloat() / 65535f) * sh).coerceIn(220f, sh - 220f)
                        val step = (sh * 0.18f).coerceIn(140f, 320f)
                        if (delta > 0) {
                            DarpanAccessibilityService.performSwipe(x, y - step / 2f, x, y + step / 2f, 200L)
                        } else if (delta < 0) {
                            DarpanAccessibilityService.performSwipe(x, y + step / 2f, x, y - step / 2f, 200L)
                        }
                    }
                }
                0x20.toByte() -> {
                    if (bytes.size >= 4) {
                        val vk = (bytes[2].toInt() and 0xff) or ((bytes[3].toInt() and 0xff) shl 8)
                        handleWindowsKey(down = true, vk = vk)
                    }
                }
                0x21.toByte() -> {
                    if (bytes.size >= 4) {
                        val vk = (bytes[2].toInt() and 0xff) or ((bytes[3].toInt() and 0xff) shl 8)
                        handleWindowsKey(down = false, vk = vk)
                    }
                }
                0x22.toByte() -> {
                    if (bytes.size >= 4) {
                        val len = (bytes[2].toInt() and 0xff) or ((bytes[3].toInt() and 0xff) shl 8)
                        if (len > 0 && bytes.size >= 4 + len) {
                            val text = String(bytes, 4, len, Charsets.UTF_8)
                            DarpanAccessibilityService.insertText(text)
                        }
                    }
                }
            }
        }
    }

    private fun handleWindowsKey(down: Boolean, vk: Int) {
        when (vk) {
            0x10, 0xA0, 0xA1 -> { shiftDown = down; return }
            0x11, 0xA2, 0xA3 -> { ctrlDown = down; return }
            0x12, 0xA4, 0xA5 -> { altDown = down; return }
            0x5B, 0x5C -> {
                if (down) {
                    metaDown = true
                    metaUsedWithOtherKey = false
                } else {
                    if (metaDown && !metaUsedWithOtherKey) {
                        DarpanAccessibilityService.performHome()
                    }
                    metaDown = false
                }
                return
            }
            0x14 -> {
                if (down) capsLockOn = !capsLockOn
                return
            }
        }

        if (metaDown && down) {
            metaUsedWithOtherKey = true
        }

        if (!down) return

        // Global shortcuts & navigation
        if (altDown && vk == 0x09) {
            DarpanAccessibilityService.performRecents()
            return
        }
        if ((altDown && vk == 0x25) || vk == 0x1B || vk == 0xA6) {
            DarpanAccessibilityService.performBack()
            return
        }
        if (metaDown && vk == 0x44) {
            DarpanAccessibilityService.performHome()
            return
        }

        if (ctrlDown) {
            when (vk) {
                0x41 -> { DarpanAccessibilityService.selectAll(); return } // Ctrl+A
                0x43 -> { DarpanAccessibilityService.copySelection(); return } // Ctrl+C
                0x58 -> { DarpanAccessibilityService.cutSelection(); return } // Ctrl+X
                0x56 -> { DarpanAccessibilityService.pasteClipboard(context); return } // Ctrl+V
                0x08 -> { DarpanAccessibilityService.backspace(deleteWord = true); return } // Ctrl+Backspace
            }
            return
        }

        when (vk) {
            0x08 -> DarpanAccessibilityService.backspace(deleteWord = false)
            0x2E -> DarpanAccessibilityService.forwardDelete()
            0x0D -> DarpanAccessibilityService.performEnter()
            0x09 -> DarpanAccessibilityService.insertText("    ")
            0x20 -> DarpanAccessibilityService.insertText(" ")
            0x25 -> DarpanAccessibilityService.moveCursor(-1, shiftDown)
            0x27 -> DarpanAccessibilityService.moveCursor(1, shiftDown)
            0x24 -> DarpanAccessibilityService.moveHomeEnd(toEnd = false, extendSelection = shiftDown)
            0x23 -> DarpanAccessibilityService.moveHomeEnd(toEnd = true, extendSelection = shiftDown)
            else -> {
                val ch = mapVkToString(vk, shiftDown, capsLockOn)
                if (ch != null) {
                    DarpanAccessibilityService.insertText(ch)
                }
            }
        }
    }

    private fun mapVkToString(vk: Int, shift: Boolean, caps: Boolean): String? {
        if (vk in 0x41..0x5A) {
            val upper = shift xor caps
            val c = ('A'.code + (vk - 0x41)).toChar()
            return (if (upper) c else c.lowercaseChar()).toString()
        }
        if (vk in 0x30..0x39) {
            val shifted = arrayOf(")", "!", "@", "#", "$", "%", "^", "&", "*", "(")
            return if (shift) shifted[vk - 0x30] else (vk - 0x30).toString()
        }
        if (vk in 0x60..0x69) {
            return (vk - 0x60).toString()
        }
        return when (vk) {
            0x6A -> "*"
            0x6B -> "+"
            0x6D -> "-"
            0x6E -> "."
            0x6F -> "/"
            0xBA -> if (shift) ":" else ";"
            0xBB -> if (shift) "+" else "="
            0xBC -> if (shift) "<" else ","
            0xBD -> if (shift) "_" else "-"
            0xBE -> if (shift) ">" else "."
            0xBF -> if (shift) "?" else "/"
            0xC0 -> if (shift) "~" else "\`"
            0xDB -> if (shift) "{" else "["
            0xDC -> if (shift) "|" else "\\\\"
            0xDD -> if (shift) "}" else "]"
            0xDE -> if (shift) "\\"" else "'"
            else -> null
        }
    }

    private fun ensureCaptureThread() {
        if (captureThread == null) {
            captureThread = HandlerThread("DarpanCaptureThread").apply { start() }
            captureHandler = Handler(captureThread!!.looper)
        }
    }

    private fun getDisplayMetricsInfo(): Triple<Int, Int, Int> {
        val wm = context.getSystemService(WindowManager::class.java)
        val dm = context.resources.displayMetrics
        val dpi = if (dm.densityDpi > 0) dm.densityDpi else DisplayMetrics.DENSITY_DEFAULT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && wm != null) {
            val bounds = wm.maximumWindowMetrics.bounds
            val w = if (bounds.width() > 0) bounds.width() else dm.widthPixels
            val h = if (bounds.height() > 0) bounds.height() else dm.heightPixels
            return Triple(w.coerceAtLeast(360), h.coerceAtLeast(640), dpi)
        }
        val metrics = DisplayMetrics()
        @Suppress("DEPRECATION")
        wm?.defaultDisplay?.getRealMetrics(metrics)
        val w = if (metrics.widthPixels > 0) metrics.widthPixels else dm.widthPixels.coerceAtLeast(720)
        val h = if (metrics.heightPixels > 0) metrics.heightPixels else dm.heightPixels.coerceAtLeast(1280)
        val realDpi = if (metrics.densityDpi > 0) metrics.densityDpi else dpi
        return Triple(w, h, realDpi)
    }

    private fun computeCaptureSize(screenW: Int, screenH: Int): Pair<Int, Int> {
        val maxSide = maxOf(screenW, screenH).toFloat()
        val scale = if (maxSide > MAX_CAPTURE_DIM) MAX_CAPTURE_DIM / maxSide else 1f
        val w = ((screenW * scale).toInt() and 1.inv()).coerceAtLeast(240)
        val h = ((screenH * scale).toInt() and 1.inv()).coerceAtLeast(240)
        return Pair(w, h)
    }

    private fun startPreviewCaptureLoop(): Boolean {
        return try {
            ensureCaptureThread()
            val (screenW, screenH, dpi) = getDisplayMetricsInfo()
            lastDisplayWidth = screenW
            lastDisplayHeight = screenH
            lastDisplayDpi = dpi
            val (cw, ch) = computeCaptureSize(screenW, screenH)
            captureWidth = cw
            captureHeight = ch

            val reader = ImageReader.newInstance(captureWidth, captureHeight, PixelFormat.RGBA_8888, 2)
            imageReader = reader
            reader.setOnImageAvailableListener({ r ->
                if (!captureRunning) return@setOnImageAvailableListener
                val now = SystemClock.uptimeMillis()
                val img = try {
                    r.acquireLatestImage()
                } catch (_: Throwable) {
                    null
                } ?: return@setOnImageAvailableListener
                try {
                    if (now - lastCaptureEmitMs >= FRAME_INTERVAL_MS) {
                        lastCaptureEmitMs = now
                        sendPreviewFromImage(img)
                    }
                } finally {
                    try {
                        img.close()
                    } catch (_: Throwable) {}
                }
            }, captureHandler)

            virtualDisplay = projection?.createVirtualDisplay(
                "darpan-capture",
                captureWidth,
                captureHeight,
                dpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                reader.surface,
                null,
                captureHandler
            )
            if (virtualDisplay == null) {
                Log.e(TAG, "createVirtualDisplay returned null")
                return false
            }

            captureRunning = true
            captureHandler?.postDelayed(heartbeatRunnable, 400L)
            true
        } catch (e: Throwable) {
            Log.e(TAG, "startPreviewCaptureLoop failed", e)
            mainHandler.post { listener.onError("VirtualDisplay error: " + (e.message ?: "Failed")) }
            false
        }
    }

    private fun checkDisplayRotation() {
        val (screenW, screenH, dpi) = getDisplayMetricsInfo()
        if (screenW == lastDisplayWidth && screenH == lastDisplayHeight) return
        lastDisplayWidth = screenW
        lastDisplayHeight = screenH
        lastDisplayDpi = dpi
        val (newW, newH) = computeCaptureSize(screenW, screenH)
        if (newW == captureWidth && newH == captureHeight) return

        captureWidth = newW
        captureHeight = newH

        val oldReader = imageReader
        val newReader = ImageReader.newInstance(captureWidth, captureHeight, PixelFormat.RGBA_8888, 2)
        newReader.setOnImageAvailableListener({ r ->
            if (!captureRunning) return@setOnImageAvailableListener
            val now = SystemClock.uptimeMillis()
            val img = try { r.acquireLatestImage() } catch (_: Throwable) { null } ?: return@setOnImageAvailableListener
            try {
                if (now - lastCaptureEmitMs >= FRAME_INTERVAL_MS) {
                    lastCaptureEmitMs = now
                    sendPreviewFromImage(img)
                }
            } finally {
                try { img.close() } catch (_: Throwable) {}
            }
        }, captureHandler)

        imageReader = newReader
        virtualDisplay?.resize(captureWidth, captureHeight, dpi)
        virtualDisplay?.surface = newReader.surface
        try {
            oldReader?.setOnImageAvailableListener(null, null)
            oldReader?.close()
        } catch (_: Throwable) {}
    }

    private fun sendPreviewFromImage(image: android.media.Image) {
        if (!screenShareActive) return
        val pm = context.getSystemService(PowerManager::class.java)
        if (pm != null && !pm.isInteractive) return
        try {
            val plane = image.planes[0]
            val buffer = plane.buffer
            buffer.rewind()
            val pixelStride = plane.pixelStride
            val rowStride = plane.rowStride
            val imgW = image.width
            val imgH = image.height
            val rowPadding = rowStride - pixelStride * imgW
            val extraPixels = if (pixelStride > 0 && rowPadding > 0) rowPadding / pixelStride else 0

            val rawBitmap = Bitmap.createBitmap(
                imgW + extraPixels,
                imgH,
                Bitmap.Config.ARGB_8888
            )
            rawBitmap.copyPixelsFromBuffer(buffer)

            var workBitmap = if (extraPixels > 0) {
                val cropped = Bitmap.createBitmap(rawBitmap, 0, 0, imgW, imgH)
                rawBitmap.recycle()
                cropped
            } else {
                rawBitmap
            }

            // Adaptive compression so DPJ1 packet stays within WebRTC DataChannel SCTP max message size
            var quality = 70
            var jpegBytes = ByteArray(0)
            for (attempt in 0..3) {
                val baos = ByteArrayOutputStream()
                workBitmap.compress(Bitmap.CompressFormat.JPEG, quality, baos)
                jpegBytes = baos.toByteArray()
                if (jpegBytes.size + 8 <= MAX_DPJ1_BYTES) {
                    break
                }
                quality -= 15
                if (quality < 35 && workBitmap.width > 360) {
                    val scaledW = (workBitmap.width * 3 / 4) and 1.inv()
                    val scaledH = (workBitmap.height * 3 / 4) and 1.inv()
                    val scaled = Bitmap.createScaledBitmap(workBitmap, scaledW.coerceAtLeast(240), scaledH.coerceAtLeast(240), true)
                    if (scaled !== workBitmap) {
                        workBitmap.recycle()
                        workBitmap = scaled
                    }
                    quality = 60
                }
            }
            val outW = imgW
            val outH = imgH
            workBitmap.recycle()

            val nowLocal = SystemClock.uptimeMillis()
            val frameHash = jpegBytes.contentHashCode()
            if (frameHash != lastLocalPreviewHash && nowLocal - lastLocalPreviewMs >= 200L) {
                lastLocalPreviewHash = frameHash
                lastLocalPreviewMs = nowLocal
                val base64Jpeg = Base64.encodeToString(jpegBytes, Base64.NO_WRAP)
                mainHandler.post { listener.onPreviewFrame(base64Jpeg, outW, outH) }
            }

            val packet = ByteArrayOutputStream(8 + jpegBytes.size)
            packet.write("DPJ1".toByteArray())
            packet.write(
                byteArrayOf(
                    (outW and 0xff).toByte(),
                    ((outW shr 8) and 0xff).toByte(),
                    (outH and 0xff).toByte(),
                    ((outH shr 8) and 0xff).toByte()
                )
            )
            packet.write(jpegBytes)
            val packetBytes = packet.toByteArray()
            lastPreviewPacket = packetBytes

            val ch = previewChannel
            if (ch != null && ch.state() == DataChannel.State.OPEN && ch.bufferedAmount() < 256 * 1024) {
                sendPreviewPacket(ch, packetBytes)
            }
        } catch (e: Throwable) {
            Log.w(TAG, "sendPreviewFromImage error", e)
        }
    }

    private fun sendPreviewPacket(ch: DataChannel, packetBytes: ByteArray) {
        try {
            val ok = ch.send(DataChannel.Buffer(ByteBuffer.wrap(packetBytes), true))
            if (ok) {
                lastPreviewSendMs = SystemClock.uptimeMillis()
            } else {
                Log.w(TAG, "previewChannel.send returned false (size=\${packetBytes.size})")
            }
        } catch (e: Throwable) {
            Log.w(TAG, "previewChannel.send exception: \${e.message}")
        }
    }

    private fun createOffer() {
        val constraints = MediaConstraints().apply {
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveAudio", "false"))
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveVideo", "false"))
        }
        pc?.createOffer(object : SdpObserver by simpleCreateSdpObserver(SessionDescription.Type.OFFER) {}, constraints)
    }

    private fun createAnswer() {
        val constraints = MediaConstraints()
        pc?.createAnswer(object : SdpObserver by simpleCreateSdpObserver(SessionDescription.Type.ANSWER) {}, constraints)
    }

    private fun simpleCreateSdpObserver(type: SessionDescription.Type): SdpObserver =
        object : SdpObserver {
            override fun onCreateSuccess(desc: SessionDescription?) {
                desc ?: return
                pc?.setLocalDescription(simpleSdpObserver("setLocal"), desc)
                when (type) {
                    SessionDescription.Type.OFFER -> mainHandler.post { listener.onLocalOffer(desc.description, remoteDeviceId) }
                    SessionDescription.Type.ANSWER -> mainHandler.post { listener.onLocalAnswer(desc.description, remoteDeviceId) }
                    else -> {}
                }
            }
            override fun onSetSuccess() {}
            override fun onCreateFailure(error: String?) {
                mainHandler.post { listener.onError(error ?: "SDP create error") }
            }
            override fun onSetFailure(error: String?) {
                mainHandler.post { listener.onError(error ?: "SDP set error") }
            }
        }

    private fun simpleSdpObserver(name: String): SdpObserver =
        object : SdpObserver {
            override fun onCreateSuccess(desc: SessionDescription?) {}
            override fun onSetSuccess() {}
            override fun onCreateFailure(error: String?) {
                Log.e(TAG, "$name create failure: $error")
            }
            override fun onSetFailure(error: String?) {
                Log.e(TAG, "$name set failure: $error")
            }
        }
}
`;

const NATIVE_MODULE = `package com.darpan.remote

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import android.util.Log
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest

class DarpanNativeModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val NAME = "DarpanModule"
        private const val TAG = "DarpanNativeModule"
        private const val REQUEST_MEDIA_PROJECTION = 9021
        private const val REQUEST_PICK_FILE = 9022
        private const val REQUEST_RESUME_PROJECTION = 9023
        private const val MAX_PICK_BYTES = 50 * 1024 * 1024
        private const val MAX_CLIPBOARD_IMAGE_BYTES = 6 * 1024 * 1024
    }

    private var bridge: DarpanWebRtcBridge? = null
    private var pendingHostPromise: Promise? = null
    private var pendingResumePromise: Promise? = null
    private var pendingPickPromise: Promise? = null

    private val mainHandler = Handler(Looper.getMainLooper())
    private var clipboardListenerRegistered = false
    @Volatile
    private var lastAppliedClipSha: String = ""
    @Volatile
    private var lastEmittedClipSha: String = ""

    private val clipChangedListener = ClipboardManager.OnPrimaryClipChangedListener {
        emitClipboardIfChanged()
    }

    private val activityListener = object : BaseActivityEventListener() {
        override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            if (requestCode == REQUEST_MEDIA_PROJECTION || requestCode == REQUEST_RESUME_PROJECTION) {
                val isResume = requestCode == REQUEST_RESUME_PROJECTION
                val promise = if (isResume) pendingResumePromise else pendingHostPromise
                if (isResume) pendingResumePromise = null else pendingHostPromise = null

                if (resultCode == Activity.RESULT_OK && data != null) {
                    // Wait for foreground service to invoke startForeground(MEDIA_PROJECTION)
                    // BEFORE calling MediaProjectionManager.getMediaProjection (Android 10-15+ requirement)
                    DarpanScreenCaptureService.startAndAwaitForeground(reactContext) { ready ->
                        if (!ready) {
                            if (!isResume) DarpanScreenCaptureService.stop(reactContext)
                            promise?.reject("FGS_ERROR", "Screen capture foreground service failed to start")
                            return@startAndAwaitForeground
                        }
                        try {
                            val ok = if (isResume) {
                                bridge?.resumeHostCapture(resultCode, data) ?: false
                            } else {
                                bridge?.startAsHost(resultCode, data) ?: false
                            }
                            if (ok) {
                                promise?.resolve(true)
                            } else {
                                if (!isResume) DarpanScreenCaptureService.stop(reactContext)
                                promise?.reject("START_HOST_ERROR", "Failed to start MediaProjection virtual display")
                            }
                        } catch (e: Throwable) {
                            Log.e(TAG, "Failed starting host screen capture", e)
                            if (!isResume) DarpanScreenCaptureService.stop(reactContext)
                            promise?.reject("START_HOST_ERROR", e.message ?: "Failed to start capture")
                        }
                    }
                } else {
                    if (!isResume) DarpanScreenCaptureService.stop(reactContext)
                    promise?.reject("PROJECTION_DENIED", "Screen capture permission was denied")
                }
            } else if (requestCode == REQUEST_PICK_FILE) {
                val promise = pendingPickPromise
                pendingPickPromise = null
                if (resultCode == Activity.RESULT_OK && data?.data != null) {
                    val uri = data.data!!
                    Thread {
                        try {
                            val resolver = reactContext.contentResolver
                            var name = "file_\${System.currentTimeMillis()}"
                            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                                if (cursor.moveToFirst()) {
                                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                                    if (idx >= 0) {
                                        val n = cursor.getString(idx)
                                        if (!n.isNullOrBlank()) name = n
                                    }
                                }
                            }
                            val bytes = resolver.openInputStream(uri)?.use { it.readBytes() }
                            if (bytes == null) {
                                promise?.reject("READ_ERROR", "Unable to read selected file")
                                return@Thread
                            }
                            if (bytes.size > MAX_PICK_BYTES) {
                                promise?.reject("FILE_TOO_LARGE", "Selected file exceeds 50 MB limit")
                                return@Thread
                            }
                            val result = Arguments.createMap().apply {
                                putString("name", name)
                                putInt("size", bytes.size)
                                putString("base64", Base64.encodeToString(bytes, Base64.NO_WRAP))
                            }
                            promise?.resolve(result)
                        } catch (e: Throwable) {
                            promise?.reject("PICK_ERROR", e.message ?: "Failed reading file")
                        }
                    }.start()
                } else {
                    promise?.resolve(null)
                }
            }
        }
    }

    init {
        reactContext.addActivityEventListener(activityListener)
        initBridge()
    }

    override fun getName(): String = NAME

    private fun initBridge() {
        bridge = DarpanWebRtcBridge(reactContext, object : DarpanWebRtcBridge.Listener {
            override fun onLocalOffer(sdp: String, targetDeviceId: String) {
                val params = Arguments.createMap().apply {
                    putString("sdp", sdp)
                    putString("targetDeviceId", targetDeviceId)
                }
                sendEvent("onLocalOffer", params)
            }

            override fun onLocalAnswer(sdp: String, targetDeviceId: String) {
                val params = Arguments.createMap().apply {
                    putString("sdp", sdp)
                    putString("targetDeviceId", targetDeviceId)
                }
                sendEvent("onLocalAnswer", params)
            }

            override fun onLocalIce(targetDeviceId: String, candidate: JSONObject) {
                val params = Arguments.createMap().apply {
                    putString("targetDeviceId", targetDeviceId)
                    putString("candidate", candidate.optString("candidate"))
                    putString("sdpMid", candidate.optString("sdpMid"))
                    putInt("sdpMLineIndex", candidate.optInt("sdpMLineIndex"))
                }
                sendEvent("onLocalIce", params)
            }

            override fun onPreviewFrame(base64Jpeg: String, width: Int, height: Int) {
                val params = Arguments.createMap().apply {
                    putString("base64", base64Jpeg)
                    putInt("width", width)
                    putInt("height", height)
                }
                sendEvent("onPreviewFrame", params)
            }

            override fun onConnected() {
                sendEvent("onWebRtcConnected", null)
            }

            override fun onDisconnected() {
                sendEvent("onWebRtcDisconnected", null)
            }

            override fun onControlPayload(payloadBase64: String) {
                val params = Arguments.createMap().apply {
                    putString("payload", payloadBase64)
                }
                sendEvent("onControlPayload", params)
            }

            override fun onFileBinary(bytes: ByteArray) {
                val params = Arguments.createMap().apply {
                    putString("base64", Base64.encodeToString(bytes, Base64.NO_WRAP))
                }
                sendEvent("onFileBinary", params)
            }

            override fun onCaptureStopped(needsReauth: Boolean) {
                val params = Arguments.createMap().apply {
                    putBoolean("needsReauth", needsReauth)
                }
                sendEvent("onCaptureStopped", params)
            }

            override fun onCaptureResumed() {
                sendEvent("onCaptureResumed", null)
            }

            override fun onError(message: String) {
                val params = Arguments.createMap().apply {
                    putString("message", message)
                }
                sendEvent("onError", params)
            }
        })
    }

    private fun sendEvent(eventName: String, params: WritableMap?) {
        if (reactContext.hasActiveReactInstance()) {
            reactContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit(eventName, params)
        }
    }

    @ReactMethod
    fun configureIce(stunUrl: String, turnUrl: String, turnUser: String, turnPass: String) {
        bridge?.configureIce(stunUrl, turnUrl, turnUser, turnPass)
    }

    @ReactMethod
    fun setHostControlEnabled(enabled: Boolean) {
        bridge?.setHostControlEnabled(enabled)
    }

    @ReactMethod
    fun setScreenShareActive(active: Boolean) {
        bridge?.setScreenShareActive(active)
    }

    @ReactMethod
    fun resetHostPeerConnection(promise: Promise) {
        try {
            bridge?.resetPeerConnectionForHost()
            promise.resolve(true)
        } catch (e: Throwable) {
            promise.reject("RESET_HOST_ERROR", e.message)
        }
    }

    @ReactMethod
    fun requestScreenCapture(promise: Promise) {
        val activity = reactContext.currentActivity
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "Current activity is null")
            return
        }
        val mgr = reactContext.getSystemService(MediaProjectionManager::class.java)
        if (mgr == null) {
            promise.reject("NO_MGR", "MediaProjectionManager unavailable")
            return
        }
        pendingHostPromise?.reject("CANCELLED", "Superseded by a new screen capture request")
        pendingHostPromise = promise
        try {
            activity.startActivityForResult(mgr.createScreenCaptureIntent(), REQUEST_MEDIA_PROJECTION)
        } catch (e: Throwable) {
            pendingHostPromise = null
            promise.reject("CAPTURE_INTENT_ERROR", e.message)
        }
    }

    @ReactMethod
    fun resumeScreenCapture(promise: Promise) {
        val activity = reactContext.currentActivity
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "Current activity is null")
            return
        }
        val mgr = reactContext.getSystemService(MediaProjectionManager::class.java)
        if (mgr == null) {
            promise.reject("NO_MGR", "MediaProjectionManager unavailable")
            return
        }
        pendingResumePromise?.reject("CANCELLED", "Superseded by a new resume request")
        pendingResumePromise = promise
        try {
            activity.startActivityForResult(mgr.createScreenCaptureIntent(), REQUEST_RESUME_PROJECTION)
        } catch (e: Throwable) {
            pendingResumePromise = null
            promise.reject("CAPTURE_INTENT_ERROR", e.message)
        }
    }

    @ReactMethod
    fun isHostCaptureActive(promise: Promise) {
        promise.resolve(bridge?.isHostCaptureActive() ?: false)
    }

    @ReactMethod
    fun startAsClient(remoteDeviceId: String, promise: Promise) {
        try {
            bridge?.startAsClient(remoteDeviceId)
            promise.resolve(true)
        } catch (e: Throwable) {
            promise.reject("START_CLIENT_ERROR", e.message)
        }
    }

    @ReactMethod
    fun createOffer(targetDeviceId: String, promise: Promise) {
        try {
            bridge?.createOfferToPeer(targetDeviceId)
            promise.resolve(true)
        } catch (e: Throwable) {
            promise.reject("CREATE_OFFER_ERROR", e.message)
        }
    }

    @ReactMethod
    fun handleRemoteOffer(sdp: String, promise: Promise) {
        try {
            bridge?.handleRemoteOffer(sdp)
            promise.resolve(true)
        } catch (e: Throwable) {
            promise.reject("REMOTE_OFFER_ERROR", e.message)
        }
    }

    @ReactMethod
    fun handleRemoteAnswer(sdp: String, promise: Promise) {
        try {
            bridge?.handleRemoteAnswer(sdp)
            promise.resolve(true)
        } catch (e: Throwable) {
            promise.reject("REMOTE_ANSWER_ERROR", e.message)
        }
    }

    @ReactMethod
    fun handleRemoteIce(candidate: ReadableMap, promise: Promise) {
        try {
            val json = JSONObject().apply {
                put("candidate", candidate.getString("candidate") ?: "")
                put("sdpMid", if (candidate.hasKey("sdpMid") && !candidate.isNull("sdpMid")) candidate.getString("sdpMid") else "0")
                put("sdpMLineIndex", if (candidate.hasKey("sdpMLineIndex") && !candidate.isNull("sdpMLineIndex")) candidate.getInt("sdpMLineIndex") else 0)
            }
            bridge?.handleRemoteIce(json)
            promise.resolve(true)
        } catch (e: Throwable) {
            promise.reject("REMOTE_ICE_ERROR", e.message)
        }
    }

    @ReactMethod
    fun sendTouch(action: Int, nx: Int, ny: Int) {
        val packet = when (action) {
            0 -> byteArrayOf(
                0x01.toByte(), 0x10.toByte(),
                (nx and 0xff).toByte(), ((nx shr 8) and 0xff).toByte(),
                (ny and 0xff).toByte(), ((ny shr 8) and 0xff).toByte()
            )
            1 -> byteArrayOf(
                0x01.toByte(), 0x11.toByte(),
                0.toByte(), 1.toByte(),
                (nx and 0xff).toByte(), ((nx shr 8) and 0xff).toByte(),
                (ny and 0xff).toByte(), ((ny shr 8) and 0xff).toByte()
            )
            else -> byteArrayOf(
                0x01.toByte(), 0x11.toByte(),
                0.toByte(), 0.toByte(),
                (nx and 0xff).toByte(), ((nx shr 8) and 0xff).toByte(),
                (ny and 0xff).toByte(), ((ny shr 8) and 0xff).toByte()
            )
        }
        bridge?.sendControlPayload(packet)
    }

    @ReactMethod
    fun sendControlBase64(base64Payload: String) {
        try {
            val bytes = Base64.decode(base64Payload, Base64.NO_WRAP)
            bridge?.sendControlPayload(bytes)
        } catch (_: Exception) {}
    }

    @ReactMethod
    fun sendFileBase64(base64Chunk: String, promise: Promise) {
        try {
            val bytes = Base64.decode(base64Chunk, Base64.NO_WRAP)
            val ok = bridge?.sendFileBinary(bytes) ?: false
            promise.resolve(ok)
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun getFilesBufferedAmount(promise: Promise) {
        promise.resolve((bridge?.getFilesBufferedAmount() ?: 0L).toDouble())
    }

    @ReactMethod
    fun isFilesChannelOpen(promise: Promise) {
        promise.resolve(bridge?.isFilesChannelOpen() ?: false)
    }

    @ReactMethod
    fun pickFile(promise: Promise) {
        val activity = reactContext.currentActivity
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "Current activity is null")
            return
        }
        pendingPickPromise?.resolve(null)
        pendingPickPromise = promise
        try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
            }
            activity.startActivityForResult(intent, REQUEST_PICK_FILE)
        } catch (e: Throwable) {
            pendingPickPromise = null
            promise.reject("PICK_INTENT_ERROR", e.message)
        }
    }

    @ReactMethod
    fun saveFileToDownloads(fileName: String, base64Data: String, promise: Promise) {
        Thread {
            try {
                val safeName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "darpan_file" }
                val bytes = Base64.decode(base64Data, Base64.NO_WRAP)
                val ext = safeName.substringAfterLast('.', "").lowercase()
                val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, safeName)
                        put(MediaStore.Downloads.MIME_TYPE, mime)
                        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Darpan")
                        put(MediaStore.Downloads.IS_PENDING, 1)
                    }
                    val resolver = reactContext.contentResolver
                    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                        ?: throw IllegalStateException("Failed to create MediaStore download entry")
                    resolver.openOutputStream(uri)?.use { it.write(bytes) }
                        ?: throw IllegalStateException("Failed to open output stream")
                    values.clear()
                    values.put(MediaStore.Downloads.IS_PENDING, 0)
                    resolver.update(uri, values, null, null)

                    val result = Arguments.createMap().apply {
                        putString("uri", uri.toString())
                        putString("displayPath", "Downloads/Darpan/" + safeName)
                    }
                    promise.resolve(result)
                } else {
                    @Suppress("DEPRECATION")
                    val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Darpan")
                    if (!dir.exists()) dir.mkdirs()
                    val outFile = File(dir, safeName)
                    FileOutputStream(outFile).use { it.write(bytes) }
                    val result = Arguments.createMap().apply {
                        putString("uri", Uri.fromFile(outFile).toString())
                        putString("displayPath", outFile.absolutePath)
                    }
                    promise.resolve(result)
                }
            } catch (e: Throwable) {
                promise.reject("SAVE_ERROR", e.message ?: "Failed saving file")
            }
        }.start()
    }

    @ReactMethod
    fun openSavedFile(uriString: String, promise: Promise) {
        try {
            val uri = Uri.parse(uriString)
            val mime = reactContext.contentResolver.getType(uri) ?: "*/*"
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, mime)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Throwable) {
            promise.reject("OPEN_ERROR", e.message ?: "No app found to open this file")
        }
    }

    @ReactMethod
    fun isAccessibilityGranted(promise: Promise) {
        promise.resolve(DarpanAccessibilityService.instance != null)
    }

    @ReactMethod
    fun openAccessibilitySettings() {
        val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK
        }
        reactContext.startActivity(intent)
    }

    @ReactMethod
    fun stopSession() {
        bridge?.stop()
        DarpanScreenCaptureService.stop(reactContext)
    }

    @ReactMethod
    fun startClipboardListener() {
        mainHandler.post {
            if (clipboardListenerRegistered) return@post
            try {
                val cm = reactContext.getSystemService(ClipboardManager::class.java)
                cm?.addPrimaryClipChangedListener(clipChangedListener)
                clipboardListenerRegistered = true
            } catch (e: Throwable) {
                Log.w(TAG, "startClipboardListener failed", e)
            }
        }
    }

    @ReactMethod
    fun stopClipboardListener() {
        mainHandler.post {
            if (!clipboardListenerRegistered) return@post
            try {
                val cm = reactContext.getSystemService(ClipboardManager::class.java)
                cm?.removePrimaryClipChangedListener(clipChangedListener)
            } catch (_: Throwable) {}
            clipboardListenerRegistered = false
        }
    }

    @ReactMethod
    fun readClipboardIfChanged(promise: Promise) {
        mainHandler.post {
            try {
                val payload = readCurrentClipboardPayload()
                promise.resolve(payload)
            } catch (e: Throwable) {
                promise.resolve(null)
            }
        }
    }

    @ReactMethod
    fun setClipboard(kind: String, value: String, promise: Promise) {
        Thread {
            try {
                val cm = reactContext.getSystemService(ClipboardManager::class.java)
                if (cm == null) {
                    promise.resolve(false)
                    return@Thread
                }
                if (kind == "text") {
                    val bytes = value.toByteArray(Charsets.UTF_8)
                    val sha = sha256Hex(bytes)
                    lastAppliedClipSha = sha
                    lastEmittedClipSha = sha
                    mainHandler.post {
                        cm.setPrimaryClip(ClipData.newPlainText("Darpan", value))
                        promise.resolve(true)
                    }
                } else if (kind == "image") {
                    val bytes = Base64.decode(value, Base64.NO_WRAP)
                    val sha = sha256Hex(bytes)
                    lastAppliedClipSha = sha
                    lastEmittedClipSha = sha

                    val clipDir = File(reactContext.cacheDir, "clipboard")
                    if (!clipDir.exists()) clipDir.mkdirs()
                    val clipFile = File(clipDir, "darpan_clip.png")
                    FileOutputStream(clipFile).use { it.write(bytes) }

                    val authority = reactContext.packageName + ".darpan.fileprovider"
                    val uri = FileProvider.getUriForFile(reactContext, authority, clipFile)
                    mainHandler.post {
                        cm.setPrimaryClip(ClipData.newUri(reactContext.contentResolver, "Darpan Image", uri))
                        promise.resolve(true)
                    }
                } else {
                    promise.resolve(false)
                }
            } catch (e: Throwable) {
                Log.w(TAG, "setClipboard error", e)
                promise.resolve(false)
            }
        }.start()
    }

    private fun emitClipboardIfChanged() {
        try {
            val map = readCurrentClipboardPayload() ?: return
            sendEvent("onClipboardChanged", map)
        } catch (e: Throwable) {
            Log.w(TAG, "emitClipboardIfChanged error", e)
        }
    }

    private fun readCurrentClipboardPayload(): WritableMap? {
        val cm = reactContext.getSystemService(ClipboardManager::class.java) ?: return null
        val clip = cm.primaryClip ?: return null
        if (clip.itemCount <= 0) return null
        val desc = clip.description
        val item = clip.getItemAt(0)

        // Check image URI first
        val itemUri = item.uri
        if (itemUri != null) {
            val mime = reactContext.contentResolver.getType(itemUri) ?: ""
            val hasImgMime = mime.startsWith("image/") || (desc != null && desc.hasMimeType("image/*"))
            if (hasImgMime) {
                val rawBytes = reactContext.contentResolver.openInputStream(itemUri)?.use { it.readBytes() }
                if (rawBytes != null && rawBytes.isNotEmpty() && rawBytes.size <= MAX_CLIPBOARD_IMAGE_BYTES * 2) {
                    val bmp = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size)
                    if (bmp != null) {
                        var work = bmp
                        var pngBytes = ByteArray(0)
                        for (attempt in 0..3) {
                            val baos = ByteArrayOutputStream()
                            work.compress(Bitmap.CompressFormat.PNG, 100, baos)
                            pngBytes = baos.toByteArray()
                            if (pngBytes.size <= MAX_CLIPBOARD_IMAGE_BYTES || work.width <= 320) break
                            val scaled = Bitmap.createScaledBitmap(work, work.width * 3 / 4, work.height * 3 / 4, true)
                            if (scaled !== work) {
                                work.recycle()
                                work = scaled
                            }
                        }
                        work.recycle()
                        val sha = sha256Hex(pngBytes)
                        if (sha == lastAppliedClipSha || sha == lastEmittedClipSha) return null
                        lastEmittedClipSha = sha
                        return Arguments.createMap().apply {
                            putString("kind", "image")
                            putString("base64", Base64.encodeToString(pngBytes, Base64.NO_WRAP))
                        }
                    }
                }
            }
        }

        // Fallback to plain text
        val text = item.coerceToText(reactContext)?.toString() ?: return null
        if (text.isEmpty()) return null
        val sha = sha256Hex(text.toByteArray(Charsets.UTF_8))
        if (sha == lastAppliedClipSha || sha == lastEmittedClipSha) return null
        lastEmittedClipSha = sha
        return Arguments.createMap().apply {
            putString("kind", "text")
            putString("text", text)
        }
    }

    private fun sha256Hex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        return digest.joinToString("") { "%02x".format(it) }
    }
}
`;

const PACKAGE_FILE = `package com.darpan.remote

import android.view.View
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ReactShadowNode
import com.facebook.react.uimanager.ViewManager

class DarpanPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(DarpanNativeModule(reactContext))
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<View, ReactShadowNode<*>>> {
        return emptyList()
    }
}
`;

function withDarpanNative(config) {
    // 1. Strings XML
    config = withStringsXml(config, (config) => {
        config.modResults = config.modResults || { resources: {} };
        config.modResults.resources = config.modResults.resources || {};
        const strings = config.modResults.resources.string || [];
        const addString = (name, value) => {
            if (!strings.some((s) => s.$ && s.$.name === name)) {
                strings.push({ $: { name }, _: value });
            }
        };
        addString('accessibility_service_description', 'Allows Darpan Desktop to remotely perform touch gestures.');
        addString('screen_share_notification_title', 'Darpan Screen Sharing');
        addString('screen_share_notification_text', 'Sharing screen to remote session');
        config.modResults.resources.string = strings;
        return config;
    });

    // 2. Android Manifest
    config = withAndroidManifest(config, (config) => {
        const manifest = config.modResults.manifest;
        manifest['uses-permission'] = manifest['uses-permission'] || [];

        const addPerm = (name) => {
            if (!manifest['uses-permission'].some((p) => p.$ && p.$['android:name'] === name)) {
                manifest['uses-permission'].push({ $: { 'android:name': name } });
            }
        };

        addPerm('android.permission.INTERNET');
        addPerm('android.permission.ACCESS_NETWORK_STATE');
        addPerm('android.permission.FOREGROUND_SERVICE');
        addPerm('android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION');
        addPerm('android.permission.POST_NOTIFICATIONS');

        const app = manifest.application[0];
        app.service = app.service || [];

        // Accessibility Service
        if (!app.service.some((s) => s.$ && s.$['android:name'] === '.DarpanAccessibilityService')) {
            app.service.push({
                $: {
                    'android:name': '.DarpanAccessibilityService',
                    'android:permission': 'android.permission.BIND_ACCESSIBILITY_SERVICE',
                    'android:exported': 'false',
                },
                'intent-filter': [
                    { action: [{ $: { 'android:name': 'android.accessibilityservice.AccessibilityService' } }] },
                ],
                'meta-data': [
                    { $: { 'android:name': 'android.accessibilityservice', 'android:resource': '@xml/accessibility_service_config' } },
                ],
            });
        }

        // Screen Capture Foreground Service
        if (!app.service.some((s) => s.$ && s.$['android:name'] === '.DarpanScreenCaptureService')) {
            app.service.push({
                $: {
                    'android:name': '.DarpanScreenCaptureService',
                    'android:foregroundServiceType': 'mediaProjection',
                    'android:exported': 'false',
                },
            });
        }

        // FileProvider for sharing clipboard images cleanly across Android apps
        app.provider = app.provider || [];
        if (!app.provider.some((p) => p.$ && p.$['android:authorities'] === '${applicationId}.darpan.fileprovider')) {
            app.provider.push({
                $: {
                    'android:name': 'androidx.core.content.FileProvider',
                    'android:authorities': '${applicationId}.darpan.fileprovider',
                    'android:exported': 'false',
                    'android:grantUriPermissions': 'true',
                },
                'meta-data': [
                    { $: { 'android:name': 'android.support.FILE_PROVIDER_PATHS', 'android:resource': '@xml/darpan_file_paths' } },
                ],
            });
        }

        return config;
    });

    // 3. app/build.gradle
    config = withAppBuildGradle(config, (config) => {
        const dep = "implementation 'io.getstream:stream-webrtc-android:1.1.3'";
        if (!config.modResults.contents.includes('stream-webrtc-android')) {
            config.modResults.contents += `
dependencies {
    ${dep}
}
`;
        }
        return config;
    });

    // 4. MainApplication.kt
    config = withMainApplication(config, (config) => {
        if (!config.modResults.contents.includes('DarpanPackage()')) {
            config.modResults.contents = config.modResults.contents.replace(
                'PackageList(this).packages.apply {',
                'PackageList(this).packages.apply {\n          add(DarpanPackage())'
            );
        }
        return config;
    });

    // 5. Native source files
    config = withDangerousMod(config, [
        'android',
        async (config) => {
            const resXmlDir = path.join(config.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
            if (!fs.existsSync(resXmlDir)) {
                fs.mkdirSync(resXmlDir, { recursive: true });
            }
            fs.writeFileSync(path.join(resXmlDir, 'accessibility_service_config.xml'), ACCESSIBILITY_SERVICE_XML, 'utf8');
            fs.writeFileSync(path.join(resXmlDir, 'darpan_file_paths.xml'), FILE_PATHS_XML, 'utf8');

            const kotlinDir = path.join(config.modRequest.platformProjectRoot, 'app', 'src', 'main', 'java', 'com', 'darpan', 'remote');
            if (!fs.existsSync(kotlinDir)) {
                fs.mkdirSync(kotlinDir, { recursive: true });
            }
            fs.writeFileSync(path.join(kotlinDir, 'DarpanAccessibilityService.kt'), ACCESSIBILITY_KOTLIN_SERVICE, 'utf8');
            fs.writeFileSync(path.join(kotlinDir, 'DarpanScreenCaptureService.kt'), SCREEN_CAPTURE_SERVICE, 'utf8');
            fs.writeFileSync(path.join(kotlinDir, 'DarpanWebRtcBridge.kt'), WEBRTC_BRIDGE, 'utf8');
            fs.writeFileSync(path.join(kotlinDir, 'DarpanNativeModule.kt'), NATIVE_MODULE, 'utf8');
            fs.writeFileSync(path.join(kotlinDir, 'DarpanPackage.kt'), PACKAGE_FILE, 'utf8');

            return config;
        },
    ]);

    return config;
}

module.exports = withDarpanNative;
