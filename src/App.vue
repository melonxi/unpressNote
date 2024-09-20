<template>
  <el-container class="app-container">
    <el-aside width="250px">
      <left-sidebar />
    </el-aside>
    <el-main>
      <router-view></router-view>
    </el-main>
  </el-container>
</template>

<script setup>
import LeftSidebar from './components/LeftSidebar.vue'
</script>

<style>
.app-container {
  height: 100vh;
}
</style>
