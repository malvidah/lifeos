import HealthKit

/// Ticks habits that Apple Health can vouch for. Numbers are compared on the phone and never leave it; only the check-in does.
@MainActor final class Health {
    static let shared = Health()
    static var available: Bool { HKHealthStore.isHealthDataAvailable() }
    private let store = HKHealthStore(), keep = UserDefaults.standard
    private var busy = false, watching = Set<String>()

    private func type(_ k: String) -> HKSampleType? {
        switch k {
        case "steps": HKQuantityType(.stepCount)
        case "exercise": HKQuantityType(.appleExerciseTime)
        case "workout": HKObjectType.workoutType()
        case "mindful": HKCategoryType(.mindfulSession)
        case "sleep": HKCategoryType(.sleepAnalysis)
        default: nil
        }
    }
    func ask(_ k: String) async {
        guard Self.available, let t = type(k) else { return }
        try? await store.requestAuthorization(toShare: [], read: [t]); watch(); await lookNow()
    }
    /// Hear about new samples, even while Quest is closed
    func watch() {
        guard Self.available else { return }
        for k in Set((Store.snapshot?.habits ?? []).compactMap { $0.hk?.t }).subtracting(watching) {
            guard let t = type(k) else { continue }; watching.insert(k)
            store.execute(HKObserverQuery(sampleType: t, predicate: nil) { _, finish, _ in Task { await Health.shared.lookNow(); finish() } })
            store.enableBackgroundDelivery(for: t, frequency: k == "steps" ? .hourly : .immediate) { _, _ in }
        }
    }
    func look() { watch(); Task { await lookNow() } }
    func forget() { keep.removeObject(forKey: "health-ticked"); store.disableAllBackgroundDelivery { _, _ in }; watching = [] }

    /// Today and the two days before, for anything that arrived late. Each is only ever ticked once, so undoing one sticks.
    func lookNow() async {
        guard Self.available, !busy, let s = Store.snapshot else { return }; busy = true; defer { busy = false }
        var ticked = keep.stringArray(forKey: "health-ticked") ?? []
        for h in s.habits { guard let hk = h.hk else { continue }
            for n in [0, -1, -2] { let d = Day.add(Day.today, n), key = "\(h.id)|\(d)"
                if ticked.contains(key) || ["done", "rest"].contains(s.state(h, on: d)) { continue }
                if await amount(hk.t, d) >= hk.n { ticked.append(key); keep.set(Array(ticked.suffix(400)), forKey: "health-ticked"); Store.tick("habit", h.id, on: true, day: d) }
            }
        }
    }
    private func amount(_ k: String, _ d: String) async -> Double {
        let a = Day.date(d), z = Day.date(Day.add(d, 1))
        switch k {
        case "steps": return await sum(.stepCount, .count(), a, z)
        case "exercise": return await sum(.appleExerciseTime, .minute(), a, z)
        case "workout": return await samples(HKObjectType.workoutType(), a, z).compactMap { ($0 as? HKWorkout)?.duration }.reduce(0, +) / 60
        case "mindful": return Span.length(await samples(HKCategoryType(.mindfulSession), a, z).map { Span($0.startDate, $0.endDate) }) / 60
        case "sleep": // the night that ended on this day, 6pm to 6pm
            let asleep = Set(HKCategoryValueSleepAnalysis.allAsleepValues.map(\.rawValue)), from = Day.date(Day.add(d, -1), 18 * 60), to = Day.date(d, 18 * 60)
            return Span.length(await samples(HKCategoryType(.sleepAnalysis), from, to).compactMap { $0 as? HKCategorySample }.filter { asleep.contains($0.value) }.map { Span($0.startDate, $0.endDate) }) / 3600
        default: return 0
        }
    }
    private func sum(_ id: HKQuantityTypeIdentifier, _ u: HKUnit, _ a: Date, _ z: Date) async -> Double {
        let q = HKStatisticsQueryDescriptor(predicate: .quantitySample(type: HKQuantityType(id), predicate: HKQuery.predicateForSamples(withStart: a, end: z, options: .strictStartDate)), options: .cumulativeSum)
        return (try? await q.result(for: store))?.sumQuantity()?.doubleValue(for: u) ?? 0
    }
    private func samples(_ t: HKSampleType, _ a: Date, _ z: Date) async -> [HKSample] {
        await withCheckedContinuation { c in store.execute(HKSampleQuery(sampleType: t, predicate: HKQuery.predicateForSamples(withStart: a, end: z, options: .strictStartDate), limit: HKObjectQueryNoLimit, sortDescriptors: nil) { _, r, _ in c.resume(returning: r ?? []) }) }
    }
}
