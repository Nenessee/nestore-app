// Scan de codes-barres par la caméra, partagé par la caisse (index.html) et le dashboard.
//
//   nvScan.start({ el, onCode, onStatus, onStop })   ouvre la caméra dans l'élément `el`
//   nvScan.stop()                                    ferme la caméra, sans risque à tout moment
//
// Une seule caméra à la fois. html5-qrcode refuse stop() pendant le démarrage (exception
// synchrone) : la caméra restait alors allumée et l'écran bloqué. Ici, chaque ouverture est une
// session jetable avec son propre conteneur, qu'on peut abandonner à n'importe quel moment.
(function () {
  const LIB = 'assets/html5-qrcode.min.js';
  // La librairie analyse l'image à la taille AFFICHÉE (~340 px sur un téléphone) : trop peu pour
  // lire un code-barres qui n'occupe pas presque toute la largeur. On l'affiche donc plus grand,
  // puis on réduit visuellement.
  const ANALYSE_PX = 1100;
  // Même code encore devant la caméra : ignoré tant qu'il n'a pas disparu ce temps-là.
  const REPEAT_MS = 3000;

  let current = null; // session ouverte
  let seq = 0;
  let libPromise = null;

  function loadLib() {
    if (window.Html5Qrcode) return Promise.resolve();
    if (!libPromise) {
      libPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = LIB;
        s.onload = resolve;
        s.onerror = () => { libPromise = null; s.remove(); reject(new Error('lib')); };
        document.head.appendChild(s);
      });
    }
    return libPromise;
  }

  function errorText(e) {
    const t = String((e && (e.name + ' ' + e.message)) || '') + ' ' + String(e);
    if (/\blib\b/.test(t)) return 'Module de scan non chargé : vérifie la connexion et réessaie';
    if (/NotAllowed|Permission/i.test(t)) return 'Accès à la caméra refusé : autorise-la dans les réglages du navigateur';
    if (/NotReadable|TrackStart|AbortError/i.test(t)) return 'Caméra déjà utilisée par une autre application';
    if (/NotFound|DevicesNotFound/i.test(t)) return 'Aucune caméra trouvée sur cet appareil';
    return 'Impossible d\'accéder à la caméra';
  }

  function stopTracks(host) {
    host.querySelectorAll('video').forEach(v => {
      if (v.srcObject) v.srcObject.getTracks().forEach(t => t.stop());
    });
  }

  function release(s) {
    s.dead = true;
    if (s.sizer) s.sizer.disconnect();
    // stop() n'est accepté qu'une fois la caméra démarrée ; sinon on coupe le flux directement,
    // et start() coupe celui qui arriverait après coup.
    try { s.qr.stop().catch(() => stopTracks(s.host)); } catch (_) { stopTracks(s.host); }
    s.frame.remove();
  }

  function open(opts) {
    const s = { opts, dead: false, lastCode: null, lastSeen: 0 };
    s.frame = document.createElement('div');
    s.frame.style.cssText = 'position:relative;overflow:hidden;width:100%;';
    s.host = document.createElement('div');
    s.host.id = 'nvScanHost' + (++seq);
    s.frame.appendChild(s.host);
    opts.el.replaceChildren(s.frame);
    opts.el.style.display = 'block';

    const width = opts.el.clientWidth || 300;
    const zoom = Math.max(1, ANALYSE_PX / width);
    s.host.style.cssText = `width:${Math.round(width * zoom)}px;transform:scale(${1 / zoom});transform-origin:0 0;`;
    s.sizer = new ResizeObserver(() => { s.frame.style.height = s.host.offsetHeight / zoom + 'px'; });
    s.sizer.observe(s.host);

    const F = Html5QrcodeSupportedFormats;
    s.qr = new Html5Qrcode(s.host.id, {
      formatsToSupport: [F.EAN_13, F.EAN_8, F.CODE_128, F.CODE_39, F.UPC_A, F.UPC_E, F.QR_CODE, F.ITF],
      verbose: false
    });
    s.started = s.qr.start(
      { facingMode: 'environment' },
      {
        fps: 15,
        disableFlip: true, // pas d'image miroir avec la caméra arrière : deux fois moins de calcul
        qrbox: (w, h) => ({ width: Math.max(50, Math.round(w * 0.92)), height: Math.max(50, Math.round(h * 0.45)) }),
        aspectRatio: 16 / 9,
        videoConstraints: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }
      },
      (code) => {
        if (s.dead) return;
        const now = Date.now();
        const repeat = code === s.lastCode && now - s.lastSeen < REPEAT_MS;
        s.lastCode = code; s.lastSeen = now;
        if (!repeat) opts.onCode(code);
      },
      () => {}
    );
    return s;
  }

  function fail(s, text) {
    if (current !== s) return;
    current = null;
    if (s.host) release(s);
    s.opts.onStop(text);
  }

  async function start(opts) {
    stop();
    const ticket = current = { opts, dead: false };
    opts.onStatus('Démarrage de la caméra...');
    let s = ticket;
    try {
      await loadLib();
      if (current !== ticket) return;
      s = current = open(opts);
      await s.started;
      if (s.dead) { release(s); return; } // abandonnée pendant la demande d'autorisation
      const video = s.host.querySelector('video');
      const track = video && video.srcObject && video.srcObject.getVideoTracks()[0];
      // Appel entrant, autre application… : le système coupe la caméra sans prévenir la page.
      if (track) track.addEventListener('ended', () => {
        if (!document.hidden) fail(s, 'Caméra interrompue : relance le scan');
      });
      opts.onStatus('Pointe la caméra sur un code-barres...');
    } catch (e) {
      if (current === s) fail(s, errorText(e));
      else if (s.host) stopTracks(s.host);
    }
  }

  // Ferme la caméra. onStop() remet l'écran de l'appelant dans son état de départ.
  function stop() {
    const s = current;
    resumeOpts = null;
    if (!s) return;
    current = null;
    if (s.host) release(s);
    s.opts.onStop();
  }

  // Téléphone verrouillé ou changement d'application : iOS fige l'image et ne la relance pas.
  // On ferme en partant et on rouvre au retour.
  let resumeOpts = null;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (!current) return;
      const opts = current.opts;
      stop();
      resumeOpts = opts;
    } else if (resumeOpts) {
      const opts = resumeOpts;
      resumeOpts = null;
      if (opts.el.isConnected && opts.el.parentElement.offsetParent !== null) (opts.onResume || start)(opts);
    }
  });

  window.nvScan = { start, stop, preload: () => loadLib().catch(() => {}), get active() { return !!current; } };
})();
