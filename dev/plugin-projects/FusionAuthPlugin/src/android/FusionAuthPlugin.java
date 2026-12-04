package io.fusionauth.cordova;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Application;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Outline;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.view.ViewParent;
import android.widget.ImageView;
import android.widget.TextView;

import androidx.core.content.ContextCompat;

import com.alicom.fusion.auth.AlicomFusionAuthCallBack;
import com.alicom.fusion.auth.AlicomFusionAuthUICallBack;
import com.alicom.fusion.auth.AlicomFusionBusiness;
import com.alicom.fusion.auth.AlicomFusionLog;
import com.alicom.fusion.auth.HalfWayVerifyResult;
import com.alicom.fusion.auth.error.AlicomFusionEvent;
import com.alicom.fusion.auth.numberauth.AlicomFusionSwitchLogin;
import com.alicom.fusion.auth.numberauth.FusionNumberAuthModel;
import com.alicom.fusion.auth.smsauth.AlicomFusionVerifyCodeView;
import com.alicom.fusion.auth.token.AlicomFusionAuthToken;
import com.alicom.fusion.auth.upsms.AlicomFusionUpSMSView;
import com.mobile.auth.gatewayauth.AuthRegisterXmlConfig;
import com.mobile.auth.gatewayauth.AuthUIControlClickListener;
import com.mobile.auth.gatewayauth.Constant;
import com.mobile.auth.gatewayauth.ResultCode;
import com.mobile.auth.gatewayauth.ui.AbstractPnsViewDelegate;

import org.apache.cordova.CordovaPlugin;
import org.apache.cordova.CallbackContext;
import org.apache.cordova.CordovaInterface;
import org.apache.cordova.CordovaWebView;

import org.apache.cordova.PluginResult;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

/**
 * This class echoes a string called from JavaScript.
 */
public class FusionAuthPlugin extends CordovaPlugin {

    private final static String TAG = "FusionAuthPlugin";
    AlicomFusionBusiness mAlicomFusionBusiness = new AlicomFusionBusiness();
    private CallbackContext mCallbackContext;

    private volatile int sum = 0;
    private AlicomFusionAuthCallBack mAlicomFusionAuthCallBack;

    private volatile boolean verifySuccess = false;
    private volatile String currentToken = "";
    private boolean sdkInited = false;
    private int dialogHeight = 600; // 一键登录Dialog高度，默认600

    /**
     * onSDKTokenUpdate 需要同步返回，但更新 token 只能由 Web 向后端请求。
     * 原生在 SDK 回调线程上放一个 requestId + CountDownLatch 进入等待，
     * 切到主线程通知 Web，Web 拿到 token 后经 resolveFusionToken 回填并唤醒。
     */
    private static final long TOKEN_UPDATE_TIMEOUT_MS = 5000;
    private final ConcurrentHashMap<String, TokenUpdateRequest> pendingTokenRequests = new ConcurrentHashMap<>();
    private final AtomicLong tokenRequestSeq = new AtomicLong();

    /** 一次「向 Web 索要新 token」的等待器，由 SDK 回调线程阻塞等待。 */
    private static class TokenUpdateRequest {
        final CountDownLatch latch = new CountDownLatch(1);
        volatile String token;
    }

    /**
     * 自定义协议查看开关。
     * false（默认）：用户点「用户协议」「个人信息保护政策」「中国移动认证服务条款」时，
     * 由插件用 CustomWebViewActivity 打开协议页。
     * true：插件只把 authEvent 抛给 JS，自己什么都不做，行为完全由业务侧决定。
     * null 表示运行时未设置过，则回退到 config.xml 的 preference。
     */
    private Boolean customProtocolView = null;
    private static final String PREF_CUSTOM_PROTOCOL_VIEW = "FusionAuthCustomProtocolView";

    /**
     * 是否隐藏一键登录弹窗里的「其他手机号登录」入口（tv_otherNumber）。
     * true（默认）：插件在弹窗展示后把它压成 GONE。
     * false：不干预，入口显隐完全由包体内 layout 决定（例如把按钮容器高度改成 0）。
     * null 表示运行时未设置过，则回退到 config.xml 的 preference。
     */
    private Boolean hideOtherLogin = null;
    private static final String PREF_HIDE_OTHER_LOGIN = "FusionAuthHideOtherLogin";

    /** ActivityLifecycleCallbacks 挂在 Application 上，进程内只需注册一次。 */
    private static boolean windowAnimationDisabled = false;

    /** 最近一次协议页被拉起的时间，用于判断 SDK 是否已通过隐式 Intent 打开协议页。 */
    private static volatile long lastProtocolPageOpenedAt = 0L;

    @Override
    public void initialize(CordovaInterface cordova, CordovaWebView webView) {
        super.initialize(cordova, webView);
        disableAuthWindowAnimation();
    }

    /**
     * 取消认证页窗口过渡动画。
     * SDK 默认给认证页配置 fusion_outactivity/fusion_inactivity 的滑入过渡
     * （model 里已用空串关闭），但认证 Activity 自身的默认窗口动画仍会播放
     * 一整页从底部滑入（白条向上移动）。这里在认证 Activity 创建时把窗口动画
     * 换成空动画样式 @style/FusionAuthNoWindowAnimation。
     */
    private void disableAuthWindowAnimation() {
        if (windowAnimationDisabled) {
            return;
        }
        Context appContext = this.cordova.getActivity().getApplicationContext();
        if (!(appContext instanceof Application)) {
            return;
        }
        windowAnimationDisabled = true;
        ((Application) appContext).registerActivityLifecycleCallbacks(new Application.ActivityLifecycleCallbacks() {
            @Override
            public void onActivityCreated(Activity activity, Bundle savedInstanceState) {
                if (activity instanceof CustomWebViewActivity) {
                    lastProtocolPageOpenedAt = SystemClock.elapsedRealtime();
                    return;
                }
                String name = activity.getClass().getName();
                if ("com.mobile.auth.gatewayauth.LoginAuthActivity".equals(name)
                        || "com.mobile.auth.gatewayauth.PrivacyDialogActivity".equals(name)
                        || "com.alicom.fusion.auth.numberauth.FusionNumberAuthActivity".equals(name)) {
                    int styleId = ResourceUtils.id(activity, "FusionAuthNoWindowAnimation", "style");
                    if (styleId != 0) {
                        try {
                            activity.getWindow().setWindowAnimations(styleId);
                        } catch (Throwable e) {
                            Log.w(TAG, "设置认证页无动画样式失败: " + name, e);
                        }
                    }
                }
            }

            @Override
            public void onActivityStarted(Activity activity) {
            }

            @Override
            public void onActivityResumed(Activity activity) {
            }

            @Override
            public void onActivityPaused(Activity activity) {
            }

            @Override
            public void onActivityStopped(Activity activity) {
            }

            @Override
            public void onActivitySaveInstanceState(Activity activity, Bundle outState) {
            }

            @Override
            public void onActivityDestroyed(Activity activity) {
            }
        });
    }

    private void checkProxyStatus(CallbackContext callbackContext) {
        try {
            JSONObject proxyInfo = new JSONObject();

            // 获取系统代理属性
            String httpHost = System.getProperty("http.proxyHost");
            String httpPort = System.getProperty("http.proxyPort");
            String httpsHost = System.getProperty("https.proxyHost");
            String httpsPort = System.getProperty("https.proxyPort");

            boolean isUsingProxy = false;
            JSONArray proxies = new JSONArray();

            // 检查 HTTP 代理
            if (httpHost != null && !httpHost.isEmpty()) {
                isUsingProxy = true;
                JSONObject httpProxy = new JSONObject();
                httpProxy.put("type", "http");
                httpProxy.put("host", httpHost);
                httpProxy.put("port", httpPort != null ? httpPort : "80");
                proxies.put(httpProxy);
            }

            // 检查 HTTPS 代理
            if (httpsHost != null && !httpsHost.isEmpty()) {
                isUsingProxy = true;
                JSONObject httpsProxy = new JSONObject();
                httpsProxy.put("type", "https");
                httpsProxy.put("host", httpsHost);
                httpsProxy.put("port", httpsPort != null ? httpsPort : "443");
                proxies.put(httpsProxy);
            }

            // 如果没有检测到系统属性代理，尝试通过其他方式检测
            if (!isUsingProxy) {
                // 检查网络连接的代理设置（Android 系统）
                Context context = this.cordova.getActivity().getApplicationContext();
                android.net.ConnectivityManager connectivityManager =
                        (android.net.ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);

                if (connectivityManager != null) {
                    android.net.NetworkInfo networkInfo = connectivityManager.getActiveNetworkInfo();
                    if (networkInfo != null && networkInfo.isConnected()) {
                        // 某些代理可能不会反映在系统属性中
                        // 这里可以根据需要添加更深入的检测逻辑
                        Log.d(TAG, "网络连接正常，未检测到代理设置");
                    }
                }
            }

            proxyInfo.put("isUsingProxy", isUsingProxy);
            proxyInfo.put("proxies", proxies);
            proxyInfo.put("proxyCount", proxies.length());

            if (isUsingProxy) {
                Log.d(TAG, "检测到代理: " + proxyInfo.toString());
            } else {
                Log.d(TAG, "未检测到代理");
            }

            callbackContext.success(proxyInfo);

        } catch (Exception e) {
            Log.e(TAG, "检查代理状态失败", e);
            callbackContext.error("检查代理状态失败: " + e.getMessage());
        }
    }

    @Override
    public boolean execute(String action, JSONArray args, CallbackContext callbackContext) throws JSONException {
        try {
            if (action.equals("startFusionAuth")) {
                String token = args.getString(0);
                String schemeCode = args.getString(1);
                // 可选参数：Dialog高度，默认为600
                if (args.length() > 2) {
                    this.dialogHeight = args.getInt(2);
                }
                mCallbackContext = callbackContext; // startFusionAuth 专用
                this.initAlicomFusionSdk(token, schemeCode, callbackContext);
                return true;
            } else if (action.equals("updateFusionToken")) {
                this.updateFusionToken(args.getString(0), callbackContext);
                return true;
            } else if (action.equals("resolveFusionToken")) {
                // Web 响应 onSDKTokenUpdate 的同步索取：回填 token 并唤醒等待线程
                this.resolveFusionToken(args.getString(0), args.getString(1), callbackContext);
                return true;
            } else if (action.equals("stopFusionAuth")) {
                this.stopFusionAuth(callbackContext);
                return true;
            } else if (action.equals("startSceneWorkflow")) {
                String code = args.getString(0);
                this.startSceneWorkflow(code, callbackContext);
                return true;
            } else if (action.equals("continueSceneWorkflow")) {
                String code = args.getString(0);
                boolean success = args.getBoolean(1);
                this.continueSceneWorkflow(code, success, callbackContext);
                return true;
            } else if (action.equals("stopSceneWorkflow")) {
                String code = args.getString(0);
                this.stopSceneWorkflow(code, callbackContext);
                return true;
            } else if (action.equals("checkProxyStatus")) {
                this.checkProxyStatus(callbackContext);
                return true;
            } else if (action.equals("setDialogHeight")) {
                int height = args.getInt(0);
                this.setDialogHeight(height, callbackContext);
                return true;
            } else if (action.equals("setCustomProtocolView")) {
                boolean enabled = args.getBoolean(0);
                this.setCustomProtocolView(enabled, callbackContext);
                return true;
            } else if (action.equals("setHideOtherLogin")) {
                boolean hidden = args.getBoolean(0);
                this.setHideOtherLogin(hidden, callbackContext);
                return true;
            }
            return false;
        } catch (Throwable e) {
            // 向 JS 返回错误
            Log.e(TAG, "融合认证异常", new Exception("请勿在模拟器调用融合认证"));
            callbackContext.error(e.getMessage());
            return false;
        }
    }

    /**
     * 辅助工具方法：将 dp 单位转换为 px 单位（SDK 属性大部分强制接收 px）
     */
    private int dpToPx(int dp) {
        float density = this.cordova.getActivity().getResources().getDisplayMetrics().density;
        return Math.round((float) dp * density);
    }

    /**
     * 屏幕宽度（dp）。
     * SDK 的 setLogBtnWidth 等尺寸属性单位是 dp，且没有 match_parent 选项，
     * 想让按钮撑满必须按屏宽自己算。
     */
    private int getScreenWidthDp() {
        android.util.DisplayMetrics dm = this.cordova.getActivity().getResources().getDisplayMetrics();
        return (int) (dm.widthPixels / dm.density);
    }

    /**
     * 给 SDK 内置的一键登录按钮加真实阴影。
     * drawable 的 layer-list 叠不出高斯模糊，边缘会发硬，所以改由 elevation + 胶囊轮廓让系统绘制。
     * 调用时机：delegate 刚把自定义布局挂到授权页时，此刻按钮已在页面里，post 一帧等待布局完成。
     *
     * @param anchor 注入到授权页的任意 View，用于拿到整页根视图
     */
    private void applyLoginBtnShadow(View anchor) {
        if (anchor == null) {
            return;
        }
        final View pageRoot = anchor.getRootView();
        pageRoot.postDelayed(new Runnable() {
            @Override
            public void run() {
                View loginBtn = pageRoot.findViewById(ResourceUtils.id(anchor.getContext(), "authsdk_login_view", "id"));
                if (loginBtn == null) {
                    Log.w(TAG, "未找到 authsdk_login_view，跳过按钮阴影设置");
                    return;
                }
                loginBtn.setElevation(dpToPx(12));
                loginBtn.setOutlineProvider(new ViewOutlineProvider() {
                    @Override
                    public void getOutline(View v, Outline outline) {
                        // 圆角半径 = 高度一半，和 fusion_log_btn_bg.xml 的 28dp 保持一致
                        outline.setRoundRect(0, 0, v.getWidth(), v.getHeight(), v.getHeight() / 2f);
                    }
                });
                loginBtn.setClipToOutline(false);

                // 阴影会被祖先容器的 clipChildren 裁成硬边矩形条，逐层关掉
                ViewParent parent = loginBtn.getParent();
                while (parent instanceof ViewGroup) {
                    ((ViewGroup) parent).setClipChildren(false);
                    ((ViewGroup) parent).setClipToPadding(false);
                    parent = parent.getParent();
                }

                // 中文字体自带上下留白，会让按钮文字视觉上偏下
                if (loginBtn instanceof TextView) {
                    ((TextView) loginBtn).setIncludeFontPadding(false);
                }

                // Android 9+ 可以把系统阴影染成主色，贴近参考图的淡蓝光晕；低版本回退为默认灰阴影
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    loginBtn.setOutlineAmbientShadowColor(0x554152FF);
                    loginBtn.setOutlineSpotShadowColor(0x554152FF);
                }
                Log.d(TAG, "一键登录按钮阴影已应用");
            }
        }, 200);
    }


    private void continueSceneWorkflow(String schemeCode, boolean isSuccess, CallbackContext currentCtx) {
        Log.d(TAG, "AlicomFusionAuthCallBack---continueSceneWithTemplateId " + schemeCode);
        mAlicomFusionBusiness.continueSceneWithTemplateId(schemeCode, isSuccess);
        currentCtx.success();
    }

    private void stopSceneWorkflow(String schemeCode, CallbackContext currentCtx) {
        Log.d(TAG, "AlicomFusionAuthCallBack---stopSceneWorkflow " + schemeCode);
        mAlicomFusionBusiness.stopSceneWithTemplateId(schemeCode);
        currentCtx.success();
    }

    /**
     * 动作二：暴露出来的独立方法，专门由用户点击按钮时调用
     */
    private void startSceneWorkflow(String schemeCode, CallbackContext currentCtx) {
        Log.d(TAG, "用户点击了按钮，开始调用 startSceneWithTemplateId");

        // 在 UI 线程安全启动原生/自定义场景
        this.cordova.getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    mAlicomFusionBusiness.startSceneWithTemplateId(
                            cordova.getActivity(),
                            schemeCode,
                            new AlicomFusionAuthUICallBack() {
                                /**
                                 * ⼀键登录自定义UI
                                 * @note ⼀键登录界面不可100%完全自定义，请通过AlicomFusionNumberAuthModel参数进行修改
                                 *       请不要调整view id属性，否则可能造成部分功能无法使用
                                 * @param templateId 场景ID
                                 * @param nodeId 节点ID
                                 * @param fusionNumberAuthModel 自定义UI属性
                                 */
                                @Override
                                public void onPhoneNumberVerifyUICustomView(String templateId, String nodeId, FusionNumberAuthModel fusionNumberAuthModel) {
                                    Log.d(TAG, "开始自定义一键登录界面: templateId=" + templateId + ", nodeId=" + nodeId);

                                    fusionNumberAuthModel.getBuilder()
                                            //===== 隐私协议二次弹窗：文案与配色 =====
                                            .setPrivacyAlertTitleContent("服务协议与隐私政策")
                                            .setPrivacyAlertBefore("我已阅读并同意")
                                            .setPrivacyAlertEnd("")
                                            // 淡蓝底，贴近参考稿
                                            .setPrivacyAlertBackgroundColor(0xFFF2F6FF)
                                            .setPrivacyAlertMaskAlpha(0.45f)
                                            .setPrivacyAlertHeight(60)
                                            .setPrivacyAlertTitleTextSize(18)
                                            .setPrivacyAlertTitleColor(0xFF1F2733)
                                            .setPrivacyAlertContentTextSize(14)
                                            .setPrivacyAlertContentColor(0xFF4E5969)
                                            .setPrivacyAlertContentBaseColor(0xFF4E5969)
                                            //单独设置授权页协议文本颜色
                                            .setPrivacyOneColor(0xFF4152FF)
                                            //.setSwitchOffsetY_B(200)
                                            .setSwitchOffsetY_B(0)
                                            .setPrivacyTwoColor(0xFF4152FF)
                                            .setPrivacyThreeColor(0xFF4152FF)
                                            .setPrivacyOperatorColor(0xFF4152FF)
                                            .setCheckBoxMarginTop(10)
                                            .setPrivacyAlertOneColor(0xFF4152FF)
                                            .setPrivacyAlertTwoColor(0xFF4152FF)
                                            .setPrivacyAlertThreeColor(0xFF4152FF)
                                            .setPrivacyAlertOperatorColor(0xFF4152FF)
                                            .setDialogBottom(true)
                                            .setDialogWidth(ViewGroup.LayoutParams.MATCH_PARENT)
                                            .setDialogHeight(dialogHeight)
                                            // 取消授权页的滑入/滑出过渡：SDK 默认给认证页设置
                                            // fusion_outactivity/fusion_inactivity（300ms 自底部滑入），
                                            // 传空串让 SDK 走「无自定义 transition」分支，页面直接出现
                                            .setAuthPageActIn("", "")
                                            .setAuthPageActOut("", "")
                                            // 授权页背景：当前是渐变占位，设计出图后换成整屏 bitmap
                                            .setPageBackgroundDrawable(ContextCompat.getDrawable(FusionAuthPlugin.this.cordova.getActivity(), ResourceUtils.id(cordova.getActivity(), "fusion_auth_page_bg", "drawable")))
                                            //隐藏授权页顶部登录字样
                                            .hiddenLoginText(true)
                                            //隐藏授权页手机号国家代码
                                            .hiddenNumberCountry(false)
                                            //隐藏授权页更多登录方式 >按钮
                                            .hiddenSwtichLogin(true)
                                            //===== 一键登录按钮：胶囊 + 主蓝 #4152FF + 底部光晕 =====
                                            .setLogBtnText("本机号码登录")
                                            .setLogBtnBackgroundDrawable(ContextCompat.getDrawable(FusionAuthPlugin.this.cordova.getActivity(), ResourceUtils.id(cordova.getActivity(), "fusion_log_btn_bg", "drawable")))
                                            .setLogBtnTextColor(Color.WHITE)
                                            .setLogBtnTextSizeDp(19)
                                            .setLogBtnHeight(56)
                                            .setLogBtnMarginLeftAndRight(24)
                                            // 左右各留 24dp，撑满效果
                                            .setLogBtnWidth(getScreenWidthDp() - 48)
                                            //===== 号码上方空白区的 logo =====
                                            // 注：setLogoImgDrawable / setLogoHidden 在 1.2.15 的弹窗模式
                                            // （setDialogBottom(true)）下不再渲染，改由下方 addAuthRegisterXmlConfig
                                            // 注入 R.layout.fusion_auth_logo。
                                            .setSwitchAccHidden(true)
                                            /* .setProtocolShakePath("protocol_shake")
                                             .setCheckBoxShakePath("protocol_shake")*/
                                            //二次弹窗标题及确认按钮使用系统字体
                                            /*.setPrivacyAlertTitleTypeface(Typeface.MONOSPACE)
                                            .setPrivacyAlertBtnTypeface(Typeface.MONOSPACE)*/
                                            /*//二次弹窗使用自定义字体
                                            .setPrivacyAlertTitleTypeface(createTypeface(mContext,"globalFont.ttf"))
                                            .setPrivacyAlertBtnTypeface(createTypeface(mContext,"testFont.ttf"))
                                            .setPrivacyAlertContentTypeface(createTypeface(mContext,"testFont.ttf"))*/
                                            //授权页使用系统字体
                                            /* .setNavTypeface(Typeface.SANS_SERIF)
                                             .setSloganTypeface(Typeface.SERIF)
                                             .setLogBtnTypeface(Typeface.MONOSPACE)
                                             .setSwitchTypeface(Typeface.MONOSPACE)
                                             .setProtocolTypeface(Typeface.MONOSPACE)
                                             .setNumberTypeface(Typeface.MONOSPACE)
                                             .setPrivacyAlertContentTypeface(Typeface.MONOSPACE)*/
                                            //授权页使用自定义字体
                                            /*.setNavTypeface(createTypeface(mContext,"globalFont.ttf"))
                                            .setSloganTypeface(createTypeface(mContext,"globalFont.ttf"))
                                            .setLogBtnTypeface(createTypeface(mContext,"globalFont.ttf"))
                                            .setSwitchTypeface(createTypeface(mContext,"testFont.ttf"))
                                            .setProtocolTypeface(createTypeface(mContext,"testFont.ttf"))
                                            .setNumberTypeface(createTypeface(mContext,"testFont.ttf"))*/
                                            //授权页协议名称系统字体
                                            /*.setProtocolNameTypeface(Typeface.SANS_SERIF)
                                            //授权页协议名称自定义字体
                                            //.setProtocolNameTypeface(createTypeface(mContext,"globalFont.ttf"))
                                            //授权页协议名称是否添加下划线
                                            .protocolNameUseUnderLine(true)
                                            //二次弹窗协议名称系统字体
                                            //.setPrivacyAlertProtocolNameTypeface(Typeface.SANS_SERIF)
                                            //二次弹窗协议名称自定义字体
                                            .setPrivacyAlertProtocolNameTypeface(createTypeface(getActivity(),"globalFont.ttf"))
                                            //二次弹窗协议名称是否添加下划线
                                            .privacyAlertProtocolNameUseUnderLine(true)*/
                                            // 弹窗主按钮（SDK 这个弹窗只有这一个按钮）
                                            .setPrivacyAlertBtnContent("同意并登录")
                                            .setPrivacyAlertBtnTextColor(Color.WHITE)
                                            .setPrivacyAlertBtnTextSize(17)
                                            .setPrivacyAlertBtnWidth(200)
                                            .setPrivacyAlertBtnHeigth(52)
                                            .setPrivacyAlertBtnOffsetX(0)
                                            .setPrivacyAlertBtnBackgroundImgDrawable(ContextCompat.getDrawable(FusionAuthPlugin.this.cordova.getActivity(), ResourceUtils.id(cordova.getActivity(), "fusion_privacy_btn_primary", "drawable")))
                                            // 兜底出口：即使按钮区重排失败，也能从右上角关掉弹窗
                                            .setPrivacyAlertCloseBtnShow(true)
                                            .setPrivacyAlertCloseImagDrawable(ContextCompat.getDrawable(FusionAuthPlugin.this.cordova.getActivity(), ResourceUtils.id(cordova.getActivity(), "ic_fusion_close", "drawable")))
                                            .setPrivacyAlertCloseImgWidth(20)
                                            .setPrivacyAlertCloseImgHeight(20);
                                    fusionNumberAuthModel.setUiClickListener(new AuthUIControlClickListener() {
                                        @Override
                                        public void onClick(String s, Context context, String s1) {
                                            Log.d(TAG, s + " === " + s1);
                                            if (s.equals(ResultCode.CODE_ERROR_USER_SWITCH)) {
                                                // mAlicomFusionBusiness.destory();
                                                FusionAuthPlugin.this.finishAndCloseChannel("templateFinish", eventToJson(
                                                        new AlicomFusionEvent.Builder()
                                                                .errorCode(ResultCode.CODE_ERROR_USER_SWITCH)
                                                                .errorMsg(ResultCode.MSG_ERROR_USER_SWITCH)
                                                                .create()
                                                ));
                                            }
                                        }
                                    });

                                    // 号码上方的品牌 logo：注入自定义布局（SDK 自带 logo 接口在弹窗模式下失效）
                                    fusionNumberAuthModel.addAuthRegisterXmlConfig(new AuthRegisterXmlConfig.Builder()
                                            .setLayout(ResourceUtils.id(cordova.getActivity(), "fusion_auth_logo", "layout"), new AbstractPnsViewDelegate() {
                                                @Override
                                                public void onViewCreated(View view) {
                                                    Log.d(TAG, "品牌 logo 注入完成");
                                                }
                                            })
                                            .build());

                                    fusionNumberAuthModel.addAuthRegisterXmlConfig(new AuthRegisterXmlConfig.Builder()
                                            .setLayout(ResourceUtils.id(cordova.getActivity(), "fusion_action", "layout"), new AbstractPnsViewDelegate() {
                                                @Override
                                                public void onViewCreated(View view) {
                                                    // 按钮真实阴影（drawable 做不出模糊，交给系统 elevation）
                                                    applyLoginBtnShadow(view);

                                                    // 「其他手机号登录」入口（tv_otherNumber）在弹窗展示后
                                                    // 才会被 SDK 布局：
                                                    // 1) 样式对齐「本机号码登录」按钮（高 56dp、左右 24dp、
                                                    //    文字 19sp），背景与文字颜色保持入口自身配置；
                                                    // 2) 开启隐藏时把它压成 GONE（hiddenSwtichLogin/
                                                    //    setSwitchAccHidden 在 1.2.15 弹窗模式下不生效，
                                                    //    OnPreDrawListener 在这个窗口上也收不到回调）。
                                                    // 用有时限的看门狗实现：每次重新取当前根视图（弹窗窗口
                                                    // 可能在 attach 后被重建），4 秒后停止。隐藏可通过
                                                    // setHideOtherLogin(false) 或 preference 关闭。
                                                    final View actionView = view;
                                                    final int otherNumberId = ResourceUtils.id(getContext(), "tv_otherNumber", "id");
                                                    final boolean hideOtherNumber = isHideOtherLogin();
                                                    final Handler handler = new Handler(Looper.getMainLooper());
                                                    handler.post(new Runnable() {
                                                        private int attempts = 0;
                                                        private boolean styled = false;

                                                        @Override
                                                        public void run() {
                                                            View otherNumber = actionView.getRootView().findViewById(otherNumberId);
                                                            if (!styled && otherNumber != null) {
                                                                ViewGroup.LayoutParams lp = otherNumber.getLayoutParams();
                                                                if (lp instanceof ViewGroup.MarginLayoutParams) {
                                                                    ViewGroup.MarginLayoutParams mlp = (ViewGroup.MarginLayoutParams) lp;
                                                                    mlp.width = ViewGroup.LayoutParams.MATCH_PARENT;
                                                                    mlp.height = dpToPx(56);
                                                                    mlp.leftMargin = dpToPx(24);
                                                                    mlp.rightMargin = dpToPx(24);
                                                                    otherNumber.requestLayout();
                                                                }
                                                                if (otherNumber instanceof TextView) {
                                                                    ((TextView) otherNumber).setTextSize(19);
                                                                }
                                                                styled = true;
                                                                Log.d(TAG, "tv_otherNumber 样式已对齐登录按钮");
                                                            }
                                                            if (hideOtherNumber && otherNumber != null
                                                                    && otherNumber.getVisibility() != View.GONE) {
                                                                otherNumber.setVisibility(View.GONE);
                                                                Log.d(TAG, "隐藏 tv_otherNumber 成功, 第 " + attempts + " 次尝试");
                                                            }
                                                            if (++attempts < 20) {
                                                                handler.postDelayed(this, 200);
                                                            }
                                                        }
                                                    });


                                                    findViewById(ResourceUtils.id(getContext(), "tv_close", "id")).setOnClickListener(new View.OnClickListener() {
                                                        @Override
                                                        public void onClick(View v) {
                                                            // mAlicomFusionBusiness.destory();
                                                            FusionAuthPlugin.this.finishAndCloseChannel("templateFinish", eventToJson(
                                                                    new AlicomFusionEvent.Builder()
                                                                            .errorCode(ResultCode.CODE_ERROR_USER_CANCEL)
                                                                            .errorMsg(ResultCode.MSG_ERROR_USER_CANCEL)
                                                                            .create()
                                                            ));
                                                        }
                                                    });
                                                }
                                            })
                                            .build());

                                    /**
                                     * 设置切换组件swtich点击事件
                                     *
                                     * @param callBack 回调实现
                                     */
                                    fusionNumberAuthModel.setSwitchLoginBack(new AlicomFusionSwitchLogin() {

                                        @Override
                                        public void switchLogin() {

                                        }
                                    });
                                }

                                /**
                                 * 短信验证码认证自定义UI
                                 * @note 短信登录页面的整个view对象是完全开放的，您可以自行修改AlicomFusionVerifyCodeView
                                 *        请不要调整view id属性，否则可能造成部分功能无法使用
                                 * @param templateId 场景ID
                                 * @param nodeId 节点ID
                                 * @param isAutoInput 是否自动填充手机用户配置autoNumberShow值进行判断
                                 *                    是否填充通过AlicomFusionAuthCallBack回调的onGetPhoneNumberForVerification方法传入的手机号
                                 * @param view 短信验证码界面view，具体实现效果及代码由用户自定义实现。
                                 */
                                @Override
                                public void onSMSCodeVerifyUICustomView(String templateId, String nodeId, boolean isAutoInput, AlicomFusionVerifyCodeView view) {
                                    // 短信登录不会用到

                                    // 保留
                                    Log.d(TAG, "正在进入短信验证码界面，可以在此处通过 view.getRootRl() 等获取布局进行调整");
                                    // 示例：修改标题
                                    if (view != null && view.getTitleContentTV() != null) {
                                        view.getTitleContentTV().setText("短信验证");
                                    }
                                }

                                /**
                                 * 上⾏短信认证自定义UI
                                 * @note 请不要调整view id属性，否则可能造成部分功能无法使用
                                 * @param templateId 场景ID
                                 * @param nodeId 节点ID
                                 * @param view 上行短信认证界面view
                                 * @param receivePhoneNumber 短信接收号码
                                 * @param verifyCode 短信内容
                                 */
                                @Override
                                public void onSMSSendVerifyUICustomView(String templateId, String nodeId, AlicomFusionUpSMSView view, String receivePhoneNumber, String verifyCode) {
                                    Log.d(TAG, "正在进入上行短信验证界面");
                                    // 不会用到
                                }
                            }
                    );
                    // 这个方法是立即返回的，告诉前端成功触发即可
                    currentCtx.success("场景拉起指令已下发");
                } catch (Throwable e) {
                    currentCtx.error(e.getMessage());
                }
            }
        });
    }

    // 统一封装向 JS 发送事件的方法
    private void sendEventToJS(String actionType, Object data) {
        if (mCallbackContext == null) return;

        try {
            JSONObject result = new JSONObject();
            result.put("action", actionType); // 告诉 JS 当前是哪种回调
            result.put("data", data);

            // 💡 核心：使用 PluginResult 并且设置 setKeepCallback(true)
            // 这样可以确保 Cordova 的通道不关闭，JS 端可以持续监听多次触发！
            PluginResult pluginResult = new PluginResult(PluginResult.Status.OK, result);
            pluginResult.setKeepCallback(true);
            mCallbackContext.sendPluginResult(pluginResult);

        } catch (JSONException e) {
            e.printStackTrace();
        }
    }

    // 统一封装销毁通道的方法（在流程彻底结束时调用）
    private void finishAndCloseChannel(String actionType, Object data) {
        if (mCallbackContext == null) return;
        try {
            JSONObject result = new JSONObject();
            result.put("action", actionType);
            result.put("data", data);

            // 这里不设置 KeepCallback，执行完后 Cordova 通道自动关闭，释放内存
            mCallbackContext.success(result);
            mCallbackContext = null; // 释放引用
        } catch (Exception e) {
            mCallbackContext.error(e.getMessage());
        }
    }

    /**
     * 处理授权页内的协议链接点击。
     * SDK 在用户点「用户协议」「个人信息保护政策」等文字链时不会自己打开页面，
     * 只通过 onAuthEvent 上报事件（errorCode 410011），extendData 里带 name 和 url，
     * 需要宿主自己展示。这里用 CustomWebViewActivity 打开。
     *
     * @return true 表示已接管该事件
     */
    private boolean openProtocolPage(AlicomFusionEvent event) {
        if (event == null || event.extendData == null) {
            return false;
        }
        Object urlValue = event.extendData.get("url");
        if (urlValue == null) {
            return false;
        }
        final String url = urlValue.toString().trim();
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            Log.w(TAG, "协议链接非 http(s)，跳过: " + url);
            return false;
        }
        Object nameValue = event.extendData.get("name");
        final String name = nameValue == null || nameValue.toString().trim().isEmpty()
                ? "协议详情"
                : nameValue.toString().trim();

        // 自定义协议查看已开启：插件不打开任何页面，只把 authEvent 抛给 JS（sendEventToJS 已转发）
        if (isCustomProtocolView()) {
            Log.d(TAG, "自定义协议查看已开启，协议事件交由业务侧处理: " + name + " -> " + url);
            return true;
        }

        // 点协议链接时 SDK 会先发 410011 事件，随后自己用 action=com.fusion.auth
        // 的隐式 Intent 拉起宿主声明的 CustomWebViewActivity（plugin.xml 里的
        // intent-filter 就是给它用的）。这里延迟检查：SDK 没拉起时才由插件显式
        // 打开兜底，避免两个协议页叠在一起、要按两次返回。
        final long eventAt = SystemClock.elapsedRealtime();
        final Activity activity = this.cordova.getActivity();
        new Handler(Looper.getMainLooper()).postDelayed(new Runnable() {
            @Override
            public void run() {
                if (lastProtocolPageOpenedAt >= eventAt - 2000) {
                    Log.d(TAG, "协议页已由 SDK 拉起，跳过重复打开: " + name);
                    return;
                }
                try {
                    Intent intent = new Intent(activity, CustomWebViewActivity.class);
                    intent.putExtra(Constant.PROTOCOL_WEB_VIEW_URL, url);
                    intent.putExtra(Constant.PROTOCOL_WEB_VIEW_NAME, name);
                    activity.startActivity(intent);
                    Log.d(TAG, "SDK 未拉起协议页，插件兜底打开: " + name + " -> " + url);
                } catch (ActivityNotFoundException e) {
                    // manifest 未注册协议页 Activity 时的兜底：交给系统浏览器，保证点击一定有反应
                    Log.w(TAG, "CustomWebViewActivity 未注册，改用系统浏览器打开协议页", e);
                    try {
                        activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                    } catch (Exception ignored) {
                        Log.e(TAG, "系统浏览器打开协议页失败: " + url);
                    }
                } catch (Exception e) {
                    Log.e(TAG, "打开协议页失败", e);
                }
            }
        }, 600);
        return true;
    }

    private JSONObject eventToJson(AlicomFusionEvent event) {
        JSONObject obj = new JSONObject();

        try {
            obj.put("code", event.errorCode);
            obj.put("errorMsg", event.errorMsg);
            obj.put("carrierFailedResultData", event.getCarrierFailedResultData());
            obj.put("innerCode", event.innerCode);
            obj.put("innerMsg", event.innerMsg);
            obj.put("templatedId", event.templatedId);
            obj.put("nodeId", event.nodeId);

            JSONObject map = new JSONObject();
            if (event.extendData != null) {
                for (String key : event.extendData.keySet()) {
                    Object val = event.extendData.get(key);
                    if (val != null) {
                        map.put(key, val.toString());
                    }
                }
            }
            obj.put("extendData", map);

            return obj;
        } catch (Throwable e) {
            Log.e(TAG, "eventToJson转换失败", e);
        }
        return obj;
    }

    private void stopFusionAuth(CallbackContext callbackContext) {
        mAlicomFusionBusiness.destory();
        sdkInited = false;
        // 唤醒可能仍在等待 Web 的 onSDKTokenUpdate，避免白等超时
        for (TokenUpdateRequest request : pendingTokenRequests.values()) {
            request.latch.countDown();
        }
        pendingTokenRequests.clear();
        callbackContext.success();
    }

    /**
     * JS 侧刷新 token 后主动推送（Web 定时/主动刷新场景）。
     * onSDKTokenUpdate 的同步索取走 resolveFusionToken，不走这里。
     */
    private void updateFusionToken(String token, CallbackContext callbackContext) {
        if (token == null || token.isEmpty()) {
            callbackContext.error("token 不能为空");
            return;
        }
        currentToken = token;
        if (sdkInited) {
            AlicomFusionAuthToken authToken = new AlicomFusionAuthToken();
            authToken.setAuthToken(token);
            mAlicomFusionBusiness.updateToken(authToken);
            Log.d(TAG, "updateFusionToken 已推送给 SDK");
        }
        callbackContext.success();
    }

    /**
     * Web 回传刷新后的 token，并唤醒正在等待的 onSDKTokenUpdate。
     * token 为空表示 Web 刷新失败：仍然唤醒等待线程，让原生立即回退到本地缓存，
     * 避免白白等满超时。
     */
    private void resolveFusionToken(String requestId, String token, CallbackContext callbackContext) {
        if (requestId == null || requestId.isEmpty()) {
            callbackContext.error("requestId 不能为空");
            return;
        }
        boolean hasToken = token != null && !token.isEmpty();
        if (hasToken) {
            currentToken = token;
        }
        TokenUpdateRequest request = pendingTokenRequests.remove(requestId);
        if (request != null) {
            request.token = hasToken ? token : null;
            request.latch.countDown();
        } else if (hasToken && sdkInited) {
            // 没有等待者（主线程触发或等待已超时）：主动把新 token 推给 SDK
            AlicomFusionAuthToken authToken = new AlicomFusionAuthToken();
            authToken.setAuthToken(token);
            mAlicomFusionBusiness.updateToken(authToken);
            Log.d(TAG, "无等待者，已通过 updateToken 推送最新 token");
        }
        Log.d(TAG, "收到 Web 回传 token: " + requestId + (hasToken ? "" : "（空，回退缓存）"));
        callbackContext.success();
    }

    /**
     * 切到主线程执行 Web 的全局函数，把 requestId 交给 Web。
     * 必须走主线程：Android WebView 的 JS 执行依赖主线程。
     */
    private void dispatchTokenRequestToWeb(final String requestId) {
        final String js = "window.__fusionAuthRequestToken && window.__fusionAuthRequestToken("
                + JSONObject.quote(requestId) + ");";
        cordova.getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    webView.getEngine().evaluateJavascript(js, null);
                    Log.d(TAG, "已向 Web 发起 token 刷新请求: " + requestId);
                } catch (Throwable e) {
                    Log.e(TAG, "向 Web 发起 token 刷新请求失败: " + requestId, e);
                }
            }
        });
    }

    /** 主线程场景下只发起刷新、不等待结果，供下一次 onSDKTokenUpdate 使用。 */
    private void requestTokenFromWebAsync() {
        dispatchTokenRequestToWeb("token-" + tokenRequestSeq.incrementAndGet());
    }

    /** 用 token 字符串构造 SDK 要求的返回值；为空时返回 null 表示无法更新。 */
    private AlicomFusionAuthToken buildAuthToken(String token) {
        if (token == null || token.isEmpty()) {
            return null;
        }
        AlicomFusionAuthToken authToken = new AlicomFusionAuthToken();
        authToken.setAuthToken(token);
        return authToken;
    }

    /**
     * 设置一键登录Dialog的高度
     *
     * @param height          Dialog高度（像素）
     * @param callbackContext 回调上下文
     */
    private void setDialogHeight(int height, CallbackContext callbackContext) {
        if (height > 0) {
            this.dialogHeight = height;
            Log.d(TAG, "设置Dialog高度为: " + height);

            JSONObject result = new JSONObject();
            try {
                result.put("success", true);
                result.put("dialogHeight", height);
                result.put("message", "Dialog高度设置成功");
            } catch (JSONException e) {
                Log.e(TAG, "构建返回结果失败", e);
            }
            callbackContext.success(result);
        } else {
            Log.e(TAG, "无效的Dialog高度: " + height);
            callbackContext.error("Dialog高度必须大于0");
        }
    }

    /**
     * 设置自定义协议查看开关（运行时生效，不持久化）。
     * 开启后插件不再打开协议页，只把 authEvent 抛给 JS。
     */
    private void setCustomProtocolView(boolean enabled, CallbackContext callbackContext) {
        this.customProtocolView = enabled;
        Log.d(TAG, "自定义协议查看: " + (enabled ? "开启（仅抛事件给 JS）" : "关闭（由插件打开协议页）"));

        JSONObject result = new JSONObject();
        try {
            result.put("success", true);
            result.put("customProtocolView", enabled);
        } catch (JSONException e) {
            Log.e(TAG, "构建 setCustomProtocolView 返回结果失败", e);
        }
        callbackContext.success(result);
    }

    /**
     * 当前是否由业务侧自行处理协议链接。
     * 运行时设置优先，否则读 config.xml 的 FusionAuthCustomProtocolView，读不到按关闭处理。
     */
    private boolean isCustomProtocolView() {
        if (customProtocolView != null) {
            return customProtocolView;
        }
        if (this.preferences != null) {
            try {
                return this.preferences.getBoolean(PREF_CUSTOM_PROTOCOL_VIEW, false);
            } catch (Exception e) {
                Log.w(TAG, "读取 preference 失败: " + PREF_CUSTOM_PROTOCOL_VIEW, e);
            }
        }
        return false;
    }

    /**
     * 设置是否隐藏「其他手机号登录」入口（运行时生效，不持久化）。
     */
    private void setHideOtherLogin(boolean hidden, CallbackContext callbackContext) {
        this.hideOtherLogin = hidden;
        Log.d(TAG, "隐藏其他手机号登录: " + (hidden ? "开启" : "关闭"));

        JSONObject result = new JSONObject();
        try {
            result.put("success", true);
            result.put("hideOtherLogin", hidden);
        } catch (JSONException e) {
            Log.e(TAG, "构建 setHideOtherLogin 返回结果失败", e);
        }
        callbackContext.success(result);
    }

    /**
     * 是否隐藏「其他手机号登录」入口。
     * 运行时设置优先，否则读 config.xml 的 FusionAuthHideOtherLogin，读不到按隐藏处理。
     */
    private boolean isHideOtherLogin() {
        if (hideOtherLogin != null) {
            return hideOtherLogin;
        }
        if (this.preferences != null) {
            try {
                return this.preferences.getBoolean(PREF_HIDE_OTHER_LOGIN, true);
            } catch (Exception e) {
                Log.w(TAG, "读取 preference 失败: " + PREF_HIDE_OTHER_LOGIN, e);
            }
        }
        return true;
    }


    private void initAlicomFusionSdk(
            String token,
            String schemeCode,
            CallbackContext callbackContext
    ) {
        //AlicomFusionBusiness.useSDKSupplyUMSDK(true,"ymeng");
        //关闭sdk内部日志输出
        AlicomFusionLog.setLogEnable(false);
        mAlicomFusionBusiness = new AlicomFusionBusiness();
        sum = 0;
        AlicomFusionAuthToken authToken = new AlicomFusionAuthToken();
        authToken.setAuthToken(token);
        mAlicomFusionBusiness.initWithToken(this.cordova.getActivity(), schemeCode, authToken);
        currentToken = token;
        sdkInited = true;
        //设置是否使用SDK内置图形认证模块 true:使用图形认证模块  false:不使用图形认证模块； 默认true
        mAlicomFusionBusiness.useSDKSupplyCaptchaModule(false);
        //适配异形屏
        //mAlicomFusionBusiness.adapterPageShape(true);
        //设置界面方向必须在initWithToken之后，否则无效
        //mAlicomFusionBusiness.setAllPageOrientation(screenOretation);
        mAlicomFusionAuthCallBack = new AlicomFusionAuthCallBack() {
            @Override
            public AlicomFusionAuthToken onSDKTokenUpdate() {
                Log.d(TAG, "AlicomFusionAuthCallBack---onSDKTokenUpdate, thread=" + Thread.currentThread().getName());

                // 主线程不能阻塞等待：WebView 的 JS 也在主线程执行，
                // 在这里等只会卡死主线程直到超时。立即返回缓存 token，
                // 同时异步让 Web 刷新，下一次回调即可拿到新 token。
                if (Looper.myLooper() == Looper.getMainLooper()) {
                    Log.w(TAG, "onSDKTokenUpdate 在主线程触发，返回缓存 token 并异步请求 Web 刷新");
                    requestTokenFromWebAsync();
                    return buildAuthToken(currentToken);
                }

                // 后台线程：登记 requestId + 等待锁，通知 Web 后带超时同步等待
                String requestId = "token-" + tokenRequestSeq.incrementAndGet();
                TokenUpdateRequest request = new TokenUpdateRequest();
                pendingTokenRequests.put(requestId, request);

                dispatchTokenRequestToWeb(requestId);

                try {
                    if (!request.latch.await(TOKEN_UPDATE_TIMEOUT_MS, TimeUnit.MILLISECONDS)) {
                        Log.w(TAG, "等待 Web 返回 token 超时（" + TOKEN_UPDATE_TIMEOUT_MS + "ms），回退到缓存 token");
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    Log.w(TAG, "等待 Web 返回 token 被中断，回退到缓存 token");
                } finally {
                    pendingTokenRequests.remove(requestId);
                }

                String token = request.token;
                if (token == null || token.isEmpty()) {
                    // Web 未返回或刷新失败时回退到本地缓存，行为与旧实现一致
                    token = currentToken;
                }
                Log.d(TAG, "onSDKTokenUpdate 返回 token: " + (token == null || token.isEmpty() ? "无可用 token" : "已获取"));
                return buildAuthToken(token);
            }

            @Override
            public void onSDKTokenAuthSuccess() {
                Log.d(TAG, "AlicomFusionAuthCallBack---onSDKTokenAuthSuccess");
                verifySuccess = true;
                sendEventToJS("tokenAuthSuccess", null);
            }

            @Override
            public void onSDKTokenAuthFailure(AlicomFusionAuthToken token, AlicomFusionEvent alicomFusionEvent) {
                verifySuccess = false;
                Log.d(TAG, "AlicomFusionAuthCallBack---onSDKTokenAuthFailure " + alicomFusionEvent.getErrorCode() + "  " + alicomFusionEvent.getErrorMsg());
                new Thread(new Runnable() {
                    @Override
                    public void run() {
                        Looper.prepare();
                        AlicomFusionAuthToken authToken = new AlicomFusionAuthToken();
                        authToken.setAuthToken(currentToken);
                        mAlicomFusionBusiness.updateToken(authToken);
                    }
                }).start();
            }

            @Override
            public void onVerifySuccess(String token, String nodeName, AlicomFusionEvent alicomFusionEvent) {
                Log.d(TAG, "AlicomFusionAuthCallBack---onVerifySuccess  " + token);
                new Thread(new Runnable() {
                    @Override
                    public void run() {
                        // VerifyTokenResult verifyTokenResult = TokenActionFactory.verifyToken(GlobalInfoManager.getInstance().getContext(), token);
                        // updateBusiness(verifyTokenResult,s1);
                        // 此处调用需要 continueSceneWithTemplateId

                        try {
                            JSONObject res = new JSONObject();
                            res.put("token", token);
                            res.put("nodeName", nodeName);

                            // 如果你想拿到 token 后就关闭通道，用 finishAndCloseChannel
                            // 如果你还想留着通道处理后面的 update，继续用 sendEventToJS
                            sendEventToJS("verifySuccess", res);
                        } catch (Exception e) {
                            Log.e(TAG, "onVerifySuccess异常", e);
                        }
                    }
                }).start();
            }

            @Override
            public void onHalfWayVerifySuccess(String nodeName, String maskToken, AlicomFusionEvent alicomFusionEvent, HalfWayVerifyResult halfWayVerifyResult) {
                Log.d(TAG, "AlicomFusionAuthCallBack---onHalfWayVerifySuccess  " + maskToken);
                new Thread(new Runnable() {
                    @Override
                    public void run() {
                        //VerifyTokenResult verifyTokenResult = TokenActionFactory.verifyToken(GlobalInfoManager.getInstance().getContext(), maskToken);
                        //updateBusinessHalfWay(verifyTokenResult,halfWayVerifyResult,nodeName);
                    }
                }).start();
            }

            @Override
            public void onVerifyFailed(AlicomFusionEvent alicomFusionEvent, String s) {

                //Log.d(TAG, "AlicomFusionAuthCallBack---onVerifyFailed "+alicomFusionEvent.getErrorCode()+"   "+alicomFusionEvent.getErrorMsg()+"     "+alicomFusionEvent.getCarrierFailedResultData());
                //mAlicomFusionBusiness.continueSceneWithTemplateId("100001",false);

                JSONObject obj = eventToJson(alicomFusionEvent);
                try {
                    obj.put("nodeName", s);
                } catch (JSONException e) {
                    Log.e(TAG, "onVerifyFailed异常", e);
                }
                sendEventToJS("verifyFailed", obj);
            }

            @Override
            public void onTemplateFinish(AlicomFusionEvent alicomFusionEvent) {
                Log.d(TAG, "AlicomFusionAuthCallBack---onTemplateFinish  " + alicomFusionEvent.getErrorCode() + "  " + alicomFusionEvent.getErrorMsg());
                sum = 0;
                mAlicomFusionBusiness.stopSceneWithTemplateId("100001");
                finishAndCloseChannel("templateFinish", eventToJson(alicomFusionEvent));
            }

            @Override
            public void onAuthEvent(AlicomFusionEvent alicomFusionEvent) {
                Log.d(TAG, "AlicomFusionAuthCallBack---onAuthEvent " + alicomFusionEvent.getErrorCode() + "    " + alicomFusionEvent.getCarrierFailedResultData());
                // 协议链接（用户协议 / 个人信息保护政策）点击：SDK 只上报事件，不会自己打开页面，
                // 由宿主打开 CustomWebViewActivity 展示，否则用户点了没反应
                openProtocolPage(alicomFusionEvent);
                sendEventToJS("authEvent", eventToJson(alicomFusionEvent));
            }

            @Override
            public String onGetPhoneNumberForVerification(String s, AlicomFusionEvent alicomFusionEvent) {
                Log.d(TAG, "AlicomFusionAuthCallBack---onGetPhoneNumberForVerification");
                return "";
            }

            @Override
            public void onVerifyInterrupt(AlicomFusionEvent alicomFusionEvent) {
                Log.d(TAG, "AlicomFusionAuthCallBack---onVerifyInterrupt" + alicomFusionEvent.toString());
                sendEventToJS("verifyInterrupt", eventToJson(alicomFusionEvent));
            }
        };
        mAlicomFusionBusiness.setAlicomFusionAuthCallBack(mAlicomFusionAuthCallBack);
        //是否开启日志输出功能
        //AlicomFusionLog.setLogEnable(false);

    }
}
