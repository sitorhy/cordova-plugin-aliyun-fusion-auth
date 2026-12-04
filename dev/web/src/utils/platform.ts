const PLATFORM_KEY = "platform";
const DEFAULT_PLATFORM = "android";

export class PlatformUtils {
  static get(): string {
    return localStorage.getItem(PLATFORM_KEY) || DEFAULT_PLATFORM;
  }

  static set(platform: string): void {
    localStorage.setItem(PLATFORM_KEY, platform);
  }
}
