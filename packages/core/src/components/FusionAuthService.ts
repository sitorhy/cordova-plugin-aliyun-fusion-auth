/**
 * 融合认证服务
 */
import { readTokenCache } from "../utils/fusionTokenCache";

/** 原生桥接回调的通用类型，兼容无参与带参回调 */
type CordovaCallback = (...args: any[]) => void;

/** 原生 startFusionAuth 回调的响应体 */
interface FusionAuthNativeResponse {
  /** 原生行为类型：tokenAuthSuccess / verifySuccess / verifyFailed / templateFinish / authEvent */
  action: string;
  /** 各 action 的附加数据，结构随 action 变化 */
  data?: any;
}

/** FusionAuthPlugin 原生桥接方法（仅声明服务实际调用的部分） */
interface FusionAuthPluginBridge {
  /** 设置一键登录 Dialog 高度（Android） */
  setDialogHeight(
    height: number,
    success?: CordovaCallback,
    error?: CordovaCallback
  ): void;
  /** 拉起融合认证流程 */
  startFusionAuth(
    token: string,
    sceneCode: string,
    success: (response: FusionAuthNativeResponse) => void,
    error: CordovaCallback
  ): void;
  /**
   * 拉起一键登录场景
   * 原生仅下发拉起指令后立即返回，success / error 回调均只携带一个字符串
   * （success 为提示文案，error 为错误信息）
   */
  startSceneWorkflow(
    sceneCode: string,
    success: (message: string) => void,
    error: (message: string) => void
  ): void;
  /** 中止当前场景流程 */
  stopSceneWorkflow(
    sceneCode: string,
    success?: CordovaCallback,
    error?: CordovaCallback
  ): void;
  /** 停止融合认证 */
  stopFusionAuth(success?: CordovaCallback, error?: CordovaCallback): void;
  /** 告知原生是否继续当前场景流程 */
  continueSceneWorkflow(
    sceneCode: string,
    success: boolean,
    successCallback?: CordovaCallback,
    errorCallback?: CordovaCallback
  ): void;
  /** 回传最新 token 以唤醒原生阻塞线程 */
  resolveFusionToken?(
    requestId: string,
    token: string,
    success?: CordovaCallback,
    error?: CordovaCallback
  ): void;
}

/** Cordova 注入的全局对象（仅声明本服务用到的结构） */
interface CordovaEnvironment {
  plugins: {
    FusionAuthPlugin: FusionAuthPluginBridge;
  };
}

declare global {
  // eslint-disable-next-line
  interface Window {
    /** Cordova 运行环境注入，Web 端运行时可能不存在 */
    cordova: CordovaEnvironment;
    /** 原生通过 evaluateJavascript 调用的 token 索取入口，由本服务挂载 */
    __fusionAuthRequestToken?: (requestId: string) => void;
  }
}

export const DEFAULT_SCENE_CODE = "100001";
export const DEFAULT_DIALOG_HEIGHT = 600;
export const TOKEN_EXPIRES_IN_MIN = 900;
export const TOKEN_EXPIRES_IN_MAX = 43200;

/**
 * 获取融合认证 Token 的回调方法
 * @param force 传 true 时跳过缓存，强制重新获取
 */
export type FetchTokenFn = (force?: boolean) => Promise<string>;

/**
 * 验证融合认证换取用户信息回调，返回类型根据业务而定
 * @param token 需要验证的 token
 */
export type VerifyTokenFn<T = any> = (verifyToken: string) => Promise<T>;

/**
 * 登录成功回调
 * @param result verifyToken 的返回结果（如手机号等业务信息）
 */
export type LoginSuccessFn<T = any> = (result: T) => void;

/**
 * 原生 verifyFailed 回调返回的失败数据（字段取自阿里云融合认证回调，可能部分缺失）
 */
export interface FusionAuthFailData {
  /** 失败码，如 "400007" */
  code?: string;
  /** 失败描述 */
  errorMsg?: string;
  /** 运营商返回的失败数据 */
  carrierFailedResultData?: string;
  /** 内部失败码，如 "1600005" */
  innerCode?: string;
  /** 内部描述，如 "手机终端不安全:the phone is proxy..." */
  innerMsg?: string;
  /** 模板 ID（场景码） */
  templatedId?: string;
  /** 节点 ID */
  nodeId?: string;
  /** 节点名称，如 "AlicomFusionNodeNameNumberAuth" */
  nodeName?: string;
}

/**
 * 登录失败回调
 * @param data 原生 verifyFailed 返回的数据，包含 code / errorMsg / innerMsg 等
 */
export type LoginErrorFn = (data: FusionAuthFailData) => void;

/**
 * 提示信息参数，渲染方式由外部决定（如 vant Toast、uni.showToast 等）
 */
export interface FusionAuthToastOptions {
  /** 提示文案 */
  message: string;
  /** 提示标题，部分 UI 库不支持时忽略 */
  title?: string;
  /** 展示时长（毫秒） */
  duration?: number;
  /** 提示类型，部分 UI 库不支持时忽略 */
  type?: "text" | "loading" | "success" | "fail" | "html";
}

/**
 * 提示回调，替代内置的 Toast 调用，未传时降级为 console.warn
 */
export type ToastFn = (options: FusionAuthToastOptions) => void;

/** 对外保留的流程状态，读写请统一走 _state 对象，以便触发 onStateChange */
export interface FusionAuthState extends Record<string, any> {
  /** 是否处于认证流程中（按钮 loading） */
  isLoading: boolean;
  /** Cordova 插件是否初始化完成 */
  isReady: boolean;
}

/**
 * 状态变更回调
 * @param state 最新状态对象
 */
export type StateChangeFn<S extends FusionAuthState = FusionAuthState> = (
  state: S
) => void;

/** FusionAuthService 构造参数，与组件 props 保持同名、同样的默认值与必填约束 */
export interface FusionAuthServiceOptions<
  T = any,
  S extends FusionAuthState = FusionAuthState
> {
  /** 一键登录场景码，默认 "100001" */
  sceneCode?: string;
  /** 融合认证 Token 有效期（秒），必填，取值 900 ~ 43200 */
  tokenExpiresIn: number;
  /** 获取 Token 的方法，必填 */
  fetchToken: FetchTokenFn;
  /** 验证 Token 的方法，必填 */
  verifyToken: VerifyTokenFn<T>;
  /** 一键登录 Dialog 高度（px），默认 600 */
  dialogHeight?: number;
  /** 登录成功回调，参数为 verifyToken 的返回结果 */
  onLoginSuccess?: LoginSuccessFn<T>;
  /** 登录失败回调，参数为原生 verifyFailed 返回的数据 */
  onLoginError?: LoginErrorFn;
  /** 提示回调，未传时降级为 console.warn */
  onToast?: ToastFn;
  /** 状态变更回调，参数为最新状态对象，未传时不触发 */
  onStateChange?: StateChangeFn<S>;
}

const _instances: FusionAuthService<any, any>[] = [];

window.__fusionAuthRequestToken = function (requestId: string) {
  // 一般只有一个实例，如果多个实例需要重载 requestTokenFromNative 或覆盖 __fusionAuthRequestToken 自行判断是否需要接受该格式的 requestId 请求
  for (const instance of _instances) {
    instance.requestTokenFromNative(requestId).then(() => {
      console.log(`native请求 ${requestId} 已响应`);
    });
  }
};

export default class FusionAuthService<
  T = any,
  S extends FusionAuthState = FusionAuthState
> {
  /** 一键登录场景码 */
  readonly sceneCode: string;
  /** 融合认证 Token 有效期（秒） */
  readonly tokenExpiresIn: number;
  /** 获取融合认证获取 Token 的方法 */
  readonly fetchToken: FetchTokenFn;
  /** 验证融合使用 verifyToken 交换用户信息（手机号）的回调方法 */
  readonly verifyToken: VerifyTokenFn<T>;
  /** 一键登录 Dialog 高度（Android） */
  readonly dialogHeight: number;
  /** 登录成功回调，未传时不做任何处理 */
  readonly onLoginSuccess?: LoginSuccessFn<T>;
  /** 登录失败回调，未传时不做任何处理 */
  readonly onLoginError?: LoginErrorFn;
  /** 提示回调，未传时降级为 console.warn */
  readonly onToast: ToastFn;
  /** 状态变更回调，未传时不触发 */
  readonly onStateChange?: StateChangeFn<S>;

  private _tokenFetchInFlight: Promise<string> | null = null;

  /** 流程状态对象（响应式），由 initState 在构造时创建 */
  private _state!: S;

  constructor(options: FusionAuthServiceOptions<T, S>) {
    if (!options) {
      throw new TypeError("FusionAuthService 需要传入配置对象");
    }

    const {
      sceneCode = DEFAULT_SCENE_CODE,
      tokenExpiresIn,
      fetchToken,
      verifyToken,
      dialogHeight = DEFAULT_DIALOG_HEIGHT,
      onLoginSuccess,
      onLoginError,
      onStateChange,
      onToast = (toastOptions) =>
        console.warn("[FusionAuthService]", toastOptions.message),
    } = options;

    if (
      !Number.isFinite(tokenExpiresIn) ||
      tokenExpiresIn < TOKEN_EXPIRES_IN_MIN ||
      tokenExpiresIn > TOKEN_EXPIRES_IN_MAX
    ) {
      throw new RangeError(
        `tokenExpiresIn 必须是 ${TOKEN_EXPIRES_IN_MIN} ~ ${TOKEN_EXPIRES_IN_MAX} 之间的秒数，当前值：${tokenExpiresIn}`
      );
    }
    if (typeof fetchToken !== "function") {
      throw new TypeError("fetchToken 必须是函数");
    }
    if (typeof verifyToken !== "function") {
      throw new TypeError("verifyToken 必须是函数");
    }
    if (onLoginSuccess !== undefined && typeof onLoginSuccess !== "function") {
      throw new TypeError("onLoginSuccess 必须是函数");
    }
    if (onLoginError !== undefined && typeof onLoginError !== "function") {
      throw new TypeError("onLoginError 必须是函数");
    }
    if (onStateChange !== undefined && typeof onStateChange !== "function") {
      throw new TypeError("onStateChange 必须是函数");
    }
    if (typeof onToast !== "function") {
      throw new TypeError("onToast 必须是函数");
    }

    this.sceneCode = sceneCode;
    this.tokenExpiresIn = tokenExpiresIn;
    this.fetchToken = fetchToken;
    this.verifyToken = verifyToken;
    this.dialogHeight = dialogHeight;
    this.onLoginSuccess = onLoginSuccess;
    this.onLoginError = onLoginError;
    this.onStateChange = onStateChange;
    this.onToast = onToast;

    this.initState();

    this.initServiceContext();

    this.initFusionAuth();
  }

  initState() {
    // 默认状态字段；子类扩展 S 时覆盖 createInitialState 返回完整字段
    this._state = this.createState<S>(this.createInitialState());
  }

  /**
   * 创建状态初始值
   * 默认只含内置字段，子类扩展 S 时可覆盖此方法补充并返回完整状态
   */
  createInitialState(): S {
    return { isLoading: false, isReady: false } as unknown as S;
  }

  /**
   * 创建响应式状态对象
   * - 支持 Proxy（Vue3 环境）：直接代理，可拦截新增/删除属性
   * - 不支持 Proxy 时降级为 defineProperty（Vue2 环境）
   * - 两者都不可用说明运行环境过旧，Vue2/Vue3 均无法工作，直接抛异常
   * @param target 状态字段及其默认值，传入的对象会被就地改造为响应式对象
   */
  createState<V extends Record<string, any>>(target: V): V {
    // 首选 Vue3 运行环境：Proxy 可拦截新增/删除属性，能力最完整
    if (typeof Proxy === "function") {
      const handler: ProxyHandler<V> = {
        set: (target, key, value) => {
          (target as any)[key] = value;
          this.notifyStateChange();
          return true;
        },
      };

      return new Proxy(target, handler);
    }

    // 降级 Vue2 运行环境：用 defineProperty 把状态字段改写成访问器
    if (typeof Object.defineProperty === "function") {
      Object.keys(target).forEach((key) => {
        let value = (target as any)[key];
        Object.defineProperty(target, key, {
          enumerable: true,
          configurable: true,
          get: () => value,
          set: (next: any) => {
            value = next;
            this.notifyStateChange();
          },
        });
      });

      return target;
    }

    // Proxy 与 defineProperty 都不可用，Vue2/Vue3 均无法工作，直接抛异常
    throw new Error(
      "当前运行环境既不支持 Proxy 也不支持 Object.defineProperty，无法创建 FusionAuthService 的响应式状态"
    );
  }

  /**
   * 状态变更通知：将最新状态透传给外部回调
   */
  notifyStateChange() {
    this.onStateChange?.(this._state);
  }

  // 绑定到全局上下文
  initServiceContext() {
    _instances.push(this);
  }

  // 释放资源
  destroy() {
    const index = _instances.indexOf(this);
    // indexOf 为 -1 时若直接 splice 会误删末尾的其它实例
    if (index !== -1) {
      _instances.splice(index, 1);
    }
  }

  /**
   * 响应原生 onSDKTokenUpdate 的同步索取：强制向后端取一次最新 token，
   * 再经 resolveFusionToken 回传以唤醒原生阻塞线程。
   * 刷新失败时回传空字符串，让原生立即回退缓存，而不是等满超时。
   */
  async requestTokenFromNative(requestId: string) {
    if (!window.cordova) {
      console.warn("cordova 环境未就绪");
      return;
    }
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
      (error: unknown) => console.warn("回传 Token 给原生失败:", error)
    );
  }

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
  }

  initFusionAuth() {
    // 检查是否在 Cordova 环境中
    if (
      window.cordova &&
      window.cordova.plugins &&
      window.cordova.plugins.FusionAuthPlugin
    ) {
      console.log("Cordova 环境已就绪");
      this._state.isReady = true;
      this.startup();
    } else {
      console.warn("Cordova FusionAuth 插件未检测到");
      document.addEventListener("deviceready", this._onDeviceReady);
    }
  }

  /**
   * deviceready 监听回调
   * 必须是箭头函数：addEventListener 调用时 this 会丢失，
   * 且 removeEventListener 需要同一个引用才能解绑。
   */
  private _onDeviceReady = () => {
    document.removeEventListener("deviceready", this._onDeviceReady);

    this._state.isReady = true;
    this.startup();
  };

  getTokenRefreshThresholdMs() {
    const thresholdMs = Math.floor(this.tokenExpiresIn * 0.68) * 1000;
    return thresholdMs > 15 * 60 * 1000 ? thresholdMs : 0;
  }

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
  }

  // 拉起一键登录
  startSceneWorkflow() {
    if (this._state.isReady && !this._state.isLoading) {
      window.cordova.plugins.FusionAuthPlugin.startSceneWorkflow(
        this.sceneCode,
        (res) => {
          console.log(res);
        },
        (err) => {
          console.error(err);
        }
      );
    } else {
      this.onToast({
        type: "text",
        message: "服务准备中，请稍后",
      });
    }
  }

  async stopAndResetFusionAuth() {
    await new Promise((resolve) => {
      window.cordova.plugins.FusionAuthPlugin.stopSceneWorkflow(
        this.sceneCode,
        resolve,
        resolve
      );
    });

    await new Promise((resolve) => {
      window.cordova.plugins.FusionAuthPlugin.stopFusionAuth(resolve, resolve);
    });

    console.log("清理融合认证环境");
  }

  async startup() {
    if (!this._state.isReady) return;

    console.log("初始化融合认证");

    this._state.isLoading = true;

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
      } catch (e: unknown) {
        this.onToast({
          message: (e as Error).message || JSON.stringify(e),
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
              this._state.isLoading = false;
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

                this.onToast({
                  message: [formattedErrorMsg, formatedInnerMsg]
                    .filter((i) => !!i)
                    .join(":"),
                  type: "text",
                  duration: 5000,
                });
              }

              // 后续重新初始化流程，先突出一下 loading 动画
              this._state.isLoading = true;

              // 未传回调时忽略；可在该回调里清除已有的用户信息等
              this.onLoginError?.(response.data);

              // 失败成功都要重新初始化链接，否则容易触发阿里云 "场景未结束拒绝操作"
              this.stopAndResetFusionAuth().then(() => {
                // 延迟 1.5s 突出 loading 效果
                setTimeout(() => {
                  this.startup();
                }, 1500);
              });
              break;

            case "templateFinish":
              // 用户取消操作、登录成功后都会触发场景结束事件
              this._state.isLoading = true;

              // 整个流程彻底不可逆结束（如用户手动关闭、或发生致命错）
              console.log("SDK 生命周期结束");
              // 动作：恢复前端按钮的 loading 状态等
              this.stopAndResetFusionAuth().then(() => {
                // 延迟 1s 突出 loading 效果
                setTimeout(() => {
                  this.startup();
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
          this.onToast({
            message: error instanceof Error ? error.message : String(error),
            title: "融合认证异常捕获",
          });
        }
      );
    } catch (err) {
      console.error("调用插件异常:", err);
    }
  }

  async sendTokenToBackend(token: string) {
    try {
      // 调用外部提供的 verifyToken 方法验证 token
      const result: T = await this.verifyToken(token);

      console.log("手机号验证结果返回:", result);
      await new Promise((resolve) => {
        window.cordova.plugins.FusionAuthPlugin.continueSceneWorkflow(
          this.sceneCode,
          true,
          resolve,
          resolve
        );
      });

      this.onLoginSuccess?.(result);
    } catch (error: unknown) {
      console.error("验证 Token 失败:", error);
      this.onToast({
        message: (error as Error).message || "验证失败，请重试",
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
  }
}
