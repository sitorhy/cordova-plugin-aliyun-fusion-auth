export interface TokenCacheRecord {
    token: string;
    issuedAt: number;
    expiresAt: number;
}
/**
 * 读取当前平台的 Token 缓存。
 * 已过期（超过 expiresAt）或数据损坏时返回 null 并清理，调用方按无缓存处理。
 */
export declare function readTokenCache(): TokenCacheRecord | null;
/**
 * 写入 Token 缓存。
 * @param token 后端返回的融合认证 Token
 * @param ttlSeconds Token 有效期（秒），必须与后端申请 Token 时
 *   提交给阿里云的 DurationSeconds 一致
 */
export declare function writeTokenCache(token: string, ttlSeconds: number): TokenCacheRecord;
