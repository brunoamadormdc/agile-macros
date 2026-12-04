<template>
  <div class="undo-toast">
    <span>{{ message }}</span>
    <button type="button" @click="$emit('undo')">Desfazer</button>
  </div>
</template>

<script setup>
defineProps({
  message: { type: String, required: true },
});

defineEmits(['undo']);
</script>

<style scoped>
.undo-toast {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  width: 100%;
}

.undo-toast button {
  padding: 0.25rem 0.5rem;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: 700;
  text-decoration: underline;
  cursor: pointer;
}
</style>
