import AuthenticationServices
import AVKit
import StoreKit
import SwiftUI
import UIKit

private extension Color {
    static let studioInk = Color(red: 0.025, green: 0.044, blue: 0.07)
    static let studioSurface = Color(red: 0.065, green: 0.10, blue: 0.145)
    static let studioAccent = Color(red: 0.29, green: 0.94, blue: 0.83)
    static let studioMuted = Color(red: 0.65, green: 0.73, blue: 0.81)
}

@main
@MainActor
struct WatadStudioApp: App {
    @StateObject private var studio = StudioModel()

    var body: some Scene {
        WindowGroup {
            StudioView(model: studio)
                .preferredColorScheme(.dark)
                .tint(.studioAccent)
                .environment(\.layoutDirection, studio.language == .ar ? .rightToLeft : .leftToRight)
                .environment(\.locale, Locale(identifier: studio.language.rawValue))
        }
    }
}

private struct StudioView: View {
    @ObservedObject var model: StudioModel
    @State private var accountSheet = false
    @State private var resetConfirm = false
    @State private var share: ShareFile?
    @FocusState private var composing: Bool
    private var lang: StudioLanguage { model.language }

    private let bottom = "studio-bottom"

    var body: some View {
        VStack(spacing: 0) {
            topBar
            Divider().overlay(.white.opacity(0.09))
            conversation
            composer
                .confirmationDialog(model.consentNeedsGoogle
                                    ? lang.text("إرسال الفكرة إلى Google Gemini؟", "Send this idea to Google Gemini?")
                                    : lang.text("إرسال الفكرة لخادم وتد؟", "Send this idea to Watad’s server?"),
                                    isPresented: $model.consentPrompt, titleVisibility: .visible) {
                    Button(lang.text("أوافق وأبدأ الإنتاج", "Agree and generate")) { model.submit(acceptedProvider: true) }
                    Button(lang.text("إلغاء", "Cancel"), role: .cancel) { model.cancelProviderConsent() }
                } message: {
                    Text(model.consentNeedsGoogle
                         ? lang.text("وتد يرسل الفكرة ونص التعليق إلى Google Gemini. إذا هذا طلب تعديل، ممكن يرسل نص النسخة السابقة حتى يعدّلها. لا تكتب معلومات شخصية أو سرية لعميل.",
                                     "Watad sends the idea and narration text to Google Gemini. For edits it may send the prior script for context. Don’t include personal or confidential client information.")
                         : lang.text("خادم وتد المهيّأ يعالج الفكرة والتعليق الصوتي. هذا مو إنتاج على جهازك. لا تكتب معلومات شخصية أو سرية لعميل.",
                                     "Your configured Watad server processes the idea and voice-over. This doesn’t happen on your phone. Don’t include personal or confidential client information."))
                }
        }
        .background(Color.studioInk.ignoresSafeArea())
        .sheet(isPresented: $accountSheet) { AccountSheet(model: model) }
        .sheet(item: $share) { file in NativeShare(file: file.url).presentationDetents([.medium, .large]) }
        .confirmationDialog(lang.text("تريد تفتح محادثة جديدة؟", "Start a new conversation?"),
                            isPresented: $resetConfirm, titleVisibility: .visible) {
            Button(lang.text("محادثة جديدة", "New conversation"), role: .destructive) { model.newProject() }
            Button(lang.text("إلغاء", "Cancel"), role: .cancel) {}
        } message: {
            Text(lang.text("إذا المنتج بعده يشتغل، يبقى بالخادم. احفظ الفيديو قبل المسح إذا تحتاجه.",
                           "A running export stays on the server. Save any video you want to keep before clearing."))
        }
        .alert(lang.text("وتد ستوديو", "Watad Studio"), isPresented: Binding(
            get: { model.notice != nil },
            set: { if !$0 { model.notice = nil } }
        )) {
            Button(lang.text("تمام", "OK"), role: .cancel) { model.notice = nil }
        } message: { Text(model.notice ?? "") }
        .task { model.restoreOnce() }
    }

    private var topBar: some View {
        HStack(spacing: 12) {
            ZStack {
                RoundedRectangle(cornerRadius: 14).fill(Color.studioAccent)
                Text("W").font(.system(size: 23, weight: .black, design: .monospaced)).foregroundStyle(Color.studioInk)
            }
            .frame(width: 45, height: 45)
            .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                Text(lang.text("وتد ستوديو", "Watad Studio")).font(.system(.headline, design: .rounded, weight: .bold))
                Text(model.config.endpoint == nil
                     ? lang.text("الخادم الاحترافي مو مهيّأ", "Professional server not configured")
                     : lang.text("إنتاج من المحادثة", "Chat-based production"))
                    .font(.caption2).foregroundStyle(Color.studioMuted)
            }
            Spacer(minLength: 5)
            Button { resetConfirm = true } label: { Image(systemName: "square.and.pencil").frame(width: 44, height: 44) }
                .disabled(model.saving)
                .accessibilityLabel(lang.text("محادثة جديدة", "New conversation"))
            Button { accountSheet = true } label: { Image(systemName: "person.crop.circle").frame(width: 44, height: 44) }
                .accessibilityLabel(lang.text("الحساب واللغة", "Account and language"))
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    private var conversation: some View {
        ScrollViewReader { scroll in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 18) {
                    if model.messages.isEmpty { welcome }
                    ForEach(model.messages) { row in
                        HStack(alignment: .top, spacing: 10) {
                            if row.role == .viewer { Spacer(minLength: 24) }
                            else {
                                Image(systemName: "sparkles")
                                    .font(.caption.bold())
                                    .foregroundStyle(Color.studioAccent)
                                    .frame(width: 28, height: 28)
                                    .background(Color.studioAccent.opacity(0.13), in: Circle())
                                    .accessibilityHidden(true)
                            }
                            Text(row.text)
                                .font(.body)
                                .foregroundStyle(row.role == .viewer ? Color.studioInk : Color.white)
                                .padding(.horizontal, 15)
                                .padding(.vertical, 11)
                                .background(row.role == .viewer ? Color.studioAccent : .studioSurface,
                                            in: RoundedRectangle(cornerRadius: 17))
                                .textSelection(.enabled)
                            if row.role == .director { Spacer(minLength: 10) }
                        }
                    }
                    if let stage = model.currentStage, model.busy || model.canCheck {
                        progress(stage)
                    }
                    if let preview = model.preview {
                        VideoCard(url: preview, format: model.previewFormat, kind: model.previewKind,
                                  language: lang, saving: model.saving, isPrevious: model.previewIsPrevious,
                                  onSave: { Task { await model.saveToPhotos() } },
                                  onShare: { share = ShareFile(url: preview) })
                    }
                    Color.clear.frame(height: 1).id(bottom)
                }
                .frame(maxWidth: 680)
                .padding(16)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: model.messages.count) { _, _ in toBottom(scroll) }
            .onChange(of: model.preview) { _, _ in toBottom(scroll) }
            .onChange(of: model.busy) { _, busy in if busy { toBottom(scroll) } }
        }
    }

    private func toBottom(_ scroll: ScrollViewProxy) {
        withAnimation(.easeOut(duration: 0.2)) { scroll.scrollTo(bottom, anchor: .bottom) }
    }

    private var welcome: some View {
        VStack(alignment: .leading, spacing: 14) {
            Image(systemName: "sparkles.tv").font(.system(size: 26, weight: .medium)).foregroundStyle(Color.studioAccent)
            Text(lang.text("فكرة وحدة.\nفيديو كامل.", "One idea.\nA finished video."))
                .font(.system(.largeTitle, design: .rounded, weight: .bold))
                .foregroundStyle(.white)
                .accessibilityAddTraits(.isHeader)
            Text(model.config.endpoint == nil
                 ? lang.text("التصدير الاحترافي يحتاج خادم وتد مع صوت عصبي. تگدر تجرّب معاينة القوالب المحلية بشكل منفصل.",
                             "Professional export needs a Watad server with neural narration. You can separately try the on-device template demo.")
                 : lang.text("اكتب فكرة الإعلان. وتد يتحقق من توفر الإنتاج بالذكاء الاصطناعي والتعليق العصبي قبل الإرسال.",
                             "Type an ad brief. Watad checks that AI production and neural narration are available before submitting it."))
                .font(.subheadline).foregroundStyle(Color.studioMuted)
            Text(lang.text("جرّب هالفكرة", "Try this idea")).font(.caption.bold()).foregroundStyle(Color.studioAccent)
            Button {
                model.draft = lang.text("إعلان ١٥ ثانية لمكتبة تبيع دفاتر مصنوعة باليد", "A 15-second ad for a bookshop selling handmade notebooks")
                composing = true
            } label: {
                Label(lang.text("إعلان لمكتبة ودفاتر صناعة يدوية", "An ad for a handmade notebook shop"),
                      systemImage: "lightbulb")
                    .font(.subheadline.bold())
                    .foregroundStyle(.white)
                    .padding(.vertical, 11)
                    .padding(.horizontal, 12)
                    .background(.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 9))
            }
            .buttonStyle(.plain).accessibilityIdentifier("watad-sample-idea")
        }
        .padding(24)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            RoundedRectangle(cornerRadius: 26)
                .fill(LinearGradient(colors: [.studioSurface, .studioAccent.opacity(0.10), .studioSurface],
                                     startPoint: .topLeading, endPoint: .bottomTrailing))
        }
        .overlay { RoundedRectangle(cornerRadius: 26).strokeBorder(Color.studioAccent.opacity(0.19)) }
    }

    private func progress(_ stage: StudioStage) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Label(stage.label(lang), systemImage: "gearshape.2")
                    .font(.subheadline.bold()).foregroundStyle(.white)
                Spacer()
                Text("\(Int((model.localProgress ?? model.job?.fraction ?? 0) * 100))%")
                    .font(.system(.caption, design: .monospaced)).foregroundStyle(Color.studioAccent)
            }
            ProgressView(value: model.localProgress ?? model.job?.fraction ?? 0)
                .accessibilityLabel(startAccessibility(stage))
            if model.canCheck {
                Button(lang.text("متابعة حالة المهمة", "Check existing job")) { model.checkExisting() }
                    .font(.footnote.bold()).buttonStyle(.bordered)
            }
        }
        .padding(15)
        .background(Color.studioSurface, in: RoundedRectangle(cornerRadius: 14))
    }

    private func startAccessibility(_ stage: StudioStage) -> String { stage.label(lang) }

    private var composer: some View {
        VStack(spacing: 8) {
            HStack {
                Menu {
                    ForEach(StudioFormat.allCases, id: \.self) { format in
                        Button {
                            model.format = format
                        } label: {
                            if format == model.format {
                                Label(formatChoice(format), systemImage: "checkmark")
                            } else { Text(formatChoice(format)) }
                        }
                    }
                } label: {
                    Label(model.format.ratioLabel, systemImage: "rectangle")
                        .font(.caption.monospacedDigit().bold())
                        .padding(.vertical, 9)
                        .padding(.horizontal, 12)
                        .background(Color.studioAccent.opacity(0.10), in: Capsule())
                }
                .accessibilityLabel(lang.text("نسبة الفيديو \(model.format.ratioLabel)", "Video aspect ratio \(model.format.ratioLabel)"))
                Spacer()
                if model.draft.trimmingCharacters(in: .whitespacesAndNewlines).unicodeScalars.count > SubmitIdea.maxScalars {
                    Text(lang.text("الحدّ ٢٤٠ حرف", "240 character limit")).font(.caption).foregroundStyle(.orange)
                }
            }
            HStack(alignment: .bottom, spacing: 9) {
                TextField(model.preview == nil ? lang.text("اكتب فكرة الفيديو…", "Type a video idea…")
                          : lang.text("اطلب تعديل، مثلاً: خلّيه أسرع…", "Ask for an edit, e.g. make it faster…"),
                          text: $model.draft, axis: .vertical)
                    .lineLimit(1...4)
                    .focused($composing)
                    .padding(13)
                    .accessibilityIdentifier("watad-idea")
                Button {
                    composing = false
                    model.submit()
                } label: {
                    Image(systemName: "arrow.up").font(.system(size: 18, weight: .bold))
                        .foregroundStyle(Color.studioInk)
                        .frame(width: 44, height: 44)
                        .background(Color.studioAccent, in: Circle())
                        .opacity(model.canSubmit ? 1 : 0.36)
                }
                .disabled(!model.canSubmit)
                .padding(4)
                .accessibilityIdentifier("watad-submit")
                .accessibilityLabel(lang.text("إرسال إلى المخرج", "Send to director"))
            }
            .background(Color.studioSurface, in: RoundedRectangle(cornerRadius: 20))
            if model.config.endpoint == nil {
                Button {
                    composing = false
                    model.produceOnDeviceDemo()
                } label: {
                    Label(lang.text("تجربة محلية فقط", "Run offline demo only"), systemImage: "testtube.2")
                        .font(.footnote.bold())
                }
                .disabled(!model.canRunOfflineDemo)
                .accessibilityIdentifier("watad-run-demo")
                .accessibilityHint(lang.text("قوالب تجريبية مع صوت النظام إذا متاح، مو الإنتاج الاحترافي.",
                                             "Template demo with system voice when available, not professional production."))
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 6)
        .frame(maxWidth: 710)
        .frame(maxWidth: .infinity)
        .background(Color.studioInk)
    }

    private func formatChoice(_ format: StudioFormat) -> String {
        format == .vertical ? lang.text("ريلز 9:16", "Reels 9:16") : lang.text("يوتيوب 16:9", "YouTube 16:9")
    }
}

private struct VideoCard: View {
    let url: URL
    let format: StudioFormat
    let kind: StudioModel.ExportKind?
    let language: StudioLanguage
    let saving: Bool
    let isPrevious: Bool
    let onSave: () -> Void
    let onShare: () -> Void
    @State private var player: AVPlayer?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(isPrevious ? language.text("النسخة السابقة", "Previous version") : language.text("معاينة الفيديو", "Video preview"))
                    .font(.headline)
                Spacer()
                if kind == .offlineDemo {
                    Text(language.text("تجريبي فقط", "DEMO ONLY"))
                        .font(.caption2.bold()).foregroundStyle(Color.studioAccent)
                        .accessibilityIdentifier("watad-demo-badge")
                } else if kind == .professional {
                    Text(language.text("تعليق عصبي", "NEURAL NARRATION"))
                        .font(.caption2.bold()).foregroundStyle(Color.studioAccent)
                }
                Text(format.ratioLabel).font(.caption.monospacedDigit())
            }
            Group {
                if let player { VideoPlayer(player: player) }
                else { ProgressView() }
            }
            .aspectRatio(format.aspectRatio, contentMode: .fit)
            .frame(maxHeight: format == .vertical ? 395 : 360)
            .frame(maxWidth: .infinity)
            .clipShape(RoundedRectangle(cornerRadius: 13))
            .task(id: url) { player?.pause(); player = AVPlayer(url: url) }
            .accessibilityIdentifier("watad-video-preview")
            .onDisappear { player?.pause() }

            HStack {
                Button(action: onSave) {
                    Label(saving ? language.text("جاري الحفظ", "Saving") : language.text("حفظ MP4", "Save MP4"),
                          systemImage: "arrow.down.to.line")
                }
                .disabled(saving)
                .buttonStyle(.borderedProminent)
                .foregroundStyle(Color.studioInk)
                Button(action: onShare) {
                    Label(language.text("مشاركة", "Share"), systemImage: "square.and.arrow.up")
                }
                .buttonStyle(.bordered)
            }
            .controlSize(.large)
            .font(.subheadline.bold())
        }
        .foregroundStyle(.white)
        .padding(14)
        .background(Color.studioSurface, in: RoundedRectangle(cornerRadius: 18))
    }
}

private struct ShareFile: Identifiable {
    let url: URL
    var id: URL { url }
}

private struct NativeShare: UIViewControllerRepresentable {
    let file: URL
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [file], applicationActivities: nil)
    }
    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}

private struct AccountSheet: View {
    @ObservedObject var model: StudioModel
    @StateObject private var subscriptions = Subscriptions()
    @Environment(\.dismiss) private var dismiss
    @State private var confirmDelete = false
    @State private var serverOrigin = ""
    @State private var originInvalid = false
    @State private var operatorCode = ""
    private var lang: StudioLanguage { model.language }

    var body: some View {
        NavigationStack {
            Form {
                Section(lang.text("اللغة", "Language")) {
                    Picker(lang.text("لغة الواجهة", "Interface language"), selection: $model.language) {
                        Text("العربية").tag(StudioLanguage.ar)
                        Text("English").tag(StudioLanguage.en)
                    }
                }
                if model.config.allowsManualEndpoint {
                    Section(lang.text("خادم الاستوديو", "Studio server")) {
                        TextField("https://studio.example.com", text: $serverOrigin)
                            .textContentType(.URL).keyboardType(.URL)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                            .environment(\.layoutDirection, .leftToRight)
                        Button(lang.text("حفظ عنوان الخادم", "Save server address")) {
                            originInvalid = !model.setManualOrigin(serverOrigin)
                            if !originInvalid { dismiss() }
                        }
                        .disabled(model.busy || model.saving || model.accountBusy)
                        if originInvalid {
                            Text(lang.text("استخدم عنوان HTTPS بدون مسار أو اسم مستخدم.", "Use an HTTPS origin without a path or username."))
                                .foregroundStyle(.red)
                        }
                    }
                }
                Section(lang.text("الحساب", "Account")) {
                    if model.config.usesAppleAccount {
                        if let session = model.session {
                            Text(session.displayName ?? lang.text("حساب Apple متصل", "Apple account connected"))
                            Button(lang.text("تسجيل الخروج", "Sign out")) { model.signOut() }
                            Button(lang.text("حذف حساب وتد", "Delete Watad account"), role: .destructive) { confirmDelete = true }
                                .disabled(model.accountBusy)
                        } else {
                            SignInWithAppleButton(.signIn, onRequest: model.requestApple, onCompletion: model.completeApple)
                                .signInWithAppleButtonStyle(.white)
                                .frame(height: 48)
                                .disabled(model.accountBusy || model.busy)
                        }
                    } else if model.config.endpoint != nil {
                        if model.session != nil {
                            Button(lang.text("تسجيل الخروج", "Sign out")) { model.signOut() }
                        } else {
                            SecureField(lang.text("رمز دخول خادم وتد", "Watad server access code"), text: $operatorCode)
                            Button(lang.text("دخول الخادم", "Sign in to server")) {
                                let submitted = operatorCode
                                operatorCode = ""
                                Task { if await model.signInOperator(code: submitted) { dismiss() } }
                            }.disabled(model.accountBusy || model.busy || operatorCode.isEmpty)
                        }
                    } else {
                        Text(lang.text("تجربة القوالب ما تحتاج حساب. الإنتاج الاحترافي يحتاج خادم وجلسة دخول.", "The template demo doesn’t need an account. Professional export needs a server and sign-in."))
                            .foregroundStyle(Color.studioMuted)
                    }
                }
                Section(lang.text("الاشتراكات", "Subscriptions")) {
                    if model.config.purchasesEnabled, model.session?.appAccountToken != nil {
                        ForEach(subscriptions.products, id: \.id) { product in
                            Button {
                                Task { await subscriptions.purchase(product, language: lang) }
                            } label: {
                                VStack(alignment: .leading, spacing: 5) {
                                    Text(product.displayName).font(.headline)
                                    Text(product.description).font(.footnote)
                                    Text(priceWithPeriod(product)).font(.subheadline.bold())
                                    if subscriptions.cloudEntitlements.contains(product.id) {
                                        Text(lang.text("الاشتراك السحابي مفعّل", "Cloud subscription confirmed")).font(.caption)
                                    } else if subscriptions.sandboxEntitlements.contains(product.id) {
                                        Text(lang.text("اشتراك اختبار متحقق", "Verified sandbox subscription")).font(.caption)
                                    } else if subscriptions.entitlements.contains(product.id) {
                                        Text(lang.text("شراء Apple متحقق؛ السحابة غير مؤكدة", "Apple purchase verified; cloud not confirmed")).font(.caption)
                                    }
                                }
                            }
                            .disabled(subscriptions.busy || subscriptions.entitlements.contains(product.id))
                        }
                        if subscriptions.products.isEmpty {
                            Text(lang.text("ماكو منتجات متاحة للشراء.", "No subscription products are available."))
                        }
                        Button(lang.text("استرجاع المشتريات", "Restore purchases")) {
                            Task { await subscriptions.restore(lang) }
                        }
                        .disabled(subscriptions.busy)
                        Link(lang.text("إدارة الاشتراك لدى Apple", "Manage subscriptions with Apple"),
                             destination: URL(string: "https://apps.apple.com/account/subscriptions")!)
                        if let message = subscriptions.message { Text(message).font(.footnote) }
                    } else if model.config.purchasesEnabled {
                        Text(lang.text("سجّل دخول بحساب Apple المرتبط بوتد قبل الشراء أو الاسترجاع.",
                                       "Sign in to your Apple-linked Watad account before purchasing or restoring."))
                            .foregroundStyle(Color.studioMuted)
                    } else {
                        Text(lang.text("الشراء غير مفعّل بهذا الإصدار.", "Purchases are disabled in this build."))
                            .foregroundStyle(Color.studioMuted)
                    }
                }
                if model.config.privacyURL != nil || model.config.termsURL != nil {
                    Section(lang.text("الخصوصية والشروط", "Privacy and terms")) {
                        if let privacyURL = model.config.privacyURL {
                            Link(lang.text("سياسة الخصوصية", "Privacy policy"), destination: privacyURL)
                        }
                        if let termsURL = model.config.termsURL {
                            Link(lang.text("شروط الاستخدام", "Terms of use"), destination: termsURL)
                        }
                    }
                }
            }
            .navigationTitle(lang.text("إعدادات الاستوديو", "Studio settings"))
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.text("تم", "Done")) { dismiss() }
                }
            }
            .onAppear { serverOrigin = model.configuredOrigin }
            .task(id: model.session?.appAccountToken) { await subscriptions.open(lang, session: model.session) }
            .alert(lang.text("تحذف حساب وتد نهائياً؟", "Permanently delete your Watad account?"),
                   isPresented: $confirmDelete) {
                Button(lang.text("حذف الحساب", "Delete account"), role: .destructive) {
                    Task { await model.deleteAccount(); dismiss() }
                }
                Button(lang.text("إلغاء", "Cancel"), role: .cancel) {}
            } message: {
                Text(lang.text("حذف الحساب ما يلغي اشتراك Apple. تگدر تديره من إعدادات الاشتراكات.",
                               "Deleting this account does not cancel Apple subscriptions. Manage them in your Apple subscription settings."))
            }
        }
        .presentationDetents([.large])
    }

    private func priceWithPeriod(_ product: Product) -> String {
        guard let period = product.subscription?.subscriptionPeriod else { return product.displayPrice }
        let unit: String
        switch period.unit {
        case .day: unit = lang.text("يوم", "day")
        case .week: unit = lang.text("أسبوع", "week")
        case .month: unit = lang.text("شهر", "month")
        case .year: unit = lang.text("سنة", "year")
        @unknown default: return product.displayPrice
        }
        if period.value == 1 {
            return product.displayPrice + lang.text(" لكل \(unit)", " per \(unit)")
        }
        return product.displayPrice + " / \(period.value) " + unit + (lang == .en ? "s" : "")
    }
}
