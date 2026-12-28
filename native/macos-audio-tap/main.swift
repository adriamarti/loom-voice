import AppKit
import AudioToolbox
import CoreAudio
import Darwin
import Foundation

// MARK: - Structured JSON logging on stderr (stdout is reserved for raw 16kHz PCM16 LE, except --list-apps)

private let stderrLock = NSLock()

func emitEvent(_ payload: [String: Any]) {
  stderrLock.lock()
  defer { stderrLock.unlock() }
  if let data = try? JSONSerialization.data(withJSONObject: payload),
     let str = String(data: data, encoding: .utf8) {
    let line = str + "\n"
    line.withCString { ptr in
      _ = Darwin.write(STDERR_FILENO, ptr, strlen(ptr))
    }
  }
}

// MARK: - TCC System Audio Capture preflight & native prompt (kTCCServiceAudioCapture)

private typealias TCCPreflightFn = @convention(c) (CFString, CFDictionary?) -> Int
private typealias TCCRequestFn = @convention(c) (CFString, CFDictionary?, @escaping @convention(block) (Bool) -> Void) -> Void

enum AudioCaptureTccStatus: String {
  case granted
  case denied
  case unknown
  case unavailable
}

func checkAndRequestAudioCaptureTcc() -> AudioCaptureTccStatus {
  guard let handle = dlopen("/System/Library/PrivateFrameworks/TCC.framework/Versions/A/TCC", RTLD_NOW) else {
    return .unavailable
  }

  let service = "kTCCServiceAudioCapture" as CFString

  if let preflightSym = dlsym(handle, "TCCAccessPreflight") {
    let preflight = unsafeBitCast(preflightSym, to: TCCPreflightFn.self)
    let code = preflight(service, nil)
    if code == 0 {
      return .granted
    }
    if code == 1 {
      return .denied
    }
    if let requestSym = dlsym(handle, "TCCAccessRequest") {
      let request = unsafeBitCast(requestSym, to: TCCRequestFn.self)
      let sem = DispatchSemaphore(value: 0)
      var granted = false
      request(service, nil) { allowed in
        granted = allowed
        sem.signal()
      }
      _ = sem.wait(timeout: .now() + 30.0)
      return granted ? .granted : .denied
    }
    return .unknown
  }

  return .unavailable
}

// MARK: - Process tree helpers

func buildProcessParentMap() -> [pid_t: pid_t] {
  let estimatedCount = proc_listallpids(nil, 0)
  guard estimatedCount > 0 else { return [:] }

  var pids = [pid_t](repeating: 0, count: Int(estimatedCount) * 2)
  let bytes = proc_listallpids(&pids, Int32(pids.count * MemoryLayout<pid_t>.stride))
  guard bytes > 0 else { return [:] }

  let count = Int(bytes) / MemoryLayout<pid_t>.stride
  var parentOf: [pid_t: pid_t] = [:]
  parentOf.reserveCapacity(count)

  for i in 0..<count {
    let pid = pids[i]
    if pid <= 0 { continue }
    var bsdInfo = proc_bsdinfo()
    let infoSize = Int32(MemoryLayout<proc_bsdinfo>.stride)
    let ret = proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &bsdInfo, infoSize)
    if ret == infoSize {
      parentOf[pid] = pid_t(bsdInfo.pbi_ppid)
    }
  }
  return parentOf
}

func collectDescendantPids(rootPids: Set<pid_t>, parentOf: [pid_t: pid_t]? = nil) -> Set<pid_t> {
  let map = parentOf ?? buildProcessParentMap()
  var childrenByParent: [pid_t: [pid_t]] = [:]
  for (pid, ppid) in map {
    childrenByParent[ppid, default: []].append(pid)
  }

  var result = rootPids
  var queue = Array(rootPids)
  while !queue.isEmpty {
    let current = queue.removeFirst()
    for child in childrenByParent[current] ?? [] {
      if result.insert(child).inserted {
        queue.append(child)
      }
    }
  }
  return result
}

func collectDescendantPids(rootPid: pid_t) -> Set<pid_t> {
  var res = collectDescendantPids(rootPids: [rootPid])
  res.insert(getpid())
  return res
}

// MARK: - Core Audio helpers

func getAudioPropertyData<T>(
  objectID: AudioObjectID,
  selector: AudioObjectPropertySelector,
  scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal,
  element: AudioObjectPropertyElement = kAudioObjectPropertyElementMain,
  defaultValue: T
) -> (OSStatus, T) {
  var address = AudioObjectPropertyAddress(
    mSelector: selector,
    mScope: scope,
    mElement: element
  )
  var value = defaultValue
  var size = UInt32(MemoryLayout<T>.stride)
  let status = withUnsafeMutableBytes(of: &value) { rawBuf in
    AudioObjectGetPropertyData(objectID, &address, 0, nil, &size, rawBuf.baseAddress!)
  }
  return (status, value)
}

func getAudioStringProperty(
  objectID: AudioObjectID,
  selector: AudioObjectPropertySelector
) -> String? {
  var address = AudioObjectPropertyAddress(
    mSelector: selector,
    mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain
  )
  var cfStr: Unmanaged<CFString>?
  var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.stride)
  let status = AudioObjectGetPropertyData(objectID, &address, 0, nil, &size, &cfStr)
  guard status == noErr, let str = cfStr?.takeRetainedValue() else { return nil }
  return str as String
}

func getDefaultOutputDeviceID() -> AudioObjectID {
  let (_, outDev) = getAudioPropertyData(
    objectID: AudioObjectID(kAudioObjectSystemObject),
    selector: kAudioHardwarePropertyDefaultOutputDevice,
    defaultValue: AudioObjectID(kAudioObjectUnknown)
  )
  if outDev != kAudioObjectUnknown {
    return outDev
  }
  let (_, sysDev) = getAudioPropertyData(
    objectID: AudioObjectID(kAudioObjectSystemObject),
    selector: kAudioHardwarePropertyDefaultSystemOutputDevice,
    defaultValue: AudioObjectID(kAudioObjectUnknown)
  )
  return sysDev
}

func getAllAudioProcessObjects() -> [AudioObjectID] {
  var listAddr = AudioObjectPropertyAddress(
    mSelector: kAudioHardwarePropertyProcessObjectList,
    mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain
  )
  var listSize: UInt32 = 0
  guard AudioObjectGetPropertyDataSize(
    AudioObjectID(kAudioObjectSystemObject),
    &listAddr,
    0,
    nil,
    &listSize
  ) == noErr, listSize > 0 else {
    return []
  }
  let count = Int(listSize) / MemoryLayout<AudioObjectID>.stride
  var objs = [AudioObjectID](repeating: kAudioObjectUnknown, count: count)
  guard AudioObjectGetPropertyData(
    AudioObjectID(kAudioObjectSystemObject),
    &listAddr,
    0,
    nil,
    &listSize,
    &objs
  ) == noErr else {
    return []
  }
  return objs.filter { $0 != kAudioObjectUnknown }
}

func matchesBundleId(_ candidate: String, targetBundleId: String) -> Bool {
  if candidate == targetBundleId { return true }
  if candidate.hasPrefix(targetBundleId + ".") { return true }
  // Safari routes web audio through WebKit helper processes
  if targetBundleId == "com.apple.Safari" && candidate.hasPrefix("com.apple.WebKit.") {
    return true
  }
  return false
}

func findExcludedAudioProcessObjects(excludedPids: Set<pid_t>) -> [AudioObjectID] {
  var excludedObjects = Set<AudioObjectID>()

  var translateAddr = AudioObjectPropertyAddress(
    mSelector: kAudioHardwarePropertyTranslatePIDToProcessObject,
    mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain
  )
  for pid in excludedPids {
    var inPid = pid
    var outObj: AudioObjectID = kAudioObjectUnknown
    var outSize = UInt32(MemoryLayout<AudioObjectID>.stride)
    let status = AudioObjectGetPropertyData(
      AudioObjectID(kAudioObjectSystemObject),
      &translateAddr,
      UInt32(MemoryLayout<pid_t>.stride),
      &inPid,
      &outSize,
      &outObj
    )
    if status == noErr && outObj != kAudioObjectUnknown {
      excludedObjects.insert(outObj)
    }
  }

  for obj in getAllAudioProcessObjects() {
    let (st, pid) = getAudioPropertyData(
      objectID: obj,
      selector: kAudioProcessPropertyPID,
      defaultValue: pid_t(0)
    )
    if st == noErr && excludedPids.contains(pid) {
      excludedObjects.insert(obj)
    }
  }

  return Array(excludedObjects)
}

func findIncludedAudioProcessObjects(
  targetBundleId: String,
  excludedPids: Set<pid_t>
) -> [AudioObjectID] {
  let parentOf = buildProcessParentMap()
  var rootPids = Set<pid_t>()

  for app in NSWorkspace.shared.runningApplications {
    guard let bid = app.bundleIdentifier, !bid.isEmpty else { continue }
    if matchesBundleId(bid, targetBundleId: targetBundleId) &&
       !excludedPids.contains(app.processIdentifier) {
      rootPids.insert(app.processIdentifier)
    }
  }

  let targetPids = collectDescendantPids(rootPids: rootPids, parentOf: parentOf)
    .subtracting(excludedPids)

  var includedObjects = Set<AudioObjectID>()
  for obj in getAllAudioProcessObjects() {
    let (pidStatus, pid) = getAudioPropertyData(
      objectID: obj,
      selector: kAudioProcessPropertyPID,
      defaultValue: pid_t(0)
    )
    if pidStatus == noErr && excludedPids.contains(pid) {
      continue
    }
    if pidStatus == noErr && targetPids.contains(pid) {
      includedObjects.insert(obj)
      continue
    }
    if let procBid = getAudioStringProperty(objectID: obj, selector: kAudioProcessPropertyBundleID),
       matchesBundleId(procBid, targetBundleId: targetBundleId) {
      includedObjects.insert(obj)
    }
  }

  return Array(includedObjects)
}

func hasRunningAudioOutputProcess(
  includedObjects: Set<AudioObjectID>?,
  excludedObjects: Set<AudioObjectID>
) -> Bool {
  let candidates: [AudioObjectID]
  if let included = includedObjects {
    candidates = Array(included)
  } else {
    candidates = getAllAudioProcessObjects().filter { !excludedObjects.contains($0) }
  }

  for obj in candidates {
    let (st, isRunning) = getAudioPropertyData(
      objectID: obj,
      selector: kAudioProcessPropertyIsRunningOutput,
      defaultValue: UInt32(0)
    )
    if st == noErr && isRunning != 0 {
      return true
    }
  }
  return false
}

// MARK: - App discovery (--list-apps)

private let knownMeetingBundleIds: Set<String> = [
  "com.google.Chrome",
  "com.google.Chrome.canary",
  "com.apple.Safari",
  "company.thebrowser.Browser", // Arc
  "com.brave.Browser",
  "com.microsoft.edgemac",
  "org.mozilla.firefox",
  "com.microsoft.teams",
  "com.microsoft.teams2",
  "us.zoom.xos",
  "com.tinyspeck.slackmacgap",
  "com.hnc.Discord",
  "com.apple.FaceTime",
  "net.whatsapp.WhatsApp",
  "com.cisco.webexmeetingsapp",
  "Cisco-Systems.Spark",
  "com.webex.meetingmanager",
  "com.operasoftware.Opera",
  "com.vivaldi.Vivaldi",
]

private let ignoredSelfBundleIds: Set<String> = [
  "com.loomvoice.app",
  "com.github.Electron",
  "com.apple.finder",
]

func listCapturableApps(rootPid: pid_t?, extraExcludedPids: Set<pid_t>) -> [[String: Any]] {
  let parentOf = buildProcessParentMap()
  var excludedPids = extraExcludedPids
  excludedPids.insert(getpid())
  if let root = rootPid, root > 0 {
    excludedPids.formUnion(collectDescendantPids(rootPids: [root], parentOf: parentOf))
  }

  // Collect regular user-facing apps keyed by bundleId
  var appsByBundle: [String: (name: String, pids: Set<pid_t>, isMeetingApp: Bool)] = [:]
  var pidToBundle: [pid_t: String] = [:]

  for app in NSWorkspace.shared.runningApplications {
    guard app.activationPolicy == .regular,
          let bid = app.bundleIdentifier, !bid.isEmpty,
          !ignoredSelfBundleIds.contains(bid),
          !excludedPids.contains(app.processIdentifier) else {
      continue
    }
    let rawName = app.localizedName?
      .replacingOccurrences(of: "\u{200E}", with: "")
      .replacingOccurrences(of: "\u{200F}", with: "")
      .trimmingCharacters(in: .whitespacesAndNewlines)
    let displayName = (rawName?.isEmpty == false) ? rawName! : bid
    var entry = appsByBundle[bid] ?? (name: displayName, pids: [], isMeetingApp: knownMeetingBundleIds.contains(bid))
    entry.pids.insert(app.processIdentifier)
    appsByBundle[bid] = entry
    pidToBundle[app.processIdentifier] = bid
  }

  // Determine which apps currently have active Core Audio output
  var playingBundles = Set<String>()
  for obj in getAllAudioProcessObjects() {
    let (runSt, isRunning) = getAudioPropertyData(
      objectID: obj,
      selector: kAudioProcessPropertyIsRunningOutput,
      defaultValue: UInt32(0)
    )
    guard runSt == noErr && isRunning != 0 else { continue }

    let (pidSt, pid) = getAudioPropertyData(
      objectID: obj,
      selector: kAudioProcessPropertyPID,
      defaultValue: pid_t(0)
    )
    if pidSt == noErr && excludedPids.contains(pid) { continue }

    var matchedBundle: String?
    // 1. Walk parent PID chain to find owning regular app
    if pidSt == noErr && pid > 0 {
      var cur = pid
      var hops = 0
      while cur > 1 && hops < 10 {
        if let ownerBid = pidToBundle[cur] {
          matchedBundle = ownerBid
          break
        }
        guard let next = parentOf[cur], next != cur else { break }
        cur = next
        hops += 1
      }
    }

    // 2. Fallback: match by bundle ID prefix (e.g., com.google.Chrome.helper -> com.google.Chrome)
    if matchedBundle == nil,
       let procBid = getAudioStringProperty(objectID: obj, selector: kAudioProcessPropertyBundleID) {
      for bid in appsByBundle.keys {
        if matchesBundleId(procBid, targetBundleId: bid) {
          matchedBundle = bid
          break
        }
      }
    }

    if let bid = matchedBundle {
      playingBundles.insert(bid)
    }
  }

  let items: [[String: Any]] = appsByBundle.map { bid, info in
    [
      "bundleId": bid,
      "name": info.name,
      "isPlayingAudio": playingBundles.contains(bid),
      "isMeetingApp": info.isMeetingApp,
    ]
  }

  return items.sorted { a, b in
    let aPlay = (a["isPlayingAudio"] as? Bool) ?? false
    let bPlay = (b["isPlayingAudio"] as? Bool) ?? false
    if aPlay != bPlay { return aPlay }

    let aMeet = (a["isMeetingApp"] as? Bool) ?? false
    let bMeet = (b["isMeetingApp"] as? Bool) ?? false
    if aMeet != bMeet { return aMeet }

    let aName = (a["name"] as? String) ?? ""
    let bName = (b["name"] as? String) ?? ""
    return aName.localizedCaseInsensitiveCompare(bName) == .orderedAscending
  }
}

// MARK: - 16kHz PCM16 LE downsampler (40ms = 640 samples = 1280 bytes)

final class Pcm16kDownsampler {
  private let targetRate: Double = 16000.0
  private let chunkSamples = 640
  private var accum: [Int16]
  private var accumIndex = 0
  private var fractionalPos: Double = 0
  private var monoScratch: [Float] = []

  init() {
    self.accum = [Int16](repeating: 0, count: 640)
  }

  func reset() {
    accumIndex = 0
    fractionalPos = 0
  }

  func process(
    audioBufferList: UnsafePointer<AudioBufferList>,
    sourceSampleRate: Double,
    onChunk: (Data, Float) -> Void
  ) -> Float {
    guard sourceSampleRate > 0 else { return 0 }
    let listPtr = UnsafeMutableAudioBufferListPointer(
      UnsafeMutablePointer(mutating: audioBufferList)
    )
    guard !listPtr.isEmpty else { return 0 }

    let nonEmpty = listPtr.filter { $0.mData != nil && $0.mDataByteSize > 0 }
    guard !nonEmpty.isEmpty else { return 0 }

    let tapBufs: [AudioBuffer]
    if nonEmpty.count > 1 && nonEmpty.last!.mNumberChannels >= 2 {
      tapBufs = [nonEmpty.last!]
    } else {
      tapBufs = nonEmpty
    }

    let firstBuf = tapBufs[0]
    guard let firstData = firstBuf.mData else { return 0 }

    let isInterleaved = tapBufs.count == 1
    let channels = max(1, Int(firstBuf.mNumberChannels))
    let totalFloats = Int(firstBuf.mDataByteSize) / MemoryLayout<Float>.stride
    let frameCount = isInterleaved ? (totalFloats / channels) : totalFloats
    guard frameCount > 0 else { return 0 }

    if monoScratch.count < frameCount {
      monoScratch = [Float](repeating: 0, count: frameCount)
    }

    var blockPeak: Float = 0

    if isInterleaved {
      let floats = firstData.assumingMemoryBound(to: Float.self)
      if channels == 1 {
        for i in 0..<frameCount {
          let v = floats[i]
          monoScratch[i] = v
          let a = abs(v)
          if a > blockPeak { blockPeak = a }
        }
      } else {
        let invCh = 1.0 / Float(channels)
        for i in 0..<frameCount {
          var sum: Float = 0
          let base = i * channels
          for c in 0..<channels {
            sum += floats[base + c]
          }
          let v = sum * invCh
          monoScratch[i] = v
          let a = abs(v)
          if a > blockPeak { blockPeak = a }
        }
      }
    } else {
      let bufCount = tapBufs.count
      let invCh = 1.0 / Float(bufCount)
      for i in 0..<frameCount {
        monoScratch[i] = 0
      }
      for b in 0..<bufCount {
        guard let bData = tapBufs[b].mData else { continue }
        let bFloats = bData.assumingMemoryBound(to: Float.self)
        let bFrames = min(frameCount, Int(tapBufs[b].mDataByteSize) / MemoryLayout<Float>.stride)
        for i in 0..<bFrames {
          monoScratch[i] += bFloats[i] * invCh
        }
      }
      for i in 0..<frameCount {
        let a = abs(monoScratch[i])
        if a > blockPeak { blockPeak = a }
      }
    }

    let ratio = sourceSampleRate / targetRate
    var pos = fractionalPos
    let limit = Double(frameCount)

    while pos < limit {
      let start = Int(floor(pos))
      let nextPos = pos + ratio
      let end = min(frameCount, max(start + 1, Int(floor(nextPos))))
      var sum: Float = 0
      var cnt = 0
      for j in start..<end {
        sum += monoScratch[j]
        cnt += 1
      }
      let avg = cnt > 0 ? (sum / Float(cnt)) : 0
      let clamped = max(-1.0, min(1.0, avg))
      let sample: Int16 = clamped < 0
        ? Int16(max(-32768.0, min(32767.0, Double(clamped) * 32768.0)).rounded())
        : Int16(max(-32768.0, min(32767.0, Double(clamped) * 32767.0)).rounded())

      accum[accumIndex] = sample.littleEndian
      accumIndex += 1

      if accumIndex >= chunkSamples {
        let data = accum.withUnsafeBytes { Data($0) }
        onChunk(data, blockPeak)
        accumIndex = 0
      }

      pos = nextPos
    }

    fractionalPos = pos - limit
    return blockPeak
  }
}

// MARK: - Core Audio Process Tap Manager (macOS 14.2+)

@available(macOS 14.2, *)
final class SystemAudioTap {
  private let rootPid: pid_t?
  private let extraExcludedPids: Set<pid_t>
  private let targetBundleId: String?
  private let muteSource: Bool
  private let controlQueue = DispatchQueue(label: "com.loomvoice.app.tap.control")
  private let writerQueue = DispatchQueue(label: "com.loomvoice.app.tap.writer")
  private let downsampler = Pcm16kDownsampler()

  private var tapID: AudioObjectID = kAudioObjectUnknown
  private var aggregateDeviceID: AudioObjectID = kAudioObjectUnknown
  private var ioProcID: AudioDeviceIOProcID?
  private var tapSampleRate: Double = 48000.0
  private var isStopped = false
  private var excludedAudioObjectIDs = Set<AudioObjectID>()
  private var includedAudioObjectIDs = Set<AudioObjectID>()
  private var defaultDeviceListenerBlock: AudioObjectPropertyListenerBlock?
  private var processListListenerBlock: AudioObjectPropertyListenerBlock?
  private var waitingRetryTimer: DispatchSourceTimer?

  private var seenNonZeroAudio = false
  private var silentChunkCount = 0
  private var permissionWarningSent = false
  private var loggedFirstBuffer = false
  private var tccStatus: AudioCaptureTccStatus = .unknown

  init(
    rootPid: pid_t?,
    extraExcludedPids: Set<pid_t>,
    targetBundleId: String?,
    muteSource: Bool = false
  ) {
    self.rootPid = rootPid
    self.extraExcludedPids = extraExcludedPids
    self.targetBundleId = targetBundleId?.isEmpty == true ? nil : targetBundleId
    self.muteSource = muteSource
  }

  func start() -> Bool {
    return controlQueue.sync {
      self.tccStatus = checkAndRequestAudioCaptureTcc()
      return self.startLocked()
    }
  }

  func stop() {
    controlQueue.sync {
      self.isStopped = true
      self.cancelWaitingTimerLocked()
      self.removeDefaultDeviceListenerLocked()
      self.removeProcessListListenerLocked()
      self.teardownLocked()
    }
  }

  private func computeExcludedPids() -> Set<pid_t> {
    var excludedPids = extraExcludedPids
    excludedPids.insert(getpid())
    if let root = rootPid, root > 0 {
      excludedPids.formUnion(collectDescendantPids(rootPid: root))
    }
    return excludedPids
  }

  private func startLocked() -> Bool {
    teardownLocked()
    cancelWaitingTimerLocked()
    downsampler.reset()
    seenNonZeroAudio = false
    silentChunkCount = 0
    permissionWarningSent = false
    loggedFirstBuffer = false

    let excludedPids = computeExcludedPids()
    let excludedObjects = findExcludedAudioProcessObjects(excludedPids: excludedPids)
    self.excludedAudioObjectIDs = Set(excludedObjects)

    let tapDescription: CATapDescription
    if let targetBid = targetBundleId {
      let includedObjects = findIncludedAudioProcessObjects(
        targetBundleId: targetBid,
        excludedPids: excludedPids
      )
      self.includedAudioObjectIDs = Set(includedObjects)

      if includedObjects.isEmpty {
        // Target app hasn't registered an audio stream yet (e.g., user picked Chrome before
        // joining Meet). Stay alive and attach automatically as soon as it starts emitting audio.
        installProcessListListenerLocked()
        scheduleWaitingRetryLocked()
        emitEvent([
          "type": "waiting_for_app",
          "bundleId": targetBid,
          "tccStatus": tccStatus.rawValue,
        ])
        return true
      }

      tapDescription = CATapDescription(stereoMixdownOfProcesses: includedObjects)
    } else {
      self.includedAudioObjectIDs = []
      tapDescription = CATapDescription(stereoGlobalTapButExcludeProcesses: excludedObjects)
    }

    tapDescription.name = "LoomVoice System Audio Tap"
    tapDescription.uuid = UUID()
    tapDescription.isPrivate = true
    tapDescription.muteBehavior = muteSource ? .muted : .unmuted

    var newTapID: AudioObjectID = kAudioObjectUnknown
    let tapStatus = AudioHardwareCreateProcessTap(tapDescription, &newTapID)
    guard tapStatus == noErr, newTapID != kAudioObjectUnknown else {
      emitEvent([
        "type": "error",
        "code": "TAP_CREATE_FAILED",
        "osStatus": Int(tapStatus),
        "tccStatus": tccStatus.rawValue,
        "message": "No se pudo crear el Process Tap de Core Audio (OSStatus \(tapStatus)). Verifica el permiso de grabación de audio del sistema en Ajustes del Sistema."
      ])
      return false
    }
    self.tapID = newTapID

    let tapUID = getAudioStringProperty(objectID: newTapID, selector: kAudioTapPropertyUID)
      ?? tapDescription.uuid.uuidString

    let (fmtStatus, tapAsbd) = getAudioPropertyData(
      objectID: newTapID,
      selector: kAudioTapPropertyFormat,
      defaultValue: AudioStreamBasicDescription()
    )
    if fmtStatus == noErr && tapAsbd.mSampleRate > 0 {
      self.tapSampleRate = tapAsbd.mSampleRate
    } else {
      self.tapSampleRate = 48000.0
    }

    let outputDeviceID = getDefaultOutputDeviceID()
    let outputUID = outputDeviceID != kAudioObjectUnknown
      ? getAudioStringProperty(objectID: outputDeviceID, selector: kAudioDevicePropertyDeviceUID)
      : nil

    let aggregateUID = "com.loomvoice.app.tap.\(UUID().uuidString)"
    var aggDescription: [String: Any] = [
      kAudioAggregateDeviceNameKey: "LoomVoice System Audio Tap",
      kAudioAggregateDeviceUIDKey: aggregateUID,
      kAudioAggregateDeviceIsPrivateKey: true,
      kAudioAggregateDeviceIsStackedKey: false,
      kAudioAggregateDeviceTapAutoStartKey: true,
      kAudioAggregateDeviceTapListKey: [
        [
          kAudioSubTapDriftCompensationKey: true,
          kAudioSubTapUIDKey: tapUID
        ]
      ]
    ]
    if let uid = outputUID {
      aggDescription[kAudioAggregateDeviceMainSubDeviceKey] = uid
      aggDescription[kAudioAggregateDeviceSubDeviceListKey] = [
        [kAudioSubDeviceUIDKey: uid]
      ]
    }

    var newAggID: AudioObjectID = kAudioObjectUnknown
    let aggStatus = AudioHardwareCreateAggregateDevice(aggDescription as CFDictionary, &newAggID)
    guard aggStatus == noErr, newAggID != kAudioObjectUnknown else {
      emitEvent([
        "type": "error",
        "code": "AGGREGATE_CREATE_FAILED",
        "osStatus": Int(aggStatus),
        "tccStatus": tccStatus.rawValue,
        "message": "No se pudo crear el dispositivo agregado privado de Core Audio (OSStatus \(aggStatus))."
      ])
      teardownLocked()
      return false
    }
    self.aggregateDeviceID = newAggID

    let (aggFmtStatus, aggAsbd) = getAudioPropertyData(
      objectID: newAggID,
      selector: kAudioDevicePropertyStreamFormat,
      scope: kAudioDevicePropertyScopeInput,
      defaultValue: AudioStreamBasicDescription()
    )
    if aggFmtStatus == noErr && aggAsbd.mSampleRate > 0 {
      self.tapSampleRate = aggAsbd.mSampleRate
    }

    let capturedSampleRate = self.tapSampleRate
    let capturedExcluded = self.excludedAudioObjectIDs
    let capturedIncluded: Set<AudioObjectID>? = targetBundleId != nil ? self.includedAudioObjectIDs : nil
    let currentTccStatus = self.tccStatus
    var newIOProcID: AudioDeviceIOProcID?
    let ioStatus = AudioDeviceCreateIOProcIDWithBlock(&newIOProcID, newAggID, nil) {
      [weak self] _, inInputData, _, _, _ in
      guard let self = self else { return }

      if !self.loggedFirstBuffer {
        self.loggedFirstBuffer = true
        let listPtr = UnsafeMutableAudioBufferListPointer(
          UnsafeMutablePointer(mutating: inInputData)
        )
        let bufSummary = listPtr.map { "ch=\($0.mNumberChannels),bytes=\($0.mDataByteSize)" }
        self.writerQueue.async {
          emitEvent([
            "type": "first_buffer",
            "bufferCount": listPtr.count,
            "buffers": bufSummary,
            "tccStatus": currentTccStatus.rawValue
          ])
        }
      }

      _ = self.downsampler.process(
        audioBufferList: inInputData,
        sourceSampleRate: capturedSampleRate
      ) { chunkData, peak in
        self.writerQueue.async {
          if peak > 0.00001 {
            if !self.seenNonZeroAudio {
              self.seenNonZeroAudio = true
              self.permissionWarningSent = false
              emitEvent(["type": "audio_active", "peak": Double(peak)])
            }
            self.silentChunkCount = 0
          } else if !self.seenNonZeroAudio {
            self.silentChunkCount += 1
            if self.silentChunkCount == 60 && !self.permissionWarningSent {
              if hasRunningAudioOutputProcess(
                includedObjects: capturedIncluded,
                excludedObjects: capturedExcluded
              ) {
                self.permissionWarningSent = true
                emitEvent([
                  "type": "permission_denied",
                  "code": "TCC_SILENT_CAPTURE",
                  "tccStatus": currentTccStatus.rawValue,
                  "message": "macOS está entregando silencio (estado TCC: \(currentTccStatus.rawValue)). Abre Ajustes del Sistema → Privacidad y seguridad → Grabación de pantalla y del audio del sistema (sección «Solo grabación del audio del sistema»), autoriza la app y reinicia LoomVoice."
                ])
              } else {
                self.silentChunkCount = 0
              }
            }
          }

          chunkData.withUnsafeBytes { rawBuf in
            guard let base = rawBuf.baseAddress else { return }
            var remaining = rawBuf.count
            var offset = 0
            while remaining > 0 {
              let written = Darwin.write(STDOUT_FILENO, base.advanced(by: offset), remaining)
              if written <= 0 { break }
              offset += written
              remaining -= written
            }
          }
        }
      }
    }

    guard ioStatus == noErr, let procID = newIOProcID else {
      emitEvent([
        "type": "error",
        "code": "IOPROC_CREATE_FAILED",
        "osStatus": Int(ioStatus),
        "message": "No se pudo crear el callback de captura de audio (OSStatus \(ioStatus))."
      ])
      teardownLocked()
      return false
    }
    self.ioProcID = procID

    let startStatus = AudioDeviceStart(newAggID, procID)
    guard startStatus == noErr else {
      emitEvent([
        "type": "error",
        "code": "DEVICE_START_FAILED",
        "osStatus": Int(startStatus),
        "message": "No se pudo iniciar la captura de audio del sistema (OSStatus \(startStatus))."
      ])
      teardownLocked()
      return false
    }

    installDefaultDeviceListenerLocked()
    installProcessListListenerLocked()

    emitEvent([
      "type": "ready",
      "tapUID": tapUID,
      "tccStatus": tccStatus.rawValue,
      "targetBundleId": targetBundleId ?? "all",
      "includedProcessCount": includedAudioObjectIDs.count,
      "sampleRate": Int(capturedSampleRate),
      "outputSampleRate": 16000,
      "channels": Int(aggAsbd.mChannelsPerFrame > 0 ? aggAsbd.mChannelsPerFrame : tapAsbd.mChannelsPerFrame),
      "bitsPerChannel": Int(aggAsbd.mBitsPerChannel > 0 ? aggAsbd.mBitsPerChannel : tapAsbd.mBitsPerChannel),
      "outputDeviceUID": outputUID ?? "none",
      "excludedProcessCount": excludedObjects.count
    ])
    return true
  }

  private func teardownLocked() {
    if let procID = ioProcID, aggregateDeviceID != kAudioObjectUnknown {
      _ = AudioDeviceStop(aggregateDeviceID, procID)
      _ = AudioDeviceDestroyIOProcID(aggregateDeviceID, procID)
    }
    ioProcID = nil

    if aggregateDeviceID != kAudioObjectUnknown {
      _ = AudioHardwareDestroyAggregateDevice(aggregateDeviceID)
      aggregateDeviceID = kAudioObjectUnknown
    }

    if tapID != kAudioObjectUnknown {
      _ = AudioHardwareDestroyProcessTap(tapID)
      tapID = kAudioObjectUnknown
    }
  }

  private func scheduleWaitingRetryLocked() {
    cancelWaitingTimerLocked()
    let timer = DispatchSource.makeTimerSource(queue: controlQueue)
    timer.schedule(deadline: .now() + 1.5, repeating: 1.5)
    timer.setEventHandler { [weak self] in
      guard let self = self, !self.isStopped, let targetBid = self.targetBundleId else { return }
      let excludedPids = self.computeExcludedPids()
      let found = findIncludedAudioProcessObjects(
        targetBundleId: targetBid,
        excludedPids: excludedPids
      )
      if !found.isEmpty {
        emitEvent(["type": "reconfiguring", "reason": "target_app_audio_appeared"])
        _ = self.startLocked()
      }
    }
    timer.resume()
    waitingRetryTimer = timer
  }

  private func cancelWaitingTimerLocked() {
    waitingRetryTimer?.cancel()
    waitingRetryTimer = nil
  }

  private func installDefaultDeviceListenerLocked() {
    guard defaultDeviceListenerBlock == nil else { return }
    var addr = AudioObjectPropertyAddress(
      mSelector: kAudioHardwarePropertyDefaultOutputDevice,
      mScope: kAudioObjectPropertyScopeGlobal,
      mElement: kAudioObjectPropertyElementMain
    )
    let block: AudioObjectPropertyListenerBlock = { [weak self] _, _ in
      guard let self = self else { return }
      self.controlQueue.asyncAfter(deadline: .now() + 0.25) {
        guard !self.isStopped else { return }
        if self.tapID != kAudioObjectUnknown {
          emitEvent(["type": "reconfiguring", "reason": "default_output_changed"])
          _ = self.startLocked()
        }
      }
    }
    defaultDeviceListenerBlock = block
    _ = AudioObjectAddPropertyListenerBlock(
      AudioObjectID(kAudioObjectSystemObject),
      &addr,
      controlQueue,
      block
    )
  }

  private func removeDefaultDeviceListenerLocked() {
    guard let block = defaultDeviceListenerBlock else { return }
    var addr = AudioObjectPropertyAddress(
      mSelector: kAudioHardwarePropertyDefaultOutputDevice,
      mScope: kAudioObjectPropertyScopeGlobal,
      mElement: kAudioObjectPropertyElementMain
    )
    _ = AudioObjectRemovePropertyListenerBlock(
      AudioObjectID(kAudioObjectSystemObject),
      &addr,
      controlQueue,
      block
    )
    defaultDeviceListenerBlock = nil
  }

  private func installProcessListListenerLocked() {
    guard processListListenerBlock == nil else { return }
    var addr = AudioObjectPropertyAddress(
      mSelector: kAudioHardwarePropertyProcessObjectList,
      mScope: kAudioObjectPropertyScopeGlobal,
      mElement: kAudioObjectPropertyElementMain
    )
    let block: AudioObjectPropertyListenerBlock = { [weak self] _, _ in
      guard let self = self, !self.isStopped else { return }
      let excludedPids = self.computeExcludedPids()

      if let targetBid = self.targetBundleId {
        let currentIncluded = Set(
          findIncludedAudioProcessObjects(
            targetBundleId: targetBid,
            excludedPids: excludedPids
          )
        )
        if currentIncluded != self.includedAudioObjectIDs {
          emitEvent(["type": "reconfiguring", "reason": "target_app_processes_changed"])
          _ = self.startLocked()
        }
      } else {
        let currentExcluded = Set(findExcludedAudioProcessObjects(excludedPids: excludedPids))
        if !currentExcluded.isSubset(of: self.excludedAudioObjectIDs) {
          emitEvent(["type": "reconfiguring", "reason": "app_audio_process_spawned"])
          _ = self.startLocked()
        }
      }
    }
    processListListenerBlock = block
    _ = AudioObjectAddPropertyListenerBlock(
      AudioObjectID(kAudioObjectSystemObject),
      &addr,
      controlQueue,
      block
    )
  }

  private func removeProcessListListenerLocked() {
    guard let block = processListListenerBlock else { return }
    var addr = AudioObjectPropertyAddress(
      mSelector: kAudioHardwarePropertyProcessObjectList,
      mScope: kAudioObjectPropertyScopeGlobal,
      mElement: kAudioObjectPropertyElementMain
    )
    _ = AudioObjectRemovePropertyListenerBlock(
      AudioObjectID(kAudioObjectSystemObject),
      &addr,
      controlQueue,
      block
    )
    processListListenerBlock = nil
  }
}

// MARK: - CLI Entrypoint

func main() {
  var rootPid: pid_t?
  var extraExcluded = Set<pid_t>()
  var targetBundleId: String?
  var muteSource = false
  var probeOnly = false
  var listAppsOnly = false

  var idx = 1
  let args = CommandLine.arguments
  while idx < args.count {
    switch args[idx] {
    case "--probe":
      probeOnly = true
    case "--list-apps":
      listAppsOnly = true
    case "--root-pid":
      if idx + 1 < args.count, let v = Int32(args[idx + 1]) {
        rootPid = pid_t(v)
        idx += 1
      }
    case "--exclude-pids":
      if idx + 1 < args.count {
        for part in args[idx + 1].split(separator: ",") {
          if let v = Int32(part.trimmingCharacters(in: .whitespaces)) {
            extraExcluded.insert(pid_t(v))
          }
        }
        idx += 1
      }
    case "--include-bundle-id":
      if idx + 1 < args.count {
        targetBundleId = args[idx + 1].trimmingCharacters(in: .whitespacesAndNewlines)
        idx += 1
      }
    case "--mute-source":
      muteSource = true
    default:
      break
    }
    idx += 1
  }

  let osVer = ProcessInfo.processInfo.operatingSystemVersion
  let osString = "\(osVer.majorVersion).\(osVer.minorVersion).\(osVer.patchVersion)"

  guard #available(macOS 14.2, *) else {
    emitEvent([
      "type": "error",
      "code": "UNSUPPORTED_OS",
      "osVersion": osString,
      "message": "La captura nativa de audio del sistema requiere macOS 14.2 o superior (actual: \(osString))."
    ])
    exit(2)
  }

  if probeOnly {
    emitEvent([
      "type": "probe",
      "supported": true,
      "osVersion": osString
    ])
    exit(0)
  }

  if listAppsOnly {
    let apps = listCapturableApps(rootPid: rootPid, extraExcludedPids: extraExcluded)
    let payload: [String: Any] = ["type": "apps", "apps": apps]
    if let data = try? JSONSerialization.data(withJSONObject: payload),
       let json = String(data: data, encoding: .utf8) {
      print(json)
    } else {
      print("{\"type\":\"apps\",\"apps\":[]}")
    }
    exit(0)
  }

  signal(SIGPIPE, SIG_IGN)

  let tap = SystemAudioTap(
    rootPid: rootPid,
    extraExcludedPids: extraExcluded,
    targetBundleId: targetBundleId,
    muteSource: muteSource
  )

  let shutdown: () -> Void = {
    tap.stop()
    exit(0)
  }

  signal(SIGTERM, SIG_IGN)
  signal(SIGINT, SIG_IGN)
  let sigTermSrc = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
  sigTermSrc.setEventHandler(handler: shutdown)
  sigTermSrc.resume()

  let sigIntSrc = DispatchSource.makeSignalSource(signal: SIGINT, queue: .main)
  sigIntSrc.setEventHandler(handler: shutdown)
  sigIntSrc.resume()

  let stdinSrc = DispatchSource.makeReadSource(fileDescriptor: STDIN_FILENO, queue: .main)
  stdinSrc.setEventHandler {
    var buf = [UInt8](repeating: 0, count: 64)
    let n = Darwin.read(STDIN_FILENO, &buf, buf.count)
    if n <= 0 {
      shutdown()
    }
  }
  stdinSrc.resume()

  if !tap.start() {
    exit(1)
  }

  dispatchMain()
}

main()
