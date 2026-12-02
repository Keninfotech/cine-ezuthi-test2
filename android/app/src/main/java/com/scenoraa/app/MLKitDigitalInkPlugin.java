package com.scenoraa.app;

import android.content.Context;
import android.os.StatFs;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.common.MlKitException;
import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.common.model.RemoteModelManager;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognition;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognitionModel;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognitionModelIdentifier;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognizer;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognizerOptions;
import com.google.mlkit.vision.digitalink.recognition.Ink;
import com.google.mlkit.vision.digitalink.recognition.RecognitionContext;
import com.google.mlkit.vision.digitalink.recognition.WritingArea;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

/**
 * Google ML Kit Digital Ink Recognition for Scenoraa.
 *
 * Handwriting is recognised entirely on the device. Each language model (~20 MB) is downloaded
 * once by downloadModel(); after that recognize() needs no network at all.
 *
 * JS side: src/native/mlkitInk.ts  (registerPlugin('MLKitDigitalInk'))
 */
@CapacitorPlugin(name = "MLKitDigitalInk")
public class MLKitDigitalInkPlugin extends Plugin {

    private final RemoteModelManager modelManager = RemoteModelManager.getInstance();
    /** one recognizer per language, reused between calls */
    private final Map<String, DigitalInkRecognizer> recognizers = new HashMap<>();

    private DigitalInkRecognitionModel model(String tag) throws MlKitException {
        DigitalInkRecognitionModelIdentifier id = DigitalInkRecognitionModelIdentifier.fromLanguageTag(tag);
        if (id == null) throw new MlKitException("Handwriting is not supported for language " + tag, MlKitException.INVALID_ARGUMENT);
        return DigitalInkRecognitionModel.builder(id).build();
    }

    @PluginMethod
    public void isModelDownloaded(PluginCall call) {
        try {
            DigitalInkRecognitionModel m = model(call.getString("lang", "en-US"));
            modelManager.isModelDownloaded(m)
                .addOnSuccessListener(ok -> {
                    JSObject r = new JSObject();
                    r.put("downloaded", ok);
                    call.resolve(r);
                })
                .addOnFailureListener(e -> call.reject(e.getMessage()));
        } catch (MlKitException e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void downloadModel(PluginCall call) {
        try {
            DigitalInkRecognitionModel m = model(call.getString("lang", "en-US"));
            modelManager.download(m, new DownloadConditions.Builder().build())
                .addOnSuccessListener(v -> {
                    JSObject r = new JSObject();
                    r.put("downloaded", true);
                    call.resolve(r);
                })
                .addOnFailureListener(e -> call.reject("Could not download the handwriting model: " + e.getMessage()));
        } catch (MlKitException e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void deleteModel(PluginCall call) {
        String tag = call.getString("lang", "en-US");
        try {
            DigitalInkRecognizer old = recognizers.remove(tag);
            if (old != null) old.close();
            modelManager.deleteDownloadedModel(model(tag))
                .addOnSuccessListener(v -> {
                    JSObject r = new JSObject();
                    r.put("deleted", true);
                    call.resolve(r);
                })
                .addOnFailureListener(e -> call.reject(e.getMessage()));
        } catch (MlKitException e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void getAvailableStorageMb(PluginCall call) {
        try {
            StatFs stat = new StatFs(getContext().getFilesDir().getAbsolutePath());
            long availableBytes = stat.getAvailableBytes();
            JSObject r = new JSObject();
            r.put("availableMb", (double) availableBytes / (1024.0 * 1024.0));
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Could not read storage space: " + e.getMessage());
        }
    }

    @PluginMethod
    public void recognize(PluginCall call) {
        String tag = call.getString("lang", "en-US");
        JSArray strokes = call.getArray("strokes");
        if (strokes == null) {
            call.reject("No strokes");
            return;
        }
        try {
            Ink.Builder ink = Ink.builder();
            for (int i = 0; i < strokes.length(); i++) {
                JSONArray pts = strokes.getJSONArray(i);
                if (pts.length() == 0) continue;
                Ink.Stroke.Builder sb = Ink.Stroke.builder();
                for (int j = 0; j < pts.length(); j++) {
                    JSONObject p = pts.getJSONObject(j);
                    sb.addPoint(Ink.Point.create((float) p.getDouble("x"), (float) p.getDouble("y"), p.optLong("t", 0)));
                }
                ink.addStroke(sb.build());
            }

            DigitalInkRecognizer recognizer = recognizers.get(tag);
            if (recognizer == null) {
                recognizer = DigitalInkRecognition.getClient(DigitalInkRecognizerOptions.builder(model(tag)).build());
                recognizers.put(tag, recognizer);
            }

            float w = Math.max(1, call.getInt("width", 800));
            float h = Math.max(1, call.getInt("height", 200));
            RecognitionContext context = RecognitionContext.builder()
                .setPreContext(call.getString("preContext", ""))
                .setWritingArea(new WritingArea(w, h))
                .build();

            recognizer.recognize(ink.build(), context)
                .addOnSuccessListener(result -> {
                    JSArray out = new JSArray();
                    for (var c : result.getCandidates()) out.put(c.getText());
                    JSObject r = new JSObject();
                    r.put("candidates", out);
                    call.resolve(r);
                })
                .addOnFailureListener(e -> call.reject("Recognition failed: " + e.getMessage()));
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    /** Native print sheet (Save as PDF / printer) for an HTML screenplay — keeps Indic shaping. */
    @PluginMethod
    public void printHtml(PluginCall call) {
        String html = call.getString("html", "");
        String name = call.getString("name", "Screenplay");
        getActivity().runOnUiThread(() -> {
            WebView view = new WebView(getContext());
            view.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageFinished(WebView v, String url) {
                    PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                    PrintDocumentAdapter adapter = v.createPrintDocumentAdapter(name);
                    PrintAttributes attrs = new PrintAttributes.Builder()
                        .setMediaSize(PrintAttributes.MediaSize.NA_LETTER)
                        .build();
                    pm.print(name, adapter, attrs);
                    JSObject r = new JSObject();
                    r.put("done", true);
                    call.resolve(r);
                }
            });
            view.loadDataWithBaseURL("https://localhost/", html, "text/html", "UTF-8", null);
        });
    }

    @Override
    protected void handleOnDestroy() {
        for (DigitalInkRecognizer r : recognizers.values()) r.close();
        recognizers.clear();
    }
}
