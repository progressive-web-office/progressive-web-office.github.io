// DRAW-019: capture the window compositor. A WKWebView snapshot repaints the page
// for the snapshot itself and can hide pixels left behind in the actual window.
import AppKit
import ScreenCaptureKit
import WebKit

struct Failure: Error, CustomStringConvertible {
    let description: String
    init(_ message: String) { description = message }
}

@MainActor
class ZoomTest: NSObject, WKNavigationDelegate {
    let size = CGSize(width: 1700, height: 1000)
    let web = WKWebView()
    lazy var window = NSPanel(contentRect: CGRect(origin: .zero, size: size),
                              styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    let artifacts = URL(fileURLWithPath: CommandLine.arguments[2])

    func start() {
        NSApp.setActivationPolicy(.accessory)
        window.contentView = web
        window.hidesOnDeactivate = false
        window.orderBack(nil)
        web.navigationDelegate = self
        web.load(URLRequest(url: URL(string: CommandLine.arguments[1])!))
    }

    func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
        Task {
            do {
                try await run()
                NSApp.terminate(nil)
            } catch {
                FileHandle.standardError.write(Data("DRAW-019: \(error)\n".utf8))
                exit(1)
            }
        }
    }

    func run() async throws {
        let _: Any? = try await web.callAsyncJavaScript(#"""
            const manifest = await (await fetch(location.href)).json();
            await Promise.all(manifest.styles.map(href => new Promise((ok, fail) => {
              const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href });
              link.onload = ok; link.onerror = fail; document.head.append(link);
            })));
            const {editDrawing} = await import(new URL(manifest.module, location.href));
            void editDrawing(document.body, null, {tool: 'hand'});
            while (!document.querySelector('.draw-stage')) await new Promise(r => setTimeout(r, 20));
            const svg = document.querySelector('.draw-stage');
            window.wheel = deltaY => svg.dispatchEvent(new WheelEvent('wheel', {
              deltaY, clientX: 350, clientY: 340, bubbles: true, cancelable: true
            }));
            return true;
            """#, arguments: [:], in: nil, contentWorld: .page)

        let windows = try await SCShareableContent.currentProcess.windows
        guard let own = windows.first(where: { Int($0.windowID) == window.windowNumber }) else {
            throw Failure("No window to capture in this process")
        }
        let filter = SCContentFilter(desktopIndependentWindow: own)
        let config = SCStreamConfiguration()
        config.width = Int(size.width)
        config.height = Int(size.height)
        config.showsCursor = false
        config.ignoreShadowsSingleWindow = true

        func capture(_ name: String) async throws -> CGImage {
            try await Task.sleep(nanoseconds: 200_000_000)
            let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
            let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])!
            try png.write(to: artifacts.appendingPathComponent(name + ".png"))
            return image
        }

        func wheel(_ steps: Int, by delta: Int) async throws {
            for _ in 0..<steps {
                _ = try await web.evaluateJavaScript("wheel(\(delta))")
                try await Task.sleep(nanoseconds: 20_000_000)
            }
        }

        try await wheel(1, by: -305)
        let before = try await capture("reference")
        let bounds = try await web.evaluateJavaScript("""
            (() => { const r = document.querySelector('.draw-stage').getBoundingClientRect();
            return [r.right, r.bottom, r.left, r.top]; })()
            """) as! [Double]
        try await wheel(20, by: -10)
        let enlarged = try await capture("enlarged")
        try await wheel(20, by: 10)
        let after = try await capture("after")
        // Two strips of the newly exposed area, several pixels outside the real shadow.
        let strips = [
            CGRect(x: ceil(bounds[0]) + 6, y: ceil(bounds[3]) + 80, width: 120, height: 20),
            CGRect(x: ceil(bounds[2]) + 100, y: ceil(bounds[1]) + 6, width: 120, height: 100)
        ]
        for strip in strips {
            func pixels(_ image: CGImage) throws -> Data {
                guard let crop = image.cropping(to: strip), crop.width == Int(strip.width),
                      crop.height == Int(strip.height) else { throw Failure("Capture outside window: \(strip)") }
                return NSBitmapImageRep(cgImage: crop).representation(using: .png, properties: [:])!
            }
            let reference = try pixels(before)
            guard try reference != pixels(enlarged) else { throw Failure("Zoom did not cover \(strip)") }
            guard try reference == pixels(after) else { throw Failure("Previous paper edges remain in \(strip)") }
        }
    }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let probe = ZoomTest()
    probe.start()
    withExtendedLifetime(probe) { app.run() }
}
