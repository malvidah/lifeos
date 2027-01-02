import Foundation

/// A stretch of time. Two devices can record the same night, so overlaps count once.
struct Span { var a: Date, z: Date
    init(_ a: Date, _ z: Date) { self.a = a; self.z = z }
    static func length(_ l: [Span]) -> Double {
        var n = 0.0, end = Date.distantPast
        for s in l.sorted(by: { $0.a < $1.a }) where s.z > end { n += s.z.timeIntervalSince(max(s.a, end)); end = s.z }
        return n
    }
}
