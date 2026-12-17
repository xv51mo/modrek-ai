#if DEBUG && canImport(UIKit) && canImport(AVFoundation)
import AVFoundation
import XCTest
@testable import WatadStudio

final class LocalStudioRendererTests: XCTestCase {
    @MainActor
    func testWritesRealMP4InBothRatiosWithoutSpeechInstall() async throws {
        let plans: [(StudioLanguage, StudioFormat, CGSize, String)] = [
            (.ar, .vertical, CGSize(width: 720, height: 1280), "وتد يصنع فيديو من فكرة بسيطة"),
            (.en, .landscape, CGSize(width: 1280, height: 720), "Watad makes a video from one idea")
        ]
        for (language, format, expected, words) in plans {
            let plan = LocalFilmPlan(title: words, language: language, energy: .highEnergy,
                                     scenes: [
                                         LocalFilmScene(title: words, narration: words, motif: "spark"),
                                         LocalFilmScene(title: words, narration: words, motif: "wave")
                                     ])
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
        }
    }
}
#endif
