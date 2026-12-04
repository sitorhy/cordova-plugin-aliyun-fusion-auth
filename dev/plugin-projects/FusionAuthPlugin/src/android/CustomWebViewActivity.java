package io.fusionauth.cordova;

import android.app.Activity;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.annotation.Nullable;
import androidx.appcompat.widget.Toolbar;

import com.mobile.auth.gatewayauth.Constant;

/**
 * @ProjectName: NumberAuthSDK_Standard_Android
 * @Package: com.aliqin.mytel.auth
 * @ClassName: CustomWebView
 * @Description: 自定义协议展示页
 * @Author: liuqi
 * @CreateDate: 2021/3/25 4:04 PM
 * @Version: 1.0
 *
 * 界面布局见 src/res/layout/activity_custom_web.xml，可自行修改该文件定制样式。
 */
public class CustomWebViewActivity extends Activity {
    private WebView mWebView;
    private Toolbar mToolbar;

    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(ResourceUtils.id(this, "activity_custom_web", "layout"));
        String mUrl = getIntent().getStringExtra(Constant.PROTOCOL_WEB_VIEW_URL);
        String mName = getIntent().getStringExtra(Constant.PROTOCOL_WEB_VIEW_NAME);
        setRequestedOrientation(
                getIntent().getIntExtra(Constant.PROTOCOL_WEB_VIEW_ORIENTATION, ActivityInfo.SCREEN_ORIENTATION_PORTRAIT));
        mWebView = findViewById(ResourceUtils.id(this, "webView", "id"));
        // 显式白底：避免网页未加载完或背景透明时透出主题底色
        mWebView.setBackgroundColor(Color.WHITE);
        mToolbar = findViewById(ResourceUtils.id(this, "toolbar", "id"));
        mToolbar.setTitle(mName == null ? "协议" : mName);
        // 协议页是独立 Activity，靠导航图标返回，否则只能依赖物理返回键
        mToolbar.setNavigationOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                finish();
            }
        });
        initWebView();
        if (mUrl != null) {
            mWebView.loadUrl(mUrl);
        }
        mWebView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                // 锁死浅色：网页若自带 prefers-color-scheme: dark 适配，也按浅色渲染
                view.evaluateJavascript(
                        "document.documentElement.style.colorScheme='light';", null);
            }
        });
    }

    private void initWebView() {
        WebSettings wvSettings = mWebView.getSettings();
        // 是否阻止网络图像
        wvSettings.setBlockNetworkImage(false);
        // 是否阻止网络请求
        wvSettings.setBlockNetworkLoads(false);
        // 是否加载JS
        wvSettings.setJavaScriptEnabled(true);
        wvSettings.setJavaScriptCanOpenWindowsAutomatically(true);
        //覆盖方式启动缓存
        wvSettings.setCacheMode(WebSettings.LOAD_DEFAULT);
        // 使用广泛视窗
        wvSettings.setUseWideViewPort(true);
        wvSettings.setLoadWithOverviewMode(true);
        wvSettings.setDomStorageEnabled(true);
        //是否支持缩放
        wvSettings.setBuiltInZoomControls(false);
        wvSettings.setSupportZoom(false);
        //不显示缩放按钮
        wvSettings.setDisplayZoomControls(false);
        wvSettings.setAllowFileAccess(true);
        wvSettings.setDatabaseEnabled(true);
        mWebView.setVerticalScrollbarOverlay(false); //不出现指定的垂直滚动条有叠加样式

        // 关闭 WebView 强制深色（系统深色模式下会把白底网页反色成黑底白字），
        // compileSdk 32 下只能调到 API 29 的 setForceDark
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            wvSettings.setForceDark(WebSettings.FORCE_DARK_OFF);
        }
        wvSettings.setUseWideViewPort(true);//设定支持viewport
        wvSettings.setBuiltInZoomControls(true);//设置出现缩放工具
        wvSettings.setDisplayZoomControls(false);//设置缩放工具隐藏
        wvSettings.setSupportZoom(true);//设定支持缩放
        //缓存相关
        //wvSettings.setAppCacheEnabled(true);
        wvSettings.setDomStorageEnabled(true);
        wvSettings.setDatabaseEnabled(true);
    }
}
