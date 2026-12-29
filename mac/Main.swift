import AppKit
import CryptoKit
import WebKit
import Security
import UniformTypeIdentifiers
import ImageIO

private typealias JSONObject = [String: Any]
private typealias Reply = @MainActor (Any?, String?) -> Void

private struct LocalError: LocalizedError {
    let text: String
    init(_ text: String) { self.text = text }
    var errorDescription: String? { text }
}

private let appPage = URL(string: "astrodesk://app/index.html")!

private func isAppPage(_ url: URL?) -> Bool {
    guard let url else { return false }
    return url.scheme == appPage.scheme && url.host == appPage.host && url.path == appPage.path
        && url.port == nil && url.user == nil && url.password == nil
}

// Every resource is opened relative to a fixed directory descriptor. O_NOFOLLOW
// applies to each component, even if preview files are replaced mid-request.
private struct LocalFile {
    let url: URL
    let base: URL
    let path: [String]

    init(url: URL, resources: URL, root: URL) throws {
        guard url.scheme == "astrodesk", url.user == nil, url.password == nil, url.port == nil,
              let decoded = url.path(percentEncoded: true).removingPercentEncoding,
              !decoded.contains("\0"), !decoded.contains("\\") else { throw URLError(.badURL) }
        var parts = decoded.split(separator: "/").map(String.init)
        guard parts.allSatisfy({ !$0.hasPrefix(".") && $0.utf8.count <= 255 }) else {
            throw URLError(.noPermissionsToReadFile)
        }
        self.url = url
        switch url.host {
        case "app":
            if parts.first == "catalog" {
                guard parts.count == 2, parts.last?.range(of: "^[a-f0-9]{32}[.]webp$", options: .regularExpression) != nil else { throw URLError(.badURL) }
                base = root
            } else if parts.first == "media" {
                base = root
                guard parts.count >= 2 else { throw URLError(.badURL) }
            } else {
                base = resources.appendingPathComponent("ui")
            }
        case "preview":
            base = root
            // Astro emits directory indexes. Hand-entered and legacy links may
            // omit the final slash. Keep explicit files and the original URL.
            let postRoute = parts.count == 2 && parts[0] == "posts" && !parts[1].contains(".")
            if parts.isEmpty || decoded.hasSuffix("/") || parts == ["archive"] || parts == ["about"] || postRoute {
                parts.append("index.html")
            }
            parts.insert("preview", at: 0)
        default: throw URLError(.badURL)
        }
        guard !parts.isEmpty else { throw URLError(.badURL) }
        path = parts
    }

    func load() throws -> (URLResponse, Data) {
        var descriptor = open(base.path, O_DIRECTORY | O_RDONLY | O_CLOEXEC | O_NOFOLLOW)
        guard descriptor >= 0 else { throw URLError(.fileDoesNotExist) }
        defer { close(descriptor) }
        for (i, part) in path.enumerated() {
            let flags = O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK | (i + 1 < path.count ? O_DIRECTORY : 0)
            let child = openat(descriptor, part, flags)
            guard child >= 0 else { throw URLError(.fileDoesNotExist) }
            close(descriptor)
            descriptor = child
        }
        var info = stat()
        guard fstat(descriptor, &info) == 0, (info.st_mode & S_IFMT) == S_IFREG,
              info.st_size <= 128 * 1024 * 1024 else { throw URLError(.noPermissionsToReadFile) }
        let data = try FileHandle(fileDescriptor: descriptor, closeOnDealloc: false).readToEnd() ?? Data()
        let ext = URL(fileURLWithPath: path.last ?? "").pathExtension.lowercased()
        let standard = ["js":"text/javascript", "mjs":"text/javascript", "css":"text/css", "html":"text/html",
                        "svg":"image/svg+xml", "json":"application/json", "woff2":"font/woff2", "xml":"application/xml"]
        let mime = standard[ext] ?? UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream"
        let isText = mime.hasPrefix("text/") || ["json", "svg", "xml"].contains(ext)
        var headers = [
            "Content-Type": mime + (isText ? "; charset=utf-8" : ""),
            "Content-Length": String(data.count),
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store"
        ]
        if url.host == "preview" || path.first != "media" {
            // ES modules in a custom scheme can have an opaque origin.
            headers["Access-Control-Allow-Origin"] = "*"
        }
        if ext == "html" {
            let origin = url.host == "preview" ? "astrodesk://preview" : "astrodesk://app"
            let scripts = url.host == "preview" ? " 'unsafe-inline'" : ""
            let frames = url.host == "preview" ? "'none'" : "astrodesk://preview"
            headers["Content-Security-Policy"] = """
            default-src 'none'; script-src \(origin)\(scripts); style-src \(origin) 'unsafe-inline'; img-src \(origin) data: blob:; font-src \(origin) data:; media-src \(origin) blob:; connect-src \(origin); frame-src \(frames); base-uri 'none'; form-action 'none'; object-src 'none'
            """
        }
        let response: URLResponse = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)
            ?? URLResponse(url: url, mimeType: mime, expectedContentLength: data.count, textEncodingName: isText ? "utf-8" : nil)
        return (response, data)
    }
}

@MainActor
private final class ResourceLoader: NSObject, WKURLSchemeHandler {
    let resources: URL
    var root: URL
    private let queue = DispatchQueue(label: "AstroDesk.assets", qos: .userInitiated, attributes: .concurrent)
    private var pending: [ObjectIdentifier: WKURLSchemeTask] = [:]

    init(resources: URL, root: URL) {
        self.resources = resources
        self.root = root
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url, urlSchemeTask.request.httpMethod == "GET" else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }
        do {
            let file = try LocalFile(url: url, resources: resources, root: root)
            let id = ObjectIdentifier(urlSchemeTask)
            pending[id] = urlSchemeTask
            queue.async {
                let result = Result { try file.load() }
                DispatchQueue.main.async {
                    guard let task = self.pending[id] else { return }
                    switch result {
                    case .success((let response, let data)):
                        task.didReceive(response)
                        guard self.pending[id] != nil else { return }
                        task.didReceive(data)
                        guard self.pending.removeValue(forKey: id) != nil else { return }
                        task.didFinish()
                    case .failure(let error):
                        self.pending.removeValue(forKey: id)
                        task.didFailWithError(error)
                    }
                }
            }
        } catch {
            urlSchemeTask.didFailWithError(error)
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        pending.removeValue(forKey: ObjectIdentifier(urlSchemeTask))
    }
}

// Tokens never come back through the JavaScript bridge. A transient token has
// priority and is removed from the payload before dispatch to the Node worker.
private final class Vault {
    private let testing: Bool
    private var transient = [String: String]()

    let space: String
    init(testing: Bool, space: String) { self.testing = testing; self.space = space }

    private func query(_ service: String) throws -> JSONObject {
        guard ["gh", "cf"].contains(service) || service.range(of: "^ai-[0-9a-f]{64}$", options: .regularExpression) != nil else { throw LocalError("请选择 GitHub 或 Cloudflare。") }
        return [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrAccount as String: service,
            kSecAttrService as String: "com.astrodesk.next.token." + space
        ]
    }

    private func check(_ status: OSStatus) throws {
        guard status == errSecSuccess else {
            throw LocalError("无法访问登录钥匙串（\(status)）。请解锁钥匙串，或临时输入令牌后再试。")
        }
    }

    func contains(_ service: String) throws -> Bool {
        var q = try query(service)
        if testing { return transient[service] != nil }
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        let status = SecItemCopyMatching(q as CFDictionary, nil)
        if status == errSecItemNotFound { return false }
        try check(status)
        return true
    }

    func value(_ service: String) throws -> String {
        var q = try query(service)
        if testing { return transient[service] ?? "" }
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        q[kSecReturnData as String] = true
        var data: CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary, &data)
        if status == errSecItemNotFound { return "" }
        try check(status)
        guard let data = data as? Data, let result = String(data: data, encoding: .utf8) else {
            throw LocalError("无法读取令牌，请重新输入。")
        }
        return result
    }

    func store(_ service: String, _ token: String) throws {
        let q = try query(service)
        guard !token.isEmpty else { throw LocalError("请先输入访问令牌。") }
        if testing { transient[service] = token; return }
        let fields: JSONObject = [kSecValueData as String: Data(token.utf8)]
        var item = q.merging(fields) { _, new in new }
        item[kSecAttrLabel as String] = "星笺 · " + (service == "gh" ? "GitHub" : service == "cf" ? "Cloudflare" : "AI API")
        let status = SecItemAdd(item as CFDictionary, nil)
        if status == errSecDuplicateItem {
            try check(SecItemUpdate(q as CFDictionary, fields as CFDictionary))
        } else {
            try check(status)
        }
    }

    func forget(_ service: String) throws {
        let q = try query(service)
        if testing { transient[service] = nil; return }
        let status = SecItemDelete(q as CFDictionary)
        if status != errSecItemNotFound { try check(status) }
    }
}

private final class Engine: @unchecked Sendable {
    private let queue = DispatchQueue(label: "AstroDesk.engine", qos: .userInitiated)
    private let releaseQueue = DispatchQueue(label: "AstroDesk.updates", qos: .utility)
    private let root: URL
    private let resources: URL
    private let vault: Vault
    private let testing: Bool
    private let scratch = FileManager.default.temporaryDirectory
        .appendingPathComponent("AstroDesk-images-" + UUID().uuidString, isDirectory: true)
    private var temporaryImages = [URL]()

    init(root: URL, resources: URL, testing: Bool) {
        self.root = root
        self.resources = resources
        self.testing = testing
        vault = Vault(testing: testing, space: root.lastPathComponent)
    }

    func drain(_ callback: @escaping @MainActor () -> Void) {
        queue.async {
            // Only discard JPEG scratch files we created. Never touch selections.
            for file in self.temporaryImages { _ = unlink(file.path) }
            _ = rmdir(self.scratch.path)
            DispatchQueue.main.async { callback() }
        }
    }

    func prepareImages(_ urls: [URL], multiple: Bool, reply: @escaping Reply) {
        queue.async {
            let paths = urls.map { self.imagePath($0) }
            DispatchQueue.main.async {
                if multiple { reply(paths, nil) }
                else { reply(paths.first ?? "", nil) }
            }
        }
    }

    // Some builds of libvips lack an HEVC decoder. ImageIO can read a phone's
    // HEIC locally and apply its orientation without copying EXIF/GPS metadata.
    private func imagePath(_ file: URL) -> String {
        guard ["heic", "heif"].contains(file.pathExtension.lowercased()) else { return file.path }
        return autoreleasepool {
            let settings = [kCGImageSourceCreateThumbnailFromImageAlways: true,
                            kCGImageSourceCreateThumbnailWithTransform: true,
                            kCGImageSourceThumbnailMaxPixelSize: 3000] as CFDictionary
            guard let src = CGImageSourceCreateWithURL(file as CFURL, nil),
                  let photo = CGImageSourceCreateThumbnailAtIndex(src, CGImageSourceGetPrimaryImageIndex(src), settings)
                else { return file.path }
            do {
                try FileManager.default.createDirectory(at: scratch, withIntermediateDirectories: true,
                                                        attributes: [.posixPermissions: 0o700])
            } catch { return file.path }
            let jpeg = scratch.appendingPathComponent(UUID().uuidString + ".jpg")
            guard let out = CGImageDestinationCreateWithURL(jpeg as CFURL, UTType.jpeg.identifier as CFString, 1, nil)
                else { return file.path }
            temporaryImages.append(jpeg)
            CGImageDestinationAddImage(out, photo, [kCGImageDestinationLossyCompressionQuality: 0.96] as CFDictionary)
            return CGImageDestinationFinalize(out) ? jpeg.path : file.path
        }
    }

    func dispatch(_ action: String, _ payload: JSONObject, reply: @escaping Reply) {
        // Public metadata needs neither the vault nor a library lock.
        let target = action == "releaseCheck" ? releaseQueue : queue
        target.async {
            do {
                let result = try self.invoke(action, payload)
                DispatchQueue.main.async { reply(result, nil) }
            } catch {
                let reason = (error as? LocalError)?.text ?? "本地操作未完成，请检查文件权限和剩余磁盘空间。"
                DispatchQueue.main.async { reply(nil, reason) }
            }
        }
    }

    // All interactions with the vault and all launches run on a single FIFO.
    private func invoke(_ action: String, _ input: JSONObject) throws -> Any {
        var payload = input
        var service = payload["service"] as? String ?? ""
        if action == "aiHas" || action == "aiModels" || action == "aiGenerate" || service == "ai" {
            guard let url = payload["baseURL"] as? String, !url.isEmpty else { throw LocalError("请填写 API 地址。") }
            let digest = SHA256.hash(data: Data(url.utf8)).map { String(format: "%02x", $0) }.joined()
            service = "ai-" + digest
        } else if service.hasPrefix("ai-") { throw LocalError("请选择 AI 服务。") }
        let token = (payload.removeValue(forKey: "token") as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        switch action {
        case "aiHas": return try vault.contains(service)
        case "tokens":
            return try ["gh": vault.contains("gh"), "cf": vault.contains("cf")]
        case "storeToken":
            try vault.store(service, token)
            return true
        case "forgetToken":
            try vault.forget(service)
            return true
        default: break
        }
        var secret = ""
        if action == "aiModels" || action == "aiGenerate" {
            guard !testing, payload["confirmed"] as? Bool == true else { throw LocalError("未确认发送。") }
            secret = try token.isEmpty ? vault.value(service) : token
        }
        if action.hasPrefix("gh") || (action.hasPrefix("cf") && action != "cfArchive") {
            let which = String(action.prefix(2))
            secret = try token.isEmpty ? vault.value(which) : token
        }
        if testing && (action.hasPrefix("gh") || (action.hasPrefix("cf") && action != "cfArchive") || action.hasPrefix("ssh") || action == "publishURLCheck") {
            throw LocalError("自测模式不连接远端。")
        }
        let old = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("AstroDesk", isDirectory: true)
        let request: JSONObject = ["action": action, "payload": payload, "root": root.path, "secret": secret, "legacy": testing ? "" : old.path]
        let body = try JSONSerialization.data(withJSONObject: request)
        let bundledNode = resources.appendingPathComponent("bin/node")
        let executable = FileManager.default.isExecutableFile(atPath: bundledNode.path)
            ? bundledNode : URL(fileURLWithPath: "/opt/homebrew/bin/node")
        let worker = resources.appendingPathComponent("engine/run.mjs")
        let process = Process(), writer = Pipe(), reader = Pipe()
        process.executableURL = executable
        process.currentDirectoryURL = root
        process.arguments = [worker.path]
        var environment = [
            "PATH": executable.deletingLastPathComponent().path + ":/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
            "HOME": FileManager.default.homeDirectoryForCurrentUser.path,
            "TMPDIR": FileManager.default.temporaryDirectory.path,
            "LANG": "en_US.UTF-8",
            "ASTRO_TELEMETRY_DISABLED": "1",
            "DO_NOT_TRACK": "1",
            "NO_UPDATE_NOTIFIER": "1",
            "NO_COLOR": "1"
        ]
        if let socket = ProcessInfo.processInfo.environment["SSH_AUTH_SOCK"] { environment["SSH_AUTH_SOCK"] = socket }
        process.environment = environment
        process.standardInput = writer
        process.standardOutput = reader
        process.standardError = FileHandle.nullDevice
        do { try process.run() }
        catch { throw LocalError("未能启动本地引擎，请检查应用是否完整。") }

        let deadline = DispatchWorkItem { if process.isRunning { process.terminate() } }
        DispatchQueue.global().asyncAfter(deadline: .now() + 600, execute: deadline)
        defer { deadline.cancel() }
        let stdin = writer.fileHandleForWriting
        _ = fcntl(stdin.fileDescriptor, F_SETNOSIGPIPE, 1)
        do {
            try stdin.write(contentsOf: body)
            try stdin.close()
        } catch {
            try? stdin.close()
            if process.isRunning { process.terminate() }
            process.waitUntilExit()
            throw LocalError("本地引擎中断，请再试一次。")
        }
        let output = try reader.fileHandleForReading.readToEnd() ?? Data()
        process.waitUntilExit()
        guard let result = (try? JSONSerialization.jsonObject(with: output)) as? JSONObject else {
            throw LocalError("本地引擎没有返回有效结果（\(process.terminationStatus)）。请检查应用是否完整。")
        }
        guard result["ok"] as? Bool == true else {
            let explanation = result["error"] as? String ?? "操作未完成，请稍后再试。"
            throw LocalError(secret.isEmpty ? explanation : explanation.replacingOccurrences(of: secret, with: "••••"))
        }
        return result["data"] ?? NSNull()
    }
}

@MainActor
private final class DragArea: NSView {
    override func mouseDown(with event: NSEvent) {
        if event.clickCount == 2 { window?.performZoom(nil) }
        else { window?.performDrag(with: event) }
    }
}

@MainActor
private final class Studio: NSObject, NSApplicationDelegate, NSWindowDelegate,
                            WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply {
    private let testing = CommandLine.arguments.contains("--selftest")
    private let resources = Bundle.main.resourceURL!
    private var root: URL!
    private var base: URL!
    private var loader: ResourceLoader!
    private var switching = false
    private var startupSelectionMissing = false
    private var window: NSWindow!
    private var web: WKWebView!
    private var engine: Engine!
    private var flushing = false
    private var finishing = false
    private var tested = false
    private var ready = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        let fm = FileManager.default
        let normal = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("AstroDesk2", isDirectory: true)
        if let path = ProcessInfo.processInfo.environment["ASTRODESK_ROOT"], path.hasPrefix("/") {
            root = URL(fileURLWithPath: path, isDirectory: true).standardizedFileURL
        } else if testing {
            root = fm.temporaryDirectory.appendingPathComponent("AstroDesk-" + UUID().uuidString, isDirectory: true)
        } else {
            root = normal
        }
        if testing && root.resolvingSymlinksInPath() == normal.resolvingSymlinksInPath() {
            root = fm.temporaryDirectory.appendingPathComponent("AstroDesk-" + UUID().uuidString, isDirectory: true)
        }
        do {
            try fm.createDirectory(at: root, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
            guard (try root.resourceValues(forKeys: [.isSymbolicLinkKey])).isSymbolicLink != true else {
                throw LocalError("请选择真实目录。")
            }
        } catch {
            finishing = true
            if !testing {
                let alert = NSAlert()
                alert.messageText = "无法打开星笺的数据目录"
                alert.informativeText = "请检查磁盘空间和文件夹权限。\n" + root.path
                alert.runModal()
            }
            NSApp.terminate(nil)
            return
        }

        base = root
        let activeFile = base.appendingPathComponent("active.txt")
        let selection = try? String(contentsOf: activeFile, encoding: .utf8)
        let selected = selection ?? "main"
        startupSelectionMissing = selection == nil && fm.fileExists(atPath: activeFile.path)
        if selection == nil, !fm.fileExists(atPath: base.appendingPathComponent("main/studio.json").path),
           let files = try? fm.contentsOfDirectory(atPath: base.path),
           files.contains(where: { UUID(uuidString: $0) != nil }) {
            startupSelectionMissing = true
        }
        do {
            root = try location(selected, create: selection == nil)
        } catch {
            startupSelectionMissing = true
            do { root = try location("main", create: true) }
            catch {
                finishing = true
                if !testing {
                    let alert = NSAlert()
                    alert.messageText = "无法访问站点目录"
                    alert.informativeText = "请检查资料库权限，保留原文件后再试。"
                    alert.runModal()
                }
                NSApp.terminate(nil)
                return
            }
        }
        engine = Engine(root: root, resources: resources, testing: testing)
        configureMenus()
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        loader = ResourceLoader(resources: resources, root: root)
        configuration.setURLSchemeHandler(loader, forURLScheme: "astrodesk")
        configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "bridge")
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        web = WKWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = false
        web.allowsMagnification = false
        web.underPageBackgroundColor = .windowBackgroundColor

        let visible = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1260, height: 820)
        let compactTest = testing && CommandLine.arguments.contains("--compact")
        let width = compactTest ? 980 : min(1260, max(980, visible.width - 24))
        let height = compactTest ? 680 : min(820, max(680, visible.height - 18))
        let frame = NSRect(x: 0, y: 0, width: width, height: height)
        window = NSWindow(contentRect: frame, styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                          backing: .buffered, defer: false)
        window.contentMinSize = NSSize(width: 980, height: 680)
        window.title = "星笺 2 · AstroDesk"
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.titlebarSeparatorStyle = .none
        window.isReleasedWhenClosed = false
        window.delegate = self
        let holder = NSView(frame: frame)
        web.frame = holder.bounds
        web.autoresizingMask = [.width, .height]
        holder.addSubview(web)
        let draggable = DragArea(frame: NSRect(x: 0, y: height - 40, width: 205, height: 40))
        draggable.autoresizingMask = [.minYMargin, .maxXMargin]
        holder.addSubview(draggable)
        window.contentView = holder
        window.center()
        if !testing { window.setFrameAutosaveName("AstroDesk.Workspace") }
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
        if !testing || CommandLine.arguments.contains("--foreground-test") { NSApp.activate() }
        web.load(URLRequest(url: appPage))
        if testing {
            DispatchQueue.main.asyncAfter(deadline: .now() + 300) {
                if !self.tested { self.completeTest(["ok": false, "report": "自测超时。"]) }
            }
        }
    }

    private func location(_ key: String, create: Bool = false) throws -> URL {
        guard key == "main" || UUID(uuidString: key)?.uuidString.lowercased() == key else { throw LocalError("无效的站点编号。") }
        let dir = base.appendingPathComponent(key, isDirectory: true)
        if create { try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700]) }
        let flags = try dir.resourceValues(forKeys: [.isSymbolicLinkKey, .isDirectoryKey])
        guard flags.isDirectory == true, flags.isSymbolicLink != true else { throw LocalError("站点目录无效。") }
        if !create {
            let f = try dir.appendingPathComponent("studio.json").resourceValues(forKeys: [.isRegularFileKey,.isSymbolicLinkKey])
            guard f.isRegularFile == true, f.isSymbolicLink != true else { throw LocalError("站点文件无效。") }
        }
        return dir
    }

    private func configureMenus() {
        let bar = NSMenu()
        func group(_ title: String) -> NSMenu {
            let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            let submenu = NSMenu(title: title)
            item.submenu = submenu
            bar.addItem(item)
            return submenu
        }
        func insert(_ menu: NSMenu, _ title: String, _ key: String, _ action: Selector,
                    _ modifiers: NSEvent.ModifierFlags = .command) {
            let item = menu.addItem(withTitle: title, action: action, keyEquivalent: key)
            item.keyEquivalentModifierMask = modifiers
        }
        func command(_ menu: NSMenu, _ title: String, _ key: String, _ detail: String) {
            let item = menu.addItem(withTitle: title, action: #selector(sendMenu(_:)), keyEquivalent: key)
            item.target = self
            item.representedObject = detail
        }
        let app = group("星笺")
        insert(app, "关于星笺", "", #selector(NSApplication.orderFrontStandardAboutPanel(_:)))
        app.addItem(.separator())
        command(app, "版本与更新…", "", "updates")
        command(app, "网站设置…", ",", "settings")
        app.addItem(.separator())
        insert(app, "隐藏星笺", "h", #selector(NSApplication.hide(_:)))
        insert(app, "隐藏其他应用", "h", #selector(NSApplication.hideOtherApplications(_:)), [.option, .command])
        insert(app, "全部显示", "", #selector(NSApplication.unhideAllApplications(_:)))
        app.addItem(.separator())
        insert(app, "退出星笺", "q", #selector(NSApplication.terminate(_:)))
        let file = group("文件")
        command(file, "写文章", "n", "new")
        command(file, "保存", "s", "save")
        command(file, "预览", "p", "preview")
        file.addItem(.separator())
        insert(file, "关闭窗口", "w", #selector(NSWindow.performClose(_:)))
        let edit = group("编辑")
        insert(edit, "撤销", "z", Selector(("undo:")))
        insert(edit, "重做", "z", Selector(("redo:")), [.command, .shift])
        edit.addItem(.separator())
        insert(edit, "剪切", "x", #selector(NSText.cut(_:)))
        insert(edit, "拷贝", "c", #selector(NSText.copy(_:)))
        insert(edit, "粘贴", "v", #selector(NSText.paste(_:)))
        insert(edit, "粘贴并匹配样式", "v", #selector(NSTextView.pasteAsPlainText(_:)), [.option, .command, .shift])
        insert(edit, "全选", "a", #selector(NSText.selectAll(_:)))
        edit.addItem(.separator())
        command(edit, "搜索", "f", "find")
        let view = group("显示")
        insert(view, "进入全屏幕", "f", #selector(NSWindow.toggleFullScreen(_:)), [.control, .command])
        let windows = group("窗口")
        insert(windows, "最小化", "m", #selector(NSWindow.performMiniaturize(_:)))
        insert(windows, "缩放", "", #selector(NSWindow.performZoom(_:)))
        windows.addItem(.separator())
        insert(windows, "全部置于顶层", "", #selector(NSApplication.arrangeInFront(_:)))
        NSApp.windowsMenu = windows
        NSApp.mainMenu = bar
    }

    @objc private func sendMenu(_ sender: NSMenuItem) {
        guard ready, !flushing, !finishing, let detail = sender.representedObject as? String else { return }
        web.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('menu', {detail}));",
                                arguments: ["detail": detail], in: nil, in: .page)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        window?.makeKeyAndOrderFront(nil)
        return true
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        if finishing { return true }
        if !flushing { NSApp.terminate(nil) }
        return false
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if finishing || !ready { return .terminateNow }
        if flushing { return .terminateLater }
        flushing = true
        web.callAsyncJavaScript("""
            if (typeof window.flushBeforeClose === 'function') {
              const saved = await window.flushBeforeClose();
              if (saved === false) return false;
            }
            return true;
            """, arguments: [:], in: nil, in: .page) { result in
            if case .success(let saved) = result, (saved as? Bool) == true {
                self.engine.drain {
                    self.finishing = true
                    sender.reply(toApplicationShouldTerminate: true)
                }
            } else {
                self.flushing = false
                sender.reply(toApplicationShouldTerminate: false)
                if !self.testing && self.window.attachedSheet == nil {
                    self.sheet("暂时无法退出", "内容还未保存。请检查当前编辑内容和磁盘空间，保存成功后再退出。", ["继续编辑"]) { _ in }
                }
            }
        }
        return .terminateLater
    }

    // Prevent the trusted window from turning into an external browser.
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
        if let target = navigationAction.targetFrame {
            if target.isMainFrame && isAppPage(url) && navigationAction.sourceFrame.isMainFrame {
                decisionHandler(.allow)
                return
            }
            if !target.isMainFrame && ((url.scheme == "astrodesk" && url.host == "preview")
                                      || url.absoluteString == "about:blank" || url.absoluteString == "about:srcdoc") {
                decisionHandler(.allow)
                return
            }
        }
        if !testing, navigationAction.navigationType == .linkActivated,
           ["https", "http", "mailto"].contains(url.scheme?.lowercased() ?? ""),
           url.user == nil, url.password == nil {
            NSWorkspace.shared.open(url)
        }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard isAppPage(webView.url) else { return }
        ready = true
        if testing {
            web.callAsyncJavaScript("""
                try {
                  if (typeof window.selfTest !== 'function') throw Error('没有找到 window.selfTest()');
                  await window.selfTest();
                  return '';
                } catch (ex) {
                  return String(ex.stack || ex.message || ex);
                }
                """, arguments: [:], in: nil, in: .page) { result in
                guard !self.tested else { return }
                switch result {
                case .success(let response):
                    if let text = response as? String, !text.isEmpty {
                        self.completeTest(["ok": false, "report": text])
                    }
                case .failure(let error):
                    self.completeTest(["ok": false, "report": error.localizedDescription])
                }
            }
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        startupIssue(error.localizedDescription)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        startupIssue(error.localizedDescription)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        startupIssue("界面进程已停止。重新打开会恢复最近保存的内容。")
    }

    private func startupIssue(_ reason: String) {
        ready = false
        if testing { completeTest(["ok": false, "report": reason]); return }
        sheet("星笺未能打开工作区", reason, ["重新打开", "退出"]) { index in
            if index == 0 { self.web.load(URLRequest(url: appPage)) }
            else { NSApp.terminate(nil) }
        }
    }

    private func sheet(_ title: String, _ body: String, _ buttons: [String],
                       answer: @escaping @MainActor (Int) -> Void) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = body
        for title in buttons { alert.addButton(withTitle: title) }
        if buttons.count > 1 { alert.buttons.last?.keyEquivalent = "\u{1b}" }
        alert.beginSheetModal(for: window) { response in
            answer(response.rawValue - NSApplication.ModalResponse.alertFirstButtonReturn.rawValue)
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor () -> Void) {
        guard !testing && frame.isMainFrame else { completionHandler(); return }
        sheet("星笺", message, ["好"]) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor (Bool) -> Void) {
        guard !testing && frame.isMainFrame else { completionHandler(false); return }
        sheet("请确认", message, ["确定", "取消"]) { completionHandler($0 == 0) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                 defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping @MainActor (String?) -> Void) {
        guard !testing && frame.isMainFrame else { completionHandler(nil); return }
        let alert = NSAlert()
        alert.messageText = prompt
        let text = NSTextField(frame: NSRect(x: 0, y: 0, width: 320, height: 24))
        text.stringValue = defaultText ?? ""
        alert.accessoryView = text
        alert.addButton(withTitle: "确定")
        alert.addButton(withTitle: "取消").keyEquivalent = "\u{1b}"
        alert.window.initialFirstResponder = text
        alert.beginSheetModal(for: window) { response in
            completionHandler(response == .alertFirstButtonReturn ? text.stringValue : nil)
        }
    }

    private func choose(_ action: String, reply: @escaping Reply) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = action == "pickFolder"
        panel.canCreateDirectories = panel.canChooseDirectories
        panel.canChooseFiles = !panel.canChooseDirectories
        panel.allowsMultipleSelection = action == "pickImages"
        panel.resolvesAliases = true
        panel.prompt = "选择"
        switch action {
        case "pickImage", "pickImages":
            panel.title = action == "pickImages" ? "选择图片（可多选）" : "选择图片"
            panel.allowedContentTypes = [.png, .jpeg, .gif, .webP, .heic, .tiff]
                + ["avif", "heif"].compactMap { UTType(filenameExtension: $0) }
        case "pickFolder":
            panel.title = "选择保存位置"
        case "pickBackup", "pickDraft":
            panel.title = action == "pickDraft" ? "选择星笺导出的未保存稿 JSON" : "选择星笺备份文件"
            panel.allowedContentTypes = [.json]
        case "pickKey":
            panel.title = "选择 SSH 私钥"
            panel.message = "请选择本机已有的私钥文件，请勿选择 .pub 公钥。"
            panel.directoryURL = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".ssh")
            panel.showsHiddenFiles = true
        default: reply(nil, "未知选择操作。"); return
        }
        panel.beginSheetModal(for: window) { response in
            if action == "pickImage" || action == "pickImages" {
                self.engine.prepareImages(response == .OK ? panel.urls : [], multiple: action == "pickImages", reply: reply)
            } else {
                reply(response == .OK ? panel.url?.path ?? "" : "", nil)
            }
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping Reply) {
        guard message.webView === web, message.frameInfo.isMainFrame,
              isAppPage(message.frameInfo.request.url), isAppPage(web.url),
              let body = message.body as? JSONObject, let action = body["action"] as? String else {
            reply(nil, "仅限星笺主窗口使用。")
            return
        }
        let payload = body["payload"] as? JSONObject ?? [:]
        if switching { reply(nil, "站点切换中，请稍候。"); return }
        if action == "workspaceID" {
            var info: JSONObject = ["id":root.lastPathComponent, "missing":startupSelectionMissing]
            if startupSelectionMissing {
                let path = base.appendingPathComponent("active.txt")
                let retry = (try? String(contentsOf: path, encoding: .utf8)) ?? (FileManager.default.fileExists(atPath: path.path) ? "" : "main")
                if (try? location(retry)) != nil { info["retryID"] = retry }
            }
            reply(info, nil)
            return
        }
        guard let expected = body["workspace"] as? String, expected == root.lastPathComponent else {
            reply(nil, "当前站点已改变，操作已停止。请重新打开站点。")
            return
        }
        switch action {
        case "switchSpace":
            guard let key = payload["id"] as? String, let dir = try? location(key) else { reply(nil, "无法找到该站点。"); return }
            switching = true
            // Do not change routes, credentials or the saved selection until
            // the candidate engine returns a usable snapshot.
            engine.drain {
                let candidate = Engine(root: dir, resources: self.resources, testing: self.testing)
                candidate.dispatch("load", [:]) { result, error in
                    defer { self.switching = false }
                    guard error == nil, let loaded = result as? JSONObject,
                          loaded["site"] is JSONObject, loaded["posts"] is [Any] else {
                        reply(nil, "新站点读取失败，已保留原站点。请检查新站点文件和访问权限。")
                        return
                    }
                    do {
                        try key.write(to: self.base.appendingPathComponent("active.txt"), atomically: true, encoding: .utf8)
                        self.root = dir
                        self.loader.root = dir
                        self.engine = candidate
                        self.startupSelectionMissing = false
                        reply(loaded, nil)
                    } catch { reply(nil, "无法切换站点，原站点保持不变。") }
                }
            }
        case "drag":
            if let event = NSApp.currentEvent, event.type == .leftMouseDown || event.type == .leftMouseDragged {
                window.performDrag(with: event)
            }
            reply(true, nil)
        case "pickImage", "pickImages", "pickFolder", "pickBackup", "pickDraft", "pickKey":
            if testing && action == "pickImages" { reply([String](), nil) }
            else if testing && (action == "pickBackup" || action == "pickDraft") {
                let fixture = base.appendingPathComponent(action == "pickDraft" ? "draft-fixture.json" : "fixture.json")
                reply(FileManager.default.fileExists(atPath: fixture.path) ? fixture.path : "", nil)
            }
            else if testing { reply("", nil) }
            else { choose(action, reply: reply) }
        case "updatePrefs", "setUpdatePrefs", "updateTick":
            // Global opt-in lives outside all exported or restored site data.
            let settings = UserDefaults.standard
            if testing {
                reply(action == "updateTick" ? false as Any : ["auto": false, "channel": "stable"] as JSONObject, nil)
                return
            }
            let prefix = "AstroDesk.release."
            if action == "setUpdatePrefs" {
                guard let channel = payload["channel"] as? String, ["stable","preview"].contains(channel),
                      let enabled = payload["auto"] as? Bool else { reply(nil, "更新选项无效。"); return }
                settings.set(channel, forKey: prefix+"channel")
                settings.set(enabled, forKey: prefix+"enabled")
            }
            let auto = settings.bool(forKey: prefix+"enabled")
            if action == "updateTick" {
                let now = Date().timeIntervalSince1970
                let due = auto && now - settings.double(forKey: prefix+"last") >= 86400
                if due { settings.set(now, forKey: prefix+"last") }
                reply(due, nil)
            } else {
                reply(["auto":auto, "channel":settings.string(forKey: prefix+"channel") == "preview" ? "preview" : "stable"] as JSONObject, nil)
            }
        case "releaseCheck" where testing:
            reply(nil, "自测模式不检查线上版本。")
        case "openData":
            reply(!testing && NSWorkspace.shared.open(root), nil)
        case "openURL":
            guard !testing, let raw = payload["url"] as? String, let url = URL(string: raw),
                  url.scheme?.lowercased() == "https", url.host != nil,
                  url.user == nil, url.password == nil else { reply(nil, "仅可打开 HTTPS 地址。"); return }
            reply(NSWorkspace.shared.open(url), nil)
        case "capture" where testing:
            capture(payload["name"] as? String ?? "window", reply: reply)
        case "testDone" where testing:
            reply(true, nil)
            completeTest(payload)
        default:
            engine.dispatch(action, payload, reply: reply)
        }
    }

    private func capture(_ name: String, reply: @escaping Reply) {
        guard name.range(of: "^[a-zA-Z0-9_-]{1,64}$", options: .regularExpression) != nil else {
            reply(nil, "截图名称只允许字母、数字、连字符和下划线。")
            return
        }
        web.takeSnapshot(with: nil) { image, error in
            let url = self.base.appendingPathComponent(name + ".png")
            guard let image, let data = image.tiffRepresentation, let rep = NSBitmapImageRep(data: data),
                  let png = rep.representation(using: .png, properties: [:]) else {
                reply(nil, error?.localizedDescription ?? "截图失败。")
                return
            }
            do {
                try png.write(to: url, options: .atomic)
                reply(url.path, nil)
            } catch {
                reply(nil, error.localizedDescription)
            }
        }
    }

    private func completeTest(_ payload: JSONObject) {
        guard testing, !tested else { return }
        tested = true
        do {
            let data = try JSONSerialization.data(withJSONObject: payload, options: [.prettyPrinted, .sortedKeys])
            try data.write(to: base.appendingPathComponent("test-result.json"), options: .atomic)
        } catch {
            FileHandle.standardError.write(Data("无法写入自测结果。\n".utf8))
        }
        engine.drain {
            self.finishing = true
            NSApp.terminate(nil)
        }
    }
}

@main
@MainActor
private enum AstroDesk {
    static func main() {
        let application = NSApplication.shared
        let delegate = Studio()
        application.setActivationPolicy(.regular)
        application.delegate = delegate
        withExtendedLifetime(delegate) { application.run() }
    }
}
