<template>
  <div class="scanner">
    <!-- Câmera / código digitado -->
    <template v-if="phase === 'scan'">
      <div v-if="cameraOn" class="viewfinder">
        <video ref="video" playsinline muted autoplay></video>
        <span class="frame" aria-hidden="true"></span>
      </div>
      <p v-else class="hint">
        {{ cameraError || 'Abrindo a câmera…' }}
      </p>
      <p v-if="cameraOn" class="hint">Aponte para o código de barras da embalagem.</p>

      <form class="code-form" @submit.prevent="searchCode(typedCode)">
        <label class="field">
          Ou digite o código de barras
          <input v-model="typedCode" type="text" inputmode="numeric" maxlength="14" placeholder="7891000100103"
            autocomplete="off" />
        </label>
        <button type="submit" class="primary-btn" :disabled="!/^\d{8,14}$/.test(typedCode)">Buscar produto</button>
      </form>

      <button type="button" class="text-link" @click="openCapture">Sem código? Fotografar o rótulo</button>
    </template>

    <!-- Foto do rótulo com a câmera do aparelho -->
    <template v-else-if="phase === 'capture'">
      <div v-if="cameraOn" class="viewfinder">
        <video ref="video" playsinline muted autoplay @playing="videoReady = true"></video>
        <span class="frame label" aria-hidden="true"></span>
      </div>
      <p v-else class="hint">{{ cameraError || 'Abrindo a câmera…' }}</p>
      <p class="hint">Enquadre a tabela nutricional, bem focada e com boa luz.</p>
      <button type="button" class="primary-btn" :disabled="!videoReady" @click="capturePhoto">
        <Camera :size="18" aria-hidden="true" /> Tirar foto
      </button>
      <button type="button" class="secondary-btn" @click="chooseFile">Escolher da galeria</button>
      <button type="button" class="text-link" @click="restart">Cancelar</button>
    </template>

    <p v-else-if="phase === 'looking'" class="hint busy" role="status">Buscando produto…</p>

    <!-- Não encontrado -->
    <template v-else-if="phase === 'missing'">
      <div class="notice">
        <p class="notice-title">{{ message }}</p>
        <p class="hint">Fotografe a tabela nutricional da embalagem e a IA preenche os valores para você conferir.</p>
      </div>
      <button type="button" class="primary-btn" @click="openCapture">
        <Camera :size="18" aria-hidden="true" /> Fotografar rótulo
      </button>
      <button type="button" class="secondary-btn" @click="$emit('manual')">Criar alimento manualmente</button>
      <button type="button" class="text-link" @click="restart">Tentar outro código</button>
    </template>

    <p v-else-if="phase === 'reading'" class="hint busy" role="status">Lendo o rótulo…</p>

    <!-- Conferir o que a IA leu -->
    <template v-else-if="phase === 'review'">
      <h3 class="title">Confira os valores</h3>
      <p class="hint">Valores por 100 {{ draft.unit }}. Compare com a embalagem antes de salvar.</p>
      <label class="field">
        Nome
        <input ref="nameInput" v-model="draft.name" type="text" maxlength="150" placeholder="Ex.: Biscoito Maizena" />
      </label>
      <label class="field">
        Marca (opcional)
        <input v-model="draft.brand" type="text" maxlength="80" />
      </label>
      <div class="field-row">
        <label class="field">
          Calorias
          <input v-model.number="draft.calories" type="number" inputmode="decimal" min="0" step="any" />
        </label>
        <label class="field">
          Proteína (g)
          <input v-model.number="draft.protein" type="number" inputmode="decimal" min="0" step="any" />
        </label>
      </div>
      <div class="field-row">
        <label class="field">
          Carbo (g)
          <input v-model.number="draft.carbs" type="number" inputmode="decimal" min="0" step="any" />
        </label>
        <label class="field">
          Gordura (g)
          <input v-model.number="draft.fat" type="number" inputmode="decimal" min="0" step="any" />
        </label>
      </div>
      <button type="button" class="primary-btn" :disabled="!canSave || saving" @click="save">
        {{ saving ? 'Salvando…' : 'Salvar e usar' }}
      </button>
    </template>

    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <input ref="photoInput" class="file-input" type="file" accept="image/*" @change="onPhoto" />
  </div>
</template>

<script setup>
import { Camera } from '@lucide/vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { createFoodItem, lookupBarcode, readFoodLabel } from '../services/api';

const emit = defineEmits(['found', 'manual']);

const phase = ref('scan'); // scan | capture | looking | missing | reading | review
const typedCode = ref('');
const message = ref('');
const error = ref('');
const cameraOn = ref(false);
const videoReady = ref(false); // já há quadros para fotografar
const cameraError = ref('');
const saving = ref(false);
const draft = ref({ name: '', brand: '', unit: 'g', calories: null, protein: null, carbs: null, fat: null });
const currentCode = ref(null);

const video = ref(null);
const photoInput = ref(null);
const nameInput = ref(null);

let stream = null;
let scanTimer = null;
let detector = null;

const canSave = computed(() => {
  const d = draft.value;
  return d.name.trim().length >= 2 && [d.calories, d.protein, d.carbs, d.fat].every((v) => Number.isFinite(v) && v >= 0);
});

function apiMessage(err, fallback) {
  return err?.response?.data?.error?.message || fallback;
}

async function createDetector() {
  const formats = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
  if ('BarcodeDetector' in window) {
    try {
      const supported = await window.BarcodeDetector.getSupportedFormats();
      if (formats.every((format) => supported.includes(format))) return new window.BarcodeDetector({ formats });
    } catch {
      // cai para o leitor em WebAssembly
    }
  }
  // Safari/iOS e navegadores sem BarcodeDetector: leitor em WASM servido pelo próprio app.
  const [{ BarcodeDetector, setZXingModuleOverrides }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  setZXingModuleOverrides({
    locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path),
  });
  return new BarcodeDetector({ formats });
}

// mode 'scan': lê códigos de barras em loop; 'capture': só mostra a imagem para a foto.
async function startCamera(mode = 'scan') {
  const fallback = mode === 'scan' ? 'Digite o código abaixo.' : 'Escolha uma foto da galeria.';
  cameraError.value = '';
  if (!navigator.mediaDevices?.getUserMedia) {
    cameraError.value = `Este navegador não permite usar a câmera. ${fallback}`;
    return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      // A tabela nutricional tem letra miúda: no modo foto pede resolução alta.
      video: { facingMode: { ideal: 'environment' }, ...(mode === 'capture' && { width: { ideal: 1920 } }) },
      audio: false,
    });
  } catch {
    cameraError.value = `Não foi possível acessar a câmera. ${fallback}`;
    return;
  }
  cameraOn.value = true;
  await nextTick();
  video.value.srcObject = stream;
  if (mode === 'capture') return;
  try {
    detector = await createDetector();
  } catch {
    cameraError.value = 'Leitor de código indisponível. Digite o código abaixo.';
    stopCamera();
    return;
  }
  scheduleScan();
}

function scheduleScan() {
  scanTimer = setTimeout(async () => {
    if (!stream || phase.value !== 'scan') return;
    try {
      if (video.value && video.value.readyState >= 2) {
        const [hit] = await detector.detect(video.value);
        if (hit?.rawValue) {
          searchCode(hit.rawValue);
          return;
        }
      }
    } catch {
      // quadro ilegível: tenta o próximo
    }
    scheduleScan();
  }, 250);
}

function stopCamera() {
  clearTimeout(scanTimer);
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  cameraOn.value = false;
  videoReady.value = false;
}

async function searchCode(code) {
  const clean = String(code).replace(/\D/g, '');
  if (!/^\d{8,14}$/.test(clean)) return;
  stopCamera();
  error.value = '';
  currentCode.value = clean;
  phase.value = 'looking';
  try {
    emit('found', await lookupBarcode(clean));
  } catch (err) {
    if (err?.response?.status === 404) {
      message.value = apiMessage(err, 'Produto não encontrado.');
      phase.value = 'missing';
    } else {
      error.value = apiMessage(err, 'Não foi possível buscar agora. Tente novamente.');
      restart();
    }
  }
}

function restart() {
  stopCamera();
  phase.value = 'scan';
  typedCode.value = '';
  startCamera();
}

function enterCapture() {
  stopCamera();
  phase.value = 'capture';
  startCamera('capture');
}

function openCapture() {
  error.value = '';
  enterCapture();
}

function chooseFile() {
  photoInput.value.click();
}

// Reduz a imagem antes do envio: menos dados e menos custo na leitura.
function toJpegDataUrl(source, width, height, maxSide = 1600) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

// Quadro atual da câmera.
function capturePhoto() {
  const el = video.value;
  if (!el || !el.videoWidth) return;
  const image = toJpegDataUrl(el, el.videoWidth, el.videoHeight);
  stopCamera();
  readImage(image);
}

// Foto escolhida na galeria (ou tirada pelo app de câmera do sistema).
async function onPhoto(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  stopCamera();
  error.value = '';
  phase.value = 'reading';
  try {
    const bitmap = await createImageBitmap(file);
    const image = toJpegDataUrl(bitmap, bitmap.width, bitmap.height);
    bitmap.close?.();
    await readImage(image);
  } catch {
    error.value = 'Não foi possível abrir essa imagem. Tente outra foto.';
    enterCapture();
  }
}

async function readImage(image) {
  error.value = '';
  phase.value = 'reading';
  try {
    const { label } = await readFoodLabel(image);
    draft.value = {
      name: label.name || '',
      brand: label.brand || '',
      unit: label.unit,
      calories: label.calories,
      protein: label.protein,
      carbs: label.carbs,
      fat: label.fat,
    };
    phase.value = 'review';
    if (!draft.value.name) {
      await nextTick();
      nameInput.value?.focus();
    }
  } catch (err) {
    error.value = apiMessage(err, 'Não foi possível ler o rótulo. Tente novamente.');
    enterCapture();
  }
}

async function save() {
  saving.value = true;
  error.value = '';
  const d = draft.value;
  try {
    const item = await createFoodItem({
      name: d.name.trim(),
      brand: d.brand.trim() || undefined,
      barcode: currentCode.value || undefined,
      unit: d.unit,
      calories: d.calories,
      protein: d.protein,
      carbs: d.carbs,
      fat: d.fat,
    });
    emit('found', item);
  } catch (err) {
    error.value = apiMessage(err, 'Não foi possível salvar agora. Tente novamente.');
  } finally {
    saving.value = false;
  }
}

onMounted(startCamera);
onBeforeUnmount(stopCamera);
</script>

<style scoped>
.scanner {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
}

.viewfinder {
  position: relative;
  border-radius: var(--radius-lg, 16px);
  overflow: hidden;
  background: #000;
  aspect-ratio: 4 / 3;
}

.viewfinder video {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.frame {
  position: absolute;
  inset: 22% 10%;
  border: 2px solid var(--color-primary);
  border-radius: 12px;
  box-shadow: 0 0 0 999px rgba(0, 0, 0, 0.35);
}

.frame.label {
  inset: 8% 6%;
}

.hint {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.875rem;
  text-align: center;
}

.busy {
  padding: 2rem 0;
}

.title {
  margin: 0;
  font-size: 1.1rem;
}

.notice {
  padding: 0.875rem 1rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md, 12px);
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.notice-title {
  margin: 0;
  font-weight: 600;
}

.code-form,
.field {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.field {
  flex: 1;
  font-size: 0.85rem;
  color: var(--color-text-muted);
}

.field input {
  padding: 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md, 12px);
  background: var(--color-bg, transparent);
  color: var(--color-text-main);
  font: inherit;
  font-size: 1rem;
}

.field-row {
  display: flex;
  gap: 0.75rem;
}

.primary-btn,
.secondary-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.875rem 1rem;
  border-radius: var(--radius-full, 999px);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.primary-btn {
  border: none;
  background: var(--color-primary);
  color: #fff;
}

.primary-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.secondary-btn {
  border: 1px solid var(--color-border-hover, var(--color-border));
  background: transparent;
  color: var(--color-text-main);
}

.text-link {
  border: none;
  background: none;
  color: var(--color-primary);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
  padding: 0.25rem;
}

.error {
  margin: 0;
  color: var(--color-danger, #ef4444);
  font-size: 0.875rem;
  text-align: center;
}

.file-input {
  display: none;
}
</style>
