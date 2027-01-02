// Native front end for the separately verified, private setup bundle.
// The child holds the reviewed plan. Closing its input never means consent.
import AppKit

struct Plan: Decodable {
    struct Runtime: Decodable {
        let prefix: String
        let brewVersion: String
        let rubyVersion: String
    }

    let challenge: String
    let version: String
    let current: String
    let destination: String
    let cask: String
    let runtime: Runtime
    let notice: String
    let warnings: [String]
}

final class Setup: NSObject, NSApplicationDelegate {
    private let worker = Process()
    private let input = Pipe()
    private let output = Pipe()
    private let errors = Pipe()
    private let progress = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 410, height: 110),
                                   styleMask: [.titled], backing: .buffered, defer: false)
    private let status = NSTextField(labelWithString: "")
    private let detail = NSTextField(wrappingLabelWithString: "")
    private var approved: Plan?

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard let resources = Bundle.main.resourceURL else { NSApp.terminate(nil); return }
        worker.executableURL = resources.appendingPathComponent("node")
        worker.arguments = [resources.appendingPathComponent("setup.mjs").path]
        worker.environment = ["PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "LC_ALL": "C"]
        worker.currentDirectoryURL = resources
        worker.standardInput = input
        worker.standardOutput = output
        worker.standardError = errors
        NSApp.activate(ignoringOtherApps: true)
        progress.title = "Irodori Setup"
        let indicator = NSProgressIndicator(frame: NSRect(x: 22, y: 20, width: 366, height: 16))
        indicator.isIndeterminate = true
        indicator.startAnimation(nil)
        status.frame = NSRect(x: 20, y: 72, width: 370, height: 20)
        status.font = .boldSystemFont(ofSize: NSFont.systemFontSize)
        detail.frame = NSRect(x: 20, y: 36, width: 370, height: 34)
        status.stringValue = "Checking Irodori and Homebrew…"
        detail.stringValue = "You’ll be asked before anything is installed."
        for view in [indicator, status, detail] { progress.contentView?.addSubview(view) }
        progress.center()
        progress.makeKeyAndOrderFront(nil)
        do {
            try worker.run()
        } catch {
            finish("Could not start the setup verifier.", "Keep the original download and check macOS security messages.")
            return
        }
        DispatchQueue.global().async {
            var line = Data()
            let pipe = self.output.fileHandleForReading
            while line.count < 262144 {
                let part = pipe.availableData
                if part.isEmpty { break }
                line.append(part)
                if line.last == 10 { break }
            }
            if let plan = try? JSONDecoder().decode(Plan.self, from: line) {
                DispatchQueue.main.sync { self.review(plan) }
            }
            try? self.input.fileHandleForWriting.close()
            let error = String(decoding: self.errors.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
            self.worker.waitUntilExit()
            DispatchQueue.main.async {
                switch self.worker.terminationStatus {
                case 0:
                    guard let plan = self.approved else { NSApp.terminate(nil); return }
                    let cleanup = plan.current == "new" ? "" :
                        "\n\nAfter you check your library and edits, you can move the old manual app to the Trash. Keep your photo folders and settings."
                    self.finish("Irodori \(plan.version) is installed.",
                        "Open \(plan.destination) in Finder. Follow macOS approval prompts. To enable in-app updates, choose Irodori → Homebrew registration… → Register this copy." + cleanup)
                case 2:
                    NSApp.terminate(nil)
                default:
                    self.finish("Setup could not finish.", error.isEmpty ? "Do not open a partially installed copy. Keep the installation for review." : error)
                }
            }
        }
    }

    private func review(_ plan: Plan) {
        progress.orderOut(nil)
        let dialog = NSAlert()
        dialog.messageText = "Install Irodori \(plan.version) with Homebrew?"
        let prior = plan.current == "new" ? "New installation." : "Previous version \(plan.current). Setup won’t remove any older copies."
        dialog.informativeText = [
            prior, plan.destination,
            "Setup will install a private copy of Homebrew \(plan.runtime.brewVersion) and Ruby \(plan.runtime.rubyVersion) in \(plan.runtime.prefix). It will leave your other Homebrew installations alone.",
            "Setup will trust only \(plan.cask) and add an update helper to your profile. Updates require separate registration and your approval.",
            "Quit Irodori on all devices and back up shared photo folders first.",
        ].joined(separator: "\n\n")
        let details = NSScrollView(frame: NSRect(x: 0, y: 0, width: 360, height: plan.warnings.isEmpty ? 48 : 136))
        details.hasVerticalScroller = true
        let text = NSTextView(frame: NSRect(origin: .zero, size: details.contentSize))
        text.isEditable = false
        text.isSelectable = true
        text.setAccessibilityLabel("Migration warnings and license notice")
        text.drawsBackground = false
        text.font = NSFont.systemFont(ofSize: NSFont.smallSystemFontSize)
        text.isVerticallyResizable = true
        text.textContainer?.widthTracksTextView = true
        details.documentView = text
        text.string = (plan.warnings + [plan.notice]).joined(separator: "\n\n")
        text.sizeToFit()
        text.scrollRangeToVisible(NSRange(location: 0, length: 0))
        dialog.accessoryView = details
        let cancel = dialog.addButton(withTitle: "Cancel")
        dialog.addButton(withTitle: "Install")
        dialog.window.defaultButtonCell = cancel.cell as? NSButtonCell
        cancel.keyEquivalent = "\u{1b}"
        guard dialog.runModal() == .alertSecondButtonReturn else { return }
        approved = plan
        status.stringValue = "Installing Irodori \(plan.version)…"
        detail.stringValue = "Verifying the app and Homebrew receipt. Keep Irodori closed."
        progress.makeKeyAndOrderFront(nil)
        try? input.fileHandleForWriting.write(contentsOf: Data("install \(plan.challenge)\n".utf8))
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if worker.isRunning {
            if approved == nil { try? input.fileHandleForWriting.close() }
            return .terminateCancel
        }
        return .terminateNow
    }

    private func finish(_ title: String, _ detail: String) {
        progress.orderOut(nil)
        let message = NSAlert()
        message.messageText = title
        message.informativeText = detail
        message.addButton(withTitle: "Done")
        message.runModal()
        NSApp.terminate(nil)
    }
}

let app = NSApplication.shared
let setup = Setup()
app.delegate = setup
app.setActivationPolicy(.regular)
app.run()
