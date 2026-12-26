package com.sporttv.tv;

import android.app.Activity;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.net.http.SslCertificate;
import android.net.http.SslError;
import android.os.Bundle;
import android.text.InputFilter;
import android.text.InputType;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Collection;
import java.util.List;
import java.util.Locale;

/**
 * Android TV display shell. The TV WebView loads the existing web game and
 * executes its rendering, AI and motion solving locally; the PC only serves
 * static assets and relays phone samples/signalling.
 */
public class MainActivity extends Activity {
    private static final String PREFS = "sporttv_tv";
    private static final String KEY_SERVER = "server";
    private static final String KEY_LIMIT_RES = "limit_resolution";
    private static final String GAME_PATH = "/game?tvdiag=1";
    private static final int LIMIT_WIDTH = 1280;
    private static final String CAPABILITY_PROBE =
            "(function(){var m=[];try{var c=document.createElement('canvas');var g=c.getContext('webgl2');"
                    + "if(!g)m.push('WebGL2');if(g&&g.getExtension('WEBGL_lose_context'))g.getExtension('WEBGL_lose_context').loseContext();"
                    + "}catch(e){m.push('WebGL2');}"
                    + "try{if(typeof CanvasRenderingContext2D==='undefined'||typeof CanvasRenderingContext2D.prototype.roundRect!=='function')m.push('roundRect');}catch(e){m.push('roundRect');}"
                    + "try{if(typeof HTMLDialogElement==='undefined'||typeof HTMLDialogElement.prototype.showModal!=='function')m.push('dialog');}catch(e){m.push('dialog');}"
                    + "try{if(!window.isSecureContext)m.push('HTTPS');}catch(e){m.push('HTTPS');}"
                    + "return m.length?'missing:'+m.join(','):'ok';})()";

    private SharedPreferences prefs;
    private FrameLayout root;
    private WebView webView;
    private EditText serverInput;
    private EditText codeInput;
    private TextView statusText;
    private CheckBox limitResolution;
    private String remoteScript = "";
    private String expectedHost = "";
    private int renderCapWidth = 0;
    private boolean checkedPage = false;

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private String readAsset(String name) {
        StringBuilder builder = new StringBuilder();
        try (InputStream input = getAssets().open(name);
             BufferedReader reader = new BufferedReader(new InputStreamReader(input, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) builder.append(line).append('\n');
        } catch (Exception ignored) {
            // The shell still works without the injected remote helper; logs in
            // the page may be the only diagnostics on such a stripped APK.
        }
        return builder.toString();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        remoteScript = readAsset("tv-remote.js");
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.background));
        setContentView(root);
        showSetup(null);
    }

    private void showSetup(String error) {
        if (webView != null) {
            root.removeView(webView);
            webView.destroy();
            webView = null;
        }
        root.removeAllViews();

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(getColor(R.color.background));

        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(72), dp(32), dp(72), dp(32));
        panel.setGravity(Gravity.CENTER_VERTICAL);
        scroll.addView(panel, new ScrollView.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        TextView title = new TextView(this);
        title.setText("SportTV 电视端");
        title.setTextColor(getColor(R.color.text_primary));
        title.setTextSize(34);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        panel.addView(title, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        TextView subtitle = new TextView(this);
        subtitle.setText("Android TV WebView 显示端 · 电脑只提供服务和转发");
        subtitle.setTextColor(getColor(R.color.accent));
        subtitle.setTextSize(19);
        subtitle.setPadding(0, dp(6), 0, dp(14));
        panel.addView(subtitle);

        TextView instructions = new TextView(this);
        instructions.setText("1. 保持电脑上的 SportTV 服务运行（电脑诊断页 http://localhost:5173/diagnostics）。\n"
                + "2. 在电脑诊断页点击“生成电视授权码”，得到 6 位一次性授权码（2 分钟内有效）。\n"
                + "3. 输入电脑的局域网 HTTPS 地址和授权码，确认后在电视上查看手机二维码。\n"
                + "手机仍使用浏览器扫码；电视执行页面渲染、AI 和体感解算，电脑不渲染球场。");
        instructions.setTextColor(getColor(R.color.text_secondary));
        instructions.setTextSize(18);
        instructions.setLineSpacing(0, 1.16f);
        instructions.setPadding(0, 0, 0, dp(20));
        panel.addView(instructions);

        TextView serverLabel = new TextView(this);
        serverLabel.setText("电脑服务地址（https://电脑局域网IP:5443）");
        serverLabel.setTextColor(getColor(R.color.text_primary));
        serverLabel.setTextSize(19);
        panel.addView(serverLabel);

        serverInput = new EditText(this);
        serverInput.setSingleLine(true);
        serverInput.setTextSize(24);
        serverInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        serverInput.setHint("https://192.168.8.106:5443");
        serverInput.setHintTextColor(getColor(R.color.text_secondary));
        serverInput.setTextColor(getColor(R.color.text_primary));
        serverInput.setBackgroundTintList(ColorStateList.valueOf(getColor(R.color.accent)));
        serverInput.setPadding(dp(14), dp(12), dp(14), dp(12));
        String saved = prefs.getString(KEY_SERVER, "");
        serverInput.setText(saved);
        serverInput.setSelection(serverInput.getText().length());
        panel.addView(serverInput, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        TextView codeLabel = new TextView(this);
        codeLabel.setText("电视授权码（6 位，一次性，2 分钟内有效）");
        codeLabel.setTextColor(getColor(R.color.text_primary));
        codeLabel.setTextSize(19);
        codeLabel.setPadding(0, dp(18), 0, 0);
        panel.addView(codeLabel);

        codeInput = new EditText(this);
        codeInput.setSingleLine(true);
        codeInput.setTextSize(28);
        codeInput.setInputType(InputType.TYPE_CLASS_NUMBER);
        codeInput.setFilters(new InputFilter[]{new InputFilter.LengthFilter(6)});
        codeInput.setHint("000000");
        codeInput.setHintTextColor(getColor(R.color.text_secondary));
        codeInput.setTextColor(getColor(R.color.text_primary));
        codeInput.setBackgroundTintList(ColorStateList.valueOf(getColor(R.color.accent)));
        codeInput.setPadding(dp(14), dp(12), dp(14), dp(12));
        panel.addView(codeInput, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        limitResolution = new CheckBox(this);
        limitResolution.setText("限制渲染分辨率（最多 1280 像素宽，可选画质/帧率折中）");
        limitResolution.setTextColor(getColor(R.color.text_secondary));
        limitResolution.setTextSize(18);
        limitResolution.setChecked(prefs.getBoolean(KEY_LIMIT_RES, false));
        limitResolution.setPadding(0, dp(14), 0, 0);
        panel.addView(limitResolution, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        Button connect = new Button(this);
        connect.setText("连接电视");
        connect.setTextSize(24);
        connect.setAllCaps(false);
        connect.setTextColor(getColor(R.color.background));
        connect.setBackgroundTintList(ColorStateList.valueOf(getColor(R.color.accent)));
        connect.setFocusable(true);
        connect.setFocusableInTouchMode(true);
        connect.setPadding(dp(24), dp(14), dp(24), dp(14));
        connect.setOnClickListener(v -> connect());
        LinearLayout.LayoutParams connectParams = new LinearLayout.LayoutParams(
                dp(320), ViewGroup.LayoutParams.WRAP_CONTENT);
        connectParams.topMargin = dp(24);
        connectParams.gravity = Gravity.START;
        panel.addView(connect, connectParams);

        statusText = new TextView(this);
        statusText.setText(error != null ? error : "");
        statusText.setTextColor(getColor(error != null ? R.color.error : R.color.text_secondary));
        statusText.setTextSize(18);
        statusText.setPadding(0, dp(16), 0, 0);
        statusText.setFocusable(false);
        panel.addView(statusText, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        TextView note = new TextView(this);
        note.setText("提示：服务器证书必须由随 APK 内置的 SportTV 本机根证书签发并匹配主机名；证书轮换后需要重新构建 APK。\n"
                + "球场中按遥控器“菜单/信息”键可切换性能诊断；返回键会关闭弹窗或暂停/继续；暂停后可用方向键选择退出或再来一组。");
        note.setTextColor(getColor(R.color.text_secondary));
        note.setTextSize(15);
        note.setPadding(0, dp(18), 0, 0);
        panel.addView(note);

        root.addView(scroll, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        if (saved.isEmpty()) serverInput.requestFocus();
        else connect.requestFocus();
    }

    private void setStatus(String message, boolean error) {
        if (statusText != null) {
            statusText.setText(message);
            statusText.setTextColor(getColor(error ? R.color.error : R.color.text_secondary));
        }
    }

    private String normalizeServer(String raw) {
        String value = raw.trim();
        while (value.endsWith("/")) value = value.substring(0, value.length() - 1);
        if (value.isEmpty()) return null;
        Uri uri = Uri.parse(value);
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null
                || uri.getHost().isEmpty() || uri.getUserInfo() != null
                || uri.getQuery() != null || uri.getFragment() != null) return null;
        String path = uri.getPath();
        if (path != null && !path.isEmpty() && !"/".equals(path)) return null;
        int port = uri.getPort();
        if (port == -1) port = 443;
        if (port < 1 || port > 65535) return null;
        String host = uri.getHost();
        if (host.contains(":")) host = "[" + host + "]";
        return "https://" + host + ":" + port;
    }

    private void connect() {
        String server = normalizeServer(serverInput.getText().toString());
        if (server == null) {
            setStatus("服务器地址格式不正确。请输入电脑局域网 HTTPS 地址，例如 https://192.168.8.106:5443。", true);
            serverInput.requestFocus();
            return;
        }
        String code = codeInput.getText().toString().trim();
        if (!code.matches("\\d{6}")) {
            setStatus("请输入电脑诊断页生成的 6 位电视授权码。", true);
            codeInput.requestFocus();
            return;
        }
        boolean limit = limitResolution != null && limitResolution.isChecked();
        prefs.edit().putString(KEY_SERVER, server).putBoolean(KEY_LIMIT_RES, limit).apply();
        openWebView(server, code, limit);
    }

    private void openWebView(String server, String code, boolean limitResolutionOn) {
        if (webView != null) {
            root.removeView(webView);
            webView.destroy();
        }
        root.removeAllViews();
        expectedHost = Uri.parse(server).getHost();
        renderCapWidth = limitResolutionOn ? LIMIT_WIDTH : 0;
        checkedPage = false;
        webView = new WebView(this);
        webView.setBackgroundColor(getColor(R.color.background));
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportZoom(false);
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        webView.addJavascriptInterface(new TvBridge(), "SportTvTv");
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                if (renderCapWidth > 0) {
                    String cap = "(function(){try{var real=window.devicePixelRatio||1;var cap="
                            + renderCapWidth
                            + ";Object.defineProperty(window,'devicePixelRatio',{configurable:true,get:function(){"
                            + "var w=window.innerWidth||960;return Math.min(real,cap/w);}});"
                            + "setTimeout(function(){try{window.dispatchEvent(new Event('resize'))}catch(e){}},800);"
                            + "}catch(e){}})()";
                    view.evaluateJavascript(cap, null);
                }
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                // Normal validation happens first (hostname, expiry, network
                // security config). Only the local trust-anchor gap may fall
                // back to the pinned CA, and only for a matching hostname.
                boolean trustOnly = error != null && error.getPrimaryError() == SslError.SSL_UNTRUSTED;
                if (trustOnly && trustedLocalServer(error.getCertificate(), expectedHost)) {
                    handler.proceed();
                    return;
                }
                handler.cancel();
                view.post(() -> showSetup("电视无法信任或验证服务器证书。请确认地址使用电脑当前局域网 IP、"
                        + "电脑证书未过期且与 APK 内置的本地根证书一致；证书轮换后需重新构建 APK。"));
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request,
                                        WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    String description = error != null ? String.valueOf(error.getDescription()) : "网络错误";
                    view.post(() -> showSetup("无法打开电视页面（" + description
                            + "）。请检查 Wi-Fi、电脑服务地址，以及手机/电视是否处于同一可信局域网。"));
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request,
                                            android.webkit.WebResourceResponse errorResponse) {
                if (request != null && request.isForMainFrame() && errorResponse != null
                        && errorResponse.getStatusCode() >= 400) {
                    view.post(() -> showSetup("电脑返回 HTTP " + errorResponse.getStatusCode()
                            + "。请确认 SportTV 服务正在运行且已更新到支持电视授权的版本。"));
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (checkedPage) return;
                checkedPage = true;
                view.evaluateJavascript(CAPABILITY_PROBE, value -> {
                    if (value == null) {
                        view.post(() -> showSetup("当前电视 WebView 没有返回能力检测结果，"
                                + "该版本可能过旧。请更新 Android System WebView，或改用 HDMI。"));
                        return;
                    }
                    String raw = value.replace("\\\"", "\"");
                    if (raw.contains("missing:")) {
                        int start = raw.indexOf("missing:") + "missing:".length();
                        int end = raw.indexOf('"', start);
                        String tokens = end >= 0 ? raw.substring(start, end) : raw.substring(start);
                        String message = "当前电视 WebView 能力不足：" + describeMissing(tokens)
                                + "。请更新 Android System WebView 后重试；无法更新时请保留 HDMI 方案。";
                        view.post(() -> showSetup(message));
                        return;
                    }
                    if (!remoteScript.isEmpty()) view.evaluateJavascript(remoteScript, null);
                });
            }
        });
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        webView.requestFocus();
        webView.loadUrl(server + GAME_PATH + (limitResolutionOn ? "&tvres=720" : "") + "#tv=" + code);
    }

    private String describeMissing(String tokens) {
        StringBuilder missing = new StringBuilder();
        for (String token : tokens.split(",")) {
            if (missing.length() > 0) missing.append('、');
            switch (token.trim()) {
                case "WebGL2":
                    missing.append("WebGL 2（球场 3D 渲染需要）");
                    break;
                case "roundRect":
                    missing.append("Canvas roundRect（球场纹理生成需要）");
                    break;
                case "dialog":
                    missing.append("HTMLDialogElement（配对弹窗需要）");
                    break;
                case "HTTPS":
                    missing.append("HTTPS 安全上下文");
                    break;
                default:
                    missing.append(token.trim());
            }
        }
        return missing.toString();
    }

    private class TvBridge {
        @JavascriptInterface
        public void onAuthExpired() {
            runOnUiThread(() -> showSetup("电视授权已失效、已过期或被撤销。"
                    + "请在电脑诊断页 http://localhost:5173/diagnostics 重新生成电视授权码后重试。"));
        }
    }

    private X509Certificate localLeaf(SslCertificate sslCertificate) {
        if (sslCertificate == null) return null;
        try {
            Bundle state = SslCertificate.saveState(sslCertificate);
            byte[] bytes = state != null ? state.getByteArray("x509-certificate") : null;
            if (bytes == null) return null;
            CertificateFactory factory = CertificateFactory.getInstance("X.509");
            X509Certificate leaf = (X509Certificate) factory.generateCertificate(
                    new ByteArrayInputStream(bytes));
            leaf.checkValidity();
            X509Certificate ca;
            try (InputStream in = getResources().openRawResource(R.raw.sporttv_ca)) {
                ca = (X509Certificate) factory.generateCertificate(in);
            }
            leaf.verify(ca.getPublicKey());
            return leaf;
        } catch (Exception exception) {
            return null;
        }
    }

    private boolean trustedLocalServer(SslCertificate sslCertificate, String host) {
        X509Certificate leaf = localLeaf(sslCertificate);
        return leaf != null && host != null && hostnameMatches(leaf, host);
    }

    private static boolean hostnameMatches(X509Certificate leaf, String host) {
        String normalizedHost = host.toLowerCase(Locale.ROOT);
        if (normalizedHost.startsWith("[") && normalizedHost.endsWith("]"))
            normalizedHost = normalizedHost.substring(1, normalizedHost.length() - 1);
        boolean ipHost = normalizedHost.matches("^\\d{1,3}(\\.\\d{1,3}){3}$")
                || normalizedHost.contains(":");
        try {
            Collection<List<?>> names = leaf.getSubjectAlternativeNames();
            if (names == null) return false;
            for (List<?> name : names) {
                int type = ((Number) name.get(0)).intValue();
                Object value = name.get(1);
                if (ipHost && type == 7) {
                    String candidate = value instanceof String
                            ? canonicalIp((String) value)
                            : value instanceof byte[] ? canonicalIp((byte[]) value) : null;
                    if (candidate != null && candidate.equals(canonicalIp(normalizedHost)))
                        return true;
                } else if (!ipHost && type == 2 && value instanceof String) {
                    String dns = ((String) value).toLowerCase(Locale.ROOT);
                    if (dns.equals(normalizedHost)) return true;
                    if (dns.startsWith("*.") && normalizedHost.endsWith(dns.substring(1))
                            && normalizedHost.indexOf('.') < normalizedHost.length() - dns.length() + 1)
                        return true;
                }
            }
        } catch (Exception ignored) {
            return false;
        }
        return false;
    }

    private static String canonicalIp(String literal) {
        try {
            return InetAddress.getByName(literal).getHostAddress();
        } catch (Exception exception) {
            return null;
        }
    }

    private static String canonicalIp(byte[] bytes) {
        try {
            return InetAddress.getByAddress(bytes).getHostAddress();
        } catch (Exception exception) {
            return null;
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (webView != null && event.getAction() == KeyEvent.ACTION_UP
                && (event.getKeyCode() == KeyEvent.KEYCODE_MENU
                || event.getKeyCode() == KeyEvent.KEYCODE_INFO)) {
            webView.evaluateJavascript(
                    "(function(){if(window.__sporttvPerfToggle){window.__sporttvPerfToggle();return 'ok'}return 'none'})()",
                    null);
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript(
                    "(window.__sporttvTvRemote && window.__sporttvTvRemote.back) ? window.__sporttvTvRemote.back() : 'none'",
                    value -> {
                        if (value == null || value.contains("none")) showSetup(null);
                    });
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) webView.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            root.removeView(webView);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
