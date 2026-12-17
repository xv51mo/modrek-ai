import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

enum StudioLanguage: String, Codable, CaseIterable, Hashable {
    case ar, en
    static var system: Self {
        Locale.preferredLanguages.first?.lowercased().hasPrefix("ar") == true ? .ar : .en
    }
    func text(_ ar: String, _ en: String) -> String { self == .ar ? ar : en }

    static func languageOfIdea(_ idea: String, fallback: Self) -> Self {
        var arabic = 0
        var latin = 0
        for scalar in idea.unicodeScalars where CharacterSet.letters.contains(scalar) {
            switch scalar.value {
            case 0x0600...0x06FF, 0x0750...0x077F, 0x08A0...0x08FF, 0xFB50...0xFDFF, 0xFE70...0xFEFF: arabic += 1
            case 0x0041...0x005A, 0x0061...0x007A, 0x00C0...0x024F: latin += 1
            default: break
            }
        }
        if arabic > latin { return .ar }
        if latin > arabic { return .en }
        return fallback
    }
}

enum StudioFormat: String, Codable, CaseIterable, Hashable {
    case vertical, landscape
    var ratioLabel: String { self == .vertical ? "9:16" : "16:9" }
    var aspectRatio: Double { self == .vertical ? 9.0 / 16.0 : 16.0 / 9.0 }
}

enum StudioJobStatus: String, Codable { case queued, running, ready, failed }

enum StudioStage: String, Codable, CaseIterable, Hashable {
    case queued, script, scenes, motion, audio, captions, render, ready, failed
    func label(_ language: StudioLanguage) -> String {
        switch self {
        case .queued: return language.text("بانتظار بدء الإنتاج", "Waiting to start")
        case .script: return language.text("كتابة السكربت", "Writing the script")
        case .scenes: return language.text("تصميم المشاهد", "Designing scenes")
        case .motion: return language.text("تحريك المشاهد وإضافة الانتقالات", "Animating scenes and transitions")
        case .audio: return language.text("إنتاج التعليق والمؤثرات", "Producing voice and sound")
        case .captions: return language.text("مزامنة الكلمات مع الصوت", "Syncing captions to audio")
        case .render: return language.text("إخراج الفيديو", "Rendering the video")
        case .ready: return language.text("الفيديو جاهز", "Your video is ready")
        case .failed: return language.text("توقّف الإنتاج", "Production stopped")
        }
    }
}

struct StudioJob: Codable, Identifiable, Equatable {
    let id: String
    let status: StudioJobStatus
    let stage: StudioStage
    let progress: Double
    let format: StudioFormat
    let idea: String
    let mode: Mode
    let videoUrl: String?
    let error: String?
    var narration: NarrationProof? = nil
    var creative: CreativeProof? = nil

    func professionalAsset(expectedLocale: StudioLanguage?) throws -> String {
        guard status == .ready, stage == .ready, mode != .demo,
              let narration, narration.kind == "neural", narration.validProvider,
              let creative, creative.kind == "ai", creative.visuals == "generated",
              expectedLocale == nil || expectedLocale == narration.locale
        else { throw StudioFailure.professionalProof }
        // Only fetch this job's immutable media route on the authenticated origin.
        guard UUID(uuidString: id)?.uuidString.lowercased() == id,
              let videoUrl, videoUrl == "/api/jobs/\(id)/video" else { throw StudioFailure.invalidAsset }
        return videoUrl
    }

    enum Mode: String, Codable { case demo, local, live }
    var fraction: Double { progress.isFinite ? min(1, max(0, progress / 100)) : 0 }
}

struct NarrationProof: Codable, Equatable {
    let kind: String
    let locale: StudioLanguage
    let provider: String

    var validProvider: Bool {
        guard (1...76).contains(provider.utf8.count), let first = provider.utf8.first,
              Self.isLetterOrDigit(first) else { return false }
        return provider.utf8.allSatisfy { Self.isLetterOrDigit($0) || [45, 46, 95].contains($0) }
    }

    private static func isLetterOrDigit(_ value: UInt8) -> Bool {
        (48...57).contains(value) || (97...122).contains(value)
    }
}

struct CreativeProof: Codable, Equatable {
    let kind: String
    let visuals: String
}

struct SubmitIdea: Encodable {
    static let maxScalars = 240
    static func isValid(_ idea: String) -> Bool {
        !idea.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && idea.unicodeScalars.count <= maxScalars
            && !idea.unicodeScalars.contains { scalar in
                (0...8).contains(scalar.value) || (11...31).contains(scalar.value) || scalar.value == 127
            }
    }
    let idea: String
    let format: StudioFormat
    let parentId: String?
    let locale: StudioLanguage
    var providerConsent: Bool? = nil
    var requireNeuralNarration: Bool? = nil
}

struct ServiceSession: Decodable {
    let mode: StudioJob.Mode
    let authRequired: Bool
    let authenticated: Bool
    var professionalNarrationLocales: [String]? = nil

    func allowsProfessionalNarration(in locale: StudioLanguage) -> Bool {
        mode != .demo && professionalNarrationLocales?.contains(locale.rawValue) == true
    }
}

struct AppleExchange: Encodable {
    let identityToken: String
    let authorizationCode: String
    let nonce: String
}
struct StudioSession: Codable {
    let accessToken: String
    let displayName: String?
    var appAccountToken: UUID? = nil
}

struct EntitlementClaim: Encodable {
    let signedTransaction: String
}

struct EntitlementResponse: Decodable {
    let active: Bool
    let expiresAt: Double
    let cloudAccess: Bool?

    func grant(now: Date = Date()) -> SubscriptionGrant {
        guard active, expiresAt.isFinite, expiresAt > now.timeIntervalSince1970 * 1000 else { return .unconfirmed }
        if cloudAccess == true { return .cloud }
        if cloudAccess == false { return .sandbox }
        return .unconfirmed
    }
}

enum SubscriptionGrant: Equatable { case cloud, sandbox, unconfirmed }

enum StudioFailure: LocalizedError {
    case configuration, invalidResponse, invalidAsset, tookTooLong, photosDenied, appleCredential, sessionStorage, localRender
    case professionalUnavailable, professionalLanguageUnavailable, professionalProof, invalidNarration
    case http(Int, String?)
    func message(_ language: StudioLanguage) -> String {
        switch self {
        case .localRender: return language.text("ما اكتمل إخراج الفيديو على الجهاز. تأكد من مساحة التخزين وحاول مجدداً.", "On-device export did not finish. Check available storage and try again.")
        case .professionalUnavailable: return language.text(
            "الإنتاج الاحترافي يحتاج خادم وتد مهيّأ بمحرك ذكاء وصوت عصبي. ما تم إنتاج فيديو أو استخدام صوت بديل.",
            "Professional production needs a configured Watad server with verified AI and neural narration. No video or substitute voice was produced.")
        case .professionalLanguageUnavailable: return language.text(
            "الخادم ما يوفّر حالياً إنتاج احترافي موثّق لهاللغة. فكرتك بعدها موجودة؛ ما أرسلناها للإنتاج وما بدّلنا الصوت.",
            "The server doesn’t currently offer verified professional production in this language. Your idea is still here; it wasn’t submitted or switched to another voice.")
        case .professionalProof: return language.text(
            "ما تأكدنا أن الفيديو بيه إخراج بالذكاء الاصطناعي وتصميم فعلي وتعليق عصبي. ما نشرنا الملف.",
            "We couldn’t verify AI direction, real artwork, and neural narration. The file wasn’t released.")
        case .invalidNarration: return language.text(
            "الصوت في ملف الفيديو تالف أو غير مسموع. ما عرضنا الملف وما استبدلنا صوته.",
            "The exported audio is damaged or inaudible. The file wasn’t released and no voice was substituted.")
        case .configuration: return language.text("رابط خادم وتد غير مُهيّأ في هذا الإصدار.", "This build has no valid Watad server configured.")
        case .invalidResponse: return language.text("استجابة الخادم غير مكتملة. جرّب مجدداً.", "The server response was incomplete. Try again.")
        case .invalidAsset: return language.text("ملف الفيديو غير متاح أو الرابط غير آمن.", "The video is unavailable or its link is not safe.")
        case .tookTooLong: return language.text("الإنتاج مستمر على الخادم. اضغط متابعة حالة المهمة.", "Production may still be running. Check the existing job again.")
        case .photosDenied: return language.text("اسمح بالإضافة إلى الصور من إعدادات الآيفون، أو استخدم المشاركة.", "Allow Photos additions in iPhone Settings, or use Share instead.")
        case .appleCredential: return language.text("Apple ما رجّعت بيانات دخول كاملة.", "Apple did not return a complete sign-in credential.")
        case .sessionStorage: return language.text("تعذّر حفظ جلسة الحساب بأمان.", "Could not securely store the account session.")
        case .http(let code, let detail):
            if code == 401 { return language.text("الجلسة انتهت أو تحتاج تسجيل دخول.", "Sign in to continue, or sign in again if your session expired.") }
            if code == 503 { return StudioFailure.professionalUnavailable.message(language) }
            if code == 429 { return language.text("عدد الطلبات بلغ الحد مؤقتاً. جرّب بعد فترة.", "The request limit was reached. Try again later.") }
            if code == 404 { return language.text("المهمة أو الخدمة غير موجودة على هذا الخادم.", "The job or service was not found on this server.") }
            return detail ?? language.text("الخادم رجّع خطأ (\(code)).", "The server returned an error (\(code)).")
        }
    }
    var errorDescription: String? { message(.system) }
}

struct StudioEndpoint {
    let baseURL: URL
    init?(configuration: String?, allowLocalHTTP: Bool = false) {
        guard let value = configuration?.trimmingCharacters(in: .whitespacesAndNewlines),
              !value.isEmpty, let parts = URLComponents(string: value),
              let scheme = parts.scheme?.lowercased(), let host = parts.host?.lowercased(),
              !host.isEmpty, parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil,
              scheme == "https" || (allowLocalHTTP && scheme == "http" && ["localhost", "127.0.0.1", "::1"].contains(host)),
              let url = parts.url else { return nil }
        baseURL = url
    }
    func path(_ components: String...) -> URL {
        components.reduce(baseURL) { $0.appendingPathComponent($1) }
    }
    func asset(_ raw: String) throws -> URL {
        guard !raw.contains("\\"), !raw.contains(where: \.isWhitespace), !raw.hasPrefix("//"),
              let resolved = URL(string: raw, relativeTo: baseURL)?.absoluteURL,
              resolved.scheme?.lowercased() == baseURL.scheme?.lowercased(),
              resolved.host?.lowercased() == baseURL.host?.lowercased(),
              Self.effectivePort(resolved) == Self.effectivePort(baseURL),
              resolved.user == nil, resolved.password == nil, resolved.fragment == nil
        else { throw StudioFailure.invalidAsset }
        return resolved
    }
    private static func effectivePort(_ url: URL) -> Int {
        url.port ?? (url.scheme?.lowercased() == "https" ? 443 : 80)
    }
}
