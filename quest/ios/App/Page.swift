import AuthenticationServices
import SafariServices
import StoreKit
import UIKit
import WebKit

/// Quest's page, full screen. It keeps its own copy of everything, so it opens and works with no connection
/// (a service worker, which iOS allows here because the address is listed under WKAppBoundDomains).
@MainActor final class Page: UIViewController {
    static let shared = Page()
    private static var home: URL {
        #if DEBUG
        if let s = ProcessInfo.processInfo.environment["QUEST_URL"], let u = URL(string: s) { return u }
        #endif
        return URL(string: "https://www.questquestquest.app/")!
    }
    private var host: String { Self.home.host! }
    private var web: WKWebView!, auth: ASWebAuthenticationSession?, ready = false, place: Router.Place?, paidFor: String??, light = false
    private let orb = UIView(), again = UIButton(configuration: .gray()), word = UILabel()

    override var preferredStatusBarStyle: UIStatusBarStyle { light ? .darkContent : .lightContent }
    override func viewDidLoad() {
        super.viewDidLoad(); view.backgroundColor = UIColor(white: 0.04, alpha: 1)
        offline()
        Task { await make() }
    }

    private func make() async {
        let store = await region(), notify = await Notices.status(), c = WKWebViewConfiguration()
        c.allowsInlineMediaPlayback = true; c.mediaTypesRequiringUserActionForPlayback = []
        c.limitsNavigationsToAppBoundDomains = host != "localhost"
        c.applicationNameForUserAgent = "QuestApp/" + (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1")
        c.userContentController.addUserScript(WKUserScript(source: "if(location.hostname==='\(host)')window.daylabNative={platform:'ios',quest:1,health:\(Health.available),notify:'\(notify)',store:'\(store)'};", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        c.userContentController.addUserScript(WKUserScript(source: "if(location.hostname==='\(host)')try{const k=\(Keep.script);for(const n in k)if(localStorage.getItem(n)===null){localStorage.setItem(n,k[n]);localStorage.setItem('quest-local','1')}}catch(e){}", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        c.userContentController.add(Ear(self), name: "quest")
        web = WKWebView(frame: view.bounds, configuration: c); web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.navigationDelegate = self; web.uiDelegate = self; web.isOpaque = false; web.backgroundColor = .clear; web.alpha = 0
        web.scrollView.contentInsetAdjustmentBehavior = .never; web.scrollView.bounces = false; web.allowsLinkPreview = false
        #if DEBUG
        web.isInspectable = true
        #endif
        view.addSubview(web); load()
    }
    /// Which App Store this phone uses. Apple only lets apps in the US one link to their own checkout.
    private func region() async -> String {
        await withTaskGroup(of: String.self) { g in
            g.addTask { await Storefront.current?.countryCode ?? "" }; g.addTask { try? await Task.sleep(for: .milliseconds(700)); return "" }
            let r = await g.next() ?? ""; g.cancelAll(); return r
        }
    }
    private func load() { web.load(URLRequest(url: Self.home, timeoutInterval: 20)) }

    // MARK: first time with no connection
    private func offline() {
        word.text = "Quest needs a connection the first time you open it."; word.numberOfLines = 0; word.textAlignment = .center; word.textColor = .secondaryLabel; word.font = .preferredFont(forTextStyle: .body); word.adjustsFontForContentSizeCategory = true
        again.configuration?.title = "Try again"; again.configuration?.cornerStyle = .capsule; again.addAction(UIAction { [weak self] _ in self?.trouble(false); self?.load() }, for: .touchUpInside)
        let v = UIStackView(arrangedSubviews: [word, again]); v.axis = .vertical; v.spacing = 20; v.alignment = .center; v.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(v)
        NSLayoutConstraint.activate([v.centerYAnchor.constraint(equalTo: view.centerYAnchor), v.centerXAnchor.constraint(equalTo: view.centerXAnchor), v.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, constant: -64)])
        overrideUserInterfaceStyle = .dark; trouble(false)
    }
    private func trouble(_ on: Bool) { word.isHidden = !on; again.isHidden = !on }

    // MARK: talking to the page
    private func js(_ s: String) async -> Any? { try? await web?.evaluateJavaScript(s) }
    private static func lit(_ v: Encodable) -> String { (try? JSONEncoder().encode(v)).flatMap { String(data: $0, encoding: .utf8) } ?? "null" }
    private var handing = false
    /// Give the page what was ticked elsewhere. It stays in the store until the page has said it has it.
    func hand() {
        guard ready, !handing else { return }; let ops = Store.waiting; guard !ops.isEmpty else { return }; handing = true
        Task { let r = await js("questNative.take(\(Self.lit(ops)))") as? String; handing = false; if r == "ok" { Store.taken(ops); if !Store.waiting.isEmpty { hand() } } }
    }
    func visit(_ p: Router.Place) {
        guard ready else { place = p; return }
        let t = Self.lit(p.tab); Task { _ = await js(p.add ? "questNative.add(\(t));0" : "questNative.go({tab:\(t),id:\(Self.lit(p.id))});0") }
    }
    func paid(_ id: String?) { presentedViewController?.dismiss(animated: true); guard ready else { paidFor = .some(id); return }; Task { _ = await js("questNative.paid(\(Self.lit(id)));0") } }

    fileprivate func heard(_ m: [String: Any]) {
        switch m["t"] as? String {
        case "state":
            guard let s = m["s"] as? String, let snap = try? JSONDecoder().decode(Snapshot.self, from: Data(s.utf8)) else { return }
            ready = true; Engine.shared.heard(snap)
            if let p = place { place = nil; visit(p) }
            if let p = paidFor { paidFor = nil; paid(p) }
        case "buzz": Touch.shared.play(m["p"] as? [Double] ?? [])
        case "hold": Touch.shared.hold(m["ms"] as? Double ?? 850, undo: m["undo"] as? Bool ?? false)
        case "holdoff": Touch.shared.release()
        case "ask": Task { let s = await Notices.ask(); _ = await js("questNative.notify('\(s)');0") }
        case "settings": if let u = URL(string: UIApplication.openNotificationSettingsURLString) { UIApplication.shared.open(u) }
        case "health": if let k = m["kind"] as? String { Task { await Health.shared.ask(k) } }
        case "theme": light = m["light"] as? Bool ?? false; view.backgroundColor = light ? UIColor(red: 0.965, green: 0.957, blue: 0.941, alpha: 1) : UIColor(white: 0.04, alpha: 1); overrideUserInterfaceStyle = light ? .light : .dark; setNeedsStatusBarAppearanceUpdate()
        case "open": if let s = m["url"] as? String, let u = URL(string: s), u.scheme == "https", u.host?.hasSuffix("stripe.com") == true { UIApplication.shared.open(u) }
        case "keep": if let k = m["k"] as? String, k.hasPrefix("dlh-") { Keep.set(k, m["v"] as? String) }
        case "forget": Engine.shared.forget()
        case "apple": apple(m["nonce"] as? String ?? "")
        default: break
        }
    }

    // MARK: signing in
    private func apple(_ nonce: String) {
        let r = ASAuthorizationAppleIDProvider().createRequest(); r.requestedScopes = [.fullName, .email]; r.nonce = nonce
        let c = ASAuthorizationController(authorizationRequests: [r]); c.delegate = self; c.presentationContextProvider = self; c.performRequests()
    }
    private func answerApple(_ d: [String: String]) { Task { _ = await js("questApple(\(Self.lit(d)));0") } }
    /// Google won't sign anyone in inside an app's own web view, so it gets the system's sheet
    private func outside(_ u: URL) {
        let s = ASWebAuthenticationSession(url: u, callbackURLScheme: "daylab") { [weak self] back, _ in
            guard let self else { return }
            guard let back, var c = URLComponents(url: back, resolvingAgainstBaseURL: false) else { load(); return } // closed: back to the start, buttons working again
            c.scheme = "https"; c.path = "/" + (c.host ?? "auth") + c.path; c.host = host; c.port = nil
            if let u = c.url { web.load(URLRequest(url: u)) }
        }
        s.presentationContextProvider = self; auth = s; s.start()
    }
}

/// For people without an account: a second copy of what the page saved, in case iOS clears the web view's storage. It's in the phone's own backup too.
enum Keep {
    private static var file: URL { let d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]; try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true); return d.appendingPathComponent("keep.json") }
    private static var all: [String: String] { (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode([String: String].self, from: $0) } ?? [:] }
    static func set(_ k: String, _ v: String?) { var a = all; a[k] = v; try? JSONEncoder().encode(a).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]) }
    /// as it goes into the page's script: JSON, with the two line breaks that JSON allows and older scripts don't
    static var script: String { ((try? JSONEncoder().encode(all)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}").replacingOccurrences(of: "\u{2028}", with: "\\u2028").replacingOccurrences(of: "\u{2029}", with: "\\u2029") }
}

/// The message handler holds on to whoever it's given, so give it something small
private final class Ear: NSObject, WKScriptMessageHandler {
    weak var page: Page?
    init(_ p: Page) { page = p }
    func userContentController(_: WKUserContentController, didReceive m: WKScriptMessage) { if m.frameInfo.isMainFrame, let b = m.body as? [String: Any] { page?.heard(b) } }
}

extension Page: ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding, ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for _: ASAuthorizationController) -> ASPresentationAnchor { view.window! }
    func presentationAnchor(for _: ASWebAuthenticationSession) -> ASPresentationAnchor { view.window! }
    func authorizationController(controller _: ASAuthorizationController, didCompleteWithAuthorization a: ASAuthorization) {
        guard let c = a.credential as? ASAuthorizationAppleIDCredential, let t = c.identityToken.flatMap({ String(data: $0, encoding: .utf8) }) else { answerApple([:]); return }
        answerApple(["token": t, "code": c.authorizationCode.flatMap { String(data: $0, encoding: .utf8) } ?? "", "name": c.fullName.map { PersonNameComponentsFormatter().string(from: $0) } ?? ""])
    }
    func authorizationController(controller _: ASAuthorizationController, didCompleteWithError e: Error) { answerApple((e as? ASAuthorizationError)?.code == .canceled ? ["cancelled": "1"] : [:]) }
}

extension Page: WKNavigationDelegate, WKUIDelegate {
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let u = a.request.url, a.targetFrame?.isMainFrame ?? true else { return .allow }
        if u.host == host { return .allow }
        if u.host?.hasSuffix(".supabase.co") == true, u.path.hasPrefix("/auth/v1/authorize") { outside(u); return .cancel }
        if ["https", "http", "mailto", "tel"].contains(u.scheme ?? ""), a.navigationType == .linkActivated { _ = await UIApplication.shared.open(u) }
        return u.scheme == "about" ? .allow : .cancel
    }
    func webView(_: WKWebView, didStartProvisionalNavigation _: WKNavigation!) { ready = false }
    func webView(_ w: WKWebView, didCommit _: WKNavigation!) { trouble(false); if w.alpha == 0 { UIView.animate(withDuration: 0.2) { w.alpha = 1 } } }
    func webView(_ w: WKWebView, didFailProvisionalNavigation _: WKNavigation!, withError e: Error) { failed(e) }
    func webView(_ w: WKWebView, didFail _: WKNavigation!, withError e: Error) { failed(e) }
    private func failed(_ e: Error) { let n = e as NSError; if n.code == NSURLErrorCancelled || n.domain == "WebKitErrorDomain" { return }; web.alpha = 0; trouble(true) }
    /// iOS can stop a page that's been in the background a long time. Bring it back where it was.
    func webViewWebContentProcessDidTerminate(_: WKWebView) { ready = false; load() }
    /// Links that open a new page: our own in a sheet, others in their app or Safari
    func webView(_: WKWebView, createWebViewWith _: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures _: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url, ["https", "http"].contains(u.scheme ?? "") { if u.host == host { present(SFSafariViewController(url: u), animated: true) } else { UIApplication.shared.open(u) } }
        return nil
    }
}
