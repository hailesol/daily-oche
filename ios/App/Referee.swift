import AVFoundation

/// Plays the referee's calls one after another. They're heard with the silent switch on, and music from other apps dips instead of stopping.
@MainActor
final class Referee: NSObject, AVAudioPlayerDelegate {
    static var started = 0 // how many calls have begun, for the automatic check
    private var waiting: [AVAudioPlayer] = []
    private var now: AVAudioPlayer?

    /// Gives back how long the calls will take.
    @discardableResult
    func call(_ ids: [String]) -> Double {
        if ids.isEmpty, now == nil { return 0 } // nothing to stop, and the microphone may be in use
        now?.stop(); now = nil
        waiting = ids.compactMap(clip)
        guard !waiting.isEmpty else { quiet(); return 0 }
        let length = waiting.reduce(0) { $0 + $1.duration }
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default, options: [.duckOthers])
        try? session.setActive(true)
        next()
        return length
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
