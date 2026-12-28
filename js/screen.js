// iOS 26 und 27 geben einer installierten App mit durchsichtiger Statusleiste zu wenig Höhe: Unten bleibt ein Streifen
// so hoch wie die Statusleiste, in den keine Seite zeichnen kann (WebKit-Fehler 313800 und 301994).
// Dann entfällt der eigene Abstand zum Home-Balken, sonst säße die Leiste doppelt so hoch.

export function isShort({ standalone, screenHeight, width, height, top }) {
  return standalone && height > width && top >= 20 && screenHeight - height >= 20;
}

export function watchScreen(report) {
  const probe = document.createElement('div');
  probe.className = 'insetProbe';
  document.body.append(probe);
  const measure = () => {
    const css = getComputedStyle(probe);
    const [top, bottom] = [parseFloat(css.paddingTop), parseFloat(css.paddingBottom)];
    const standalone = matchMedia('(display-mode: standalone)').matches || Boolean(navigator.standalone);
    document.documentElement.classList.toggle('short', isShort({ standalone, screenHeight: screen.height, width: innerWidth, height: innerHeight, top }));
    report(`Anzeige: ${innerWidth} × ${innerHeight} von ${screen.height}, Ränder ${top} und ${bottom}, ${standalone ? 'als App' : 'im Browser'}`);
  };
  measure();
  addEventListener('resize', measure);
  document.addEventListener('visibilitychange', measure);
}
