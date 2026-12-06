// Imagens de capa do blog: proxy para a API (mesma máquina). A chave é aleatória e o conteúdo é
// imutável, então o navegador guarda por um ano.
export default defineEventHandler((event) => {
  const key = getRouterParam(event, 'key') || ''
  const file = getRouterParam(event, 'file') || ''
  if (!/^[a-f0-9]{32}$/.test(key) || !/^(480\.webp|800\.webp|1200\.webp|og\.jpg)$/.test(file)) {
    throw createError({ statusCode: 404, statusMessage: 'Imagem não encontrada' })
  }
  const { apiInternalUrl } = useRuntimeConfig(event)
  return sendProxy(event, `${apiInternalUrl}/api/blog/media/${key}/${file}`)
})
