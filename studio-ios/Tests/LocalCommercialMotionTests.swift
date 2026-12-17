import XCTest
@testable import WatadStudio

final class LocalCommercialMotionTests: XCTestCase {
    func testDistinctShotGrammarAndParallax() {
        let shots = (0..<3).map { LocalCommercialMotion(index: $0, elapsed: 0.55, duration: 2.5, speed: 1) }
        XCTAssertEqual(shots.map(\.shot), [.detail, .material, .hero])
        XCTAssertEqual(Set(shots.map(\.cameraScale)).count, 3)
        XCTAssertTrue(shots.allSatisfy { abs($0.foregroundPan) > abs($0.backgroundPan) })
        XCTAssertLessThan(shots[0].camera, shots[1].camera)
    }

    func testPinnedTimingAndShortShotBounds() {
        let first = LocalCommercialMotion(index: 1, elapsed: 0, duration: 4, speed: 1)
        let later = LocalCommercialMotion(index: 1, elapsed: 1.2, duration: 4, speed: 1)
        XCTAssertEqual(first.lightSweep, 0)
        XCTAssertEqual(later.lightSweep, 1)
        XCTAssertEqual(first.lightFeather, 160.0 / 1920.0)
        XCTAssertEqual(first.titleOpacity, 0)
        XCTAssertEqual(later.titleOpacity, 1)
        XCTAssertGreaterThan(first.cutLight, later.cutLight)
        XCTAssertEqual(first.titleLift(elapsed: 0), 40.0 / 1920.0)
        XCTAssertEqual(later.titleLift(elapsed: 0.66), 0)
        let tiny = LocalCommercialMotion(index: -1, elapsed: .nan, duration: 0, speed: .infinity)
        XCTAssertEqual(tiny.shot, .detail)
        XCTAssertTrue(tiny.cameraScale.isFinite)
    }
}
