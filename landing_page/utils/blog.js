// Apoio às páginas do blog.
const LABELS = {
    nutricao: 'Nutrição',
    'calorias-e-macros': 'Calorias e macros',
    'metas-e-metabolismo': 'Metas e metabolismo',
    'planejamento-semanal': 'Planejamento semanal',
    'alimentos-brasileiros': 'Alimentos brasileiros',
    'rotina-e-habito': 'Rotina e hábito',
    tecnologia: 'Tecnologia',
}

export const categoryLabel = (key) => LABELS[key] || 'Nutrição'

export const AI_IMAGE_NOTICE = 'Imagem gerada por inteligência artificial. As pessoas retratadas são fictícias e não representam pessoas reais.'

export const mediaUrl = (image, file) => `/media/${image.key}/${file}`

export const formatDate = (value) =>
    value ? new Date(value).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' }) : ''
