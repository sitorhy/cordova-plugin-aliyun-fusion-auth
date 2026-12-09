<template>
  <div>
    <!-- 使用了默认插槽：把状态与点击回调通过作用域插槽暴露给外围组件 -->
    <slot
      v-if="hasDefaultSlot"
      :loading="isLoading"
      :loading-text="buttonText"
      :disabled="!isReady || isLoading"
      :on-click="handleOneClickLogin"
    ></slot>
    <!-- 未使用默认插槽：保持原有布局 -->
    <div class="fusion-auth-container" v-else>
      <van-button
        type="primary"
        class="login-button"
        @click="handleOneClickLogin"
        :loading="isLoading"
        :loading-text="buttonText"
        :disabled="!isReady || isLoading"
      >
        {{ buttonText }}
      </van-button>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { Toast } from "vant";
import FusionAuthService, {
  DEFAULT_DIALOG_HEIGHT,
  DEFAULT_SCENE_CODE,
  type FetchTokenFn,
  type FusionAuthState,
  type VerifyTokenFn,
} from "@/components/FusionAuthService";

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
    sceneCode: {
      // 一键登录场景码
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
     * @example
     * :fetch-token="async () => {
     *   const res = await axios.get('/api/fusion/token');
     *   return res.data.token;
     * }"
     */
    fetchToken: {
      type: Function as PropType<FetchTokenFn>,
      required: true,
    },
    /**
     * 验证融合认证 Token 的方法
     * @param token 需要验证的 token
     * @example
     * :verify-token="async (token) => {
     *   const res = await axios.post('/api/fusion/verify', { token });
     *   return res.data;
     * }"
     */
    verifyToken: {
      type: Function as PropType<VerifyTokenFn<FusionAuthResult>>,
      required: true,
    },
    dialogHeight: {
      type: Number,
      default: DEFAULT_DIALOG_HEIGHT,
    },
  },
  data() {
    return {
      userInfo: null as FusionAuthResult | null,
      isLoading: false,
      isReady: false,
    };
  },
  computed: {
    hasDefaultSlot(): boolean {
      // Vue 2.7 中作用域插槽统一通过 $scopedSlots 暴露
      return (
        !!(this.$scopedSlots && this.$scopedSlots.default) ||
        !!(this.$slots && this.$slots.default)
      );
    },
    buttonText(): string {
      if (!this.isReady) {
        return "服务准备中...";
      }
      return "本机号码一键登录";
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
        this.userInfo = result;
        this.$emit("login-success", result);
      },
      onLoginError: (data) => {
        this.$emit("login-error", data);
      },
      // 服务给的是 { message, title?, duration?, type? }；
      // vant 的 Toast 没有 title，合并进文案，避免提示丢失
      onToast: ({ title, message, ...rest }) => {
        Toast({ ...rest, message: title ? `${title}：${message}` : message });
      },
    });
  },
  destroyed() {
    this._fusionAuthService.destroy();
  },
  methods: {
    // 拉起一键登录
    handleOneClickLogin() {
      this._fusionAuthService.startSceneWorkflow();
    },
  },
});
</script>

<style scoped>
.fusion-auth-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 40px 20px;
  background-color: #ffffff;
  border-radius: 12px;
  max-width: 400px;
  margin: 0 auto;
}

.login-button {
  width: 100%;
  padding: 14px 20px;
  font-size: 16px;
  font-weight: 500;
  color: #ffffff;
  background-color: #4152ff;
  border: none;
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.3s ease;
}

.login-button:hover:not(:disabled) {
  background-color: #2b4ae5;
  transform: translateY(-2px);
}

.login-button:active:not(:disabled) {
  transform: translateY(0);
}

.login-button:disabled {
  background-color: #cccccc;
  cursor: not-allowed;
  opacity: 0.6;
}
</style>
