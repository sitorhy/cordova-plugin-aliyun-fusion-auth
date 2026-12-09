# cordova-plugin-aliyun-fusion-auth

（Cordova）阿里云融合认证/手机认证登录插件开发项目。

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `sdk/` | 阿里云融合认证官方 SDK 原始压缩包（Android / iOS） |
| `dev/server` | 服务端示例，用阿里云 OpenAPI 换取鉴权 Token（Express，端口 3000） |
| `dev/client` | Cordova 客户端演示项目 |
| `dev/web` | 网页端调试界面（Vue2 + Vite，端口 7114） |
| `dev/plugin-projects/FusionAuthPlugin` | Cordova 插件源码项目（发布源） |
| `dist/` | 构件产物，`cd dist` 后 `npm publish` 发布至 npm 或私有仓库|
| `build.js` | 构件脚本 |

## 运行 dev 需补充的敏感文件与配置

以下敏感数据不入库（`.gitignore` 已排除），需在本地自行补齐：

| 文件 | 用途 | 说明 |
| --- | --- | --- |
| `dev/server/.env` | 阿里云 AccessKey + 融合认证方案配置 | **必填**，内容见下；可选 `.env.development`（`npm run dev` 时覆盖 `.env`）与 `.env.production`（`npm run start` 时覆盖 `.env`），同级同名变量后者优先 |
| `dev/client/app-ids.local.json` | 客户端应用标识 + Android 签名密钥别名 | **必填**（构建/签名前），内容见下；不入库，标识由 `hooks/inject-app-ids.js` 注入到平台工程，别名由 `scripts/sign-android.js` 读取 |
| `dev/client/my-release-key.keystore` | APK 签名密钥库 | 向负责人获取，密码同样线下获取；在 `dev/client` 下执行 `npm run sign:android` 签名，详见 `dev/client/README.md` |

`dev/server/.env` 内容示例（**mock 数据，仅示意格式，请替换为控制台中的真实数据**）：

```shell
# 阿里云 AccessKey（RAM 控制台 → AccessKey 管理）
ALIBABA_CLOUD_ACCESS_KEY_ID=LTAI5t**********
ALIBABA_CLOUD_ACCESS_KEY_SECRET=************************

# 融合认证方案配置（融合认证控制台 → 方案管理）
# 每个平台独立配置，方案码（FA 开头共 20 位，FA + 18 位数字）需与创建方案时选择的接入端一致

# Android 平台
# packageName：应用包名（Android applicationId），如 com.example.app
# packageSign：应用签名 MD5，32 位小写十六进制、去冒号，如 0123456789abcdef0123456789abcdef
FUSION_AUTH_ANDROID_SCHEME_CODE=FA00000000XXXXXXXXXXXX
FUSION_AUTH_ANDROID_PACKAGE_NAME=com.example.app
FUSION_AUTH_ANDROID_PACKAGE_SIGN=0123456789abcdef0123456789abcdef

# iOS 平台（不使用 iOS 时可整体注释）
# bundleId：App 的 Bundle ID，如 com.example.app
# FUSION_AUTH_IOS_SCHEME_CODE=FA00000000XXXXXXXXXXXX
# FUSION_AUTH_IOS_BUNDLE_ID=com.example.app
```

> 注意：`GetFusionAuthToken` 按平台区分参数——Android 必须传 `PackageName` + `PackageSign`；iOS 必须传 `BundleId`。server 根据请求头 `X-Platform`（`android` / `ios`，不区分大小写）选择对应平台配置，同一套实例可同时服务双端；`X-Session` 用于绑定会话与配置，详见下方 [server](#server) 说明。接口参数详见[阿里云官方文档](https://help.aliyun.com/zh/pnvs/developer-reference/api-dypnsapi-2017-05-25-getfusionauthtoken)。

`dev/client/app-ids.local.json` 填写格式（**mock 数据，仅示意格式，请替换为真实应用标识**）：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `androidPackageName` | 构建 Android 时必填 | Android 应用包名（applicationId），反向域名格式，如 `com.example.app`。需与阿里云控制台注册的 Android 应用包名、`dev/server/.env` 的 `FUSION_AUTH_ANDROID_PACKAGE_NAME` 保持一致 |
| `iosBundleId` | 构建 iOS 时必填 | iOS App 的 Bundle ID，如 `com.example.app.ios`。需与阿里云控制台注册的 iOS 应用 BundleId、`dev/server/.env` 的 `FUSION_AUTH_IOS_BUNDLE_ID` 保持一致 |
| `androidKeyAlias` | 签名 Android APK 时必填 | 密钥库中密钥的别名（生成密钥库时 `-alias` 指定的值），如 `example-alias`。仅签名脚本使用，不参与构建注入 |
| `keystorePass` | 签名 Android APK 时必填 | 密钥库密码。也可用环境变量 `KEYSTORE_PASS` 提供（文件中的值优先） |
| `keyPass` | 可选 | 密钥密码。未填写时 apksigner 默认使用密钥库密码；也可用环境变量 `KEY_PASS` 提供 |

```json
{
  "androidPackageName": "com.example.app",
  "iosBundleId": "com.example.app.ios",
  "androidKeyAlias": "example-alias",
  "keystorePass": "********",
  "keyPass": "********"
}
```

- 两个标识字段可以相同，也可以不同；只构建单端时另一项可省略（省略则该平台使用 `config.xml` 里的占位标识，融合认证校验会失败）。
- 标识字段的值由字母、数字、点和下划线组成，不要包含空格；Android 包名若含 `-` 会被钩子替换为 `_`。`androidKeyAlias` 按生成密钥库时的 `-alias` 原样填写。
- 修改标识字段后需重新执行 `cordova prepare`（或 `cordova build`）才会重新注入；其余字段只在执行 `npm run sign:android` 时读取。
- 密码仅注入给 apksigner 子进程，不会出现在命令行参数中；该文件已被 `.gitignore` 排除，切勿提交。
- 如果自行签名，keystorePass / keyPass / androidKeyAlias 可以无视其存在。

Cordova 构建时，`hooks/inject-app-ids.js` 在 `after_prepare` 阶段读取该文件，把 Android 包名写入生成的 `AndroidManifest.xml`（并同步移动 `MainActivity`），把 iOS BundleId 写入 Xcode 工程的 `PRODUCT_BUNDLE_IDENTIFIER`。仓库中的 `config.xml` / `package.json` 只保留占位标识。

另外，运行 dev 前需确认 `dev/client/config.xml` 的 `<content src>` 指向 web 开发服务器（默认 `http://192.168.3.11:7114`）。

## server

```shell
cd dev/server
npm install
npm run dev
```

`npm run dev` 依次加载 `.env` 与 `.env.development`（存在时覆盖），生产环境可用 `npm start`（加载 `.env` 与 `.env.production`）。也可自行 `export ALIBABA_CLOUD_ACCESS_KEY_ID / ALIBABA_CLOUD_ACCESS_KEY_SECRET`。

### 请求头与会话

| 请求头 | 说明 |
| --- | --- |
| `X-Platform` | `android` / `ios`（不区分大小写）。创建新会话时用于选择对应平台的配置 |
| `X-Session` | 前端生成的随机会话 ID（≤128 字符）。服务端首次见到该 ID 时，按 `X-Platform` 创建并绑定平台配置；同一 ID 的后续请求沿用该配置。未携带时按 `X-Platform` 临时解析，不保存会话 |

会话配置保存在内存中：重启进程即清空；会话创建时会对环境变量做快照，修改 `.env` 后需重启服务并使用新的 `X-Session` 才会生效。

阿里云融合验证不会涉及公网回调，可以在本地完成流程，SDK 采用轮询的方式获取结果。

## web

```shell
cd dev/web
npm install
npm run dev
```

+ `index.html` 注入了修改版的 `cordova.js`，浏览器环境会直接跳过执行
+ APP 环境会加载 `cordova_plugins.js`，如果加了新插件务必重新构建 client 子项目并复制更新
+ 注意 `vite.config.ts` 的 server 配置，插件 js 代码会被重定向到 `dev/client/platforms/{android|ios}/platform_www` 目录。调试期间修改 `platform_www` 下的 js 文件后刷新即可完成插件 js 的更新，但后期务必复制回去 `dev/plugin-projects/FusionAuthPlugin`

## client

```shell
cd dev/client
cordova plugin add ../plugin-projects/FusionAuthPlugin
cordova platform add android@10.1.2
cordova build android
```

+ APK 需要签名后才能通过 SDK 校验，签名与环境配置问题参考 `client/README.md`
+ 在 `client/platforms/android` 或 `client/platforms/ios` 做的原生修改，后期需要同步回插件项目并配置到 `plugin.xml`

## 插件项目（dev/plugin-projects/FusionAuthPlugin）

插件源码项目。修改后重新构建 client 验证；在 client 平台目录中做的原生修改，后期需要同步回本项目并写入 `plugin.xml`。

## 构建与发布

```shell
node build.js        # 将插件组装到 dist/
cd dist
npm publish          # 发布至 npm
```

发布前请同步升级 `plugin.xml` 与 `package.json` 的 `version`（build.js 会校验两者一致性并提示）。

## 其他问题

> The project is using an incompatible version (AGP 4.2.2) of the Android Gradle plugin. Minimum supported version is AGP 7.1.0.

全局搜索 `dev/client/platforms/android` 文件夹，搜索关键字 `cordovaConfig.AGP_VERSION`，将 gradle 版本修改为 7.1.0 / 7.1.1 或其他提示的版本。
