import Foundation

/// Original scalar adaptation of storytold/effectcraft, MIT option, pin
/// 4f9764be527c994bf0b3882f75f48facd6d0131d. No expressions or media are run or copied.
struct LocalCommercialMotion: Equatable, Sendable {
    enum Shot: Int, Equatable, Sendable { case detail, material, hero }

    let shot: Shot
    let progress: Double
    let camera: Double
    let cameraScale: Double
    let backgroundPan: Double
    let foregroundPan: Double
    let titleOpacity: Double
    let lightSweep: Double
    let lightFeather: Double
    let cutLight: Double
    let breathe: Double

    init(index: Int, elapsed: Double, duration: Double, speed: Double) {
        let t = elapsed.isFinite ? max(0, elapsed) : 0
        let s = speed.isFinite ? min(1.8, max(0.5, speed)) : 1
        let d = duration.isFinite ? max(1.0 / 30, duration) : 1
        let p = Self.unit(t / d)
        shot = Shot(rawValue: max(0, index) % 3) ?? .detail
        progress = p

        // Staged approach, with velocity changed before the cut, not per-frame random.
        let drift = Self.ease(p)
        let approach = Self.ease(p / 0.74)
        let launch = Self.ease((p - 0.84) / 0.16)
        switch shot {
        case .detail:
            camera = -1 + 1.65 * drift
            cameraScale = 1.12 - 0.16 * approach + 0.07 * launch
        case .material:
            camera = 0.90 - 1.60 * drift
            cameraScale = 1.08 + 0.11 * approach - 0.04 * launch
        case .hero:
            camera = -0.65 + 1.38 * drift
            cameraScale = 0.91 + 0.14 * approach
        }
        backgroundPan = -camera * 0.23
        foregroundPan = -camera * 1.65
        // fadeIn 0→100 over .5s; diagonalSweepIn 100→0 over 1.2s, 160 px @ 1920.
        titleOpacity = Self.unit(t / min(0.50 / s, d * 0.31))
        lightSweep = Self.ease(t / min(1.20 / s, d * 0.88))
        lightFeather = 160.0 / 1920.0
        let incoming = index > 0 ? max(0, 1 - t * s / 0.14) : 0
        let outgoing = 0.5 * Self.ease((p - 0.974) / 0.026)
        cutLight = min(0.66, max(incoming * incoming * 0.66, outgoing))
        // breathe limited to a subtle title accent, never global product exposure.
        breathe = 0.015 * sin(t * 1.1)
    }

    // fadeUpCharacters reinterpreted as one shaped, whole-line Arabic glyph run.
    // 40 px @ 1920, shortened from 1.5s for voice-length commercial shots.
    func titleLift(elapsed: Double, line: Int = 0) -> Double {
        let t = elapsed.isFinite ? elapsed : 0
        return (1 - Self.ease((t - Double(max(0, line)) * 0.056) / 0.66)) * (40.0 / 1920.0)
    }

    private static func unit(_ value: Double) -> Double { min(1, max(0, value)) }
    private static func ease(_ value: Double) -> Double {
        let x = unit(value)
        return x * x * (3 - 2 * x)
    }
}

/// Portable art vocabulary. Keywords identify scene geometry, not people, brands
/// or product prompts. An unrecognized direction still yields deterministic geometry.
struct LocalCommercialArt: Equatable, Sendable {
    enum Form: Int, Equatable, CaseIterable, Sendable {
        case slab, vessel, orbit, folded, ribbon, crystal
    }
    enum Palette: Int, Equatable, CaseIterable, Sendable {
        case cobalt, amber, vermilion, lagoon, lilac, citron
    }

    let form: Form
    let palette: Palette
    let facets: Int
    let skew: Double

    init(motif: String, scene: String, brief: String) {
        let direction = String(motif.prefix(60)).lowercased()
        let sceneSeed = Self.seed(String(scene.prefix(140)) + direction)
        let themeSeed = Self.seed(String(brief.prefix(160)))
        switch direction {
        case "slab", "device", "phone": form = .slab
        case "vessel", "liquid", "coffee": form = .vessel
        case "orbit", "space": form = .orbit
        case "folded", "paper", "book": form = .folded
        case "ribbon", "wave", "pulse": form = .ribbon
        case "crystal", "spark": form = .crystal
        default: form = Form.allCases[Int(sceneSeed % UInt32(Form.allCases.count))]
        }
        palette = Palette.allCases[Int(themeSeed % UInt32(Palette.allCases.count))]
        facets = 5 + Int(sceneSeed % 6)
        skew = Double((sceneSeed >> 12) % 21) / 100 - 0.10
    }

    private static func seed(_ input: String) -> UInt32 {
        input.unicodeScalars.reduce(UInt32(2_166_136_261)) { ($0 ^ $1.value) &* 16_777_619 }
    }
}
