<template>
  <van-dialog
    v-model="dialogVisible"
    title="切换认证链路"
    confirm-button-text="确定"
    @confirm="handleConfirm"
  >
    <van-radio-group v-model="selectedPlatform" class="env-options">
      <van-radio name="android">Android</van-radio>
      <van-radio name="ios">iOS</van-radio>
    </van-radio-group>
  </van-dialog>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { PlatformUtils } from "@sitorhy/fusion-auth-core";

const props = defineProps({
  visible: {
    type: Boolean,
    default: false,
  },
  // 当前选中的链路
  platform: {
    type: String,
    default: "Android",
  },
});

const emit = defineEmits(["update:visible", "confirm"]);

const dialogVisible = computed({
  get: () => props.visible,
  set: (val) => emit("update:visible", val),
});

const selectedPlatform = ref(props.platform);

// 每次打开时同步父组件传入的当前链路
watch(
  () => props.visible,
  (val) => {
    if (val) {
      selectedPlatform.value = props.platform;
    }
  }
);

const handleConfirm = () => {
  PlatformUtils.set(selectedPlatform.value);
  emit("confirm", selectedPlatform.value);
};
</script>

<style scoped>
.env-options {
  display: flex;
  flex-direction: column;
  padding: 20px 24px;
}

.env-options ::v-deep .van-radio {
  padding: 8px 0;
}
</style>
