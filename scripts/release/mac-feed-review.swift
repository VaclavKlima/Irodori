// One-shot native reviewer. Receives public data only. It never runs the
// selected file or accesses the vault, signing directory or network.
import AppKit
import CryptoKit

struct Review: Decodable {
    struct Pilot: Decodable {
        let url: String
        let cdhash: String
    }
    #if FEED_PRACTICE
    let step: String
    #endif
    let kind: String
    let challenge: String
    let payload: Data
    let sha256: String
    let policy: String
    let desktop: String
    let added: [String]
    let pilots: [Pilot]?
    let previousExpiry: String?
}

struct Feed: Decodable {
    struct Build: Decodable {
        let version: String
        let platform: String
        let arch: String
        let upgradeFrom: String
        let sha256: String
        let size: Int
        let url: String
        let requirements: [String: String]

        var title: String {
            let system = platform == "darwin" ? "macOS" : "Linux"
            return "\(system) \(arch)  ·  \(version)"
        }
    }

    let schema: String
    let revision: Int
    let issuedAt: Int
    let expiresAt: Int
    let builds: [Build]
}

struct Result: Decodable {
    let output: String
    let revision: Int
    let expiresAt: Int
    let sha256: String
}

func date(_ milliseconds: Int) -> String {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter.string(from: Date(timeIntervalSince1970: Double(milliseconds) / 1000))
}

func details(_ value: String, height: CGFloat) -> NSScrollView {
    let scroll = NSScrollView(frame: NSRect(x: 0, y: 0, width: 470, height: height))
    scroll.hasVerticalScroller = true
    scroll.borderType = .bezelBorder
    let text = NSTextView(frame: NSRect(origin: .zero, size: scroll.contentSize))
    text.isEditable = false
    text.isSelectable = true
    text.isRichText = false
    text.font = NSFont.monospacedSystemFont(ofSize: 11, weight: .regular)
    text.textContainerInset = NSSize(width: 6, height: 6)
    text.isVerticallyResizable = true
    text.textContainer?.widthTracksTextView = true
    text.setAccessibilityLabel("Release details")
    text.string = value
    scroll.documentView = text
    text.sizeToFit()
    text.scrollRangeToVisible(NSRange(location: 0, length: 0))
    return scroll
}

func reviewDialog(_ plan: Review) throws -> NSAlert {
    // Hash the original wire payload, never JSON re-encoded by Swift.
    let digest = SHA256.hash(data: plan.payload).map { String(format: "%02x", $0) }.joined()
    let feed = try JSONDecoder().decode(Feed.self, from: plan.payload)
    guard digest == plan.sha256, feed.schema == "irodori-desktop-v1", !feed.builds.isEmpty,
          feed.expiresAt - feed.issuedAt == 2_592_000_000,
          UUID(uuidString: plan.challenge) != nil else { exit(1) }
    let additions = Set(plan.added)
    let pilots = plan.pilots ?? []
    guard Set(pilots.map(\.url)).count == pilots.count,
        pilots.allSatisfy({ pilot in
            additions.contains(pilot.url) &&
            feed.builds.contains(where: { $0.platform == "darwin" && $0.url == pilot.url }) &&
            pilot.cdhash.range(of: "^[a-f0-9]{40}$", options: .regularExpression) != nil
        }) else { exit(1) }
    let list = feed.builds.sorted { additions.contains($0.url) && !additions.contains($1.url) }.map { build in
        let status = additions.contains(build.url) ? "NEW" : "Retained"
        let pilot = pilots.first(where: { $0.url == build.url })
        let identity = pilot.map { "\nMac pilot · Enrollment CDHash: \($0.cdhash)" } ?? ""
        let floors = build.requirements.sorted { $0.key < $1.key }
            .map { "\($0.key): \($0.value)" }.joined(separator: ", ")
        return "\(status)  \(build.title)  ·  \(build.size) bytes\nFrom \(build.upgradeFrom) · \(floors)\nSHA-256: \(build.sha256)\(identity)"
    }
    let refresh = plan.kind == "Refresh"
    guard refresh == additions.isEmpty, additions.isSubset(of: Set(feed.builds.map(\.url))) else { exit(1) }
    let change = refresh
        ? "Same downloads and release notes. Only the revision and dates change."
        : "\(plan.added.count) new · \(feed.builds.count - plan.added.count) retained. Compare new downloads with the qualification record."
    let dialog = NSAlert()
    dialog.icon = NSImage(systemSymbolName: "signature", accessibilityDescription: "Irodori Release Signer")
    dialog.messageText = refresh ? "Refresh the Irodori update list?" : "Sign the Irodori update list?"
    var summary = [
        "Desktop signing key  ·  Revision \(feed.revision)  ·  Manual installation",
        change,
        "Valid for 30 days, until \(date(feed.expiresAt)). Signing does not publish.",
    ]
    if !pilots.isEmpty {
        summary.insert("Mac update pilot · Compare each enrollment CDHash with your audit. Setup and upgrades require separate approval.", at: 1)
    }
    dialog.informativeText = summary.joined(separator: "\n\n")
    #if FEED_PRACTICE
    guard feed.revision == 270, feed.builds.map(\.version) == ["0.270.1"],
          ["cancel", "sign"].contains(plan.step) else { exit(1) }
    dialog.messageText = plan.step == "cancel" ? "Practice 1 of 2 · Cancel" : "Practice 2 of 2 · Approve & Sign"
    dialog.informativeText = "Disposable test · No 1Password or publication.\n\n" + dialog.informativeText
    #endif
    var lines = list
    if let previous = plan.previousExpiry { lines.append("Previous expiry: \(previous)") }
    lines += ["Desktop key: \(plan.desktop)", "Policy: \(plan.policy)", "Payload: \(digest)"]
    let cancel = dialog.addButton(withTitle: "Cancel")
    let sign = dialog.addButton(withTitle: "Approve & Sign")
    dialog.addButton(withTitle: "View Details")
    sign.keyEquivalent = ""
    sign.bezelColor = NSColor(srgbRed: 0.906, green: 0.780, blue: 0.361, alpha: 1)
    dialog.accessoryView = details(lines.joined(separator: "\n\n"), height: 208)
    // Changing the key equivalent after assigning the default clears it.
    dialog.layout()
    dialog.window.defaultButtonCell = cancel.cell as? NSButtonCell
    return dialog
}

// One public receipt when the review first takes focus. Returning from
// View Details must never repeat it or answer the approval challenge.
final class DisplayReceipt: NSObject {
    let bytes: Data
    init(_ plan: Review, window: NSWindow) throws {
        let feed = try JSONDecoder().decode(Feed.self, from: plan.payload)
        bytes = Data("\(feed.issuedAt) \(plan.sha256)\n".utf8)
        super.init()
        NotificationCenter.default.addObserver(self, selector: #selector(displayed(_:)),
            name: NSWindow.didBecomeKeyNotification, object: window)
    }

    @objc func displayed(_ event: Notification) {
        NotificationCenter.default.removeObserver(self)
        let receipt = FileHandle(fileDescriptor: 3, closeOnDealloc: true)
        do {
            try receipt.write(contentsOf: bytes)
            try receipt.close()
        } catch { exit(1) }
    }
}

func review(_ plan: Review, reportDisplay: Bool) throws {
    let dialog = try reviewDialog(plan)
    let receipt = reportDisplay ? try DisplayReceipt(plan, window: dialog.window) : nil
    defer { if let receipt { NotificationCenter.default.removeObserver(receipt) } }
    while true {
        switch dialog.runModal() {
        case .alertThirdButtonReturn:
            let detail = NSAlert()
            detail.messageText = "Desktop feed contents"
            let json = try JSONSerialization.jsonObject(with: plan.payload)
            let pretty = try JSONSerialization.data(withJSONObject: json, options: [.prettyPrinted, .withoutEscapingSlashes])
            detail.accessoryView = details(String(decoding: pretty, as: UTF8.self), height: 340)
            detail.addButton(withTitle: "Back")
            detail.runModal()
        case .alertSecondButtonReturn:
            print("approve \(plan.challenge) \(plan.sha256)")
            return
        default:
            return
        }
    }
}

func run() throws {
    guard CommandLine.arguments.count == 2 else { exit(1) }
    var input = Data()
    while let chunk = try FileHandle.standardInput.read(upToCount: 16384), !chunk.isEmpty {
        input.append(chunk)
        guard input.count <= 524288 else { exit(1) }
    }
    let decoder = JSONDecoder()
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    app.appearance = NSAppearance(named: .darkAqua)
    app.activate(ignoringOtherApps: true)
    switch CommandLine.arguments[1] {
    case "choose":
        let picker = NSOpenPanel()
        picker.title = "Irodori Release Signer"
        picker.message = "Choose desktop.irodorifeed for new downloads, or the last desktop-rN.signed to refresh its 30-day validity."
        #if FEED_PRACTICE
        let location = try decoder.decode([String: String].self, from: input)
        guard let directory = location["directory"] else { exit(1) }
        picker.directoryURL = URL(fileURLWithPath: directory, isDirectory: true)
        picker.title = "Irodori Signer Practice"
        picker.message = "Select desktop.irodorifeed in this practice folder. No 1Password or release files are needed."
        #endif
        picker.prompt = "Review"
        picker.resolvesAliases = false
        guard picker.runModal() == .OK, let url = picker.url, url.isFileURL else {
            print("null")
            return
        }
        FileHandle.standardOutput.write(try JSONEncoder().encode(url.path))
    case "review", "review-selected":
        try review(decoder.decode(Review.self, from: input),
                   reportDisplay: CommandLine.arguments[1] == "review-selected")
    case "done":
        let result = try decoder.decode(Result.self, from: input)
        let dialog = NSAlert()
        dialog.icon = NSImage(systemSymbolName: "checkmark.seal", accessibilityDescription: "Signature verified")
        dialog.messageText = "Revision \(result.revision) signed and verified"
        dialog.informativeText = "Not published. Record the revision and SHA-256 separately. Refresh before \(date(result.expiresAt)), even if the app hasn’t changed."
        dialog.accessoryView = details("\(result.output)\n\nSHA-256: \(result.sha256)", height: 114)
        #if FEED_PRACTICE
        dialog.messageText = "Practice passed"
        dialog.informativeText = "Cancel worked. The disposable signature verified. Nothing was published. Click Done to remove the test files."
        dialog.accessoryView = nil
        #endif
        dialog.addButton(withTitle: "Done")
        dialog.runModal()
    default:
        exit(1)
    }
}

do { try run() } catch { exit(1) }
