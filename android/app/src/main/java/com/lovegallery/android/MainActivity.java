package com.lovegallery.android;

import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(GalleryMediaPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        getBridge().getWebView().getSettings().setAllowContentAccess(true);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() != null && getBridge().getWebView().canGoBack()) {
                    getBridge().getWebView().goBack();
                } else {
                    finish();
                }
            }
        });
    }
}
