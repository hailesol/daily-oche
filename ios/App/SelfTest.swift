#if DEBUG
import WebKit

/// Used by the automatic build to check the app really works in a simulator. It isn't part of the App Store version.
enum SelfTest {
    static var trouble: [String] = []
    static func runIfAsked(_ web: WKWebView) {
        guard ProcessInfo.processInfo.environment["OCHE_TEST"] == "1" else { return }
        Task { @MainActor in
            let began = Date()
            var ready = false
            while !ready, Date().timeIntervalSince(began) < 150 {
                try? await Task.sleep(for: .seconds(1))
                ready = (try? await web.evaluateJavaScript("!!document.querySelector('#start') && !document.querySelector('#start').hidden")) as? Bool ?? false
            }
            let waited = Int(Date().timeIntervalSince(began))
            let script = """
            const j = async (p, b) => { const r = await fetch('/api/' + p, b ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) } : {}); return [r.status, await r.json()]; };
            const out = { secure: isSecureContext, camera: !!navigator.mediaDevices?.getUserMedia, isolated: !!self.crossOriginIsolated, wake: !!navigator.wakeLock, speech: !!window.speechSynthesis, subtle: !!crypto.subtle, view: document.body.dataset.view };
            out.board = (await j('board'))[0];
            const a = await j('salt', { name: 'selftest-a' }), b = await j('salt', { name: 'selftest-b' });
            out.post = a[0] === 200 && a[1].salt !== b[1].salt;
            out.signedOut = (await j('state'))[0];
            try { const { look, warmUp } = await import('/spot.js'); const t0 = performance.now(); await look(new Uint8ClampedArray(640 * 640 * 4)); const t1 = performance.now(); await look(new Uint8ClampedArray(640 * 640 * 4)); out.spotterFirst = Math.round(t1 - t0); out.spotter = Math.round(performance.now() - t1); } catch (e) { out.spotter = String(e); }
            try { out.price = await window.webkit.messageHandlers.oche.postMessage({ what: 'price' }); } catch (e) { out.price = String(e); }
            try { out.buzz = await window.webkit.messageHandlers.oche.postMessage({ what: 'buzz', hard: 1 }); } catch (e) { out.buzz = String(e); }
            try { out.referee = await window.webkit.messageHandlers.oche.postMessage({ what: 'call', ids: ['180'] }); } catch (e) { out.referee = String(e); }
            document.getElementById('guest').click(); await new Promise(r => setTimeout(r, 1500)); out.games = document.body.dataset.view; out.slides = !!document.startViewTransition; const mn = document.getElementById('main'); mn.scrollTo(0, 400); await new Promise(r => setTimeout(r, 300)); out.scrolled = mn.scrollTop; out.page = scrollY; out.bar = Math.round(innerHeight - document.getElementById('nav').getBoundingClientRect().bottom);
            out.fonts = [...document.fonts].filter(f => f.status === 'loaded').length;
            return JSON.stringify(out);
            """
            var line: String
            do { line = try await web.callAsyncJavaScript(script, arguments: [:], in: nil, contentWorld: .page) as? String ?? "no answer" } catch { line = "failed: \(error)" }
            line = "{\"called\":\(Referee.started),\"ready\":\(ready),\"seconds\":\(waited),\"trouble\":\(trouble),\"url\":\"\(web.url?.absoluteString ?? "none")\"}\n" + line
            let place = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("selftest.json")
            try? line.write(to: place, atomically: true, encoding: .utf8)
        }
    }
}
#endif
