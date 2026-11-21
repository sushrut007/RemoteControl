const { withAndroidManifest, withDangerousMod, withStringsXml, withAppBuildGradle, withMainApplication } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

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

        fun performBack(): Boolean {
            val svc = instance ?: return false
            return svc.performGlobalAction(GLOBAL_ACTION_BACK)
        }

        fun performHome(): Boolean {
            val svc = instance ?: return false
            return svc.performGlobalAction(GLOBAL_ACTION_HOME)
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
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat

class DarpanScreenCaptureService : Service() {
    companion object {
        private const val TAG = "DarpanCaptureService"
        const val CHANNEL_ID = "darpan_capture_channel"
        const val NOTIFICATION_ID = 4040
        var instance: DarpanScreenCaptureService? = null
            private set

        fun start(context: Context, resultCode: Int, data: Intent) {
            val intent = Intent(context, DarpanScreenCaptureService::class.java).apply {
                putExtra("resultCode", resultCode)
                putExtra("data", data)
            }
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            } catch (e: Throwable) {
                Log.e(TAG, "startForegroundService failed", e)
            }
        }

        fun stop(context: Context) {
            try {
                context.stopService(Intent(context, DarpanScreenCaptureService::class.java))
            } catch (e: Throwable) {
                Log.w(TAG, "stopService error", e)
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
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
        } catch (e: Throwable) {
            Log.e(TAG, "startForeground in onCreate failed", e)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        super.onDestroy()
        if (instance == this) {
            instance = null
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

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.DisplayMetrics
import android.util.Log
import android.view.WindowManager
import org.json.JSONObject
import org.webrtc.*
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer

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
        fun onError(message: String)
    }

    companion object {
        private const val TAG = "DarpanWebRtcBridge"
        private const val STUN_URL = "stun:stun.l.google.com:19302"
        private const val TURN_URL = "turn:global.relay.metered.ca:80"
        private const val TURN_USER = "d452e2ad13fac882aee4ea66"
        private const val TURN_PASS = "YfzuNzZmTunlPAI3"
    }

    private val handler = Handler(Looper.getMainLooper())
    private var factory: PeerConnectionFactory? = null
    private var pc: PeerConnection? = null
    private var previewChannel: DataChannel? = null
    private var controlChannel: DataChannel? = null
    private var filesChannel: DataChannel? = null

    private var remoteDeviceId: String = ""
    private var isHost = false

    private var projection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var captureWidth = 720
    private var captureHeight = 1280
    private var captureRunning = false

    init {
        try {
            PeerConnectionFactory.initialize(
                PeerConnectionFactory.InitializationOptions.builder(context).createInitializationOptions()
            )
            val encoderFactory = DefaultVideoEncoderFactory(null, true, true)
            val decoderFactory = DefaultVideoDecoderFactory(null)
            factory = PeerConnectionFactory.builder()
                .setVideoEncoderFactory(encoderFactory)
                .setVideoDecoderFactory(decoderFactory)
                .createPeerConnectionFactory()
        } catch (e: Throwable) {
            Log.e(TAG, "Failed to initialize PeerConnectionFactory", e)
        }
    }

    fun setRemoteDeviceId(id: String) {
        remoteDeviceId = id
    }

    fun startAsHost(resultCode: Int, data: Intent) {
        try {
            stop()
            isHost = true
            val mgr = context.getSystemService(MediaProjectionManager::class.java)
            projection = mgr?.getMediaProjection(resultCode, data)

            // CRITICAL FOR ANDROID 14+: Register MediaProjection.Callback BEFORE createVirtualDisplay
            projection?.registerCallback(object : MediaProjection.Callback() {
                override fun onStop() {
                    super.onStop()
                    Log.i(TAG, "MediaProjection stopped by system")
                    stop()
                }
            }, handler)

            setupPeerConnection(asHost = true)
            createHostChannels()
            // NOTE: startPreviewCaptureLoop() is deferred to onIceConnectionChange(CONNECTED)
            // so that the previewChannel DataChannel is OPEN before frames are sent
        } catch (e: Throwable) {
            Log.e(TAG, "startAsHost failed", e)
            handler.post { listener.onError("MediaProjection error: " + (e.message ?: "Unknown error")) }
        }
    }

    private val pendingLocalCandidates = mutableListOf<IceCandidate>()
    private val pendingRemoteCandidates = mutableListOf<IceCandidate>()

    fun startAsClient(targetDeviceId: String) {
        stop()
        isHost = false
        remoteDeviceId = targetDeviceId
        setupPeerConnection(asHost = false)
        flushLocalCandidates()
    }

    fun createOfferToPeer(targetDeviceId: String) {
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
            handler.post { listener.onLocalIce(remoteDeviceId, json) }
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
            setupPeerConnection(asHost = false)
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
            val ice = IceCandidate(
                candidate.optString("sdpMid"),
                candidate.optInt("sdpMLineIndex"),
                candidate.getString("candidate")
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

    fun sendControlPayload(payload: ByteArray) {
        handler.post {
            val ch = controlChannel
            if (ch != null && ch.state() == DataChannel.State.OPEN) {
                try {
                    ch.send(DataChannel.Buffer(ByteBuffer.wrap(payload), true))
                } catch (e: Throwable) {
                    Log.w(TAG, "sendControlPayload failed: \${e.message}")
                }
            } else {
                Log.w(TAG, "sendControlPayload: channel null or not OPEN (state=\${ch?.state()})")
            }
        }
    }

    fun sendFileBinary(payload: ByteArray) {
        handler.post {
            val ch = filesChannel
            if (ch != null && ch.state() == DataChannel.State.OPEN) {
                try {
                    ch.send(DataChannel.Buffer(ByteBuffer.wrap(payload), true))
                } catch (e: Throwable) {
                    Log.w(TAG, "sendFileBinary failed: \${e.message}")
                }
            } else {
                Log.w(TAG, "sendFileBinary: channel null or not OPEN (state=\${ch?.state()})")
            }
        }
    }

    fun stop() {
        captureRunning = false
        try {
            virtualDisplay?.release()
            imageReader?.close()
            projection?.stop()
        } catch (e: Throwable) {
            Log.w(TAG, "Error stopping capture resources", e)
        }
        virtualDisplay = null
        imageReader = null
        projection = null
        try {
            previewChannel?.close()
            controlChannel?.close()
            filesChannel?.close()
            pc?.close()
        } catch (e: Throwable) {}
        previewChannel = null
        controlChannel = null
        filesChannel = null
        pc = null
    }

    private fun buildIceServers(): List<PeerConnection.IceServer> {
        val list = mutableListOf(PeerConnection.IceServer.builder(STUN_URL).createIceServer())
        val turnBuilder = PeerConnection.IceServer.builder(TURN_URL)
            .setUsername(TURN_USER)
            .setPassword(TURN_PASS)
        list.add(turnBuilder.createIceServer())
        return list
    }

    private fun setupPeerConnection(asHost: Boolean) {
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
                        handler.post {
                            listener.onConnected()
                            // Start preview capture only after ICE is connected so the
                            // previewChannel DataChannel has had time to open
                            if (isHost && !captureRunning && projection != null) {
                                Log.i(TAG, "ICE connected - starting preview capture loop")
                                startPreviewCaptureLoop()
                            }
                        }
                    }
                    PeerConnection.IceConnectionState.DISCONNECTED,
                    PeerConnection.IceConnectionState.FAILED -> {
                        handler.post { listener.onDisconnected() }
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
                handler.post { listener.onLocalIce(remoteDeviceId, json) }
            }
            override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) {}
            override fun onAddStream(stream: MediaStream?) {}
            override fun onRemoveStream(stream: MediaStream?) {}
            override fun onDataChannel(channel: DataChannel?) {
                channel ?: return
                // CRITICAL: wireDataChannel must run on main handler thread to safely
                // set channel references (controlChannel, filesChannel, previewChannel)
                // that are read on the main thread when JS calls sendControlPayload etc.
                handler.post { wireDataChannel(channel) }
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
        Log.d(TAG, "wireDataChannel: label=\$label isHost=\$isHost state=\${channel.state()}")
        when (label) {
            "darpan.preview" -> {
                previewChannel = channel
                if (isHost) {
                    // Host: start capture loop when previewChannel becomes OPEN
                    // (mirrors Desktop's previewChannelOpen → maybeStartHostCapture logic)
                    channel.registerObserver(object : DataChannel.Observer {
                        override fun onBufferedAmountChange(amount: Long) {}
                        override fun onStateChange() {
                            val state = channel.state()
                            Log.d(TAG, "previewChannel state -> $state")
                            if (state == DataChannel.State.OPEN && !captureRunning && projection != null) {
                                Log.i(TAG, "previewChannel OPEN - starting preview capture loop")
                                handler.post { startPreviewCaptureLoop() }
                            }
                        }
                        override fun onMessage(buffer: DataChannel.Buffer?) {}
                    })
                } else {
                    channel.registerObserver(object : DataChannel.Observer {
                        override fun onBufferedAmountChange(amount: Long) {}
                        override fun onStateChange() {
                            Log.d(TAG, "previewChannel state -> \${channel.state()}")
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
                Log.d(TAG, "controlChannel assigned, state=\${channel.state()}")
                channel.registerObserver(object : DataChannel.Observer {
                    override fun onBufferedAmountChange(amount: Long) {}
                    override fun onStateChange() {
                        Log.d(TAG, "controlChannel state -> \${channel.state()}")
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
                Log.d(TAG, "filesChannel assigned, state=\${channel.state()}")
                channel.registerObserver(object : DataChannel.Observer {
                    override fun onBufferedAmountChange(amount: Long) {}
                    override fun onStateChange() {
                        Log.d(TAG, "filesChannel state -> \${channel.state()}")
                    }
                    override fun onMessage(buffer: DataChannel.Buffer?) {
                        buffer ?: return
                        val bytes = ByteArray(buffer.data.remaining())
                        buffer.data.get(bytes)
                        handler.post { listener.onFileBinary(bytes) }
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
        handler.post { listener.onPreviewFrame(base64, w, h) }
    }

    private fun handleIncomingControl(bytes: ByteArray) {
        if (bytes.size < 2 || bytes[0] != 0x01.toByte()) return
        val type = bytes[1]
        val payloadBase64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
        handler.post { listener.onControlPayload(payloadBase64) }

        // If phone is host, perform accessibility gesture (must run on main/handler thread)
        if (isHost && (type == 0x10.toByte() || type == 0x11.toByte())) {
            handler.post {
                val wm = context.getSystemService(WindowManager::class.java)
                val metrics = DisplayMetrics()
                @Suppress("DEPRECATION")
                wm?.defaultDisplay?.getRealMetrics(metrics)
                val sw = metrics.widthPixels.toFloat()
                val sh = metrics.heightPixels.toFloat()

                if (type == 0x11.toByte() && bytes.size >= 8) {
                    val down = bytes[3] != 0.toByte()
                    val nx = (bytes[4].toInt() and 0xff) or ((bytes[5].toInt() and 0xff) shl 8)
                    val ny = (bytes[6].toInt() and 0xff) or ((bytes[7].toInt() and 0xff) shl 8)
                    val x = (nx.toFloat() / 65535f) * sw
                    val y = (ny.toFloat() / 65535f) * sh
                    if (!down) {
                        DarpanAccessibilityService.performClick(x, y)
                    }
                }
            }
        }
    }

    private fun startPreviewCaptureLoop() {
        try {
            val wm = context.getSystemService(WindowManager::class.java)
            val metrics = DisplayMetrics()
            @Suppress("DEPRECATION")
            wm?.defaultDisplay?.getRealMetrics(metrics)
            val screenW = if (metrics.widthPixels > 0) metrics.widthPixels else 720
            val screenH = if (metrics.heightPixels > 0) metrics.heightPixels else 1280
            captureWidth = (screenW * 0.5f).toInt().coerceAtMost(1280)
            captureHeight = (screenH * captureWidth / screenW)

            imageReader = ImageReader.newInstance(captureWidth, captureHeight, PixelFormat.RGBA_8888, 2)
            virtualDisplay = projection?.createVirtualDisplay(
                "darpan-capture",
                captureWidth,
                captureHeight,
                metrics.densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                imageReader?.surface,
                null,
                handler
            )
            captureRunning = true
            Thread {
                while (captureRunning) {
                    try {
                        val image = imageReader?.acquireLatestImage()
                        if (image != null) {
                            try {
                                sendPreviewFromImage(image)
                            } catch (e: Throwable) {
                                Log.w(TAG, "Error sending preview frame", e)
                            } finally {
                                image.close()
                            }
                        }
                    } catch (e: Throwable) {
                        Log.w(TAG, "ImageReader error", e)
                    }
                    try {
                        Thread.sleep(100)
                    } catch (e: Exception) {}
                }
            }.start()
        } catch (e: Throwable) {
            Log.e(TAG, "startPreviewCaptureLoop failed", e)
        }
    }

    private fun sendPreviewFromImage(image: android.media.Image) {
        try {
            val plane = image.planes[0]
            val buffer = plane.buffer
            val pixelStride = plane.pixelStride
            val rowStride = plane.rowStride
            val rowPadding = rowStride - pixelStride * captureWidth
            val bitmap = Bitmap.createBitmap(
                captureWidth + rowPadding / pixelStride,
                captureHeight,
                Bitmap.Config.ARGB_8888
            )
            bitmap.copyPixelsFromBuffer(buffer)
            val cropped = Bitmap.createBitmap(bitmap, 0, 0, captureWidth, captureHeight)
            bitmap.recycle()
            val jpeg = ByteArrayOutputStream()
            cropped.compress(Bitmap.CompressFormat.JPEG, 70, jpeg)
            cropped.recycle()

            val jpegBytes = jpeg.toByteArray()
            val base64Jpeg = Base64.encodeToString(jpegBytes, Base64.NO_WRAP)
            handler.post { listener.onPreviewFrame(base64Jpeg, captureWidth, captureHeight) }

            val packet = ByteArrayOutputStream()
            packet.write("DPJ1".toByteArray())
            packet.write(
                byteArrayOf(
                    (captureWidth and 0xff).toByte(),
                    ((captureWidth shr 8) and 0xff).toByte(),
                    (captureHeight and 0xff).toByte(),
                    ((captureHeight shr 8) and 0xff).toByte()
                )
            )
            packet.write(jpegBytes)
            val ch = previewChannel
            if (ch != null && ch.state() == DataChannel.State.OPEN && ch.bufferedAmount() < 1024 * 1024) {
                ch.send(DataChannel.Buffer(ByteBuffer.wrap(packet.toByteArray()), true))
            }
        } catch (e: Throwable) {
            Log.w(TAG, "sendPreviewFromImage error", e)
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
                    SessionDescription.Type.OFFER -> handler.post { listener.onLocalOffer(desc.description, remoteDeviceId) }
                    SessionDescription.Type.ANSWER -> handler.post { listener.onLocalAnswer(desc.description, remoteDeviceId) }
                    else -> {}
                }
            }
            override fun onSetSuccess() {}
            override fun onCreateFailure(error: String?) {
                handler.post { listener.onError(error ?: "SDP create error") }
            }
            override fun onSetFailure(error: String?) {
                handler.post { listener.onError(error ?: "SDP set error") }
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
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.provider.Settings
import android.util.Base64
import android.util.Log
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONObject

class DarpanNativeModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val NAME = "DarpanModule"
        private const val TAG = "DarpanNativeModule"
        private const val REQUEST_MEDIA_PROJECTION = 9021
    }

    private var bridge: DarpanWebRtcBridge? = null
    private var pendingHostPromise: Promise? = null

    private val activityListener = object : BaseActivityEventListener() {
        override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            if (requestCode == REQUEST_MEDIA_PROJECTION) {
                val promise = pendingHostPromise
                pendingHostPromise = null
                if (resultCode == Activity.RESULT_OK && data != null) {
                    try {
                        // 1. Start foreground service WITH intent data
                        DarpanScreenCaptureService.start(reactContext, resultCode, data)
                        // 2. Start WebRTC host capture
                        bridge?.startAsHost(resultCode, data)
                        promise?.resolve(true)
                    } catch (e: Throwable) {
                        Log.e(TAG, "Failed starting host screen capture", e)
                        DarpanScreenCaptureService.stop(reactContext)
                        promise?.reject("START_HOST_ERROR", e.message ?: "Failed to start capture")
                    }
                } else {
                    DarpanScreenCaptureService.stop(reactContext)
                    promise?.reject("PROJECTION_DENIED", "Screen capture permission was denied")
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
        pendingHostPromise = promise
        try {
            activity.startActivityForResult(mgr.createScreenCaptureIntent(), REQUEST_MEDIA_PROJECTION)
        } catch (e: Throwable) {
            pendingHostPromise = null
            promise.reject("CAPTURE_INTENT_ERROR", e.message)
        }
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
                put("candidate", candidate.getString("candidate"))
                put("sdpMid", candidate.getString("sdpMid"))
                put("sdpMLineIndex", candidate.getInt("sdpMLineIndex"))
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
        } catch (e: Exception) {}
    }

    @ReactMethod
    fun sendFileBase64(base64Chunk: String) {
        try {
            val bytes = Base64.decode(base64Chunk, Base64.NO_WRAP)
            bridge?.sendFileBinary(bytes)
        } catch (e: Exception) {}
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
