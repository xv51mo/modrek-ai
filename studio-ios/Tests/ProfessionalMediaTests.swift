#if canImport(UIKit)
import AVFoundation
import XCTest
@testable import WatadStudio

final class ProfessionalMediaTests: XCTestCase {
    func testControlledPCMTracksDecodeAndRejectSilence() async throws {
        for audible in [true, false] {
            let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathExtension("wav")
            defer { try? FileManager.default.removeItem(at: url) }
            let format = try XCTUnwrap(AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1))
            do {
                let file = try AVAudioFile(forWriting: url, settings: format.settings)
                let frameCount: AVAudioFrameCount = 24_000
                let buffer = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frameCount))
                buffer.frameLength = frameCount
                let channel = try XCTUnwrap(buffer.floatChannelData)[0]
                for i in 0..<Int(frameCount) {
                    channel[i] = audible ? Float(sin(2 * Double.pi * 250 * Double(i) / 24_000)) * 0.15 : 0
                }
                try file.write(from: buffer)
            }
            let asset = AVURLAsset(url: url)
            let tracks = try await asset.loadTracks(withMediaType: .audio)
            let track = try XCTUnwrap(tracks.first)
            if audible {
                try await ProfessionalMedia.verifyDecodedSignal(asset: asset, track: track)
            } else {
                do {
                    try await ProfessionalMedia.verifyDecodedSignal(asset: asset, track: track)
                    XCTFail("A decodable but silent track passed the professional audio gate.")
                } catch let failure as StudioFailure {
                    guard case .invalidNarration = failure else {
                        return XCTFail("Expected invalid narration, got \\(failure).")
                    }
                }
            }
        }
    }
}
#endif
