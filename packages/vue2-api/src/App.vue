<template>
  <div class="demo-page">
    <div v-if="toastText" class="demo-toast">{{ toastText }}</div>

    <div class="demo-env">
      <label
        v-for="platform in platforms"
        :key="platform"
        class="demo-env__option"
      >
        <input
          type="radio"
          name="platform"
          :value="platform"
          :checked="selectedPlatform === platform"
          @change="handlePlatformChange(platform)"
        />
        {{ platform }}
      </label>
    </div>

    <FusionAuthComponent
      :key="selectedPlatform"
      :token-expires-in="TOKEN_EXPIRES_IN"
      :fetch-token="fetchFusionToken"
      :verify-token="verifyToken"
      @login-success="handleLoginSuccess"
      @login-error="handleLoginError"
      @toast="handleToast"
    >
      <!-- 使用默认插槽自定义布局，从作用域插槽拿到状态与点击回调 -->
      <template #default="{ loading, loadingText, disabled, onClick }">
        <button class="demo-login-btn" :disabled="disabled" @click="onClick">
          <span v-if="loading" class="demo-spinner"></span>
          {{ loadingText }}
        </button>
      </template>
    </FusionAuthComponent>

    <p v-if="loginResult" class="demo-result">登录成功：{{ loginResult }}</p>
    <p v-else-if="lastError" class="demo-result demo-result--error">
      登录失败：{{ lastError.errorMsg || lastError.code }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import FusionAuthComponent from "./components/FusionAuthComponent.vue";
import Service from "./components/Service";
import {
  PlatformUtils,
  readTokenCache,
  writeTokenCache,
  type FusionAuthFailData,
  type FusionAuthToastOptions,
} from "@sitorhy/fusion-auth-core";

// 融合认证 Token 有效期（秒）。必须与后端申请 Token 时提交给阿里云的
// DurationSeconds 保持一致；提前刷新策略在组件内按该值计算
const TOKEN_EXPIRES_IN = 43200;

const platforms = ["android", "ios"];
const selectedPlatform = ref(PlatformUtils.get());
const loginResult = ref<string | null>(null);
const lastError = ref<FusionAuthFailData | null>(null);
const toastText = ref("");
let toastTimer: ReturnType<typeof setTimeout> | undefined;

// 组件不依赖任何 UI 库，提示在这里用自行渲染的横幅展示
const handleToast = ({ title, message }: FusionAuthToastOptions) => {
  toastText.value = title ? `${title}：${message}` : message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastText.value = ""), 3000);
};

// 环境切换：X-Platform 请求头与 sessionId 均按平台取，切换后自动换新会话；
// :key 令组件销毁重建，以新平台链路重新初始化
const handlePlatformChange = (platform: string) => {
  selectedPlatform.value = platform;
  PlatformUtils.set(platform);
  handleToast({ message: `认证链路已切换为 ${platform}` });
};

// 获取融合认证 Token（带本地缓存），与开发项目 HomeView 保持一致
// force 为 true 时跳过缓存强制向后端取新 Token，由组件在临近过期时传入
const fetchFusionToken = async (force = false) => {
  if (!force) {
    const cached = readTokenCache();
    if (cached) {
      console.log("使用缓存的融合认证 Token");
      return cached.token;
    }
  }

  try {
    const service = Service.authService;
    const res = await service.getFusionAuthToken();
    const token = res.data.token;

    const record = writeTokenCache(token, TOKEN_EXPIRES_IN);
    console.log(
      `融合认证 Token 已缓存，有效至 ${new Date(
        record.expiresAt
      ).toLocaleString()}`
    );

    return token;
  } catch (error) {
    console.error("获取融合认证 Token 失败:", error);
    throw error;
  }
};

const verifyToken = async (token: string) => {
  try {
    const service = Service.authService;
    // api 中 Expect 声明的是 { token }，真实响应为 mock 用户信息结构
    const res = (await service.verifyToken(token)) as any;
    console.log("完整的mock用户信息", res);
    return res.data?.result?.userInfo?.phone;
  } catch (error) {
    console.error("验证融合认证 Token 失败:", error);
    throw error;
  }
};

const handleLoginSuccess = (result: string) => {
  console.log("登录成功:", result);
  loginResult.value = result;
};

const handleLoginError = (error: FusionAuthFailData) => {
  console.error("登录失败:", error);
  lastError.value = error;
};
</script>

<style scoped>
.demo-page {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  padding: 48px 20px;
}

.demo-env {
  display: flex;
  gap: 24px;
  font-size: 14px;
}

.demo-env__option {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}

.demo-login-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  max-width: 320px;
  padding: 14px 20px;
  font-size: 16px;
  color: #ffffff;
  background-color: #4152ff;
  border: none;
  border-radius: 8px;
  cursor: pointer;
}

.demo-login-btn:disabled {
  background-color: #cccccc;
  cursor: not-allowed;
  opacity: 0.6;
}

.demo-spinner {
  width: 14px;
  height: 14px;
  border: 2px solid rgba(255, 255, 255, 0.4);
  border-top-color: #ffffff;
  border-radius: 50%;
  animation: demo-spin 0.8s linear infinite;
}

@keyframes demo-spin {
  to {
    transform: rotate(360deg);
  }
}

.demo-toast {
  position: fixed;
  top: 24px;
  left: 50%;
  transform: translateX(-50%);
  padding: 10px 16px;
  font-size: 14px;
  color: #ffffff;
  background-color: rgba(0, 0, 0, 0.75);
  border-radius: 6px;
}

.demo-result {
  font-size: 14px;
  color: #333333;
}

.demo-result--error {
  color: #d93025;
}
</style>
