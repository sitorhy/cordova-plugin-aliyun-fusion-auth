import { useEffect, useRef, useState } from "react";
import FusionAuthComponent from "./components/FusionAuthComponent";
import Service from "./components/Service";
import {
  PlatformUtils,
  readTokenCache,
  writeTokenCache,
  type FusionAuthFailData,
  type FusionAuthToastOptions,
} from "@sitorhy/fusion-auth-core";
import "./App.css";

/**
 * 融合认证 Token 有效期（秒）。必须与后端申请 Token 时提交给阿里云的
 * DurationSeconds 保持一致；提前刷新策略在组件内按该值计算
 */
const TOKEN_EXPIRES_IN = 43200;

function App() {
  const [loginResult, setLoginResult] = useState<string | null>(null);
  const [lastError, setLastError] = useState<FusionAuthFailData | null>(null);
  const [toastText, setToastText] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [platform, setPlatform] = useState(PlatformUtils.get());

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // 组件不依赖任何 UI 库，提示在这里用自行渲染的横幅展示
  const handleToast = ({ title, message }: FusionAuthToastOptions) => {
    setToastText(title ? `${title}：${message}` : message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastText(""), 3000);
  };

  // 环境切换：X-Platform 请求头与 sessionId 均按平台取，切换后自动换新会话；
  // key={platform} 令组件销毁重建，以新平台链路重新初始化
  const handlePlatformChange = (next: string) => {
    setPlatform(next);
    PlatformUtils.set(next);
    handleToast({ message: `认证链路已切换为 ${next}` });
  };

  // 获取融合认证 Token（带本地缓存），与开发项目 HomeView 保持一致
  // force 为 true 时跳过缓存强制向后端取新 Token，由组件在临近过期时传入
  const fetchFusionToken = async (force = false): Promise<string> => {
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
        `融合认证 Token 已缓存，有效至 ${new Date(record.expiresAt).toLocaleString()}`,
      );

      return token;
    } catch (error) {
      console.error("获取融合认证 Token 失败:", error);
      throw error;
    }
  };

  const verifyFusionToken = async (token: string) => {
    try {
      const service = Service.authService;
      // api 中 Expect 声明的是 { token }，真实响应为 mock 用户信息结构，这里按实际取值
      const res = (await service.verifyToken(token)) as unknown as {
        data?: { result?: { userInfo?: { phone?: string } } };
      };
      console.log("完整的mock用户信息", res);
      return res.data?.result?.userInfo?.phone;
    } catch (error) {
      console.error("验证融合认证 Token 失败:", error);
      throw error;
    }
  };

  return (
    <div className="demo-page">
      {toastText && <div className="demo-toast">{toastText}</div>}

      <div className="demo-env">
        {["android", "ios"].map((p) => (
          <label key={p} className="demo-env__option">
            <input
              type="radio"
              name="platform"
              value={p}
              checked={platform === p}
              onChange={() => handlePlatformChange(p)}
            />
            {p}
          </label>
        ))}
      </div>

      <FusionAuthComponent
        key={platform}
        tokenExpiresIn={TOKEN_EXPIRES_IN}
        fetchToken={fetchFusionToken}
        verifyToken={verifyFusionToken}
        onLoginSuccess={(result) => {
          console.log("登录成功:", result);
          setLoginResult(result as string);
        }}
        onLoginError={(error) => {
          console.error("登录失败:", error);
          setLastError(error);
        }}
        onToast={handleToast}
      >
        {/* 按钮样式完全由使用方定义，这里用最普通的 button 演示 */}
        {({ loading, loadingText, disabled, onClick }) => (
          <button className="demo-login-btn" disabled={disabled} onClick={onClick}>
            {loading && <span className="demo-spinner" />}
            {loadingText}
          </button>
        )}
      </FusionAuthComponent>

      {loginResult && <p className="demo-result">登录成功：{loginResult}</p>}
      {!loginResult && lastError && (
        <p className="demo-result demo-result--error">
          登录失败：{lastError.errorMsg || lastError.code}
        </p>
      )}
    </div>
  );
}

export default App;
