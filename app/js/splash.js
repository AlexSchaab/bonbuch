// Läuft vor dem ersten Bild: Die Startanimation kommt nur einmal je Start, nicht bei jedem Neuladen.
try {
  if (sessionStorage.getItem('started')) document.documentElement.classList.add('started');
  sessionStorage.setItem('started', '1');
} catch { /* ohne Speicher läuft sie eben jedes Mal */ }
document.addEventListener('DOMContentLoaded', () => {
  const splash = document.getElementById('splash');
  splash.addEventListener('click', () => splash.remove());
  setTimeout(() => splash.remove(), 2100);
});
