// Asistente financiero (chat con IA sobre el último análisis)
(function () {
  const el = (id) => document.getElementById(id);
  const CHIPS = ['¿Por qué mi flujo mensual está así?', '¿Qué debería hacer primero?', '¿Cuánto necesito vender para llegar al punto de equilibrio?', '¿Qué pasaría si subo mis precios 5%?'];
  const history = [];
  let started = false, busy = false;

  function bubble(role, html) {
    const d = document.createElement('div');
    d.className = 'bubble ' + role;
    d.innerHTML = html;
    el('chatBox').appendChild(d);
    el('chatBox').scrollTop = el('chatBox').scrollHeight;
    return d;
  }

  async function send(text) {
    if (busy) return;
    const q = text.trim();
    if (!q) return;
    busy = true;
    el('chatSend').disabled = true;
    showMsg(el('chatMsg'), '');
    bubble('user', esc(q));
    const wait = bubble('assistant pending', 'Pensando…');
    try {
      const r = await api('/api/chat', { method: 'POST', body: { message: q, history: history.slice(-10) } });
      wait.className = 'bubble assistant';
      wait.innerHTML = renderMarkdown(r.reply);
      history.push({ role: 'user', content: q }, { role: 'assistant', content: r.reply });
    } catch (err) {
      wait.remove();
      showMsg(el('chatMsg'), err.message);
    }
    busy = false;
    el('chatSend').disabled = false;
    el('chatBox').scrollTop = el('chatBox').scrollHeight;
    el('chatInput').focus();
  }

  el('chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = el('chatInput').value;
    el('chatInput').value = '';
    send(v);
  });

  window.tabHooks.c = () => {
    if (started) return;
    started = true;
    if (!window.appState.config.ai) {
      el('chatBox').innerHTML = '';
      showMsg(el('chatMsg'), 'El asistente con IA no está activado en este sitio. Pídele al administrador que configure la clave de IA.');
      el('chatInput').disabled = true; el('chatSend').disabled = true;
      return;
    }
    bubble('assistant', 'Hola, soy tu asistente de Finanzia. Pregúntame sobre tus números: flujo, deuda, precios, qué hacer primero… Respondo con base en tu último análisis.');
    el('chatChips').innerHTML = CHIPS.map((c) => `<button class="chip" type="button">${esc(c)}</button>`).join('');
    el('chatChips').querySelectorAll('.chip').forEach((b) => { b.onclick = () => send(b.textContent); });
  };
})();
