<template>
    <header class="header">
        <div class="container header-content">
            <a href="/" class="logo"><img src="~/assets/logo_hor_white.webp" alt="MacroWeek" class="logo-img" width="123" height="38" /></a>
            <nav class="nav">
                <a href="/#concept">Conceito</a>
                <a href="/#ia">Claude e ChatGPT</a>
                <a href="/#recursos">Recursos</a>
                <a href="/blog">Blog</a>
                <a href="/tabela-taco">Tabela TACO</a>
                <a href="/calculadora-tmb-get">Calculadora</a>
                <a href="/#faq">Dúvidas</a>
                <a :href="appUrl" class="btn small ghost">Entrar</a>
                <a :href="`${appUrl}/register`" class="btn small primary">Criar conta</a>
            </nav>
        </div>
    </header>
</template>

<script setup>
import { useRuntimeConfig } from '#imports'

const { public: { appUrl } } = useRuntimeConfig()
</script>
