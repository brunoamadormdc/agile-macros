<template>
    <footer class="footer-cta">
        <div class="container">
            <slot />
            <p class="footer-copy">&copy; 2026 MacroWeek. Feito para quem treina.</p>
            <p class="footer-legal">
                <a href="/blog">Blog</a> ·
                <a href="/tabela-taco">Tabela TACO</a> ·
                <a href="/calculadora-tmb-get">Calculadora de TMB e GET</a> ·
                <a :href="`${appUrl}/termos`">Termos de Uso</a> ·
                <a :href="`${appUrl}/privacidade`">Política de Privacidade</a>
            </p>
        </div>
    </footer>
</template>

<script setup>
import { useRuntimeConfig } from '#imports'

const { public: { appUrl } } = useRuntimeConfig()
</script>
