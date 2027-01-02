import XCTest

/// Opens the real app on a simulator against a small local server (serve.py), with no account.
final class QuestUITests: XCTestCase {
    private func shot(_ n: String) { let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); a.name = n; a.lifetime = .keepAlways; add(a) }
    func testFirstDay() {
        continueAfterFailure = false
        let app = XCUIApplication(); app.launchEnvironment["QUEST_URL"] = "http://localhost:8787/"; app.launch()
        let w = app.webViews.firstMatch, start = w.buttons["Start without an account"]
        XCTAssertTrue(start.waitForExistence(timeout: 60)); XCTAssertTrue(w.buttons["Continue with Apple"].exists); shot("1-gate"); start.tap()
        let add = w.buttons["Add a habit"].firstMatch; XCTAssertTrue(add.waitForExistence(timeout: 20)); add.tap()
        let box = w.textViews.firstMatch; XCTAssertTrue(box.waitForExistence(timeout: 10)); box.typeText("Read every day at 9pm\n")
        let ask = XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts.buttons["Allow"]
        XCTAssertTrue(ask.waitForExistence(timeout: 15), "setting a reminder asks to send notifications"); shot("2-ask"); ask.tap()
        sleep(2); shot("3-habit")
        let hold = w.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Read,' AND label CONTAINS 'hold to check in'")).firstMatch
        XCTAssertTrue(hold.waitForExistence(timeout: 10)); hold.press(forDuration: 1.4)
        XCTAssertTrue(w.buttons.matching(NSPredicate(format: "label CONTAINS 'Hold to undo'")).firstMatch.waitForExistence(timeout: 10), "a hold checks it in"); shot("4-done")
        sleep(3); app.terminate(); app.launch(); sleep(4); shot("5-again")
        XCTAssertTrue(w.buttons.matching(NSPredicate(format: "label CONTAINS 'Hold to undo'")).firstMatch.waitForExistence(timeout: 20), "it's still there next time")
    }

    private let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    private func open(adding text: String) -> XCUIElement {
        let app = XCUIApplication(); app.launchEnvironment["QUEST_URL"] = "http://localhost:8787/"; app.launch()
        let w = app.webViews.firstMatch, start = w.buttons["Start without an account"]
        let add = w.buttons["Add a habit"].firstMatch, by = Date().addingTimeInterval(90)
        while !add.isHittable, Date() < by { if start.exists, start.isHittable { start.tap() }; sleep(1) }
        if !add.isHittable { shot("0-stuck") }; XCTAssertTrue(add.isHittable); add.tap()
        let box = w.textViews.firstMatch; XCTAssertTrue(box.waitForExistence(timeout: 10)); box.typeText(text); shot("6-a-typed"); box.typeText("\n")
        let ask = home.alerts.buttons["Allow"]; if ask.waitForExistence(timeout: 6) { ask.tap() }
        sleep(3); shot("6-b-added"); let name = String(text.prefix { $0 != " " }); print("WIDGET buttons \(w.buttons.allElementsBoundByIndex.map(\.label).filter { $0.contains("hold") })")
        XCTAssertTrue(w.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch.exists, "\(name) was added"); return w
    }
    private func done(_ w: XCUIElement, _ n: String) -> Bool { w.buttons.matching(NSPredicate(format: "label BEGINSWITH %@ AND label CONTAINS 'done'", n)).firstMatch.waitForExistence(timeout: 25) }

    /// A reminder really arrives, and Done on it really checks the habit in
    func testReminderArrives() {
        continueAfterFailure = false
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "h:mma"
        let at = Date().addingTimeInterval(150), w = open(adding: "Stretch every day at \(f.string(from: at).lowercased())"); XCUIDevice.shared.press(.home)
        // it rings on the minute; the banner stays for about five seconds
        let ring = Calendar.current.dateInterval(of: .minute, for: at)!.start; sleep(UInt32(max(1, ring.timeIntervalSinceNow - 2)))
        let note = home.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Stretch'")).firstMatch
        while !note.exists, Date() < ring.addingTimeInterval(45) { usleep(300_000) }
        print("WIDGET reminder \(note.exists) at \(Date().timeIntervalSince(ring))s after the minute"); shot("6-reminder")
        XCTAssertTrue(note.exists); note.press(forDuration: 1.6)
        let b = home.buttons["Done"]; XCTAssertTrue(b.waitForExistence(timeout: 10)); sleep(1); shot("7-actions"); b.tap(); sleep(3)
        XCUIApplication().activate(); XCTAssertTrue(done(w, "Stretch"), "Done on the notification checks it in"); shot("8-after")
        let app = XCUIApplication(); app.terminate(); app.launch(); XCTAssertTrue(done(w, "Stretch"), "still there after being closed")
    }
    /// The widget goes on the Home Screen and a tap on it checks in
    func testWidgetOnHomeScreen() {
        continueAfterFailure = false
        let w = open(adding: "Walk every day"); XCUIDevice.shared.press(.home); sleep(2)
        home.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.62)).press(forDuration: 2.5); sleep(1); shot("a-edit")
        let edit = home.buttons["Edit"]; XCTAssertTrue(edit.waitForExistence(timeout: 8)); edit.tap()
        let add = home.buttons["Add Widget"].firstMatch; XCTAssertTrue(add.waitForExistence(timeout: 8)); add.tap(); sleep(2); shot("b-gallery")
        let find = home.searchFields.firstMatch; XCTAssertTrue(find.waitForExistence(timeout: 10)); find.tap(); find.typeText("Quest"); sleep(2); shot("c-search")
        home.collectionViews.cells.matching(NSPredicate(format: "label BEGINSWITH 'Quest'")).firstMatch.tap(); sleep(2); shot("d-pick")
        home.buttons.matching(NSPredicate(format: "label CONTAINS 'Add Widget'")).firstMatch.tap(); sleep(2); XCUIDevice.shared.press(.home); sleep(3); shot("e-home")
        let orb = home.buttons["Walk"].firstMatch; XCTAssertTrue(orb.waitForExistence(timeout: 10)); orb.tap()
        let lit = home.buttons.matching(NSPredicate(format: "label == 'Walk' AND value == 'Done'")).firstMatch, t = Date()
        let changed = lit.waitForExistence(timeout: 40); print("WIDGET lit \(changed) after \(Date().timeIntervalSince(t))s"); shot("f-tapped"); XCTAssertTrue(changed, "the widget itself lights up")
        XCUIApplication().activate(); XCTAssertTrue(done(w, "Walk"), "a tap on the widget checks it in"); shot("g-after")
    }
}
