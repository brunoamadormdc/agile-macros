// Aplica o tema salvo antes da primeira pintura (evita flash de cor).
// Arquivo externo (e não inline) para que a CSP não precise de 'unsafe-inline' em script-src.
(function () {
  var light = localStorage.getItem("theme") === "light";
  var root = document.documentElement;
  root.classList.toggle("dark-mode", !light);
  root.style.backgroundColor = light ? "#f8fafc" : "#0f172a";
  document.querySelector('meta[name="theme-color"]').setAttribute("content", light ? "#f8fafc" : "#0f172a");
})();
