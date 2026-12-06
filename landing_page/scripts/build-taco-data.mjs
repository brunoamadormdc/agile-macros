// Gera datasets/taco.json (TACO 4ª edição, NEPA/UNICAMP) e public/sitemap.xml.
// Fonte: API estática https://brolesi.github.io/taco (MIT) com os 597 alimentos da TACO.
// Uso: node scripts/build-taco-data.mjs   (precisa de rede; o resultado é versionado)
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const API = 'https://brolesi.github.io/taco'
const SITE = 'https://macroweek.com.br'
const STATIC_ROUTES = [
    { path: '/', changefreq: 'weekly', priority: '1.0' },
    { path: '/calculadora-tmb-get', changefreq: 'monthly', priority: '0.8' },
    { path: '/tabela-taco', changefreq: 'monthly', priority: '0.9' },
]

const getJson = async (url) => {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`${res.status} ${url}`)
    return res.json()
}

const slugify = (text) =>
    text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

const num = (value, digits) => (Number.isFinite(value) ? Number(value.toFixed(digits)) : null)

const list = (await getJson(`${API}/foods.json`)).foods
const raw = []
for (let i = 0; i < list.length; i += 16) {
    raw.push(...(await Promise.all(list.slice(i, i + 16).map((f) => getJson(`${API}/foods/${f.id}.json`)))))
}

const categories = [...new Set(raw.map((f) => f.category))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
const seen = new Set()
const foods = []
for (const f of raw) {
    // Sem energia ou sem macros na TACO ("NA"/"Tr"): fora da lista para não exibir lacunas como se fossem dados.
    if (![f.energy_kcal, f.protein_g, f.carbohydrate_g, f.lipids_g].every(Number.isFinite)) continue
    let slug = slugify(f.description)
    if (seen.has(slug)) slug = `${slug}-${f.id}`
    seen.add(slug)
    foods.push({
        id: f.id,
        slug,
        name: f.description.replace(/,\s*/g, ' '),
        base: f.base_name,
        cat: categories.indexOf(f.category),
        kcal: Math.round(f.energy_kcal),
        p: num(f.protein_g, 1),
        c: num(f.carbohydrate_g, 1),
        f: num(f.lipids_g, 1),
        fiber: num(f.dietary_fiber_g, 1),
        na: num(f.sodium_mg, 0),
        ca: num(f.calcium_mg, 0),
        fe: num(f.iron_mg, 1),
        k: num(f.potassium_mg, 0),
        mg: num(f.magnesium_mg, 0),
        zn: num(f.zinc_mg, 1),
        vc: num(f.vitamin_c_mg, 1),
        chol: num(f.cholesterol_mg, 0),
    })
}

await writeFile(join(root, 'datasets/taco.json'), JSON.stringify({ categories, foods }))

const today = new Date().toISOString().slice(0, 10)
const urls = [
    ...STATIC_ROUTES,
    ...foods.map((f) => ({ path: `/tabela-taco/${f.slug}`, changefreq: 'yearly', priority: '0.6' })),
]
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url>\n    <loc>${SITE}${u.path === '/' ? '/' : u.path}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`).join('\n')}
</urlset>
`
await writeFile(join(root, 'public/sitemap.xml'), xml)
console.log(`${foods.length} alimentos, ${categories.length} categorias, ${urls.length} URLs no sitemap`)
