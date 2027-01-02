import SwiftUI
import WebKit
import SafariServices

/// The game's screens ship inside the app and run in a web view. Scores go to the live server through `GameFiles`.
struct GameView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> GameController { GameController() }
    func updateUIViewController(_ controller: GameController, context: Context) {}
}

final class GameController: UIViewController, WKUIDelegate, WKNavigationDelegate {
    static let home = URL(string: "oche://app/")!
    private var web: WKWebView!
    private lazy var bridge = Bridge(owner: self)

    override func viewDidLoad() {
        super.viewDidLoad()
        let setup = WKWebViewConfiguration()
        setup.setURLSchemeHandler(GameFiles(), forURLScheme: "oche")
        setup.allowsInlineMediaPlayback = true
        setup.mediaTypesRequiringUserActionForPlayback = []
        setup.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: "oche")
        web = WKWebView(frame: view.bounds, configuration: setup)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.uiDelegate = self
        web.navigationDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.isOpaque = false
        web.backgroundColor = UIColor(named: "Launch")
        view.backgroundColor = UIColor(named: "Launch")
        view.addSubview(web)
        web.load(URLRequest(url: Self.home))
        bridge.watchPurchases { [weak self] receipt in
            self?.web.callAsyncJavaScript("window.ocheBought?.(receipt)", arguments: ["receipt": receipt], in: nil, in: .page)
        }
        bridge.ears.heard = { [weak self] text, final in
            self?.web.callAsyncJavaScript("window.ocheHeard?.(text, final)", arguments: ["text": text, "final": final], in: nil, in: .page)
        }
        bridge.ears.failed = { [weak self] why in
            self?.web.callAsyncJavaScript("window.ocheDeaf?.(why)", arguments: ["why": why], in: nil, in: .page)
        }
        #if DEBUG
        SelfTest.runIfAsked(web)
        #endif
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    // iOS has already asked about the camera by this point, so the web view doesn't ask a second time.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void) {
        decisionHandler(origin.protocol == "oche" && type == .camera ? .grant : .deny)
    }

    // Links out of the game open in Safari's view, so the game keeps its place.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if url.scheme == "oche", action.targetFrame != nil { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        openOutside(url)
    }

    private func openOutside(_ url: URL) {
        var target = url
        if url.scheme == "oche", var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) { // the public copy of a page in the app
            parts.scheme = GameFiles.server.scheme
            parts.host = GameFiles.server.host
            target = parts.url ?? url
        }
        guard target.scheme == "https" else { return }
        present(SFSafariViewController(url: target), animated: true)
    }

    #if DEBUG
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { SelfTest.trouble.append("\(error)") }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { SelfTest.trouble.append("\(error)") }
    #endif

    // If iOS clears the page to save memory, start it again. Every score is already on the server.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.load(URLRequest(url: Self.home)) }
}
