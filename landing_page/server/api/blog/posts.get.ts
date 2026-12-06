export default defineCachedEventHandler(
  (event) => {
    const { page = '1', limit = '24' } = getQuery(event)
    const qs = new URLSearchParams({ page: String(page), limit: String(limit) })
    return blogApi(event, `/posts?${qs}`)
  },
  { maxAge: 60, swr: true, getKey: (event) => `blog-list:${getRequestURL(event).search}` },
)
