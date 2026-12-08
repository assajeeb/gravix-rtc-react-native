// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

#import "GxAudioDevice.h"

#import <AVFAudio/AVFAudio.h>
#import <AudioToolbox/AudioToolbox.h>
#import <os/lock.h>
#import <pthread.h>
#import <stdatomic.h>
#import "gx_adm_state.h"
#import "gx_pcm.h"
#import "gravix_rtc_react_native-Swift.h"

// Swift @_cdecl entry points (GxIosAudio.swift): plain C calls on the IO threads.
extern void gx_ios_capture_process(float *_Nonnull samples, int32_t frames, int32_t rate);
extern int32_t gx_ios_monitor_read(float *_Nonnull dst, int32_t frames);

static const double kGxFallbackRate = 48000.0;
static const int kGxInitAttempts = 3;

/// Real-time context: written on the audio device thread (control mutex held)
/// only while no unit runs (AudioOutputUnitStop waits for the IO callbacks to
/// return), read by the IO callbacks. The flags are atomics because they also
/// change while running. A takeover swaps `deliver` / `getPlayout` only after
/// stopping the unit, under the same mutex as every unit start, so no callback
/// ever sees an older factory's blocks after its factory lost the device.
typedef struct {
  AudioUnit unit;
  int32_t rate;
  void *deliver;    // RTCAudioDeviceDeliverRecordedDataBlock, unretained (the device holds it)
  void *getPlayout; // RTCAudioDeviceGetPlayoutDataBlock, unretained
  _Atomic int32_t recordOn;
  _Atomic int32_t playOn;
  _Atomic int32_t chainOn;
  _Atomic uint32_t inBlocks;
  _Atomic uint32_t outBlocks;
  _Atomic uint32_t chainBlocks;
  _Atomic uint32_t monitorBlocks;
  _Atomic uint32_t renderErrors;
  _Atomic uint32_t oversize;
  _Atomic uint32_t lastInFrames;
  int16_t rec[GX_PCM_MAX_FRAMES];
  float capture[GX_PCM_MAX_FRAMES];
  float monitor[GX_PCM_MAX_FRAMES];
} GxIo;

static GxIo gIo;

#pragma mark - IO callbacks (real-time)

static OSStatus GxInputCallback(void *ref, AudioUnitRenderActionFlags *flags, const AudioTimeStamp *ts,
                                UInt32 bus, UInt32 frames, AudioBufferList *unused)
{
  GxIo *io = (GxIo *)ref;
  __unsafe_unretained RTCAudioDeviceDeliverRecordedDataBlock deliver =
      (__bridge RTCAudioDeviceDeliverRecordedDataBlock)io->deliver;
  if (deliver == nil || frames == 0) {
    return noErr;
  }
  if (frames > GX_PCM_MAX_FRAMES) {
    // Not expected (MaximumFramesPerSlice = GX_PCM_MAX_FRAMES): count and drop.
    atomic_fetch_add_explicit(&io->oversize, 1, memory_order_relaxed);
    return noErr;
  }
  AudioBufferList abl;
  abl.mNumberBuffers = 1;
  abl.mBuffers[0].mNumberChannels = 1;
  abl.mBuffers[0].mDataByteSize = frames * (UInt32)sizeof(int16_t);
  abl.mBuffers[0].mData = io->rec;
  OSStatus st = AudioUnitRender(io->unit, flags, ts, bus, frames, &abl);
  if (st != noErr) {
    atomic_fetch_add_explicit(&io->renderErrors, 1, memory_order_relaxed);
    return st;
  }
  if (atomic_load_explicit(&io->recordOn, memory_order_relaxed) == 0) {
    return noErr;
  }
  atomic_store_explicit(&io->lastInFrames, frames, memory_order_relaxed);
  if (atomic_load_explicit(&io->chainOn, memory_order_relaxed) != 0 &&
      gx_pcm_run_chain(io->rec, io->capture, (int32_t)frames, io->rate, gx_ios_capture_process)) {
    atomic_fetch_add_explicit(&io->chainBlocks, 1, memory_order_relaxed);
  }
  atomic_fetch_add_explicit(&io->inBlocks, 1, memory_order_relaxed);
  return deliver(flags, ts, bus, frames, &abl, NULL, nil);
}

static OSStatus GxOutputCallback(void *ref, AudioUnitRenderActionFlags *flags, const AudioTimeStamp *ts,
                                 UInt32 bus, UInt32 frames, AudioBufferList *data)
{
  GxIo *io = (GxIo *)ref;
  __unsafe_unretained RTCAudioDeviceGetPlayoutDataBlock getPlayout =
      (__bridge RTCAudioDeviceGetPlayoutDataBlock)io->getPlayout;
  if (getPlayout == nil || atomic_load_explicit(&io->playOn, memory_order_relaxed) == 0) {
    for (UInt32 i = 0; i < data->mNumberBuffers; i++) {
      memset(data->mBuffers[i].mData, 0, data->mBuffers[i].mDataByteSize);
    }
    *flags |= kAudioUnitRenderAction_OutputIsSilence;
    return noErr;
  }
  OSStatus st = getPlayout(flags, ts, (NSInteger)bus, frames, data);
  atomic_fetch_add_explicit(&io->outBlocks, 1, memory_order_relaxed);
  // The monitor follows the capture position: only while capture runs (with the
  // mic closed for a mute it would loop its 100 ms lead).
  if (st == noErr && atomic_load_explicit(&io->recordOn, memory_order_relaxed) != 0 &&
      frames <= GX_PCM_MAX_FRAMES && data->mNumberBuffers >= 1 &&
      data->mBuffers[0].mData != NULL && data->mBuffers[0].mDataByteSize >= frames * sizeof(int16_t) &&
      gx_ios_monitor_read(io->monitor, (int32_t)frames) != 0) {
    gx_pcm_mix_into_s16((int16_t *)data->mBuffers[0].mData, io->monitor, (int32_t)frames);
    atomic_fetch_add_explicit(&io->monitorBlocks, 1, memory_order_relaxed);
  }
  return st;
}

#pragma mark - Device

@interface GxAudioDevice () <RTCAudioSessionDelegate>
@end

@implementation GxAudioDevice {
  // Control mutex + owner token / generation (gx_adm_state.h: the takeover rule).
  // Everything below up to the atomics is touched only with the mutex held.
  gx_control_t _ctl;
  id<RTCAudioDeviceDelegate> _delegate; // also guarded by _delegateLock (read from any thread)
  os_unfair_lock _delegateLock;          // lock order: _ctl, then _delegateLock
  int _startRetries;
  RTCAudioDeviceDeliverRecordedDataBlock _deliver;
  RTCAudioDeviceGetPlayoutDataBlock _getPlayout;
  BOOL _playoutInitialized;
  BOOL _recordingInitialized;
  BOOL _sessionActive;
  BOOL _interrupted;
  BOOL _unitHasInput;
  BOOL _observing;
  double _rate;
  NSTimeInterval _ioDuration;
  NSTimeInterval _inputLatency;
  NSTimeInterval _outputLatency;
  dispatch_source_t _statsTimer;
  // Read from any thread (recorderState, the protocol's state getters).
  _Atomic int32_t _playing;
  _Atomic int32_t _recording;
  _Atomic int32_t _unitRunning;
  _Atomic int32_t _unitInput;
  _Atomic int32_t _captureClosed; // gx_gate state: OPEN / CLOSED / CLOSED_UNTIL_STOP
}

+ (instancetype)shared
{
  static GxAudioDevice *instance;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    instance = [[GxAudioDevice alloc] init];
  });
  return instance;
}

- (instancetype)init
{
  if ((self = [super init])) {
    _rate = kGxFallbackRate;
    _ioDuration = 0.01;
    _delegateLock = OS_UNFAIR_LOCK_INIT;
    gx_control_init(&_ctl);
  }
  return self;
}

static void GxLog(NSString *step, NSString *detail)
{
  if (![GxNativeLog allows:GxNativeLog.info]) return;
  NSLog(@"[GravixAudioDevice] step=%@ %@", step, detail ?: @"");
}

static void GxControlScopeEnd(gx_control_t *_Nullable *_Nonnull held)
{
  if (*held != NULL) {
    gx_control_leave(*held);
  }
}

/// Lifecycle entry (gx_adm_state.h rule 2): takes the control mutex, then returns
/// `foreign` when an older factory calls (no-op); the mutex is released at scope end.
#define GX_CONTROL_SCOPE(foreign)                                                                  \
  gx_control_t *gxHeld __attribute__((cleanup(GxControlScopeEnd), unused)) =                       \
      gx_control_enter(&self->_ctl, gx_thread_token()) ? &self->_ctl : NULL;                       \
  if (gxHeld == NULL) {                                                                            \
    return (foreign);                                                                              \
  }

#pragma mark RTCAudioDevice: parameters

- (double)deviceInputSampleRate { return _rate; }
- (NSTimeInterval)inputIOBufferDuration { return _ioDuration; }
- (NSInteger)inputNumberOfChannels { return 1; }
- (NSTimeInterval)inputLatency { return _inputLatency; }
- (double)deviceOutputSampleRate { return _rate; }
- (NSTimeInterval)outputIOBufferDuration { return _ioDuration; }
- (NSInteger)outputNumberOfChannels { return 1; }
- (NSTimeInterval)outputLatency { return _outputLatency; }

#pragma mark RTCAudioDevice: lifecycle

/// A second react-native-webrtc factory (RN reload, a second RN host) may
/// exist before the first one is destroyed: it calls from its own thread. The
/// device follows the newest factory; calls from an older one are no-ops (the
/// takeover rule, gx_adm_state.h).
- (BOOL)isOwnerThread
{
  return gx_owner_is(&_ctl, gx_thread_token());
}

- (id<RTCAudioDeviceDelegate>)currentDelegate
{
  os_unfair_lock_lock(&_delegateLock);
  id<RTCAudioDeviceDelegate> d = _delegate;
  os_unfair_lock_unlock(&_delegateLock);
  return d;
}

- (BOOL)isInitialized
{
  // Per factory: initialised for the owning WebRTC thread only, so a newer
  // factory (another thread) hands over its delegate with initializeWithDelegate.
  return [self isOwnerThread];
}

- (BOOL)isUsable
{
  return gx_owner_any(&_ctl);
}

- (BOOL)initializeWithDelegate:(id<RTCAudioDeviceDelegate>)delegate
{
  uintptr_t me = gx_thread_token();
  // Unconditional: a newer factory must wait here until the older factory's
  // call in progress (unit start with its init retries, stop, terminate, an
  // event block) has returned, and every later older-factory call sees the new
  // owner under the same mutex and is a no-op.
  gx_control_lock(&_ctl);
  if (gx_owner_any(&_ctl)) {
    if (gx_owner_is(&_ctl, me) && [self currentDelegate] == delegate) {
      gx_control_leave(&_ctl);
      return YES;
    }
    // Takeover by a newer factory: stop the old factory's unit (synchronous: no
    // IO callback with the old blocks runs after this), drop its state, then
    // adopt the new owner and delegate. Its queued blocks see a new generation.
    GxLog(@"initialize", @"takeover=1 (a newer WebRTC factory)");
    [self stopUnit:@"takeover"];
    atomic_store(&_playing, 0);
    atomic_store(&_recording, 0);
    _playoutInitialized = NO;
    _recordingInitialized = NO;
    _startRetries = 0;
    // The newer factory's JS starts unmuted: no mute close survives it.
    gx_gate_reset(&_captureClosed);
  }
  gx_owner_adopt(&_ctl, me);
  _interrupted = NO; // an interruption that ended while no observer ran must not block the unit
  os_unfair_lock_lock(&_delegateLock);
  _delegate = delegate;
  os_unfair_lock_unlock(&_delegateLock);
  _deliver = delegate.deliverRecordedData;
  _getPlayout = delegate.getPlayoutData;
  gIo.deliver = (__bridge void *)_deliver;
  gIo.getPlayout = (__bridge void *)_getPlayout;
  [self startObserving];
  [self readSessionFormat];
  GxLog(@"initialize", [NSString stringWithFormat:@"rate=%.0f io_ms=%.1f preferred_rate=%.0f gen=%u", _rate,
                                                  _ioDuration * 1000, delegate.preferredInputSampleRate,
                                                  gx_owner_gen(&_ctl)]);
  gx_control_leave(&_ctl);
  return YES;
}

- (BOOL)terminateDevice
{
  if (!gx_control_enter(&_ctl, gx_thread_token())) {
    GxLog(@"terminate", @"ignored=1 (an older WebRTC factory)");
    return YES;
  }
  atomic_store(&_playing, 0);
  atomic_store(&_recording, 0);
  _playoutInitialized = NO;
  _recordingInitialized = NO;
  [self stopUnit:@"terminate"];
  [self deactivateSessionIfIdle];
  [self stopObserving];
  _interrupted = NO;
  _startRetries = 0;
  gIo.deliver = NULL;
  gIo.getPlayout = NULL;
  _deliver = nil;
  _getPlayout = nil;
  os_unfair_lock_lock(&_delegateLock);
  _delegate = nil;
  os_unfair_lock_unlock(&_delegateLock);
  gx_gate_reset(&_captureClosed);
  gx_owner_clear(&_ctl);
  GxLog(@"terminate", nil);
  gx_control_leave(&_ctl);
  return YES;
}

- (BOOL)isPlayoutInitialized { return _playoutInitialized; }
- (BOOL)isPlaying { return atomic_load(&_playing) != 0; }
- (BOOL)isRecordingInitialized { return _recordingInitialized; }
- (BOOL)isRecording { return atomic_load(&_recording) != 0; }

- (BOOL)initializePlayout
{
  GX_CONTROL_SCOPE(NO);
  _playoutInitialized = [self activateSession];
  GxLog(@"initPlayout", [NSString stringWithFormat:@"ok=%d rate=%.0f", _playoutInitialized, _rate]);
  return _playoutInitialized;
}

- (BOOL)startPlayout
{
  GX_CONTROL_SCOPE(NO);
  atomic_store(&_playing, 1);
  GxLog(@"startPlayout", nil);
  if (![self updateUnit:@"startPlayout"]) {
    atomic_store(&_playing, 0);
    [self updateUnit:@"startPlayout_failed"];
    return NO;
  }
  return YES;
}

- (BOOL)stopPlayout
{
  GX_CONTROL_SCOPE(YES);
  atomic_store(&_playing, 0);
  _playoutInitialized = NO;
  GxLog(@"stopPlayout", nil);
  [self updateUnit:@"stopPlayout"];
  [self deactivateSessionIfIdle];
  return YES;
}

- (BOOL)initializeRecording
{
  GX_CONTROL_SCOPE(NO);
  _recordingInitialized = [self activateSession];
  GxLog(@"initRecording", [NSString stringWithFormat:@"ok=%d rate=%.0f", _recordingInitialized, _rate]);
  return _recordingInitialized;
}

- (BOOL)startRecording
{
  GX_CONTROL_SCOPE(NO);
  atomic_store(&_recording, 1);
  // A mic closed for a mute stays closed (gate state): a reconnect republish of a
  // muted mic starts WebRTC's recording on the playout-only unit, no input opens.
  GxLog(@"startRecording", [NSString stringWithFormat:@"captureClosed=%d", gx_gate_closed(&_captureClosed)]);
  if (![self updateUnit:@"startRecording"]) {
    atomic_store(&_recording, 0);
    [self updateUnit:@"startRecording_failed"];
    return NO;
  }
  return YES;
}

- (BOOL)stopRecording
{
  GX_CONTROL_SCOPE(YES);
  atomic_store(&_recording, 0);
  _recordingInitialized = NO;
  // A plain mute close survives (the same muted mic is republished after a
  // reconnect: WebRTC stops, then starts recording again). Only a close the JS
  // released (the muted publication ended) opens here.
  int opened = gx_gate_recording_stopped(&_captureClosed);
  // Mute releases the mic: playout continues on an input-less unit.
  GxLog(@"stopRecording", [NSString stringWithFormat:@"mic=release captureClosed=%d released=%d",
                                                     gx_gate_closed(&_captureClosed), opened]);
  [self updateUnit:@"stopRecording"];
  [self deactivateSessionIfIdle];
  return YES;
}

#pragma mark Audio session

- (BOOL)audioAllowed
{
  RTCAudioSession *session = [RTCAudioSession sharedInstance];
  return !session.useManualAudio || session.isAudioEnabled;
}

- (BOOL)activateSession
{
  if (_sessionActive) {
    return YES;
  }
  RTCAudioSession *session = [RTCAudioSession sharedInstance];
  RTCAudioSessionConfiguration *config = [RTCAudioSessionConfiguration webRTCConfiguration];
  NSError *error = nil;
  [session lockForConfiguration];
  // A preferred attribute the route refuses (rate, IO buffer) is not fatal.
  BOOL ok = [session setConfiguration:config error:&error];
  NSError *activeError = nil;
  if (!(session.useManualAudio && !session.isAudioEnabled)) {
    // Our own activation count: only a successful setActive:YES is ours to undo.
    _sessionActive = [session setActive:YES error:&activeError];
  }
  // (CallKit style, manual audio not enabled yet: the app activates the session.)
  [session unlockForConfiguration];
  if (activeError != nil) {
    error = activeError;
  }
  [self readSessionFormat];
  GxLog(@"session", [NSString stringWithFormat:@"activate ok=%d active=%d manual=%d category=%@ mode=%@ rate=%.0f err=%@",
                                               ok, _sessionActive, session.useManualAudio, session.category,
                                               session.mode, _rate, error.localizedDescription ?: @"none"]);
  return _sessionActive || (session.useManualAudio && !session.isAudioEnabled);
}

- (void)deactivateSessionIfIdle
{
  if (!_sessionActive || self.isPlaying || self.isRecording) {
    return;
  }
  RTCAudioSession *session = [RTCAudioSession sharedInstance];
  NSError *error = nil;
  [session lockForConfiguration];
  BOOL ok = [session setActive:NO error:&error];
  [session unlockForConfiguration];
  _sessionActive = NO;
  GxLog(@"session", [NSString stringWithFormat:@"deactivate ok=%d err=%@", ok, error.localizedDescription ?: @"none"]);
}

- (void)readSessionFormat
{
  AVAudioSession *s = [AVAudioSession sharedInstance];
  double rate = s.sampleRate;
  _rate = rate > 0 ? rate : kGxFallbackRate;
  NSTimeInterval io = s.IOBufferDuration;
  _ioDuration = io > 0 ? io : 0.01;
  _inputLatency = s.inputLatency;
  _outputLatency = s.outputLatency;
}

#pragma mark Unit

/// Brings the unit in line with playing / recording / interruption: none,
/// playout-only RemoteIO, or VPIO with input. Audio device thread.
- (BOOL)updateUnit:(NSString *)reason
{
  BOOL playing = self.isPlaying;
  BOOL recording = self.isRecording && !gx_gate_closed(&_captureClosed);
  BOOL want = (playing || recording) && !_interrupted && [self audioAllowed];
  BOOL running = atomic_load(&_unitRunning) != 0;
  atomic_store_explicit(&gIo.playOn, playing ? 1 : 0, memory_order_relaxed);
  atomic_store_explicit(&gIo.recordOn, recording ? 1 : 0, memory_order_relaxed);
  if (running && (!want || _unitHasInput != recording)) {
    [self stopUnit:reason];
    running = NO;
  }
  if (!want || running) {
    return YES;
  }
  return [self startUnitWithInput:recording reason:reason];
}

- (void)notifyThreadChange
{
  id<RTCAudioDeviceDelegate> delegate = [self currentDelegate];
  if (delegate == nil) {
    return;
  }
  [delegate dispatchSync:^{
    [delegate notifyAudioInputInterrupted];
    [delegate notifyAudioOutputInterrupted];
  }];
}

- (BOOL)startUnitWithInput:(BOOL)input reason:(NSString *)reason
{
  if (!_sessionActive && ![self activateSession]) {
    GxLog(@"unitStart", [NSString stringWithFormat:@"ok=0 reason=%@ cause=session_inactive", reason]);
    return NO;
  }
  [self readSessionFormat];
  // Always re-sync WebRTC's buffers with the current rate / IO size / latency
  // (activation itself may have changed them; a no-op when nothing changed).
  id<RTCAudioDeviceDelegate> delegate = [self currentDelegate];
  if (delegate != nil) {
    [delegate dispatchSync:^{
      [delegate notifyAudioInputParametersChange];
      [delegate notifyAudioOutputParametersChange];
    }];
  }
  // A new unit runs its callbacks on a new thread.
  [self notifyThreadChange];

  AudioComponentDescription desc = {
      .componentType = kAudioUnitType_Output,
      .componentSubType = input ? kAudioUnitSubType_VoiceProcessingIO : kAudioUnitSubType_RemoteIO,
      .componentManufacturer = kAudioUnitManufacturer_Apple,
  };
  AudioComponent comp = AudioComponentFindNext(NULL, &desc);
  AudioUnit unit = NULL;
  OSStatus st = comp ? AudioComponentInstanceNew(comp, &unit) : kAudioUnitErr_NoConnection;
  if (st != noErr || unit == NULL) {
    GxLog(@"unitStart", [NSString stringWithFormat:@"ok=0 reason=%@ cause=instance_new os=%d", reason, (int)st]);
    return NO;
  }
  UInt32 one = 1;
  UInt32 inputFlag = input ? 1 : 0;
  UInt32 zero = 0;
  UInt32 maxFrames = GX_PCM_MAX_FRAMES;
  AudioStreamBasicDescription fmt = {
      .mSampleRate = _rate,
      .mFormatID = kAudioFormatLinearPCM,
      .mFormatFlags = kLinearPCMFormatFlagIsSignedInteger | kLinearPCMFormatFlagIsPacked,
      .mBytesPerPacket = 2,
      .mFramesPerPacket = 1,
      .mBytesPerFrame = 2,
      .mChannelsPerFrame = 1,
      .mBitsPerChannel = 16,
  };
  NSString *step = @"enable_io";
  st = AudioUnitSetProperty(unit, kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Input, 1, &inputFlag, sizeof(inputFlag));
  if (st == noErr) {
    st = AudioUnitSetProperty(unit, kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Output, 0, &one, sizeof(one));
  }
  if (st == noErr) {
    step = @"format_out";
    st = AudioUnitSetProperty(unit, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, 0, &fmt, sizeof(fmt));
  }
  if (st == noErr && input) {
    step = @"format_in";
    st = AudioUnitSetProperty(unit, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Output, 1, &fmt, sizeof(fmt));
  }
  if (st == noErr) {
    step = @"max_frames";
    st = AudioUnitSetProperty(unit, kAudioUnitProperty_MaximumFramesPerSlice, kAudioUnitScope_Global, 0, &maxFrames,
                              sizeof(maxFrames));
  }
  if (st == noErr) {
    step = @"render_cb";
    AURenderCallbackStruct cb = {.inputProc = GxOutputCallback, .inputProcRefCon = &gIo};
    st = AudioUnitSetProperty(unit, kAudioUnitProperty_SetRenderCallback, kAudioUnitScope_Input, 0, &cb, sizeof(cb));
  }
  NSString *agc = @"n/a";
  if (st == noErr && input) {
    step = @"input_cb";
    AudioUnitSetProperty(unit, kAudioUnitProperty_ShouldAllocateBuffer, kAudioUnitScope_Output, 1, &zero, sizeof(zero));
    AURenderCallbackStruct cb = {.inputProc = GxInputCallback, .inputProcRefCon = &gIo};
    st = AudioUnitSetProperty(unit, kAudioOutputUnitProperty_SetInputCallback, kAudioUnitScope_Global, 1, &cb, sizeof(cb));
    if (st == noErr) {
      // Our AGC runs (noise suppression on): VPIO's must not stack on it.
      UInt32 agcOn = GxIosAudio.wantsVpioAgcOff ? 0 : 1;
      OSStatus a = AudioUnitSetProperty(unit, kAUVoiceIOProperty_VoiceProcessingEnableAGC, kAudioUnitScope_Global, 1,
                                        &agcOn, sizeof(agcOn));
      agc = a == noErr ? (agcOn ? @"on" : @"off") : [NSString stringWithFormat:@"err%d", (int)a];
    }
  }
  if (st == noErr) {
    step = @"initialize";
    for (int attempt = 1; attempt <= kGxInitAttempts; attempt++) {
      st = AudioUnitInitialize(unit);
      if (st == noErr) {
        break;
      }
      GxLog(@"unitInit", [NSString stringWithFormat:@"attempt=%d os=%d", attempt, (int)st]);
      [NSThread sleepForTimeInterval:0.1];
    }
  }
  if (st != noErr) {
    GxLog(@"unitStart", [NSString stringWithFormat:@"ok=0 reason=%@ cause=%@ os=%d", reason, step, (int)st]);
    AudioComponentInstanceDispose(unit);
    return NO;
  }
  gIo.unit = unit;
  gIo.rate = (int32_t)lround(_rate);
  atomic_store(&gIo.chainOn, (input && GxIosAudio.isProcessingInstalled) ? 1 : 0);
  if (input) {
    // New capture stream: the noise suppressor fades back in at this rate.
    [GxIosAudio captureStreamStartedWithRate:gIo.rate vpioAgc:agc];
  }
  st = AudioOutputUnitStart(unit);
  if (st != noErr) {
    GxLog(@"unitStart", [NSString stringWithFormat:@"ok=0 reason=%@ cause=start os=%d", reason, (int)st]);
    AudioUnitUninitialize(unit);
    AudioComponentInstanceDispose(unit);
    gIo.unit = NULL;
    atomic_store(&gIo.chainOn, 0);
    return NO;
  }
  _unitHasInput = input;
  atomic_store(&_unitInput, input ? 1 : 0);
  atomic_store(&_unitRunning, 1);
  [GxIosAudio setDeviceActive:YES];
  [self startStats];
  GxLog(@"unitStart", [NSString stringWithFormat:@"ok=1 reason=%@ unit=%@ rate=%d io_ms=%.1f vpioAgc=%@ chain=%d", reason,
                                                 input ? @"vpio" : @"remoteio_playout_only", gIo.rate,
                                                 _ioDuration * 1000, agc, atomic_load(&gIo.chainOn)]);
  return YES;
}

- (void)stopUnit:(NSString *)reason
{
  if (atomic_load(&_unitRunning) == 0) {
    return;
  }
  AudioUnit unit = gIo.unit;
  // Synchronous: no IO callback runs after this returns.
  AudioOutputUnitStop(unit);
  AudioUnitUninitialize(unit);
  AudioComponentInstanceDispose(unit);
  gIo.unit = NULL;
  atomic_store(&gIo.chainOn, 0);
  atomic_store(&_unitRunning, 0);
  atomic_store(&_unitInput, 0);
  _unitHasInput = NO;
  [GxIosAudio setDeviceActive:NO];
  [self stopStats];
  GxLog(@"unitStop", [NSString stringWithFormat:@"reason=%@ %@", reason, [self statsLine]]);
}

#pragma mark Stats (every 5 s while a unit runs; the IO threads only count)

- (NSString *)statsLine
{
  return [NSString stringWithFormat:@"in=%u chain=%u out=%u monitor=%u in_frames=%u render_err=%u oversize=%u",
                                    atomic_load(&gIo.inBlocks), atomic_load(&gIo.chainBlocks),
                                    atomic_load(&gIo.outBlocks), atomic_load(&gIo.monitorBlocks),
                                    atomic_load(&gIo.lastInFrames), atomic_load(&gIo.renderErrors),
                                    atomic_load(&gIo.oversize)];
}

- (void)startStats
{
  [self stopStats];
  dispatch_source_t t =
      dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_global_queue(QOS_CLASS_UTILITY, 0));
  dispatch_source_set_timer(t, dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC), 5 * NSEC_PER_SEC, NSEC_PER_SEC);
  __weak GxAudioDevice *weakSelf = self;
  dispatch_source_set_event_handler(t, ^{
    GxAudioDevice *strongSelf = weakSelf;
    if (strongSelf != nil) {
      GxLog(@"stats", [strongSelf statsLine]);
    }
  });
  dispatch_resume(t);
  _statsTimer = t;
}

- (void)stopStats
{
  if (_statsTimer != nil) {
    dispatch_source_cancel(_statsTimer);
    _statsTimer = nil;
  }
}

#pragma mark Session events (any thread -> audio device thread)

- (void)startObserving
{
  if (_observing) {
    return;
  }
  _observing = YES;
  RTCAudioSession *session = [RTCAudioSession sharedInstance];
  [session addDelegate:self];
  [session addObserver:self forKeyPath:@"isAudioEnabled" options:0 context:NULL];
}

- (void)stopObserving
{
  if (!_observing) {
    return;
  }
  _observing = NO;
  RTCAudioSession *session = [RTCAudioSession sharedInstance];
  [session removeDelegate:self];
  [session removeObserver:self forKeyPath:@"isAudioEnabled"];
}

/// Runs `block` on the audio device thread, inside the control mutex, if the
/// device still has the same owner and generation then (rule 3, gx_adm_state.h).
- (void)onDeviceThread:(void (^)(void))block
{
  [self onDeviceThreadGen:gx_owner_gen(&_ctl) block:block];
}

- (void)onDeviceThreadGen:(uint32_t)gen block:(void (^)(void))block
{
  __weak GxAudioDevice *weakSelf = self;
  // Held across dispatchAsync: terminateDevice cannot drop the delegate (and
  // its thread) in between.
  os_unfair_lock_lock(&_delegateLock);
  id<RTCAudioDeviceDelegate> delegate = _delegate;
  [delegate dispatchAsync:^{
    GxAudioDevice *strongSelf = weakSelf;
    if (strongSelf == nil || !gx_control_enter_gen(&strongSelf->_ctl, gx_thread_token(), gen)) {
      return;
    }
    block();
    gx_control_leave(&strongSelf->_ctl);
  }];
  os_unfair_lock_unlock(&_delegateLock);
}

/// S3: a unit start that failed on an event path (interruption end, route,
/// reset, mute reopen) is retried a few times, 300 ms apart. Control mutex held;
/// a retry belongs to the generation that scheduled it.
- (void)updateUnitWithRetry:(NSString *)reason
{
  if ([self updateUnit:reason]) {
    _startRetries = 0;
    return;
  }
  if (_startRetries >= 3) {
    GxLog(@"unitRetry", [NSString stringWithFormat:@"reason=%@ gave_up=1", reason]);
    _startRetries = 0;
    return;
  }
  _startRetries++;
  uint32_t gen = gx_owner_gen(&_ctl);
  __weak GxAudioDevice *weakSelf = self;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 300 * NSEC_PER_MSEC), dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    [weakSelf onDeviceThreadGen:gen block:^{
      [weakSelf updateUnitWithRetry:reason];
    }];
  });
}

- (void)observeValueForKeyPath:(NSString *)keyPath
                      ofObject:(id)object
                        change:(NSDictionary<NSKeyValueChangeKey, id> *)change
                       context:(void *)context
{
  if (![keyPath isEqualToString:@"isAudioEnabled"]) {
    return;
  }
  [self onDeviceThread:^{
    GxLog(@"audioEnabled", [NSString stringWithFormat:@"enabled=%d", [RTCAudioSession sharedInstance].isAudioEnabled]);
    if ([self audioAllowed] && (self.isPlaying || self.isRecording)) {
      [self activateSession];
    }
    [self updateUnitWithRetry:@"audio_enabled"];
  }];
}

- (void)audioSessionDidBeginInterruption:(RTCAudioSession *)session
{
  [self onDeviceThread:^{
    self->_interrupted = YES;
    GxLog(@"interruption", @"begin");
    [self updateUnit:@"interruption_begin"];
  }];
}

- (void)audioSessionDidEndInterruption:(RTCAudioSession *)session shouldResumeSession:(BOOL)shouldResumeSession
{
  [self onDeviceThread:^{
    self->_interrupted = NO;
    GxLog(@"interruption", [NSString stringWithFormat:@"end resume=%d", shouldResumeSession]);
    [self updateUnitWithRetry:@"interruption_end"];
  }];
}

- (void)audioSessionDidChangeRoute:(RTCAudioSession *)session
                            reason:(AVAudioSessionRouteChangeReason)reason
                     previousRoute:(AVAudioSessionRouteDescription *)previousRoute
{
  [self onDeviceThread:^{
    double rate = [AVAudioSession sharedInstance].sampleRate;
    BOOL running = atomic_load(&self->_unitRunning) != 0;
    GxLog(@"route", [NSString stringWithFormat:@"reason=%lu rate=%.0f unit_rate=%d running=%d", (unsigned long)reason,
                                               rate, gIo.rate, running]);
    if (running && rate > 0 && lround(rate) != gIo.rate) {
      // New hardware rate (Bluetooth HFP, a wired headset): rebuild at it.
      [self stopUnit:@"route_rate_change"];
      [self updateUnitWithRetry:@"route_rate_change"];
    } else if (running && self->_unitHasInput) {
      [GxIosAudio captureStreamStartedWithRate:gIo.rate vpioAgc:@"unchanged"];
    }
  }];
}

- (void)audioSessionMediaServerReset:(RTCAudioSession *)session
{
  [self onDeviceThread:^{
    GxLog(@"mediaServerReset", nil);
    [self stopUnit:@"media_server_reset"];
    // RTCAudioSession keeps its activation count across a reset and re-activates
    // itself: re-apply the configuration only (no second activation).
    RTCAudioSession *s = [RTCAudioSession sharedInstance];
    [s lockForConfiguration];
    [s setConfiguration:[RTCAudioSessionConfiguration webRTCConfiguration] error:nil];
    [s unlockForConfiguration];
    [self updateUnitWithRetry:@"media_server_reset"];
  }];
}

#pragma mark Mute releases the mic

- (void)setCaptureClosed:(BOOL)closed
{
  int wasClosed = gx_gate_set_closed(&_captureClosed, closed);
  GxLog(@"captureClosed", [NSString stringWithFormat:@"closed=%d was=%d initialized=%d", closed, wasClosed, self.isUsable]);
  if (wasClosed == (closed ? 1 : 0)) {
    return;
  }
  if (!gx_owner_any(&_ctl)) {
    return; // applied when a unit next starts
  }
  [self onDeviceThread:^{
    [self updateUnitWithRetry:closed ? @"mute_close" : @"mute_reopen"];
  }];
}

- (void)releaseCaptureCloseOnStop
{
  if (!gx_gate_release_on_stop(&_captureClosed)) {
    return; // open (nothing to release) or already pending
  }
  GxLog(@"captureClosed", [NSString stringWithFormat:@"release_on_stop=1 initialized=%d", self.isUsable]);
  if (!gx_owner_any(&_ctl)) {
    gx_gate_recording_stopped(&_captureClosed); // no factory: nothing records
    return;
  }
  // Already idle: open now (no input opens while WebRTC records nothing).
  // Recording: stopRecording opens it.
  [self onDeviceThread:^{
    if (!self.isRecording && gx_gate_recording_stopped(&self->_captureClosed)) {
      GxLog(@"captureClosed", @"released=1 (not recording)");
    }
  }];
}

#pragma mark Recorder state

- (NSDictionary<NSString *, id> *)recorderState
{
  BOOL running = atomic_load(&_unitRunning) != 0;
  BOOL input = atomic_load(&_unitInput) != 0;
  return @{
    @"recording" : @(self.isRecording && running && input),
    @"captureClosed" : @(gx_gate_closed(&_captureClosed)),
    // The muted publication ended: the close lasts until WebRTC stops recording.
    @"captureReleasePending" : @(atomic_load(&_captureClosed) == GX_GATE_CLOSED_UNTIL_STOP),
    @"recordingInitialized" : @(_recordingInitialized),
    @"playing" : @(self.isPlaying),
    @"engineRunning" : @(running),
    // The microphone input is closed (no VPIO input unit).
    @"microphoneMuted" : @(!input),
    // 1 = restartEngine: a mute rebuilds the unit without input.
    @"muteMode" : @1,
    @"device" : @"gravix",
  };
}

@end
