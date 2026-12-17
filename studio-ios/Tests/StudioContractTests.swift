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
    func testProfessionalCapabilitiesFailClosedByModeAndLanguage() throws {
        func session(_ mode: String, _ capabilities: String) throws -> ServiceSession {
            let payload = """
            {"mode":"\(mode)","authenticated":true,"authRequired":true\(capabilities)}
            """
            return try JSONDecoder().decode(ServiceSession.self, from: Data(payload.utf8))
        }
        XCTAssertFalse(try session("local", "").allowsProfessionalNarration(in: .ar))
        XCTAssertFalse(try session("demo", #","professionalNarrationLocales":["ar"]"#).allowsProfessionalNarration(in: .ar))
        XCTAssertTrue(try session("local", #","professionalNarrationLocales":["ar"]"#).allowsProfessionalNarration(in: .ar))
        XCTAssertFalse(try session("local", #","professionalNarrationLocales":["ar"]"#).allowsProfessionalNarration(in: .en))
    }

    func testProfessionalAssetNeedsNeuralAndCreativeProofForTheExactJob() throws {
        let id = "59a25d72-9484-4565-b18d-02ac25e713ae"
        let exact = "/api/jobs/\(id)/video"
        let neural = #","narration":{"kind":"neural","locale":"ar","provider":"voxcpm2-stock-ar-v1"}"#
        let creative = #","creative":{"kind":"ai","visuals":"generated"}"#
        func result(_ fields: String, mode: String = "local", path: String? = nil) throws -> StudioJob {
            let payload = """
            {"id":"\(id)","status":"ready","stage":"ready","progress":100,"format":"vertical","idea":"اعلان","mode":"\(mode)","videoUrl":"\(path ?? exact)"\(fields)}
            """
            return try JSONDecoder().decode(StudioJob.self, from: Data(payload.utf8))
        }
        XCTAssertEqual(try result(neural + creative).professionalAsset(expectedLocale: .ar), exact)
        XCTAssertThrowsError(try result(creative).professionalAsset(expectedLocale: .ar))
        XCTAssertThrowsError(try result(neural).professionalAsset(expectedLocale: .ar))
        XCTAssertThrowsError(try result(neural + creative, mode: "demo").professionalAsset(expectedLocale: .ar))
        XCTAssertThrowsError(try result(neural + creative).professionalAsset(expectedLocale: .en))
        XCTAssertThrowsError(try result(neural + creative, path: exact + "?redirect=external").professionalAsset(expectedLocale: .ar))
        XCTAssertThrowsError(try result(neural + creative, path: "/api/jobs/other/video").professionalAsset(expectedLocale: .ar))
        XCTAssertThrowsError(try result(neural + creative.replacingOccurrences(of: "generated", with: "template")).professionalAsset(expectedLocale: nil))
        XCTAssertThrowsError(try result(neural.replacingOccurrences(of: "voxcpm2-stock-ar-v1", with: "untrusted/provider") + creative).professionalAsset(expectedLocale: nil))
    }

    func testProfessionalSubmitSetsStrictVoiceWithoutProviderSecrets() throws {
        let entry = SubmitIdea(idea: "An ad for a bookshop", format: .vertical, parentId: nil, locale: .en,
                               requireNeuralNarration: true)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(entry)) as? [String: Any])
        XCTAssertEqual(Set(json.keys), ["idea", "format", "locale", "requireNeuralNarration"])
        XCTAssertEqual(json["requireNeuralNarration"] as? Bool, true)
    }

    func testSignalGateRejectsSilenceConstantAndTransientBlips() {
        func data(_ samples: [Int16]) -> Data {
            var pcm = Data(capacity: samples.count * 2)
            for sample in samples {
                let value = UInt16(bitPattern: sample)
                pcm.append(UInt8(truncatingIfNeeded: value))
                pcm.append(UInt8(truncatingIfNeeded: value >> 8))
            }
            return pcm
        }
        var guardSilence = StudioAudioSignal(samplesPerSecond: 16_000)
        guardSilence.consume(pcm16LE: data(Array(repeating: 0, count: 16_000)))
        XCTAssertFalse(guardSilence.hasUsableSignal)

        var guardDC = StudioAudioSignal(samplesPerSecond: 16_000)
        guardDC.consume(pcm16LE: data(Array(repeating: 4_000, count: 16_000)))
        XCTAssertFalse(guardDC.hasUsableSignal)

        let controlled: [Int16] = (0..<16_000).map { sample in
            Int16(sin(Double(sample) * 2 * Double.pi * 250 / 16_000) * 2_000)
        }
        var guardTransient = StudioAudioSignal(samplesPerSecond: 16_000)
        guardTransient.consume(pcm16LE: data(Array(controlled.prefix(300))))
        XCTAssertFalse(guardTransient.hasUsableSignal)

        var guardPresent = StudioAudioSignal(samplesPerSecond: 16_000)
        let pcm = data(controlled)
        for offset in stride(from: 0, to: pcm.count, by: 1_024) {
            guardPresent.consume(pcm16LE: pcm.subdata(in: offset..<min(pcm.count, offset + 1_024)))
        }
        XCTAssertTrue(guardPresent.hasUsableSignal)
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
