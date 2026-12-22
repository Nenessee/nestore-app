// Partagé par la caisse (index.html), le dashboard et l'espace dépôt : prix, dates, fenêtres.
//
// Prix : nvEur(1190) = « 1 190,00 € ». nvEur(1190, 0) pour un total arrondi à l'euro.
// Date : nvDate('2026-12-22') = « 22/12/2026 ». Un texte qui n'est pas une date ISO est rendu tel quel.
(function () {
  window.nvEur = (n, dec = 2) => {
    const v = parseFloat(n);
    return Number.isFinite(v) ? v.toLocaleString('fr-FR', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + '\u00a0€' : '—';
  };
  window.nvDate = (d) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(String(d == null ? '' : d));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(d == null ? '' : d);
  };
})();

// Fenêtres de confirmation, de message et de saisie au style de l'app.
//
//   if (!(await nvConfirm('Question ?\n\nDétail', { ok: 'Supprimer', danger: true }))) return;
//   await nvAlert('Titre\n\nDétail');
//   const v = await nvPrompt('Libellé', 'valeur de départ');   // null si annulé
//
// Le premier paragraphe du texte devient le titre. Le texte n'est jamais lu comme du HTML.
// <dialog> natif : focus gardé dans la fenêtre, Échap pour annuler, au-dessus de tout le reste.
(function () {
  const CSS = `
  dialog.nv-dlg { box-sizing:border-box; width:min(400px, calc(100vw - 32px)); max-height:calc(100dvh - 48px); margin:auto; padding:22px; overflow:auto;
    border:0; border-radius:20px; background:var(--surface, var(--n-surface)); color:var(--text, var(--n-ink)); box-shadow:var(--shadow-lg, var(--n-shadow-pop)); font-family:inherit; }
  dialog.nv-dlg::backdrop { background:rgba(0,0,0,.45); }
  dialog.nv-dlg h2 { margin:0; font-size:18px; font-weight:700; line-height:1.3; letter-spacing:-.01em; overflow-wrap:anywhere; white-space:pre-line; }
  dialog.nv-dlg p { margin:8px 0 0; font-size:15px; line-height:1.5; color:var(--text-muted, var(--n-ink-3)); white-space:pre-line; overflow-wrap:anywhere; }
  dialog.nv-dlg input { box-sizing:border-box; width:100%; min-height:46px; margin-top:14px; padding:0 14px; border:0; border-radius:12px; background:var(--fill, var(--n-fill)); color:var(--text, var(--n-ink)); font:inherit; font-size:16px; }
  dialog.nv-dlg .nv-dlg-row { display:flex; gap:10px; margin-top:20px; }
  dialog.nv-dlg button { flex:1; min-height:46px; padding:8px 14px; border:0; border-radius:999px; background:var(--fill, var(--n-fill)); color:var(--text, var(--n-ink)); font:inherit; font-size:15px; font-weight:600; cursor:pointer; }
  dialog.nv-dlg button.nv-ok { background:var(--text, var(--n-ink)); color:var(--surface, var(--n-surface)); }
  dialog.nv-dlg button.nv-ok.nv-danger { background:var(--accent, var(--n-bad)); color:var(--on-tint, var(--n-btn-ink)); }
  dialog.nv-dlg button:focus-visible, dialog.nv-dlg input:focus-visible { outline:3px solid var(--info, #0a63c9); outline-offset:2px; }
  @media (prefers-reduced-motion: no-preference) { dialog.nv-dlg[open] { animation:nv-dlg-in .18s ease-out; } @keyframes nv-dlg-in { from { opacity:0; transform:scale(.97); } } }`;

  function open(kind, text, opts) {
    const s = String(text == null ? '' : text);
    const cut = s.indexOf('\n\n');
    const title = cut < 0 ? s : s.slice(0, cut), body = cut < 0 ? '' : s.slice(cut + 2);
    if (!window.HTMLDialogElement || !HTMLDialogElement.prototype.showModal) { // navigateur trop ancien
      return Promise.resolve(kind === 'confirm' ? window.confirm(s) : kind === 'prompt' ? window.prompt(s, opts.value) : window.alert(s));
    }
    if (!document.getElementById('nvDlgCss')) {
      const st = document.createElement('style'); st.id = 'nvDlgCss'; st.textContent = CSS; document.head.appendChild(st);
    }
    return new Promise(resolve => {
      const d = document.createElement('dialog');
      d.className = 'nv-dlg';
      const h = document.createElement('h2'); h.id = 'nvDlgT' + Date.now() + Math.random().toString(36).slice(2); h.textContent = title; d.appendChild(h);
      d.setAttribute('aria-labelledby', h.id);
      if (body) { const p = document.createElement('p'); p.textContent = body; d.appendChild(p); }
      const form = document.createElement('form'); form.method = 'dialog'; d.appendChild(form);
      let input = null;
      if (kind === 'prompt') {
        input = document.createElement('input'); input.value = opts.value == null ? '' : opts.value;
        input.setAttribute('aria-labelledby', h.id); input.autocomplete = 'off'; form.appendChild(input);
      }
      const row = document.createElement('div'); row.className = 'nv-dlg-row'; form.appendChild(row);
      let result = false;
      const ok = document.createElement('button');
      ok.type = 'submit'; ok.className = 'nv-ok' + (opts.danger ? ' nv-danger' : ''); ok.textContent = opts.ok || (kind === 'alert' ? 'OK' : 'Confirmer');
      let no = null;
      if (kind !== 'alert') {
        no = document.createElement('button'); no.type = 'button'; no.textContent = opts.cancel || 'Annuler';
        no.addEventListener('click', () => d.close()); row.appendChild(no);
      }
      row.appendChild(ok);
      form.addEventListener('submit', () => { result = true; });
      // Les raccourcis clavier de la page (Entrée, Échap…) ne doivent pas réagir derrière la fenêtre.
      d.addEventListener('keydown', e => e.stopPropagation());
      d.addEventListener('close', () => { d.remove(); resolve(kind === 'prompt' ? (result ? input.value : null) : result); });
      document.body.appendChild(d);
      d.showModal();
      // Confirmation : Annuler a le focus. Une scanette qui envoie « Entrée » ne valide donc rien.
      if (input) { input.focus(); input.select(); } else (no || ok).focus();
    });
  }
  window.nvConfirm = (text, opts) => open('confirm', text, opts || {});
  window.nvAlert = (text) => open('alert', text, {});
  window.nvPrompt = (text, value, opts) => open('prompt', text, Object.assign({ value }, opts || {}));
})();
