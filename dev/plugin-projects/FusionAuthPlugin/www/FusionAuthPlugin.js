var exec = require('cordova/exec');

// 初始化超时兜底时长（毫秒）：首个回调（tokenAuthSuccess / authEvent 等）迟迟不来时主动报错，
// 避免业务侧 loading 一直转圈。可在调用时传第 5 个参数自定义。
var START_AUTH_TIMEOUT_MS = 30000;

/**
 * 启动融合认证。
 * 原生会通过 success 多次回传事件（action 区分），因此超时只针对「初始化阶段」：
 * 只要收到任意一次回调即视为初始化完成，之后的流程不再受超时约束。
 *
 * @param {string} token - 融合认证 token
 * @param {string} schemeCode - 场景 ID
 * @param {function} success - 事件回调，可能被多次调用
 * @param {function} error - 失败回调，最多调用一次
 * @param {number} [timeout] - 初始化超时时间（毫秒），默认 15000
 */
exports.startFusionAuth = function (token, schemeCode, success, error, timeout) {
    var waitMs = typeof timeout === 'number' && timeout > 0 ? timeout : START_AUTH_TIMEOUT_MS;
    var settled = false;
    var timer = null;

    function clearTimer() {
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
    }

    function onSuccess(response) {
        // 首个回调到达即说明 SDK 已初始化完成，撤掉兜底
        settled = true;
        clearTimer();
        if (typeof success === 'function') {
            success(response);
        }
    }

    function onError(err) {
        settled = true;
        clearTimer();
        if (typeof error === 'function') {
            error(err);
        }
    }

    timer = setTimeout(function () {
        timer = null;
        if (settled) {
            return;
        }
        settled = true;
        if (typeof error === 'function') {
            error('初始化超时，请检查请求链路');
        }
    }, waitMs);

    try {
        exec(onSuccess, onError, 'FusionAuthPlugin', 'startFusionAuth', [token, schemeCode]);
    } catch (e) {
        // 桥接层直接抛异常时同样要撤掉兜底，避免重复回调
        onError(e && e.message ? e.message : e);
    }
};

/**
 * 推送 Web 侧刷新后的初始化 token（SDK 的 onSDKTokenUpdate 需要同步返回，原生不再自行请求网络）
 * @param {string} token - 新获取的融合认证 token
 */
exports.updateFusionToken = function (token, success, error) {
    exec(success, error, 'FusionAuthPlugin', 'updateFusionToken', [ token ]);
};

/**
 * 回传 Web 刷新后的 token，唤醒原生 onSDKTokenUpdate 的同步等待。
 * @param {string} requestId - 原生发起刷新请求时生成的 id
 * @param {string} token - 最新 token；传空字符串表示刷新失败，原生会回退到本地缓存
 */
exports.resolveFusionToken = function (requestId, token, success, error) {
    exec(success, error, 'FusionAuthPlugin', 'resolveFusionToken', [ requestId, token ]);
};

exports.stopFusionAuth = function (success, error) {
    exec(success, error, 'FusionAuthPlugin', 'stopFusionAuth', []);
}

exports.startSceneWorkflow = function (sceneCode, success, error) {
    exec(success, error, 'FusionAuthPlugin', 'startSceneWorkflow', [ sceneCode ]);
}

exports.continueSceneWorkflow = function (sceneCode, isSuccess, success, error) {
    exec(success, error, 'FusionAuthPlugin', 'continueSceneWorkflow', [ sceneCode, isSuccess ]);
}

exports.stopSceneWorkflow = function (sceneCode, success, error) {
    exec(success, error, 'FusionAuthPlugin', 'stopSceneWorkflow', [ sceneCode ]);
}

// 检查终端是否使用网络代理
exports.checkProxyStatus = function (success, error) {
    exec(success, error, 'FusionAuthPlugin', 'checkProxyStatus', []);
}

/**
 * 设置一键登录Dialog的高度
 * @param {number} height - Dialog高度（像素），必须大于0
 * @param {function} success - 成功回调
 * @param {function} error - 失败回调
 */
exports.setDialogHeight = function (height, success, error) {
    if (typeof height !== 'number' || height <= 0) {
        if (error) {
            error('Dialog高度必须是大于0的数字');
        }
        return;
    }
    exec(success, error, 'FusionAuthPlugin', 'setDialogHeight', [ height ]);
}

/**
 * 设置「自定义协议查看」开关（运行时生效）。
 * 不开启（默认）：用户点击「用户协议」「个人信息保护政策」「中国移动认证服务条款」时，
 * 由插件内置的 WebView 页打开协议。
 * 开启：插件什么都不做，只把 { action: 'authEvent', data: { extendData: { name, url } } }
 * 抛给 startFusionAuth 的回调，行为完全由业务侧决定。
 *
 * 也可以在 config.xml 里静态声明 <preference name="FusionAuthCustomProtocolView" value="true" />。
 *
 * @param {boolean} enabled - 是否自定义协议查看
 * @param {function} success - 成功回调
 * @param {function} error - 失败回调
 */
exports.setCustomProtocolView = function (enabled, success, error) {
    if (typeof enabled !== 'boolean') {
        if (error) {
            error('enabled 必须是布尔值');
        }
        return;
    }
    exec(success, error, 'FusionAuthPlugin', 'setCustomProtocolView', [ enabled ]);
}

/**
 * 设置是否隐藏一键登录弹窗里的「其他手机号登录」入口（运行时生效）。
 * 默认开启：插件在弹窗展示后把该入口压成不可见。
 * 关闭后不干预，入口显隐完全由包体 layout 决定（例如把按钮容器高度改成 0）。
 *
 * 也可以在 config.xml 里静态声明 <preference name="FusionAuthHideOtherLogin" value="false" />。
 *
 * @param {boolean} hidden - 是否隐藏「其他手机号登录」
 * @param {function} success - 成功回调
 * @param {function} error - 失败回调
 */
exports.setHideOtherLogin = function (hidden, success, error) {
    if (typeof hidden !== 'boolean') {
        if (error) {
            error('hidden 必须是布尔值');
        }
        return;
    }
    exec(success, error, 'FusionAuthPlugin', 'setHideOtherLogin', [ hidden ]);
}