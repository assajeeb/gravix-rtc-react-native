// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

package com.gravitycompile.gravixrtc.audio;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import com.gravitycompile.gravixrtc.GxLog;
import com.gravitycompile.gravixrtc.processing.AudioRoutePolicy;

import com.twilio.audioswitch.AudioDevice;
import com.twilio.audioswitch.AudioDeviceManager;
import com.twilio.audioswitch.AudioFocusRequestWrapper;
import com.twilio.audioswitch.AudioSwitch;
import com.twilio.audioswitch.android.BuildWrapper;
import com.twilio.audioswitch.android.ProductionLogger;
import com.twilio.audioswitch.scanners.AudioDeviceScanner;
import com.twilio.audioswitch.scanners.Scanner;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import kotlin.Unit;
import kotlin.jvm.functions.Function2;

public class AudioSwitchManager {
    @NonNull
    private final Context context;
    @NonNull
    private final AudioManager audioManager;

    public boolean loggingEnabled;
    @NonNull
    public Function2<
            ? super List<? extends AudioDevice>,
            ? super AudioDevice,
            Unit> audioDeviceChangeListener = (devices, currentDevice) -> null;

    @NonNull
    public AudioManager.OnAudioFocusChangeListener audioFocusChangeListener = (i -> {
    });

    @NonNull
    public List<Class<? extends AudioDevice>> preferredDeviceList;

    /**
     * 0.7.0 (join speed). true (default): AudioSwitch (audio focus, MODE_IN_COMMUNICATION,
     * speaker / SCO route, device scanner) runs on one "gravix-audio-session" thread instead of
     * the main thread. Field run 2026-12-08 (QudaLive viewer join): IAudioService binder calls
     * of AudioSwitch.activate() held the main thread 478 ms ("Skipped 38 frames") right as the
     * room screen opened, and React Native's JS timers (Choreographer, main thread) stalled with
     * it, including the core's 20 ms negotiate debounce. false = the 0.6.x behaviour (all on the
     * main thread): the one-flag rollback. Read once per manager: set it before React Native
     * creates the GravixRtc module (Application.onCreate, next to GravixRtc.setup).
     */
    public static volatile boolean useAudioThread = true;

    private static HandlerThread sharedAudioThread;

    /** One thread for every manager (a React Native reload builds a new manager). */
    private static synchronized Looper audioSessionLooper() {
        if (sharedAudioThread == null) {
            sharedAudioThread = new HandlerThread("gravix-audio-session");
            sharedAudioThread.start();
        }
        return sharedAudioThread.getLooper();
    }

    private final boolean onAudioThread = useAudioThread;

    // AudioSwitch is not threadsafe, so all calls are made on this handler's thread (the audio
    // session thread, or the main thread when useAudioThread is false).
    private final Handler handler =
            new Handler(onAudioThread ? audioSessionLooper() : Looper.getMainLooper());

    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    /** Mode switches asked for from another thread, run on the handler's thread in order. */
    private final ConcurrentLinkedQueue<Runnable> pendingSync = new ConcurrentLinkedQueue<>();

    /** Longest a caller waits for a mode switch on the audio session thread. */
    private static final long SYNC_WAIT_MS = 3000;

    /**
     * Handler thread: runs the queued mode switches. Also first thing in start / stop, whose
     * removeCallbacksAndMessages may have dropped the posted drain.
     */
    private void drainPendingSync() {
        Runnable r;
        while ((r = pendingSync.poll()) != null) r.run();
    }

    /**
     * Audio focus changes reach the app's listener on the main thread, as in 0.6.x (the focus
     * request is made on the audio session thread now).
     */
    private final AudioManager.OnAudioFocusChangeListener focusRelay = change -> {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            audioFocusChangeListener.onAudioFocusChange(change);
        } else {
            mainHandler.post(() -> audioFocusChangeListener.onAudioFocusChange(change));
        }
    };

    /**
     * The AudioSwitch of a session. On the audio session thread its device scanner reports on
     * that thread too (the 4-argument constructor pins the scanner to the main looper, which
     * would race with the calls made here); with the rollback, the 0.6.x constructor.
     */
    private AudioSwitch newAudioSwitch() {
        if (!onAudioThread) {
            return new AudioSwitch(context, loggingEnabled, audioFocusChangeListener, preferredDeviceList);
        }
        // what AudioSwitch(context, loggingEnabled, listener, list) builds, with our handler
        ProductionLogger logger = new ProductionLogger(loggingEnabled);
        AudioDeviceManager deviceManager = new AudioDeviceManager(
                context, logger, audioManager, new BuildWrapper(), new AudioFocusRequestWrapper(), focusRelay);
        return new AudioSwitch(
                context,
                focusRelay,
                logger,
                preferredDeviceList,
                audioManager,
                deviceManager,
                handler,
                new AudioDeviceScanner(audioManager, handler));
    }

    /**
     * 0.6.1: keeps a wired headset selected when the phone replaces its
     * "headphones" entry with a "headset" one (mic detected after plug-in, seen
     * on a Redmi Note 11). AudioSwitch treats that removal as an unplug and
     * falls back to the speaker; see AudioRoutePolicy.wiredStillConnectedAfterRemoval.
     */
    private final AudioDeviceCallback wiredRecheck = new AudioDeviceCallback() {
        @Override
        public void onAudioDevicesRemoved(AudioDeviceInfo[] removed) {
            boolean wiredRemoved = false;
            for (AudioDeviceInfo d : removed) {
                if (AudioRoutePolicy.INSTANCE.isAudioSwitchWired(d.getType())) wiredRemoved = true;
            }
            // after AudioSwitch's own scanner has handled the same removal
            if (wiredRemoved) handler.postDelayed(() -> recheckWired(), 300);
        }
    };

    /** True while any output AudioSwitch counts as its WiredHeadset is connected. */
    private boolean wiredOutputConnected() {
        AudioDeviceInfo[] outs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
        int[] outTypes = new int[outs.length];
        for (int i = 0; i < outs.length; i++) outTypes[i] = outs[i].getType();
        for (int t : outTypes) {
            if (AudioRoutePolicy.INSTANCE.isAudioSwitchWired(t)) return true;
        }
        return false;
    }

    /**
     * 0.6.1: AudioSwitch's scanner reports "WiredHeadset disconnected" when the
     * phone swaps its headphones entry for a headset entry; it would route to
     * the speaker for about a second. Drop that report while a wired output is
     * still connected, so the route never leaves the headset. A real unplug
     * (no wired output left) passes through unchanged.
     */
    private void guardWiredDisconnect(AudioSwitch sw) {
        try {
            Scanner scanner = sw.getDeviceScanner$audioswitch_release();
            if (!(scanner instanceof AudioDeviceScanner)) return;
            AudioDeviceScanner ads = (AudioDeviceScanner) scanner;
            Scanner.Listener inner = ads.getListener$audioswitch_release();
            if (inner == null) return;
            ads.setListener$audioswitch_release(new Scanner.Listener() {
                @Override
                public void onDeviceConnected(@NonNull AudioDevice device) {
                    inner.onDeviceConnected(device);
                }

                @Override
                public void onDeviceDisconnected(@NonNull AudioDevice device) {
                    if (device instanceof AudioDevice.WiredHeadset && wiredOutputConnected()) return;
                    inner.onDeviceDisconnected(device);
                }
            });
        } catch (Throwable ignored) {
            // another AudioSwitch build: the recheck below still repairs the route
        }
    }

    private void recheckWired() {
        AudioSwitch sw = audioSwitch;
        if (sw == null) return;
        boolean switchHasWired = false;
        for (AudioDevice d : sw.getAvailableAudioDevices()) {
            if (d instanceof AudioDevice.WiredHeadset) switchHasWired = true;
        }
        boolean wiredNow = wiredOutputConnected();
        if (wiredNow && !switchHasWired) {
            // the swap was seen as an unplug: tell AudioSwitch the headset is still in
            sw.onDeviceConnected(new AudioDevice.WiredHeadset());
        } else if (!wiredNow && switchHasWired) {
            // a real unplug the guard held back: let AudioSwitch re-route
            sw.onDeviceDisconnected(new AudioDevice.WiredHeadset());
        }
    }

    @Nullable
    private volatile AudioSwitch audioSwitch; // written on the handler thread, read anywhere

    /**
     * When true, AudioSwitchHandler will request audio focus on start and abandon on stop.
     *
     * Defaults to true.
     */
    private boolean manageAudioFocus = true;

    /**
     * The audio focus mode to use while started.
     *
     * Defaults to [AudioManager.AUDIOFOCUS_GAIN].
     */
    private int focusMode = AudioManager.AUDIOFOCUS_GAIN;

    /**
     * The audio mode to use while started.
     *
     * Defaults to AudioManager.MODE_IN_COMMUNICATION.
     */
    private int audioMode = AudioManager.MODE_IN_COMMUNICATION;

    /**
     * The audio stream type to use when requesting audio focus on pre-O devices.
     *
     * Defaults to [AudioManager.STREAM_VOICE_CALL].
     *
     * Refer to this [compatibility table](https://source.android.com/docs/core/audio/attributes#compatibility)
     * to ensure that your values match between android versions.
     *
     * Note: Manual audio routing may not work appropriately when using non-default values.
     */
    private int audioStreamType = AudioManager.STREAM_VOICE_CALL;

    /**
     * The audio attribute usage type to use when requesting audio focus on devices O and beyond.
     *
     * Defaults to [AudioAttributes.USAGE_VOICE_COMMUNICATION].
     *
     * Refer to this [compatibility table](https://source.android.com/docs/core/audio/attributes#compatibility)
     * to ensure that your values match between android versions.
     *
     * Note: Manual audio routing may not work appropriately when using non-default values.
     */
    private int audioAttributeUsageType = AudioAttributes.USAGE_VOICE_COMMUNICATION;

    /**
     * The audio attribute content type to use when requesting audio focus on devices O and beyond.
     *
     * Defaults to [AudioAttributes.CONTENT_TYPE_SPEECH].
     *
     * Refer to this [compatibility table](https://source.android.com/docs/core/audio/attributes#compatibility)
     * to ensure that your values match between android versions.
     *
     * Note: Manual audio routing may not work appropriately when using non-default values.
     */
    private int audioAttributeContentType = AudioAttributes.CONTENT_TYPE_SPEECH;

    /**
     * On certain Android devices, audio routing does not function properly and bluetooth microphones will not work
     * unless audio mode is set to [AudioManager.MODE_IN_COMMUNICATION] or [AudioManager.MODE_IN_CALL].
     *
     * AudioSwitchManager by default will not handle audio routing in those cases to avoid audio issues.
     *
     * If this set to true, AudioSwitchManager will attempt to do audio routing, though behavior is undefined.
     */
    private boolean forceHandleAudioRouting = false;

    public AudioSwitchManager(@NonNull Context context) {
        this.context = context;
        this.audioManager = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);

        preferredDeviceList = new ArrayList<>();
        preferredDeviceList.add(AudioDevice.BluetoothHeadset.class);
        preferredDeviceList.add(AudioDevice.WiredHeadset.class);
        preferredDeviceList.add(AudioDevice.Speakerphone.class);
        preferredDeviceList.add(AudioDevice.Earpiece.class);
    }

    /** Recordable room audio: the SDK set the audio mode itself (no AudioSwitch session). */
    private boolean ownsMode = false;
    private int modeBeforeOwn = AudioManager.MODE_NORMAL;

    /** The device's audio mode now (AudioManager.getMode()). */
    public int currentAudioMode() {
        return audioManager.getMode();
    }

    /** Gives back a mode the SDK set (before AudioSwitch takes over, or on stop). Handler thread. */
    private void releaseOwnedMode() {
        if (!ownsMode) return;
        ownsMode = false;
        releaseOwnedRoute();
        if (audioManager.getMode() == AudioManager.MODE_IN_COMMUNICATION) {
            audioManager.setMode(modeBeforeOwn);
        }
    }

    // ---- route while the SDK owns the call mode (no AudioSwitch session) ----
    // In MODE_IN_COMMUNICATION with no route chosen the phone plays on the earpiece (phone run
    // 2026-12-08); a live-room host hears the room from the speaker, a headset or Bluetooth.

    private boolean ownsRoute = false;
    private boolean speakerBeforeOwn = false;
    private boolean scoStarted = false;

    private final AudioDeviceCallback ownedRouteWatch = new AudioDeviceCallback() {
        @Override
        public void onAudioDevicesAdded(AudioDeviceInfo[] added) {
            handler.post(() -> { if (ownsMode && audioSwitch == null) applyOwnedRoute(); });
        }

        @Override
        public void onAudioDevicesRemoved(AudioDeviceInfo[] removed) {
            handler.post(() -> { if (ownsMode && audioSwitch == null) applyOwnedRoute(); });
        }
    };

    /** Handler thread, while the SDK owns MODE_IN_COMMUNICATION. */
    private void applyOwnedRoute() {
        try {
            if (!ownsRoute) {
                speakerBeforeOwn = audioManager.isSpeakerphoneOn();
                audioManager.registerAudioDeviceCallback(ownedRouteWatch, handler);
                ownsRoute = true;
            }
            if (android.os.Build.VERSION.SDK_INT >= 31) {
                List<AudioDeviceInfo> devices = audioManager.getAvailableCommunicationDevices();
                int[] types = new int[devices.size()];
                for (int i = 0; i < types.length; i++) types[i] = devices.get(i).getType();
                int pick = GxPlayoutProfile.Companion.pickCommunicationDevice(types);
                if (pick >= 0) audioManager.setCommunicationDevice(devices.get(pick));
            } else {
                AudioDeviceInfo[] outs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
                int[] types = new int[outs.length];
                for (int i = 0; i < outs.length; i++) types[i] = outs[i].getType();
                LegacyRoute route = GxPlayoutProfile.Companion.legacyRoute(types);
                audioManager.setSpeakerphoneOn(route.getSpeakerOn());
                if (route.getStartSco() && !scoStarted) {
                    audioManager.startBluetoothSco();
                    audioManager.setBluetoothScoOn(true);
                    scoStarted = true;
                } else if (!route.getStartSco() && scoStarted) {
                    stopSco();
                }
            }
        } catch (Throwable ignored) {
            // routing stays as the system picks it
        }
    }

    private void stopSco() {
        scoStarted = false;
        try {
            audioManager.setBluetoothScoOn(false);
            audioManager.stopBluetoothSco();
        } catch (Throwable ignored) {
        }
    }

    /** Handler thread: undoes [applyOwnedRoute] (mic left, rooms left, AudioSwitch takes over). */
    private void releaseOwnedRoute() {
        if (!ownsRoute) return;
        ownsRoute = false;
        try {
            audioManager.unregisterAudioDeviceCallback(ownedRouteWatch);
            if (android.os.Build.VERSION.SDK_INT >= 31) {
                audioManager.clearCommunicationDevice();
            } else {
                if (scoStarted) stopSco();
                audioManager.setSpeakerphoneOn(speakerBeforeOwn);
            }
        } catch (Throwable ignored) {
        }
    }

    private static final String TAG = "GravixAudio";

    /** Session log line (GxLog, SDK log level): thread, audio thread flag, selected device. */
    private void logSession(String what) {
        if (!GxLog.INSTANCE.allows(GxLog.INFO)) return;
        AudioSwitch sw = audioSwitch;
        AudioDevice d = sw != null ? sw.getSelectedAudioDevice() : null;
        GxLog.INSTANCE.i(TAG, what + " thread=" + Thread.currentThread().getName()
                + " useAudioThread=" + onAudioThread
                + " selected=" + (d != null ? d.getClass().getSimpleName() : "none")
                + " mode=" + audioManager.getMode(), null);
    }

    /** Device list / selection changes: logged, then the app's listener. */
    private final Function2<List<? extends AudioDevice>, AudioDevice, Unit> loggingDeviceListener =
            (devices, selected) -> {
                if (GxLog.INSTANCE.allows(GxLog.INFO)) {
                    StringBuilder names = new StringBuilder();
                    for (AudioDevice d : devices) {
                        if (names.length() > 0) names.append(',');
                        names.append(d.getClass().getSimpleName());
                    }
                    GxLog.INSTANCE.i(TAG, "devices [" + names + "] selected="
                            + (selected != null ? selected.getClass().getSimpleName() : "none")
                            + " thread=" + Thread.currentThread().getName(), null);
                }
                scheduleRouteVerify();
                return audioDeviceChangeListener.invoke(devices, selected);
            };

    // ---- 0.7.1: stuck-speaker repair (Android 12+) ----
    // AudioSwitch turns the speaker on and, a few ms later, off when it picks a wired headset.
    // On Android 12+ setSpeakerphoneOn() is queued in AudioDeviceBroker: an "off" handled before
    // the queued "on" is dropped (no speaker client yet), so the speaker stays on while the
    // headset is plugged in (Redmi Note 11, Android 13: 1 of 4 viewer joins, 2026-12-08;
    // QudaLive Redmi 10 "intermittent"). Re-check after the queue has run and repeat the "off".
    // Rollback: GravixRtc.setup(routeVerify = false) in MainApplication.
    public static volatile boolean routeVerifyEnabled = true;

    private final Runnable routeVerify = () -> verifyRoute(false);
    private final Runnable routeVerifyLast = () -> verifyRoute(true);
    /** setCommunicationDevice() was used by the repair: cleared on stop. */
    private boolean repairSetDevice = false;

    private void scheduleRouteVerify() {
        if (!routeVerifyEnabled || android.os.Build.VERSION.SDK_INT < 31) return;
        handler.removeCallbacks(routeVerify);
        handler.removeCallbacks(routeVerifyLast);
        handler.postDelayed(routeVerify, 400);
        handler.postDelayed(routeVerifyLast, 1200);
    }

    /** Handler thread. First pass repeats the "off"; the last pass picks the device itself. */
    private void verifyRoute(boolean last) {
        if (android.os.Build.VERSION.SDK_INT < 31) return;
        AudioSwitch sw = audioSwitch;
        if (sw == null) return;
        AudioDevice sel = sw.getSelectedAudioDevice();
        if (sel == null || sel instanceof AudioDevice.Speakerphone) return;
        try {
            AudioDeviceInfo cur = audioManager.getCommunicationDevice();
            if (cur == null || cur.getType() != AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) return;
            if (!last) {
                audioManager.setSpeakerphoneOn(false);
            } else {
                for (AudioDeviceInfo d : audioManager.getAvailableCommunicationDevices()) {
                    int t = d.getType();
                    boolean match = sel instanceof AudioDevice.WiredHeadset ? (t == 3 || t == 4 || t == 22)
                            : sel instanceof AudioDevice.BluetoothHeadset ? (t == 7 || t == 26)
                            : sel instanceof AudioDevice.Earpiece && t == 1;
                    if (match) {
                        audioManager.setCommunicationDevice(d);
                        repairSetDevice = true;
                        break;
                    }
                }
            }
            if (GxLog.INSTANCE.allows(GxLog.INFO)) {
                GxLog.INSTANCE.i(TAG, "route repaired (" + (last ? "device" : "speaker off")
                        + "): speaker stuck while selected=" + sel.getClass().getSimpleName(), null);
            }
        } catch (Throwable ignored) {
        }
    }

    private void clearRepair() {
        handler.removeCallbacks(routeVerify);
        handler.removeCallbacks(routeVerifyLast);
        if (repairSetDevice && android.os.Build.VERSION.SDK_INT >= 31) {
            try {
                audioManager.clearCommunicationDevice();
            } catch (Throwable ignored) {
            }
        }
        repairSetDevice = false;
    }

    private void startNow() {
        // AudioSwitch saves the current mode to restore on stop: not ours
        releaseOwnedMode();
        audioSwitch = newAudioSwitch();
        audioSwitch.setManageAudioFocus(manageAudioFocus);
        audioSwitch.setFocusMode(focusMode);
        audioSwitch.setAudioMode(audioMode);
        audioSwitch.setAudioStreamType(audioStreamType);
        audioSwitch.setAudioAttributeContentType(audioAttributeContentType);
        audioSwitch.setAudioAttributeUsageType(audioAttributeUsageType);
        audioSwitch.setForceHandleAudioRouting(forceHandleAudioRouting);
        audioSwitch.start(loggingDeviceListener);
        logSession("start");
        guardWiredDisconnect(audioSwitch);
        audioSwitch.activate();
        logSession("activate");
        audioManager.registerAudioDeviceCallback(wiredRecheck, handler);
    }

    /** Handler thread: stops the running session, if any. */
    private void stopNow() {
        clearRepair();
        releaseOwnedMode();
        audioManager.unregisterAudioDeviceCallback(wiredRecheck);
        logSession("stop");
        if (audioSwitch != null) {
            audioSwitch.stop();
        }
        audioSwitch = null;
    }

    public void start() {
        if (onAudioThread) {
            // 0.7.0: decided on the audio session thread, in call order with stop(): a start
            // right after a stop is no longer skipped while the stop is still queued
            handler.removeCallbacksAndMessages(null);
            pendingSync.add(() -> {
                if (audioSwitch != null) {
                    logSession("start skipped (session running)");
                    return;
                }
                startNow();
            });
            handler.postAtFrontOfQueue(this::drainPendingSync);
            return;
        }
        // main-looper path (rollback): unchanged
        if (audioSwitch == null) {
            handler.removeCallbacksAndMessages(null);
            handler.postAtFrontOfQueue(() -> {
                drainPendingSync();
                startNow();
            });
        } else {
            logSession("start skipped (session running)");
        }
    }

    public void stop() {
        handler.removeCallbacksAndMessages(null);
        if (onAudioThread) {
            pendingSync.add(this::stopNow);
            handler.postAtFrontOfQueue(this::drainPendingSync);
            return;
        }
        handler.postAtFrontOfQueue(() -> {
            drainPendingSync();
            stopNow();
        });
    }

    public void setMicrophoneMute(boolean mute) {
        audioManager.setMicrophoneMute(mute);
    }

    @Nullable
    public AudioDevice selectedAudioDevice() {
        AudioSwitch audioSwitchTemp = audioSwitch;
        if (audioSwitchTemp != null) {
            return audioSwitchTemp.getSelectedAudioDevice();
        } else {
            return null;
        }
    }

    @NonNull
    public List<AudioDevice> availableAudioDevices() {
        AudioSwitch audioSwitchTemp = audioSwitch;
        if (audioSwitchTemp != null) {
            return audioSwitchTemp.getAvailableAudioDevices();
        } else {
            return Collections.emptyList();
        }
    }

    public void selectAudioOutput(@NonNull Class<? extends AudioDevice> audioDeviceClass) {
        handler.post(() -> {
            if (audioSwitch != null) {
                List<AudioDevice> devices = availableAudioDevices();
                AudioDevice audioDevice = null;

                for (AudioDevice device : devices) {
                    if (device.getClass().equals(audioDeviceClass)) {
                        audioDevice = device;
                        break;
                    }
                }

                if (audioDevice != null) {
                    audioSwitch.selectDevice(audioDevice);
                }
            }
        });
    }

    public void enableSpeakerphone(boolean enable) {
        if (enable) {
            audioManager.setSpeakerphoneOn(true);
        } else {
            audioManager.setSpeakerphoneOn(false);
        }
    }

    public void selectAudioOutput(@Nullable AudioDeviceKind kind) {
        if (kind != null) {
            selectAudioOutput(kind.audioDeviceClass);
        }
    }

    public void setManageAudioFocus(boolean manage) {
        this.manageAudioFocus = manage;
        if (audioSwitch != null) {
            Objects.requireNonNull(audioSwitch).setManageAudioFocus(this.manageAudioFocus);
        }
    }

    public void setFocusMode(int focusMode) {
        this.focusMode = focusMode;
        if (audioSwitch != null) {
            Objects.requireNonNull(audioSwitch).setFocusMode(this.focusMode);
        }
    }

    public void setAudioMode(int audioMode) {
        this.audioMode = audioMode;
        if (audioSwitch != null) {
            Objects.requireNonNull(audioSwitch).setAudioMode(this.audioMode);
        }
    }

    public void setAudioStreamType(int streamType) {
        this.audioStreamType = streamType;
        if (audioSwitch != null) {
            Objects.requireNonNull(audioSwitch).setAudioStreamType(this.audioStreamType);
        }
    }

    public void setAudioAttributesUsageType(int usageType) {
        this.audioAttributeUsageType = usageType;
        if (audioSwitch != null) {
            Objects.requireNonNull(audioSwitch).setAudioAttributeUsageType(this.audioAttributeUsageType);
        }
    }

    public void setAudioAttributesContentType(int contentType) {
        this.audioAttributeContentType = contentType;
        if (audioSwitch != null) {
            Objects.requireNonNull(audioSwitch).setAudioAttributeContentType(this.audioAttributeContentType);
        }
    }

    /**
     * Recordable room audio (0.6.3): moves the session to another audio mode / focus usage /
     * content / stream type NOW. Called on the main thread (GravixRtcModule). While started,
     * the switch is re-activated (deactivate + activate) so the new mode, focus request and
     * route apply at once; AudioSwitch's setters only store them for the next activate. In
     * MODE_NORMAL AudioSwitch leaves routing to the system (media route: speaker, wired or
     * Bluetooth A2DP; no earpiece). The playout AudioTrack is the caller's (GravixRtcModule).
     *
     * 0.7.0: with {@link #useAudioThread} the switch runs on the audio session thread and this
     * call waits for it (at most {@link #SYNC_WAIT_MS}), so the caller's playout switch still
     * comes after the mode. Rethrows what the switch threw.
     */
    public void applyModeProfileOnMainThread(
            int mode, int usageType, int contentType, int streamType, boolean forceMode) {
        if (!onAudioThread || Looper.myLooper() == handler.getLooper()) {
            applyModeProfileNow(mode, usageType, contentType, streamType, forceMode);
            return;
        }
        final CountDownLatch done = new CountDownLatch(1);
        final Throwable[] failed = new Throwable[1];
        pendingSync.add(() -> {
            try {
                applyModeProfileNow(mode, usageType, contentType, streamType, forceMode);
            } catch (Throwable t) {
                failed[0] = t;
            } finally {
                done.countDown();
            }
        });
        handler.post(this::drainPendingSync);
        boolean finished = false;
        try {
            finished = done.await(SYNC_WAIT_MS, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        if (!finished) {
            GxLog.INSTANCE.w(TAG, "mode switch wait timed out after " + SYNC_WAIT_MS
                    + " ms (mode " + mode + "): it runs later on the audio thread", null);
        }
        if (finished && failed[0] != null) throw new RuntimeException(failed[0]);
    }

    /** {@link #applyModeProfileOnMainThread} on the handler's thread. */
    private void applyModeProfileNow(
            int mode, int usageType, int contentType, int streamType, boolean forceMode) {
        boolean changed = audioMode != mode || audioAttributeUsageType != usageType
                || audioAttributeContentType != contentType || audioStreamType != streamType;
        audioMode = mode;
        audioAttributeUsageType = usageType;
        audioAttributeContentType = contentType;
        audioStreamType = streamType;
        AudioSwitch sw = audioSwitch;
        if (sw == null) {
            // no session started by the app: the SDK sets (and later gives back) the mode itself
            ModeStep step = GxPlayoutProfile.Companion.modeStep(
                    mode, forceMode, audioManager.getMode(), ownsMode, modeBeforeOwn);
            boolean owned = ownsMode;
            if (owned && !step.getOwns()) releaseOwnedRoute(); // route back before the mode
            if (step.getSetMode() != null) audioManager.setMode(step.getSetMode());
            ownsMode = step.getOwns();
            modeBeforeOwn = step.getBefore();
            // the call mode is ours: choose the route too (never the earpiece)
            if (ownsMode) applyOwnedRoute();
            return;
        }
        if (!changed) return;
        sw.deactivate();
        sw.setAudioMode(mode);
        sw.setAudioAttributeUsageType(usageType);
        sw.setAudioAttributeContentType(contentType);
        sw.setAudioStreamType(streamType);
        sw.activate();
        logSession("activate (mode profile)");
    }

    public void setForceHandleAudioRouting(boolean force) {
        this.forceHandleAudioRouting = force;
        if (audioSwitch != null) {
            Objects.requireNonNull(audioSwitch).setForceHandleAudioRouting(this.forceHandleAudioRouting);
        }
    }
}
