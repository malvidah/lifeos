import SwiftUI
import WidgetKit
import XCTest

final class QuestTests: XCTestCase {
    typealias H = Snapshot.Habit
    let day = "2027-01-04"
    func at(_ m: Int, _ n: Int = 0) -> Date { Day.date(Day.add(day, n), m) }
    func habit(_ id: String, rem: String? = nil, plan: [String]? = nil, run: Int = 0, left: Int = 1, need: Int = 0, got: Int = 0) -> H {
        H(id: id, name: id, color: "#7EBEA3", week: Array(repeating: false, count: 7), plan: plan ?? Array(repeating: "due", count: 8), run: run, left: left, need: need, got: got, unit: need > 0 ? "week" : "day", rem: rem)
    }
    func snap(_ h: [H], am: String? = nil, pm: String? = nil, tasks: [Snapshot.Task] = []) -> Snapshot { Snapshot(day: day, habits: h, tasks: tasks, am: am, pm: pm) }
    func first(_ s: Snapshot, _ m: Int = 420, times: [String: [Int]] = [:]) -> Reminder? { Planner.plan(s, times: times, now: at(m)).first }

    override func setUp() { Store.root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString); Store.changed = nil }

    func testReadsWhatThePageSends() throws {
        let s = ##"{"v":1,"day":"2027-01-02","habits":[{"id":"h0","name":"Sleep 8 hours","color":"#E8917A","week":[true,true,true,true,true,true,true],"plan":["done","due","due","due","due","due","due","due"],"run":9,"left":2,"need":0,"got":0,"unit":"day","rem":null,"hk":{"t":"sleep","n":7.5}}],"tasks":[{"id":"t","text":"Call","due":"2027-01-02"}],"goals":[{"id":"g","name":"Save","color":"#fff","count":2.5,"target":12}],"am":null,"pm":"20:30"}"##
        let x = try JSONDecoder().decode(Snapshot.self, from: Data(s.utf8))
        XCTAssertEqual(x.habits[0].hk?.n, 7.5); XCTAssertTrue(x.done(x.habits[0], on: "2027-01-02")); XCTAssertEqual(x.open("2027-01-03").count, 1)
    }
    func testSkipsWhatIsDoneRestingOrMet() {
        let s = snap([habit("a", rem: "08:00", plan: ["done"] + Array(repeating: "rest", count: 7)), habit("b", rem: "08:00", plan: Array(repeating: "met", count: 8))], am: "08:00", pm: "20:00")
        XCTAssertEqual(Planner.plan(s, now: at(0)), [])
    }
    func testNearbyRemindersShareOne() {
        let p = Planner.plan(snap([habit("Read", rem: "21:00"), habit("Floss", rem: "21:05"), habit("Run", rem: "07:00")]), now: at(360)).filter { $0.day == day }
        XCTAssertEqual(p.map(\.title), ["Run", "2 habits"]); XCTAssertEqual(p[1].body, "Read and Floss"); XCTAssertEqual(p[1].habits, ["Read", "Floss"])
    }
    func testLateLearnsFromYou() {
        let h = habit("Read", rem: "auto")
        XCTAssertEqual(first(snap([h]))?.at, at(19 * 60))
        let r = first(snap([h]), times: ["Read": [540, 550, 560, 1200, 545]])
        XCTAssertEqual(r?.at, at(550 + 45)); XCTAssertEqual(r?.body, "You’re usually done by 9:10am")
        XCTAssertEqual(first(snap([h]), times: ["Read": [1380, 1390, 1395, 1400]])?.at, at(1395), "someone who reads at 11:15pm isn't late at 9:30")
    }
    func testSaysSomethingTrue() {
        XCTAssertEqual(first(snap([habit("a", rem: "09:00", run: 12, left: 0)]))?.body, "12 in a row, and no freezes left")
        XCTAssertEqual(first(snap([habit("a", rem: "09:00", plan: Array(repeating: "flex", count: 8), need: 3, got: 1)]))?.body, "1 of 3 this week")
        XCTAssertEqual(Planner.plan(snap([habit("a", rem: "09:00", run: 12)]), now: at(600)).first?.body, "Still open today", "tomorrow's run isn't known yet")
    }
    func testMorningAndEvening() {
        let s = snap([habit("Read"), habit("Run", rem: "20:15")], am: "08:00", pm: "20:30", tasks: [.init(id: "t", text: "Call the dentist", due: "2027-01-01")])
        let p = Planner.plan(s, now: at(420)).filter { $0.day == day }
        XCTAssertEqual(p.map(\.kind), [.morning, .habit, .evening]); XCTAssertEqual(p[0].body, "2 habits: Read and Run\n1 task: Call the dentist")
        XCTAssertEqual(p[2].habits, ["Read"], "Run already has its own around then")
    }
    func testGoesQuietAfterAWeek() {
        let s = snap([habit("a", rem: "09:00")], am: "08:00", pm: "20:00")
        XCTAssertTrue(Planner.plan(s, now: at(0, 7)).isEmpty); XCTAssertLessThanOrEqual(Planner.plan(s, now: at(0)).count, Planner.most)
        XCTAssertEqual(Set(Planner.plan(s, now: at(0)).map(\.id)).count, Planner.plan(s, now: at(0)).count)
    }
    func testTicksWaitForThePage() {
        let d = Day.today, s = Snapshot(day: d, habits: [habit("a"), habit("b")]); Store.save(s)
        Store.tick("habit", "a", on: true)
        XCTAssertTrue(Store.snapshot!.done(Store.snapshot!.habits[0], on: d)); XCTAssertEqual(Store.times["a"]?.count, 1)
        Store.save(s); XCTAssertTrue(Store.snapshot!.done(Store.snapshot!.habits[0], on: d), "an older picture from the page doesn't undo it")
        Store.tick("habit", "a", on: false); XCTAssertEqual(Store.waiting, [Op(k: "habit", id: "a", d: d, on: false)])
        Store.taken(Store.waiting); XCTAssertTrue(Store.waiting.isEmpty)
    }
    func testEnoughForTheWeek() {
        var s = snap([habit("a", plan: Array(repeating: "flex", count: 8), need: 2, got: 1)]); s.apply(Op(k: "habit", id: "a", d: day, on: true))
        XCTAssertEqual(s.habits[0].plan[0], "done"); XCTAssertEqual(s.habits[0].plan[1], "met")
    }
    func testDaysAcrossClockChanges() {
        for a in ["2027-03-13", "2027-11-06", "2026-12-31", "2028-02-28"] { XCTAssertEqual(Day.between(a, Day.add(a, 3)), 3) }
        XCTAssertEqual(Day.add("2026-12-31", 1), "2027-01-01")
    }
    func testOneNightFromTwoDevices() { let a = Date(timeIntervalSince1970: 0); XCTAssertEqual(Span.length([Span(a, a + 100), Span(a + 50, a + 150), Span(a + 60, a + 70), Span(a + 200, a + 210)]), 160) }

    /// Pictures of the widgets, attached to the run so they can be looked at
    @MainActor func testWidgetPictures() throws {
        let e = Entry.sample
        for (n, f, w, h) in [("small", WidgetFamily.systemSmall, 170.0, 170.0), ("medium", .systemMedium, 364, 170), ("large", .systemLarge, 364, 382)] { for s in [ColorScheme.dark, .light] {
            try snapshot(TodayView(e: e, family: f).padding(16).frame(width: w, height: h).background(Color.paper(s)).environment(\.colorScheme, s), "\(n)-\(s == .dark ? "dark" : "light")")
        } }
        try snapshot(HabitView(e: e).padding(16).frame(width: 170, height: 170).background(Color.paper(.dark)).environment(\.colorScheme, .dark), "habit-dark")
    }
    @MainActor private func snapshot(_ v: some View, _ name: String) throws {
        let r = ImageRenderer(content: v); r.scale = 2
        let a = XCTAttachment(image: try XCTUnwrap(r.uiImage)); a.name = name; a.lifetime = .keepAlways; add(a)
    }
}
