const STORAGE_KEY = "anon_id";
const VALID_ID = /^[\w-]{8,64}$/;

function generateId() {
  return crypto.randomUUID();
}

export function getAnonId() {
  let id = localStorage.getItem(STORAGE_KEY);
  if (!id || !VALID_ID.test(id)) {
    id = generateId();
    localStorage.setItem(STORAGE_KEY, id);
  }
  return id;
}

// A landing page repassa o id do visitante em ?aid= para ligar a visita ao cadastro.
export function adoptAnonIdFromUrl() {
  const aid = new URLSearchParams(window.location.search).get("aid");
  if (aid && VALID_ID.test(aid)) {
    localStorage.setItem(STORAGE_KEY, aid);
  }
}
