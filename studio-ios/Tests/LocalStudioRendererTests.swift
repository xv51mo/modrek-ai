#if DEBUG && canImport(UIKit) && canImport(AVFoundation)
import AVFoundation
import CoreGraphics
import XCTest
@testable import WatadStudio

final class LocalStudioRendererTests: XCTestCase {
    @MainActor
    func testWritesRealMP4InBothRatiosWithoutSpeechInstall() async throws {
        let plans: [(StudioLanguage, StudioFormat, CGSize, String, [String])] = [
            (.ar, .vertical, CGSize(width: 720, height: 1280), "معرض هندسي بخطوط وطبقات", ["folded","crystal","ribbon"]),
            (.en, .landscape, CGSize(width: 1280, height: 720), "Ceramics made for everyday rituals", ["vessel","vessel","vessel"])
        ]
        for (language, format, expected, words, motifs) in plans {
            let titles = language == .ar ? ["من خط واحد", "تفاصيل السطح", "يظهر الشكل"] : ["A simple shape", "Study the glaze", "Set the table"]
            let plan = LocalFilmPlan(title: words, language: language, energy: .highEnergy,
                                     scenes: zip(titles, motifs).map { entry in
                                         LocalFilmScene(title: entry.0, narration: words, motif: entry.1)
                                     })
            let result = try await LocalStudioRenderer.renderFixture(plan: plan, format: format) { _, _ in }
            defer { try? FileManager.default.removeItem(at: result) }
            XCTAssertEqual(result.pathExtension, "mp4")
            let asset = AVURLAsset(url: result)
            let videoTracks = try await asset.loadTracks(withMediaType: .video)
            let audioTracks = try await asset.loadTracks(withMediaType: .audio)
            let video = try XCTUnwrap(videoTracks.first)
            XCTAssertFalse(audioTracks.isEmpty)
            let size = try await video.load(.naturalSize)
            let rate = try await video.load(.nominalFrameRate)
            XCTAssertEqual(size, expected)
            XCTAssertEqual(rate, 30, accuracy: 0.5)
            // Analyze actual decoded encoded frames, not the input layer descriptors.
            // Measure near each scene's middle, avoiding expected flash at the cut.
            let seconds = try await asset.load(.duration).seconds
            let generator = AVAssetImageGenerator(asset: asset)
            generator.requestedTimeToleranceBefore = .zero
            generator.requestedTimeToleranceAfter = .zero
            var observations: [[UInt8]] = []
            for offset in [0.12, 0.27, 0.50, 0.83] {
                let time = CMTime(seconds: seconds * offset, preferredTimescale: 30)
                let decoded = try await generator.image(at: time).image
                observations.append(try pixels(decoded))
            }
            XCTAssertGreaterThan(distance(observations[0], observations[1]), 1.0, "Within-shot motion vanished")
            XCTAssertGreaterThan(distance(observations[1], observations[2]), 21.0, "Middle shot reads like the first")
            XCTAssertGreaterThan(distance(observations[2], observations[3]), 21.0, "Middle shot reads like the hero")
            for observation in observations {
                XCTAssertGreaterThan(observation.max() ?? 0, 140, "Decoded image is blank/dark")
            }
        }
    }

    private func pixels(_ image: CGImage) throws -> [UInt8] {
        let n = 24
        var rgba = [UInt8](repeating: 0, count: n*n*4)
        try rgba.withUnsafeMutableBytes { (bytes: UnsafeMutableRawBufferPointer) in
            let context = try XCTUnwrap(CGContext(data: bytes.baseAddress, width: n, height: n,
                bitsPerComponent: 8, bytesPerRow: n*4, space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
            context.interpolationQuality = .high
            context.draw(image, in: CGRect(x: 0, y: 0, width: n, height: n))
        }
        var output: [UInt8] = []
        output.reserveCapacity(n * n)
        for position in stride(from: 0, to: rgba.count, by: 4) {
            let red: Int = Int(rgba[position])
            let green: Int = Int(rgba[position + 1])
            let blue: Int = Int(rgba[position + 2])
            let weightedRed: Int = 54 * red
            let weightedGreen: Int = 183 * green
            let weightedBlue: Int = 19 * blue
            let luma: Int = (weightedRed + weightedGreen + weightedBlue) / 256
            output.append(UInt8(luma))
        }
        return output
    }

    private func distance(_ lhs: [UInt8], _ rhs: [UInt8]) -> Double {
        precondition(lhs.count == rhs.count && !lhs.isEmpty)
        var total: Int = 0
        for index in lhs.indices {
            let first: Int = Int(lhs[index])
            let second: Int = Int(rhs[index])
            total += abs(first - second)
        }
        return Double(total) / Double(lhs.count)
    }

}
#endif
