import { computed, ref } from "vue";

// Instalação do app (PWA). No Android/Chrome o navegador entrega um evento que
// permite abrir o diálogo de instalação; no iOS/Safari não existe esse evento e
// o caminho é "Compartilhar > Adicionar à Tela de Início".

const SNOOZE_KEY = "install_prompt_snoozed_until";
const SNOOZE_DAYS = 14;

const deferredPrompt = ref(null);
const installed = ref(false);
const snoozedUntil = ref(Number(localStorage.getItem(SNOOZE_KEY)) || 0);

const isStandalone =
  window.matchMedia("(display-mode: standalone)").matches ||
  window.navigator.standalone === true;

const ua = window.navigator.userAgent;
const isIos =
  /iPad|iPhone|iPod/.test(ua) ||
  (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
// Só o Safari instala no iOS; Chrome/Firefox/Edge/Instagram no iOS não oferecem.
const isIosSafari = isIos && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|Instagram|FBAN|FBAV/.test(ua);

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredPrompt.value = event;
});

window.addEventListener("appinstalled", () => {
  installed.value = true;
  deferredPrompt.value = null;
});

export function useInstallPrompt() {
  const canInstall = computed(() => !isStandalone && !installed.value && Boolean(deferredPrompt.value));
  const showIosHint = computed(() => !isStandalone && !installed.value && isIosSafari);
  const visible = computed(
    () => (canInstall.value || showIosHint.value) && Date.now() > snoozedUntil.value,
  );

  async function install() {
    const promptEvent = deferredPrompt.value;
    if (!promptEvent) return;
    promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    deferredPrompt.value = null;
    if (outcome === "dismissed") snooze();
  }

  function snooze() {
    snoozedUntil.value = Date.now() + SNOOZE_DAYS * 24 * 60 * 60 * 1000;
    localStorage.setItem(SNOOZE_KEY, String(snoozedUntil.value));
  }

  return { visible, canInstall, showIosHint, install, snooze };
}
