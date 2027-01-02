import AppIntents

struct CheckIn: AppIntent {
    static var title: LocalizedStringResource = "Check in a habit"
    static var description = IntentDescription("Marks a habit as done today.")
    @Parameter(title: "Habit", requestValueDialog: "Which habit?") var habit: HabitEntity
    static var parameterSummary: some ParameterSummary { Summary("Check in \(\.$habit)") }
    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard let s = Store.snapshot, let h = s.habits.first(where: { $0.id == habit.id }) else { return .result(dialog: "Open Quest once, then try again.") }
        if s.done(h, on: Day.today) { return .result(dialog: "\(h.name) is already done today.") }
        Store.tick("habit", h.id, on: true)
        let left = Store.snapshot?.open(Day.today).filter { Store.snapshot?.state($0, on: Day.today) == "due" }.count ?? 0
        return .result(dialog: left == 0 ? "Done. That’s everything for today." : "Done. \(left) left today.")
    }
}
struct WhatsLeft: AppIntent {
    static var title: LocalizedStringResource = "What’s left today"
    static var description = IntentDescription("Says which habits and tasks are still open.")
    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard let s = Store.snapshot else { return .result(dialog: "Open Quest once, then try again.") }
        let d = Day.today, hs = s.open(d).filter { s.state($0, on: d) == "due" }.map(\.name), ts = s.tasksOpen(d).map(\.text)
        if hs.isEmpty, ts.isEmpty { return .result(dialog: "Nothing. You’re done for today.") }
        let say = [hs.isEmpty ? nil : Planner.names(hs), ts.isEmpty ? nil : Planner.count(ts.count, "task") + ": " + Planner.names(ts)].compactMap { $0 }.joined(separator: ". ")
        return .result(dialog: "\(say).")
    }
}
struct QuestShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: CheckIn(), phrases: ["Check in \(\.$habit) in \(.applicationName)", "Check in a habit in \(.applicationName)", "I did \(\.$habit) in \(.applicationName)"], shortTitle: "Check in", systemImageName: "checkmark.circle")
        AppShortcut(intent: WhatsLeft(), phrases: ["What’s left in \(.applicationName)", "What’s left today in \(.applicationName)"], shortTitle: "What’s left", systemImageName: "circle.dashed")
    }
}
