/********* FusionAuthPlugin.m Cordova Plugin Implementation *******/

#import <Cordova/CDV.h>
#import <QuartzCore/QuartzCore.h>
#import <AlicomFusionAuth/AlicomFusionAuthHandler.h>
#import <AlicomFusionAuth/AlicomFusionAuthToken.h>
#import <AlicomFusionAuth/AlicomFusionNumberAuthModel.h>
#import <AlicomFusionAuth/AlicomFusionEvent.h>
#import <AlicomFusionAuth/AlicomFusionLog.h>
#import <AlicomFusionAuth/AlicomFusionVerifyCodeView.h>
#import <AlicomFusionAuth/AlicomFusionUpGoingView.h>
#include "AlicomFusionWebViewController.h"
#define UIColorFromHex(hexValue) [UIColor colorWithRed:((float)((hexValue & 0xFF0000) >> 16))/255.0 green:((float)((hexValue & 0xFF00) >> 8))/255.0 blue:((float)(hexValue & 0xFF))/255.0 alpha:1.0]

/** 生成可拉伸的胶囊按钮背景，尺寸与圆角对齐 Android 的 fusion_log_btn_bg.xml（高 56dp、圆角 28dp）。 */
static UIImage *FusionCapsuleButtonImage(UIColor *color, CGFloat height)
{
    UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:CGSizeMake(height, height)];
    UIImage *image = [renderer imageWithActions:^(UIGraphicsImageRendererContext *context) {
        [color setFill];
        [[UIBezierPath bezierPathWithRoundedRect:CGRectMake(0, 0, height, height)
                                    cornerRadius:height / 2.0] fill];
    }];
    return [image resizableImageWithCapInsets:UIEdgeInsetsMake(height / 2.0, height / 2.0, height / 2.0, height / 2.0)];
}

/**
 * 生成授权页浅蓝渐变背景，颜色与 Android 的 fusion_auth_page_bg.xml 保持一致
 * （angle=270，自上而下：#FFFFFF → #F6F9FF(50%) → #E4ECFF）。
 * SDK 只提供 backgroundImage，没有渐变属性，这里渲染成位图再交给 SDK。
 */
static UIImage *FusionAuthBackgroundImage(void)
{
    // 宽度取 1pt 即可：渐变只沿纵向变化，横向交给 UIViewContentModeScaleToFill 拉伸，
    // 位图内存只有几十 KB（按屏宽生成会到 10MB 级）。
    CGSize size = CGSizeMake(1.0, [UIScreen mainScreen].bounds.size.height);
    UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:size];
    return [renderer imageWithActions:^(UIGraphicsImageRendererContext *context) {
        CAGradientLayer *gradient = [CAGradientLayer layer];
        gradient.frame = CGRectMake(0, 0, size.width, size.height);
        gradient.colors = @[
            (__bridge id)UIColorFromHex(0xEFF3F2).CGColor,
            (__bridge id)UIColorFromHex(0xF6F9FF).CGColor,
            (__bridge id)UIColorFromHex(0xE4ECFF).CGColor
        ];
        gradient.locations = @[@0.0, @0.5, @1.0];
        gradient.startPoint = CGPointMake(0.5, 0.0);
        gradient.endPoint = CGPointMake(0.5, 1.0);
        [gradient renderInContext:context.CGContext];
    }];
}

@interface FusionAuthPlugin : CDVPlugin <AlicomFusionAuthDelegate, AlicomFusionAuthUIDelegate> {
    NSString *_callbackId;          // 保持长连接的 callbackId，对应 Android 的 mCallbackContext
    NSString *_currentToken;        // 当前 token
    NSInteger _dialogHeight;        // 一键登录 Dialog 高度，默认 600
    NSString *_schemeCode;          // 场景 code
    NSInteger _retryCount;          // Token 认证失败重试次数
    BOOL _verifySuccess;            // Token 认证是否成功
    NSInteger _hideOtherLogin;      // 是否隐藏「其他手机号登录」，-1 未设置（回退 preference）
}
@property (nonatomic, strong) AlicomFusionAuthHandler *handler;
- (void)startFusionAuth:(CDVInvokedUrlCommand*)command;
- (void)stopFusionAuth:(CDVInvokedUrlCommand*)command;
- (void)startSceneWorkflow:(CDVInvokedUrlCommand*)command;
- (void)continueSceneWorkflow:(CDVInvokedUrlCommand*)command;
- (void)stopSceneWorkflow:(CDVInvokedUrlCommand*)command;
- (void)setDialogHeight:(CDVInvokedUrlCommand*)command;
- (void)updateFusionToken:(CDVInvokedUrlCommand*)command;
- (void)setHideOtherLogin:(CDVInvokedUrlCommand*)command;
@end

@implementation FusionAuthPlugin

- (void)pluginInitialize
{
    _dialogHeight = 600;
    _retryCount = 3;
    _verifySuccess = NO;
    _hideOtherLogin = -1;
}

#pragma mark - Cordova Plugin Methods

/**
 * 初始化融合认证 SDK，对应 Android 的 initAlicomFusionSdk
 * 注意：此方法不立即回调 JS，而是保持 callback 长连接，等待后续 SDK 事件推送
 */
- (void)startFusionAuth:(CDVInvokedUrlCommand*)command
{
    @try {
        NSString* token            = [command.arguments objectAtIndex:0];
        NSString* schemeCode       = [command.arguments objectAtIndex:1];

        // 保存参数供后续使用
        _callbackId          = command.callbackId;
        _schemeCode          = schemeCode;
        _currentToken        = token;
        _retryCount          = 3;
        _verifySuccess       = NO;

        NSLog(@"[FusionAuthPlugin] startFusionAuth");
        NSLog(@"  token: %@", token);
        NSLog(@"  schemeCode: %@", schemeCode);

        // 关闭 SDK 内部日志输出
        [AlicomFusionLog logEnable:NO];

        // 初始化 SDK
        AlicomFusionAuthToken *alicomToken = [[AlicomFusionAuthToken alloc] initWithTokenStr:token];
        self.handler = [[AlicomFusionAuthHandler alloc] initWithToken:alicomToken schemeCode:schemeCode];
        [self.handler setFusionAuthDelegate:self];
        // 不使用 SDK 内置图形认证模块
        // iOS 端对应 Android 的 useSDKSupplyCaptchaModule(false) 如有需要在此设置

        // 不立即回调 JS，保持 callback 长连接等待后续事件推送
        // 对应 Android: mCallbackContext = callbackContext; return true;

    } @catch (NSException *exception) {
        NSLog(@"[FusionAuthPlugin] startFusionAuth 异常: %@", exception.reason);
        CDVPluginResult* result = [CDVPluginResult resultWithStatus:CDVCommandStatus_ERROR
                                                    messageAsString:@"请勿在模拟器调用融合认证"];
        [self.commandDelegate sendPluginResult:result callbackId:command.callbackId];
    }
}

/**
 * 停止融合认证并销毁 SDK，对应 Android 的 stopFusionAuth
 */
- (void)stopFusionAuth:(CDVInvokedUrlCommand*)command
{
    NSLog(@"[FusionAuthPlugin] stopFusionAuth");
    [self.handler destroy];
    self.handler = nil;

    CDVPluginResult* pluginResult = [CDVPluginResult resultWithStatus:CDVCommandStatus_OK];
    [self.commandDelegate sendPluginResult:pluginResult callbackId:command.callbackId];
}

/**
 * 启动场景工作流（拉起一键登录界面），对应 Android 的 startSceneWorkflow
 */
- (void)startSceneWorkflow:(CDVInvokedUrlCommand*)command
{
    NSString* sceneCode = [command.arguments objectAtIndex:0];
    NSLog(@"[FusionAuthPlugin] startSceneWorkflow - sceneCode:%@", sceneCode);

    // 在主线程拉起场景 UI
    dispatch_async(dispatch_get_main_queue(), ^{
        @try {
            [self.handler startSceneUIWithTemplateId:sceneCode
                                      viewController:self.viewController
                                            delegate:self];
        } @catch (NSException *exception) {
            NSLog(@"[FusionAuthPlugin] startSceneUIWithTemplateId 异常: %@", exception.reason);
            CDVPluginResult* errorResult = [CDVPluginResult resultWithStatus:CDVCommandStatus_ERROR
                                                             messageAsString:exception.reason];
            [self.commandDelegate sendPluginResult:errorResult callbackId:command.callbackId];
        }
    });

    // 这个方法立即返回，通知前端成功触发
    CDVPluginResult* pluginResult = [CDVPluginResult resultWithStatus:CDVCommandStatus_OK
                                                      messageAsString:@"场景拉起指令已下发"];
    [self.commandDelegate sendPluginResult:pluginResult callbackId:command.callbackId];
}

/**
 * 继续场景工作流，对应 Android 的 continueSceneWorkflow
 */
- (void)continueSceneWorkflow:(CDVInvokedUrlCommand*)command
{
    NSString* sceneCode = [command.arguments objectAtIndex:0];
    BOOL isSuccess = [[command.arguments objectAtIndex:1] boolValue];

    NSLog(@"[FusionAuthPlugin] continueSceneWorkflow - sceneCode:%@ isSuccess:%d", sceneCode, isSuccess);
    [self.handler continueSceneWithTemplateId:sceneCode isSuccess:isSuccess];

    CDVPluginResult* pluginResult = [CDVPluginResult resultWithStatus:CDVCommandStatus_OK];
    [self.commandDelegate sendPluginResult:pluginResult callbackId:command.callbackId];
}

/**
 * 停止场景工作流，对应 Android 的 stopSceneWorkflow
 */
- (void)stopSceneWorkflow:(CDVInvokedUrlCommand*)command
{
    NSString* sceneCode = [command.arguments objectAtIndex:0];
    NSLog(@"[FusionAuthPlugin] stopSceneWorkflow - sceneCode:%@", sceneCode);
    [self.handler stopSceneWithTemplateId:sceneCode];

    CDVPluginResult* pluginResult = [CDVPluginResult resultWithStatus:CDVCommandStatus_OK];
    [self.commandDelegate sendPluginResult:pluginResult callbackId:command.callbackId];
}

/**
 * 设置一键登录 Dialog 高度，对应 Android 的 setDialogHeight
 */
- (void)setDialogHeight:(CDVInvokedUrlCommand*)command
{
    NSInteger height = [[command.arguments objectAtIndex:0] integerValue];
    NSLog(@"[FusionAuthPlugin] setDialogHeight - %ld", (long)height);

    if (height > 0) {
        _dialogHeight = height;

        NSDictionary *result = @{
            @"success": @YES,
            @"dialogHeight": @(height),
            @"message": @"Dialog高度设置成功"
        };
        CDVPluginResult* pluginResult = [CDVPluginResult resultWithStatus:CDVCommandStatus_OK
                                                         messageAsDictionary:result];
        [self.commandDelegate sendPluginResult:pluginResult callbackId:command.callbackId];
    } else {
        CDVPluginResult* pluginResult = [CDVPluginResult resultWithStatus:CDVCommandStatus_ERROR
                                                          messageAsString:@"Dialog高度必须大于0"];
        [self.commandDelegate sendPluginResult:pluginResult callbackId:command.callbackId];
    }
}

/**
 * 设置是否隐藏「其他手机号登录」入口（运行时生效，不持久化），对应 Android 的 setHideOtherLogin
 */
- (void)setHideOtherLogin:(CDVInvokedUrlCommand*)command
{
    BOOL hidden = [[command.arguments objectAtIndex:0] boolValue];
    _hideOtherLogin = hidden ? 1 : 0;
    NSLog(@"[FusionAuthPlugin] setHideOtherLogin - %@", hidden ? @"开启" : @"关闭");

    NSDictionary *result = @{
        @"success": @YES,
        @"hideOtherLogin": @(hidden)
    };
    CDVPluginResult* pluginResult = [CDVPluginResult resultWithStatus:CDVCommandStatus_OK
                                                     messageAsDictionary:result];
    [self.commandDelegate sendPluginResult:pluginResult callbackId:command.callbackId];
}

/**
 * 是否隐藏「其他手机号登录」入口。
 * 运行时设置优先，否则读 config.xml 的 FusionAuthHideOtherLogin，读不到按隐藏处理。
 */
- (BOOL)isHideOtherLogin
{
    if (_hideOtherLogin >= 0) {
        return _hideOtherLogin == 1;
    }
    NSString *value = [self.commandDelegate.settings objectForKey:@"FusionAuthHideOtherLogin"];
    if (value == nil) {
        return YES;
    }
    return [value boolValue];
}

#pragma mark - Helper Methods

/**
 * 向 JS 发送事件（保持通道不关闭），对应 Android 的 sendEventToJS
 */
- (void)sendEventToJS:(NSString *)actionType data:(id)data
{
    if (!_callbackId) return;

    NSMutableDictionary *result = [NSMutableDictionary dictionary];
    result[@"action"] = actionType;
    if (data) {
        result[@"data"] = data;
    }

    CDVPluginResult *pluginResult = [CDVPluginResult resultWithStatus:CDVCommandStatus_OK
                                                     messageAsDictionary:result];
    [pluginResult setKeepCallbackAsBool:YES];
    [self.commandDelegate sendPluginResult:pluginResult callbackId:_callbackId];

    NSLog(@"[FusionAuthPlugin] sendEventToJS: action=%@", actionType);
}

/**
 * 销毁通道的方法（在流程彻底结束时调用），对应 Android 的 finishAndCloseChannel
 */
- (void)finishAndCloseChannel:(NSString *)actionType data:(id)data
{
    if (!_callbackId) return;

    NSMutableDictionary *result = [NSMutableDictionary dictionary];
    result[@"action"] = actionType;
    if (data) {
        result[@"data"] = data;
    }

    // 不设置 KeepCallback，执行完后 Cordova 通道自动关闭
    CDVPluginResult *pluginResult = [CDVPluginResult resultWithStatus:CDVCommandStatus_OK
                                                     messageAsDictionary:result];
    [self.commandDelegate sendPluginResult:pluginResult callbackId:_callbackId];
    _callbackId = nil; // 释放引用

    NSLog(@"[FusionAuthPlugin] finishAndCloseChannel: action=%@", actionType);
}

/**
 * 将 AlicomFusionEvent 转换为 NSDictionary，对应 Android 的 eventToJson
 */
- (NSDictionary *)eventToDict:(AlicomFusionEvent *)event
{
    NSMutableDictionary *dict = [NSMutableDictionary dictionary];

    @try {
        if (event.resultCode) {
            dict[@"code"] = event.resultCode;
        }
        if (event.resultMsg) {
            dict[@"errorMsg"] = event.resultMsg;
        }
        if (event.templateId) {
            dict[@"templatedId"] = event.templateId;
        }
        if (event.nodeId) {
            dict[@"nodeId"] = event.nodeId;
        }

        // carrierFailedResultData
        if ([event respondsToSelector:@selector(carrierFailedResultData)] && event.carrierFailedResultData) {
            dict[@"carrierFailedResultData"] = event.carrierFailedResultData;
        }
        // innerCode / innerMsg
        if ([event respondsToSelector:@selector(innerCode)] && event.innerCode) {
            dict[@"innerCode"] = event.innerCode;
        }
        if ([event respondsToSelector:@selector(innerMsg)] && event.innerMsg) {
            dict[@"innerMsg"] = event.innerMsg;
        }
        // extendData
        if ([event respondsToSelector:@selector(extendData)] && event.extendData) {
            dict[@"extendData"] = event.extendData;
        }

    } @catch (NSException *exception) {
        NSLog(@"[FusionAuthPlugin] eventToDict 转换失败: %@", exception.reason);
    }

    return dict;
}

/**
 * 由 JS 侧异步刷新 token 后主动推送，对应 Android 的 updateFusionToken
 * SDK 的 onSDKTokenUpdate 只同步返回本地已有 token，网络请求交给 Web 层
 */
- (void)updateFusionToken:(CDVInvokedUrlCommand*)command
{
    NSString *token = [command.arguments count] > 0 ? [command.arguments objectAtIndex:0] : nil;
    if (![token isKindOfClass:[NSString class]] || token.length == 0) {
        CDVPluginResult *result = [CDVPluginResult resultWithStatus:CDVCommandStatus_ERROR
                                                   messageAsString:@"token 不能为空"];
        [self.commandDelegate sendPluginResult:result callbackId:command.callbackId];
        return;
    }

    _currentToken = token;
    if (self.handler) {
        [self.handler updateToken:[[AlicomFusionAuthToken alloc] initWithTokenStr:token]];
        NSLog(@"[FusionAuthPlugin] updateFusionToken 已推送给 SDK");
    }

    CDVPluginResult *result = [CDVPluginResult resultWithStatus:CDVCommandStatus_OK];
    [self.commandDelegate sendPluginResult:result callbackId:command.callbackId];
}

#pragma mark - AlicomFusionAuthDelegate

/**
 * SDK Token 需要更新时回调，对应 Android 的 onSDKTokenUpdate
 */
- (AlicomFusionAuthToken *)onSDKTokenUpdate:(AlicomFusionAuthHandler *)handler
{
    NSLog(@"[FusionAuthPlugin] onSDKTokenUpdate");

    // 该回调要求同步返回：直接返回本地 token，刷新由 Web 层完成后经 updateFusionToken 推送
    if (_currentToken.length == 0) {
        NSLog(@"[FusionAuthPlugin] onSDKTokenUpdate 无可用 token");
        return nil;
    }
    return [[AlicomFusionAuthToken alloc] initWithTokenStr:_currentToken];
}

/**
 * SDK Token 认证成功回调，对应 Android 的 onSDKTokenAuthSuccess
 */
- (void)onSDKTokenAuthSuccess:(AlicomFusionAuthHandler *)handler
{
    NSLog(@"[FusionAuthPlugin] onSDKTokenAuthSuccess");
    _verifySuccess = YES;
    _retryCount = 3;
    [self sendEventToJS:@"tokenAuthSuccess" data:nil];
}

/**
 * SDK Token 认证失败回调，对应 Android 的 onSDKTokenAuthFailure
 */
- (void)onSDKTokenAuthFailure:(AlicomFusionAuthHandler *)handler
                    failToken:(AlicomFusionAuthToken *)failToken
                        error:(AlicomFusionEvent *)error
{
    NSLog(@"[FusionAuthPlugin] onSDKTokenAuthFailure - code:%@ msg:%@", error.resultCode, error.resultMsg);
    _verifySuccess = NO;

    // 重试逻辑：对应 Android 用 updateToken 重试
    if (_retryCount > 0) {
        AlicomFusionAuthToken *token = [[AlicomFusionAuthToken alloc] initWithTokenStr:_currentToken];
        [handler updateToken:token];
        _retryCount--;
    } else {
        _retryCount = 3;
        [self.handler destroy];
        self.handler = nil;
        _currentToken = nil;
    }
}

/**
 * 认证成功（获取到 token），对应 Android 的 onVerifySuccess
 */
- (void)onVerifySuccess:(AlicomFusionAuthHandler *)handler
               nodeName:(NSString *)nodeName
              maskToken:(NSString *)maskToken
                  event:(AlicomFusionEvent *)event
{
    NSLog(@"[FusionAuthPlugin] onVerifySuccess - nodeName:%@ maskToken:%@", nodeName, maskToken);

    NSDictionary *res = @{
        @"token": maskToken ?: @"",
        @"nodeName": nodeName ?: @""
    };

    // 使用 sendEventToJS 保留通道，方便后续处理 update 等场景
    [self sendEventToJS:@"verifySuccess" data:res];
}

/**
 * 半途认证成功回调，对应 Android 的 onHalfWayVerifySuccess
 */
- (void)onHalfwayVerifySuccess:(AlicomFusionAuthHandler *)handler
                      nodeName:(NSString *)nodeName
                     maskToken:(NSString *)maskToken
                         event:(AlicomFusionEvent *)event
                   resultBlock:(void (^)(BOOL))resultBlock
{
    NSLog(@"[FusionAuthPlugin] onHalfwayVerifySuccess - nodeName:%@ maskToken:%@", nodeName, maskToken);
    // Android 端此处保留空实现，仅打日志
}

/**
 * 认证失败回调，对应 Android 的 onVerifyFailed
 */
- (void)onVerifyFailed:(AlicomFusionAuthHandler *)handler
              nodeName:(NSString *)nodeName
                 error:(AlicomFusionEvent *)error
{
    NSLog(@"[FusionAuthPlugin] onVerifyFailed - nodeName:%@ code:%@ msg:%@",
          nodeName, error.resultCode, error.resultMsg);

    NSMutableDictionary *obj = [[self eventToDict:error] mutableCopy];
    if (nodeName) {
        obj[@"nodeName"] = nodeName;
    }
    [self sendEventToJS:@"verifyFailed" data:obj];
}

/**
 * 模板流程结束回调，对应 Android 的 onTemplateFinish
 */
- (void)onTemplateFinish:(AlicomFusionAuthHandler *)handler event:(AlicomFusionEvent *)event
{
    NSLog(@"[FusionAuthPlugin] onTemplateFinish - code:%@ msg:%@", event.resultCode, event.resultMsg);

    _retryCount = 0;
    [self.handler stopSceneWithTemplateId:_schemeCode];
    [self finishAndCloseChannel:@"templateFinish" data:[self eventToDict:event]];
}

/**
 * SDK 认证事件回调，对应 Android 的 onAuthEvent
 */
- (void)onAuthEvent:(AlicomFusionAuthHandler *)handler
          eventData:(AlicomFusionEvent *)event
{
    NSLog(@"[FusionAuthPlugin] onAuthEvent - code:%@ msg:%@", event.resultCode, event.resultMsg);
    [self sendEventToJS:@"authEvent" data:[self eventToDict:event]];
}

/**
 * 获取验证手机号回调，对应 Android 的 onGetPhoneNumberForVerification
 */
- (NSString *)onGetPhoneNumberForVerification:(AlicomFusionAuthHandler *)handler
                                        event:(AlicomFusionEvent *)event
{
    NSLog(@"[FusionAuthPlugin] onGetPhoneNumberForVerification");
    return @"";
}

/**
 * 认证中断回调，对应 Android 的 onVerifyInterrupt
 */
- (void)onVerifyInterrupt:(AlicomFusionAuthHandler *)handler event:(AlicomFusionEvent *)event
{
    NSLog(@"[FusionAuthPlugin] onVerifyInterrupt - code:%@ msg:%@", event.resultCode, event.resultMsg);
    [self sendEventToJS:@"verifyInterrupt" data:[self eventToDict:event]];
}

/**
 * 协议点击回调，打开协议 WebView
 * 对应 Android AuthRegisterXmlConfig 中 layout 按钮点击后的协议跳转逻辑
 */
- (void)onProtocolClick:(AlicomFusionAuthHandler *)handler
           protocolName:(NSString *)protocolName
            protocolUrl:(NSString *)protocolUrl
                  event:(AlicomFusionEvent *)event
{
    NSLog(@"[FusionAuthPlugin] onProtocolClick - name:%@ url:%@", protocolName, protocolUrl);

    AlicomFusionWebViewController *controller = [[AlicomFusionWebViewController alloc] initWithUrl:protocolUrl andUrlName:protocolName];
    UINavigationController *navigationController = self.viewController.navigationController;
    if (self.viewController.presentedViewController) {
        //如果授权页成功拉起，这个时候则需要使用授权页的导航控制器进行跳转
        navigationController = (UINavigationController *)self.viewController.presentedViewController;
    }
    [navigationController pushViewController:controller animated:YES];
}

#pragma mark - AlicomFusionAuthUIDelegate

/**
 * 一键登录自定义 UI 回调，对应 Android onPhoneNumberVerifyUICustomView
 */
- (void)onPhoneNumberVerifyUICustomDefined:(AlicomFusionAuthHandler *)handler
                                templateId:(NSString *)templateId
                                    nodeId:(NSString *)nodeId
                                   UIModel:(AlicomFusionNumberAuthModel *)model
{
    NSLog(@"[FusionAuthPlugin] onPhoneNumberVerifyUICustomDefined - templateId:%@ nodeId:%@", templateId, nodeId);

    // --- 基础 UI 配置，对应 Android fusiionNumberAuthModel.getBuilder()... 链式调用 ---

    // 底部弹出模式
    model.presentDirection = AlicomFusionPresentationDirectionBottom;

    // Logo：展示包内品牌 logo（与 Android 的 fusion_app_logo.png 同一张图），缺图时回退隐藏
    UIImage *logoImage = [UIImage imageNamed:@"fusion_app_logo"];
    if (logoImage) {
        model.logoImage = logoImage;
        model.logoIsHidden = NO;
        model.logoFrameBlock = ^CGRect(CGSize screenSize, CGSize superViewSize, CGRect frame) {
            CGFloat width = MIN(192.0, superViewSize.width - 48.0);
            CGFloat height = width * logoImage.size.height / logoImage.size.width;
            return CGRectMake((superViewSize.width - width) / 2.0, frame.origin.y, width, height);
        };
    } else {
        model.logoIsHidden = YES;
    }

    // 隐藏导航栏标题「登录」字样
    model.navTitle = [[NSAttributedString alloc] initWithString:@""];

    // 手机号显示
    model.numberColor = UIColorFromHex(0x262626);
    model.numberFont = [UIFont systemFontOfSize:24];

    // 一键登录按钮：文案、尺寸、配色对齐 Android
    // （setLogBtnText("本机号码登录")、高 56dp、左右 24dp、胶囊 #4152FF、白字 19sp）
    static const CGFloat loginBtnHeight = 56.0;
    NSDictionary *loginAttriDict = @{
        NSFontAttributeName: [UIFont systemFontOfSize:19],
        NSForegroundColorAttributeName: UIColorFromHex(0xFFFFFF)
    };
    model.loginBtnText = [[NSAttributedString alloc] initWithString:@"本机号码登录"
                                                         attributes:loginAttriDict];
    model.loginBtnBgImgs = @[
        FusionCapsuleButtonImage(UIColorFromHex(0x4152FF), loginBtnHeight),
        FusionCapsuleButtonImage([UIColorFromHex(0x4152FF) colorWithAlphaComponent:0.5], loginBtnHeight),
        FusionCapsuleButtonImage(UIColorFromHex(0x2F3FE0), loginBtnHeight)
    ];
    model.loginBtnFrameBlock = ^CGRect(CGSize screenSize, CGSize superViewSize, CGRect frame) {
        return CGRectMake(24.0, frame.origin.y, superViewSize.width - 48.0, loginBtnHeight);
    };

    // Slogan
    NSDictionary *sloganAttriDict = @{
        NSFontAttributeName: [UIFont systemFontOfSize:15],
        NSForegroundColorAttributeName: UIColorFromHex(0x555555)
    };
    NSMutableAttributedString *sloganAttr = [[NSMutableAttributedString alloc] initWithString:@"阿里云为您提供认证服务"
                                                                                   attributes:sloganAttriDict];
    model.sloganText = sloganAttr;

    // --- 隐私协议设置，对应 Android setPrivacyAlert... 系列方法 ---
    model.privacyOne = @[@"用户协议", @"https://terms.alicdn.com/legal-agreement/terms/product/20230213121650869/20230213121650869.html"];
    model.privacyTwo = @[@"个人信息保护政策", @"https://terms.aliyun.com/legal-agreement/terms/suit_bu1_ali_cloud/suit_bu1_ali_cloud202112211045_86198.html"];
    model.privacyConectTexts = @[@"、", @" 和 "];
    model.privacyPreText = @"请阅读";
    model.privacySufText = @"等协议";
    model.privacyOperatorPreText = @"";
    model.privacyOperatorSufText = @"";
    // privacyColors = [非点击文案颜色, 点击文案颜色]；协议名（可点部分）用品牌蓝
    model.privacyColors = @[UIColorFromHex(0x262626), UIColorFromHex(0x4152FF)];
    // 运营商协议（中国移动认证服务条款）颜色优先级最高，显式给蓝，避免回退默认色
    model.privacyOperatorColor = UIColorFromHex(0x4152FF);
    model.privacyFont = [UIFont systemFontOfSize:14];

    // CheckBox
    model.checkBoxIsHidden = NO;
    model.checkBoxIsChecked = NO;
    model.checkBoxWH = 21;

    // Background：浅蓝渐变，对齐 Android 的 fusion_auth_page_bg.xml；
    // 纯色改成渐变末色兜底，圆角裁切或图片异常时不会露出旧灰绿
    model.backgroundColor = UIColorFromHex(0xE4ECFF);
    model.backgroundImage = FusionAuthBackgroundImage();
    model.backgroundImageContentMode = UIViewContentModeScaleToFill;

    // --- 二次弹窗设置，对应 Android setPrivacyAlert... 系列方法 ---
    model.privacyAlertIsNeedShow = YES;
    model.privacyAlertIsNeedAutoLogin = YES;
    model.privacyAlertCornerRadiusArray = @[@4, @4, @4, @4];
    model.privacyAlertTitleFont = [UIFont systemFontOfSize:16];
    model.privacyAlertTitleColor = UIColorFromHex(0x262626);
    model.privacyAlertTitleContent = @"请注意";
    // 协议内容前后缀，对应 Android 的 setPrivacyAlertBefore/End；
    // 不显式赋值时弹窗内容区为空，只剩标题和按钮
    model.privacyAlertPreText = @"我已阅读并同意";
    model.privacyAlertSufText = @"";
    model.privacyAlertContentFont = [UIFont systemFontOfSize:14];
    model.privacyAlertContentAlignment = NSTextAlignmentCenter;
    model.privacyAlertContentColors = @[UIColorFromHex(0x4E5969), UIColorFromHex(0x4152FF)];
    model.privacyAlertOneColor = UIColorFromHex(0x4152FF);
    model.privacyAlertTwoColor = UIColorFromHex(0x4152FF);
    model.privacyAlertOperatorColor = UIColorFromHex(0x4152FF);
    model.privacyAlertBtnContent = @"同意";

    // 弹窗按钮颜色
    model.privacyAlertButtonTextColors = @[UIColorFromHex(0x0064C8), UIColorFromHex(0x0064C8)];
    model.privacyAlertButtonFont = [UIFont systemFontOfSize:16];

    // 弹窗 Mask
    model.tapPrivacyAlertMaskCloseAlert = NO;
    model.privacyAlertMaskColor = UIColorFromHex(0x262626);
    model.privacyAlertMaskAlpha = 0.88;

    // 弹窗模式下 SDK 二次弹窗默认面板只有 100pt 高，标题和按钮会把协议内容挤成 0 高，
    // 表现为「只有标题和同意按钮」。按官方示例显式布局：面板 200pt，内容区留出高度。
    model.privacyAlertFrameBlock = ^CGRect(CGSize screenSize, CGSize superViewSize, CGRect frame) {
        return CGRectMake(27, (superViewSize.height - 200) * 0.382, superViewSize.width - 54, 200);
    };
    model.privacyAlertTitleFrameBlock = ^CGRect(CGSize screenSize, CGSize superViewSize, CGRect frame) {
        return CGRectMake(0, 32, frame.size.width, frame.size.height);
    };
    model.privacyAlertPrivacyContentFrameBlock = ^CGRect(CGSize screenSize, CGSize superViewSize, CGRect frame) {
        return CGRectMake(24, 70, superViewSize.width - 48, frame.size.height);
    };
    model.privacyAlertButtonFrameBlock = ^CGRect(CGSize screenSize, CGSize superViewSize, CGRect frame) {
        return CGRectMake(0, superViewSize.height - 56, superViewSize.width, 56);
    };

    // --- 切换登录方式 ---
    // 官方隐藏开关：changeBtnIsHidden（对应 Android hiddenSwtichLogin(true)）
    model.changeBtnIsHidden = YES;
    model.moreLoginActionBlock = ^{
        NSLog(@"[FusionAuthPlugin] 用户点击其他登录方式");
    };

    // 隐藏「其他手机号登录」入口（SDK 没有显隐开关，收窄 frame 使其不可见）
    // 可通过 setHideOtherLogin(false) 或 preference FusionAuthHideOtherLogin 关闭，
    // 关闭后入口显隐完全由包体 layout 决定。
    if ([self isHideOtherLogin]) {
        model.otherLoginButtonFrameBlock = ^CGRect(CGSize screenSize, CGSize superViewSize, CGRect frame) {
            return CGRectZero;
        };
    }
}

/**
 * 短信验证码认证自定义 UI 回调，对应 Android onSMSCodeVerifyUICustomView
 */
- (void)onSMSCodeVerifyUICustomDefined:(AlicomFusionAuthHandler *)handler
                            templateId:(NSString *)templateId
                                nodeId:(NSString *)nodeId
                           isAutoInput:(BOOL)isAutoInput
                                  view:(AlicomFusionVerifyCodeView *)view
{
    NSLog(@"[FusionAuthPlugin] onSMSCodeVerifyUICustomDefined - templateId:%@ nodeId:%@ isAutoInput:%d",
          templateId, nodeId, isAutoInput);

    // 短信登录不会用到，保留空实现
}

/**
 * 上行短信认证自定义 UI 回调，对应 Android onSMSSendVerifyUICustomView
 */
- (void)onSMSSendVerifyUICustomDefined:(AlicomFusionAuthHandler *)handler
                            templateId:(NSString *)templateId
                                nodeId:(NSString *)nodeId
                            smsContent:(NSString *)smsContent
                            receiveNum:(NSString *)receiveNum
                                  view:(AlicomFusionUpGoingView *)view
{
    NSLog(@"[FusionAuthPlugin] onSMSSendVerifyUICustomDefined - templateId:%@ nodeId:%@", templateId, nodeId);
    // 不会用到，保留空实现
}

/**
 * 导航控制器自定义回调
 */
- (void)onNavigationControllerCustomDefined:(AlicomFusionAuthHandler *)handler
                                 templateId:(NSString *)templateId
                                     nodeId:(NSString *)nodeId
                                 navigation:(UINavigationController *)naviController
{
    NSLog(@"[FusionAuthPlugin] onNavigationControllerCustomDefined - templateId:%@ nodeId:%@", templateId, nodeId);
}

@end
