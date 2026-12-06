export default defineCachedEventHandler(
  (event) => blogApi(event, `/posts/${encodeURIComponent(getRouterParam(event, 'slug') || '')}`),
  { maxAge: 60, swr: true, getKey: (event) => `blog-post:${getRouterParam(event, 'slug')}` },
)
