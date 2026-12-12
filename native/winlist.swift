import CoreGraphics
import Foundation
import IOKit.hid
import AppKit

// `winlist keys`: stream seconds-since-last-keypress (timing only, never which keys; needs no permission)
// plus a count of external keyboards, so Pinchy can tell laptop-keyboard typing apart.
func externalKeyboards() -> [String] {
  let m = IOHIDManagerCreate(kCFAllocatorDefault, IOOptionBits(kIOHIDOptionsTypeNone))
  IOHIDManagerSetDeviceMatching(m, [kIOHIDDeviceUsagePageKey: 1, kIOHIDDeviceUsageKey: 6] as CFDictionary)
  guard let set = IOHIDManagerCopyDevices(m) as? Set<IOHIDDevice> else { return [] }
  var names = Set<String>()
  for d in set {
    let builtIn = (IOHIDDeviceGetProperty(d, kIOHIDBuiltInKey as CFString) as? NSNumber)?.boolValue ?? false
    let transport = (IOHIDDeviceGetProperty(d, kIOHIDTransportKey as CFString) as? String) ?? ""
    let name = (IOHIDDeviceGetProperty(d, kIOHIDProductKey as CFString) as? String) ?? "keyboard"
    if !builtIn && (transport.lowercased().contains("usb") || transport.lowercased().contains("bluetooth")) { names.insert(name) }
  }
  return Array(names)
}
if CommandLine.arguments.contains("keys") {
  // Global scroll monitor (direction + amount only). Mouse/scroll monitors need no special permission.
  let app = NSApplication.shared
  app.setActivationPolicy(.prohibited)
  var scroll = 0.0, ext = externalKeyboards(), n = 0
  NSEvent.addGlobalMonitorForEvents(matching: .scrollWheel) { e in
    scroll += Double(e.hasPreciseScrollingDeltas ? e.scrollingDeltaY : e.scrollingDeltaY * 10)
  }
  Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { _ in
    if getppid() == 1 { exit(0) }
    n += 1
    if n % 300 == 299 { ext = externalKeyboards() }
    if n % 3 != 0 && scroll == 0 { return }       // keys every 300 ms, scroll bursts right away
    let k = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: .keyDown)
    let d = try! JSONSerialization.data(withJSONObject: ["k": k, "ext": ext, "scroll": scroll])
    scroll = 0
    print(String(data: d, encoding: .utf8)!); fflush(stdout)
  }
  app.run()
  exit(0)
}
let opts: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
var out: [[String: Any]] = []
if let list = CGWindowListCopyWindowInfo(opts, kCGNullWindowID) as? [[String: Any]] {
  for w in list {
    guard let layer = w[kCGWindowLayer as String] as? Int, layer == 0,
          let b = w[kCGWindowBounds as String] as? [String: Any],
          let owner = w[kCGWindowOwnerName as String] as? String else { continue }
    let width = (b["Width"] as? Double) ?? 0, height = (b["Height"] as? Double) ?? 0
    if width < 200 || height < 120 { continue }
    out.append(["app": owner, "x": b["X"] ?? 0, "y": b["Y"] ?? 0, "w": width, "h": height])
  }
}
let data = try! JSONSerialization.data(withJSONObject: out)
print(String(data: data, encoding: .utf8)!)
