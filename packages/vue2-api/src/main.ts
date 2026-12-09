import Vue from "vue";
import App from "./App.vue";
import FusionAuthComponent from "./components/FusionAuthComponent.vue";
import "./style.css";

new Vue({
  render: (h) => h(App),
}).$mount("#app");

export { FusionAuthComponent };
