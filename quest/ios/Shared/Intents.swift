import AppIntents
import WidgetKit

/// A tap on a widget's circle. iOS runs this kind of intent inside the app, without opening it, so the reminder for it goes too.
struct TickIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Check in"
    static var isDiscoverable = false
    @Parameter(title: "Kind") var kind: String
    @Parameter(title: "Item") var item: String
    @Parameter(title: "Done") var on: Bool
    init() {}
    init(kind: String, item: String, on: Bool) { self.kind = kind; self.item = item; self.on = on }
    func perform() async throws -> some IntentResult { Store.tick(kind, item, on: on); return .result() }
}

struct HabitEntity: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Habit"
    static var defaultQuery = HabitQuery()
    var id: String
    var name: String
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}
struct HabitQuery: EntityStringQuery {
    private var all: [HabitEntity] { (Store.snapshot?.habits ?? []).map { HabitEntity(id: $0.id, name: $0.name) } }
    func entities(for ids: [String]) async throws -> [HabitEntity] { all.filter { ids.contains($0.id) } }
    func entities(matching s: String) async throws -> [HabitEntity] { all.filter { $0.name.localizedCaseInsensitiveContains(s) } }
    func suggestedEntities() async throws -> [HabitEntity] { all }
    func defaultResult() async -> HabitEntity? { all.first }
}
