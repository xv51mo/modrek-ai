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
}
