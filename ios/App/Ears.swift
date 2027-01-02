import AVFoundation
import Speech

/// Listens for scores said out loud. Words go to the page, which works out what they mean. Nothing is recorded or kept.
@MainActor
final class Ears {
    var heard: (String, Bool) -> Void = { _, _ in }
    var failed: (String) -> Void = { _ in }
    private let recogniser = SFSpeechRecognizer(locale: Locale(identifier: "en-GB"))
    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var round = 0
    private var wanted = false

    /// Starts afresh each time, so words already used aren't heard twice. Gives back why it couldn't, if it couldn't.
    func start() async -> String? {
        stop()
        wanted = true
        let allowed = await withCheckedContinuation { done in Self.askSpeech { done.resume(returning: $0) } }
        guard allowed else { return "service-not-allowed" }
        guard await AVAudioApplication.requestRecordPermission() else { return "not-allowed" }
        guard wanted else { return nil }
        guard let recogniser, recogniser.isAvailable else { return "stopped" }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playAndRecord, mode: .measurement, options: [.duckOthers, .defaultToSpeaker, .allowBluetoothHFP])
            try session.setActive(true)
            let asking = SFSpeechAudioBufferRecognitionRequest()
            asking.shouldReportPartialResults = true
            asking.taskHint = .confirmation
            asking.requiresOnDeviceRecognition = recogniser.supportsOnDeviceRecognition
            asking.contextualStrings = ["one hundred and eighty", "ton forty", "treble twenty", "bust", "no score", "undo", "checkout"]
            let input = engine.inputNode, format = input.outputFormat(forBus: 0)
            guard format.sampleRate > 0 else { return "audio-capture" }
            Self.tap(input, format, asking)
            engine.prepare()
            try engine.start()
            request = asking
            round += 1
            let mine = round
            task = Self.follow(recogniser, asking) { [weak self] text, final, ended in
                Task { @MainActor in
                    guard let self, self.round == mine, self.wanted else { return }
                    if let text, !text.isEmpty { self.heard(text, final) }
                    if ended { self.again(mine) }
                }
            }
            return nil
        } catch { stop(); return "audio-capture" }
    }

    /// Recognition ends by itself after a silence or about a minute, so carry on listening.
    private func again(_ mine: Int) {
        Task {
            try? await Task.sleep(for: .milliseconds(400))
            guard wanted, round == mine else { return }
            if let why = await start() { failed(why) }
        }
    }

    func stop() {
        wanted = false
        round += 1
        task?.cancel()
        task = nil
        request?.endAudio()
        request = nil
        if engine.isRunning { engine.stop() }
        engine.inputNode.removeTap(onBus: 0)
    }

    // These hand closures to the system that it runs on its own threads, so they mustn't belong to the main one.
    nonisolated private static func askSpeech(_ done: @escaping @Sendable (Bool) -> Void) { SFSpeechRecognizer.requestAuthorization { done($0 == .authorized) } }
    nonisolated private static func tap(_ input: AVAudioInputNode, _ format: AVAudioFormat, _ asking: SFSpeechAudioBufferRecognitionRequest) {
        nonisolated(unsafe) let asking = asking
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in asking.append(buffer) }
    }
    nonisolated private static func follow(_ recogniser: SFSpeechRecognizer, _ asking: SFSpeechAudioBufferRecognitionRequest, _ tell: @escaping @Sendable (String?, Bool, Bool) -> Void) -> SFSpeechRecognitionTask {
        recogniser.recognitionTask(with: asking) { result, error in tell(result?.bestTranscription.formattedString, result?.isFinal ?? false, error != nil || result?.isFinal == true) }
    }
}
