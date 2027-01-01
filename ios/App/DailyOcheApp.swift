import SwiftUI

@main
struct DailyOcheApp: App {
    var body: some Scene {
        WindowGroup {
            GameView().ignoresSafeArea().background(Color("Launch").ignoresSafeArea()).preferredColorScheme(.dark)
        }
    }
}
