import Foundation

/// Decides what is worth a notification. Pure: the same picture of today always gives the same plan.
///
/// - Nothing about a habit that's done, resting, or already met for the week.
/// - Habits due around the same time share one notification.
/// - "When I'm late" waits until later than you usually do it.
/// - It plans a week ahead at most. Someone who stops opening Quest stops hearing from it.
struct Reminder: Equatable {
    enum Kind: String { case habit, morning, evening }
    var id: String, kind: Kind, at: Date, day: String, title: String, body: String, habits: [String]
}

enum Planner {
    static let most = 48 // iOS keeps 64 at once; leave room for "Later"
    static let together = 10, grace = 45, guess = 19 * 60, latest = 21 * 60 + 30

    /// The middle of the last two weeks of check-ins, once there are enough to mean something
    static func usual(_ times: [Int]?) -> Int? { guard let t = times?.sorted(), t.count >= 4 else { return nil }; return t[t.count / 2] }
    static func minute(for h: Snapshot.Habit, times: [String: [Int]]) -> Int? {
        if h.rem == "auto" { guard let u = usual(times[h.id]) else { return guess }; return max(u, min(u + grace, latest)) }
        return Day.minute(h.rem)
    }

    static func plan(_ s: Snapshot, times: [String: [Int]] = [:], now: Date = Date()) -> [Reminder] {
        var out: [Reminder] = []; let today = Day.of(now)
        for n in 0..<7 {
            let d = Day.add(today, n); if Day.between(s.day, d) >= 7 { break } // nobody has opened Quest in a week
            let open = s.habits.filter { ["due", "flex"].contains(s.state($0, on: d)) }, due = open.filter { s.state($0, on: d) == "due" }
            // each habit's own reminder
            let own = open.compactMap { h in minute(for: h, times: times).map { (h, $0) } }.sorted { ($0.1, $0.0.name) < ($1.1, $1.0.name) }
            var groups: [(Int, [Snapshot.Habit])] = []
            for (h, m) in own { if let l = groups.last, m - l.0 <= together { groups[groups.count - 1].1.append(h) } else { groups.append((m, [h])) } }
            for (m, hs) in groups {
                let one = hs.count == 1 ? hs[0] : nil
                out.append(Reminder(id: "q.h.\(d).\(m)", kind: .habit, at: Day.date(d, m), day: d, title: one?.name ?? "\(hs.count) habits",
                                    body: one.map { line($0, first: n == 0 && s.day == today, times: times) } ?? names(hs.map(\.name)), habits: hs.map(\.id)))
            }
            // the day ahead
            if let m = Day.minute(s.am) {
                let ts = s.tasks.filter { n == 0 ? $0.due <= d : $0.due == d }
                let parts = [due.isEmpty ? nil : count(due.count, "habit") + ": " + names(due.map(\.name)), ts.isEmpty ? nil : count(ts.count, "task") + ": " + names(ts.map(\.text))].compactMap { $0 }
                if !parts.isEmpty { out.append(Reminder(id: "q.m.\(d)", kind: .morning, at: Day.date(d, m), day: d, title: "Today", body: parts.joined(separator: "\n"), habits: [])) }
            }
            // what's left, if anything, and only for the next few days
            if let m = Day.minute(s.pm), n < 3 {
                let soon = Set(own.filter { $0.1 >= m - 30 }.map(\.0.id)), left = due.filter { !soon.contains($0.id) }
                if !left.isEmpty {
                    let one = left.count == 1 ? left[0] : nil
                    out.append(Reminder(id: "q.e.\(d)", kind: .evening, at: Day.date(d, m), day: d, title: one?.name ?? "\(left.count) left today",
                                        body: one.map { line($0, first: n == 0 && s.day == today, times: [:]) } ?? names(left.map(\.name)), habits: left.map(\.id)))
                }
            }
        }
        return Array(out.filter { $0.at > now }.sorted { ($0.at, $0.id) < ($1.at, $1.id) }.prefix(most))
    }

    /// One short, true thing. Runs are only mentioned for today, because tomorrow's isn't known yet.
    static func line(_ h: Snapshot.Habit, first: Bool, times: [String: [Int]]) -> String {
        if h.need > 0 { return first ? "\(h.got) of \(h.need) this \(h.unit)" : "Still to do this \(h.unit)" }
        if first, h.run >= 3, h.left == 0 { return "\(h.run) in a row, and no freezes left" }
        if h.rem == "auto", let u = usual(times[h.id]) { return "You’re usually done by \(clock(u))" }
        if first, h.run >= 2 { return "\(h.run) in a row so far" }
        return "Still open today"
    }
    static func clock(_ m: Int) -> String { let h = m / 60, r = m % 60; return "\((h + 11) % 12 + 1)" + (r == 0 ? "" : String(format: ":%02d", r)) + (h < 12 ? "am" : "pm") }
    static func count(_ n: Int, _ w: String) -> String { "\(n) \(w)\(n == 1 ? "" : "s")" }
    static func names(_ a: [String]) -> String {
        if a.count > 3 { return a.prefix(2).joined(separator: ", ") + " and \(a.count - 2) more" }
        return a.count < 2 ? a.first ?? "" : a.dropLast().joined(separator: ", ") + " and " + a.last!
    }
}
