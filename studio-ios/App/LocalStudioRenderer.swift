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
        try await encode(plan: plan, format: format, fixture: false, onStage: onStage)
    }

    #if DEBUG
    /// Tests only: short synthetic PCM to exercise real Writer/Exporter on runners
    /// without downloaded speech voices. Never used by the device UI.
    @MainActor
    static func renderFixture(plan: LocalFilmPlan, format: StudioFormat,
                              onStage: @escaping @MainActor (StudioStage, Double) -> Void) async throws -> URL {
        try await encode(plan: plan, format: format, fixture: true, onStage: onStage)
    }
    #endif

    @MainActor
    private static func encode(plan: LocalFilmPlan, format: StudioFormat, fixture: Bool,
                               onStage: @escaping @MainActor (StudioStage, Double) -> Void) async throws -> URL {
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
            let voice = fixture ? nil : Self.voice(arabic: ar)
            guard fixture || voice != nil else { throw LocalStudioRenderFailure.noSpeech(plan.language) }
            onStage(.audio, 42)
            var segments: [LocalSegment] = []
            var totalFrames = 0
            for (i, scene) in plan.scenes.enumerated() {
                try Task.checkCancellation()
                let url = root.appendingPathComponent("scene-\(i).caf")
                let seconds: Double
                if let voice {
                    seconds = try await speak(scene.narration, voice: voice, style: style,
                                              language: plan.language, url: url)
                } else {
                    #if DEBUG
                    seconds = try makeFixtureAudio(url: url, index: i, failure: failure)
                    #else
                    throw LocalStudioRenderFailure.noSpeech(plan.language)
                    #endif
                }
                // Place audio and each visual cut on the same exact frame clock.
                let count = max(18, Int(ceil((seconds + style.tail) * 30)))
                guard count > 0, totalFrames + count <= 3600 else { throw failure }
                let words = LocalWords(scene.narration, seconds: seconds, rate: style)
                segments.append(LocalSegment(visual: shapes[i], seconds: seconds, start: totalFrames,
                                             frames: count, audio: url, captions: words))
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
            return final
        } catch {
            try? manager.removeItem(at: final)
            throw error
        }
    }

    #if DEBUG
    private static func makeFixtureAudio(url: URL, index: Int, failure: LocalStudioRenderFailure) throws -> Double {
        let rate = 24_000.0
        let count: AVAudioFrameCount = 14_400
        guard let format = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 1),
              let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: count),
              let channel = buffer.floatChannelData?[0] else { throw failure }
        buffer.frameLength = count
        for sample in 0..<Int(count) {
            let t = Double(sample) / rate
            let window = min(1, t * 25, (Double(count - 1) - Double(sample)) / rate * 25)
            channel[sample] = Float(sin(t * 2 * .pi * Double(240 + index * 110)) * window * 0.14)
        }
        let file = try AVAudioFile(forWriting: url, settings: format.settings,
                                   commonFormat: .pcmFormatFloat32, interleaved: false)
        try file.write(from: buffer)
        return Double(count) / rate
    }
    #endif

    @MainActor
    private static func voice(arabic: Bool) -> AVSpeechSynthesisVoice? {
        let language = arabic ? "ar" : "en"
        let exact = arabic ? "ar-SA" : "en-US"
        return AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix(language) }
            .sorted {
                if $0.quality.rawValue != $1.quality.rawValue { return $0.quality.rawValue > $1.quality.rawValue }
                if ($0.language == exact) != ($1.language == exact) { return $0.language == exact }
                return $0.identifier < $1.identifier
            }.first ?? AVSpeechSynthesisVoice(language: exact)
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
            do { try await Task.sleep(for: .seconds(28)) }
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
            if sampleRate > 0, frames > 0 {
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
    let label: String
    let motif: Int
    init(scene: LocalFilmScene, related: String) {
        title = scene.title
        label = related
        let bits = scene.motif.unicodeScalars.reduce(UInt32(2_166_136_261)) { ($0 ^ $1.value) &* 16_777_619 }
        motif = Int(bits % 4)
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
    private static let space = CGColorSpaceCreateDeviceRGB()
    private static let white = LocalRGB(0.96, 0.98, 1)
    private static let blurple = LocalRGB(0.18, 0.15, 0.43)
    private static let dark = LocalRGB(0.024, 0.044, 0.074)
    private static let subtle = LocalRGB(0.60, 0.72, 0.80)
    let size: LocalSize
    let look: LocalLook
    let arabic: Bool

    func draw(into pixel: CVPixelBuffer, segment: LocalSegment, index: Int, sceneCount: Int, frame: Int) -> Bool {
        guard CVPixelBufferLockBaseAddress(pixel, []) == kCVReturnSuccess else { return false }
        defer { CVPixelBufferUnlockBaseAddress(pixel, []) }
        guard let base = CVPixelBufferGetBaseAddress(pixel),
              let ctx = CGContext(data: base, width: size.width, height: size.height, bitsPerComponent: 8,
                                  bytesPerRow: CVPixelBufferGetBytesPerRow(pixel), space: Self.space,
                                  bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue)
        else { return false }
        let w = CGFloat(size.width), h = CGFloat(size.height), vertical = h > w
        let t = Double(frame) / 30, overall = Double(segment.start + frame) / 30
        let end = Double(max(0, segment.frames - 1 - frame)) / 30
        let entering = CGFloat(ease(t / (look.motion == .pulse ? 0.26 : 0.44)))
        let departing = CGFloat(ease(end / 0.22))
        let brightness = max(0.1, min(1, entering + 0.18, departing + 0.30))
        let pulse = CGFloat(sin(overall * 3.15 * look.speed))
        let tilt = CGFloat(sin(overall * 0.91 * look.speed))
        ctx.setFillColor(Self.dark.color()); ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        if let gradient = CGGradient(colorsSpace: Self.space,
                                     colors: [look.tint.color(0.31), Self.blurple.color(0.17), Self.dark.color(0)] as CFArray,
                                     locations: [0, 0.53, 1]) {
            let center = CGPoint(x: w * (0.46 + 0.14 * tilt), y: h * (0.63 + 0.045 * pulse))
            ctx.drawRadialGradient(gradient, startCenter: center, startRadius: 0, endCenter: center,
                                   endRadius: max(w, h) * 0.83, options: [.drawsAfterEndLocation])
        }
        softGrid(ctx, w: w, h: h, time: overall)

        let artRect = vertical
            ? CGRect(x: w * 0.12, y: h * 0.258, width: w * 0.76, height: h * 0.39)
            : CGRect(x: w * 0.55, y: h * 0.21, width: w * 0.38, height: h * 0.64)
        let titleX = vertical ? w * 0.065 : w * 0.06
        let titleWidth = vertical ? w * 0.87 : w * 0.45
        let titleY = vertical ? h * 0.70 : h * 0.46
        let titleHeight = vertical ? h * 0.157 : h * 0.36

        ctx.saveGState()
        ctx.setAlpha(brightness)
        let pan: CGFloat = look.motion == .sweep ? (1 - entering) * (index.isMultiple(of: 2) ? -44 : 44) : 0
        ctx.translateBy(x: pan, y: (1 - entering) * (look.motion == .lift ? -24 : 0))
        plate(ctx, art: artRect, time: overall, shift: tilt, motif: segment.visual.motif,
              beat: pulse, entrance: entering, sceneIndex: index)
        if look.motion == .pulse && t < 0.15 && index > 0 {
            let stripe = artRect.insetBy(dx: 22, dy: 22)
            ctx.setFillColor(look.tint.color(CGFloat(max(0, (0.13 - t) * 1.35))))
            for n in 0..<4 {
                ctx.fill(CGRect(x: stripe.minX, y: stripe.minY + CGFloat(n) * stripe.height * 0.24,
                                width: stripe.width, height: 2 + CGFloat(n)))
            }
        }
        text(ctx, segment.visual.title, in: CGRect(x: titleX, y: titleY, width: titleWidth, height: titleHeight),
             size: vertical ? 58 : 55, color: Self.white.color(), hi: nil)
        let topic = clipped(segment.visual.label, max: 52)
        text(ctx, topic, in: CGRect(x: titleX, y: titleY - 45, width: titleWidth, height: 39),
             size: 20, color: Self.subtle.color(0.92), hi: nil)
        ctx.restoreGState()

        let captionX = w * (vertical ? 0.08 : 0.06)
        let captionW = w * (vertical ? 0.84 : 0.44)
        let captionRect = CGRect(x: captionX, y: h * (vertical ? 0.10 : 0.19), width: captionW,
                                 height: h * (vertical ? 0.11 : 0.18))
        if let caption = segment.captions.caption(at: t, limit: vertical ? 4 : 5) {
            let beatScale = CGFloat(1 + max(0, 1 - caption.elapsed / 0.11) * 0.025)
            card(ctx, captionRect, radius: 21, fill: Self.dark.color(0.88), stroke: look.tint.color(0.33))
            ctx.saveGState()
            ctx.translateBy(x: captionRect.midX, y: captionRect.midY)
            ctx.scaleBy(x: beatScale, y: beatScale)
            ctx.translateBy(x: -captionRect.midX, y: -captionRect.midY)
            text(ctx, caption.text, in: captionRect.insetBy(dx: 16, dy: 9),
                 size: vertical ? 37 : 34, color: Self.white.color(), hi: caption.active)
            ctx.restoreGState()
        }
        let badge = CGRect(x: w * 0.061, y: h * 0.925, width: 190, height: 38)
        card(ctx, badge, radius: 19, fill: look.tint.color(0.09), stroke: look.tint.color(0.44))
        text(ctx, arabic ? "وتد   /   استوديو" : "WATAD  /  STUDIO", in: badge.insetBy(dx: 9, dy: 2),
             size: 15, color: look.tint.color(), hi: nil)
        let count = String(format: "%02d / %02d", index + 1, sceneCount)
        text(ctx, count, in: CGRect(x: w * 0.74, y: h * 0.925, width: w * 0.21, height: 38),
             size: 16, color: Self.subtle.color(), hi: nil)
        let line = CGRect(x: w * 0.12, y: h * 0.065, width: w * 0.76, height: 3)
        ctx.setFillColor(Self.white.color(0.14)); ctx.fill(line)
        ctx.setFillColor(look.tint.color(0.86)); ctx.fill(CGRect(x: line.minX, y: line.minY,
            width: line.width * (CGFloat(index) + CGFloat(frame) / CGFloat(max(segment.frames, 1))) / CGFloat(sceneCount),
            height: line.height))
        return true
    }

    private func text(_ ctx: CGContext, _ string: String, in area: CGRect,
                      size: CGFloat, color: CGColor, hi: NSRange?) {
        guard !string.isEmpty, area.width > 0, area.height > 0 else { return }
        let direction = NSMutableParagraphStyle()
        direction.alignment = .center
        direction.baseWritingDirection = arabic ? .rightToLeft : .leftToRight
        direction.lineBreakMode = .byWordWrapping
        var s = size
        for _ in 0..<5 {
            let font = CTFontCreateWithName((arabic ? "GeezaPro-Bold" : "AvenirNext-DemiBold") as CFString, s, nil)
            let ink = NSMutableAttributedString(string: string, attributes: [
                NSAttributedString.Key(kCTFontAttributeName as String): font,
                NSAttributedString.Key(kCTForegroundColorAttributeName as String): color,
                .paragraphStyle: direction
            ])
            if let hi, NSMaxRange(hi) <= ink.length {
                ink.addAttribute(NSAttributedString.Key(kCTForegroundColorAttributeName as String), value: look.tint.color(), range: hi)
            }
            let layout = CTFramesetterCreateWithAttributedString(ink as CFAttributedString)
            let measure = CTFramesetterSuggestFrameSizeWithConstraints(layout, CFRange(location: 0, length: 0),
                                                                       nil, CGSize(width: area.width, height: 1000), nil)
            if measure.height <= area.height || s < size * 0.68 {
                ctx.saveGState()
                ctx.clip(to: area)
                ctx.textMatrix = .identity
                let inset = max(0, (area.height - measure.height - 3) / 2)
                let path = CGPath(rect: area.insetBy(dx: 0, dy: inset), transform: nil)
                let frame = CTFramesetterCreateFrame(layout, CFRange(location: 0, length: 0), path, nil)
                CTFrameDraw(frame, ctx)
                ctx.restoreGState()
                break
            }
            s *= 0.88
        }
    }

    private func softGrid(_ ctx: CGContext, w: CGFloat, h: CGFloat, time: Double) {
        let offset = CGFloat((time * 6).truncatingRemainder(dividingBy: 54))
        ctx.setLineWidth(0.75)
        ctx.setStrokeColor(Self.white.color(0.045))
        for x in stride(from: -54 + offset, to: w + 54, by: 54) {
            ctx.move(to: CGPoint(x: x, y: 0)); ctx.addLine(to: CGPoint(x: x + h * 0.16, y: h))
        }
        for y in stride(from: CGFloat(0), to: h, by: 54) {
            ctx.move(to: CGPoint(x: 0, y: y)); ctx.addLine(to: CGPoint(x: w, y: y))
        }
        ctx.strokePath()
        ctx.setFillColor(Self.white.color(0.08))
        let phase = Int(time * 15)
        for n in 0..<95 {
            let x = CGFloat((n * 173 + phase * 41) % max(size.width, 1))
            let y = CGFloat((n * 431 + phase * 29) % max(size.height, 1))
            ctx.fill(CGRect(x: x, y: y, width: n.isMultiple(of: 8) ? 2 : 1, height: 1))
        }
    }

    private func plate(_ ctx: CGContext, art: CGRect, time: Double, shift: CGFloat, motif: Int,
                       beat: CGFloat, entrance: CGFloat, sceneIndex: Int) {
        ctx.saveGState()
        let scale: CGFloat = look.motion == .pulse ? 0.95 + entrance * 0.05 + beat * 0.021 : 0.97 + entrance * 0.03
        ctx.translateBy(x: art.midX + shift * 6, y: art.midY)
        ctx.scaleBy(x: scale, y: scale)
        let rect = CGRect(x: -art.width / 2, y: -art.height / 2, width: art.width, height: art.height)
        card(ctx, rect, radius: 33, fill: Self.dark.color(0.56), stroke: look.tint.color(0.47))
        let inner = rect.insetBy(dx: 20, dy: 20)
        ctx.addPath(CGPath(roundedRect: inner, cornerWidth: 24, cornerHeight: 24, transform: nil))
        ctx.clip()
        let radius = min(inner.width, inner.height) * 0.40
        let dynamics = time * look.speed
        ctx.setStrokeColor(look.tint.color(0.24))
        ctx.setLineWidth(2)
        for i in 0..<5 {
            let r = radius * CGFloat(0.45 + Double(i) * 0.15)
            ctx.strokeEllipse(in: CGRect(x: -r, y: -r, width: r * 2, height: r * 2))
        }
        switch motif {
        case 0:
            for row in 0..<5 {
                let y = CGFloat(row - 2) * radius * 0.22
                ctx.setStrokeColor(look.tint.color(CGFloat(0.73 - 0.10 * Double(row))))
                ctx.setLineWidth(CGFloat(4 - row / 2))
                for i in 0...100 {
                    let x = (Double(i) / 50 - 1) * Double(radius)
                    let oscillation = sin(Double(i) * 0.11 - dynamics * (1.6 + Double(row) * 0.12))
                    let arc = oscillation * Double(radius) * 0.25
                    let p = CGPoint(x: x, y: Double(y) + arc)
                    if i == 0 { ctx.move(to: p) } else { ctx.addLine(to: p) }
                }
                ctx.strokePath()
            }
        case 1:
            let across = radius * 1.55, stride = across / 9
            for i in 0..<9 {
                let x = CGFloat(i) * stride - across / 2
                let tall = radius * CGFloat(0.67 + 0.34 * sin(dynamics * 2.4 + Double(i) * 0.75))
                let bar = CGRect(x: x, y: -radius * 0.56, width: stride * 0.65, height: tall)
                card(ctx, bar, radius: stride * 0.27, fill: look.tint.color(i.isMultiple(of: 3) ? 0.67 : 0.27), stroke: nil)
            }
        case 2:
            for i in 0..<6 {
                let alpha = CGFloat(0.22 + Double(i) * 0.10)
                ctx.setStrokeColor(look.tint.color(alpha))
                ctx.setLineWidth(i.isMultiple(of: 2) ? 4 : 2)
                ctx.saveGState()
                ctx.rotate(by: CGFloat(dynamics * (0.36 + Double(i) * 0.22 + Double(sceneIndex) * 0.006)))
                let r = radius * CGFloat(0.42 + Double(i) * 0.105)
                ctx.addArc(center: .zero, radius: r, startAngle: .pi * 0.13, endAngle: .pi * 1.53, clockwise: false)
                ctx.strokePath()
                ctx.restoreGState()
            }
        default:
            for level in 0..<4 {
                let r = radius * CGFloat(0.38 + Double(level) * 0.20)
                ctx.saveGState()
                ctx.rotate(by: CGFloat(dynamics * (level.isMultiple(of: 2) ? 0.36 : -0.19) + Double(level) * 0.6))
                ctx.setStrokeColor(look.tint.color(CGFloat(0.76 - Double(level) * 0.14)))
                ctx.setLineWidth(3)
                ctx.move(to: CGPoint(x: 0, y: r)); ctx.addLine(to: CGPoint(x: r, y: 0))
                ctx.addLine(to: CGPoint(x: 0, y: -r)); ctx.addLine(to: CGPoint(x: -r, y: 0)); ctx.closePath()
                ctx.strokePath()
                ctx.restoreGState()
            }
        }
        ctx.setFillColor(look.tint.color(0.92))
        for i in 0..<8 {
            let phase = dynamics * 0.79 + Double(i) * (.pi * 2 / 8)
            let r = radius * CGFloat(0.92 + 0.15 * sin(dynamics * 0.88 + Double(i)))
            let d = CGFloat(4 + i % 4 * 2)
            ctx.fillEllipse(in: CGRect(x: CGFloat(cos(phase)) * r, y: CGFloat(sin(phase)) * r,
                                        width: d, height: d))
        }
        ctx.restoreGState()
    }

    private func card(_ ctx: CGContext, _ rect: CGRect, radius: CGFloat, fill: CGColor, stroke: CGColor?) {
        let p = CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil)
        ctx.addPath(p); ctx.setFillColor(fill); ctx.fillPath()
        if let stroke { ctx.addPath(p); ctx.setStrokeColor(stroke); ctx.setLineWidth(1.5); ctx.strokePath() }
    }

    private func clipped(_ value: String, max: Int) -> String {
        value.count > max ? String(value.prefix(max - 1)) + "…" : value
    }
    private func ease(_ x: Double) -> Double {
        let v = min(max(x, 0), 1); return v * v * (3 - 2 * v)
    }
}
