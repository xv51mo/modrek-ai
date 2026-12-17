import StoreKit
import SwiftUI

@MainActor
final class Subscriptions: ObservableObject {
    @Published private(set) var products: [Product] = []
    @Published private(set) var entitlements: Set<String> = []
    @Published private(set) var cloudEntitlements: Set<String> = []
    @Published private(set) var sandboxEntitlements: Set<String> = []
    @Published private(set) var busy = false
    @Published var message: String?
    private var updates: Task<Void, Never>?
    private let config = StudioConfiguration()
    private var accountID: UUID?
    private var api: StudioAPI?
    private var generation = UUID()

    func open(_ language: StudioLanguage, session: StudioSession?) async {
        let scope = UUID()
        generation = scope
        updates?.cancel()
        updates = nil
        products = []
        entitlements = []
        cloudEntitlements = []
        sandboxEntitlements = []
        message = nil
        busy = false
        accountID = nil
        api = nil
        guard config.purchasesEnabled, let session, let account = session.appAccountToken,
              let endpoint = config.endpoint, !session.accessToken.isEmpty else { return }

        accountID = account
        api = StudioAPI(endpoint: endpoint, accessToken: session.accessToken)
        busy = true
        defer { if generation == scope { busy = false } }
        do {
            let result = try await Product.products(for: config.productIDs)
            guard generation == scope else { return }
            products = result.filter { $0.type == .autoRenewable }.sorted { $0.id < $1.id }
            await refresh(scope: scope)
            if generation == scope, !entitlements.isEmpty, cloudEntitlements.isEmpty {
                message = sandboxEntitlements.isEmpty ? cloudNotConfirmed(language) : sandboxConfirmed(language)
            }
        } catch {
            if generation == scope {
                message = language.text("خيارات الاشتراك غير متاحة حالياً.", "Subscriptions are currently unavailable.")
            }
        }
        guard generation == scope else { return }
        updates = Task { [weak self] in
            for await update in StoreKit.Transaction.updates {
                guard !Task.isCancelled, let self, self.generation == scope else { return }
                guard case .verified(let transaction) = update,
                      self.config.productIDs.contains(transaction.productID),
                      transaction.appAccountToken == account else { continue }
                if transaction.revocationDate != nil || transaction.isUpgraded {
                    self.entitlements.remove(transaction.productID)
                    self.cloudEntitlements.remove(transaction.productID)
                    self.sandboxEntitlements.remove(transaction.productID)
                    continue
                }
                let grant = await self.sendVerified(update, scope: scope)
                if grant != .unconfirmed { await transaction.finish() }
                if self.generation == scope, !Task.isCancelled {
                    if grant == .sandbox { self.message = self.sandboxConfirmed(language) }
                    if grant == .unconfirmed { self.message = self.cloudNotConfirmed(language) }
                }
            }
        }
    }

    func purchase(_ product: Product, language: StudioLanguage) async {
        guard config.purchasesEnabled, let accountID,
              products.contains(where: { $0.id == product.id }), !busy else { return }
        let scope = generation
        busy = true
        defer { if generation == scope { busy = false } }
        do {
            let result = try await product.purchase(options: [.appAccountToken(accountID)])
            guard generation == scope else { return }
            switch result {
            case .success(let verification):
                guard case .verified(let transaction) = verification,
                      transaction.productID == product.id,
                      transaction.appAccountToken == accountID else {
                    message = language.text("ما قدرنا نتحقق من عملية الشراء لهذا الحساب.", "The purchase could not be verified for this account.")
                    return
                }
                let grant = await sendVerified(verification, scope: scope)
                if grant != .unconfirmed { await transaction.finish() }
                if generation == scope {
                    switch grant {
                    case .cloud:
                        message = language.text("الخادم أكّد اشتراك وتد لهذا الحساب.", "Watad confirmed the subscription for this account.")
                    case .sandbox: message = sandboxConfirmed(language)
                    case .unconfirmed: message = cloudNotConfirmed(language)
                    }
                }
            case .pending:
                message = language.text("Apple بعد ما أكملت الموافقة على العملية.", "The purchase is pending Apple approval.")
            case .userCancelled: break
            @unknown default: break
            }
        } catch {
            if generation == scope {
                message = language.text("ما اكتمل الشراء.", "The purchase did not complete.")
            }
        }
    }

    func restore(_ language: StudioLanguage) async {
        guard config.purchasesEnabled, accountID != nil, !busy else { return }
        let scope = generation
        busy = true
        defer { if generation == scope { busy = false } }
        do {
            try await AppStore.sync()
            await refresh(scope: scope)
            guard generation == scope else { return }
            if !cloudEntitlements.isEmpty {
                message = language.text("استعدنا الاشتراك على حساب وتد.", "Restored the subscription to your Watad account.")
            } else if !sandboxEntitlements.isEmpty {
                message = sandboxConfirmed(language)
            } else if !entitlements.isEmpty {
                message = cloudNotConfirmed(language)
            } else {
                message = language.text("ما لكينا اشتراك فعّال مرتبط بهذا الحساب.", "No active subscription belonging to this account was found.")
            }
        } catch {
            if generation == scope {
                message = language.text("تعذّر استرجاع الاشتراك من Apple.", "Could not restore purchases from Apple.")
            }
        }
    }

    private func refresh(scope: UUID) async {
        guard generation == scope, let accountID else { return }
        entitlements = []
        cloudEntitlements = []
        sandboxEntitlements = []
        for await value in StoreKit.Transaction.currentEntitlements {
            guard generation == scope, !Task.isCancelled else { return }
            if case .verified(let transaction) = value, config.productIDs.contains(transaction.productID),
               transaction.appAccountToken == accountID, transaction.revocationDate == nil, !transaction.isUpgraded,
               await sendVerified(value, scope: scope) != .unconfirmed {
                await transaction.finish()
            }
        }
    }

    private func sendVerified(_ value: VerificationResult<StoreKit.Transaction>, scope: UUID) async -> SubscriptionGrant {
        guard generation == scope, let api, let accountID,
              case .verified(let transaction) = value,
              config.productIDs.contains(transaction.productID), transaction.appAccountToken == accountID,
              transaction.revocationDate == nil, !transaction.isUpgraded else { return .unconfirmed }
        let productID = transaction.productID
        entitlements.insert(productID)
        do {
            let receipt = try await api.confirmEntitlement(signedTransaction: value.jwsRepresentation)
            guard generation == scope, !Task.isCancelled else { return .unconfirmed }
            let grant = receipt.grant()
            cloudEntitlements.remove(productID)
            sandboxEntitlements.remove(productID)
            if grant == .cloud { cloudEntitlements.insert(productID) }
            if grant == .sandbox { sandboxEntitlements.insert(productID) }
            return grant
        } catch {
            if generation == scope, !Task.isCancelled {
                cloudEntitlements.remove(productID)
                sandboxEntitlements.remove(productID)
            }
            return .unconfirmed
        }
    }

    private func sandboxConfirmed(_ language: StudioLanguage) -> String {
        language.text("وتد تحقّق من اشتراك الاختبار. هذا ما يفعّل الإنتاج السحابي الحي.",
                      "Watad verified the test subscription. Sandbox purchases do not enable live cloud production.")
    }

    private func cloudNotConfirmed(_ language: StudioLanguage) -> String {
        language.text("Apple تحققت من الشراء، لكن وتد ما أكّد تفعيل الإنتاج السحابي. جرّب استرجاع المشتريات؛ لا تشتري مرة ثانية.",
                      "Apple verified the purchase, but Watad did not confirm cloud access. Try Restore Purchases; do not buy it again.")
    }

    deinit { updates?.cancel() }
}
