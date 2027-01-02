import UIKit
import WebKit
import StoreKit
import UserNotifications
import AVFoundation

/// What the page can ask the phone to do: the App Store, vibration, sharing and the daily reminder.
@MainActor
final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    static let pro = "com.hailesol.dailyoche.pro"
    private weak var owner: UIViewController?
    private var watcher: Task<Void, Never>?
    private let referee = Referee()
    let ears = Ears()

    init(owner: UIViewController) { self.owner = owner }
    deinit { watcher?.cancel() }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping @MainActor (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.protocol == "oche",
              let ask = message.body as? [String: Any], let what = ask["what"] as? String else { return replyHandler(nil, "Not allowed") }
        Task {
            do { replyHandler(try await self.handle(what, ask), nil) } catch { replyHandler(nil, error.localizedDescription) }
        }
    }

    private func handle(_ what: String, _ ask: [String: Any]) async throws -> [String: Any] {
        switch what {
        case "price":
            guard let product = try await Product.products(for: [Self.pro]).first else { return [:] }
            return ["price": product.displayPrice]
        case "buy": return try await buy()
        case "restore":
            try await AppStore.sync()
            return await owned()
        case "owned": return await owned()
        case "buzz":
            let hard = ask["hard"] as? Int ?? 0
            if hard >= 2 { UINotificationFeedbackGenerator().notificationOccurred(.success) }
            else { UIImpactFeedbackGenerator(style: hard == 1 ? .medium : .light).impactOccurred() }
            return [:]
        case "call":
            return ["seconds": referee.call(ask["ids"] as? [String] ?? [])]
        case "listen":
            guard ask["on"] as? Bool == true else { ears.stop(); return ["ok": true] }
            if let why = await ears.start() { return ["ok": false, "why": why] }
            return ["ok": true]
        case "share":
            guard let text = ask["text"] as? String, let owner else { return [:] }
            let sheet = UIActivityViewController(activityItems: [text], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = owner.view
            owner.present(sheet, animated: true)
            return [:]
        case "remind": return await remind(ask)
        default: return [:]
        }
    }

    // MARK: Pro

    private func buy() async throws -> [String: Any] {
        guard let product = try await Product.products(for: [Self.pro]).first else { throw StoreKitError.notAvailableInStorefront }
        switch try await product.purchase() {
        case .success(let result):
            guard case .verified(let purchase) = result else { throw StoreKitError.unknown }
            await purchase.finish()
            return ["jws": result.jwsRepresentation] // the server checks Apple's signature itself
        case .pending: return ["pending": true]
        default: return [:]
        }
    }

    private func owned() async -> [String: Any] {
        for await result in Transaction.currentEntitlements {
            if case .verified(let purchase) = result, purchase.productID == Self.pro { return ["jws": result.jwsRepresentation] }
        }
        return [:]
    }

    /// Purchases that go through later, such as one a parent has to approve.
    func watchPurchases(_ bought: @escaping @MainActor (String) -> Void) {
        watcher = Task {
            for await result in Transaction.updates {
                guard case .verified(let purchase) = result, purchase.productID == Self.pro else { continue }
                await purchase.finish()
                if purchase.revocationDate == nil { bought(result.jwsRepresentation) }
            }
        }
    }

    // MARK: Reminder

    /// One notification a day for the next two weeks, set again each time the game opens, leaving out today once today's ten are done.
    private func remind(_ ask: [String: Any]) async -> [String: Any] {
        let centre = UNUserNotificationCenter.current()
        centre.removePendingNotificationRequests(withIdentifiers: (0..<14).map { "daily-\($0)" })
        guard ask["on"] as? Bool == true else { return ["ok": true] }
        guard (try? await centre.requestAuthorization(options: [.alert, .sound])) == true else { return ["ok": false] }
        let now = Date(), calendar = Calendar.current
        for day in 0..<14 where !(day == 0 && ask["skipToday"] as? Bool == true) {
            guard let date = calendar.date(byAdding: .day, value: day, to: now) else { continue }
            var at = calendar.dateComponents([.year, .month, .day], from: date)
            at.hour = ask["hour"] as? Int ?? 19
            at.minute = ask["minute"] as? Int ?? 0
            guard let due = calendar.date(from: at), due > now else { continue }
            let note = UNMutableNotificationContent()
            note.title = "Today's ten are up"
            note.body = "Ten checkouts, same for everyone. How few darts can you do it in?"
            note.sound = .default
            try? await centre.add(UNNotificationRequest(identifier: "daily-\(day)", content: note, trigger: UNCalendarNotificationTrigger(dateMatching: at, repeats: false)))
        }
        return ["ok": true]
    }
}
