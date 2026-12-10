// Syllorbit keyboard helper for macOS.
//
// It speaks the same command-line protocol as the Windows helper
// (native/KeyboardHook.cs), so the Electron app drives both the same way:
//
//   (no arguments)   watch the hold-to-talk key and print one JSON event per line:
//                    {"type":"down"} {"type":"held"} {"type":"up"} {"type":"command-toggle"}
//                    stdin accepts: audio-mute, audio-restore, stop
//   --paste          press Command+V in the app in front
//   --copy           press Command+C in the app in front
//   --undo           press Command+Z in the app in front
//   --foreground     print {"process":"…","title":"…","windowId":"…"} for the app in front
//   --field          what the focused field allows, without reading its contents:
//                    {"windowId","inspected","field","control","fieldId","selection"}
//   --context        the same plus the focused text field: control, password, text
//   --audio-only     only the stdin audio commands
//   --audio-check    print whether system audio can be muted
//   --simulate-hold  test only: press and release Right Option
//
// Hold-to-talk key: Right Option (⌥). Shift + Right Option starts an AI command.
// macOS asks for Accessibility permission the first time; it is granted to the
// Syllorbit app, and this helper inherits it as the app's child process.

import Cocoa
import ApplicationServices

let outputLock = NSLock()

func emitLine(_ line: String) {
    outputLock.lock()
    FileHandle.standardOutput.write((line + "\n").data(using: .utf8) ?? Data())
    outputLock.unlock()
}

func emitJSON(_ object: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: object, options: []), let text = String(data: data, encoding: .utf8) {
        emitLine(text)
    }
}

func emitEvent(_ type: String) { emitLine("{\"type\":\"\(type)\"}") }

func fail(_ message: String, code: Int32) -> Int32 {
    FileHandle.standardError.write((message + "\n").data(using: .utf8) ?? Data())
    return code
}

// MARK: - Key presses

let keyV: CGKeyCode = 9
let keyC: CGKeyCode = 8
let keyZ: CGKeyCode = 6
let keyRightOption: Int64 = 61
let rightOptionDeviceMask: UInt64 = 0x40 // NX_DEVICERALTKEYMASK

func pressWithCommand(_ key: CGKeyCode) -> Int32 {
    if !AXIsProcessTrusted() { return fail("Syllorbit needs Accessibility permission (System Settings > Privacy & Security > Accessibility).", code: 4) }
    let source = CGEventSource(stateID: .combinedSessionState)
    guard let down = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: true),
          let up = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: false) else {
        return fail("Could not create the key press.", code: 5)
    }
    down.flags = .maskCommand
    up.flags = .maskCommand
    down.post(tap: .cghidEventTap)
    usleep(15_000)
    up.post(tap: .cghidEventTap)
    usleep(40_000)
    return 0
}

// MARK: - App in front and focused field

func stringAttribute(_ element: AXUIElement, _ name: String) -> String {
    var value: CFTypeRef?
    if AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success, let text = value as? String { return text }
    return ""
}

func elementAttribute(_ element: AXUIElement, _ name: String) -> AXUIElement? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success, let found = value else { return nil }
    if CFGetTypeID(found) != AXUIElementGetTypeID() { return nil }
    return (found as! AXUIElement)
}

func frontApp() -> (name: String, title: String, element: AXUIElement?, windowId: String) {
    guard let app = NSWorkspace.shared.frontmostApplication else { return ("", "", nil, "") }
    let name = app.localizedName ?? app.bundleURL?.deletingPathExtension().lastPathComponent ?? ""
    // macOS has no public window handle, so the app's process id stands in for it.
    let windowId = String(app.processIdentifier)
    if !AXIsProcessTrusted() { return (name, "", nil, windowId) }
    let element = AXUIElementCreateApplication(app.processIdentifier)
    AXUIElementSetMessagingTimeout(element, 1.0)
    var title = ""
    if let window = elementAttribute(element, kAXFocusedWindowAttribute as String) { title = stringAttribute(window, kAXTitleAttribute as String) }
    return (name, title, element, windowId)
}

func writeForeground() -> Int32 {
    let front = frontApp()
    emitJSON(["process": front.name, "title": front.title, "windowId": front.windowId])
    return 0
}

// Reports whether the focused field can take typed text and whether anything is
// selected. It never reads the field's contents, label or value.
func writeField() -> Int32 {
    let front = frontApp()
    var field = "unknown"
    var control = ""
    var fieldId = ""
    var selection = "unknown"
    var inspected = false
    if let app = front.element, let focused = elementAttribute(app, kAXFocusedUIElementAttribute as String) {
        AXUIElementSetMessagingTimeout(focused, 1.0)
        inspected = true
        let role = stringAttribute(focused, kAXRoleAttribute as String)
        let subrole = stringAttribute(focused, kAXSubroleAttribute as String)
        if subrole == (kAXSecureTextFieldSubrole as String) {
            field = "sensitive"
        } else {
            control = role.hasPrefix("AX") ? String(role.dropFirst(2)) : role
            fieldId = front.windowId + "." + control + "." + String(CFHash(focused))
            let textRoles: [String] = [kAXTextFieldRole as String, kAXTextAreaRole as String, kAXComboBoxRole as String]
            let isTextRole = textRoles.contains(role)
            var settable: DarwinBoolean = false
            let canSet = AXUIElementIsAttributeSettable(focused, kAXValueAttribute as CFString, &settable) == .success && settable.boolValue
            var hasRange = false
            var rangeValue: CFTypeRef?
            if AXUIElementCopyAttributeValue(focused, kAXSelectedTextRangeAttribute as CFString, &rangeValue) == .success,
               let value = rangeValue, CFGetTypeID(value) == AXValueGetTypeID() {
                var range = CFRange(location: 0, length: 0)
                if AXValueGetValue(value as! AXValue, .cfRange, &range) {
                    hasRange = true
                    selection = range.length == 0 ? "empty" : "selected"
                }
            }
            if (isTextRole || hasRange) && (canSet || (isTextRole && hasRange)) { field = "editable" }
            else if isTextRole { field = "readonly" }
        }
    }
    emitJSON(["windowId": front.windowId, "inspected": inspected, "field": field, "control": control, "fieldId": fieldId, "selection": selection])
    return 0
}

func tail(_ text: String, _ limit: Int = 4000) -> String {
    return text.count > limit ? String(text.suffix(limit)) : text
}

func writeContext() -> Int32 {
    let front = frontApp()
    var control = ""
    var password = false
    var text = ""
    if let app = front.element, let focused = elementAttribute(app, kAXFocusedUIElementAttribute as String) {
        AXUIElementSetMessagingTimeout(focused, 1.0)
        let role = stringAttribute(focused, kAXRoleAttribute as String)
        let subrole = stringAttribute(focused, kAXSubroleAttribute as String)
        password = subrole == (kAXSecureTextFieldSubrole as String)
        if role == (kAXTextFieldRole as String) || role == (kAXComboBoxRole as String) { control = "Edit" }
        else if role == (kAXTextAreaRole as String) { control = "Document" }
        else { control = role.hasPrefix("AX") ? String(role.dropFirst(2)) : role }
        if !password { text = tail(stringAttribute(focused, kAXValueAttribute as String)) }
    }
    emitJSON(["process": front.name, "title": front.title, "control": control, "password": password, "text": text])
    return 0
}

// MARK: - System audio

var mutedByHelper = false

func runAppleScript(_ script: String) -> String {
    let task = Process()
    task.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
    task.arguments = ["-e", script]
    let pipe = Pipe()
    task.standardOutput = pipe
    task.standardError = Pipe()
    do { try task.run() } catch { return "" }
    let data = pipe.fileHandleForReading.readDataToEndOfFile()
    task.waitUntilExit()
    return (String(data: data, encoding: .utf8) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
}

func setMuted(_ muted: Bool) {
    if muted {
        if mutedByHelper { return }
        // Sound that was already muted stays the user's choice.
        if runAppleScript("output muted of (get volume settings)") == "true" { return }
        _ = runAppleScript("set volume with output muted")
        mutedByHelper = true
    } else if mutedByHelper {
        _ = runAppleScript("set volume without output muted")
        mutedByHelper = false
    }
}

func handleCommand(_ command: String) -> Bool {
    if command == "audio-mute" { setMuted(true); return true }
    if command == "audio-restore" { setMuted(false); return true }
    return false
}

func runAudioOnly() -> Int32 {
    while let line = readLine() {
        let command = line.trimmingCharacters(in: .whitespacesAndNewlines)
        if command == "stop" { break }
        _ = handleCommand(command)
    }
    setMuted(false)
    return 0
}

func audioCheck() -> Int32 {
    let state = runAppleScript("output muted of (get volume settings)")
    if state == "true" || state == "false" {
        emitLine("{\"type\":\"audio-status\",\"available\":true,\"alreadyMuted\":\(state)}")
        return 0
    }
    emitLine("{\"type\":\"audio-status\",\"available\":false,\"error\":\"System audio could not be read\"}")
    return 1
}

// MARK: - Hold-to-talk key

var keyHeld = false
var commandArmed = false // Shift + Right Option is down; wait for its release
var heartbeat: DispatchSourceTimer?
var eventTap: CFMachPort?

func startHeartbeat() {
    stopHeartbeat()
    let timer = DispatchSource.makeTimerSource(queue: DispatchQueue.global())
    timer.schedule(deadline: .now() + .milliseconds(250), repeating: .milliseconds(250))
    timer.setEventHandler { if keyHeld { emitEvent("held") } }
    timer.resume()
    heartbeat = timer
}

func stopHeartbeat() {
    heartbeat?.cancel()
    heartbeat = nil
}

func releaseKey() {
    if !keyHeld { return }
    keyHeld = false
    stopHeartbeat()
    emitEvent("up")
}

let tapCallback: CGEventTapCallBack = { _, type, event, _ in
    if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
        if let tap = eventTap { CGEvent.tapEnable(tap: tap, enable: true) }
        return Unmanaged.passUnretained(event)
    }
    if type == .flagsChanged && event.getIntegerValueField(.keyboardEventKeycode) == keyRightOption {
        // The right-hand Option key reports its own bit. Some keyboards leave that
        // bit out, so fall back to the plain Option flag and what we last saw.
        let deviceBit = (event.flags.rawValue & rightOptionDeviceMask) != 0
        let anyOption = event.flags.contains(.maskAlternate)
        let down = deviceBit || (anyOption && !keyHeld && !commandArmed)
        if !down { commandArmed = false }
        if down && !keyHeld && !commandArmed {
            if event.flags.contains(.maskShift) {
                commandArmed = true
                emitEvent("command-toggle")
            } else {
                keyHeld = true
                emitEvent("down")
                startHeartbeat()
            }
        } else if !down {
            releaseKey()
        }
    }
    return Unmanaged.passUnretained(event)
}

func runHook() -> Int32 {
    // Try the normal watcher first, then a listen-only one. macOS decides here
    // whether the app has permission, so this is the real test.
    let mask = CGEventMask(1 << CGEventType.flagsChanged.rawValue)
    var created = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .defaultTap, eventsOfInterest: mask, callback: tapCallback, userInfo: nil)
    if created == nil {
        created = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly, eventsOfInterest: mask, callback: tapCallback, userInfo: nil)
    }
    guard let tap = created else {
        return fail("Syllorbit needs Accessibility permission (System Settings > Privacy & Security > Accessibility).", code: 2)
    }
    eventTap = tap
    emitEvent("ready")
    let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
    CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
    CGEvent.tapEnable(tap: tap, enable: true)

    // Control commands arrive on stdin; closing stdin stops the helper.
    DispatchQueue.global().async {
        while let line = readLine() {
            let command = line.trimmingCharacters(in: .whitespacesAndNewlines)
            if command == "stop" { break }
            _ = handleCommand(command)
        }
        DispatchQueue.main.async {
            releaseKey()
            setMuted(false)
            exit(0)
        }
    }
    signal(SIGTERM) { _ in exit(0) }
    signal(SIGINT) { _ in exit(0) }
    CFRunLoopRun()
    return 0
}

// Test only: presses and releases Right Option the way a keyboard would, so an
// automated check can confirm that a running watcher reports it.
func simulateHold() -> Int32 {
    let source = CGEventSource(stateID: .hidSystemState)
    guard let down = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(keyRightOption), keyDown: true),
          let up = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(keyRightOption), keyDown: false) else {
        return fail("Could not create the key press.", code: 5)
    }
    down.type = .flagsChanged
    down.flags = CGEventFlags(rawValue: CGEventFlags.maskAlternate.rawValue | rightOptionDeviceMask)
    up.type = .flagsChanged
    up.flags = CGEventFlags(rawValue: 0)
    down.post(tap: .cghidEventTap)
    usleep(700_000)
    up.post(tap: .cghidEventTap)
    usleep(200_000)
    return 0
}

// MARK: - Entry

setvbuf(stdout, nil, _IOLBF, 0)
let arguments = Array(CommandLine.arguments.dropFirst())
var status: Int32 = 0
if arguments.count == 1 {
    switch arguments[0] {
    case "--paste": status = pressWithCommand(keyV)
    case "--copy": status = pressWithCommand(keyC)
    case "--undo": status = pressWithCommand(keyZ)
    case "--foreground": status = writeForeground()
    case "--context": status = writeContext()
    case "--field": status = writeField()
    case "--audio-only": status = runAudioOnly()
    case "--audio-check": status = audioCheck()
    case "--simulate-hold": status = simulateHold()
    default: status = fail("Unknown option", code: 64)
    }
} else {
    status = runHook()
}
exit(status)
