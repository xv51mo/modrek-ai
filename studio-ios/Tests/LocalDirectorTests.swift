#if canImport(UIKit)
import XCTest
@testable import WatadStudio

final class LocalDirectorTests: XCTestCase {
    func testArabicBriefUsesItsOwnSubjectAndNoProductClaims() {
        let plan = LocalStudioDirector.offlineTemplates(idea: "إعلان عن بلور بيتنا", language: .ar, previous: nil)
        XCTAssertEqual(plan.scenes.count, 3)
        XCTAssertEqual(plan.title, "بلور بيتنا")
        XCTAssertFalse(plan.usedDeviceAI)
        XCTAssertTrue(plan.scenes.allSatisfy { $0.motif == "crystal" })
        XCTAssertTrue(plan.scenes.last?.narration.contains("تصوّر بصري تجريبي") == true)
        XCTAssertFalse(plan.scenes.map(\.narration).joined().contains("سامسونج"))
    }

    func testEnglishUnrelatedBriefAndPacingRevisionPreserveWords() throws {
        let plan = LocalStudioDirector.offlineTemplates(idea: "Make an ad for paper folding classes", language: .en, previous: nil)
        XCTAssertEqual(plan.scenes.count, 3)
        XCTAssertEqual(plan.title, "paper folding classes")
        XCTAssertTrue(plan.scenes.allSatisfy { $0.motif == "folded" })
        XCTAssertFalse(plan.usedDeviceAI)
        let revised = try XCTUnwrap(LocalStudioDirector.revision("make it faster", previous: plan))
        XCTAssertEqual(revised.scenes, plan.scenes)
        XCTAssertGreaterThan(revised.speed, 1)
        XCTAssertEqual(LocalStudioDirector.chosenFormat("حوّله أفقي", current: .vertical), .landscape)
        XCTAssertNil(LocalStudioDirector.revision("Write about data", previous: plan))
    }

    func testUnknownBriefKeepsItsNameWithoutUnsafeInventedClaims() {
        let plan = LocalStudioDirector.offlineTemplates(idea: "Project Oscillora", language: .en, previous: nil)
        XCTAssertEqual(plan.title, "Project Oscillora")
        XCTAssertEqual(Set(plan.scenes.map(\.narration)).count, 3)
        XCTAssertFalse(plan.scenes.map(\.narration).joined().contains("guaranteed"))
    }
}
#endif
