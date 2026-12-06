// Pré-visualização de rascunho: nunca em cache e sempre noindex.
export default defineEventHandler((event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  const { token = '' } = getQuery(event)
  return blogApi(event, `/preview/${encodeURIComponent(getRouterParam(event, 'slug') || '')}?token=${encodeURIComponent(String(token))}`)
})
