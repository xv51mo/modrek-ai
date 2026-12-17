import AVFoundation
import AVFAudio
import CoreGraphics
import CoreText
import CoreVideo
import Foundation
import UIKit

enum LocalStudioRenderFailure: LocalizedError {
    case emptyPlan(StudioLanguage), noSpeech(StudioLanguage), encode(StudioLanguage)

    var errorDescription: String? {
        switch self {
        case .emptyPlan(let language):
            return language.text("خطة الفيديو فارغة.", "The video plan is empty.")
        case .noSpeech(let language):
            return language.text("صوت القراءة العربي مو متوفر على الجهاز. نزّل صوت عربي من الإعدادات ← تسهيلات الاستخدام ← المحتوى المنطوق ← الأصوات، وبعدها جرّب.",
                                 "English narration was unavailable on this device. Download an English system voice in Settings → Accessibility → Spoken Content → Voices, then retry.")
        case .encode(let language):
            return language.text("ما قدر الآيفون يكمّل إخراج ملف الفيديو.", "The iPhone could not finish encoding the video.")
        }
    }
}

enum LocalStudioRenderer {
    /// A device-only 720p, 30fps renderer. Text-driven vector layers are original,
    /// not licensed stock media; narration is the selected installed system voice.
    @MainActor
    static func render(plan: LocalFilmPlan, format: StudioFormat,
                       onStage: @escaping @MainActor (StudioStage, Double) -> Void) async throws -> URL {
        let outcome = try await renderOutcome(plan: plan, format: format, onStage: onStage)
        return outcome.url
    }

    @MainActor
    static func renderOutcome(plan: LocalFilmPlan, format: StudioFormat,
                              onStage: @escaping @MainActor (StudioStage, Double) -> Void) async throws
        -> (url: URL, hasNarration: Bool) {
        try await encode(plan: plan, format: format, fixture: false, onStage: onStage)
    }

    #if DEBUG
    /// Tests only: short synthetic PCM to exercise real Writer/Exporter on runners
    /// without downloaded speech voices. Never used by the device UI.
    @MainActor
    static func renderFixture(plan: LocalFilmPlan, format: StudioFormat,
                              onStage: @escaping @MainActor (StudioStage, Double) -> Void) async throws -> URL {
        let outcome = try await encode(plan: plan, format: format, fixture: true, onStage: onStage)
        return outcome.url
    }
    #endif

    @MainActor
    private static func encode(plan: LocalFilmPlan, format: StudioFormat, fixture: Bool,
                               onStage: @escaping @MainActor (StudioStage, Double) -> Void) async throws
        -> (url: URL, hasNarration: Bool) {
        let ar = plan.language == .ar
        let failure = LocalStudioRenderFailure.encode(plan.language)
        guard !plan.scenes.isEmpty, plan.scenes.count <= 8,
              plan.scenes.allSatisfy({ !$0.narration.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty })
        else { throw LocalStudioRenderFailure.emptyPlan(plan.language) }

        let manager = FileManager.default
        let root = manager.temporaryDirectory.appendingPathComponent("WatadLocalJob-\(UUID().uuidString)", isDirectory: true)
        let final = manager.temporaryDirectory.appendingPathComponent("Watad-\(UUID().uuidString).mp4")
        try manager.createDirectory(at: root, withIntermediateDirectories: false,
                                    attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        defer { try? manager.removeItem(at: root) }
        do {
            onStage(.scenes, 23)
            let style = LocalLook(plan.energy, playback: plan.speed)
            let shapes = plan.scenes.map { LocalVisual(scene: $0, related: plan.title) }
            onStage(.motion, 36)
            onStage(.audio, 42)
            let beds: [LocalAudioTrack]
            let hasNarration: Bool
            if fixture {
                #if DEBUG
                beds = try makeSoundBeds(root: root, durations: Array(repeating: 0.60, count: plan.scenes.count),
                                         style: style, failure: failure)
                hasNarration = false
                #else
                throw failure
                #endif
            } else {
                do {
                    beds = try await makeNarration(for: plan, style: style, root: root, onStage: onStage)
                    hasNarration = true
                } catch LocalStudioRenderFailure.noSpeech(_) {
                    // Do not label a partly voiced result as narrated. Fresh music
                    // and full captions replace every scene's audio consistently.
                    try Task.checkCancellation()
                    let timings = plan.scenes.map { scene in
                        let wordCount = scene.narration.split(whereSeparator: \.isWhitespace).count
                        return max(2.0, min(17.0, Double(wordCount) * 0.54 / max(0.8, style.speed) + 0.52))
                    }
                    let music = Task.detached(priority: .userInitiated) {
                        try makeSoundBeds(root: root, durations: timings, style: style, failure: failure)
                    }
                    beds = try await withTaskCancellationHandler {
                        try await music.value
                    } onCancel: {
                        music.cancel()
                    }
                    hasNarration = false
                }
            }
            var segments: [LocalSegment] = []
            var totalFrames = 0
            for (i, scene) in plan.scenes.enumerated() {
                try Task.checkCancellation()
                let audio = beds[i]
                let seconds = audio.duration
                // Place audio and each visual cut on the same exact frame clock.
                let count = max(18, Int(ceil((seconds + style.tail) * 30)))
                guard count > 0, totalFrames + count <= 3600 else { throw failure }
                let words = LocalWords(scene.narration, seconds: seconds, rate: style)
                segments.append(LocalSegment(visual: shapes[i], seconds: seconds, start: totalFrames,
                                             frames: count, audio: audio.url, captions: words))
                totalFrames += count
                onStage(.audio, 42 + 18 * Double(i + 1) / Double(shapes.count))
            }
            onStage(.captions, 65)
            let size = format == .vertical ? LocalSize(width: 720, height: 1280) : LocalSize(width: 1280, height: 720)
            let movie = root.appendingPathComponent("picture.mp4")
            let film = LocalMovie(size: size, look: style, isArabic: ar, segments: segments,
                                  picture: movie, export: final, failure: failure)
            let task = Task.detached(priority: .userInitiated) {
                try await film.write { progress in await onStage(.render, progress) }
            }
            try await withTaskCancellationHandler {
                try await task.value
            } onCancel: {
                task.cancel()
            }
            try Task.checkCancellation()
            let result = AVURLAsset(url: final)
            guard try await result.load(.isPlayable),
                  !(try await result.loadTracks(withMediaType: .audio)).isEmpty,
                  !(try await result.loadTracks(withMediaType: .video)).isEmpty,
                  ((try final.resourceValues(forKeys: [.fileSizeKey])).fileSize ?? 0) > 0 else { throw failure }
            onStage(.ready, 100)
            return (final, hasNarration)
        } catch {
            try? manager.removeItem(at: final)
            throw error
        }
    }

    @MainActor
    private static func makeNarration(for plan: LocalFilmPlan, style: LocalLook, root: URL,
                                      onStage: @MainActor (StudioStage, Double) -> Void) async throws -> [LocalAudioTrack] {
        var available = voices(arabic: plan.language == .ar)
        guard !available.isEmpty else { throw LocalStudioRenderFailure.noSpeech(plan.language) }
        var clips: [LocalAudioTrack] = []
        for (i, scene) in plan.scenes.enumerated() {
            try Task.checkCancellation()
            let url = root.appendingPathComponent("speech-\(i).caf")
            var ready: (audio: LocalAudioTrack, voice: AVSpeechSynthesisVoice)?
            for candidate in available {
                do {
                    let seconds = try await speak(scene.narration, voice: candidate, style: style,
                                                  language: plan.language, url: url)
                    ready = (LocalAudioTrack(url: url, duration: seconds), candidate)
                    break
                } catch is CancellationError {
                    throw CancellationError()
                } catch LocalStudioRenderFailure.noSpeech(_) {
                    try? FileManager.default.removeItem(at: url)
                }
            }
            guard let ready else { throw LocalStudioRenderFailure.noSpeech(plan.language) }
            clips.append(ready.audio)
            if ready.voice.identifier != available[0].identifier {
                available = [ready.voice] + available.filter { $0.identifier != ready.voice.identifier }
            }
            onStage(.audio, 42 + 12 * Double(i + 1) / Double(plan.scenes.count))
        }
        return clips
    }

    /// Entirely original low-level harmonics, a soft beat, and a short swoosh.
    /// This contains no speech and is never passed off as text-to-speech.
    private static func makeSoundBeds(root: URL, durations: [Double], style: LocalLook,
                                      failure: LocalStudioRenderFailure) throws -> [LocalAudioTrack] {
        let rate = 24_000.0
        guard let format = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 1)
        else { throw failure }
        var tracks = [LocalAudioTrack]()
        let notes: [Double] = [65.406, 55.0, 49.0, 58.27]
        let major: Double = style.motion == .pulse ? 1.259921 : 1.189207
        let tempo: Double = 0.62 / max(0.6, style.speed)
        let level: Double = style.motion == .pulse ? 0.84 : 0.65
        for (i, duration) in durations.enumerated() {
            try Task.checkCancellation()
            let count = AVAudioFrameCount(ceil(duration * rate))
            guard let pcm = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: count),
                  let dst = pcm.floatChannelData?[0] else { throw failure }
            pcm.frameLength = count
            let rootHz: Double = notes[i % notes.count]
            var rng = UInt32(4_294_181 - i * 113)
            var lowPass = 0.0
            for n in 0..<Int(count) {
                if n.isMultiple(of: 2048) { try Task.checkCancellation() }
                let t = Double(n) / rate
                let phase = t.truncatingRemainder(dividingBy: tempo)
                let angle = t * 2 * Double.pi * rootHz
                let fundamental: Double = 0.080 * sin(angle)
                let middle: Double = 0.043 * sin(angle * major)
                let upper: Double = 0.031 * sin(angle * 1.5)
                let pad = fundamental + middle + upper
                let pluck = 0.035 * exp(-phase * 10) * sin(angle * 3.001)
                let pitchBend: Double = 14.0 * exp(-phase * 40.0)
                let kickAngle: Double = phase * (2.0 * Double.pi) * (49.0 + pitchBend)
                let kickEnvelope: Double = 0.058 * exp(-phase * 23.0)
                let kick: Double = kickEnvelope * sin(kickAngle)
                rng = rng &* 1_664_525 &+ 1_013_904_223
                let noise = Double((rng >> 17) & 32_767) / 16_383.5 - 1
                lowPass = 0.83 * lowPass + 0.17 * noise
                let sweep = t < 0.48 ? lowPass * 0.17 * sin(t / 0.48 * Double.pi) : 0
                let fadeIn: Double = min(1.0, t * 30.0)
                let fadeOut: Double = max(0.0, min(1.0, (duration - t) * 11.0))
                let total: Double = (pad + pluck) + (kick + sweep)
                dst[n] = Float(total * fadeIn * fadeOut * level)
            }
            let url = root.appendingPathComponent("music-\(i).caf")
            let file = try AVAudioFile(forWriting: url, settings: format.settings,
                                       commonFormat: .pcmFormatFloat32, interleaved: false)
            try file.write(from: pcm)
            tracks.append(LocalAudioTrack(url: url, duration: Double(count) / rate))
        }
        return tracks
    }

    @MainActor
    private static func voices(arabic: Bool) -> [AVSpeechSynthesisVoice] {
        let language = arabic ? "ar" : "en"
        let exact = arabic ? "ar-SA" : "en-US"
        let matching = AVSpeechSynthesisVoice.speechVoices().filter {
            $0.language.lowercased().hasPrefix(language)
        }.sorted {
            if ($0.language == exact) != ($1.language == exact) { return $0.language == exact }
            if $0.quality.rawValue != $1.quality.rawValue { return $0.quality.rawValue > $1.quality.rawValue }
            return $0.identifier < $1.identifier
        }
        var result: [AVSpeechSynthesisVoice] = []
        if let first = matching.first { result.append(first) }
        if let fallback = AVSpeechSynthesisVoice(language: exact),
           fallback.language.lowercased().hasPrefix(language),
           !result.contains(where: { $0.identifier == fallback.identifier }) {
            result.append(fallback)
        }
        if result.count == 1, let another = matching.first(where: { $0.identifier != result[0].identifier }) {
            result.append(another)
        }
        return result
    }

    @MainActor
    private static func speak(_ text: String, voice: AVSpeechSynthesisVoice, style: LocalLook,
                              language: StudioLanguage, url: URL) async throws -> Double {
        let synth = AVSpeechSynthesizer()
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = voice
        utterance.rate = style.speechRate
        utterance.pitchMultiplier = 1
        utterance.volume = 0.92
        let capture = LocalSpeechCapture(url: url, failure: .noSpeech(language))
        let timeout = Task {
            do { try await Task.sleep(for: .seconds(12)) }
            catch { return }
            capture.fail(LocalStudioRenderFailure.noSpeech(language))
        }
        defer {
            timeout.cancel()
            if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
        }
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                if capture.start(continuation) {
                    // AVFAudio invokes this callback on its own queue. All state is locked.
                    synth.write(utterance, toBufferCallback: { buffer in capture.accept(buffer) })
                }
            }
        } onCancel: {
            capture.fail(CancellationError())
        }
    }
}

private final class LocalSpeechCapture: @unchecked Sendable {
    private let lock = NSLock()
    private let url: URL
    private let failure: LocalStudioRenderFailure
    private var continuation: CheckedContinuation<Double, Error>?
    private var completed: Result<Double, Error>?
    private var file: AVAudioFile?
    private var sampleRate: Double = 0
    private var frames: AVAudioFramePosition = 0
    private var peak = 0.0

    init(url: URL, failure: LocalStudioRenderFailure) { self.url = url; self.failure = failure }

    func start(_ submitted: CheckedContinuation<Double, Error>) -> Bool {
        lock.lock()
        if let completed {
            lock.unlock()
            submitted.resume(with: completed)
            return false
        }
        continuation = submitted
        lock.unlock()
        return true
    }

    func accept(_ buffer: AVAudioBuffer) {
        guard let pcm = buffer as? AVAudioPCMBuffer else { fail(failure); return }
        lock.lock()
        if completed != nil { lock.unlock(); return }
        if pcm.frameLength == 0 {
            if sampleRate > 0, frames > 0, peak >= 0.001 {
                completeLocked(.success(Double(frames) / sampleRate))
            } else { completeLocked(.failure(failure)) }
            return
        }
        do {
            if file == nil {
                sampleRate = pcm.format.sampleRate
                guard sampleRate.isFinite, sampleRate > 0 else { throw failure }
                file = try AVAudioFile(forWriting: url, settings: pcm.format.settings,
                                       commonFormat: pcm.format.commonFormat, interleaved: pcm.format.isInterleaved)
            }
            guard let file else { throw failure }
            try file.write(from: pcm)
            if peak < 0.001 {
                let step = Int(pcm.stride)
                for frame in stride(from: 0, to: Int(pcm.frameLength), by: 3) {
                    let j = frame * step
                    if let f = pcm.floatChannelData?[0] {
                        peak = max(peak, abs(Double(f[j])))
                    } else if let i = pcm.int16ChannelData?[0] {
                        peak = max(peak, abs(Double(i[j])) / 32_768)
                    } else if let i = pcm.int32ChannelData?[0] {
                        peak = max(peak, abs(Double(i[j])) / 2_147_483_648)
                    }
                    if peak >= 0.001 { break }
                }
            }
            frames += AVAudioFramePosition(pcm.frameLength)
            lock.unlock()
        } catch {
            completeLocked(.failure(failure))
        }
    }

    func fail(_ error: Error) {
        lock.lock()
        if completed != nil { lock.unlock(); return }
        completeLocked(.failure(error))
    }

    private func completeLocked(_ result: Result<Double, Error>) {
        completed = result
        file = nil // Finalize the CAF before any reader opens it.
        let waiter = continuation
        continuation = nil
        lock.unlock()
        waiter?.resume(with: result)
    }
}

private struct LocalAudioTrack: Sendable {
    let url: URL
    let duration: Double
}
private struct LocalSize: Sendable {
    let width: Int
    let height: Int
}
private struct LocalLook: Sendable {
    enum Motion: Sendable, Equatable { case sweep, pulse, lift }
    let motion: Motion
    let tail: Double
    let speechRate: Float
    let speed: Double
    let tint: LocalRGB
    init(_ energy: LocalFilmEnergy, playback: Double) {
        let modifier = playback.isFinite ? min(1.4, max(0.8, playback)) : 1
        let tempo = Float(modifier)
        switch energy {
        case .cinematic:
            motion = .sweep; tail = 0.32 / modifier; speechRate = AVSpeechUtteranceDefaultSpeechRate * 0.89 * tempo
            speed = 0.72 * modifier; tint = LocalRGB(0.58, 0.51, 1.0)
        case .highEnergy:
            motion = .pulse; tail = 0.13 / modifier; speechRate = AVSpeechUtteranceDefaultSpeechRate * 1.08 * tempo
            speed = 1.37 * modifier; tint = LocalRGB(0.99, 0.58, 0.32)
        case .clean:
            motion = .lift; tail = 0.22 / modifier; speechRate = AVSpeechUtteranceDefaultSpeechRate * 0.98 * tempo
            speed = 0.94 * modifier; tint = LocalRGB(0.26, 0.92, 0.82)
        }
    }
}
private struct LocalRGB: Sendable {
    let r: CGFloat
    let g: CGFloat
    let b: CGFloat
    init(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat) { self.r = r; self.g = g; self.b = b }
    func color(_ alpha: CGFloat = 1) -> CGColor { CGColor(red: r, green: g, blue: b, alpha: alpha) }
}
private struct LocalVisual: Sendable {
    let title: String
    let art: LocalCommercialArt
    init(scene: LocalFilmScene, related: String) {
        title = scene.title
        art = LocalCommercialArt(motif: scene.motif, scene: scene.title, brief: related)
    }
}
private struct LocalWords: Sendable {
    struct Caption {
        let text: String
        let active: NSRange
        let elapsed: Double
    }
    private let words: [String]
    private let ends: [Double]
    private let duration: Double

    init(_ text: String, seconds: Double, rate: LocalLook) {
        words = text.split(whereSeparator: \.isWhitespace).map(String.init)
        // Some installed voices don't offer word marks in write(). Estimate the
        // word spans inside the measured audio duration, preserving the frame cut.
        let weights = words.map { word -> Double in
            let base = 0.65 + sqrt(Double(max(1, word.count)))
            return base + (word.last.map { "،.!؟,:؛".contains($0) } == true ? (rate.speed > 1 ? 0.30 : 0.65) : 0)
        }
        let sum = weights.reduce(0, +)
        duration = seconds
        var run = 0.0
        ends = weights.map { run += $0; return run / max(sum, 0.01) * seconds }
    }

    func caption(at time: Double, limit: Int) -> Caption? {
        guard !words.isEmpty else { return nil }
        let t = min(max(time, 0), max(0, duration - 0.00001))
        let i = ends.firstIndex(where: { t < $0 }) ?? (words.count - 1)
        let from = (i / limit) * limit
        let to = min(from + limit, words.count)
        let prefix = words[from..<i].joined(separator: " ")
        let length = prefix.utf16.count + (from == i ? 0 : 1)
        let range = NSRange(location: length, length: words[i].utf16.count)
        let start = i == 0 ? 0 : ends[i - 1]
        return Caption(text: words[from..<to].joined(separator: " "), active: range, elapsed: max(0, t - start))
    }
}
private struct LocalSegment: Sendable {
    let visual: LocalVisual
    let seconds: Double
    let start: Int
    let frames: Int
    let audio: URL
    let captions: LocalWords
}

private struct LocalMovie: Sendable {
    let size: LocalSize
    let look: LocalLook
    let isArabic: Bool
    let segments: [LocalSegment]
    let picture: URL
    let export: URL
    let failure: LocalStudioRenderFailure
    private let fps: Int32 = 30

    func write(progress: @escaping @Sendable (Double) async -> Void) async throws {
        let writer = try AVAssetWriter(outputURL: picture, fileType: .mp4)
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: size.width, AVVideoHeightKey: size.height,
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: 4_200_000,
                AVVideoExpectedSourceFrameRateKey: Int(fps),
                AVVideoMaxKeyFrameIntervalKey: 60
            ]
        ])
        input.expectsMediaDataInRealTime = false
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String: size.width,
            kCVPixelBufferHeightKey as String: size.height,
            kCVPixelBufferCGImageCompatibilityKey as String: true,
            kCVPixelBufferCGBitmapContextCompatibilityKey as String: true
        ])
        guard writer.canAdd(input) else { throw failure }
        writer.add(input)
        guard writer.startWriting() else { throw failure }
        writer.startSession(atSourceTime: .zero)
        guard let pool = adaptor.pixelBufferPool,
              let last = segments.last else { writer.cancelWriting(); throw failure }
        let count = last.start + last.frames
        let painter = LocalPainter(size: size, look: look, arabic: isArabic)
        do {
            await progress(70)
            for (index, segment) in segments.enumerated() {
                for f in 0..<segment.frames {
                    try Task.checkCancellation()
                    let frame = segment.start + f
                    // Wait for compressor backpressure rather than accumulating RGB buffers.
                    let waitStart = ContinuousClock().now
                    while !input.isReadyForMoreMediaData {
                        try Task.checkCancellation()
                        guard writer.status == .writing,
                              waitStart.duration(to: ContinuousClock().now) < .seconds(20) else { throw failure }
                        try await Task.sleep(for: .milliseconds(8))
                    }
                    try autoreleasepool {
                        var optional: CVPixelBuffer?
                        guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &optional) == kCVReturnSuccess,
                              let buffer = optional,
                              painter.draw(into: buffer, segment: segment, index: index,
                                           sceneCount: segments.count, frame: f) else { throw failure }
                        guard adaptor.append(buffer, withPresentationTime: CMTime(value: Int64(frame), timescale: fps))
                        else { throw failure }
                    }
                    if frame % 45 == 0 { await progress(70 + 22 * Double(frame) / Double(count)) }
                }
            }
            writer.endSession(atSourceTime: CMTime(value: Int64(count), timescale: fps))
            input.markAsFinished()
            await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
                writer.finishWriting { done.resume() }
            }
            guard writer.status == .completed else { throw failure }
            await progress(94)
            try await mux(frameCount: count)
            await progress(99)
        } catch {
            if writer.status == .writing { writer.cancelWriting() }
            throw error
        }
    }

    private func mux(frameCount: Int) async throws {
        let video = AVURLAsset(url: picture)
        guard let videoSource = try await video.loadTracks(withMediaType: .video).first else { throw failure }
        let mix = AVMutableComposition()
        guard let videoTrack = mix.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid),
              let audioTrack = mix.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)
        else { throw failure }
        let duration = CMTime(value: Int64(frameCount), timescale: fps)
        let availableVideoDuration = try await video.load(.duration)
        try videoTrack.insertTimeRange(CMTimeRange(start: .zero, duration: CMTimeMinimum(availableVideoDuration, duration)),
                                       of: videoSource, at: .zero)
        for scene in segments {
            try Task.checkCancellation()
            let audio = AVURLAsset(url: scene.audio)
            guard let source = try await audio.loadTracks(withMediaType: .audio).first else { throw failure }
            let audioDuration = try await audio.load(.duration)
            let range = CMTimeRange(start: .zero, duration: CMTimeMinimum(
                audioDuration, CMTime(value: Int64(scene.frames), timescale: fps)))
            try audioTrack.insertTimeRange(range, of: source, at: CMTime(value: Int64(scene.start), timescale: fps))
        }
        guard let exporter = AVAssetExportSession(asset: mix, presetName: AVAssetExportPresetHighestQuality),
              exporter.supportedFileTypes.contains(.mp4) else { throw failure }
        exporter.outputURL = export
        exporter.outputFileType = .mp4
        exporter.shouldOptimizeForNetworkUse = true
        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
                exporter.exportAsynchronously {
                    if exporter.status == .completed { continuation.resume() }
                    else if exporter.status == .cancelled { continuation.resume(throwing: CancellationError()) }
                    else { continuation.resume(throwing: failure) }
                }
            }
        } onCancel: {
            exporter.cancelExport()
        }
    }
}

private struct LocalPainter {
    private static let space = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
    private static let chalk = LocalRGB(0.99, 0.99, 0.97)
    private static let ink = LocalRGB(0.048, 0.065, 0.095)
    private struct Tone {
        let paper: LocalRGB, secondary: LocalRGB, accent: LocalRGB, dark: LocalRGB
        init(_ p: LocalRGB, _ s: LocalRGB, _ a: LocalRGB, _ d: LocalRGB) {
            paper = p; secondary = s; accent = a; dark = d
        }
        init(_ palette: LocalCommercialArt.Palette) {
            switch palette {
            case .cobalt: self.init(LocalRGB(0.85,0.92,1), LocalRGB(0.53,0.70,0.99), LocalRGB(0.18,0.39,0.94), LocalRGB(0.07,0.15,0.42))
            case .amber: self.init(LocalRGB(1,0.92,0.78), LocalRGB(0.95,0.66,0.44), LocalRGB(0.78,0.29,0.10), LocalRGB(0.29,0.12,0.08))
            case .vermilion: self.init(LocalRGB(1,0.87,0.83), LocalRGB(1,0.58,0.52), LocalRGB(0.82,0.22,0.19), LocalRGB(0.33,0.09,0.13))
            case .lagoon: self.init(LocalRGB(0.83,0.97,0.92), LocalRGB(0.46,0.79,0.74), LocalRGB(0.04,0.48,0.47), LocalRGB(0.06,0.25,0.27))
            case .lilac: self.init(LocalRGB(0.94,0.88,1), LocalRGB(0.70,0.63,0.96), LocalRGB(0.53,0.32,0.89), LocalRGB(0.22,0.13,0.44))
            case .citron: self.init(LocalRGB(0.94,0.96,0.73), LocalRGB(0.75,0.84,0.46), LocalRGB(0.36,0.52,0.19), LocalRGB(0.18,0.25,0.09))
            }
        }
    }

    let size: LocalSize
    let look: LocalLook
    let arabic: Bool

    func draw(into pixel: CVPixelBuffer, segment: LocalSegment, index: Int, sceneCount _: Int, frame: Int) -> Bool {
        guard CVPixelBufferLockBaseAddress(pixel, []) == kCVReturnSuccess else { return false }
        defer { CVPixelBufferUnlockBaseAddress(pixel, []) }
        guard let base = CVPixelBufferGetBaseAddress(pixel),
              let ctx = CGContext(data: base, width: size.width, height: size.height, bitsPerComponent: 8,
                                  bytesPerRow: CVPixelBufferGetBytesPerRow(pixel), space: Self.space,
                                  bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue)
        else { return false }

        let w = CGFloat(size.width), h = CGFloat(size.height), vertical = h > w
        let t = Double(frame) / 30
        let time = CGFloat(t * look.speed)
        let m = LocalCommercialMotion(index: index, elapsed: t, duration: Double(segment.frames) / 30, speed: look.speed)
        let art = segment.visual.art
        let k = Tone(art.palette)
        let canvas = CGRect(x: 0, y: 0, width: w, height: h)
        let u = min(w, h)
        let detail = m.shot == .detail
        let material = m.shot == .material
        let camera = CGFloat(m.camera)
        let origin = CGPoint(x: w * (vertical ? (detail ? 0.69 : 0.51) : (arabic ? 0.33 : 0.67)),
                             y: h * (vertical ? (material ? 0.56 : 0.51) : 0.51))
        let r = u * (detail ? 0.51 : material ? 0.45 : 0.32) * CGFloat(m.cameraScale)

        let shades: [CGColor] = material
            ? [k.secondary.color(), k.accent.color(), k.dark.color()]
            : [Self.chalk.color(), k.paper.color(), k.secondary.color()]
        gradient(ctx, canvas, shades, from: point(0, h), to: point(w, 0))

        // Optically soft window and floor planes, both slower than the "camera".
        let bgX = w * 0.6 + CGFloat(m.backgroundPan) * u * 0.38
        let vanishing = point(bgX, h * 0.42)
        let beam = CGMutablePath()
        beam.move(to: point(bgX - w * 0.34, h))
        beam.addLine(to: point(bgX + w * 0.13, h))
        beam.addLine(to: point(bgX + w * 0.59, 0))
        beam.addLine(to: point(bgX - w * 0.14, 0))
        beam.closeSubpath()
        ctx.saveGState()
        ctx.addPath(beam); ctx.clip()
        gradient(ctx, canvas, [Self.chalk.color(material ? 0.37 : 0.62), Self.chalk.color(0)], from: point(bgX, h), to: point(w, h * 0.21))
        ctx.restoreGState()
        radial(ctx, center: vanishing, radius: max(w,h) * 0.48, colors: [Self.chalk.color(0.35), Self.chalk.color(0)])

        if m.shot == .hero {
            let floor = CGRect(x: origin.x - u * 0.61, y: origin.y - r * 0.88, width: u * 1.22, height: r * 0.62)
            ctx.saveGState()
            ctx.addEllipse(in: floor); ctx.clip()
            gradient(ctx, canvas, [Self.chalk.color(0.88), k.secondary.color(0.38)], from: point(floor.midX, floor.maxY), to: point(floor.midX, floor.minY))
            ctx.restoreGState()
        }
        let shadow = point(origin.x + r * (0.19 - camera * 0.045), origin.y - r * (detail ? 0.48 : 0.54))
        ctx.saveGState()
        ctx.translateBy(x: shadow.x, y: shadow.y)
        ctx.scaleBy(x: 1, y: 0.36)
        radial(ctx, center: .zero, radius: r * 1.08, colors: [k.dark.color(0.40), k.dark.color(0)])
        ctx.restoreGState()

        ctx.saveGState()
        ctx.translateBy(x: origin.x + camera * u * 0.095, y: origin.y + camera * u * 0.025)
        let angle = CGFloat(art.skew) + camera * 0.13
        ctx.rotate(by: (detail ? -0.29 : material ? 0.17 : -0.13) + angle)
        ctx.scaleBy(x: 1 - abs(camera) * 0.09, y: 1)
        if material {
            materialStudy(ctx, r: r, form: art.form, facets: art.facets, time: time, camera: camera, k: k)
        } else {
            designObject(ctx, r: r, form: art.form, facets: art.facets, time: time, camera: camera, detail: detail, k: k)
        }
        ctx.restoreGState()

        // The diagonal soft reveal has a physical 45° normal at either aspect.
        if m.lightSweep < 1 || m.cutLight > 0.01 {
            let diagonal = w + h
            let cursor = CGFloat(m.lightSweep) * (diagonal + 2 * u * 0.23) - u * 0.23
            let feather = max(1, h * CGFloat(m.lightFeather))
            let center = point(cursor * 0.5, cursor * 0.5)
            gradient(ctx, canvas,
                     [Self.chalk.color(0), Self.chalk.color(material ? 0.32 : 0.22), Self.chalk.color(0)],
                     from: point(center.x - feather, center.y - feather), to: point(center.x + feather, center.y + feather),
                     extend: false)
            ctx.setFillColor(Self.chalk.color(CGFloat(m.cutLight) * 0.55)); ctx.fill(canvas)
        }

        // Foreground reflections move faster than subject and backdrop.
        let fgX = w * 0.86 + CGFloat(m.foregroundPan) * u * 0.22
        radial(ctx, center: point(fgX, h * (material ? 0.78 : 0.22)), radius: u * 0.29,
               colors: [Self.chalk.color(material ? 0.45 : 0.28), Self.chalk.color(0)])

        let side: CGFloat = vertical ? 0.078 : 0.057
        let textW = w * (vertical ? 1 - 2 * side : 0.36)
        let tx = vertical || !arabic ? w * side : w - w * side - textW
        let titleY = h * (vertical ? 0.77 : 0.46)
        let titleH = h * (vertical ? 0.117 : 0.24)
        let ascent = h * CGFloat(m.titleLift(elapsed: t))
        ctx.saveGState()
        ctx.setAlpha(CGFloat(m.titleOpacity))
        let guide = CGRect(x: arabic ? tx + textW - u * 0.064 : tx, y: titleY + titleH + h * 0.017,
                           width: u * 0.064, height: max(2, u * 0.006))
        let titleInk = material ? Self.chalk : k.dark
        ctx.setFillColor(titleInk.color(0.85 + CGFloat(m.breathe))); ctx.fill(guide.offsetBy(dx: 0, dy: -ascent))
        text(ctx, segment.visual.title,
             in: CGRect(x: tx, y: titleY - ascent, width: textW, height: titleH),
             size: u * (vertical ? 0.091 : 0.075), color: titleInk.color(), alignment: arabic ? .right : .left)
        ctx.restoreGState()

        let capY = h * (vertical ? 0.094 : 0.185)
        let capW = w * (vertical ? 0.86 : 0.37)
        let capX = vertical ? (w - capW) * 0.5 : (arabic ? w - w * side - capW : w * side)
        let capRect = CGRect(x: capX, y: capY, width: capW, height: u * 0.13)
        if let cap = segment.captions.caption(at: t, limit: vertical ? 5 : 4) {
            // Open captions protected from the art without framing the whole film in UI.
            let under = capRect.insetBy(dx: -u * 0.015, dy: 0)
            fill(ctx, CGPath(roundedRect: under, cornerWidth: u * 0.020, cornerHeight: u * 0.020, transform: nil),
                 Self.ink.color(0.90))
            let pop = max(0, 1 - cap.elapsed / 0.115)
            text(ctx, cap.text, in: capRect.insetBy(dx: u * 0.018, dy: u * 0.011),
                 size: u * 0.049 * CGFloat(1 + pop * 0.025), color: Self.chalk.color(), alignment: .center,
                 highlight: (cap.active, k.paper.color()))
        }
        return true
    }

    private func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x, y: y) }
    private func fill(_ ctx: CGContext, _ path: CGPath, _ color: CGColor) {
        ctx.setFillColor(color); ctx.addPath(path); ctx.fillPath()
    }
    private func stroke(_ ctx: CGContext, _ path: CGPath, _ color: CGColor, _ width: CGFloat) {
        ctx.setStrokeColor(color); ctx.setLineWidth(max(0.5, width)); ctx.setLineCap(.round)
        ctx.addPath(path); ctx.strokePath()
    }
    private func gradient(_ ctx: CGContext, _ rect: CGRect, _ colors: [CGColor], from: CGPoint, to: CGPoint, extend: Bool = true) {
        guard let g = CGGradient(colorsSpace: Self.space, colors: colors as CFArray, locations: nil) else { return }
        ctx.saveGState(); ctx.clip(to: rect)
        ctx.drawLinearGradient(g, start: from, end: to,
                               options: extend ? [.drawsBeforeStartLocation, .drawsAfterEndLocation] : [])
        ctx.restoreGState()
    }
    private func radial(_ ctx: CGContext, center: CGPoint, radius: CGFloat, colors: [CGColor]) {
        guard radius > 0, let g = CGGradient(colorsSpace: Self.space, colors: colors as CFArray, locations: nil) else { return }
        ctx.drawRadialGradient(g, startCenter: center, startRadius: 0, endCenter: center, endRadius: radius, options: [])
    }
    private func coat(_ ctx: CGContext, _ path: CGPath, _ colors: [CGColor], angle: CGFloat = -0.45) {
        let bounds = path.boundingBoxOfPath.insetBy(dx: -1, dy: -1)
        let size = max(bounds.width, bounds.height)
        let offsetX = cos(angle) * size * 0.64, offsetY = sin(angle) * size * 0.64
        ctx.saveGState(); ctx.addPath(path); ctx.clip()
        gradient(ctx, bounds, colors, from: point(bounds.midX - offsetX, bounds.midY - offsetY),
                 to: point(bounds.midX + offsetX, bounds.midY + offsetY))
        ctx.restoreGState()
    }
    private func ellipse(_ x: CGFloat, _ y: CGFloat, _ rx: CGFloat, _ ry: CGFloat) -> CGPath {
        CGPath(ellipseIn: CGRect(x: x-rx, y: y-ry, width: 2*rx, height: 2*ry), transform: nil)
    }
    private func polygon(_ points: [CGPoint]) -> CGPath {
        let p = CGMutablePath()
        if let start = points.first { p.move(to: start); for q in points.dropFirst() { p.addLine(to: q) }; p.closeSubpath() }
        return p
    }

    private func text(_ ctx: CGContext, _ string: String, in area: CGRect, size: CGFloat, color: CGColor,
                      alignment: NSTextAlignment, highlight: (NSRange, CGColor)? = nil) {
        guard !string.isEmpty, area.width > 0, area.height > 0 else { return }
        let direction = NSMutableParagraphStyle()
        direction.alignment = alignment
        direction.baseWritingDirection = arabic ? .rightToLeft : .leftToRight
        direction.lineBreakMode = .byWordWrapping
        var s = size
        for step in 0..<7 {
            let font = CTFontCreateWithName((arabic ? "GeezaPro-Bold" : "AvenirNext-DemiBold") as CFString, s, nil)
            let text = NSMutableAttributedString(string: string, attributes: [
                NSAttributedString.Key(kCTFontAttributeName as String): font,
                NSAttributedString.Key(kCTForegroundColorAttributeName as String): color,
                .paragraphStyle: direction
            ])
            if let (range, tint) = highlight, NSMaxRange(range) <= text.length {
                text.addAttribute(NSAttributedString.Key(kCTForegroundColorAttributeName as String), value: tint, range: range)
            }
            let setter = CTFramesetterCreateWithAttributedString(text as CFAttributedString)
            let measurement = CTFramesetterSuggestFrameSizeWithConstraints(setter, CFRange(location: 0, length: 0),
                nil, CGSize(width: area.width, height: 1_000), nil)
            if measurement.height + 4 <= area.height || step == 6 {
                ctx.saveGState(); ctx.clip(to: area); ctx.textMatrix = .identity
                let inset = max(0, (area.height - measurement.height - 4) / 2)
                let rect = CGPath(rect: area.insetBy(dx: 0, dy: inset), transform: nil)
                CTFrameDraw(CTFramesetterCreateFrame(setter, CFRange(location: 0, length: 0), rect, nil), ctx)
                ctx.restoreGState(); break
            }
            s *= 0.87
        }
    }

    private func designObject(_ ctx: CGContext, r: CGFloat, form: LocalCommercialArt.Form, facets: Int,
                              time: CGFloat, camera: CGFloat, detail: Bool, k: Tone) {
        let material = [k.dark.color(), k.accent.color(), k.secondary.color(), k.paper.color()]
        let shell = [Self.chalk.color(), k.secondary.color(), k.accent.color(), k.dark.color()]
        switch form {
        case .slab:
            let bounds = CGRect(x: -r*0.46, y: -r*0.73, width: r*0.89, height: r*1.56)
            let depth = r * (0.125 + camera * 0.034)
            let body = CGPath(roundedRect: bounds, cornerWidth: r*0.12, cornerHeight: r*0.12, transform: nil)
            let back = CGPath(roundedRect: bounds.offsetBy(dx: depth, dy: -depth*0.65),
                              cornerWidth: r*0.12, cornerHeight: r*0.12, transform: nil)
            coat(ctx, back, material, angle: 0.18)
            coat(ctx, body, shell, angle: -1.15 + camera*0.24)
            stroke(ctx, body, Self.chalk.color(0.82), r*0.009)
            let glass = CGPath(roundedRect: bounds.insetBy(dx: r*0.037, dy: r*0.037),
                               cornerWidth: r*0.10, cornerHeight: r*0.10, transform: nil)
            coat(ctx, glass, [k.dark.color(), k.accent.color(), k.secondary.color()], angle: -0.93 + camera*0.20)
            ctx.saveGState(); ctx.addPath(glass); ctx.clip()
            let q = camera + 0.3
            let a = polygon([point(-r*0.64,r*(0.1+q*0.15)), point(-r*0.67,r*0.51),
                             point(r*0.56,r*(0.96-q*0.12)), point(r*0.59,r*0.68)])
            coat(ctx, a, [Self.chalk.color(0), Self.chalk.color(0.49), Self.chalk.color(0)], angle: 0.34)
            let curve = CGMutablePath()
            curve.move(to: point(bounds.minX, -r*0.49))
            curve.addQuadCurve(to: point(bounds.maxX, r*0.18), control: point(r*0.05, -r*0.17))
            stroke(ctx, curve, k.paper.color(0.82), r*0.014)
            ctx.restoreGState()
        case .vessel:
            let roll = r * (0.44 + camera * 0.07)
            let y = r * 0.23, rx = r * 0.69, ry = r * 0.26
            if detail {
                let p = CGMutablePath()
                p.move(to: point(-r * 0.06, r*1.47)); p.addQuadCurve(to: point(-r * 0.03, y),
                    control: point(r * (0.10 + 0.06*sin(time*3.2)), r*0.86))
                stroke(ctx, p, k.dark.color(0.75), r*0.07)
                stroke(ctx, p, k.paper.color(0.84), r*0.021)
            }
            let vessel = CGMutablePath()
            vessel.move(to: point(-rx, y))
            vessel.addQuadCurve(to: point(-roll, -r*0.53), control: point(-rx*0.97,-r*0.37))
            vessel.addQuadCurve(to: point(roll, -r*0.53), control: point(0,-r*0.76))
            vessel.addQuadCurve(to: point(rx,y), control: point(rx*0.97,-r*0.37))
            vessel.closeSubpath()
            coat(ctx, vessel, shell, angle: -0.21)
            let rim = ellipse(0, y, rx, ry)
            coat(ctx, rim, [Self.chalk.color(), k.paper.color(), k.accent.color()], angle: -0.95)
            let liquid = ellipse(0, y, rx*0.92, ry*0.83)
            coat(ctx, liquid, [k.dark.color(), k.accent.color(), k.secondary.color()], angle: 1.1)
            ctx.saveGState(); ctx.addPath(liquid); ctx.clip()
            for i in 1...4 {
                let grow = CGFloat(i) * 0.142 + (time * 0.69).truncatingRemainder(dividingBy: 0.14)
                stroke(ctx, ellipse(-r*0.028, y, rx*grow, ry*grow), Self.chalk.color(0.68 - grow*0.76), r*0.009)
            }
            ctx.restoreGState()
        case .orbit:
            let ball = ellipse(0, 0, r*0.58, r*0.58)
            coat(ctx, ball, shell, angle: -0.77+camera*0.35)
            ctx.saveGState(); ctx.addPath(ball); ctx.clip()
            radial(ctx, center: point(-r*0.25,r*0.36), radius: r*0.91, colors: [Self.chalk.color(0.76), Self.chalk.color(0)])
            for i in 0..<facets {
                let y = r * (0.74 - CGFloat(i)*0.14)
                stroke(ctx, ellipse(r*0.07,y,r*0.66,r*0.13), k.dark.color(0.13), r*0.013)
            }
            ctx.restoreGState()
            ctx.saveGState(); ctx.rotate(by: -0.51 + camera*0.16)
            for i in 0..<3 {
                let f = CGFloat(i)*0.064
                stroke(ctx, ellipse(0,0,r*(0.92+f),r*(0.28+f*0.31)), k.paper.color(0.87-f),r*0.015)
            }
            ctx.restoreGState()
        case .folded, .ribbon, .crystal:
            let span: CGFloat = form == .folded ? 0.84 : form == .ribbon ? 0.93 : 0.73
            let bottom = point(-r*span, -r*0.51)
            let top = point(r*(form == .ribbon ? 0.83 : 0.12), r*0.77)
            let hinge = point(-r*(0.11+0.17*camera), -r*0.24 + r*0.07*sin(time*1.8))
            let right = point(r*span, r*(form == .crystal ? -0.17 : -0.58))
            let north = point(-r*0.39,r*0.44)
            coat(ctx, polygon([bottom, north, top, hinge]), shell, angle: -1.06)
            coat(ctx, polygon([bottom, hinge, right]), material, angle: -0.45)
            coat(ctx, polygon([hinge, top, right]), [k.paper.color(), k.accent.color(), k.dark.color()], angle: 0.28)
            let seam = CGMutablePath(); seam.move(to: bottom); seam.addLine(to: hinge); seam.addLine(to: top)
            stroke(ctx, seam, Self.chalk.color(0.86), r*0.009)
            for i in 0..<facets {
                let f = CGFloat(i)/CGFloat(facets)
                let s = CGMutablePath()
                s.move(to: point(hinge.x + (top.x-hinge.x)*f, hinge.y+(top.y-hinge.y)*f))
                s.addLine(to: point(right.x + (top.x-right.x)*f*0.80, right.y+(top.y-right.y)*f*0.80))
                stroke(ctx, s, k.paper.color(0.12+f*0.25), r*0.004)
            }
        }
    }

    private func materialStudy(_ ctx: CGContext, r: CGFloat, form: LocalCommercialArt.Form, facets: Int,
                               time: CGFloat, camera: CGFloat, k: Tone) {
        switch form {
        case .slab, .orbit, .crystal:
            let q = point(-r*0.07 + camera*r*0.16, r*0.049)
            for i in 0..<facets {
                let f = CGFloat(i)/CGFloat(facets)
                let lens = ellipse(q.x,q.y,r*(1.10-f*0.85),r*(0.93-f*0.72))
                let dark = i.isMultiple(of: 2) ? k.dark.color() : k.accent.color()
                coat(ctx, lens, [Self.chalk.color(), k.secondary.color(), dark, k.dark.color()], angle: 0.45 + f + camera*0.27)
                stroke(ctx,lens,k.paper.color(0.65 - f*0.41),r*0.007)
            }
            let glass = ellipse(q.x,q.y,r*0.59,r*0.48)
            ctx.saveGState(); ctx.addPath(glass); ctx.clip()
            radial(ctx,center:point(q.x-r*0.22*cos(time*1.4),q.y+r*0.19),radius:r*0.53,
                   colors:[Self.chalk.color(0.84), k.secondary.color(0.23), k.dark.color(0)])
            ctx.restoreGState()
            for i in 0..<24 {
                let a = CGFloat(i) * .pi / 12 + camera*0.1
                let d: CGFloat = i.isMultiple(of: 3) ? 0.080 : 0.049
                let mark = CGMutablePath()
                mark.move(to:point(q.x+cos(a)*r*1.024,q.y+sin(a)*r*0.862))
                mark.addLine(to:point(q.x+cos(a)*r*(1.024-d),q.y+sin(a)*r*(0.862-d)))
                stroke(ctx,mark,k.paper.color(0.68),r*0.005)
            }
        case .vessel, .ribbon, .folded:
            for layer in (0..<facets).reversed() {
                let f = CGFloat(layer) / CGFloat(facets)
                let phase = time*(1.2 + f*0.33) + f*4
                let p = CGMutablePath()
                p.move(to: point(-r*1.63,-r*1.04+r*f*0.24))
                p.addCurve(to:point(r*1.54,r*(0.36 + f*0.58)),
                           control1:point(-r*0.43,r*(1.0 + sin(phase)*0.37)-r*f*0.8),
                           control2:point(r*0.45,-r*(0.88 + cos(phase)*0.35)+r*f*0.6))
                p.addLine(to:point(r*1.48,r*(0.42+f*0.70)))
                p.addCurve(to:point(-r*1.60,-r*0.90+r*f*0.30),
                           control1:point(r*0.11,-r*(0.67 + cos(phase)*0.33)+r*f*0.6),
                           control2:point(-r*0.34,r*(1.12+sin(phase)*0.37)-r*f*0.6))
                p.closeSubpath()
                coat(ctx,p,[k.dark.color(),k.accent.color(),k.secondary.color(),k.paper.color()],angle:0.94+camera*0.26)
                if layer.isMultiple(of: 2) { stroke(ctx,p,Self.chalk.color(0.50 - f*0.34),r*0.008) }
            }
        }
    }
}
