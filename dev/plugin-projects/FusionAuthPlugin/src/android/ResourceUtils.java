package io.fusionauth.cordova;

import android.content.Context;

/**
 * 运行时按资源名查找 ID。
 * Cordova 插件的 Java 源码会编译进宿主 App 工程，R 常量随宿主包名变化，
 */
public final class ResourceUtils {

    private ResourceUtils() {
    }

    public static int id(Context context, String name, String type) {
        return context.getResources().getIdentifier(name, type, context.getPackageName());
    }
}
