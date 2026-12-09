<template>
  <!--
    纯状态容器：不含任何样式与第三方组件依赖（div 仅为满足 Vue2 单根要求，裸 slot 不可作根）。
    按钮外观由使用方在默认插槽内自行定义；未传插槽时该 div 为空。
  -->
  <div>
    <slot
      :loading="isLoading"
      :loading-text="buttonText"
      :disabled="!isReady || isLoading"
      :onClick="handleOneClickLogin"
    ></slot>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import {
  FusionAuthService,
  DEFAULT_DIALOG_HEIGHT,
  DEFAULT_SCENE_CODE,
  type FetchTokenFn,
  type FusionAuthState,
  type VerifyTokenFn,
} from "@sitorhy/fusion-auth-core";

/** verifyToken 的默认返回结构；使用方返回其它结构时替换该泛型即可 */
export interface FusionAuthResult {
  phone: string;
}

declare module "vue/types/vue" {
  // 扩展组件实例类型，让 this._fusionAuthService 有类型提示。
  // 类型参数必须与原声明完全一致，否则报 TS2428。
  interface Vue<
    Data = Record<string, any>,
    Props = Record<string, any>,
    Instance = never,
    Options = never,
    Emit = (event: string, ...args: any[]) => Vue
  > {
    /** 融合认证服务实例；不放进 data，避免被 Vue observe 注入 getter/setter */
    _fusionAuthService: FusionAuthService<FusionAuthResult, FusionAuthState>;
  }
}

export default defineComponent({
  name: "FusionAuthComponent",
  props: {
    /** 一键登录场景码 */
    sceneCode: {
      type: String,
      default: DEFAULT_SCENE_CODE,
    },
    /**
     * 融合认证 Token 有效期（秒）。
     * 必须与后端申请 Token 时提交给阿里云的 DurationSeconds 一致，
     * 组件据此在 startup 时判断是否需要提前强制刷新。
     * 阿里云允许的范围为 900 ~ 43200 秒。
     */
    tokenExpiresIn: {
      type: Number,
      required: true,
      validator: (value: number) =>
        Number.isFinite(value) && value >= 900 && value <= 43200,
    },
    /**
     * 获取融合认证 Token 的方法
     * @param force 传 true 时跳过缓存，强制向后端重新获取 Token
     */
    fetchToken: {
      type: Function as PropType<FetchTokenFn>,
      required: true,
    },
    /**
     * 验证融合认证 Token 的方法
     * @param token 需要验证的 token
     */
    verifyToken: {
      type: Function as PropType<VerifyTokenFn<FusionAuthResult>>,
      required: true,
    },
    /** 一键登录 Dialog 高度（px） */
    dialogHeight: {
      type: Number,
      default: DEFAULT_DIALOG_HEIGHT,
    },
    /** 服务就绪后的按钮文案 */
    readyText: {
      type: String,
      default: "本机号码一键登录",
    },
    /** 服务就绪前的按钮文案 */
    waitingText: {
      type: String,
      default: "服务准备中...",
    },
  },
  emits: ["login-success", "login-error", "toast"],
  data() {
    return {
      isLoading: false,
      isReady: false,
    };
  },
  computed: {
    buttonText(): string {
      return this.isReady ? this.readyText : this.waitingText;
    },
  },
  created() {
    // 服务实例只挂在组件实例上、不进 data：
    // Vue 2 只 observe data，因此不会给服务的字段注入 getter/setter，
    // _state 的 Proxy 也不会被二次代理。
    this._fusionAuthService = new FusionAuthService<FusionAuthResult>({
      sceneCode: this.sceneCode,
      tokenExpiresIn: this.tokenExpiresIn,
      fetchToken: this.fetchToken,
      verifyToken: this.verifyToken,
      dialogHeight: this.dialogHeight,
      // 服务状态本身不是响应式的，靠这里同步到 data，模板才会更新
      onStateChange: (state) => {
        this.isLoading = state.isLoading;
        this.isReady = state.isReady;
      },
      onLoginSuccess: (result) => {
        // 结果不在组件内存储，宿主项目通过事件自行管理
        this.$emit("login-success", result);
      },
      onLoginError: (data) => {
        this.$emit("login-error", data);
      },
      // 本组件不依赖任何 UI 库，提示经 toast 事件透出，由使用方渲染
      onToast: (options) => {
        this.$emit("toast", options);
      },
    });
  },
  destroyed() {
    this._fusionAuthService.destroy();
  },
  methods: {
    // 拉起一键登录，通过作用域插槽交给使用方绑定到任意按钮上
    handleOneClickLogin() {
      this._fusionAuthService.startSceneWorkflow();
    },
  },
});
</script>
