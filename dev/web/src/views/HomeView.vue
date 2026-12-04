<template>
  <div class="home-page">
    <!-- 顶部标题栏 -->
    <van-nav-bar class="app-bar" :border="false">
      <template #left>
        <van-icon
          name="wap-nav"
          size="24"
          class="menu-btn"
          @click="openDrawer"
        />
      </template>
      <template #title>
        <span class="app-bar-title">融合认证测试</span>
      </template>
    </van-nav-bar>

    <!-- 左侧抽屉菜单 -->
    <van-popup
      v-model="drawerVisible"
      position="left"
      class="drawer"
      :style="drawerStyle"
    >
      <div class="drawer-header">
        <div class="drawer-avatar">
          <van-icon name="phone-o" size="24" />
        </div>
        <div class="drawer-title">
          <div class="drawer-title-main">融合认证测试</div>
          <div class="drawer-title-sub">Cordova Plugin Demo</div>
        </div>
      </div>

      <div class="drawer-menu">
        <div
          v-for="item in menuItems"
          :key="item.key"
          class="drawer-item"
          :class="{ 'drawer-item--active': item.key === activeMenu }"
          @click="handleMenuClick(item)"
        >
          <van-icon :name="item.icon" size="20" />
          <span class="drawer-item-text">{{ item.label }}</span>
        </div>
      </div>

      <div class="drawer-footer">阿里云融合认证 · v0.0.0</div>
    </van-popup>

    <!-- 切换认证链路模态框 -->
    <AuthChainDialog
      :visible.sync="envDialogVisible"
      :platform="selectedPlatform"
      @confirm="handleEnvConfirm"
    />

    <!-- 内容区 -->
    <div class="home-content">
      <div class="hero">
        <div class="hero-title">本机号码一键登录</div>
        <div class="hero-desc">
          无需输入手机号，通过运营商网关完成本机号码校验
        </div>
      </div>

      <FusionAuthComponent
        :fetch-token="fetchFusionToken"
        :verify-token="verifyToken"
        :token-expires-in="TOKEN_EXPIRES_IN"
        @login-success="handleLoginSuccess"
        @login-error="handleLoginError"
      >
        <!-- 使用默认插槽自定义布局，从作用域插槽拿到状态与点击回调 -->
        <template #default="{ loading, loadingText, disabled, onClick }">
          <van-button
            type="success"
            block
            round
            :loading="loading"
            :loading-text="loadingText"
            :disabled="disabled"
            @click="onClick"
          >
            {{ loadingText }}
          </van-button>
        </template>
      </FusionAuthComponent>
    </div>
  </div>
</template>

<script setup>
import { onBeforeMount, ref } from "vue";
import FusionAuthComponent from "@/components/FusionAuthComponent.vue";
import AuthChainDialog from "@/components/AuthChainDialog.vue";
import Service from "@/components/Service";
import { PlatformUtils } from "@/utils/platform";
import { readTokenCache, writeTokenCache } from "@/utils/fusionTokenCache";
import { Dialog, Toast } from "vant";

const drawerVisible = ref(false);
const drawerStyle = {
  width: "76%",
  maxWidth: "280px",
  height: "100%",
};

const activeMenu = ref("home");
const menuItems = [
  { key: "home", label: "首页", icon: "home-o" },
  { key: "env", label: "测试环境", icon: "setting-o" },
  { key: "refresh", label: "刷新", icon: "replay" },
  { key: "about", label: "关于", icon: "info-o" },
];

const envDialogVisible = ref(false);
const selectedPlatform = ref(PlatformUtils.get());

const openDrawer = () => {
  drawerVisible.value = true;
};

const handleMenuClick = (item) => {
  drawerVisible.value = false;
  if (item.key === "env") {
    envDialogVisible.value = true;
  } else if (item.key === "refresh") {
    window.location.reload();
  } else if (item.key === "about") {
    Dialog.alert({
      title: "关于",
      message: "阿里云融合认证 Cordova 插件测试项目",
    });
  }
};

const handleEnvConfirm = (platform) => {
  selectedPlatform.value = platform;
  Toast(`认证链路已切换为 ${platform}`);
};

// 融合认证 Token 有效期（秒）。必须与后端申请 Token 时提交给阿里云的
// DurationSeconds 保持一致；提前刷新策略在 FusionAuthComponent 内按该值计算
const TOKEN_EXPIRES_IN = 43200;

// 获取融合认证 Token（带本地缓存）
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
      `融合认证 Token 已缓存，有效至 ${new Date(record.expiresAt).toLocaleString()}`
    );

    return token;
  } catch (error) {
    console.error("获取融合认证 Token 失败:", error);
    throw error;
  }
};

const verifyToken = async (token) => {
  try {
    const service = Service.authService;
    const res = await service.verifyToken(token);
    return res.data?.result?.userInfo?.phone;
  } catch (error) {
    console.error("验证融合认证 Token 失败:", error);
    throw error;
  }
};

onBeforeMount(() => {  document.addEventListener(
    "deviceready",
    () => {
      console.log("deviceready");
      // 检测 Cordova 插件是否可用
      if (
        window.cordova &&
        window.cordova.plugins &&
        window.cordova.plugins.FusionAuthPlugin
      ) {
        console.log("Cordova 环境已就绪");
      } else {
        console.log("Cordova 环境未就绪（浏览器模式）");
      }
    },
    false
  );
});

// 处理登录成功
const handleLoginSuccess = (result) => {
  console.log("登录成功:", result);
  Dialog.alert({
    title: "验证成功",
    message: `${result}`,
  });
};

// 处理登录失败
const handleLoginError = (error) => {
  console.error("登录失败:", error);
};
</script>

<style scoped>
.home-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  background-color: #f5f6f7;
}

/* 顶部标题栏 */
.home-page ::v-deep .app-bar {
  flex-shrink: 0;
}

.home-page ::v-deep .app-bar {
  height: 52px;
  background-color: #009688;
}

.home-page ::v-deep .app-bar .van-nav-bar__title {
  color: #ffffff;
  font-size: 18px;
  font-weight: 600;
}

.home-page ::v-deep .app-bar .menu-btn {
  color: #ffffff;
  padding: 4px;
}

/* 抽屉 */
.drawer {
  display: flex;
  flex-direction: column;
  background-color: #ffffff;
}

.drawer-header {
  display: flex;
  align-items: center;
  padding: 28px 20px 24px;
  background-color: #009688;
  color: #ffffff;
}

.drawer-avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  border-radius: 50%;
  background-color: rgba(255, 255, 255, 0.2);
  margin-right: 14px;
}

.drawer-title-main {
  font-size: 16px;
  font-weight: 600;
}

.drawer-title-sub {
  margin-top: 4px;
  font-size: 12px;
  opacity: 0.8;
}

.drawer-menu {
  flex: 1;
  padding: 8px 0;
  overflow-y: auto;
}

.drawer-item {
  display: flex;
  align-items: center;
  padding: 14px 20px;
  color: #333333;
  font-size: 15px;
  cursor: pointer;
}

.drawer-item:active {
  background-color: #f2f3f5;
}

.drawer-item-text {
  margin-left: 16px;
}

.drawer-item--active {
  color: #009688;
  font-weight: 600;
  background-color: rgba(0, 150, 136, 0.08);
}

.drawer-footer {
  padding: 16px 20px;
  font-size: 12px;
  color: #969799;
  border-top: 1px solid #f2f3f5;
}

/* 内容区 */
.home-content {
  flex: 1;
  padding: 20px;
  overflow-y: auto;
}

.hero {
  padding: 24px 20px;
  margin-bottom: 20px;
  background-color: #ffffff;
  border-radius: 12px;
}

.hero-title {
  font-size: 20px;
  font-weight: 600;
  color: #323233;
}

.hero-desc {
  margin-top: 8px;
  font-size: 13px;
  color: #969799;
  line-height: 1.6;
}
</style>
