import AVFoundation
import BackgroundTasks
import UIKit
import UserNotifications

@main
final class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    static let refresh = "app.questquestquest.refresh"

    func application(_ app: UIApplication, didFinishLaunchingWithOptions _: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Quest's sounds sit under whatever is already playing, and the silent switch silences them
        try? AVAudioSession.sharedInstance().setCategory(.ambient, options: .mixWithOthers)
        Engine.shared.start()
        UNUserNotificationCenter.current().delegate = self
        BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.refresh, using: .main) { task in
            Self.bookRefresh()
            let work = Task { await Engine.shared.quietly(); task.setTaskCompleted(success: !Task.isCancelled) }
            task.expirationHandler = { work.cancel() }
        }
        return true
    }
    func application(_ app: UIApplication, configurationForConnecting s: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let c = UISceneConfiguration(name: "Main", sessionRole: s.role); c.delegateClass = SceneDelegate.self; return c
    }
    static func bookRefresh() {
        let r = BGAppRefreshTaskRequest(identifier: refresh); r.earliestBeginDate = Date(timeIntervalSinceNow: 4 * 3600)
        try? BGTaskScheduler.shared.submit(r)
    }

    // While Quest is open it can show what's left itself
    func userNotificationCenter(_: UNUserNotificationCenter, willPresent n: UNNotification) async -> UNNotificationPresentationOptions { [.list] }
    func userNotificationCenter(_: UNUserNotificationCenter, didReceive r: UNNotificationResponse) async {
        let n = r.notification.request.content, habits = n.userInfo["habits"] as? [String] ?? [], day = n.userInfo["day"] as? String
        switch r.actionIdentifier {
        case Notices.done: await MainActor.run { habits.forEach { Store.tick("habit", $0, on: true, day: day) } }
        case Notices.later: await Notices.again(n)
        case UNNotificationDefaultActionIdentifier: await MainActor.run { Router.go(Router.Place(tab: "habits", id: habits.count == 1 ? habits[0] : nil)) }
        default: break
        }
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo _: UISceneSession, options o: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let w = UIWindow(windowScene: scene); w.rootViewController = Page.shared; w.makeKeyAndVisible(); window = w
        if let u = o.urlContexts.first?.url { Router.open(u) }
        if let q = o.shortcutItem { Router.open(q) }
    }
    func scene(_: UIScene, openURLContexts c: Set<UIOpenURLContext>) { if let u = c.first?.url { Router.open(u) } }
    func windowScene(_: UIWindowScene, performActionFor q: UIApplicationShortcutItem) async -> Bool { Router.open(q); return true }
    func sceneDidBecomeActive(_: UIScene) { Engine.shared.awake() }
    func sceneDidEnterBackground(_: UIScene) { AppDelegate.bookRefresh() }
}

/// Where a tap outside the app should land inside it
@MainActor enum Router {
    struct Place { var tab: String, id: String?, add = false }
    static func go(_ p: Place) { Page.shared.visit(p) }
    static func open(_ q: UIApplicationShortcutItem) { go(Place(tab: q.type, id: nil, add: true)) }
    /// questapp://habits/<id>, questapp://paid?id=<checkout>
    static func open(_ u: URL) {
        guard u.scheme == "questapp", let h = u.host else { return }
        if h == "paid" { Page.shared.paid(URLComponents(url: u, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "id" }?.value); return }
        if ["habits", "tasks", "goals", "journal", "cal"].contains(h) { go(Place(tab: h, id: u.pathComponents.dropFirst().first)) }
    }
}
