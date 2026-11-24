import UIKit
import Capacitor

/**
 The app's web view controller (set as the custom class in Main.storyboard).
 Registers Cine Ezhuthu's own native plugins, which live in this app target rather than npm.
 */
class CineBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        // on-device handwriting recognition (Google ML Kit Digital Ink)
        bridge?.registerPluginInstance(MLKitDigitalInkPlugin())
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        // Apple Pencil writes on the page; let the web view own every touch without delays
        webView?.scrollView.delaysContentTouches = false
        webView?.scrollView.contentInsetAdjustmentBehavior = .never
    }
}
