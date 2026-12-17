import XCTest

final class StudioSmokeUITests: XCTestCase {
    func testLaunchShowsNativeChatComposer() {
        let app = XCUIApplication()
        app.launchArguments += ["-Watad.language", "en"]
        app.launch()
        let composer = app.descendants(matching: .any).matching(identifier: "watad-idea").firstMatch
        XCTAssertTrue(composer.waitForExistence(timeout: 8))
        XCTAssertTrue(app.buttons["watad-submit"].exists)
        composer.tap()
        composer.typeText("Coffee in Baghdad")
        XCTAssertTrue(app.buttons["watad-submit"].isEnabled)
    }
    func testOfflineArabicBriefProducesMP4Controls() {
        let app = XCUIApplication()
        app.launchArguments += ["-Watad.language", "ar", "-Watad.manualOrigin", ""]
        app.launch()
        let composer = app.descendants(matching: .any).matching(identifier: "watad-idea").firstMatch
        XCTAssertTrue(composer.waitForExistence(timeout: 12))
        composer.tap()
        // The Arabic sample avoids relying on the Simulator's keyboard locale.
        let sample = app.buttons["watad-sample-idea"]
        if sample.exists {
            sample.tap()
        } else {
            composer.typeText("An ad for a bicycle repair shop")
        }
        let submit = app.buttons["watad-submit"]
        XCTAssertTrue(submit.isEnabled)
        submit.tap()
        let problem = app.alerts.firstMatch
        XCTAssertTrue(problem.waitForExistence(timeout: 10), "The professional path did not fail closed without a server.")
        XCTAssertTrue(problem.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "ما تم إنتاج فيديو")).firstMatch.exists)
        let result = app.descendants(matching: .any).matching(identifier: "watad-video-preview").firstMatch
        XCTAssertFalse(result.exists, "The app silently rendered an offline export.")
        problem.buttons.firstMatch.tap()
        let demo = app.buttons["watad-run-demo"]
        XCTAssertTrue(demo.isEnabled)
        demo.tap()
        XCTAssertTrue(result.waitForExistence(timeout: 190), "Explicit offline demo did not become playable.")
        XCTAssertTrue(app.staticTexts["watad-demo-badge"].exists, "The offline preview must be labeled demo.")
        let save = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "MP4")).firstMatch
        XCTAssertTrue(save.exists)
    }

}
