import AppIntents
import SwiftUI
import WidgetKit

/// Now, and again when the day turns
private func line(_ pick: String? = nil) -> Timeline<Entry> {
    let now = Date(), s = Store.snapshot, next = Day.date(Day.add(Day.of(now), 1))
    return Timeline(entries: [Entry(date: now, s: s, pick: pick), Entry(date: next, s: s, pick: pick)], policy: .after(next.addingTimeInterval(3600)))
}
struct TodayProvider: TimelineProvider {
    func placeholder(in _: Context) -> Entry { .sample }
    func getSnapshot(in c: Context, completion: @escaping (Entry) -> Void) { completion(c.isPreview && Store.snapshot == nil ? .sample : Entry(date: Date(), s: Store.snapshot)) }
    func getTimeline(in _: Context, completion: @escaping (Timeline<Entry>) -> Void) { completion(line()) }
}
struct PickHabit: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Habit"
    @Parameter(title: "Habit") var habit: HabitEntity?
}
struct HabitProvider: AppIntentTimelineProvider {
    func placeholder(in _: Context) -> Entry { .sample }
    func snapshot(for p: PickHabit, in c: Context) async -> Entry { c.isPreview && Store.snapshot == nil ? .sample : Entry(date: Date(), s: Store.snapshot, pick: p.habit?.id) }
    func timeline(for p: PickHabit, in _: Context) async -> Timeline<Entry> { line(p.habit?.id) }
}
private struct Paper<V: View>: View { @Environment(\.colorScheme) var scheme; var v: V; var body: some View { v.containerBackground(for: .widget) { Color.paper(scheme) } } }
private struct Sized: View { @Environment(\.widgetFamily) var f; var e: Entry, lock = false; var body: some View { if lock { LockView(e: e, family: f).widgetURL(URL(string: "questapp://habits")) } else { TodayView(e: e, family: f).widgetURL(URL(string: "questapp://habits")) } } }

struct TodayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "today", provider: TodayProvider()) { Paper(v: Sized(e: $0)) }
            .configurationDisplayName("Today").description("Your habits. Tap one to check in.").supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}
struct HabitWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "habit", intent: PickHabit.self, provider: HabitProvider()) { Paper(v: HabitView(e: $0)) }
            .configurationDisplayName("One habit").description("A single habit and its last seven days.").supportedFamilies([.systemSmall])
    }
}
struct LockWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "lock", provider: TodayProvider()) { e in Sized(e: e, lock: true).containerBackground(.clear, for: .widget) }
            .configurationDisplayName("Left today").description("What’s still open.").supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}
@main struct QuestWidgets: WidgetBundle { var body: some Widget { TodayWidget(); HabitWidget(); LockWidget() } }
