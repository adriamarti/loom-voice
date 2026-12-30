/*
 * LoomVoice Virtual Audio Device — macOS CoreAudio HAL AudioServerPlugIn
 *
 * Exposes a clean 2-channel virtual loopback audio device named "LoomVoice"
 * so video conferencing apps (Google Meet, Microsoft Teams, Zoom, Slack, etc.)
 * can select "LoomVoice" directly as their microphone with no third-party drivers.
 */

#include <CoreAudio/AudioServerPlugIn.h>
#include <CoreFoundation/CoreFoundation.h>
#include <mach/mach_time.h>
#include <math.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

// MARK: - Constants & Object IDs

#define kPlugIn_BundleID            "com.loomvoice.app.driver"
#define kDevice_Name                "LoomVoice"
#define kDevice_Manufacturer        "Adria Marti Blasco"
#define kDevice_UID                 "com.loomvoice.app.virtual-mic"
#define kDevice_ModelUID            "com.loomvoice.app.virtual-mic.model"

// Factory UUID matching Info.plist CFPlugInFactories:
// A7D2E51C-4B8F-4E91-9A34-6C8F20B7D4E1
#define kLoomVoice_FactoryUUID \
  CFUUIDGetConstantUUIDWithBytes(NULL, \
    0xA7, 0xD2, 0xE5, 0x1C, 0x4B, 0x8F, 0x4E, 0x91, \
    0x9A, 0x34, 0x6C, 0x8F, 0x20, 0xB7, 0xD4, 0xE1)

enum {
  kObjectID_PlugIn              = kAudioObjectPlugInObject, // 1
  kObjectID_Device              = 2,
  kObjectID_Stream_Input        = 3,
  kObjectID_Stream_Output       = 4,
  kObjectID_Volume_Input_Master = 5,
  kObjectID_Mute_Input_Master   = 6,
  kObjectID_Volume_Output_Master = 7,
  kObjectID_Mute_Output_Master  = 8,
};

#define kNumChannels          2
#define kBitsPerChannel       32
#define kBytesPerFrame        (kNumChannels * (kBitsPerChannel / 8))
#define kRingBufferFrames     65536u
#define kRingBufferMask       (kRingBufferFrames - 1u)
#define kZeroTimestampPeriod  16384u
#define kSafetyOffsetFrames   64u
#define kDeviceLatencyFrames  0u

#define kVolume_MinDB         (-96.0f)
#define kVolume_MaxDB         (0.0f)

static const Float64 kSupportedSampleRates[] = {
  16000.0,
  24000.0,
  44100.0,
  48000.0,
};
#define kNumSupportedSampleRates (sizeof(kSupportedSampleRates) / sizeof(kSupportedSampleRates[0]))

// MARK: - Global Driver State

static pthread_mutex_t              gPlugInStateMutex = PTHREAD_MUTEX_INITIALIZER;
static UInt32                       gPlugInRefCount = 0;
static AudioServerPlugInHostRef     gPlugInHost = NULL;

static Float64                      gDeviceSampleRate = 48000.0;
static UInt64                       gDeviceIOClientCount = 0;
static UInt64                       gDeviceNumberTimeStamps = 0;
static UInt64                       gDeviceAnchorHostTime = 0;
static Float64                      gDeviceHostTicksPerFrame = 0.0;
static Boolean                      gStreamInputActive = true;
static Boolean                      gStreamOutputActive = true;

// Real-time atomic volume/mute controls (read lock-free on IO thread)
static _Atomic float                gInputVolumeScalar = 1.0f;
static _Atomic bool                 gInputMuted = false;
static _Atomic float                gOutputVolumeScalar = 1.0f;
static _Atomic bool                 gOutputMuted = false;

// Real-time loopback ring buffer (interleaved stereo Float32)
static float                        gRingBuffer[kRingBufferFrames * kNumChannels];
static _Atomic int64_t              gLastWriteEndSampleTime = 0;

// MARK: - Helpers

static float ScalarToDecibels(float scalar) {
  if (scalar <= 0.0f) return kVolume_MinDB;
  if (scalar >= 1.0f) return kVolume_MaxDB;
  float db = 20.0f * log10f(scalar);
  if (db < kVolume_MinDB) db = kVolume_MinDB;
  if (db > kVolume_MaxDB) db = kVolume_MaxDB;
  return db;
}

static float DecibelsToScalar(float db) {
  if (db <= kVolume_MinDB) return 0.0f;
  if (db >= kVolume_MaxDB) return 1.0f;
  return powf(10.0f, db / 20.0f);
}

static void UpdateHostTicksPerFrame(Float64 sampleRate) {
  struct mach_timebase_info timebase;
  mach_timebase_info(&timebase);
  Float64 hostClockFreq = ((Float64)timebase.denom / (Float64)timebase.numer) * 1000000000.0;
  gDeviceHostTicksPerFrame = hostClockFreq / sampleRate;
}

static void FillStreamFormat(AudioStreamBasicDescription* outDesc, Float64 sampleRate) {
  memset(outDesc, 0, sizeof(*outDesc));
  outDesc->mSampleRate = sampleRate;
  outDesc->mFormatID = kAudioFormatLinearPCM;
  outDesc->mFormatFlags =
      kAudioFormatFlagIsFloat | kAudioFormatFlagsNativeEndian | kAudioFormatFlagIsPacked;
  outDesc->mBytesPerPacket = kBytesPerFrame;
  outDesc->mFramesPerPacket = 1;
  outDesc->mBytesPerFrame = kBytesPerFrame;
  outDesc->mChannelsPerFrame = kNumChannels;
  outDesc->mBitsPerChannel = kBitsPerChannel;
}

static Boolean IsSupportedSampleRate(Float64 rate) {
  for (size_t i = 0; i < kNumSupportedSampleRates; i++) {
    if (fabs(rate - kSupportedSampleRates[i]) < 0.5) {
      return true;
    }
  }
  return false;
}

// MARK: - Forward Declarations

static HRESULT LoomVoice_QueryInterface(void* inDriver, REFIID inUUID, LPVOID* outInterface);
static ULONG   LoomVoice_AddRef(void* inDriver);
static ULONG   LoomVoice_Release(void* inDriver);
static OSStatus LoomVoice_Initialize(AudioServerPlugInDriverRef inDriver, AudioServerPlugInHostRef inHost);
static OSStatus LoomVoice_CreateDevice(AudioServerPlugInDriverRef inDriver, CFDictionaryRef inDescription, const AudioServerPlugInClientInfo* inClientInfo, AudioObjectID* outDeviceObjectID);
static OSStatus LoomVoice_DestroyDevice(AudioServerPlugInDriverRef inDriver, AudioObjectID inDeviceObjectID);
static OSStatus LoomVoice_AddDeviceClient(AudioServerPlugInDriverRef inDriver, AudioObjectID inDeviceObjectID, const AudioServerPlugInClientInfo* inClientInfo);
static OSStatus LoomVoice_RemoveDeviceClient(AudioServerPlugInDriverRef inDriver, AudioObjectID inDeviceObjectID, const AudioServerPlugInClientInfo* inClientInfo);
static OSStatus LoomVoice_PerformDeviceConfigurationChange(AudioServerPlugInDriverRef inDriver, AudioObjectID inDeviceObjectID, UInt64 inChangeAction, void* inChangeInfo);
static OSStatus LoomVoice_AbortDeviceConfigurationChange(AudioServerPlugInDriverRef inDriver, AudioObjectID inDeviceObjectID, UInt64 inChangeAction, void* inChangeInfo);
static Boolean  LoomVoice_HasProperty(AudioServerPlugInDriverRef inDriver, AudioObjectID inObjectID, pid_t inClientProcessID, const AudioObjectPropertyAddress* inAddress);
static OSStatus LoomVoice_IsPropertySettable(AudioServerPlugInDriverRef inDriver, AudioObjectID inObjectID, pid_t inClientProcessID, const AudioObjectPropertyAddress* inAddress, Boolean* outIsSettable);
static OSStatus LoomVoice_GetPropertyDataSize(AudioServerPlugInDriverRef inDriver, AudioObjectID inObjectID, pid_t inClientProcessID, const AudioObjectPropertyAddress* inAddress, UInt32 inQualifierDataSize, const void* inQualifierData, UInt32* outDataSize);
static OSStatus LoomVoice_GetPropertyData(AudioServerPlugInDriverRef inDriver, AudioObjectID inObjectID, pid_t inClientProcessID, const AudioObjectPropertyAddress* inAddress, UInt32 inQualifierDataSize, const void* inQualifierData, UInt32 inDataSize, UInt32* outDataSize, void* outData);
static OSStatus LoomVoice_SetPropertyData(AudioServerPlugInDriverRef inDriver, AudioObjectID inObjectID, pid_t inClientProcessID, const AudioObjectPropertyAddress* inAddress, UInt32 inQualifierDataSize, const void* inQualifierData, UInt32 inDataSize, const void* inData);
static OSStatus LoomVoice_StartIO(AudioServerPlugInDriverRef inDriver, AudioObjectID inDeviceObjectID, UInt32 inClientID);
static OSStatus LoomVoice_StopIO(AudioServerPlugInDriverRef inDriver, AudioObjectID inDeviceObjectID, UInt32 inClientID);
static OSStatus LoomVoice_GetZeroTimeStamp(AudioServerPlugInDriverRef inDriver, AudioObjectID inDeviceObjectID, UInt32 inClientID, Float64* outSampleTime, UInt64* outHostTime, UInt64* outSeed);
static OSStatus LoomVoice_WillDoIOOperation(AudioServerPlugInDriverRef inDriver, AudioObjectID inDeviceObjectID, UInt32 inClientID, UInt32 inOperationID, Boolean* outWillDo, Boolean* outWillDoInPlace);
static OSStatus LoomVoice_BeginIOOperation(AudioServerPlugInDriverRef inDriver, AudioObjectID inDeviceObjectID, UInt32 inClientID, UInt32 inOperationID, UInt32 inIOBufferFrameSize, const AudioServerPlugInIOCycleInfo* inIOCycleInfo);
static OSStatus LoomVoice_DoIOOperation(AudioServerPlugInDriverRef inDriver, AudioObjectID inDeviceObjectID, AudioObjectID inStreamObjectID, UInt32 inClientID, UInt32 inOperationID, UInt32 inIOBufferFrameSize, const AudioServerPlugInIOCycleInfo* inIOCycleInfo, void* ioMainBuffer, void* ioSecondaryBuffer);
static OSStatus LoomVoice_EndIOOperation(AudioServerPlugInDriverRef inDriver, AudioObjectID inDeviceObjectID, UInt32 inClientID, UInt32 inOperationID, UInt32 inIOBufferFrameSize, const AudioServerPlugInIOCycleInfo* inIOCycleInfo);

// MARK: - Driver Interface VTable

static AudioServerPlugInDriverInterface gLoomVoiceDriverInterface = {
  NULL,
  LoomVoice_QueryInterface,
  LoomVoice_AddRef,
  LoomVoice_Release,
  LoomVoice_Initialize,
  LoomVoice_CreateDevice,
  LoomVoice_DestroyDevice,
  LoomVoice_AddDeviceClient,
  LoomVoice_RemoveDeviceClient,
  LoomVoice_PerformDeviceConfigurationChange,
  LoomVoice_AbortDeviceConfigurationChange,
  LoomVoice_HasProperty,
  LoomVoice_IsPropertySettable,
  LoomVoice_GetPropertyDataSize,
  LoomVoice_GetPropertyData,
  LoomVoice_SetPropertyData,
  LoomVoice_StartIO,
  LoomVoice_StopIO,
  LoomVoice_GetZeroTimeStamp,
  LoomVoice_WillDoIOOperation,
  LoomVoice_BeginIOOperation,
  LoomVoice_DoIOOperation,
  LoomVoice_EndIOOperation,
};

static AudioServerPlugInDriverInterface* gLoomVoiceDriverInterfacePtr = &gLoomVoiceDriverInterface;
static AudioServerPlugInDriverRef        gLoomVoiceDriverRef = &gLoomVoiceDriverInterfacePtr;

// MARK: - Factory Entry Point

void* LoomVoiceDriverCreate(CFAllocatorRef inAllocator, CFUUIDRef inRequestedTypeUUID) {
  (void)inAllocator;
  if (CFEqual(inRequestedTypeUUID, kAudioServerPlugInTypeUUID)) {
    return gLoomVoiceDriverRef;
  }
  return NULL;
}

// MARK: - IUnknown

static HRESULT LoomVoice_QueryInterface(void* inDriver, REFIID inUUID, LPVOID* outInterface) {
  if (inDriver != gLoomVoiceDriverRef || outInterface == NULL) {
    return kAudioHardwareBadObjectError;
  }

  CFUUIDRef requestedUUID = CFUUIDCreateFromUUIDBytes(NULL, inUUID);
  if (requestedUUID == NULL) {
    return E_NOINTERFACE;
  }

  HRESULT result = E_NOINTERFACE;
  if (CFEqual(requestedUUID, IUnknownUUID) ||
      CFEqual(requestedUUID, kAudioServerPlugInDriverInterfaceUUID)) {
    pthread_mutex_lock(&gPlugInStateMutex);
    gPlugInRefCount++;
    pthread_mutex_unlock(&gPlugInStateMutex);
    *outInterface = gLoomVoiceDriverRef;
    result = S_OK;
  }
  CFRelease(requestedUUID);
  return result;
}

static ULONG LoomVoice_AddRef(void* inDriver) {
  if (inDriver != gLoomVoiceDriverRef) return 0;
  pthread_mutex_lock(&gPlugInStateMutex);
  ULONG count = ++gPlugInRefCount;
  pthread_mutex_unlock(&gPlugInStateMutex);
  return count;
}

static ULONG LoomVoice_Release(void* inDriver) {
  if (inDriver != gLoomVoiceDriverRef) return 0;
  pthread_mutex_lock(&gPlugInStateMutex);
  ULONG count = gPlugInRefCount > 0 ? --gPlugInRefCount : 0;
  pthread_mutex_unlock(&gPlugInStateMutex);
  return count;
}

// MARK: - Basic Lifecycle

static OSStatus LoomVoice_Initialize(AudioServerPlugInDriverRef inDriver, AudioServerPlugInHostRef inHost) {
  if (inDriver != gLoomVoiceDriverRef) return kAudioHardwareBadObjectError;
  pthread_mutex_lock(&gPlugInStateMutex);
  gPlugInHost = inHost;
  gDeviceSampleRate = 48000.0;
  UpdateHostTicksPerFrame(gDeviceSampleRate);
  memset(gRingBuffer, 0, sizeof(gRingBuffer));
  atomic_store(&gLastWriteEndSampleTime, 0);
  pthread_mutex_unlock(&gPlugInStateMutex);
  return noErr;
}

static OSStatus LoomVoice_CreateDevice(
    AudioServerPlugInDriverRef inDriver,
    CFDictionaryRef inDescription,
    const AudioServerPlugInClientInfo* inClientInfo,
    AudioObjectID* outDeviceObjectID) {
  (void)inDriver; (void)inDescription; (void)inClientInfo; (void)outDeviceObjectID;
  return kAudioHardwareUnsupportedOperationError;
}

static OSStatus LoomVoice_DestroyDevice(AudioServerPlugInDriverRef inDriver, AudioObjectID inDeviceObjectID) {
  (void)inDriver; (void)inDeviceObjectID;
  return kAudioHardwareUnsupportedOperationError;
}

static OSStatus LoomVoice_AddDeviceClient(
    AudioServerPlugInDriverRef inDriver,
    AudioObjectID inDeviceObjectID,
    const AudioServerPlugInClientInfo* inClientInfo) {
  (void)inClientInfo;
  if (inDriver != gLoomVoiceDriverRef || inDeviceObjectID != kObjectID_Device) {
    return kAudioHardwareBadObjectError;
  }
  return noErr;
}

static OSStatus LoomVoice_RemoveDeviceClient(
    AudioServerPlugInDriverRef inDriver,
    AudioObjectID inDeviceObjectID,
    const AudioServerPlugInClientInfo* inClientInfo) {
  (void)inClientInfo;
  if (inDriver != gLoomVoiceDriverRef || inDeviceObjectID != kObjectID_Device) {
    return kAudioHardwareBadObjectError;
  }
  return noErr;
}

static OSStatus LoomVoice_PerformDeviceConfigurationChange(
    AudioServerPlugInDriverRef inDriver,
    AudioObjectID inDeviceObjectID,
    UInt64 inChangeAction,
    void* inChangeInfo) {
  (void)inChangeInfo;
  if (inDriver != gLoomVoiceDriverRef || inDeviceObjectID != kObjectID_Device) {
    return kAudioHardwareBadObjectError;
  }

  Float64 newRate = (Float64)inChangeAction;
  if (IsSupportedSampleRate(newRate)) {
    pthread_mutex_lock(&gPlugInStateMutex);
    gDeviceSampleRate = newRate;
    UpdateHostTicksPerFrame(gDeviceSampleRate);
    memset(gRingBuffer, 0, sizeof(gRingBuffer));
    atomic_store(&gLastWriteEndSampleTime, 0);
    pthread_mutex_unlock(&gPlugInStateMutex);
  }
  return noErr;
}

static OSStatus LoomVoice_AbortDeviceConfigurationChange(
    AudioServerPlugInDriverRef inDriver,
    AudioObjectID inDeviceObjectID,
    UInt64 inChangeAction,
    void* inChangeInfo) {
  (void)inDriver; (void)inDeviceObjectID; (void)inChangeAction; (void)inChangeInfo;
  return noErr;
}

// MARK: - Property Dispatch: PlugIn

static Boolean PlugIn_HasProperty(const AudioObjectPropertyAddress* inAddress) {
  switch (inAddress->mSelector) {
    case kAudioObjectPropertyBaseClass:
    case kAudioObjectPropertyClass:
    case kAudioObjectPropertyOwner:
    case kAudioObjectPropertyManufacturer:
    case kAudioObjectPropertyOwnedObjects:
    case kAudioPlugInPropertyDeviceList:
    case kAudioPlugInPropertyTranslateUIDToDevice:
    case kAudioPlugInPropertyResourceBundle:
      return true;
    default:
      return false;
  }
}

static OSStatus PlugIn_GetPropertyDataSize(const AudioObjectPropertyAddress* inAddress, UInt32* outDataSize) {
  switch (inAddress->mSelector) {
    case kAudioObjectPropertyBaseClass:
    case kAudioObjectPropertyClass:
      *outDataSize = sizeof(AudioClassID);
      return noErr;
    case kAudioObjectPropertyOwner:
    case kAudioObjectPropertyOwnedObjects:
    case kAudioPlugInPropertyDeviceList:
    case kAudioPlugInPropertyTranslateUIDToDevice:
      *outDataSize = sizeof(AudioObjectID);
      return noErr;
    case kAudioObjectPropertyManufacturer:
    case kAudioPlugInPropertyResourceBundle:
      *outDataSize = sizeof(CFStringRef);
      return noErr;
    default:
      return kAudioHardwareUnknownPropertyError;
  }
}

static OSStatus PlugIn_GetPropertyData(
    const AudioObjectPropertyAddress* inAddress,
    UInt32 inQualifierDataSize,
    const void* inQualifierData,
    UInt32 inDataSize,
    UInt32* outDataSize,
    void* outData) {
  switch (inAddress->mSelector) {
    case kAudioObjectPropertyBaseClass:
      if (inDataSize < sizeof(AudioClassID)) return kAudioHardwareBadPropertySizeError;
      *((AudioClassID*)outData) = kAudioObjectClassID;
      *outDataSize = sizeof(AudioClassID);
      return noErr;
    case kAudioObjectPropertyClass:
      if (inDataSize < sizeof(AudioClassID)) return kAudioHardwareBadPropertySizeError;
      *((AudioClassID*)outData) = kAudioPlugInClassID;
      *outDataSize = sizeof(AudioClassID);
      return noErr;
    case kAudioObjectPropertyOwner:
      if (inDataSize < sizeof(AudioObjectID)) return kAudioHardwareBadPropertySizeError;
      *((AudioObjectID*)outData) = kAudioObjectUnknown;
      *outDataSize = sizeof(AudioObjectID);
      return noErr;
    case kAudioObjectPropertyManufacturer:
      if (inDataSize < sizeof(CFStringRef)) return kAudioHardwareBadPropertySizeError;
      *((CFStringRef*)outData) = CFSTR(kDevice_Manufacturer);
      *outDataSize = sizeof(CFStringRef);
      return noErr;
    case kAudioObjectPropertyOwnedObjects:
    case kAudioPlugInPropertyDeviceList: {
      UInt32 items = inDataSize / sizeof(AudioObjectID);
      if (items > 1) items = 1;
      if (items == 1) {
        ((AudioObjectID*)outData)[0] = kObjectID_Device;
      }
      *outDataSize = items * sizeof(AudioObjectID);
      return noErr;
    }
    case kAudioPlugInPropertyTranslateUIDToDevice: {
      if (inDataSize < sizeof(AudioObjectID)) return kAudioHardwareBadPropertySizeError;
      if (inQualifierDataSize < sizeof(CFStringRef) || inQualifierData == NULL) {
        return kAudioHardwareBadPropertySizeError;
      }
      CFStringRef uid = *((const CFStringRef*)inQualifierData);
      if (uid != NULL && CFEqual(uid, CFSTR(kDevice_UID))) {
        *((AudioObjectID*)outData) = kObjectID_Device;
      } else {
        *((AudioObjectID*)outData) = kAudioObjectUnknown;
      }
      *outDataSize = sizeof(AudioObjectID);
      return noErr;
    }
    case kAudioPlugInPropertyResourceBundle:
      if (inDataSize < sizeof(CFStringRef)) return kAudioHardwareBadPropertySizeError;
      *((CFStringRef*)outData) = CFSTR("");
      *outDataSize = sizeof(CFStringRef);
      return noErr;
    default:
      return kAudioHardwareUnknownPropertyError;
  }
}

// MARK: - Property Dispatch: Device ("LoomVoice")

static Boolean Device_HasProperty(const AudioObjectPropertyAddress* inAddress) {
  switch (inAddress->mSelector) {
    case kAudioObjectPropertyBaseClass:
    case kAudioObjectPropertyClass:
    case kAudioObjectPropertyOwner:
    case kAudioObjectPropertyName:
    case kAudioObjectPropertyManufacturer:
    case kAudioObjectPropertyOwnedObjects:
    case kAudioObjectPropertyControlList:
    case kAudioDevicePropertyDeviceUID:
    case kAudioDevicePropertyModelUID:
    case kAudioDevicePropertyTransportType:
    case kAudioDevicePropertyRelatedDevices:
    case kAudioDevicePropertyClockDomain:
    case kAudioDevicePropertyDeviceIsAlive:
    case kAudioDevicePropertyDeviceIsRunning:
    case kAudioDevicePropertyDeviceCanBeDefaultDevice:
    case kAudioDevicePropertyDeviceCanBeDefaultSystemDevice:
    case kAudioDevicePropertyLatency:
    case kAudioDevicePropertyStreams:
    case kAudioDevicePropertySafetyOffset:
    case kAudioDevicePropertyNominalSampleRate:
    case kAudioDevicePropertyAvailableNominalSampleRates:
    case kAudioDevicePropertyIsHidden:
    case kAudioDevicePropertyPreferredChannelsForStereo:
    case kAudioDevicePropertyPreferredChannelLayout:
    case kAudioDevicePropertyZeroTimeStampPeriod:
      return true;
    default:
      return false;
  }
}

static OSStatus Device_IsPropertySettable(const AudioObjectPropertyAddress* inAddress, Boolean* outIsSettable) {
  switch (inAddress->mSelector) {
    case kAudioDevicePropertyNominalSampleRate:
      *outIsSettable = true;
      return noErr;
    default:
      if (Device_HasProperty(inAddress)) {
        *outIsSettable = false;
        return noErr;
      }
      return kAudioHardwareUnknownPropertyError;
  }
}

static OSStatus Device_GetPropertyDataSize(const AudioObjectPropertyAddress* inAddress, UInt32* outDataSize) {
  switch (inAddress->mSelector) {
    case kAudioObjectPropertyBaseClass:
    case kAudioObjectPropertyClass:
      *outDataSize = sizeof(AudioClassID);
      return noErr;
    case kAudioObjectPropertyOwner:
    case kAudioDevicePropertyRelatedDevices:
      *outDataSize = sizeof(AudioObjectID);
      return noErr;
    case kAudioObjectPropertyName:
    case kAudioObjectPropertyManufacturer:
    case kAudioDevicePropertyDeviceUID:
    case kAudioDevicePropertyModelUID:
      *outDataSize = sizeof(CFStringRef);
      return noErr;
    case kAudioObjectPropertyOwnedObjects:
      if (inAddress->mScope == kAudioObjectPropertyScopeInput) {
        *outDataSize = 3 * sizeof(AudioObjectID); // input stream + vol + mute
      } else if (inAddress->mScope == kAudioObjectPropertyScopeOutput) {
        *outDataSize = 3 * sizeof(AudioObjectID); // output stream + vol + mute
      } else {
        *outDataSize = 6 * sizeof(AudioObjectID);
      }
      return noErr;
    case kAudioObjectPropertyControlList:
      if (inAddress->mScope == kAudioObjectPropertyScopeInput ||
          inAddress->mScope == kAudioObjectPropertyScopeOutput) {
        *outDataSize = 2 * sizeof(AudioObjectID);
      } else {
        *outDataSize = 4 * sizeof(AudioObjectID);
      }
      return noErr;
    case kAudioDevicePropertyStreams:
      if (inAddress->mScope == kAudioObjectPropertyScopeInput ||
          inAddress->mScope == kAudioObjectPropertyScopeOutput) {
        *outDataSize = sizeof(AudioObjectID);
      } else {
        *outDataSize = 2 * sizeof(AudioObjectID);
      }
      return noErr;
    case kAudioDevicePropertyTransportType:
    case kAudioDevicePropertyClockDomain:
    case kAudioDevicePropertyDeviceIsAlive:
    case kAudioDevicePropertyDeviceIsRunning:
    case kAudioDevicePropertyDeviceCanBeDefaultDevice:
    case kAudioDevicePropertyDeviceCanBeDefaultSystemDevice:
    case kAudioDevicePropertyLatency:
    case kAudioDevicePropertySafetyOffset:
    case kAudioDevicePropertyIsHidden:
    case kAudioDevicePropertyZeroTimeStampPeriod:
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioDevicePropertyNominalSampleRate:
      *outDataSize = sizeof(Float64);
      return noErr;
    case kAudioDevicePropertyAvailableNominalSampleRates:
      *outDataSize = (UInt32)(kNumSupportedSampleRates * sizeof(AudioValueRange));
      return noErr;
    case kAudioDevicePropertyPreferredChannelsForStereo:
      *outDataSize = 2 * sizeof(UInt32);
      return noErr;
    case kAudioDevicePropertyPreferredChannelLayout:
      *outDataSize = (UInt32)(offsetof(AudioChannelLayout, mChannelDescriptions) +
                              kNumChannels * sizeof(AudioChannelDescription));
      return noErr;
    default:
      return kAudioHardwareUnknownPropertyError;
  }
}

static OSStatus Device_GetPropertyData(
    const AudioObjectPropertyAddress* inAddress,
    UInt32 inDataSize,
    UInt32* outDataSize,
    void* outData) {
  switch (inAddress->mSelector) {
    case kAudioObjectPropertyBaseClass:
      if (inDataSize < sizeof(AudioClassID)) return kAudioHardwareBadPropertySizeError;
      *((AudioClassID*)outData) = kAudioObjectClassID;
      *outDataSize = sizeof(AudioClassID);
      return noErr;
    case kAudioObjectPropertyClass:
      if (inDataSize < sizeof(AudioClassID)) return kAudioHardwareBadPropertySizeError;
      *((AudioClassID*)outData) = kAudioDeviceClassID;
      *outDataSize = sizeof(AudioClassID);
      return noErr;
    case kAudioObjectPropertyOwner:
      if (inDataSize < sizeof(AudioObjectID)) return kAudioHardwareBadPropertySizeError;
      *((AudioObjectID*)outData) = kObjectID_PlugIn;
      *outDataSize = sizeof(AudioObjectID);
      return noErr;
    case kAudioObjectPropertyName:
      if (inDataSize < sizeof(CFStringRef)) return kAudioHardwareBadPropertySizeError;
      *((CFStringRef*)outData) = CFSTR(kDevice_Name);
      *outDataSize = sizeof(CFStringRef);
      return noErr;
    case kAudioObjectPropertyManufacturer:
      if (inDataSize < sizeof(CFStringRef)) return kAudioHardwareBadPropertySizeError;
      *((CFStringRef*)outData) = CFSTR(kDevice_Manufacturer);
      *outDataSize = sizeof(CFStringRef);
      return noErr;
    case kAudioDevicePropertyDeviceUID:
      if (inDataSize < sizeof(CFStringRef)) return kAudioHardwareBadPropertySizeError;
      *((CFStringRef*)outData) = CFSTR(kDevice_UID);
      *outDataSize = sizeof(CFStringRef);
      return noErr;
    case kAudioDevicePropertyModelUID:
      if (inDataSize < sizeof(CFStringRef)) return kAudioHardwareBadPropertySizeError;
      *((CFStringRef*)outData) = CFSTR(kDevice_ModelUID);
      *outDataSize = sizeof(CFStringRef);
      return noErr;
    case kAudioDevicePropertyTransportType:
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      *((UInt32*)outData) = kAudioDeviceTransportTypeVirtual;
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioDevicePropertyRelatedDevices: {
      UInt32 items = inDataSize / sizeof(AudioObjectID);
      if (items > 1) items = 1;
      if (items == 1) ((AudioObjectID*)outData)[0] = kObjectID_Device;
      *outDataSize = items * sizeof(AudioObjectID);
      return noErr;
    }
    case kAudioDevicePropertyClockDomain:
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      *((UInt32*)outData) = 0;
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioDevicePropertyDeviceIsAlive:
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      *((UInt32*)outData) = 1;
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioDevicePropertyDeviceIsRunning:
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      pthread_mutex_lock(&gPlugInStateMutex);
      *((UInt32*)outData) = gDeviceIOClientCount > 0 ? 1 : 0;
      pthread_mutex_unlock(&gPlugInStateMutex);
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioDevicePropertyDeviceCanBeDefaultDevice:
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      *((UInt32*)outData) = 1;
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioDevicePropertyDeviceCanBeDefaultSystemDevice:
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      *((UInt32*)outData) = 0;
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioDevicePropertyLatency:
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      *((UInt32*)outData) = kDeviceLatencyFrames;
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioDevicePropertySafetyOffset:
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      *((UInt32*)outData) = kSafetyOffsetFrames;
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioDevicePropertyIsHidden:
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      *((UInt32*)outData) = 0;
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioDevicePropertyZeroTimeStampPeriod:
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      *((UInt32*)outData) = kZeroTimestampPeriod;
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioDevicePropertyStreams: {
      AudioObjectID list[2];
      UInt32 total = 0;
      if (inAddress->mScope == kAudioObjectPropertyScopeInput) {
        list[0] = kObjectID_Stream_Input;
        total = 1;
      } else if (inAddress->mScope == kAudioObjectPropertyScopeOutput) {
        list[0] = kObjectID_Stream_Output;
        total = 1;
      } else {
        list[0] = kObjectID_Stream_Input;
        list[1] = kObjectID_Stream_Output;
        total = 2;
      }
      UInt32 items = inDataSize / sizeof(AudioObjectID);
      if (items > total) items = total;
      memcpy(outData, list, items * sizeof(AudioObjectID));
      *outDataSize = items * sizeof(AudioObjectID);
      return noErr;
    }
    case kAudioObjectPropertyControlList: {
      AudioObjectID list[4];
      UInt32 total = 0;
      if (inAddress->mScope == kAudioObjectPropertyScopeInput) {
        list[0] = kObjectID_Volume_Input_Master;
        list[1] = kObjectID_Mute_Input_Master;
        total = 2;
      } else if (inAddress->mScope == kAudioObjectPropertyScopeOutput) {
        list[0] = kObjectID_Volume_Output_Master;
        list[1] = kObjectID_Mute_Output_Master;
        total = 2;
      } else {
        list[0] = kObjectID_Volume_Input_Master;
        list[1] = kObjectID_Mute_Input_Master;
        list[2] = kObjectID_Volume_Output_Master;
        list[3] = kObjectID_Mute_Output_Master;
        total = 4;
      }
      UInt32 items = inDataSize / sizeof(AudioObjectID);
      if (items > total) items = total;
      memcpy(outData, list, items * sizeof(AudioObjectID));
      *outDataSize = items * sizeof(AudioObjectID);
      return noErr;
    }
    case kAudioObjectPropertyOwnedObjects: {
      AudioObjectID list[6];
      UInt32 total = 0;
      if (inAddress->mScope == kAudioObjectPropertyScopeInput) {
        list[0] = kObjectID_Stream_Input;
        list[1] = kObjectID_Volume_Input_Master;
        list[2] = kObjectID_Mute_Input_Master;
        total = 3;
      } else if (inAddress->mScope == kAudioObjectPropertyScopeOutput) {
        list[0] = kObjectID_Stream_Output;
        list[1] = kObjectID_Volume_Output_Master;
        list[2] = kObjectID_Mute_Output_Master;
        total = 3;
      } else {
        list[0] = kObjectID_Stream_Input;
        list[1] = kObjectID_Stream_Output;
        list[2] = kObjectID_Volume_Input_Master;
        list[3] = kObjectID_Mute_Input_Master;
        list[4] = kObjectID_Volume_Output_Master;
        list[5] = kObjectID_Mute_Output_Master;
        total = 6;
      }
      UInt32 items = inDataSize / sizeof(AudioObjectID);
      if (items > total) items = total;
      memcpy(outData, list, items * sizeof(AudioObjectID));
      *outDataSize = items * sizeof(AudioObjectID);
      return noErr;
    }
    case kAudioDevicePropertyNominalSampleRate:
      if (inDataSize < sizeof(Float64)) return kAudioHardwareBadPropertySizeError;
      pthread_mutex_lock(&gPlugInStateMutex);
      *((Float64*)outData) = gDeviceSampleRate;
      pthread_mutex_unlock(&gPlugInStateMutex);
      *outDataSize = sizeof(Float64);
      return noErr;
    case kAudioDevicePropertyAvailableNominalSampleRates: {
      UInt32 items = inDataSize / sizeof(AudioValueRange);
      if (items > kNumSupportedSampleRates) items = (UInt32)kNumSupportedSampleRates;
      AudioValueRange* ranges = (AudioValueRange*)outData;
      for (UInt32 i = 0; i < items; i++) {
        ranges[i].mMinimum = kSupportedSampleRates[i];
        ranges[i].mMaximum = kSupportedSampleRates[i];
      }
      *outDataSize = items * sizeof(AudioValueRange);
      return noErr;
    }
    case kAudioDevicePropertyPreferredChannelsForStereo:
      if (inDataSize < 2 * sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      ((UInt32*)outData)[0] = 1;
      ((UInt32*)outData)[1] = 2;
      *outDataSize = 2 * sizeof(UInt32);
      return noErr;
    case kAudioDevicePropertyPreferredChannelLayout: {
      UInt32 needed = (UInt32)(offsetof(AudioChannelLayout, mChannelDescriptions) +
                               kNumChannels * sizeof(AudioChannelDescription));
      if (inDataSize < needed) return kAudioHardwareBadPropertySizeError;
      AudioChannelLayout* layout = (AudioChannelLayout*)outData;
      memset(layout, 0, needed);
      layout->mChannelLayoutTag = kAudioChannelLayoutTag_UseChannelDescriptions;
      layout->mNumberChannelDescriptions = kNumChannels;
      layout->mChannelDescriptions[0].mChannelLabel = kAudioChannelLabel_Left;
      layout->mChannelDescriptions[1].mChannelLabel = kAudioChannelLabel_Right;
      *outDataSize = needed;
      return noErr;
    }
    default:
      return kAudioHardwareUnknownPropertyError;
  }
}

static OSStatus Device_SetPropertyData(
    const AudioObjectPropertyAddress* inAddress,
    UInt32 inDataSize,
    const void* inData) {
  if (inAddress->mSelector == kAudioDevicePropertyNominalSampleRate) {
    if (inDataSize < sizeof(Float64)) return kAudioHardwareBadPropertySizeError;
    Float64 newRate = *((const Float64*)inData);
    if (!IsSupportedSampleRate(newRate)) return kAudioDeviceUnsupportedFormatError;

    pthread_mutex_lock(&gPlugInStateMutex);
    Float64 currentRate = gDeviceSampleRate;
    AudioServerPlugInHostRef host = gPlugInHost;
    pthread_mutex_unlock(&gPlugInStateMutex);

    if (fabs(newRate - currentRate) >= 0.5 && host != NULL) {
      host->RequestDeviceConfigurationChange(host, kObjectID_Device, (UInt64)llround(newRate), NULL);
    }
    return noErr;
  }
  return kAudioHardwareUnknownPropertyError;
}

// MARK: - Property Dispatch: Streams

static Boolean Stream_HasProperty(const AudioObjectPropertyAddress* inAddress) {
  switch (inAddress->mSelector) {
    case kAudioObjectPropertyBaseClass:
    case kAudioObjectPropertyClass:
    case kAudioObjectPropertyOwner:
    case kAudioStreamPropertyIsActive:
    case kAudioStreamPropertyDirection:
    case kAudioStreamPropertyTerminalType:
    case kAudioStreamPropertyStartingChannel:
    case kAudioStreamPropertyLatency:
    case kAudioStreamPropertyVirtualFormat:
    case kAudioStreamPropertyPhysicalFormat:
    case kAudioStreamPropertyAvailableVirtualFormats:
    case kAudioStreamPropertyAvailablePhysicalFormats:
      return true;
    default:
      return false;
  }
}

static OSStatus Stream_IsPropertySettable(const AudioObjectPropertyAddress* inAddress, Boolean* outIsSettable) {
  switch (inAddress->mSelector) {
    case kAudioStreamPropertyIsActive:
    case kAudioStreamPropertyVirtualFormat:
    case kAudioStreamPropertyPhysicalFormat:
      *outIsSettable = true;
      return noErr;
    default:
      if (Stream_HasProperty(inAddress)) {
        *outIsSettable = false;
        return noErr;
      }
      return kAudioHardwareUnknownPropertyError;
  }
}

static OSStatus Stream_GetPropertyDataSize(const AudioObjectPropertyAddress* inAddress, UInt32* outDataSize) {
  switch (inAddress->mSelector) {
    case kAudioObjectPropertyBaseClass:
    case kAudioObjectPropertyClass:
      *outDataSize = sizeof(AudioClassID);
      return noErr;
    case kAudioObjectPropertyOwner:
      *outDataSize = sizeof(AudioObjectID);
      return noErr;
    case kAudioStreamPropertyIsActive:
    case kAudioStreamPropertyDirection:
    case kAudioStreamPropertyTerminalType:
    case kAudioStreamPropertyStartingChannel:
    case kAudioStreamPropertyLatency:
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioStreamPropertyVirtualFormat:
    case kAudioStreamPropertyPhysicalFormat:
      *outDataSize = sizeof(AudioStreamBasicDescription);
      return noErr;
    case kAudioStreamPropertyAvailableVirtualFormats:
    case kAudioStreamPropertyAvailablePhysicalFormats:
      *outDataSize = (UInt32)(kNumSupportedSampleRates * sizeof(AudioStreamRangedDescription));
      return noErr;
    default:
      return kAudioHardwareUnknownPropertyError;
  }
}

static OSStatus Stream_GetPropertyData(
    AudioObjectID inObjectID,
    const AudioObjectPropertyAddress* inAddress,
    UInt32 inDataSize,
    UInt32* outDataSize,
    void* outData) {
  Boolean isInput = (inObjectID == kObjectID_Stream_Input);
  switch (inAddress->mSelector) {
    case kAudioObjectPropertyBaseClass:
      if (inDataSize < sizeof(AudioClassID)) return kAudioHardwareBadPropertySizeError;
      *((AudioClassID*)outData) = kAudioObjectClassID;
      *outDataSize = sizeof(AudioClassID);
      return noErr;
    case kAudioObjectPropertyClass:
      if (inDataSize < sizeof(AudioClassID)) return kAudioHardwareBadPropertySizeError;
      *((AudioClassID*)outData) = kAudioStreamClassID;
      *outDataSize = sizeof(AudioClassID);
      return noErr;
    case kAudioObjectPropertyOwner:
      if (inDataSize < sizeof(AudioObjectID)) return kAudioHardwareBadPropertySizeError;
      *((AudioObjectID*)outData) = kObjectID_Device;
      *outDataSize = sizeof(AudioObjectID);
      return noErr;
    case kAudioStreamPropertyIsActive:
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      pthread_mutex_lock(&gPlugInStateMutex);
      *((UInt32*)outData) = (isInput ? gStreamInputActive : gStreamOutputActive) ? 1 : 0;
      pthread_mutex_unlock(&gPlugInStateMutex);
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioStreamPropertyDirection:
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      *((UInt32*)outData) = isInput ? 1 : 0; // 1 = input, 0 = output
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioStreamPropertyTerminalType:
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      *((UInt32*)outData) = isInput ? kAudioStreamTerminalTypeMicrophone : kAudioStreamTerminalTypeSpeaker;
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioStreamPropertyStartingChannel:
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      *((UInt32*)outData) = 1;
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioStreamPropertyLatency:
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      *((UInt32*)outData) = 0;
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioStreamPropertyVirtualFormat:
    case kAudioStreamPropertyPhysicalFormat:
      if (inDataSize < sizeof(AudioStreamBasicDescription)) return kAudioHardwareBadPropertySizeError;
      pthread_mutex_lock(&gPlugInStateMutex);
      FillStreamFormat((AudioStreamBasicDescription*)outData, gDeviceSampleRate);
      pthread_mutex_unlock(&gPlugInStateMutex);
      *outDataSize = sizeof(AudioStreamBasicDescription);
      return noErr;
    case kAudioStreamPropertyAvailableVirtualFormats:
    case kAudioStreamPropertyAvailablePhysicalFormats: {
      UInt32 items = inDataSize / sizeof(AudioStreamRangedDescription);
      if (items > kNumSupportedSampleRates) items = (UInt32)kNumSupportedSampleRates;
      AudioStreamRangedDescription* descs = (AudioStreamRangedDescription*)outData;
      for (UInt32 i = 0; i < items; i++) {
        FillStreamFormat(&descs[i].mFormat, kSupportedSampleRates[i]);
        descs[i].mSampleRateRange.mMinimum = kSupportedSampleRates[i];
        descs[i].mSampleRateRange.mMaximum = kSupportedSampleRates[i];
      }
      *outDataSize = items * sizeof(AudioStreamRangedDescription);
      return noErr;
    }
    default:
      return kAudioHardwareUnknownPropertyError;
  }
}

static OSStatus Stream_SetPropertyData(
    AudioObjectID inObjectID,
    const AudioObjectPropertyAddress* inAddress,
    UInt32 inDataSize,
    const void* inData) {
  Boolean isInput = (inObjectID == kObjectID_Stream_Input);
  switch (inAddress->mSelector) {
    case kAudioStreamPropertyIsActive:
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      pthread_mutex_lock(&gPlugInStateMutex);
      if (isInput) {
        gStreamInputActive = (*((const UInt32*)inData) != 0);
      } else {
        gStreamOutputActive = (*((const UInt32*)inData) != 0);
      }
      pthread_mutex_unlock(&gPlugInStateMutex);
      return noErr;
    case kAudioStreamPropertyVirtualFormat:
    case kAudioStreamPropertyPhysicalFormat: {
      if (inDataSize < sizeof(AudioStreamBasicDescription)) return kAudioHardwareBadPropertySizeError;
      const AudioStreamBasicDescription* fmt = (const AudioStreamBasicDescription*)inData;
      if (fmt->mFormatID != kAudioFormatLinearPCM ||
          fmt->mChannelsPerFrame != kNumChannels ||
          fmt->mBitsPerChannel != kBitsPerChannel ||
          !IsSupportedSampleRate(fmt->mSampleRate)) {
        return kAudioDeviceUnsupportedFormatError;
      }
      pthread_mutex_lock(&gPlugInStateMutex);
      Float64 currentRate = gDeviceSampleRate;
      AudioServerPlugInHostRef host = gPlugInHost;
      pthread_mutex_unlock(&gPlugInStateMutex);
      if (fabs(fmt->mSampleRate - currentRate) >= 0.5 && host != NULL) {
        host->RequestDeviceConfigurationChange(
            host, kObjectID_Device, (UInt64)llround(fmt->mSampleRate), NULL);
      }
      return noErr;
    }
    default:
      return kAudioHardwareUnknownPropertyError;
  }
}

// MARK: - Property Dispatch: Volume & Mute Controls

static Boolean Control_HasProperty(AudioObjectID inObjectID, const AudioObjectPropertyAddress* inAddress) {
  Boolean isVolume = (inObjectID == kObjectID_Volume_Input_Master ||
                      inObjectID == kObjectID_Volume_Output_Master);
  switch (inAddress->mSelector) {
    case kAudioObjectPropertyBaseClass:
    case kAudioObjectPropertyClass:
    case kAudioObjectPropertyOwner:
    case kAudioControlPropertyScope:
    case kAudioControlPropertyElement:
      return true;
    case kAudioLevelControlPropertyScalarValue:
    case kAudioLevelControlPropertyDecibelValue:
    case kAudioLevelControlPropertyDecibelRange:
    case kAudioLevelControlPropertyConvertScalarToDecibels:
    case kAudioLevelControlPropertyConvertDecibelsToScalar:
      return isVolume;
    case kAudioBooleanControlPropertyValue:
      return !isVolume;
    default:
      return false;
  }
}

static OSStatus Control_IsPropertySettable(
    AudioObjectID inObjectID,
    const AudioObjectPropertyAddress* inAddress,
    Boolean* outIsSettable) {
  if (!Control_HasProperty(inObjectID, inAddress)) {
    return kAudioHardwareUnknownPropertyError;
  }
  switch (inAddress->mSelector) {
    case kAudioLevelControlPropertyScalarValue:
    case kAudioLevelControlPropertyDecibelValue:
    case kAudioBooleanControlPropertyValue:
      *outIsSettable = true;
      return noErr;
    default:
      *outIsSettable = false;
      return noErr;
  }
}

static OSStatus Control_GetPropertyDataSize(
    AudioObjectID inObjectID,
    const AudioObjectPropertyAddress* inAddress,
    UInt32* outDataSize) {
  if (!Control_HasProperty(inObjectID, inAddress)) {
    return kAudioHardwareUnknownPropertyError;
  }
  switch (inAddress->mSelector) {
    case kAudioObjectPropertyBaseClass:
    case kAudioObjectPropertyClass:
      *outDataSize = sizeof(AudioClassID);
      return noErr;
    case kAudioObjectPropertyOwner:
      *outDataSize = sizeof(AudioObjectID);
      return noErr;
    case kAudioControlPropertyScope:
    case kAudioControlPropertyElement:
    case kAudioBooleanControlPropertyValue:
      *outDataSize = sizeof(UInt32);
      return noErr;
    case kAudioLevelControlPropertyScalarValue:
    case kAudioLevelControlPropertyDecibelValue:
    case kAudioLevelControlPropertyConvertScalarToDecibels:
    case kAudioLevelControlPropertyConvertDecibelsToScalar:
      *outDataSize = sizeof(Float32);
      return noErr;
    case kAudioLevelControlPropertyDecibelRange:
      *outDataSize = sizeof(AudioValueRange);
      return noErr;
    default:
      return kAudioHardwareUnknownPropertyError;
  }
}

static OSStatus Control_GetPropertyData(
    AudioObjectID inObjectID,
    const AudioObjectPropertyAddress* inAddress,
    UInt32 inDataSize,
    UInt32* outDataSize,
    void* outData) {
  Boolean isInput = (inObjectID == kObjectID_Volume_Input_Master ||
                     inObjectID == kObjectID_Mute_Input_Master);
  Boolean isVolume = (inObjectID == kObjectID_Volume_Input_Master ||
                      inObjectID == kObjectID_Volume_Output_Master);

  switch (inAddress->mSelector) {
    case kAudioObjectPropertyBaseClass:
      if (inDataSize < sizeof(AudioClassID)) return kAudioHardwareBadPropertySizeError;
      *((AudioClassID*)outData) = isVolume ? kAudioLevelControlClassID : kAudioBooleanControlClassID;
      *outDataSize = sizeof(AudioClassID);
      return noErr;
    case kAudioObjectPropertyClass:
      if (inDataSize < sizeof(AudioClassID)) return kAudioHardwareBadPropertySizeError;
      *((AudioClassID*)outData) = isVolume ? kAudioVolumeControlClassID : kAudioMuteControlClassID;
      *outDataSize = sizeof(AudioClassID);
      return noErr;
    case kAudioObjectPropertyOwner:
      if (inDataSize < sizeof(AudioObjectID)) return kAudioHardwareBadPropertySizeError;
      *((AudioObjectID*)outData) = kObjectID_Device;
      *outDataSize = sizeof(AudioObjectID);
      return noErr;
    case kAudioControlPropertyScope:
      if (inDataSize < sizeof(AudioObjectPropertyScope)) return kAudioHardwareBadPropertySizeError;
      *((AudioObjectPropertyScope*)outData) =
          isInput ? kAudioObjectPropertyScopeInput : kAudioObjectPropertyScopeOutput;
      *outDataSize = sizeof(AudioObjectPropertyScope);
      return noErr;
    case kAudioControlPropertyElement:
      if (inDataSize < sizeof(AudioObjectPropertyElement)) return kAudioHardwareBadPropertySizeError;
      *((AudioObjectPropertyElement*)outData) = kAudioObjectPropertyElementMain;
      *outDataSize = sizeof(AudioObjectPropertyElement);
      return noErr;
    case kAudioLevelControlPropertyScalarValue:
      if (!isVolume) return kAudioHardwareUnknownPropertyError;
      if (inDataSize < sizeof(Float32)) return kAudioHardwareBadPropertySizeError;
      *((Float32*)outData) = isInput ? atomic_load(&gInputVolumeScalar) : atomic_load(&gOutputVolumeScalar);
      *outDataSize = sizeof(Float32);
      return noErr;
    case kAudioLevelControlPropertyDecibelValue: {
      if (!isVolume) return kAudioHardwareUnknownPropertyError;
      if (inDataSize < sizeof(Float32)) return kAudioHardwareBadPropertySizeError;
      float s = isInput ? atomic_load(&gInputVolumeScalar) : atomic_load(&gOutputVolumeScalar);
      *((Float32*)outData) = ScalarToDecibels(s);
      *outDataSize = sizeof(Float32);
      return noErr;
    }
    case kAudioLevelControlPropertyDecibelRange: {
      if (!isVolume) return kAudioHardwareUnknownPropertyError;
      if (inDataSize < sizeof(AudioValueRange)) return kAudioHardwareBadPropertySizeError;
      AudioValueRange* r = (AudioValueRange*)outData;
      r->mMinimum = kVolume_MinDB;
      r->mMaximum = kVolume_MaxDB;
      *outDataSize = sizeof(AudioValueRange);
      return noErr;
    }
    case kAudioLevelControlPropertyConvertScalarToDecibels: {
      if (!isVolume) return kAudioHardwareUnknownPropertyError;
      if (inDataSize < sizeof(Float32)) return kAudioHardwareBadPropertySizeError;
      Float32 v = *((Float32*)outData);
      *((Float32*)outData) = ScalarToDecibels(v);
      *outDataSize = sizeof(Float32);
      return noErr;
    }
    case kAudioLevelControlPropertyConvertDecibelsToScalar: {
      if (!isVolume) return kAudioHardwareUnknownPropertyError;
      if (inDataSize < sizeof(Float32)) return kAudioHardwareBadPropertySizeError;
      Float32 db = *((Float32*)outData);
      *((Float32*)outData) = DecibelsToScalar(db);
      *outDataSize = sizeof(Float32);
      return noErr;
    }
    case kAudioBooleanControlPropertyValue:
      if (isVolume) return kAudioHardwareUnknownPropertyError;
      if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
      *((UInt32*)outData) = (isInput ? atomic_load(&gInputMuted) : atomic_load(&gOutputMuted)) ? 1 : 0;
      *outDataSize = sizeof(UInt32);
      return noErr;
    default:
      return kAudioHardwareUnknownPropertyError;
  }
}

static OSStatus Control_SetPropertyData(
    AudioObjectID inObjectID,
    const AudioObjectPropertyAddress* inAddress,
    UInt32 inDataSize,
    const void* inData) {
  Boolean isInput = (inObjectID == kObjectID_Volume_Input_Master ||
                     inObjectID == kObjectID_Mute_Input_Master);
  Boolean isVolume = (inObjectID == kObjectID_Volume_Input_Master ||
                      inObjectID == kObjectID_Volume_Output_Master);

  AudioObjectPropertyAddress changed[2];
  UInt32 numChanged = 0;

  if (isVolume && inAddress->mSelector == kAudioLevelControlPropertyScalarValue) {
    if (inDataSize < sizeof(Float32)) return kAudioHardwareBadPropertySizeError;
    float s = *((const Float32*)inData);
    if (s < 0.0f) s = 0.0f;
    if (s > 1.0f) s = 1.0f;
    if (isInput) atomic_store(&gInputVolumeScalar, s);
    else atomic_store(&gOutputVolumeScalar, s);
    changed[0] = (AudioObjectPropertyAddress){ kAudioLevelControlPropertyScalarValue, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain };
    changed[1] = (AudioObjectPropertyAddress){ kAudioLevelControlPropertyDecibelValue, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain };
    numChanged = 2;
  } else if (isVolume && inAddress->mSelector == kAudioLevelControlPropertyDecibelValue) {
    if (inDataSize < sizeof(Float32)) return kAudioHardwareBadPropertySizeError;
    float s = DecibelsToScalar(*((const Float32*)inData));
    if (isInput) atomic_store(&gInputVolumeScalar, s);
    else atomic_store(&gOutputVolumeScalar, s);
    changed[0] = (AudioObjectPropertyAddress){ kAudioLevelControlPropertyScalarValue, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain };
    changed[1] = (AudioObjectPropertyAddress){ kAudioLevelControlPropertyDecibelValue, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain };
    numChanged = 2;
  } else if (!isVolume && inAddress->mSelector == kAudioBooleanControlPropertyValue) {
    if (inDataSize < sizeof(UInt32)) return kAudioHardwareBadPropertySizeError;
    bool muted = (*((const UInt32*)inData) != 0);
    if (isInput) atomic_store(&gInputMuted, muted);
    else atomic_store(&gOutputMuted, muted);
    changed[0] = (AudioObjectPropertyAddress){ kAudioBooleanControlPropertyValue, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain };
    numChanged = 1;
  } else {
    return kAudioHardwareUnknownPropertyError;
  }

  if (numChanged > 0 && gPlugInHost != NULL) {
    gPlugInHost->PropertiesChanged(gPlugInHost, inObjectID, numChanged, changed);
  }
  return noErr;
}

// MARK: - Top-Level Property Entry Points

static Boolean LoomVoice_HasProperty(
    AudioServerPlugInDriverRef inDriver,
    AudioObjectID inObjectID,
    pid_t inClientProcessID,
    const AudioObjectPropertyAddress* inAddress) {
  (void)inClientProcessID;
  if (inDriver != gLoomVoiceDriverRef || inAddress == NULL) return false;
  switch (inObjectID) {
    case kObjectID_PlugIn:
      return PlugIn_HasProperty(inAddress);
    case kObjectID_Device:
      return Device_HasProperty(inAddress);
    case kObjectID_Stream_Input:
    case kObjectID_Stream_Output:
      return Stream_HasProperty(inAddress);
    case kObjectID_Volume_Input_Master:
    case kObjectID_Mute_Input_Master:
    case kObjectID_Volume_Output_Master:
    case kObjectID_Mute_Output_Master:
      return Control_HasProperty(inObjectID, inAddress);
    default:
      return false;
  }
}

static OSStatus LoomVoice_IsPropertySettable(
    AudioServerPlugInDriverRef inDriver,
    AudioObjectID inObjectID,
    pid_t inClientProcessID,
    const AudioObjectPropertyAddress* inAddress,
    Boolean* outIsSettable) {
  (void)inClientProcessID;
  if (inDriver != gLoomVoiceDriverRef || inAddress == NULL || outIsSettable == NULL) {
    return kAudioHardwareBadObjectError;
  }
  switch (inObjectID) {
    case kObjectID_PlugIn:
      if (!PlugIn_HasProperty(inAddress)) return kAudioHardwareUnknownPropertyError;
      *outIsSettable = false;
      return noErr;
    case kObjectID_Device:
      return Device_IsPropertySettable(inAddress, outIsSettable);
    case kObjectID_Stream_Input:
    case kObjectID_Stream_Output:
      return Stream_IsPropertySettable(inAddress, outIsSettable);
    case kObjectID_Volume_Input_Master:
    case kObjectID_Mute_Input_Master:
    case kObjectID_Volume_Output_Master:
    case kObjectID_Mute_Output_Master:
      return Control_IsPropertySettable(inObjectID, inAddress, outIsSettable);
    default:
      return kAudioHardwareBadObjectError;
  }
}

static OSStatus LoomVoice_GetPropertyDataSize(
    AudioServerPlugInDriverRef inDriver,
    AudioObjectID inObjectID,
    pid_t inClientProcessID,
    const AudioObjectPropertyAddress* inAddress,
    UInt32 inQualifierDataSize,
    const void* inQualifierData,
    UInt32* outDataSize) {
  (void)inClientProcessID; (void)inQualifierDataSize; (void)inQualifierData;
  if (inDriver != gLoomVoiceDriverRef || inAddress == NULL || outDataSize == NULL) {
    return kAudioHardwareBadObjectError;
  }
  switch (inObjectID) {
    case kObjectID_PlugIn:
      return PlugIn_GetPropertyDataSize(inAddress, outDataSize);
    case kObjectID_Device:
      return Device_GetPropertyDataSize(inAddress, outDataSize);
    case kObjectID_Stream_Input:
    case kObjectID_Stream_Output:
      return Stream_GetPropertyDataSize(inAddress, outDataSize);
    case kObjectID_Volume_Input_Master:
    case kObjectID_Mute_Input_Master:
    case kObjectID_Volume_Output_Master:
    case kObjectID_Mute_Output_Master:
      return Control_GetPropertyDataSize(inObjectID, inAddress, outDataSize);
    default:
      return kAudioHardwareBadObjectError;
  }
}

static OSStatus LoomVoice_GetPropertyData(
    AudioServerPlugInDriverRef inDriver,
    AudioObjectID inObjectID,
    pid_t inClientProcessID,
    const AudioObjectPropertyAddress* inAddress,
    UInt32 inQualifierDataSize,
    const void* inQualifierData,
    UInt32 inDataSize,
    UInt32* outDataSize,
    void* outData) {
  (void)inClientProcessID;
  if (inDriver != gLoomVoiceDriverRef || inAddress == NULL || outDataSize == NULL || outData == NULL) {
    return kAudioHardwareBadObjectError;
  }
  switch (inObjectID) {
    case kObjectID_PlugIn:
      return PlugIn_GetPropertyData(inAddress, inQualifierDataSize, inQualifierData, inDataSize, outDataSize, outData);
    case kObjectID_Device:
      return Device_GetPropertyData(inAddress, inDataSize, outDataSize, outData);
    case kObjectID_Stream_Input:
    case kObjectID_Stream_Output:
      return Stream_GetPropertyData(inObjectID, inAddress, inDataSize, outDataSize, outData);
    case kObjectID_Volume_Input_Master:
    case kObjectID_Mute_Input_Master:
    case kObjectID_Volume_Output_Master:
    case kObjectID_Mute_Output_Master:
      return Control_GetPropertyData(inObjectID, inAddress, inDataSize, outDataSize, outData);
    default:
      return kAudioHardwareBadObjectError;
  }
}

static OSStatus LoomVoice_SetPropertyData(
    AudioServerPlugInDriverRef inDriver,
    AudioObjectID inObjectID,
    pid_t inClientProcessID,
    const AudioObjectPropertyAddress* inAddress,
    UInt32 inQualifierDataSize,
    const void* inQualifierData,
    UInt32 inDataSize,
    const void* inData) {
  (void)inClientProcessID; (void)inQualifierDataSize; (void)inQualifierData;
  if (inDriver != gLoomVoiceDriverRef || inAddress == NULL || inData == NULL) {
    return kAudioHardwareBadObjectError;
  }
  switch (inObjectID) {
    case kObjectID_Device:
      return Device_SetPropertyData(inAddress, inDataSize, inData);
    case kObjectID_Stream_Input:
    case kObjectID_Stream_Output:
      return Stream_SetPropertyData(inObjectID, inAddress, inDataSize, inData);
    case kObjectID_Volume_Input_Master:
    case kObjectID_Mute_Input_Master:
    case kObjectID_Volume_Output_Master:
    case kObjectID_Mute_Output_Master:
      return Control_SetPropertyData(inObjectID, inAddress, inDataSize, inData);
    default:
      return kAudioHardwareUnknownPropertyError;
  }
}

// MARK: - Real-Time Audio IO Operations

static OSStatus LoomVoice_StartIO(
    AudioServerPlugInDriverRef inDriver,
    AudioObjectID inDeviceObjectID,
    UInt32 inClientID) {
  (void)inClientID;
  if (inDriver != gLoomVoiceDriverRef || inDeviceObjectID != kObjectID_Device) {
    return kAudioHardwareBadObjectError;
  }
  pthread_mutex_lock(&gPlugInStateMutex);
  if (gDeviceIOClientCount == 0) {
    memset(gRingBuffer, 0, sizeof(gRingBuffer));
    atomic_store(&gLastWriteEndSampleTime, 0);
    gDeviceNumberTimeStamps = 0;
    gDeviceAnchorHostTime = mach_absolute_time();
    UpdateHostTicksPerFrame(gDeviceSampleRate);
  }
  gDeviceIOClientCount++;
  pthread_mutex_unlock(&gPlugInStateMutex);
  return noErr;
}

static OSStatus LoomVoice_StopIO(
    AudioServerPlugInDriverRef inDriver,
    AudioObjectID inDeviceObjectID,
    UInt32 inClientID) {
  (void)inClientID;
  if (inDriver != gLoomVoiceDriverRef || inDeviceObjectID != kObjectID_Device) {
    return kAudioHardwareBadObjectError;
  }
  pthread_mutex_lock(&gPlugInStateMutex);
  if (gDeviceIOClientCount > 0) {
    gDeviceIOClientCount--;
    if (gDeviceIOClientCount == 0) {
      memset(gRingBuffer, 0, sizeof(gRingBuffer));
      atomic_store(&gLastWriteEndSampleTime, 0);
    }
  }
  pthread_mutex_unlock(&gPlugInStateMutex);
  return noErr;
}

static OSStatus LoomVoice_GetZeroTimeStamp(
    AudioServerPlugInDriverRef inDriver,
    AudioObjectID inDeviceObjectID,
    UInt32 inClientID,
    Float64* outSampleTime,
    UInt64* outHostTime,
    UInt64* outSeed) {
  (void)inClientID;
  if (inDriver != gLoomVoiceDriverRef || inDeviceObjectID != kObjectID_Device) {
    return kAudioHardwareBadObjectError;
  }

  UInt64 currentHostTime = mach_absolute_time();
  Float64 ticksPerRing = gDeviceHostTicksPerFrame * (Float64)kZeroTimestampPeriod;
  if (ticksPerRing <= 0.0) {
    *outSampleTime = 0.0;
    *outHostTime = currentHostTime;
    *outSeed = 1;
    return noErr;
  }

  UInt64 elapsedTicks = currentHostTime >= gDeviceAnchorHostTime
      ? (currentHostTime - gDeviceAnchorHostTime)
      : 0;
  UInt64 numPeriods = (UInt64)((Float64)elapsedTicks / ticksPerRing);

  gDeviceNumberTimeStamps = numPeriods;
  *outSampleTime = (Float64)(numPeriods * kZeroTimestampPeriod);
  *outHostTime = gDeviceAnchorHostTime + (UInt64)((Float64)numPeriods * ticksPerRing);
  *outSeed = 1;
  return noErr;
}

static OSStatus LoomVoice_WillDoIOOperation(
    AudioServerPlugInDriverRef inDriver,
    AudioObjectID inDeviceObjectID,
    UInt32 inClientID,
    UInt32 inOperationID,
    Boolean* outWillDo,
    Boolean* outWillDoInPlace) {
  (void)inClientID;
  if (inDriver != gLoomVoiceDriverRef || inDeviceObjectID != kObjectID_Device) {
    return kAudioHardwareBadObjectError;
  }

  switch (inOperationID) {
    case kAudioServerPlugInIOOperationWriteMix:
    case kAudioServerPlugInIOOperationReadInput:
      *outWillDo = true;
      *outWillDoInPlace = true;
      break;
    default:
      *outWillDo = false;
      *outWillDoInPlace = true;
      break;
  }
  return noErr;
}

static OSStatus LoomVoice_BeginIOOperation(
    AudioServerPlugInDriverRef inDriver,
    AudioObjectID inDeviceObjectID,
    UInt32 inClientID,
    UInt32 inOperationID,
    UInt32 inIOBufferFrameSize,
    const AudioServerPlugInIOCycleInfo* inIOCycleInfo) {
  (void)inDriver; (void)inDeviceObjectID; (void)inClientID;
  (void)inOperationID; (void)inIOBufferFrameSize; (void)inIOCycleInfo;
  return noErr;
}

static OSStatus LoomVoice_DoIOOperation(
    AudioServerPlugInDriverRef inDriver,
    AudioObjectID inDeviceObjectID,
    AudioObjectID inStreamObjectID,
    UInt32 inClientID,
    UInt32 inOperationID,
    UInt32 inIOBufferFrameSize,
    const AudioServerPlugInIOCycleInfo* inIOCycleInfo,
    void* ioMainBuffer,
    void* ioSecondaryBuffer) {
  (void)inStreamObjectID; (void)inClientID; (void)ioSecondaryBuffer;
  if (inDriver != gLoomVoiceDriverRef || inDeviceObjectID != kObjectID_Device) {
    return kAudioHardwareBadObjectError;
  }
  if (ioMainBuffer == NULL || inIOCycleInfo == NULL || inIOBufferFrameSize == 0) {
    return noErr;
  }

  float* buf = (float*)ioMainBuffer;

  if (inOperationID == kAudioServerPlugInIOOperationWriteMix) {
    int64_t sampleTime = (int64_t)llround(inIOCycleInfo->mOutputTime.mSampleTime);
    if (sampleTime < 0) sampleTime = 0;

    bool muted = atomic_load_explicit(&gOutputMuted, memory_order_relaxed);
    float gain = muted ? 0.0f : atomic_load_explicit(&gOutputVolumeScalar, memory_order_relaxed);

    // Zero any gap between previous write and current write so readers never hear stale audio
    int64_t prevEnd = atomic_load_explicit(&gLastWriteEndSampleTime, memory_order_relaxed);
    if (sampleTime > prevEnd) {
      int64_t gap = sampleTime - prevEnd;
      if (gap > (int64_t)kRingBufferFrames) gap = (int64_t)kRingBufferFrames;
      for (int64_t g = 0; g < gap; g++) {
        uint32_t idx = (uint32_t)((uint64_t)(prevEnd + g) & kRingBufferMask) * kNumChannels;
        gRingBuffer[idx] = 0.0f;
        gRingBuffer[idx + 1] = 0.0f;
      }
    }

    for (UInt32 f = 0; f < inIOBufferFrameSize; f++) {
      uint32_t ringIdx = (uint32_t)((uint64_t)(sampleTime + (int64_t)f) & kRingBufferMask) * kNumChannels;
      uint32_t bufIdx = f * kNumChannels;
      gRingBuffer[ringIdx]     = buf[bufIdx]     * gain;
      gRingBuffer[ringIdx + 1] = buf[bufIdx + 1] * gain;
    }

    atomic_store_explicit(&gLastWriteEndSampleTime, sampleTime + (int64_t)inIOBufferFrameSize, memory_order_release);
    return noErr;
  }

  if (inOperationID == kAudioServerPlugInIOOperationReadInput) {
    int64_t sampleTime = (int64_t)llround(inIOCycleInfo->mInputTime.mSampleTime);
    if (sampleTime < 0) sampleTime = 0;

    int64_t lastWriteEnd = atomic_load_explicit(&gLastWriteEndSampleTime, memory_order_acquire);
    bool muted = atomic_load_explicit(&gInputMuted, memory_order_relaxed);
    float gain = muted ? 0.0f : atomic_load_explicit(&gInputVolumeScalar, memory_order_relaxed);

    if (muted || lastWriteEnd <= sampleTime || (lastWriteEnd - sampleTime) > (int64_t)kRingBufferFrames) {
      memset(buf, 0, (size_t)inIOBufferFrameSize * kBytesPerFrame);
      return noErr;
    }

    for (UInt32 f = 0; f < inIOBufferFrameSize; f++) {
      int64_t t = sampleTime + (int64_t)f;
      uint32_t bufIdx = f * kNumChannels;
      if (t < lastWriteEnd && (lastWriteEnd - t) <= (int64_t)kRingBufferFrames) {
        uint32_t ringIdx = (uint32_t)((uint64_t)t & kRingBufferMask) * kNumChannels;
        buf[bufIdx]     = gRingBuffer[ringIdx]     * gain;
        buf[bufIdx + 1] = gRingBuffer[ringIdx + 1] * gain;
      } else {
        buf[bufIdx]     = 0.0f;
        buf[bufIdx + 1] = 0.0f;
      }
    }
    return noErr;
  }

  return noErr;
}

static OSStatus LoomVoice_EndIOOperation(
    AudioServerPlugInDriverRef inDriver,
    AudioObjectID inDeviceObjectID,
    UInt32 inClientID,
    UInt32 inOperationID,
    UInt32 inIOBufferFrameSize,
    const AudioServerPlugInIOCycleInfo* inIOCycleInfo) {
  (void)inDriver; (void)inDeviceObjectID; (void)inClientID;
  (void)inOperationID; (void)inIOBufferFrameSize; (void)inIOCycleInfo;
  return noErr;
}
