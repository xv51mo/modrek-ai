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
        // The UI automation keyboard can inject ASCII on any Simulator locale;
        // the mixed product name still exercises the Arabic offline template via the sample.
        let sample = app.buttons["watad-sample-idea"]
        if sample.exists {
            sample.tap()
        } else {
            composer.typeText("Samsung Galaxy S26 Ultra")
        }
        let submit = app.buttons["watad-submit"]
        XCTAssertTrue(submit.isEnabled)
        submit.tap()
        let result = app.descendants(matching: .any).matching(identifier: "watad-video-preview").firstMatch
        XCTAssertTrue(result.waitForExistence(timeout: 190), "On-device media did not become playable.")
        let save = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "MP4")).firstMatch
        XCTAssertTrue(save.exists)
    }

}
