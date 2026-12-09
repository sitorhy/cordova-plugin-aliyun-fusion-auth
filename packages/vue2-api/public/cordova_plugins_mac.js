cordova.define("cordova/plugin_list", function (require, exports, module) {
  module.exports = [
    {
      id: "@sitorhy/cordova-plugin-aliyun-fusion-auth.FusionAuthPlugin",
      file: "plugins/@sitorhy/cordova-plugin-aliyun-fusion-auth/www/FusionAuthPlugin.js",
      pluginId: "@sitorhy/cordova-plugin-aliyun-fusion-auth",
      clobbers: ["cordova.plugins.FusionAuthPlugin"],
    },
  ];
  module.exports.metadata = {
    "@sitorhy/cordova-plugin-aliyun-fusion-auth": "1.0.0",
  };
});
