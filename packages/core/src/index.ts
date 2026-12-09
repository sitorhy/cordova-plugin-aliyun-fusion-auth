/**
 * 融合认证核心库统一入口
 *
 * 对外只暴露此文件，调用方无需关心内部目录结构。
 * 注意：内部 import 一律使用相对路径，保证 tsc 编译产物
 * 不依赖 "@/" 别名即可被直接消费。
 */
export {
  default as FusionAuthService,
  DEFAULT_SCENE_CODE,
  DEFAULT_DIALOG_HEIGHT,
  TOKEN_EXPIRES_IN_MIN,
  TOKEN_EXPIRES_IN_MAX,
} from "./components/FusionAuthService";

export type {
  FetchTokenFn,
  VerifyTokenFn,
  LoginSuccessFn,
  LoginErrorFn,
  FusionAuthFailData,
  FusionAuthToastOptions,
  ToastFn,
  FusionAuthState,
  StateChangeFn,
  FusionAuthServiceOptions,
} from "./components/FusionAuthService";

export { PlatformUtils } from "./utils/platform";
export { readTokenCache, writeTokenCache } from "./utils/fusionTokenCache";
export type { TokenCacheRecord } from "./utils/fusionTokenCache";
