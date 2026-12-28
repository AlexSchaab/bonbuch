// Zeigt im Browser, wie die App auf den Home-Bildschirm kommt. In der installierten App bleibt das weg.
let prompt = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  prompt = e;
  dispatchEvent(new Event('installready'));
});

export function offerInstall($, hasReceipts) {
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (installed || localStorage.getItem('installLater')) return;
  const ua = navigator.userAgent;
  const apple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const hide = () => { $('install').hidden = true; };

  if (apple) {
    $('installText').textContent = 'Tippe in Safari auf „Teilen“, je nach Einstellung erst auf die drei Punkte neben der Adresse. Wähle dann „Zum Home-Bildschirm“.';
    $('installData').hidden = !hasReceipts;
    $('install').hidden = false;
  } else if (/Android/.test(ua)) {
    $('installText').textContent = 'Öffne das Menü des Browsers und wähle „App installieren“ oder „Zum Startbildschirm hinzufügen“.';
    $('install').hidden = false;
  }
  const ready = () => {
    if (!prompt || localStorage.getItem('installLater')) return;
    $('installText').textContent = 'Dann startet sie wie jede andere App und funktioniert auch ohne Internet.';
    $('installNow').hidden = false;
    $('install').hidden = false;
  };
  ready();
  addEventListener('installready', ready);
  addEventListener('appinstalled', hide);
  $('installNow').onclick = async () => {
    const { outcome } = await prompt.prompt();
    // Der Browser erlaubt jede Anfrage nur einmal.
    prompt = null;
    $('installNow').hidden = true;
    if (outcome === 'accepted') hide();
    else $('installText').textContent = 'Du kannst sie später über das Menü des Browsers installieren.';
  };
  $('installLater').onclick = () => { localStorage.setItem('installLater', '1'); hide(); };
}
