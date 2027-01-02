import Foundation

/// A small picture of today. The page (public/quest/index.html, natState) writes it; widgets, reminders and Siri read it.
struct Snapshot: Codable, Equatable {
    struct Habit: Codable, Equatable, Identifiable {
        struct Health: Codable, Equatable { var t: String; var n: Double }
        var id: String, name: String, color: String
        /// the seven days ending with `Snapshot.day`
        var week: [Bool]
        /// from `Snapshot.day` on. done, due (needed that day), flex (any day will do), met (enough this week), rest
        var plan: [String]
        var run = 0, left = 0, need = 0, got = 0
        var unit = "day"
        /// "08:30", "auto" (only when later than usual) or nothing
        var rem: String?
        var hk: Health?
    }
    struct Task: Codable, Equatable, Identifiable { var id: String, text: String, due: String }
    struct Goal: Codable, Equatable, Identifiable { var id: String, name: String, color: String; var count: Double; var target: Double }
    var v = 1
    var day: String
    var habits: [Habit] = [], tasks: [Task] = [], goals: [Goal] = []
    var am: String?, pm: String?
    /// Quest's own appearance: dark, light, or auto to follow the phone
    var look: String?

    func state(_ h: Habit, on d: String) -> String {
        let i = Day.between(day, d)
        if i >= 0, i < h.plan.count { return h.plan[i] }
        if i < 0, h.week.count + i - 1 >= 0 { return h.week[h.week.count + i - 1] ? "done" : "flex" }
        return "flex"
    }
    func done(_ h: Habit, on d: String) -> Bool { state(h, on: d) == "done" }
    /// what today asks for: done ones, and ones that could still be done
    func today(_ d: String) -> [Habit] { habits.filter { !["rest", "met"].contains(state($0, on: d)) } }
    func open(_ d: String) -> [Habit] { today(d).filter { !done($0, on: d) } }
    func tasksOpen(_ d: String) -> [Task] { tasks.filter { $0.due <= d } }
    /// the last seven days as of `d`, oldest first
    func dots(_ h: Habit, on d: String) -> [Bool] { (-6...0).map { done(h, on: Day.add(d, $0)) } }

    mutating func apply(_ op: Op) {
        if op.k == "task" { if op.on { tasks.removeAll { $0.id == op.id } }; return }
        guard let n = habits.firstIndex(where: { $0.id == op.id }) else { return }
        let i = Day.between(day, op.d); var h = habits[n]
        if i >= 0, i < h.plan.count, (h.plan[i] == "done") != op.on {
            h.plan[i] = op.on ? "done" : "due"
            if i == 0, let l = h.week.indices.last { h.week[l] = op.on }
            let by = op.on ? 1 : -1
            h.got = max(0, h.got + by)
            if h.need == 0 { h.run = max(0, h.run + by) }
            else if h.got >= h.need { for k in h.plan.indices where k > i && ["flex", "due"].contains(h.plan[k]) { h.plan[k] = "met" } }
        } else if i < 0, h.week.count + i - 1 >= 0 { h.week[h.week.count + i - 1] = op.on }
        habits[n] = h
    }
}

/// A tick made outside the page, waiting to be handed to it.
struct Op: Codable, Equatable { var k: String, id: String, d: String, on: Bool }

/// Days as the page writes them, "2027-01-02", in the phone's own time zone.
enum Day {
    static var cal: Calendar { var c = Calendar(identifier: .gregorian); c.timeZone = .current; return c }
    static func of(_ t: Date) -> String { let c = cal.dateComponents([.year, .month, .day], from: t); return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!) }
    static var today: String { of(Date()) }
    static func date(_ s: String, _ minute: Int = 0) -> Date {
        let p = s.split(separator: "-").compactMap { Int($0) }; guard p.count == 3 else { return .distantPast }
        return cal.date(from: DateComponents(year: p[0], month: p[1], day: p[2], hour: minute / 60, minute: minute % 60)) ?? .distantPast
    }
    static func add(_ s: String, _ n: Int) -> String { of(cal.date(byAdding: .day, value: n, to: date(s, 720))!) }
    static func between(_ a: String, _ b: String) -> Int { cal.dateComponents([.day], from: cal.startOfDay(for: date(a, 720)), to: cal.startOfDay(for: date(b, 720))).day ?? 0 }
    static func minute(_ hm: String?) -> Int? { guard let p = hm?.split(separator: ":"), p.count == 2, let h = Int(p[0]), let m = Int(p[1]), (0..<24).contains(h), (0..<60).contains(m) else { return nil }; return h * 60 + m }
    static func minute(of t: Date) -> Int { let c = cal.dateComponents([.hour, .minute], from: t); return c.hour! * 60 + c.minute! }
}
