// Analytics mínimo da landing: uma visita por carregamento e cliques nos CTAs do app.
// O id anônimo segue para o app em ?aid= para ligar a visita ao cadastro.
import { onMounted, useRuntimeConfig } from '#imports'

const ANON_KEY = 'anon_id'

export function useLandingAnalytics() {
    const { public: { appUrl, apiUrl } } = useRuntimeConfig()

    function getAnonId() {
        let id = localStorage.getItem(ANON_KEY)
        if (!id || !/^[\w-]{8,64}$/.test(id)) {
            id = crypto.randomUUID()
            localStorage.setItem(ANON_KEY, id)
        }
        return id
    }

    function sendEvent(name, props) {
        if (!apiUrl) return
        fetch(`${apiUrl}/api/events`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, anonId: getAnonId(), props }),
            keepalive: true,
        }).catch(() => {})
    }

    function referrerHost() {
        try {
            const host = new URL(document.referrer).hostname
            return host === location.hostname ? undefined : host
        } catch {
            return undefined
        }
    }

    onMounted(() => {
        const params = new URLSearchParams(location.search)
        sendEvent('landing_view', {
            path: location.pathname,
            referrer: referrerHost(),
            utm_source: params.get('utm_source') || undefined,
            utm_medium: params.get('utm_medium') || undefined,
            utm_campaign: params.get('utm_campaign') || undefined,
        })

        document.addEventListener('click', (event) => {
            const link = event.target.closest?.('a[href]')
            if (!link || !link.href.startsWith(appUrl)) return
            const target = new URL(link.href)
            target.searchParams.set('aid', getAnonId())
            link.href = target.toString()
            sendEvent('landing_cta_click', {
                cta: (link.textContent || '').trim().slice(0, 60),
            })
        })
    })
}
