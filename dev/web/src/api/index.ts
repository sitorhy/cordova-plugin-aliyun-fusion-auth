import {
  Config,
  Expect,
  RequestBody,
  RequestConfig,
  RequestHeader,
  RequestMapping,
  Service,
} from "axios-annotations";
import { v4 as uuidv4 } from "uuid";
import { PlatformUtils } from "@sitorhy/fusion-auth-core";

const config = new Config({
  protocol: import.meta.env.VITE_API_PROTOCOL,
  host: import.meta.env.VITE_API_HOST,
  port: Number(import.meta.env.VITE_API_PORT),
});

const SESSION_KEY = "fusionAuthSessionId";
const SESSION_PLATFORM_KEY = "fusionAuthSessionPlatform";

function getSessionId(): string {
  const platform = PlatformUtils.get();
  let id = localStorage.getItem(SESSION_KEY);
  // 切换平台后换新会话，否则服务端会沿用旧平台绑定的配置
  if (!id || localStorage.getItem(SESSION_PLATFORM_KEY) !== platform) {
    id = uuidv4();
    localStorage.setItem(SESSION_KEY, id);
    localStorage.setItem(SESSION_PLATFORM_KEY, platform);
  }
  return id;
}

@RequestConfig(config)
export class FusionAuthService extends Service {
  @RequestMapping("/api/get-fusion-token", "POST")
  @RequestHeader({
    key: "X-Platform",
    value: function () {
      return PlatformUtils.get();
    },
  })
  @RequestHeader({
    key: "X-Session",
    value: getSessionId,
  })
  getFusionAuthToken() {
    return Expect<{
      token: string;
    }>({});
  }

  @RequestMapping("/api/verify-token", "POST")
  @RequestHeader({
    key: "X-Platform",
    value: function () {
      return PlatformUtils.get();
    },
  })
  @RequestHeader({
    key: "X-Session",
    value: getSessionId,
  })
  @RequestBody()
  verifyToken(verifyToken: string) {
    return Expect<{
      token: string;
    }>({
      body: { verifyToken },
    });
  }
}
