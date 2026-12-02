package com.mido.chat;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
    private static final String URL = "https://mido-chat-ali.netlify.app/app/";
    private WebView web;
    private ValueCallback<Uri[]> chooser;
    private PermissionRequest pending;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = cb;
                try {
                    startActivityForResult(p.createIntent(), 7);
                } catch (Exception e) {
                    chooser = null;
                    return false;
                }
                return true;
            }

            @Override
            public void onPermissionRequest(final PermissionRequest req) {
                runOnUiThread(new Runnable() {
                    public void run() {
                        boolean mic = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
                        boolean cam = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
                        if (mic && cam) {
                            req.grant(req.getResources());
                        } else {
                            pending = req;
                            java.util.ArrayList<String> need = new java.util.ArrayList<>();
                            if (!mic) need.add(Manifest.permission.RECORD_AUDIO);
                            if (!cam) need.add(Manifest.permission.CAMERA);
                            requestPermissions(need.toArray(new String[0]), 9);
                        }
                    }
                });
            }
        });
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void openGoogle(String url) {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            }

            @JavascriptInterface
            public int appVersion() {
                return 5;
            }

            // blocks screenshots and screen recording while a snap is open
            @JavascriptInterface
            public void secure(final boolean on) {
                runOnUiThread(new Runnable() {
                    public void run() {
                        if (on) getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
                        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
                    }
                });
            }
        }, "SnapNative");
        setContentView(web);
        Uri d = getIntent().getData();
        web.loadUrl(d != null && d.getFragment() != null ? URL + "#" + d.getFragment() : URL);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        if (code == 9 && pending != null) {
            boolean cam = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            if (cam) {
                pending.grant(pending.getResources());
            } else {
                pending.deny();
            }
            pending = null;
        }
        super.onRequestPermissionsResult(code, perms, res);
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        Uri d = i.getData();
        if (d != null && d.getFragment() != null) web.loadUrl(URL + "#" + d.getFragment());
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == 7 && chooser != null) {
            chooser.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data));
            chooser = null;
        }
        super.onActivityResult(req, res, data);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
}
