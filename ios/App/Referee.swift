import AVFoundation

/// Plays the referee's calls one after another. They're heard with the silent switch on, and music from other apps dips instead of stopping.
@MainActor
final class Referee: NSObject, AVAudioPlayerDelegate {
    static var started = 0 // how many calls have begun, for the automatic check
    private var waiting: [AVAudioPlayer] = []
    private var now: AVAudioPlayer?

    func call(_ ids: [String]) {
        now?.stop(); now = nil
        waiting = ids.compactMap(clip)
        guard !waiting.isEmpty else { return quiet() }
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default, options: [.duckOthers])
        try? session.setActive(true)
        next()
    }

    private func clip(_ id: String) -> AVAudioPlayer? {
        guard !id.isEmpty, id.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber) }),
              let url = Bundle.main.url(forResource: id, withExtension: "mp3", subdirectory: "public/ref") else { return nil }
        let player = try? AVAudioPlayer(contentsOf: url)
        player?.prepareToPlay()
        return player
    }

    private func next() {
        guard !waiting.isEmpty else { now = nil; return quiet() }
        let player = waiting.removeFirst()
        player.delegate = self
        now = player
        if player.play() { Self.started += 1 }
    }

    private func quiet() { // lets other apps' sound come back up
        guard now == nil else { return }
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        let done = ObjectIdentifier(player)
        Task { @MainActor in
            if let current = self.now, ObjectIdentifier(current) == done { self.next() }
        }
    }
}
