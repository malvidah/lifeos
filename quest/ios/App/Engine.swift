import UIKit
import UserNotifications
import WidgetKit

/// Keeps everything outside the page in step with it: widgets, reminders, Apple Health.
@MainActor final class Engine {
    static let shared = Engine()
    private var work: Task<Void, Never>?

    func start() {
        Notices.register()
        Store.changed = { Task { @MainActor in Engine.shared.ticked() } }
        Health.shared.watch()
    }
    /// The page says what today looks like
    func heard(_ s: Snapshot) { Store.save(s); refresh(); Health.shared.look(); Page.shared.hand() }
    /// Something was ticked outside the page
    func ticked() { refresh(); Page.shared.hand() }
    func awake() { Page.shared.hand(); refresh(); Health.shared.look() }
    func forget() { Store.forget(); Health.shared.forget(); refresh() }

    private func refresh() {
        WidgetCenter.shared.reloadAllTimelines()
        work?.cancel()
        work = Task { try? await Task.sleep(for: .milliseconds(300)); if !Task.isCancelled { await Notices.plan() } }
    }
    /// In the background, now and then: look at Health, and plan the next days
    func quietly() async { await Health.shared.lookNow(); await Notices.plan(); WidgetCenter.shared.reloadAllTimelines() }
}

enum Notices {
    static let done = "done", later = "later"
    private static var center: UNUserNotificationCenter { .current() }

    static func register() {
        let wait = UNNotificationAction(identifier: later, title: "In an hour", icon: UNNotificationActionIcon(systemImageName: "clock"))
        let one = UNNotificationAction(identifier: done, title: "Done", icon: UNNotificationActionIcon(systemImageName: "checkmark"))
        let all = UNNotificationAction(identifier: done, title: "All done", icon: UNNotificationActionIcon(systemImageName: "checkmark"))
        center.setNotificationCategories([
            UNNotificationCategory(identifier: "one", actions: [one, wait], intentIdentifiers: []),
            UNNotificationCategory(identifier: "many", actions: [all, wait], intentIdentifiers: []),
        ])
    }
    /// "denied", "ok", or "" when nobody has been asked
    static func status() async -> String {
        switch await center.notificationSettings().authorizationStatus { case .denied: "denied"; case .notDetermined: ""; default: "ok" }
    }
    /// Asked for when someone sets their first reminder, never before
    static func ask() async -> String { _ = try? await center.requestAuthorization(options: [.alert, .sound]); await plan(); return await status() }

    static func plan() async {
        guard await status() == "ok" else { return }
        let s = Store.snapshot, want = s.map { Planner.plan($0, times: Store.times) } ?? []
        let has = await center.pendingNotificationRequests()
        center.removePendingNotificationRequests(withIdentifiers: has.map(\.identifier).filter { $0.hasPrefix("q.") })
        for r in want {
            let c = UNMutableNotificationContent(); c.title = r.title; c.body = r.body; c.sound = .default; c.threadIdentifier = r.kind.rawValue
            c.userInfo = ["habits": r.habits, "day": r.day]; c.categoryIdentifier = r.habits.isEmpty ? "" : r.habits.count == 1 ? "one" : "many"
            let at = Day.cal.dateComponents([.year, .month, .day, .hour, .minute], from: r.at)
            try? await center.add(UNNotificationRequest(identifier: r.id, content: c, trigger: UNCalendarNotificationTrigger(dateMatching: at, repeats: false)))
        }
        // one about something that's since been done has nothing left to say
        guard let s else { center.removeAllPendingNotificationRequests(); center.removeAllDeliveredNotifications(); return }
        func stale(_ c: UNNotificationContent) -> Bool {
            guard let ids = c.userInfo["habits"] as? [String], !ids.isEmpty, let d = c.userInfo["day"] as? String else { return false }
            return ids.allSatisfy { id in s.habits.first { $0.id == id }.map { ["done", "met"].contains(s.state($0, on: d)) } ?? true }
        }
        center.removePendingNotificationRequests(withIdentifiers: has.filter { $0.identifier.hasPrefix("later.") && stale($0.content) }.map(\.identifier))
        center.removeDeliveredNotifications(withIdentifiers: await center.deliveredNotifications().filter { stale($0.request.content) }.map(\.request.identifier))
    }
    static func again(_ c: UNNotificationContent) async {
        try? await center.add(UNNotificationRequest(identifier: "later.\(UUID().uuidString)", content: c, trigger: UNTimeIntervalNotificationTrigger(timeInterval: 3600, repeats: false)))
    }
}
