package com.cineezhuthu.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // the app's own plugin: on-device handwriting recognition (Google ML Kit Digital Ink)
        registerPlugin(MLKitDigitalInkPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
