import Foundation

/// What the app and its widgets share, in a folder both can reach. Each may run at any moment, so every change takes a lock.
enum Store {
    static let group = "group.app.questquestquest"
    nonisolated(unsafe) static var root: URL = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
        ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    /// Called after a tick made here. The app sets it; in the widget's own process it stays empty.
    nonisolated(unsafe) static var changed: (() -> Void)?

    private static func read<T: Decodable>(_ f: String, _ t: T.Type) -> T? { (try? Data(contentsOf: root.appendingPathComponent(f))).flatMap { try? JSONDecoder().decode(t, from: $0) } }
    private static func write<T: Encodable>(_ f: String, _ v: T) {
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try? JSONEncoder().encode(v).write(to: root.appendingPathComponent(f), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
    private static func alone<T>(_ f: () -> T) -> T {
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        let fd = open(root.appendingPathComponent("lock").path, O_CREAT | O_RDWR, 0o600)
        if fd >= 0 { flock(fd, LOCK_EX) }
        defer { if fd >= 0 { flock(fd, LOCK_UN); close(fd) } }
        return f()
    }

    static var snapshot: Snapshot? { read("today.json", Snapshot.self) }
    static var waiting: [Op] { read("waiting.json", [Op].self) ?? [] }
    /// minutes of the day each habit was checked in at, newest last
    static var times: [String: [Int]] { read("times.json", [String: [Int]].self) ?? [:] }

    /// The page's view of things. Ticks it hasn't been told about yet are kept on top.
    @discardableResult static func save(_ s: Snapshot, now: Date = Date()) -> Snapshot {
        alone {
            let was = read("today.json", Snapshot.self)
            var new = s; for o in read("waiting.json", [Op].self) ?? [] { new.apply(o) }
            learn(from: was, to: new, now: now); write("today.json", new); return new
        }
    }
    static func tick(_ k: String, _ id: String, on: Bool, day: String? = nil, now: Date = Date()) {
        alone {
            let op = Op(k: k, id: id, d: day ?? Day.of(now), on: on)
            var w = read("waiting.json", [Op].self) ?? []
            w.removeAll { $0.k == k && $0.id == id && $0.d == op.d }; w.append(op); write("waiting.json", w)
            if let was = read("today.json", Snapshot.self) { var s = was; s.apply(op); learn(from: was, to: s, now: now); write("today.json", s) }
        }
        changed?()
    }
    /// The page has taken these.
    static func taken(_ ops: [Op]) { alone { write("waiting.json", (read("waiting.json", [Op].self) ?? []).filter { !ops.contains($0) }) } }
    static func forget() { alone { for f in ["today.json", "waiting.json", "times.json"] { try? FileManager.default.removeItem(at: root.appendingPathComponent(f)) } } }

    /// Remember when in the day each habit gets done, so "When I'm late" knows what late means. Stays on this phone.
    private static func learn(from was: Snapshot?, to new: Snapshot, now: Date) {
        guard let was, was.day == new.day, new.day == Day.of(now) else { return }
        var t = read("times.json", [String: [Int]].self) ?? [:], any = false
        for h in new.habits where new.done(h, on: new.day) {
            guard let o = was.habits.first(where: { $0.id == h.id }), !was.done(o, on: new.day) else { continue }
            t[h.id] = Array(((t[h.id] ?? []) + [Day.minute(of: now)]).suffix(14)); any = true
        }
        if any { write("times.json", t) }
    }
}
