// Imagem de capa do blog: download seguro (anti-SSRF), validação e compressão com sharp.
// Uma imagem por artigo, sempre recortada em 1200x630 (proporção do Open Graph) e entregue em
// WebP leve (480/800/1200 px) mais um JPEG 1200x630 para compartilhamento.

const https = require("https");
const dns = require("dns");
const net = require("net");
const crypto = require("crypto");
const sharp = require("sharp");
const { ToolError } = require("../assistant/drafts");

const MAX_DOWNLOAD_BYTES = 8 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 10_000;
const MAX_INPUT_PIXELS = 40_000_000;
const MIN_WIDTH = 800;
const MIN_HEIGHT = 420;
const FORMATS = new Set(["jpeg", "png", "webp", "avif"]);

// Tamanho máximo por variante (bytes): a qualidade desce até caber.
const LIMITS = { 480: 30_000, 800: 65_000, 1200: 110_000, og: 140_000 };
const QUALITIES = [78, 70, 62, 54, 46, 38, 30];

// --- Anti-SSRF --------------------------------------------------------------------------------

function ipv4ToInt(ip) {
  return ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}
const V4_BLOCKS = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
].map(([base, bits]) => ({ base: ipv4ToInt(base), mask: bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0 }));

// true = endereço que NÃO pode ser acessado (rede privada, loopback, link-local, metadados de nuvem...).
function isPrivateAddress(address) {
  const ip = String(address || "").trim().toLowerCase();
  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    return V4_BLOCKS.some((b) => ((n & b.mask) >>> 0) === b.base);
  }
  if (net.isIPv6(ip)) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
    if (mapped) return isPrivateAddress(mapped[1]);
    if (ip === "::" || ip === "::1") return true;
    const first = Number.parseInt(ip.split(":")[0] || "0", 16);
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 (ULA)
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 (link-local)
    if ((first & 0xff00) === 0xff00) return true; // ff00::/8 (multicast)
    if (ip.startsWith("64:ff9b:") || ip.startsWith("2002:")) return true; // NAT64 / 6to4: podem embrulhar IPv4 interno
    return false;
  }
  return true; // não é IP válido
}

// O DNS é resolvido AQUI e cada endereço é conferido antes de conectar (sem janela de DNS rebinding).
function guardedLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) {
      return callback(new Error("Endereço de destino não permitido."));
    }
    if (options?.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
}

// Configuração do transporte. Em produção é sempre o padrão (DNS conferido, só 443, TLS validado); os
// testes de integração substituem estes campos para falar com um servidor HTTPS local.
const transport = { lookup: guardedLookup, allowedPorts: new Set(["", "443"]), tlsOptions: {} };

function download(urlString, redirects = 0) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(urlString);
    } catch {
      return reject(new ToolError("URL da imagem inválida."));
    }
    if (url.protocol !== "https:") return reject(new ToolError("A URL da imagem precisa ser https."));
    if (url.username || url.password) return reject(new ToolError("URL com usuário/senha não é aceita."));
    if (!transport.allowedPorts.has(url.port)) return reject(new ToolError("Só a porta 443 é aceita."));
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (transport.lookup === guardedLookup && net.isIP(host) && isPrivateAddress(host)) return reject(new ToolError("Endereço de destino não permitido."));

    const request = https.request(
      url,
      { method: "GET", lookup: transport.lookup, timeout: TIMEOUT_MS, headers: { Accept: "image/*", "User-Agent": "MacroWeekBlog/1.0" }, ...transport.tlsOptions },
      (response) => {
        const status = response.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
          response.resume();
          if (redirects >= MAX_REDIRECTS) return reject(new ToolError("Redirecionamentos demais ao baixar a imagem."));
          let next;
          try {
            next = new URL(response.headers.location, url).toString();
          } catch {
            return reject(new ToolError("Redirecionamento inválido."));
          }
          return download(next, redirects + 1).then(resolve, reject);
        }
        if (status !== 200) {
          response.resume();
          return reject(new ToolError(`Não consegui baixar a imagem (HTTP ${status}).`));
        }
        const type = String(response.headers["content-type"] || "").toLowerCase();
        if (!type.startsWith("image/") || type.includes("svg")) {
          response.resume();
          return reject(new ToolError("O endereço não devolveu uma imagem aceita (JPEG, PNG, WebP ou AVIF)."));
        }
        const declared = Number(response.headers["content-length"] || 0);
        if (declared > MAX_DOWNLOAD_BYTES) {
          response.resume();
          return reject(new ToolError("A imagem passa de 8 MB. Envie uma versão menor."));
        }
        const chunks = [];
        let size = 0;
        response.on("data", (chunk) => {
          size += chunk.length;
          if (size > MAX_DOWNLOAD_BYTES) {
            request.destroy();
            reject(new ToolError("A imagem passa de 8 MB. Envie uma versão menor."));
          } else chunks.push(chunk);
        });
        response.on("end", () => resolve(Buffer.concat(chunks)));
        response.on("error", reject);
      },
    );
    request.on("timeout", () => request.destroy(new Error("timeout")));
    request.on("error", (error) => reject(error instanceof ToolError ? error : new ToolError(`Não consegui baixar a imagem: ${error.message}`)));
    request.end();
  });
}

// Ponto de substituição nos testes (a rede real não é usada lá).
const remote = { fetch: download };
const fetchRemote = (url) => remote.fetch(url);

// --- Compressão -------------------------------------------------------------------------------

async function encodeUnder(encode, limit) {
  let last;
  for (const quality of QUALITIES) {
    last = await encode(quality);
    if (last.length <= limit) return last;
  }
  return last; // não coube nem na menor qualidade: devolve a menor mesmo assim
}

async function processImage(buffer) {
  let metadata;
  try {
    metadata = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" }).metadata();
  } catch {
    throw new ToolError("Arquivo de imagem inválido ou grande demais (máx. 40 megapixels).");
  }
  if (!FORMATS.has(metadata.format)) throw new ToolError("Formato não aceito. Use JPEG, PNG, WebP ou AVIF (sem SVG nem GIF).");
  if ((metadata.pages || 1) > 1) throw new ToolError("Imagem animada não é aceita.");
  const w = metadata.width || 0;
  const h = metadata.height || 0;
  if (w < MIN_WIDTH || h < MIN_HEIGHT) throw new ToolError(`Imagem pequena demais (${w}x${h}). Use ao menos ${MIN_WIDTH}x${MIN_HEIGHT}, de preferência 1200x630 ou maior, na proporção 16:9.`);

  // rotate() aplica a orientação do EXIF; os metadados (EXIF, GPS) não são copiados para a saída.
  const base = () => sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS }).rotate();
  const sized = (width) => base().resize(width, Math.round((width * 630) / 1200), { fit: "cover", position: "attention" });
  const out = {};
  for (const width of [480, 800, 1200]) {
    out[`w${width}`] = await encodeUnder((quality) => sized(width).webp({ quality, effort: 5 }).toBuffer(), LIMITS[width]);
  }
  out.og = await encodeUnder((quality) => sized(1200).jpeg({ quality, mozjpeg: true }).toBuffer(), LIMITS.og);
  return {
    ...out,
    width: 1200,
    height: 630,
    sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
    bytes: out.w1200.length,
    source: { width: w, height: h, format: metadata.format, bytes: buffer.length },
  };
}

// --- Regras do conteúdo da imagem (declaradas pelo redator e conferidas no prompt) ---------------

// Negações valem só até a próxima vírgula: "sem texto, com logotipo" continua pedindo logotipo.
const STRIP_NEGATED = /\b(sem|nenhum[a]?|nada de|nem|nunca|não (?:inclua|use|coloque|ter)|without)\s+[^.,;\n]{0,60}/gi;
const REAL_PERSON_CUES = /\b(ator|atriz|celebridade|famos[oa]|influenciador[a]?|influencer|cantor[a]?|atleta (?:famos|conhecid)\w*|parecid[oa] com|semelhan(?:te|ça) (?:a|com)|lookalike|retrato de (?:um|uma) pessoa real|foto d[eoa] [A-ZÀ-Ú][a-zà-ú]+)\b/i;
const TEXT_CUES = /\b(texto|frase|mensagem|r[óo]tulo|tabela nutricional|logo(?:tipo)?|marca|legenda|slogan|escrit[oa]|letras?|palavras?|placa|cartaz|banner|caption|label)\b/i;

// O prompt precisa descrever uma cena fictícia, sem pessoas reais e sem texto na imagem.
function checkPrompt(prompt) {
  const positive = String(prompt || "").replace(STRIP_NEGATED, " ");
  if (REAL_PERSON_CUES.test(positive)) {
    throw new ToolError("O prompt parece se referir a uma pessoa real, ator, celebridade ou influenciador. As imagens do blog mostram pessoas fictícias, sem semelhança com ninguém real. Reescreva o prompt e gere outra imagem.");
  }
  if (TEXT_CUES.test(positive)) {
    throw new ToolError("O prompt pede texto, mensagem, rótulo ou marca dentro da imagem. A imagem não pode ter nenhum texto. Reescreva o prompt (inclua 'sem texto, sem letras, sem rótulos') e gere outra imagem.");
  }
}

module.exports = { fetchRemote, remote, transport, download, processImage, isPrivateAddress, checkPrompt, LIMITS };
