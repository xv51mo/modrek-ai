import AuthenticationServices
import AVKit
import Foundation
import Photos
import SwiftUI

@MainActor
final class StudioModel: ObservableObject {
    enum ExportKind { case offlineDemo, professional }

    struct Message: Identifiable, Equatable {
        enum Role: Equatable { case viewer, director }
        let id = UUID()
        let role: Role
        let text: String
    }

    @Published var draft = ""
    @Published var format: StudioFormat = .vertical
    @Published var language = StudioLanguage.system {
        didSet { UserDefaults.standard.set(language.rawValue, forKey: "Watad.language") }
    }
    @Published private(set) var messages: [Message] = []
    @Published private(set) var busy = false
    @Published private(set) var job: StudioJob?
    @Published private(set) var currentStage: StudioStage?
    @Published private(set) var preview: URL?
    @Published private(set) var previewFormat: StudioFormat = .vertical
    @Published private(set) var localProgress: Double? = nil
    @Published private(set) var previewKind: ExportKind?
    @Published private(set) var session: StudioSession?
    @Published var notice: String?
    @Published var consentPrompt = false
    @Published private(set) var consentNeedsGoogle = false
    @Published private(set) var accountBusy = false
    @Published private(set) var saving = false

    let config = StudioConfiguration()
    @Published private(set) var configuredOrigin = UserDefaults.standard.string(forKey: "Watad.manualOrigin") ?? ""
    func setManualOrigin(_ text: String) -> Bool {
        guard config.allowsManualEndpoint, !busy, !saving, !accountBusy else { return false }
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !value.isEmpty {
            guard let target = StudioEndpoint(configuration: value),
                  target.baseURL.path.isEmpty || target.baseURL.path == "/" else {
                notice = language.text("اكتب رابط HTTPS للخادم، بدون مسار أو كلمة مرور.",
                                       "Enter an HTTPS server origin with no path or password.")
                return false
            }
        }
        if value == configuredOrigin { return true }
        newProject()
        UserDefaults.standard.set(value, forKey: "Watad.manualOrigin")
        configuredOrigin = value
        session = nil
        isRestored = false
        restoreOnce()
        return true
    }
    private var work: Task<Void, Never>?
    private var jobID: String?
    private var lastCompletedID: String?
    private var previousLocalPlan: LocalFilmPlan?
    private var contentLanguage: StudioLanguage?
    private var generation = UUID()
    private var challenge: AppleChallenge?
    private var proposedConsent: (text: String, mode: StudioJob.Mode)?
    private var isRestored = false
    private var persistenceKey: String { "Watad.activeJob." + config.sessionKey }

    init() {
        if let saved = UserDefaults.standard.string(forKey: "Watad.language"),
           let language = StudioLanguage(rawValue: saved) { self.language = language }
        if config.endpoint != nil { session = StudioKeychain.retrieve(config.sessionKey) }
    }
    private func client() throws -> StudioAPI {
        guard let endpoint = config.endpoint else { throw StudioFailure.configuration }
        return StudioAPI(endpoint: endpoint, accessToken: session?.accessToken)
    }
    var canSubmit: Bool {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        return !busy && SubmitIdea.isValid(text)
    }
    var previewIsPrevious: Bool {
        preview != nil && (currentStage == .failed || (busy && (job?.id != lastCompletedID || currentStage == .queued)))
    }
    var canRunOfflineDemo: Bool { canSubmit && config.endpoint == nil && jobID == nil }
    var canCheck: Bool { !busy && jobID != nil && job?.status != .failed && (job?.status != .ready || preview == nil) }

    func restoreOnce() {
        guard !isRestored else { return }
        isRestored = true
        if let id = UserDefaults.standard.string(forKey: persistenceKey), !id.isEmpty {
            jobID = id
            checkExisting()
        }
    }

    func submit(acceptedProvider: Bool = false) {
        guard canSubmit else { return }
        guard config.endpoint != nil else {
            currentStage = .failed
            show(StudioFailure.professionalUnavailable)
            return
        }
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        localProgress = nil
        let parentID = lastCompletedID
        let outputFormat = format
        let inferred = StudioLanguage.languageOfIdea(text, fallback: language)
        let locale = parentID == nil ? inferred : (contentLanguage ?? inferred)
        let run = begin()
        work = Task {
            var sent = false
            do {
                let api = try client()
                let service = try await api.serviceSession()
                try Task.checkCancellation()
                guard run == generation else { return }
                guard service.allowsProfessionalNarration(in: locale) else {
                    throw StudioFailure.professionalLanguageUnavailable
                }
                guard service.authRequired, service.authenticated,
                      let token = session?.accessToken, !token.isEmpty
                else { throw StudioFailure.http(401, nil) }
                if !acceptedProvider || proposedConsent?.text != text || proposedConsent?.mode != service.mode {
                    proposedConsent = (text, service.mode)
                    consentNeedsGoogle = service.mode == .live
                    consentPrompt = true
                    stop(run)
                    return
                }
                proposedConsent = nil
                // Consent covers this exact captured text only.
                guard text == draft.trimmingCharacters(in: .whitespacesAndNewlines) else {
                    stop(run)
                    return
                }
                currentStage = .queued
                let entry = SubmitIdea(idea: text, format: outputFormat, parentId: parentID, locale: locale,
                                       providerConsent: service.mode == .live ? true : nil,
                                       requireNeuralNarration: true)
                let submitted = try await api.start(entry)
                guard submitted.mode == service.mode else { throw StudioFailure.professionalProof }
                try Task.checkCancellation()
                guard run == generation else { return }
                sent = true
                contentLanguage = locale
                if draft.trimmingCharacters(in: .whitespacesAndNewlines) == text { draft = "" }
                messages.append(Message(role: .viewer, text: text))
                setActiveID(submitted.id)
                try await observe(submitted, api: api, run: run, expectedLocale: locale)
            } catch {
                guard run == generation, !Task.isCancelled else { return }
                currentStage = .failed
                if sent, draft.isEmpty { draft = text }
                show(error)
            }
            stop(run)
        }
    }

    func cancelProviderConsent() { proposedConsent = nil }

    func produceOnDeviceDemo() {
        guard canRunOfflineDemo else { return }
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        let previous = previousLocalPlan
        let locale = previous?.language ?? StudioLanguage.languageOfIdea(text, fallback: language)
        let outputFormat = LocalStudioDirector.chosenFormat(text, current: format)
        let run = begin()
        format = outputFormat
        localProgress = 0.05
        currentStage = .script
        job = nil
        messages.append(Message(role: .viewer, text: text))
        draft = ""
        work = Task {
            var output: URL?
            do {
                let plan = try await LocalStudioDirector.plan(idea: text, language: locale, previous: previous)
                try Task.checkCancellation()
                let result = try await LocalStudioRenderer.renderOutcome(plan: plan, format: outputFormat) { stage, progress in
                    guard self.generation == run else { return }
                    self.currentStage = stage
                    self.localProgress = max(0, min(1, progress / 100))
                }
                let file = result.url
                output = file
                try Task.checkCancellation()
                guard self.generation == run else { throw CancellationError() }
                let asset = AVURLAsset(url: file)
                let playable = try await asset.load(.isPlayable)
                let tracks = try await asset.loadTracks(withMediaType: .video)
                let narration = try await asset.loadTracks(withMediaType: .audio)
                guard playable, !tracks.isEmpty, !narration.isEmpty else { throw StudioFailure.invalidAsset }
                try Task.checkCancellation()
                guard self.generation == run else { throw CancellationError() }
                if let preview { try? FileManager.default.removeItem(at: preview) }
                try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
                preview = file
                output = nil
                previewFormat = outputFormat
                previewKind = .offlineDemo
                previousLocalPlan = plan
                currentStage = .ready
                if !result.hasNarration {
                    messages.append(Message(role: .director, text: language.text(
                        "جهز الفيديو التجريبي بكلمات على الشاشة وموسيقى فقط. ما بيه تعليق صوتي، ومو نتيجة الإنتاج الاحترافي.",
                        "Your offline demo uses captions and music only. It has no narration and isn’t a professional export.")))
                    stop(run)
                    return
                }
                messages.append(Message(role: .director, text: plan.usedDeviceAI
                    ? language.text("جهز الفيديو التجريبي بنموذج Apple المحلي وصوت النظام. ما انرسلت الفكرة لأي خادم؛ مو تصدير احترافي.",
                                    "Your demo used Apple’s on-device model and system voice. Nothing was sent to a server; this is not a professional export.")
                    : language.text("جهز الفيديو التجريبي بقوالب تلقائية وصوت النظام، بدون خادم. مو تصدير احترافي.",
                                    "Your demo used templates and the system voice, without a server. This is not a professional export.")))
            } catch {
                if let output { try? FileManager.default.removeItem(at: output) }
                guard self.generation == run, !Task.isCancelled else { return }
                currentStage = .failed
                if draft.isEmpty { draft = text }
                if let localized = error as? LocalizedError,
                   localized.errorDescription != nil {
                    show(error)
                } else {
                    show(StudioFailure.localRender)
                }
            }
            stop(run)
        }
    }

    func signInOperator(code: String) async -> Bool {
        guard let endpoint = config.endpoint, endpoint.baseURL.scheme == "https", !busy, !accountBusy, !code.isEmpty else { return false }
        accountBusy = true
        defer { accountBusy = false }
        do {
            let next = try await client().operatorLogin(code:code)
            try StudioKeychain.save(next, for: config.sessionKey)
            session = next
            return true
        } catch { show(error); return false }
    }

    func checkExisting() {
        guard canCheck, let id = jobID else { return }
        let run = begin()
        work = Task {
            do {
                guard let token = session?.accessToken, !token.isEmpty else { throw StudioFailure.http(401, nil) }
                let api = try client()
                let status = try await api.status(id: id)
                guard run == generation else { return }
                if messages.isEmpty {
                    messages.append(Message(role: .viewer, text: status.idea))
                    format = status.format
                    contentLanguage = StudioLanguage.languageOfIdea(status.idea, fallback: language)
                }
                try await observe(status, api: api, run: run)
            } catch {
                guard run == generation, !Task.isCancelled else { return }
                currentStage = .failed
                show(error)
            }
            stop(run)
        }
    }

    private func begin() -> UUID {
        generation = UUID()
        busy = true
        notice = nil
        return generation
    }

    private func stop(_ run: UUID) {
        guard run == generation else { return }
        busy = false
        work = nil
    }

    private func setActiveID(_ id: String) {
        jobID = id
        UserDefaults.standard.set(id, forKey: persistenceKey)
    }

    private func observe(_ initial: StudioJob, api: StudioAPI, run: UUID,
                         expectedLocale: StudioLanguage? = nil) async throws {
        guard initial.mode != .demo else { throw StudioFailure.professionalProof }
        var result = initial
        for _ in 0..<240 {
            try Task.checkCancellation()
            guard run == generation, result.id == jobID else { throw CancellationError() }
            guard result.mode == initial.mode else { throw StudioFailure.professionalProof }
            job = result
            currentStage = result.status == .ready ? .render : result.stage
            switch result.status {
            case .queued, .running:
                try await Task.sleep(for: .seconds(2))
                result = try await api.status(id: result.id)
            case .failed:
                currentStage = .failed
                if draft.isEmpty { draft = result.idea }
                messages.append(Message(role: .director, text: result.error ?? StudioStage.failed.label(language)))
                return
            case .ready:
                let asset = try result.professionalAsset(expectedLocale: expectedLocale)
                if preview != nil, result.id == lastCompletedID { currentStage = .ready; return }
                let file = try await api.download(video: asset)
                do {
                    try await ProfessionalMedia.validate(file, format: result.format)
                    try Task.checkCancellation()
                    guard run == generation else { throw CancellationError() }
                } catch {
                    try? FileManager.default.removeItem(at: file)
                    throw error
                }
                if let preview { try? FileManager.default.removeItem(at: preview) }
                try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
                preview = file
                previewFormat = result.format
                previewKind = .professional
                currentStage = .ready
                contentLanguage = result.narration?.locale ?? contentLanguage
                lastCompletedID = result.id
                messages.append(Message(role: .director, text: language.text(
                    "الفيديو جاهز بتعليق عصبي. عاينه أو احفظه، أو اطلب تعديل من المحادثة.",
                    "Your video is ready with neural narration. Preview it, save it, or ask for an edit.")))
                return
            }
        }
        throw StudioFailure.tookTooLong
    }

    func newProject() {
        generation = UUID()
        work?.cancel()
        work = nil
        busy = false
        draft = ""
        messages = []
        job = nil
        currentStage = nil
        proposedConsent = nil
        consentPrompt = false
        jobID = nil
        lastCompletedID = nil
        previousLocalPlan = nil
        localProgress = nil
        contentLanguage = nil
        UserDefaults.standard.removeObject(forKey: persistenceKey)
        if let preview { try? FileManager.default.removeItem(at: preview) }
        preview = nil
        previewKind = nil
        notice = nil
    }

    func saveToPhotos() async {
        guard !saving, let preview else { return }
        saving = true
        defer { saving = false }
        do {
            let permission = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
            guard permission == .authorized || permission == .limited else { throw StudioFailure.photosDenied }
            try await PHPhotoLibrary.shared().performChanges {
                PHAssetCreationRequest.forAsset().addResource(with: .video, fileURL: preview, options: nil)
            }
            notice = language.text("انحفظ الفيديو بتطبيق الصور.", "Saved to Photos.")
        } catch { show(error) }
    }

    func requestApple(_ request: ASAuthorizationAppleIDRequest) {
        do {
            let challenge = try AppleChallenge()
            self.challenge = challenge
            request.nonce = challenge.digest
        } catch { show(error) }
    }

    func completeApple(_ result: Result<ASAuthorization, Error>) {
        guard !accountBusy else { return }
        let pending = challenge
        challenge = nil
        do {
            let auth = try result.get()
            guard let pending else { throw StudioFailure.appleCredential }
            let exchange = try pending.exchange(auth)
            accountBusy = true
            Task {
                defer { accountBusy = false }
                do {
                    let received = try await client().exchange(with: exchange)
                    guard !received.accessToken.isEmpty else { throw StudioFailure.invalidResponse }
                    try StudioKeychain.save(received, for: config.sessionKey)
                    newProject()
                    session = received
                } catch { show(error) }
            }
        } catch let error as ASAuthorizationError where error.code == .canceled {
            return
        } catch { show(error) }
    }

    func signOut() {
        newProject()
        StudioKeychain.remove(config.sessionKey)
        session = nil
    }

    func deleteAccount() async {
        guard session != nil, !accountBusy else { return }
        accountBusy = true
        defer { accountBusy = false }
        do {
            try await client().deleteAccount()
            signOut()
            notice = language.text("تم حذف الحساب من وتد.", "Your Watad account was deleted.")
        } catch { show(error) }
    }

    func show(_ error: Error) {
        if let failure = error as? StudioFailure { notice = failure.message(language) }
        else if error is URLError {
            notice = language.text("الاتصال بخادم وتد انقطع. جرّب متابعته مرة ثانية.", "Could not reach Watad. Check your connection and try again.")
        } else {
            notice = language.text("ما اكتملت العملية. جرّب مجدداً.", "The action could not be completed. Try again.")
        }
    }
}
