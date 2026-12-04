import Vue from "vue";
import VueRouter from "vue-router";
import HomeView from "../views/HomeView.vue";

Vue.use(VueRouter);

const router = new VueRouter({
  // Cordova 首页地址是 https://localhost/index.html，history 模式下路径为 /index.html，匹配不到任何路由
  mode: "hash",
  routes: [
    {
      path: "/",
      name: "home",
      component: HomeView,
    },
  ],
});

export default router;
