# 阿里云融合认证（手机认证）登陆框架

本包在 Cordova 插件（`window.cordova.plugins.FusionAuthPlugin`）之上提供了三个框架入口组件，均为**纯状态容器**：不含任何样式与第三方 UI 库依赖，按钮外观由使用方通过插槽 / render 函数自行定义。

- `@sitorhy/cordova-plugin-aliyun-fusion-auth/vue3` — Vue 3（`<script setup>` + 泛型）
- `@sitorhy/cordova-plugin-aliyun-fusion-auth/react` — React ≥ 16.14（函数组件 + Hooks）
- `@sitorhy/cordova-plugin-aliyun-fusion-auth/vue2` — Vue 2.7（Options API）
- `@sitorhy/cordova-plugin-aliyun-fusion-auth/core` — 扩展框架，一般用不上

## Vue 3 使用示例

```vue
<script setup lang="ts">
import { ref } from "vue";
import FusionAuthComponent, {
  readTokenCache,
  writeTokenCache,
  type FusionAuthToastOptions,
} from "@sitorhy/cordova-plugin-aliyun-fusion-auth/vue3";

// 必须与后端申请 Token 时提交给阿里云的 DurationSeconds 一致（900 ~ 43200 秒）
const TOKEN_EXPIRES_IN = 43200;
const phone = ref("");
const toastText = ref("");

const fetchFusionToken = async (force = false) => {
  if (!force) {
    const cached = readTokenCache();
    if (cached) return cached.token;
  }
  const res = await fetch("/api/fusion/token");
  const { token } = await res.json();
  writeTokenCache(token, TOKEN_EXPIRES_IN);
  return token;
};

const verifyFusionToken = async (token: string) => {
  const res = await fetch("/api/fusion/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  return res.json(); // 返回值即登录结果，通过泛型 T 描述
};

const handleToast = ({ title, message }: FusionAuthToastOptions) => {
  toastText.value = title ? `${title}：${message}` : message;
};
</script>

<template>
  <FusionAuthComponent
    :token-expires-in="TOKEN_EXPIRES_IN"
    :fetch-token="fetchFusionToken"
    :verify-token="verifyFusionToken"
    @login-success="phone = $event.phone"
    @login-error="console.error"
    @toast="handleToast"
  >
    <!-- 作用域插槽：状态与点击回调交给使用方渲染 -->
    <template #default="{ loading, loadingText, disabled, onClick }">
      <button :disabled="disabled" @click="onClick">{{ loadingText }}</button>
    </template>
  </FusionAuthComponent>

  <p v-if="phone">已登录：{{ phone }}</p>
</template>
```

## Props

| 属性 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `tokenExpiresIn` | `number` | 是 | — | 融合认证 Token 有效期（秒），必须与后端向阿里云申请 Token 时的 `DurationSeconds` 一致，范围 900 ~ 43200。组件据此在启动时判断是否提前强制刷新 |
| `fetchToken` | `(force?: boolean) => Promise<string>` | 是 | — | 获取融合认证 Token。`force` 为 `true` 时必须跳过本地缓存、强制向后端重新获取 |
| `verifyToken` | `(token: string) => Promise<T>` | 是 | — | 用原生换取的 verifyToken 向服务端换取用户信息，返回值作为登录结果。 |
| `sceneCode` | `string` | 否 | `"100001"` | 一键登录场景码 |
| `dialogHeight` | `number` | 否 | `600` | 一键登录授权页 Dialog 高度（Android）|
| `readyText` | `string` | 否 | `本机号码一键登录` | 服务就绪后的按钮文案（插槽 `loadingText`） |
| `waitingText` | `string` | 否 | `服务准备中...` | 服务就绪前（cordova 未初始化完成）的按钮文案 |

## 作用域插槽 / render 参数

| 名称 | 类型 | 说明 |
| --- | --- | --- |
| `loading` | `boolean` | 是否处于认证流程中（取号、验证期间为 true），适合绑定按钮 loading 态 |
| `loadingText` | `string` | 按钮文案，即 `readyText` / `waitingText` 按就绪状态切换的结果 |
| `disabled` | `boolean` | 服务未就绪或流程中为 true，建议直接绑定到按钮 disabled |
| `onClick` | `() => void` | 拉起一键登录授权页的回调，绑定到按钮点击事件 |

## 事件 / 回调

| 名称 | 参数 | 触发时机与含义 |
| --- | --- | --- |
| `login-success` | `result: T` | `verifyToken` 登陆成功后触发；组件**不存储**登录结果，宿主项目自行管理（登录态、路由跳转等） |
| `login-error` | `data: FusionAuthFailData` | 认证链路失败时触发。字段来自原生 `verifyFailed` 回调：`code`（失败码）、`errorMsg`（描述）、`innerCode` / `innerMsg`（内部码与描述）、`carrierFailedResultData`（运营商失败数据）等 |
| `toast` | `options: FusionAuthToastOptions` | 组件需要提示用户时触发（如 Token 获取失败）。`{ message, title?, duration?, type? }`。组件不依赖 UI 库，渲染方式（ElMessage / vant Toast）自定义|

## React 用法

```tsx
import FusionAuthComponent from "@sitorhy/cordova-plugin-aliyun-fusion-auth/react";

<FusionAuthComponent
  tokenExpiresIn={43200}
  fetchToken={fetchFusionToken}
  verifyToken={verifyFusionToken}
  onLoginSuccess={(result) => setPhone(result.phone)}
  onLoginError={(err) => console.error(err)}
  onToast={handleToast}
>
  {({ loading, loadingText, disabled, onClick }) => (
    <button disabled={disabled} onClick={onClick}>
      {loadingText}
    </button>
  )}
</FusionAuthComponent>;
```

事件以 `onLoginSuccess` / `onLoginError` / `onToast` props 传入，其余与 Vue3 一致。

## Vue 2 用法（2.7+）

```vue
<FusionAuthComponent
  :token-expires-in="TOKEN_EXPIRES_IN"
  :fetch-token="fetchFusionToken"
  :verify-token="verifyFusionToken"
  @login-success="handleLoginSuccess"
  @login-error="handleLoginError"
  @toast="handleToast"
>
  <template #default="{ loading, loadingText, disabled, onClick }">
    <button :disabled="disabled" @click="onClick">{{ loadingText }}</button>
  </template>
</FusionAuthComponent>
```

```js
import { FusionAuthComponent } from "@sitorhy/cordova-plugin-aliyun-fusion-auth/vue2";
```