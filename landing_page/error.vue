<template>
    <main class="not-found">
        <h1>{{ error?.statusCode === 404 ? 'Página não encontrada' : 'Algo deu errado' }}</h1>
        <p>Essa página não existe ou foi movida.</p>
        <a href="/" class="back" @click.prevent="clearError({ redirect: '/' })">Voltar para o início</a>
    </main>
</template>

<script setup>
import { clearError, useHead } from '#imports'

defineProps({ error: { type: Object, default: null } })
useHead({
    title: 'Página não encontrada | MacroWeek',
    meta: [{ name: 'robots', content: 'noindex, nofollow' }],
    htmlAttrs: { lang: 'pt-BR' },
})
</script>

<style>
body { margin: 0; background: #0b1120; color: #f8fafc; font-family: system-ui, sans-serif; }
.not-found { min-height: 100vh; display: grid; place-content: center; text-align: center; gap: 1rem; padding: 2rem; }
.not-found p { color: #94a3b8; margin: 0; }
.not-found .back { color: #f59e0b; font-weight: 600; }
</style>
