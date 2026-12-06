// Acesso do servidor da landing à API pública do blog (mesma máquina, sem TLS).
import type { H3Event } from 'h3'

export async function blogApi<T>(event: H3Event, path: string): Promise<T> {
  const { apiInternalUrl } = useRuntimeConfig(event)
  try {
    return await $fetch<T>(`${apiInternalUrl}/api/blog${path}`, { timeout: 5000, headers: { Accept: 'application/json' } })
  } catch (error: any) {
    const status = error?.response?.status || error?.statusCode
    if (status === 404) throw createError({ statusCode: 404, statusMessage: 'Artigo não encontrado' })
    throw createError({ statusCode: 502, statusMessage: 'Blog indisponível' })
  }
}
