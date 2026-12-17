import XCTest
@testable import WatadStudio
final class StudioContractTests: XCTestCase {
    func testBackendReadyFixtureAndAspectRatio() throws {
        let source = """
        {"id":"abc","status":"ready","stage":"ready","progress":100,"format":"vertical","idea":"فكرة","mode":"demo","videoUrl":"/api/jobs/abc/video"}
        """
        let job = try JSONDecoder().decode(StudioJob.self, from: Data(source.utf8))
        XCTAssertEqual(job.stage.label(.ar), "الفيديو جاهز")
        XCTAssertEqual(job.fraction, 1)
        XCTAssertEqual(job.videoUrl, "/api/jobs/abc/video")
        XCTAssertEqual(job.format.aspectRatio, 9.0 / 16.0, accuracy: 0.01)
    }
    func testRevisionEncodesOnlyContractKeys() throws {
        let body = SubmitIdea(idea: "make it faster", format: .landscape, parentId: "abc", locale: .en)
        let data = try JSONEncoder().encode(body)
        let values = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: String])
        XCTAssertEqual(values, ["idea":"make it faster", "format":"landscape", "parentId":"abc", "locale":"en"])
    }
    func testOnlyApprovedLiveSubmissionSendsConsent() throws {
        let body = SubmitIdea(idea: "test", format: .vertical, parentId: nil, locale: .en, providerConsent: true)
        let values = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(body)) as? [String: Any])
        XCTAssertEqual(values["providerConsent"] as? Bool, true)
        XCTAssertNil(values["parentId"])
    }
    func testInitialIdeaDeterminesNarrationLanguage() {
        XCTAssertEqual(StudioLanguage.languageOfIdea("فيديو عن توفير الوقت", fallback: .en), .ar)
        XCTAssertEqual(StudioLanguage.languageOfIdea("A story about coffee", fallback: .ar), .en)
        XCTAssertEqual(StudioLanguage.languageOfIdea("9:16", fallback: .ar), .ar)
    }
    func testInputLimitsMatchJSONAPI() {
        XCTAssertTrue(SubmitIdea.isValid(String(repeating: "ع", count: 240)))
        XCTAssertFalse(SubmitIdea.isValid(String(repeating: "ع", count: 241)))
        XCTAssertFalse(SubmitIdea.isValid("line\u{7}break"))
    }
    func testAppleSessionAndEntitlementClaimMatchServer() throws {
        let identifier = "e7b0ebb4-1fb7-4bf7-8001-4b4556de402f"
        let source = """
        {"accessToken":"fake-for-contract-test","appAccountToken":"\(identifier)"}
        """
        let session = try JSONDecoder().decode(StudioSession.self, from: Data(source.utf8))
        XCTAssertEqual(session.appAccountToken, UUID(uuidString: identifier))
        let data = try JSONEncoder().encode(EntitlementClaim(signedTransaction: "placeholder.for.test"))
        let values = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: String])
        XCTAssertEqual(values, ["signedTransaction": "placeholder.for.test"])
    }
    func testSandboxAndExpiredProofDoNotUnlockCloud() {
        let now = Date(timeIntervalSince1970: 1_000)
        XCTAssertEqual(EntitlementResponse(active: true, expiresAt: 1_100_000, cloudAccess: false).grant(now: now), .sandbox)
        XCTAssertEqual(EntitlementResponse(active: true, expiresAt: 1_100_000, cloudAccess: true).grant(now: now), .cloud)
        XCTAssertEqual(EntitlementResponse(active: true, expiresAt: 990_000, cloudAccess: true).grant(now: now), .unconfirmed)
        XCTAssertEqual(EntitlementResponse(active: true, expiresAt: 1_100_000, cloudAccess: nil).grant(now: now), .unconfirmed)
    }
    func testAssetRequiresSameSecureOrigin() throws {
        let endpoint = try XCTUnwrap(StudioEndpoint(configuration: "https://studio.example:8443/private"))
        XCTAssertEqual(try endpoint.asset("/api/jobs/abc/video").absoluteString, "https://studio.example:8443/api/jobs/abc/video")
        XCTAssertThrowsError(try endpoint.asset("//other.example/video.mp4"))
        XCTAssertThrowsError(try endpoint.asset("https://studio.example/video.mp4"))
        XCTAssertThrowsError(try endpoint.asset("http://studio.example:8443/video.mp4"))
        XCTAssertThrowsError(try endpoint.asset("https://user@studio.example:8443/video.mp4"))
        XCTAssertNil(StudioEndpoint(configuration: "http://localhost:3000"))
        XCTAssertNotNil(StudioEndpoint(configuration: "http://localhost:3000", allowLocalHTTP: true))
    }
}
