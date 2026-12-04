## 应用标识与签名配置（不入库）
Android PackageName、iOS BundleId、签名密钥别名与密码均不在仓库中保存，根目录建 `app-ids.local.json`：
```json
{
  "androidPackageName": "com.example.app",
  "androidKeyAlias": "example-alias",
  "keystorePass": "********",
  "keyPass": "********",
  "iosBundleId": "com.example.app.ios"
}
```
`cordova prepare/build` 时由 `hooks/inject-app-ids.js` 注入到生成的平台工程；`config.xml` 中的 `id` 仅为占位值。两个标识可不同，但需与阿里云控制台注册的应用标识一致。字段含义与填写规则见根目录 `README.md`。

## APK需要签名后才能通过SDK校验
签名脚本（在 `dev/client` 下执行）：`npm run sign:android`，可选参数为 APK 路径，默认 `platforms/android/app/build/outputs/apk/debug/app-debug.apk`。
- 密钥库 `my-release-key.keystore` 与密码不入库
- 密钥别名、密钥库密码、密钥密码均读取 `app-ids.local.json`（`keystorePass` / `keyPass`，也可用环境变量 `KEYSTORE_PASS` / `KEY_PASS` 代替）

## 默认环境
+ gradle， cordova-android 决定
+ jdk17， 根据 cordova-android 下载使用的 gradle 版本而定
+ nodejs， 没有特别限制，可尝试使用最新的 LTS 版本

## 环境适配（降级），在终端逐一复制命令
可选，依据运行环境和实际项目的依赖而定，仅供参考。
例如目标项目 `cordova-android` 依赖版本低于 `11.0.0`，需要统一开发依赖，可能需要如下处理。
```shell
export JAVA_HOME=~/env/jdk/jdk-11.0.31+11
export PATH=$JAVA_HOME/bin:$JRE_HOME/bin:$PATH
export GRADLE_HOME=~/env/gradle/gradle-7.3.3
export PATH=$GRADLE_HOME/bin:$PATH:$ANDROID_HOME/build-tools/30.0.3
```

## Gradle 下载失败处理
万恶的 gradle 使用 JVM 下载，系统代理无效。
创建 ~/.gradle/gradle.properties，复制以下内容。
```shell
systemProp.http.proxyHost=127.0.0.1
systemProp.http.proxyPort=7890
systemProp.https.proxyHost=127.0.0.1
systemProp.https.proxyPort=7890
systemProp.http.nonProxyHosts=localhost|127.0.0.1|*.local
systemProp.https.nonProxyHosts=localhost|127.0.0.1|*.local
```