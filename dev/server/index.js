'use strict';
require('dotenv').config()
const express = require('express');
const cors = require('cors'); // 引入 cors 中间件
const Dypnsapi20170525 = require('@alicloud/dypnsapi20170525');
const OpenApi = require('@alicloud/openapi-client');
const Util = require('@alicloud/tea-util');
const Credential = require('@alicloud/credentials');

const app = express();

// ==================== 🔩 中间件配置 ====================
app.use(cors()); // 启用 CORS，允许所有跨域请求
app.use(express.json()); // 允许解析客户端传来的 JSON 体

// ==================== 🛠️ 平台配置（按平台拆分） ====================
const TOKEN_DURATION_SECONDS = 43200; // Token 有效期：12 小时

const PLATFORM_CONFIGS = {
    // Android 必填：方案码 + 应用包名 + 签名 MD5（小写、去冒号）
    android: {
        platform: 'Android',
        schemeCode: process.env.FUSION_AUTH_ANDROID_SCHEME_CODE,
        packageName: process.env.FUSION_AUTH_ANDROID_PACKAGE_NAME,
        packageSign: process.env.FUSION_AUTH_ANDROID_PACKAGE_SIGN
    },
    // iOS 必填：方案码 + BundleId
    ios: {
        platform: 'iOS',
        schemeCode: process.env.FUSION_AUTH_IOS_SCHEME_CODE,
        bundleId: process.env.FUSION_AUTH_IOS_BUNDLE_ID
    }
};

function normalizePlatform(value) {
    const platform = String(value || '').trim().toLowerCase();
    return platform === 'android' || platform === 'ios' ? platform : null;
}
function missingPlatformEnvKeys(platformKey) {
    return Object.keys(PLATFORM_CONFIGS[platformKey])
        .filter((key) => key !== 'platform' && !PLATFORM_CONFIGS[platformKey][key]);
}

for (const [platformKey, config] of Object.entries(PLATFORM_CONFIGS)) {
    const missingKeys = missingPlatformEnvKeys(platformKey);
    if (missingKeys.length > 0) {
        console.warn(`[配置] ${config.platform} 平台缺少环境变量: ${missingKeys.join(', ')}`);
    }
}

// ==================== 🧩 会话管理（内存） ====================
// X-Session -> { platformKey, config, createdAt }
// 配置在会话创建时快照；重启进程会话清空，修改 .env 后需重启并换新会话才能生效
const sessions = new Map();
const MAX_SESSION_ID_LENGTH = 128;

/**
 * 解析 X-Session / X-Platform：
 * - 已有绑定：直接复用会话创建时的平台配置
 * - 新建：按 X-Platform 选择平台配置并绑定到 X-Session
 * - 未携带 X-Session：按 X-Platform 临时解析，仅本次请求生效
 */
function resolveSession(req, res, next) {
    const sessionId = String(req.get('X-Session') || '').trim();
    if (sessionId.length > MAX_SESSION_ID_LENGTH) {
        return res.status(400).json({ success: false, message: `X-Session 长度不能超过 ${MAX_SESSION_ID_LENGTH} 个字符` });
    }

    let session = sessionId ? sessions.get(sessionId) : undefined;
    if (!session) {
        const platformKey = normalizePlatform(req.get('X-Platform'));
        if (!platformKey) {
            return res.status(400).json({ success: false, message: 'X-Platform 请求头仅支持 android 或 ios' });
        }

        const missingKeys = missingPlatformEnvKeys(platformKey);
        if (missingKeys.length > 0) {
            return res.status(500).json({
                success: false,
                message: `服务端缺少 ${PLATFORM_CONFIGS[platformKey].platform} 平台配置: ${missingKeys.join(', ')}`
            });
        }

        session = {
            platformKey,
            config: { ...PLATFORM_CONFIGS[platformKey] },
            createdAt: Date.now()
        };

        if (sessionId) {
            sessions.set(sessionId, session);
            console.log(`[session] 新建会话 ${sessionId} -> ${session.config.platform}`);
        } else {
            console.warn('[session] 请求未携带 X-Session，按 X-Platform 临时解析配置（不保存会话）');
        }
    }

    req.fusionAuth = session;
    next();
}

/**
 * 对应官方示例：使用凭据初始化账号 Client
 * 默认会自动读取环境变量 ALIBABA_CLOUD_ACCESS_KEY_ID 和 ALIBABA_CLOUD_ACCESS_KEY_SECRET
 */
function createAliyunClient() {
    // 使用无 AK 硬编码的安全凭据方式
    let credential = new Credential.default();
    let config = new OpenApi.Config({
        accessKeyId: process.env.ALIBABA_CLOUD_ACCESS_KEY_ID,
        accessKeySecret: process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET
    });
    // Endpoint 统一指向 dypnsapi
    config.endpoint = `dypnsapi.aliyuncs.com`;
    return new Dypnsapi20170525.default(config);
}

// 初始化全局阿里云客户端实例
const aliyunClient = createAliyunClient();


// ==================== 🚀 路由接口定义 ====================
function buildMockLoginResult(phone, sessionId, session) {
    const tenantId = 'mock-tenant-id';
    return {
        success: true,
        message: '登录成功',
        code: 200,
        result: {
            departs: null,
            multi_depart: 0,
            userInfo: {
                realname: '测试用户',
                idCard: '42011619740903529X',
                phone: phone || ''
            },
            tenants: [
                {
                    id: tenantId,
                    tenantName: 'Mock企业',
                    avatar: null
                }
            ],
            sessionId,
            sessionPlatform: session.platformKey,
            token: 'mock-jwt-token'
        },
        timestamp: Date.now()
    };
}

/**
 * 接口一：供 Cordova 客户端调用，获取初始化所需的基础鉴权 Token
 * 对应时序图：第 3 ~ 6 步
 */
app.post('/api/get-fusion-token', resolveSession, async (req, res) => {
    const { config } = req.fusionAuth;
    console.log(`--- 收到客户端请求：获取初始化 Token（${config.platform}）---`);

    // GetFusionAuthToken 按平台区分参数：
    // Android 传 PackageName + PackageSign，iOS 传 BundleId（互斥）
    const platformParams = config.platform === 'iOS'
        ? { bundleId: config.bundleId }
        : { packageName: config.packageName, packageSign: config.packageSign };

    // 使用官方最新强类型请求类组装参数
    let getFusionAuthTokenRequest = new Dypnsapi20170525.GetFusionAuthTokenRequest({
        schemeCode: config.schemeCode,
        platform: config.platform,
        durationSeconds: TOKEN_DURATION_SECONDS,
        ...platformParams
    });

    let runtime = new Util.RuntimeOptions({});

    try {
        // 调用官方 V3.0 API 接口
        let resp = await aliyunClient.getFusionAuthTokenWithOptions(getFusionAuthTokenRequest, runtime);
        console.log('阿里云获取 Token 响应成功:', JSON.stringify(resp, null, 2));

        // 💡 修正后的精准提取逻辑：
        if (resp.body && (resp.body.code === 'OK' || resp.body.success === true)) {

            // 🎯 核心修改：resp.body.model 本身就是那串 eyJhY2Nlc3NL... 的 Token 字符串
            const fusionToken = resp.body.model;

            return res.json({
                success: true,
                token: fusionToken // 正确将这串长文本返回给 Cordova 前端
            });
        } else {
            return res.status(400).json({
                success: false,
                message: resp.body ? resp.body.message : '获取Token失败'
            });
        }
    } catch (error) {
        console.error('调用阿里云 GetFusionAuthToken 异常:', error.message);
        return res.status(500).json({
            success: false,
            message: error.message,
            recommend: error.data ? error.data["Recommend"] : null
        });
    }
});


/**
 * 接口二：接收前端传来的 verifyToken，调用阿里云最新 V3.0 规范换取明文手机号
 */
app.post('/api/verify-token', resolveSession, async (req, res) => {
    console.log(`--- 收到客户端请求：提交 verifyToken 换取手机号（${req.fusionAuth.config.platform}）---`);
    const { verifyToken } = req.body;

    if (!verifyToken) {
        return res.status(400).json({ success: false, message: 'verifyToken 不能为空' });
    }

    // 🎯 紧跟官方最新示例：现在只需要纯粹地塞入 verifyToken 即可！
    let verifyWithFusionAuthTokenRequest = new Dypnsapi20170525.VerifyWithFusionAuthTokenRequest({
        verifyToken: verifyToken
    });

    let runtime = new Util.RuntimeOptions({});

    try {
        let resp = await aliyunClient.verifyWithFusionAuthTokenWithOptions(verifyWithFusionAuthTokenRequest, runtime);
        console.log('阿里云换号响应成功:', JSON.stringify(resp, null, 2));
        
        if (resp.body.code === 'OK' && resp.body.model.verifyResult === 'PASS') {
            // 官方返回字段：Model.PhoneNumber，认证成功时为 11 位明文手机号
            const realPhone = resp.body.model.phoneNumber;
            return res.json(buildMockLoginResult(realPhone, String(req.get('X-Session') || '').trim(), req.fusionAuth));
        } else {
            return res.status(400).json({ success: false, message: '运营商网关核验失败，涉嫌欺诈请求。' });
        }
    } catch (error) {
        console.error('调用异常:', error.message);
        return res.status(500).json({ success: false, message: error.message });
    }
});


// ==================== 🔌 启动本地监听 ====================
const PORT = 3000;
app.listen(PORT, '0.0.0.0', () => {
    console.log(`========================================================`);
    console.log(` 🚀 阿里云新版 V3.0 融合认证测试后端已就绪！`);
    console.log(` 🎧 监听端口: ${PORT}`);
    console.log(` 🧩 会话配置: 内存保存，按请求头 X-Session 绑定，X-Platform 选端`);
    console.log(` 🌐 请确保真机与电脑处于同一局域网并访问电脑IP`);
    console.log(`========================================================`);
});