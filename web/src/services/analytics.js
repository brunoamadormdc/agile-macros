import api from "./api";
import { getAnonId } from "../utils/anonId";

// Analytics nunca pode quebrar o app: falhas são ignoradas.
export function trackEvent(name, props = {}) {
  return api
    .post("/api/events", { name, anonId: getAnonId(), props })
    .catch(() => {});
}
