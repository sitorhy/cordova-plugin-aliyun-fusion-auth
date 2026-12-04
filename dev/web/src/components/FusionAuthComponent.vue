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

<script>
import { Toast } from "vant";
import { readTokenCache } from "@/utils/fusionTokenCache";

export default {
  name: "FusionAuthComponent",
  props: {
    sceneCode: {
      // 一键登录场景码
      type: String,
      default: "100001",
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
      validator: (value) =>
        Number.isFinite(value) && value >= 900 && value <= 43200,
    },
    /**
     * 获取融合认证 Token 的方法
     * @param {boolean} [force] 传 true 时跳过缓存，强制向后端重新获取 Token
     * @returns {Promise<string>} 返回 token 字符串
     * @example
     * :fetch-token="async () => {
     *   const res = await axios.get('/api/fusion/token');
     *   return res.data.token;
     * }"
     */
    fetchToken: {
      type: Function,
      required: true,
    },
    /**
     * 验证融合认证 Token 的方法
     * @param {string} token - 需要验证的 token
     * @returns {Promise<{phone: string}>} 返回包含手机号等信息的对象
     * @example
     * :verify-token="async (token) => {
     *   const res = await axios.post('/api/fusion/verify', { token });
     *   return res.data;
     * }"
     */
    verifyToken: {
      type: Function,
      required: true,
    },
    dialogHeight: {
      type: Number,
      default: 600,
    },
  },
  data() {
    return {
      userInfo: "",
      isLoading: false,
      // Cordova 插件是否初始化完成，只在 initFusionAuth / _onDeviceReady 中置 true，
      // 认证流程的反复重建不会改变它
      isReady: false,
    };
  },
  computed: {
    hasDefaultSlot() {
      // Vue 2.7 中作用域插槽统一通过 $scopedSlots 暴露
      return (
        !!(this.$scopedSlots && this.$scopedSlots.default) ||
        !!(this.$slots && this.$slots.default)
      );
    },
    buttonText() {
      if (!this.isReady) {
        return "服务准备中...";
      }
      return "本机号码一键登录";
    },
  },
  destroyed() {
    if (
      window.cordova &&
      window.cordova.plugins &&
      window.cordova.plugins.FusionAuthPlugin
    ) {
      this.stopAndResetFusionAuth(() => {
        console.log("组件销毁");
      });
    }
    // 移除供原生调用的全局函数，避免指向已销毁的组件实例
    if (window.__fusionAuthRequestToken === this._nativeTokenRequestHandler) {
      delete window.__fusionAuthRequestToken;
    }
    document.addEventListener("deviceready", this._onDeviceReady);
  },
  beforeMount() {
    // 原生 onSDKTokenUpdate 同步等待时，通过该全局函数向 Web 索取最新 token。
    // 挂在 window 上供 Android evaluateJavascript 直接调用。
    this._nativeTokenRequestHandler = (requestId) => {
      return this.requestTokenFromNative(requestId);
    };
    window.__fusionAuthRequestToken = this._nativeTokenRequestHandler;
    this.initFusionAuth();
  },
  methods: {
    initFusionAuth() {
      // 检查是否在 Cordova 环境中
      if (
        window.cordova &&
        window.cordova.plugins &&
        window.cordova.plugins.FusionAuthPlugin
      ) {
        this.isReady = true;
        this.startup();
      } else {
        console.warn("Cordova FusionAuth 插件未检测到");
        this.userInfo = "";
        document.addEventListener("deviceready", this._onDeviceReady);
      }
    },

    _onDeviceReady() {
      this.isReady = true;
      this.startup();
    },

    async stopAndResetFusionAuth() {
      await new Promise((resolve) => {
        window.cordova.plugins.FusionAuthPlugin.stopSceneWorkflow(
          this.sceneCode,
          resolve,
          resolve
        );
      });

      await new Promise((resolve) => {
        window.cordova.plugins.FusionAuthPlugin.stopFusionAuth(
          resolve,
          resolve
        );
      });

      console.log("清理融合认证环境");
    },

    /**
     * 提前刷新的时间阈值（毫秒）：0.68 倍有效期，向下取整。
     * 若 0.68 倍有效期不足 15 分钟则返回 0，表示不做提前刷新，
     * 等 Token 真正过期后由普通 fetch 自然走网络，
     * 避免短有效期 Token 刚取到就临近作废。
     */
    getTokenRefreshThresholdMs() {
      const thresholdMs = Math.floor(this.tokenExpiresIn * 0.68) * 1000;
      return thresholdMs > 15 * 60 * 1000 ? thresholdMs : 0;
    },

    /**
     * startup 前判断是否需要强制刷新 Token。
     * 依赖缓存里的 issuedAt（签发时间）计算真实年龄，页面刷新后依然有效；
     * 无缓存或已过期时返回 false——普通 fetch 读不到缓存，本来就会请求网络。
     */
    shouldForceRefresh() {
      const thresholdMs = this.getTokenRefreshThresholdMs();
      if (!thresholdMs) {
        return false;
      }
      const cached = readTokenCache();
      if (!cached) {
        return false;
      }
      // 旧格式缓存没有 issuedAt，无法判断年龄，按需要刷新处理
      if (!cached.issuedAt) {
        return true;
      }
      return Date.now() - cached.issuedAt >= thresholdMs;
    },

    /**
     * 响应原生 onSDKTokenUpdate 的同步索取：强制向后端取一次最新 token，
     * 再经 resolveFusionToken 回传以唤醒原生阻塞线程。
     * 刷新失败时回传空字符串，让原生立即回退缓存，而不是等满超时。
     */
    async requestTokenFromNative(requestId) {
      const plugin = window.cordova?.plugins?.FusionAuthPlugin;
      if (!plugin || !plugin.resolveFusionToken) {
        console.warn(
          "当前插件不支持 resolveFusionToken，无法响应原生 token 刷新请求"
        );
        return;
      }
      let token = "";
      try {
        token = await this.fetchTokenForNative();
      } catch (error) {
        console.warn("响应原生 token 刷新请求失败:", error);
      }
      plugin.resolveFusionToken(
        requestId,
        token,
        () => console.log("已回传最新 Token 给原生:", requestId),
        (error) => console.warn("回传 Token 给原生失败:", error)
      );
    },

    /**
     * 强制刷新 token，并合并并发请求：
     * 原生可能连续多次索取，共享同一个在途请求避免重复打后端。
     */
    fetchTokenForNative() {
      if (!this._tokenFetchInFlight) {
        this._tokenFetchInFlight = this.fetchToken(true).then(
          (token) => {
            this._tokenFetchInFlight = null;
            return token;
          },
          (error) => {
            this._tokenFetchInFlight = null;
            throw error;
          }
        );
      }
      return this._tokenFetchInFlight;
    },

    async startup() {
      if (!this.isReady) return;

      console.log("初始化融合认证");

      this.isLoading = true;

      try {
        // 提前刷新：startup 会在挂载以及每次认证成功/失败后各执行一次，
        // 这里检查缓存 Token 的年龄，超过阈值就强制取新，
        // 保证下一次拉起的认证流程拿到的是较新的 Token
        const forceRefresh = this.shouldForceRefresh();
        if (forceRefresh) {
          console.log("融合认证 Token 已临近过期，强制刷新");
        }

        // 调用外部提供的 fetchToken 方法获取 token
        let token = "";
        try {
          token = await this.fetchToken(forceRefresh);
        } catch (e) {
          Toast({
            message: e.message || JSON.stringify(e),
            duration: 3000,
          });
          return;
        }

        console.log("token = " + token);

        await new Promise((resolve) => {
          window.cordova.plugins.FusionAuthPlugin.setDialogHeight(
            this.dialogHeight,
            resolve,
            resolve
          );
        });

        // 调用 Cordova 插件获取手机号
        window.cordova.plugins.FusionAuthPlugin.startFusionAuth(
          token,
          this.sceneCode,
          (response) => {
            console.log(response);
            console.log({ message: JSON.stringify(response), title: "提示" });

            // 💡 核心：根据原生层发过来的 action 类型走不同的分支
            switch (response.action) {
              case "tokenAuthSuccess":
                // 允许拉起
                this.isLoading = false;
                this.userInfo = "";
                break;
              case "verifySuccess": {
                // 用户最终一键登录或验证成功！
                const finalToken = response.data.token;
                console.log("拿到统一认证 Token！", finalToken);
                // 动作：提交给自家后端换明文手机号
                this.sendTokenToBackend(finalToken);
                break;
              }
              case "verifyFailed":
                // response.data 参考格式
                /*{
                      "code": "400007",
                      "errorMsg": "获取token失败",
                      "carrierFailedResultData": "",
                      "innerCode": "1600005",
                      "innerMsg": "手机终端不安全:the phone is proxy, please do not proxy!",
                      "templatedId": "100001",
                      "nodeId": "300000100001004",
                      "nodeName": "AlicomFusionNodeNameNumberAuth"
                  }*/
                console.warn("当前验证节点失败:", response.data);

                // 此处继续回流转到手机验证码登录，手机验证码界面需要重写原生界面代码
                // window.cordova.plugins.FusionAuthPlugin.continueSceneWorkflow(this.sceneCode, false);

                if (response.data) {
                  // innerMsg 来自中国移动回调
                  const { innerMsg, errorMsg } = response.data;

                  let formattedErrorMsg = errorMsg;
                  let formatedInnerMsg = innerMsg;
                  if (
                    formatedInnerMsg &&
                    formatedInnerMsg.indexOf("please do not proxy")
                  ) {
                    // 优化文本
                    formattedErrorMsg = "";
                    formatedInnerMsg = "请关闭网络代理或使用移动数据网络";
                  }

                  Toast({
                    message: [formattedErrorMsg, formatedInnerMsg]
                      .filter((i) => !!i)
                      .join(":"),
                    type: "text",
                    duration: 5000,
                  });
                }

                // 直接退出
                this.isLoading = true;

                this.$emit("login-error", response.data);

                this.stopAndResetFusionAuth().then(() => {
                  // 延迟 1.5s 突出 loading 效果
                  setTimeout(() => {
                    this.startup();
                  }, 1500);
                });
                break;

              case "templateFinish":
                this.isLoading = true;

                // 整个流程彻底不可逆结束（如用户手动关闭、或发生致命错）
                console.log("SDK 生命周期结束");
                // 动作：恢复前端按钮的 loading 状态等

                this.stopAndResetFusionAuth().then(() => {
                  // 延迟 1s 突出 loading 效果
                  setTimeout(() => {
                    this.startup()
                      .then(() => {
                        if (this.userInfo) {
                          this.$emit("login-success", this.userInfo);
                        }
                      })
                      .finally();
                  }, 1000);
                });

                break;

              case "authEvent":
                console.log("当前节点事件:", response.data);
                break;
            }
          },
          (error) => {
            console.error("Cordova 桥接致命异常:", error);
            Toast({ message: error, title: "融合认证异常捕获" });
          }
        );
      } catch (err) {
        console.error("调用插件异常:", err);
        this.userInfo = "";
      }
    },

    // 换取电话号码 / 用户信息
    async sendTokenToBackend(token) {
      try {
        // 调用外部提供的 verifyToken 方法验证 token
        const result = await this.verifyToken(token);

        // 提取手机号信息（支持多种数据结构）
        this.userInfo = result?.userInfo?.phone || result?.phone || result;

        console.log("手机号验证成功:", this.userInfo);
        await new Promise((resolve) => {
          window.cordova.plugins.FusionAuthPlugin.continueSceneWorkflow(
            this.sceneCode,
            true,
            resolve,
            resolve
          );
        });
      } catch (error) {
        console.error("验证 Token 失败:", error);
        Toast({
          message: error.message || "验证失败，请重试",
          title: "融合认证",
        });
        await new Promise((resolve) => {
          window.cordova.plugins.FusionAuthPlugin.continueSceneWorkflow(
            this.sceneCode,
            false,
            resolve,
            resolve
          );
        });
      }
    },

    // 拉起一键登录
    handleOneClickLogin() {
      if (this.isReady && !this.isLoading) {
        if (window.cordova.plugins.FusionAuthPlugin) {
          new Promise((resolve) => {
            window.cordova.plugins.FusionAuthPlugin.checkProxyStatus(
              resolve,
              resolve
            );
          }).then((result) => {
            console.log("代理检查", result);

            window.cordova.plugins.FusionAuthPlugin.startSceneWorkflow(
              this.sceneCode,
              (res) => {
                console.log(res);
              },
              (err) => {
                console.error(err);
              }
            );
          });
        }
      } else {
        Toast({
          type: "text",
          message: "服务准备中，请稍后",
        });
      }
    },
  },
};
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
