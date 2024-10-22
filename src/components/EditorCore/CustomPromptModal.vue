<template>
  <div class="custom-prompt-overlay" v-if="show">
    <div class="custom-prompt-modal">
      <h3>{{ isNewCommand ? '添加新AI指令' : '编辑AI指令' }}</h3>
      <el-form :model="form" label-width="80px">
        <el-form-item label="标签">
          <el-input v-model="form.label"></el-input>
        </el-form-item>
        <el-form-item label="提示词">
          <el-input type="textarea" v-model="form.prompt" :rows="3"></el-input>
        </el-form-item>
      </el-form>
      <div class="button-group">
        <el-button @click="handleClose">取消</el-button>
        <el-button type="primary" @click="handleConfirm">确认</el-button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { ElForm, ElFormItem, ElInput, ElButton } from 'element-plus'

const props = defineProps({
  command: {
    type: Object,
    default: () => ({})
  },
  show: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['close', 'update'])

const form = ref({ ...props.command })
const isNewCommand = computed(() => Object.keys(props.command).length === 0)

watch(() => props.command, (newCommand) => {
  form.value = { ...newCommand }
})

const handleClose = () => {
  emit('close')
}

const handleConfirm = () => {
  if (form.value.label && form.value.prompt) {
    emit('update', form.value)
  } else {
    // 可以添加一些错误提示
    alert('请填写所有字段')
  }
}
</script>

<style scoped>
.custom-prompt-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: rgba(0, 0, 0, 0.5);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 1000;
}

.custom-prompt-modal {
  background-color: #ffffff;
  border-radius: 4px;
  box-shadow: 0 2px 12px 0 rgba(0, 0, 0, 0.1);
  padding: 20px;
  width: 400px;
}

h3 {
  margin-top: 0;
  margin-bottom: 20px;
}

.button-group {
  display: flex;
  justify-content: flex-end;
  margin-top: 20px;
}

.button-group .el-button + .el-button {
  margin-left: 10px;
}
</style>
