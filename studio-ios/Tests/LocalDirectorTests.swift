import XCTest
@testable import WatadStudio

final class LocalDirectorTests: XCTestCase {
    func testArabicPhoneAdvertisementDoesNotInventSpecs() {
        let plan = LocalStudioDirector.offlineTemplates(idea: "إعلان لسامسونج s26 الترا", language:.ar, previous:nil)
        XCTAssertEqual(plan.scenes.count,3)
        XCTAssertTrue(plan.scenes.allSatisfy { $0.motif == "phone" })
        XCTAssertTrue(plan.scenes[0].narration.contains("سامسونج"))
        XCTAssertTrue(plan.scenes[2].title.contains("غير رسمي"))
        XCTAssertFalse(plan.scenes.map(\.narration).joined().contains("ميغابكسل"))
    }

    func testOfflineAspectAndPacingRevisionPreserveWords() throws {
        let plan = LocalStudioDirector.offlineTemplates(idea:"Coffee in Baghdad",language:.en,previous:nil)
        let revised = try XCTUnwrap(LocalStudioDirector.revision("make it faster", previous:plan))
        XCTAssertEqual(revised.scenes,plan.scenes)
        XCTAssertGreaterThan(revised.speed,1)
        XCTAssertEqual(LocalStudioDirector.chosenFormat("حوّله أفقي",current:.vertical),.landscape)
        XCTAssertNil(LocalStudioDirector.revision("Write about data",previous:plan))
    }
}
