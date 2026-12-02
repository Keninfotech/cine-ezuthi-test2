import Foundation
import UIKit
import Capacitor
import MLKitCommon
import MLKitDigitalInkRecognition

/**
 Google ML Kit Digital Ink Recognition for Scenoraa (iPad + Apple Pencil).

 Handwriting is recognised entirely on the device. Each language model (~20 MB) is downloaded
 once with downloadModel(); after that recognize() needs no network at all.

 JS side: src/native/mlkitInk.ts  (registerPlugin('MLKitDigitalInk'))
 Registered in CineBridgeViewController.capacitorDidLoad().
 */
@objc(MLKitDigitalInkPlugin)
public class MLKitDigitalInkPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MLKitDigitalInkPlugin"
    public let jsName = "MLKitDigitalInk"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "recognize", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "isModelDownloaded", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "downloadModel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteModel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getAvailableStorageMb", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "printHtml", returnType: CAPPluginReturnPromise),
    ]

    private let modelManager = ModelManager.modelManager()
    /** one recognizer per language, reused between calls */
    private var recognizers: [String: DigitalInkRecognizer] = [:]
    /** pending downloadModel() calls, resolved by ML Kit's download notifications */
    private var pendingDownloads: [String: [CAPPluginCall]] = [:]
    private var downloadTimeouts: [String: DispatchWorkItem] = [:]
    private var observers: [NSObjectProtocol] = []

    override public func load() {
        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: .mlkitModelDownloadDidSucceed, object: nil, queue: .main) { [weak self] note in
            self?.finishDownload(note, success: true)
        })
        observers.append(center.addObserver(forName: .mlkitModelDownloadDidFail, object: nil, queue: .main) { [weak self] note in
            self?.finishDownload(note, success: false)
        })
    }

    deinit {
        observers.forEach { NotificationCenter.default.removeObserver($0) }
        downloadTimeouts.values.forEach { $0.cancel() }
        downloadTimeouts.removeAll()
    }

    private func model(_ tag: String) -> DigitalInkRecognitionModel? {
        guard let id = DigitalInkRecognitionModelIdentifier(forLanguageTag: tag) else { return nil }
        return DigitalInkRecognitionModel(modelIdentifier: id)
    }

    @objc func isModelDownloaded(_ call: CAPPluginCall) {
        let tag = call.getString("lang") ?? "en-US"
        guard let m = model(tag) else { return call.reject("Handwriting is not supported for language \(tag)") }
        call.resolve(["downloaded": modelManager.isModelDownloaded(m)])
    }

    @objc func downloadModel(_ call: CAPPluginCall) {
        let tag = call.getString("lang") ?? "en-US"
        guard let m = model(tag) else { return call.reject("Handwriting is not supported for language \(tag)") }
        if modelManager.isModelDownloaded(m) { return call.resolve(["downloaded": true]) }
        call.keepAlive = true
        DispatchQueue.main.async {
            let first = self.pendingDownloads[tag] == nil
            self.pendingDownloads[tag, default: []].append(call)
            if first {
                let timeout = DispatchWorkItem { [weak self] in
                    guard let self = self else { return }
                    self.downloadTimeouts.removeValue(forKey: tag)
                    let calls = self.pendingDownloads.removeValue(forKey: tag) ?? []
                    for c in calls {
                        c.reject("Model download timed out for \(tag). Check your internet connection and retry.")
                        self.bridge?.releaseCall(c)
                    }
                }
                self.downloadTimeouts[tag] = timeout
                DispatchQueue.main.asyncAfter(deadline: .now() + 120.0, execute: timeout)
                let conditions = ModelDownloadConditions(allowsCellularAccess: true, allowsBackgroundDownloading: true)
                _ = self.modelManager.download(m, conditions: conditions)
            }
        }
    }

    private func finishDownload(_ note: Notification, success: Bool) {
        guard let remote = note.userInfo?[ModelDownloadUserInfoKey.remoteModel.rawValue] as? DigitalInkRecognitionModel else { return }
        let tag = remote.modelIdentifier.languageTag
        downloadTimeouts.removeValue(forKey: tag)?.cancel()
        let calls = pendingDownloads.removeValue(forKey: tag) ?? []
        for call in calls {
            if success {
                call.resolve(["downloaded": true])
            } else {
                let err = note.userInfo?[ModelDownloadUserInfoKey.error.rawValue] as? Error
                call.reject("Could not download the handwriting model: \(err?.localizedDescription ?? "unknown error")")
            }
            bridge?.releaseCall(call)
        }
    }

    @objc func getAvailableStorageMb(_ call: CAPPluginCall) {
        do {
            let homeUrl = URL(fileURLWithPath: NSHomeDirectory())
            let values = try homeUrl.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
            if let bytes = values.volumeAvailableCapacityForImportantUsage {
                call.resolve(["availableMb": Double(bytes) / (1024.0 * 1024.0)])
            } else {
                call.reject("Unable to determine available storage")
            }
        } catch {
            call.reject("Unable to determine available storage: \(error.localizedDescription)")
        }
    }

    @objc func deleteModel(_ call: CAPPluginCall) {
        let tag = call.getString("lang") ?? "en-US"
        guard let m = model(tag) else { return call.reject("Handwriting is not supported for language \(tag)") }
        recognizers.removeValue(forKey: tag)
        modelManager.deleteDownloadedModel(m) { error in
            if let error = error { call.reject(error.localizedDescription) } else { call.resolve(["deleted": true]) }
        }
    }

    @objc func recognize(_ call: CAPPluginCall) {
        let tag = call.getString("lang") ?? "en-US"
        guard let m = model(tag) else { return call.reject("Handwriting is not supported for language \(tag)") }
        guard modelManager.isModelDownloaded(m) else { return call.reject("Handwriting model for \(tag) is not downloaded") }
        guard let raw = call.options["strokes"] as? [[[String: Any]]] else { return call.reject("No strokes") }

        let strokes: [Stroke] = raw.compactMap { pts in
            let points: [StrokePoint] = pts.compactMap { p in
                guard let x = (p["x"] as? NSNumber)?.floatValue, let y = (p["y"] as? NSNumber)?.floatValue else { return nil }
                let t = (p["t"] as? NSNumber)?.intValue ?? 0
                return StrokePoint(x: x, y: y, t: t)
            }
            return points.isEmpty ? nil : Stroke(points: points)
        }
        guard !strokes.isEmpty else { return call.resolve(["candidates": []]) }

        let recognizer: DigitalInkRecognizer
        if let r = recognizers[tag] {
            recognizer = r
        } else {
            recognizer = DigitalInkRecognizer.digitalInkRecognizer(options: DigitalInkRecognizerOptions(model: m))
            recognizers[tag] = recognizer
        }

        let width = Float(max(1, call.getInt("width") ?? 800))
        let height = Float(max(1, call.getInt("height") ?? 200))
        let context = DigitalInkRecognitionContext(
            preContext: call.getString("preContext") ?? "",
            writingArea: WritingArea(width: width, height: height)
        )
        recognizer.recognize(ink: Ink(strokes: strokes), context: context) { result, error in
            if let error = error { return call.reject("Recognition failed: \(error.localizedDescription)") }
            call.resolve(["candidates": result?.candidates.map { $0.text } ?? []])
        }
    }

    /** Native print sheet (AirPrint / Save to Files as PDF) for an HTML screenplay. */
    @objc func printHtml(_ call: CAPPluginCall) {
        let html = call.getString("html") ?? ""
        let name = call.getString("name") ?? "Screenplay"
        DispatchQueue.main.async {
            let info = UIPrintInfo(dictionary: nil)
            info.jobName = name
            info.outputType = .general
            let controller = UIPrintInteractionController.shared
            controller.printInfo = info
            let formatter = UIMarkupTextPrintFormatter(markupText: html)
            formatter.perPageContentInsets = UIEdgeInsets(top: 36, left: 36, bottom: 36, right: 36)
            controller.printFormatter = formatter
            let done: UIPrintInteractionController.CompletionHandler = { _, _, _ in call.resolve(["done": true]) }
            if let view = self.bridge?.viewController?.view {
                let anchor = CGRect(x: view.bounds.midX, y: view.bounds.minY + 60, width: 1, height: 1)
                controller.present(from: anchor, in: view, animated: true, completionHandler: done)
            } else {
                controller.present(animated: true, completionHandler: done)
            }
        }
    }
}
