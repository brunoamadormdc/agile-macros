// Destino pós-login vindo de ?redirect=: só caminhos internos (evita redirecionamento aberto).
export function safeRedirect(value) {
  const path = Array.isArray(value) ? value[0] : value;
  return typeof path === 'string' && path.startsWith('/') && !path.startsWith('//') && !path.includes('\\') ? path : null;
}
