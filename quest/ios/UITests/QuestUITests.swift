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
}
