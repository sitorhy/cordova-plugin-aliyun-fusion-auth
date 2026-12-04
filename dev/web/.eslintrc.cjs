/* eslint-env node */
require("@rushstack/eslint-patch/modern-module-resolution");

module.exports = {
  root: true,
  extends: [
    "plugin:vue/essential",
    "eslint:recommended",
    "@vue/eslint-config-typescript/recommended",
    "@vue/eslint-config-prettier",
  ],
  // public/ 下为 cordova 运行时文件（修改版），非项目源码，不参与 lint
  ignorePatterns: ["public/cordova*.js"],
  rules: {
    "@typescript-eslint/no-explicit-any": "off",
  },
};
