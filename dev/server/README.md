# 融合认证测试服务端

Express 示例服务，供客户端获取融合认证 Token，并用 verifyToken 换取手机号。

## 环境变量

在 `.env` 中配置（已被 `.gitignore` 排除）：

| 变量 | 平台 | 说明 |
| --- | --- | --- |
| `ALIBABA_CLOUD_ACCESS_KEY_ID` / `ALIBABA_CLOUD_ACCESS_KEY_SECRET` | 通用 | 阿里云 AccessKey |
| `FUSION_AUTH_ANDROID_SCHEME_CODE` | Android | Android 方案 Code |
| `FUSION_AUTH_ANDROID_PACKAGE_NAME` | Android | Android 应用包名 |
| `FUSION_AUTH_ANDROID_PACKAGE_SIGN` | Android | 签名 MD5（32 位小写、去冒号） |
| `FUSION_AUTH_IOS_SCHEME_CODE` | iOS | iOS 方案 Code |
| `FUSION_AUTH_IOS_BUNDLE_ID` | iOS | iOS BundleId |

某个平台必填项缺失时，服务启动会打印警告；请求该平台时返回 500 并提示缺少的字段。

## 请求头与会话

- `X-Platform`：`android` / `ios`，不区分大小写；创建新会话时决定使用哪套平台配置。
- `X-Session`：前端生成的随机 ID（≤128 字符）。服务端按 ID 在内存中缓存会话配置，同一 ID 的后续请求沿用首次创建时的配置；未携带时仅按 `X-Platform` 临时解析，不保存会话。
- 会话在进程重启后清空；配置在会话创建时快照，修改 `.env` 后需重启服务并使用新的 `X-Session` 才会生效。

## API

### GetFusionAuthToken
融合认证客户端完成初始化操作后，由开发者服务器发起调用此接口，获取鉴权Token。获取到的鉴权Token用于传入SDK进行鉴权

### VerifyWithFusionAuthToken
融合认证客户端发起认证时，由开发者服务器通过鉴权Token换取的认证Token向阿里云发起本次调用，获取认证结果
