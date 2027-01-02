import SwiftUI
import WidgetKit

extension Color {
    init(hex: String) {
        let n = UInt64(hex.trimmingCharacters(in: CharacterSet(charactersIn: "#")), radix: 16) ?? 0x8A8A90
        self.init(.sRGB, red: Double(n >> 16 & 255) / 255, green: Double(n >> 8 & 255) / 255, blue: Double(n & 255) / 255)
    }
    static func paper(_ s: ColorScheme) -> Color { s == .light ? Color(hex: "#F6F4F0") : Color(hex: "#0A0A0A") }
}

/// Quest's circle: a soft light that's on when the thing is done and only a shade when it isn't
struct Glow: View {
    var color: String, on: Bool
    @Environment(\.colorScheme) private var scheme
    @Environment(\.widgetRenderingMode) private var mode
    var body: some View {
        GeometryReader { g in
            let d = min(g.size.width, g.size.height), c = Color(hex: color), off = scheme == .light ? Color(hex: "#B4B0AD").opacity(0.42) : Color(hex: "#5C5C64").opacity(0.5)
            ZStack {
                if mode != .fullColor { Circle().fill(.primary.opacity(on ? 0.9 : 0.16)).padding(d * 0.12) }
                else {
                    Circle().fill(RadialGradient(colors: on ? [c.opacity(0.95), c.opacity(0.72), c.opacity(0)] : [off, off.opacity(0.55), off.opacity(0)], center: .center, startRadius: 0, endRadius: d * 0.5))
                    if on { Circle().fill(RadialGradient(colors: [.white.opacity(scheme == .light ? 0.35 : 0.42), .white.opacity(0)], center: UnitPoint(x: 0.42, y: 0.38), startRadius: 0, endRadius: d * 0.3)) }
                }
            }.frame(width: g.size.width, height: g.size.height)
        }
    }
}

struct Orb: View {
    var h: Snapshot.Habit, on: Bool, size: CGFloat = 13
    var body: some View {
        Button(intent: TickIntent(kind: "habit", item: h.id, on: !on)) {
            ZStack {
                Glow(color: h.color, on: on)
                Text(h.name).font(.system(size: size, weight: .semibold)).multilineTextAlignment(.center).lineLimit(3).minimumScaleFactor(0.7).foregroundStyle(.primary.opacity(on ? 1 : 0.72)).padding(.horizontal, 6)
            }.contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(h.name).accessibilityValue(on ? "Done" : "Not done")
    }
}

struct Entry: TimelineEntry {
    var date: Date, s: Snapshot?, pick: String? = nil
    var day: String { Day.of(date) }
    static let sample: Entry = {
        let c = ["#E8917A", "#6BAED6", "#B89ACD", "#7EBEA3", "#E8B87A", "#78BFB8"], n = ["Read", "Move", "Journal", "Stretch", "Call someone", "Sleep 8 hours"]
        let hs = n.indices.map { i in Snapshot.Habit(id: "s\(i)", name: n[i], color: c[i], week: (0..<7).map { ($0 + i) % 4 != 0 || $0 == 6 && i < 3 }, plan: [i < 3 ? "done" : "due"] + Array(repeating: "due", count: 7), run: 6) }
        return Entry(date: Date(), s: Snapshot(day: Day.today, habits: hs, tasks: [.init(id: "t", text: "Book the train", due: Day.today), .init(id: "u", text: "Water the plants", due: Day.today)]))
    }()
}

/// How many are done, of what today asks for
struct Tally { var done: Int, all: Int
    init(_ e: Entry) { let t = e.s?.today(e.day) ?? []; all = t.count; done = t.filter { e.s!.done($0, on: e.day) }.count }
}

struct Quiet: View { var text: String; var body: some View { Text(text).font(.system(size: 15, weight: .medium)).foregroundStyle(.secondary).multilineTextAlignment(.center).frame(maxWidth: .infinity, maxHeight: .infinity) } }

struct TodayView: View {
    var e: Entry, family: WidgetFamily
    /// open ones first, so the next thing to do is always in reach
    private func pick(_ n: Int) -> [Snapshot.Habit] { guard let s = e.s else { return [] }; let t = s.today(e.day); return Array((t.filter { !s.done($0, on: e.day) } + t.filter { s.done($0, on: e.day) }).prefix(n)) }
    private func grid(_ hs: [Snapshot.Habit], _ cols: Int, _ size: CGFloat) -> some View {
        VStack(spacing: 2) { ForEach(0..<max(1, (hs.count + cols - 1) / cols), id: \.self) { r in
            HStack(spacing: 2) { ForEach(hs[min(r * cols, hs.count)..<min((r + 1) * cols, hs.count)]) { h in Orb(h: h, on: e.s!.done(h, on: e.day), size: size) } } } }
    }
    var body: some View {
        let hs = pick(family == .systemSmall ? 4 : family == .systemMedium ? 4 : 6), ts = e.s?.tasksOpen(e.day) ?? []
        if e.s == nil { Quiet(text: "Open Quest to start") }
        else if hs.isEmpty && (ts.isEmpty || family != .systemLarge) { Quiet(text: "Nothing today") }
        else if family == .systemSmall { grid(hs, hs.count > 2 ? 2 : 1, hs.count > 2 ? 11 : 13) }
        else if family == .systemMedium { grid(hs, max(1, hs.count), 13) }
        else {
            VStack(alignment: .leading, spacing: 10) {
                if !hs.isEmpty { grid(hs, 3, 13).frame(maxHeight: .infinity) }
                if !ts.isEmpty { VStack(alignment: .leading, spacing: 9) { ForEach(ts.prefix(hs.isEmpty ? 8 : 3)) { t in
                    Button(intent: TickIntent(kind: "task", item: t.id, on: true)) {
                        HStack(spacing: 11) { Circle().strokeBorder(.secondary, lineWidth: 1.5).frame(width: 19, height: 19); Text(t.text).font(.system(size: 15, weight: .medium)).lineLimit(1); Spacer(minLength: 0) }.contentShape(Rectangle())
                    }.buttonStyle(.plain).accessibilityLabel("Complete \(t.text)") } }.padding(.horizontal, 4) }
            }
        }
    }
}

struct HabitView: View {
    var e: Entry
    var body: some View {
        if let s = e.s, let h = s.habits.first(where: { $0.id == e.pick }) ?? s.habits.first {
            VStack(spacing: 6) {
                Orb(h: h, on: s.done(h, on: e.day), size: 15)
                HStack(spacing: 7) { ForEach(Array(s.dots(h, on: e.day).enumerated()), id: \.offset) { _, on in Circle().fill(on ? Color(hex: h.color) : Color.primary.opacity(0.16)).frame(width: 6, height: 6) } }.accessibilityHidden(true)
            }.widgetURL(URL(string: "questapp://habits/\(h.id)"))
        } else { Quiet(text: "Open Quest to start") }
    }
}

struct LockView: View {
    var e: Entry, family: WidgetFamily
    var body: some View {
        let t = Tally(e), left = e.s?.open(e.day) ?? []
        switch family {
        case .accessoryCircular:
            Gauge(value: Double(t.done), in: 0...Double(max(1, t.all))) { Image(systemName: "circle.fill") } currentValueLabel: { if t.all > 0, t.done == t.all { Image(systemName: "checkmark") } else { Text("\(t.all - t.done)") } }
                .gaugeStyle(.accessoryCircularCapacity).accessibilityLabel("\(t.done) of \(t.all) habits done")
        case .accessoryInline: Text(t.all == 0 ? "Nothing today" : left.isEmpty ? "All done today" : left.count == 1 ? left[0].name : "\(left.count) habits left")
        default:
            VStack(alignment: .leading, spacing: 2) {
                Text(t.all == 0 ? "Nothing today" : left.isEmpty ? "All done today" : "\(left.count) left today").font(.headline).widgetAccentable()
                ForEach(left.prefix(2)) { Text($0.name).font(.subheadline).foregroundStyle(.secondary).lineLimit(1) }
            }.frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}
