/** 原生桥接回调的通用类型，兼容无参与带参回调 */
declare type CordovaCallback = (...args: any[]) => void;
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
    setDialogHeight(height: number, success?: CordovaCallback, error?: CordovaCallback): void;
    /** 拉起融合认证流程 */
    startFusionAuth(token: string, sceneCode: string, success: (response: FusionAuthNativeResponse) => void, error: CordovaCallback): void;
    /**
     * 拉起一键登录场景
     * 原生仅下发拉起指令后立即返回，success / error 回调均只携带一个字符串
     * （success 为提示文案，error 为错误信息）
     */
    startSceneWorkflow(sceneCode: string, success: (message: string) => void, error: (message: string) => void): void;
    /** 中止当前场景流程 */
    stopSceneWorkflow(sceneCode: string, success?: CordovaCallback, error?: CordovaCallback): void;
    /** 停止融合认证 */
    stopFusionAuth(success?: CordovaCallback, error?: CordovaCallback): void;
    /** 告知原生是否继续当前场景流程 */
    continueSceneWorkflow(sceneCode: string, success: boolean, successCallback?: CordovaCallback, errorCallback?: CordovaCallback): void;
    /** 回传最新 token 以唤醒原生阻塞线程 */
    resolveFusionToken?(requestId: string, token: string, success?: CordovaCallback, error?: CordovaCallback): void;
}
/** Cordova 注入的全局对象（仅声明本服务用到的结构） */
interface CordovaEnvironment {
    plugins: {
        FusionAuthPlugin: FusionAuthPluginBridge;
    };
}
declare global {
    interface Window {
        /** Cordova 运行环境注入，Web 端运行时可能不存在 */
        cordova: CordovaEnvironment;
        /** 原生通过 evaluateJavascript 调用的 token 索取入口，由本服务挂载 */
        __fusionAuthRequestToken?: (requestId: string) => void;
    }
}
export declare const DEFAULT_SCENE_CODE = "100001";
export declare const DEFAULT_DIALOG_HEIGHT = 600;
export declare const TOKEN_EXPIRES_IN_MIN = 900;
export declare const TOKEN_EXPIRES_IN_MAX = 43200;
/**
 * 获取融合认证 Token 的回调方法
 * @param force 传 true 时跳过缓存，强制重新获取
 */
export declare type FetchTokenFn = (force?: boolean) => Promise<string>;
/**
 * 验证融合认证换取用户信息回调，返回类型根据业务而定
 * @param token 需要验证的 token
 */
export declare type VerifyTokenFn<T = any> = (verifyToken: string) => Promise<T>;
/**
 * 登录成功回调
 * @param result verifyToken 的返回结果（如手机号等业务信息）
 */
export declare type LoginSuccessFn<T = any> = (result: T) => void;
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
export declare type LoginErrorFn = (data: FusionAuthFailData) => void;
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
export declare type ToastFn = (options: FusionAuthToastOptions) => void;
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
export declare type StateChangeFn<S extends FusionAuthState = FusionAuthState> = (state: S) => void;
/** FusionAuthService 构造参数，与组件 props 保持同名、同样的默认值与必填约束 */
export interface FusionAuthServiceOptions<T = any, S extends FusionAuthState = FusionAuthState> {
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
export default class FusionAuthService<T = any, S extends FusionAuthState = FusionAuthState> {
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
    private _tokenFetchInFlight;
    /** 流程状态对象（响应式），由 initState 在构造时创建 */
    private _state;
    constructor(options: FusionAuthServiceOptions<T, S>);
    initState(): void;
    /**
     * 创建状态初始值
     * 默认只含内置字段，子类扩展 S 时可覆盖此方法补充并返回完整状态
     */
    createInitialState(): S;
    /**
     * 创建响应式状态对象
     * - 支持 Proxy（Vue3 环境）：直接代理，可拦截新增/删除属性
     * - 不支持 Proxy 时降级为 defineProperty（Vue2 环境）
     * - 两者都不可用说明运行环境过旧，Vue2/Vue3 均无法工作，直接抛异常
     * @param target 状态字段及其默认值，传入的对象会被就地改造为响应式对象
     */
    createState<V extends Record<string, any>>(target: V): V;
    /**
     * 状态变更通知：将最新状态透传给外部回调
     */
    notifyStateChange(): void;
    initServiceContext(): void;
    destroy(): void;
    /**
     * 响应原生 onSDKTokenUpdate 的同步索取：强制向后端取一次最新 token，
     * 再经 resolveFusionToken 回传以唤醒原生阻塞线程。
     * 刷新失败时回传空字符串，让原生立即回退缓存，而不是等满超时。
     */
    requestTokenFromNative(requestId: string): Promise<void>;
    /**
     * 强制刷新 token，并合并并发请求：
     * 原生可能连续多次索取，共享同一个在途请求避免重复打后端。
     */
    fetchTokenForNative(): Promise<string>;
    initFusionAuth(): void;
    /**
     * deviceready 监听回调
     * 必须是箭头函数：addEventListener 调用时 this 会丢失，
     * 且 removeEventListener 需要同一个引用才能解绑。
     */
    private _onDeviceReady;
    getTokenRefreshThresholdMs(): number;
    shouldForceRefresh(): boolean;
    startSceneWorkflow(): void;
    stopAndResetFusionAuth(): Promise<void>;
    startup(): Promise<void>;
    sendTokenToBackend(token: string): Promise<void>;
}
export {};
