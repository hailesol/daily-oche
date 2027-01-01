import Foundation
import WebKit
import UniformTypeIdentifiers

/// Serves oche://app/… from the files inside the app, and passes oche://app/api/… to the game server.
/// The login cookie lives in the app's own cookie store, where the page's scripts can't read it.
final class GameFiles: NSObject, WKURLSchemeHandler {
    static let server = URL(string: "https://daily-oche.olih343.workers.dev")!
    private var running: [ObjectIdentifier: URLSessionDataTask] = [:] // touched only on the main thread
    private var live: Set<ObjectIdentifier> = []
    private let files = Bundle.main.resourceURL!.appendingPathComponent("public", isDirectory: true).standardizedFileURL
    private let session: URLSession = {
        let c = URLSessionConfiguration.default
        c.httpCookieStorage = .shared
        c.httpCookieAcceptPolicy = .always
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.timeoutIntervalForRequest = 20
        return URLSession(configuration: c)
    }()

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == "app" else { return task.didFailWithError(URLError(.badURL)) }
        live.insert(ObjectIdentifier(task))
        url.path.hasPrefix("/api/") ? forward(task, url) : file(task, url)
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        let id = ObjectIdentifier(task)
        live.remove(id)
        running.removeValue(forKey: id)?.cancel()
    }

    private func forward(_ task: WKURLSchemeTask, _ url: URL) {
        var parts = URLComponents(url: Self.server, resolvingAgainstBaseURL: false)!
        parts.path = url.path
        parts.percentEncodedQuery = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedQuery
        var request = URLRequest(url: parts.url!)
        request.httpMethod = task.request.httpMethod
        request.httpBody = task.request.httpBody
        if let type = task.request.value(forHTTPHeaderField: "Content-Type") { request.setValue(type, forHTTPHeaderField: "Content-Type") }
        let id = ObjectIdentifier(task)
        let job = session.dataTask(with: request) { data, response, error in
            DispatchQueue.main.async {
                guard self.live.contains(id) else { return } // the page has moved on, and replying now would crash
                self.running[id] = nil
                guard let http = response as? HTTPURLResponse, let data else {
                    self.live.remove(id)
                    return task.didFailWithError(error ?? URLError(.badServerResponse))
                }
                self.answer(task, url, status: http.statusCode, type: http.value(forHTTPHeaderField: "Content-Type") ?? "application/json", data)
            }
        }
        running[id] = job
        job.resume()
    }

    private func file(_ task: WKURLSchemeTask, _ url: URL) {
        let path = url.path.isEmpty || url.path == "/" ? "index.html" : String(url.path.dropFirst())
        let place = files.appendingPathComponent(path).standardizedFileURL
        guard place.path.hasPrefix(files.path + "/"), let data = try? Data(contentsOf: place, options: .mappedIfSafe) else {
            return answer(task, url, status: 404, type: "text/plain", Data("Not found".utf8))
        }
        let known = ["js": "text/javascript", "mjs": "text/javascript", "wasm": "application/wasm", "html": "text/html; charset=utf-8", "css": "text/css; charset=utf-8", "woff2": "font/woff2"]
        let end = place.pathExtension.lowercased()
        answer(task, url, status: 200, type: known[end] ?? UTType(filenameExtension: end)?.preferredMIMEType ?? "application/octet-stream", data)
    }

    private func answer(_ task: WKURLSchemeTask, _ url: URL, status: Int, type: String, _ data: Data) {
        let headers = ["Content-Type": type, "Content-Length": String(data.count), "Cache-Control": "no-store",
                       "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
        live.remove(ObjectIdentifier(task))
    }
}
