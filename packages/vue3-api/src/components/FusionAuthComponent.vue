<script lang="ts">
import type {
  FetchTokenFn,
  FusionAuthFailData,
  FusionAuthState,
  FusionAuthToastOptions,
  VerifyTokenFn,
} from "@sitorhy/fusion-auth-core";

/** verifyToken 的默认返回结构；使用方返回其它结构时通过组件泛型 T 收窄即可 */
export interface FusionAuthResult {
  phone: string;
}

export interface FusionAuthComponentProps<T = FusionAuthResult> {
  /** 一键登录场景码 */
  sceneCode?: string;
  /**
   * 融合认证 Token 有效期（秒），必须与后端申请 Token 时提交给阿里云的
   * DurationSeconds 一致，组件据此在 startup 时判断是否提前强制刷新。
   * 阿里云允许范围：900 ~ 43200 秒。
   */
  tokenExpiresIn: number;
  /**
   * 获取融合认证 Token 的方法；force 为 true 时须跳过缓存强制向后端重新获取
   * @example :fetch-token="async (force) => (await fetch('/api/fusion/token')).json()"
   */
  fetchToken: FetchTokenFn;
  /**
   * 验证融合认证 Token 的方法，返回值作为登录成功结果（泛型 T）
   * @example :verify-token="async (token) => (await fetch('/api/fusion/verify', { method: 'POST', body: JSON.stringify({ token }) })).json()"
   */
  verifyToken: VerifyTokenFn<T>;
  /** 一键登录 Dialog 高度（px） */
  dialogHeight?: number;
  /** 服务就绪后的按钮文案 */
  readyText?: string;
  /** 服务就绪前的按钮文案 */
  waitingText?: string;
}
</script>

<script setup lang="ts" generic="T = FusionAuthResult">
import { computed, onBeforeUnmount, ref } from "vue";
import {
  FusionAuthService,
  DEFAULT_DIALOG_HEIGHT,
  DEFAULT_SCENE_CODE,
} from "@sitorhy/fusion-auth-core";

const props = withDefaults(defineProps<FusionAuthComponentProps<T>>(), {
  sceneCode: DEFAULT_SCENE_CODE,
  dialogHeight: DEFAULT_DIALOG_HEIGHT,
  readyText: "本机号码一键登录",
  waitingText: "服务准备中...",
});

const emit = defineEmits<{
  /** 登录成功，参数为 verifyToken 的返回结果 */
  "login-success": [result: T];
  /** 登录失败，参数为原生 verifyFailed 返回的数据 */
  "login-error": [data: FusionAuthFailData];
  /**
   * 组件需要展示提示时触发（本组件不依赖任何 UI 库），
   * 由使用方决定渲染方式（如 ElMessage、vant Toast、uni.showToast 等）
   */
  toast: [options: FusionAuthToastOptions];
}>();

const isLoading = ref(false);
const isReady = ref(false);

const loadingText = computed(() =>
  isReady.value ? props.readyText : props.waitingText
);

const disabled = computed(() => !isReady.value || isLoading.value);

// 服务实例只存在于 setup 闭包中，不进响应式数据，避免 _state 的 Proxy 被二次代理
const service = new FusionAuthService<T, FusionAuthState>({
  sceneCode: props.sceneCode,
  tokenExpiresIn: props.tokenExpiresIn,
  fetchToken: props.fetchToken,
  verifyToken: props.verifyToken,
  dialogHeight: props.dialogHeight,
  // 服务状态本身不是响应式的，靠这里同步到 ref，模板才会更新
  onStateChange: (state) => {
    isLoading.value = state.isLoading;
    isReady.value = state.isReady;
  },
  onLoginSuccess: (result) => {
    // 结果不在组件内存储，宿主项目通过事件自行管理
    emit("login-success", result);
  },
  onLoginError: (data) => {
    emit("login-error", data);
  },
  onToast: (options) => {
    emit("toast", options);
  },
});

/** 拉起一键登录，通过作用域插槽交给使用方绑定到任意按钮上 */
function onClick() {
  service.startSceneWorkflow();
}

onBeforeUnmount(() => {
  service.destroy();
});
</script>

<template>
  <!--
    纯状态容器：不含任何样式与第三方组件依赖。
    按钮外观由使用方在默认插槽内自行定义；未传插槽时不渲染任何内容。
  -->
  <slot
    :loading="isLoading"
    :loading-text="loadingText"
    :disabled="disabled"
    :onClick="onClick"
  />
</template>
