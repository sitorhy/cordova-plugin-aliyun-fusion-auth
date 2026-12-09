import Vue from "vue";
import { createPinia, PiniaVuePlugin } from "pinia";

import App from "./App.vue";
import router from "./router";
import Vant from "vant";
import eruda from "eruda";

import "./assets/main.css";
import "vant/lib/index.css";
import { PlatformUtils } from "@sitorhy/fusion-auth-core";

eruda.init();

Vue.use(Vant);
Vue.use(PiniaVuePlugin);

if (!PlatformUtils.get()) {
  PlatformUtils.set("android");
}

new Vue({
  router,
  pinia: createPinia(),
  render: (h) => h(App),
}).$mount("#app");
