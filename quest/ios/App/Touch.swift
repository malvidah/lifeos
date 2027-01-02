import CoreHaptics
import UIKit

/// What Quest feels like. A hold builds under the finger along with the sound, and lands when it's done.
@MainActor final class Touch {
    static let shared = Touch()
    private var engine: CHHapticEngine?, held: CHHapticPatternPlayer?, last = Date.distantPast
    private let light = UIImpactFeedbackGenerator(style: .light), soft = UIImpactFeedbackGenerator(style: .soft), pick = UISelectionFeedbackGenerator()

    private func ready() -> CHHapticEngine? {
        guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return nil }
        if engine == nil { engine = try? CHHapticEngine(); engine?.isAutoShutdownEnabled = true; engine?.playsHapticsOnly = true; engine?.resetHandler = { [weak self] in Task { @MainActor in try? self?.engine?.start() } } }
        try? engine?.start(); return engine
    }
    func hold(_ ms: Double, undo: Bool) {
        release(); guard let e = ready() else { soft.impactOccurred(); return }
        let t = ms / 1000, P = CHHapticEventParameter.self
        let hum = CHHapticEvent(eventType: .hapticContinuous, parameters: [P.init(parameterID: .hapticIntensity, value: 1), P.init(parameterID: .hapticSharpness, value: 0.12)], relativeTime: 0, duration: t)
        let pts: [(Double, Float)] = undo ? [(0, 0.5), (1, 0.05)] : [(0, 0.06), (0.5, 0.22), (1, 0.75)]
        let swell = CHHapticParameterCurve(parameterID: .hapticIntensityControl, controlPoints: pts.map { .init(relativeTime: $0.0 * t, value: $0.1) }, relativeTime: 0)
        held = try? e.makePlayer(with: CHHapticPattern(events: [hum], parameterCurves: [swell])); try? held?.start(atTime: 0)
    }
    func release() { try? held?.stop(atTime: 0); held = nil }
    /// The page asks in milliseconds, as browsers do. A list of them is a landing.
    func play(_ p: [Double]) {
        release()
        if p.count > 1 { land(); return }
        guard Date().timeIntervalSince(last) > 0.045, let n = p.first else { return }; last = Date()
        if n < 8 { pick.selectionChanged() } else if n < 18 { light.impactOccurred(intensity: 0.75) } else { soft.impactOccurred() }
    }
    private func land() {
        guard let e = ready() else { UINotificationFeedbackGenerator().notificationOccurred(.success); return }
        let P = CHHapticEventParameter.self
        let ev = [CHHapticEvent(eventType: .hapticTransient, parameters: [P.init(parameterID: .hapticIntensity, value: 1), P.init(parameterID: .hapticSharpness, value: 0.35)], relativeTime: 0),
                  CHHapticEvent(eventType: .hapticContinuous, parameters: [P.init(parameterID: .hapticIntensity, value: 0.5), P.init(parameterID: .hapticSharpness, value: 0.05)], relativeTime: 0.03, duration: 0.55)]
        let fade = CHHapticParameterCurve(parameterID: .hapticIntensityControl, controlPoints: [.init(relativeTime: 0, value: 1), .init(relativeTime: 0.58, value: 0)], relativeTime: 0)
        try? e.makePlayer(with: CHHapticPattern(events: ev, parameterCurves: [fade])).start(atTime: 0)
    }
}
