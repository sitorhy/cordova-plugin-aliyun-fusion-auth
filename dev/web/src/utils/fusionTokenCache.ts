import { PlatformUtils } from "@/utils/platform";

// 融合认证 Token 的本地缓存，按平台隔离，避免切换认证链路后复用旧 token。
// 除了 expiresAt 还记录 issuedAt：FusionAuthComponent 需要据此判断 token 的实际
// 年龄（该判断不能依赖组件内存状态，否则页面刷新后年龄会从 0 重新计算）。

const CACHE_PREFIX = "fusionAuthToken:";

export interface TokenCacheRecord {
  token: string;
  issuedAt: number;
  expiresAt: number;
}

const getCacheKey = (): string => CACHE_PREFIX + PlatformUtils.get();

/**
 * 读取当前平台的 Token 缓存。
 * 已过期（超过 expiresAt）或数据损坏时返回 null 并清理，调用方按无缓存处理。
 */
export function readTokenCache(): TokenCacheRecord | null {
  const key = getCacheKey();
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      return null;
    }
    const record: TokenCacheRecord = JSON.parse(raw);
    if (record.token && Date.now() < record.expiresAt) {
      return record;
    }
    localStorage.removeItem(key);
  } catch (error) {
    console.warn("读取缓存的融合认证 Token 失败:", error);
    localStorage.removeItem(key);
  }
  return null;
}

/**
 * 写入 Token 缓存。
 * @param token 后端返回的融合认证 Token
 * @param ttlSeconds Token 有效期（秒），必须与后端申请 Token 时
 *   提交给阿里云的 DurationSeconds 一致
 */
export function writeTokenCache(token: string, ttlSeconds: number): TokenCacheRecord {
  const issuedAt = Date.now();
  const record: TokenCacheRecord = {
    token,
    issuedAt,
    expiresAt: issuedAt + ttlSeconds * 1000,
  };
  try {
    localStorage.setItem(getCacheKey(), JSON.stringify(record));
  } catch (error) {
    console.warn("写入缓存的融合认证 Token 失败:", error);
  }
  return record;
}
