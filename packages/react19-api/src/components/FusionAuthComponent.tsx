import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  FusionAuthService,
  DEFAULT_DIALOG_HEIGHT,
  DEFAULT_SCENE_CODE,
  type FetchTokenFn,
  type FusionAuthFailData,
  type FusionAuthState,
  type FusionAuthToastOptions,
  type VerifyTokenFn,
} from "@sitorhy/fusion-auth-core";

/** verifyToken 的默认返回结构；使用方返回其它结构时通过泛型 T 收窄即可 */
export interface FusionAuthResult {
  phone: string;
}

/** 传给 children 渲染函数的状态与回调，对应 Vue3 版的作用域插槽 */
export interface FusionAuthRenderProps<T = FusionAuthResult> {
  /** 是否处于认证流程中 */
  loading: boolean;
  /** 按钮文案（就绪前后不同） */
  loadingText: string;
  /** 未就绪或流程中时为 true */
  disabled: boolean;
  /** 拉起一键登录，绑定到任意按钮的 onClick 上 */
  onClick: () => void;
  /** 登录成功后的 verifyToken 返回结果，未登录时为 null */
  userInfo: T | null;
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
   */
  fetchToken: FetchTokenFn;
  /**
   * 验证融合认证 Token 的方法，返回值作为登录成功结果（泛型 T）
   */
  verifyToken: VerifyTokenFn<T>;
  /** 一键登录 Dialog 高度（px） */
  dialogHeight?: number;
  /** 登录成功回调，参数为 verifyToken 的返回结果 */
  onLoginSuccess?: (result: T) => void;
  /** 登录失败回调，参数为原生 verifyFailed 返回的数据 */
  onLoginError?: (data: FusionAuthFailData) => void;
  /**
   * 组件需要展示提示时触发（本组件不依赖任何 UI 库），
   * 由使用方决定渲染方式
   */
  onToast?: (options: FusionAuthToastOptions) => void;
  /** 渲染函数：拿到状态自行绘制按钮等 UI；本组件不含任何样式 */
  children: (state: FusionAuthRenderProps<T>) => ReactNode;
}

/**
 * 融合认证 React 组件：纯状态容器。
 * 服务实例在 effect 中创建、卸载时销毁（兼容 StrictMode 的双挂载），
 * 生命周期内 props 的最新值通过 propsRef 透传，不会被闭包固化。
 */
export default function FusionAuthComponent<T = FusionAuthResult>(
  props: FusionAuthComponentProps<T>,
) {
  const [isLoading, setIsLoading] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [userInfo, setUserInfo] = useState<T | null>(null);

  // 服务回调、构造参数都从 ref 读最新 props，
  // 使用方每次渲染传新函数（行内箭头函数）也不会拿到过期闭包
  const propsRef = useRef(props);
  useEffect(() => {
    propsRef.current = props;
  });

  // 服务实例放 state 而非 ref：onClick 在渲染期传给 children，
  // react-hooks/refs 规则不允许渲染期可达的函数读 ref
  const [service, setService] = useState<FusionAuthService<T, FusionAuthState> | null>(null);

  useEffect(() => {
    const {
      sceneCode = DEFAULT_SCENE_CODE,
      tokenExpiresIn,
      dialogHeight = DEFAULT_DIALOG_HEIGHT,
    } = propsRef.current;

    const service = new FusionAuthService<T, FusionAuthState>({
      sceneCode,
      tokenExpiresIn,
      // 服务只在构造时记一次函数，这里包一层保证调用时取到最新 props
      fetchToken: (force) => propsRef.current.fetchToken(force),
      verifyToken: (token) => propsRef.current.verifyToken(token),
      dialogHeight,
      // 服务状态本身不是响应式的，靠这里同步到 state，组件才会重渲染
      onStateChange: (state) => {
        setIsLoading(state.isLoading);
        setIsReady(state.isReady);
      },
      onLoginSuccess: (result) => {
        setUserInfo(result);
        propsRef.current.onLoginSuccess?.(result);
      },
      onLoginError: (data) => {
        propsRef.current.onLoginError?.(data);
      },
      onToast: (options) => {
        propsRef.current.onToast?.(options);
      },
    });

    setService(service);
    return () => {
      service.destroy();
      setService(null);
    };
  }, []);

  const loadingText = isReady ? "本机号码一键登录" : "服务准备中...";
  const disabled = !isReady || isLoading;

  function onClick() {
    service?.startSceneWorkflow();
  }

  return (
    <>
      {props.children({
        loading: isLoading,
        loadingText,
        disabled,
        onClick,
        userInfo,
      })}
    </>
  );
}
