import AudioToolbox
import AVFoundation
import CoreGraphics
import CoreMedia
import Foundation

enum ProfessionalMedia {
    static func validate(_ file: URL, format: StudioFormat) async throws {
        let asset = AVURLAsset(url: file)
        let video = try await asset.loadTracks(withMediaType: .video)
        let audio = try await asset.loadTracks(withMediaType: .audio)
        guard try await asset.load(.isPlayable), video.count == 1, let picture = video.first
        else { throw StudioFailure.invalidAsset }
        let duration = try await picture.load(.timeRange).duration.seconds
        let size = try await picture.load(.naturalSize)
        let transform = try await picture.load(.preferredTransform)
        let rect = CGRect(origin: .zero, size: size).applying(transform)
        let ratio = Double(rect.width / rect.height)
        guard duration.isFinite, (0.45...240).contains(duration), ratio.isFinite,
              abs(ratio - format.aspectRatio) / format.aspectRatio < 0.02
        else { throw StudioFailure.invalidAsset }
        guard audio.count == 1, let speechMix = audio.first else { throw StudioFailure.invalidNarration }
        let audioDuration = try await speechMix.load(.timeRange).duration.seconds
        guard audioDuration.isFinite, abs(audioDuration - duration) < 0.5 else { throw StudioFailure.invalidNarration }
        do {
            try await verifyDecodedSignal(asset: asset, track: speechMix)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw StudioFailure.invalidNarration
        }
    }

    // Nonisolated async: PCM reads do not block the SwiftUI main actor. No extra
    // transport request, audio file, provider secret or raw sample is persisted.
    static func verifyDecodedSignal(asset: AVAsset, track: AVAssetTrack) async throws {
        let input = try AVAssetReader(asset: asset)
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
            AVFormatIDKey: kAudioFormatLinearPCM,
            AVLinearPCMBitDepthKey: 16,
            AVLinearPCMIsFloatKey: false,
            AVLinearPCMIsBigEndianKey: false,
            AVLinearPCMIsNonInterleaved: false,
        ])
        guard input.canAdd(output) else { throw StudioFailure.invalidNarration }
        output.alwaysCopiesSampleData = false
        input.add(output)
        guard input.startReading() else { throw StudioFailure.invalidNarration }
        defer { if input.status == .reading { input.cancelReading() } }

        var detector: StudioAudioSignal?
        while let buffer = output.copyNextSampleBuffer() {
            try Task.checkCancellation()
            guard let bytes = CMSampleBufferGetDataBuffer(buffer) else { throw StudioFailure.invalidNarration }
            if detector == nil {
                guard let format = CMSampleBufferGetFormatDescription(buffer),
                      let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(format),
                      (8_000...96_000).contains(asbd.pointee.mSampleRate),
                      (1...2).contains(asbd.pointee.mChannelsPerFrame),
                      asbd.pointee.mBitsPerChannel == 16
                else { throw StudioFailure.invalidNarration }
                detector = StudioAudioSignal(samplesPerSecond: Int(asbd.pointee.mSampleRate)
                                             * Int(asbd.pointee.mChannelsPerFrame))
            }
            let count = CMBlockBufferGetDataLength(bytes)
            guard count > 0, count <= 512 * 1024, count.isMultiple(of: 2)
            else { throw StudioFailure.invalidNarration }
            var pcm = Data(count: count)
            let copied = pcm.withUnsafeMutableBytes { (mutable: UnsafeMutableRawBufferPointer) -> OSStatus in
                guard let destination = mutable.baseAddress else { return -1 }
                return CMBlockBufferCopyDataBytes(bytes, atOffset: 0, dataLength: count, destination: destination)
            }
            guard copied == 0 else { throw StudioFailure.invalidNarration }
            detector?.consume(pcm16LE: pcm)
        }
        try Task.checkCancellation()
        guard input.status == .completed, detector?.hasUsableSignal == true
        else { throw StudioFailure.invalidNarration }
    }
}
