document.addEventListener("DOMContentLoaded", async () => {
  const container = document.getElementById("tiktok-container");
  if (!container) return;

  try {
    const response = await fetch("/data/videos.json");
    if (!response.ok) throw new Error("No fue posible cargar los videos");
    const data = await response.json();

    data.videos
      .filter((video) => /^\d{10,25}$/.test(String(video.id)))
      .forEach((video, index) => {
        const slide = document.createElement("div");
        slide.className = "video-slide p-6";
        slide.innerHTML = `<div class="w-full max-w-md rounded-2xl bg-gray-900 p-8 text-center text-white"><h2 class="mb-4 text-2xl font-bold">Conoce nuestros servicios</h2><p class="mb-6">Video ${index + 1}</p><button type="button" class="load-video rounded-full bg-secondary px-6 py-3 font-semibold">Reproducir video</button><p class="mt-4 text-sm text-gray-300">El video se carga desde TikTok solo cuando lo solicitas.</p></div>`;
        slide.querySelector("button").addEventListener("click", (event) => {
          const frame = document.createElement("iframe");
          frame.src = `https://www.tiktok.com/embed/v2/${video.id}`;
          frame.title = `Video ${index + 1} de Limpiaya`;
          frame.className = "tiktok-video";
          frame.loading = "lazy";
          frame.referrerPolicy = "strict-origin-when-cross-origin";
          frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-presentation");
          frame.allowFullscreen = true;
          event.currentTarget.replaceWith(frame);
        });
        container.appendChild(slide);
      });
  } catch (error) {
    const message = document.createElement("p");
    message.className = "p-8 text-center text-white";
    message.textContent = "Por ahora no fue posible cargar los videos. Puedes conocer nuestros servicios en la sección anterior.";
    container.appendChild(message);
  }
});
