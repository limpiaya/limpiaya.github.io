document.addEventListener("DOMContentLoaded", () => {
  const banner = document.getElementById("invasiveBanner");
  const closeButton = document.getElementById("closeBanner");
  if (!banner || !closeButton) return;

  // El aviso no bloquea la navegación y solo reaparece en una sesión nueva.
  if (sessionStorage.getItem("limpiaya-banner-closed")) return;

  const closeBanner = () => {
    banner.classList.remove("opacity-100", "visible");
    banner.classList.add("opacity-0", "invisible");
    sessionStorage.setItem("limpiaya-banner-closed", "1");
  };

  window.setTimeout(() => {
    banner.classList.remove("opacity-0", "invisible");
    banner.classList.add("opacity-100", "visible");
  }, 7000);

  closeButton.addEventListener("click", closeBanner);
  banner.addEventListener("click", (event) => {
    if (event.target === banner) closeBanner();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && banner.classList.contains("visible")) closeBanner();
  });
});
