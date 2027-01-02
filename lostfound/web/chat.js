(() => {
  // Our own little robot face
  const bot = size => `<svg width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
    <path d="M32 6v10" stroke="#3446dd" stroke-width="4"/><circle cx="32" cy="6" r="5" fill="#3446dd"/>
    <rect x="6" y="15" width="52" height="42" rx="16" fill="#3446dd"/>
    <rect x="13" y="23" width="38" height="25" rx="10" fill="#fff"/>
    <circle class="eye" cx="24" cy="33" r="4" fill="#3446dd"/><circle class="eye" cx="40" cy="33" r="4" fill="#3446dd"/>
    <path d="M27 41q5 4 10 0" stroke="#3446dd" stroke-width="2.5" fill="none" stroke-linecap="round"/></svg>`;

  document.body.insertAdjacentHTML('beforeend', `
    <style>
      #chatOpen{position:fixed;right:16px;bottom:16px;z-index:40;border:0;border-radius:50%;background:#fff;padding:8px;box-shadow:0 8px 24px #0003;cursor:pointer;animation:bob 2.5s ease-in-out infinite}
      #chatBox{position:fixed;right:16px;bottom:104px;z-index:40;width:min(360px,92vw);background:#fff;border:1px solid var(--border);border-radius:18px;box-shadow:0 12px 36px #0003;overflow:hidden}
      #chatBox[hidden]{display:none}
      .chead{display:flex;align-items:center;gap:10px;background:var(--primary);color:#fff;padding:10px 12px}
      .chead svg{background:#fff;border-radius:50%;padding:3px}
      #chatLog{height:min(330px,50vh);overflow-y:auto;padding:12px;background:var(--bg)}
      .msg{width:fit-content;max-width:85%;margin:6px 0;padding:8px 12px;border-radius:14px;background:#fff;animation:pop .25s}
      .msg.me{margin-left:auto;background:var(--primary);color:#fff}
      .msg img{width:100%;height:110px;object-fit:contain}
      .chips{display:flex;flex-wrap:wrap;gap:6px;padding:8px 12px}
      .chips button{border:1px solid var(--primary);background:#fff;color:var(--primary);border-radius:20px;padding:5px 10px;cursor:pointer}
      .eye{animation:blink 4s infinite;transform-origin:center;transform-box:fill-box}
      @keyframes bob{50%{transform:translateY(-6px)}}
      @keyframes pop{from{opacity:0;transform:translateY(8px)}}
      @keyframes blink{94%{transform:scaleY(.1)}}
    </style>
    <button id="chatOpen" aria-label="Open FindIt Assistant">${bot(56)}</button>
    <div id="chatBox" hidden>
      <div class="chead">${bot(40)}<div><b>FindIt Assistant</b><br><small>Tell me what you lost</small></div></div>
      <div id="chatLog"></div>
      <div class="chips">
        <button data-q="I lost my bottle">🍶 Bottle</button>
        <button data-q="I lost my ID card">🪪 ID card</button>
        <button data-q="I lost my keys">🔑 Keys</button>
        <button data-q="I lost my wallet">👛 Wallet</button>
      </div>
      <form id="chatForm" style="display:flex;gap:6px;padding:0 12px 12px">
        <input id="chatText" maxlength="300" placeholder="Describe your lost item" style="flex:1;min-width:0;padding:8px;border:1px solid var(--border);border-radius:8px">
        <button type="button" id="chatMic" class="btn btn-ghost btn-sm" aria-label="Speak">🎤</button>
        <button class="btn btn-primary btn-sm">Send</button>
      </form>
    </div>`);

  const box = $('chatBox'), log = $('chatLog');
  let messages = [], asked = '', owner = null, busy = false;

  const say = (html, cls = '') => {
    log.insertAdjacentHTML('beforeend', `<div class="msg ${cls}">${html}</div>`);
    log.scrollTop = log.scrollHeight;
    return log.lastElementChild;
  };
  const reset = () => { messages = []; asked = ''; log.innerHTML = ''; say('Hi! 👋 What did you lose? Tap a button or type it.'); };

  $('chatOpen').onclick = () => {
    if (!state.token) return toast('Please log in to use the assistant', true);
    if (owner !== state.token) { owner = state.token; reset(); }
    box.hidden = !box.hidden;
  };

  async function send(text) {
    if (!text || busy) return;
    busy = true;
    say(esc(text), 'me');
    messages = [...messages, text].slice(-6);
    const typing = say('Searching… 🔍');
    try {
      const data = await api('/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, asked }) });
      if (!data.done) {
        asked = data.question;
        say(esc(data.question));
      } else if (!data.items.length) {
        say('No match yet. Add colour or place, or post it as lost.<br><button class="btn btn-ghost btn-sm" data-new>New search</button>');
      } else {
        say('I found these:');
        data.items.forEach(it => {
          itemCache[it.ID] = it;
          const found = it.type === 'found';
          const mine = state.user && state.user.id === it.user_id;
          const claim = mine ? '<small>Your post</small>'
            : it.my_claim ? `<small>Claim ${esc(it.my_claim)}</small>`
            : `<button class="btn btn-primary btn-sm" data-claim="${it.ID}">${found ? 'This is mine' : 'I found this'}</button>`;
          say((it.image_url ? `<img src="${esc(it.image_url)}" alt="">` : '') +
            `<b>${esc(it.title)}</b> (${found ? 'Found' : 'Lost'})<br>${esc(it.description)}<br>📍 ${esc(it.location)}<br>` +
            `<button class="btn btn-ghost btn-sm" data-show="${it.ID}">Show on page</button> ${claim}`);
        });
      }
      if (data.done) { messages = []; asked = ''; } // next message starts a new search
    } catch (err) { say(esc(err.message)); }
    typing.remove();
    busy = false;
  }

  $('chatForm').onsubmit = e => {
    e.preventDefault();
    if (busy) return;
    const text = $('chatText').value.trim();
    $('chatText').value = '';
    send(text);
  };
  // Voice input (uses the browser's speech recognition)
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mic = $('chatMic');
  if (!Speech) mic.hidden = true;
  else {
    const rec = new Speech();
    rec.lang = 'en-IN';
    let listening = false;
    mic.onclick = () => {
      if (listening) return rec.stop();
      rec.start();
      listening = true;
      mic.textContent = '⏹';
    };
    rec.onresult = e => { $('chatText').value = e.results[0][0].transcript; };
    rec.onerror = () => toast('Could not hear you. Check mic permission.', true);
    rec.onend = () => { listening = false; mic.textContent = '🎤'; };
  }

  box.querySelector('.chips').onclick = e => {
    const q = e.target.dataset.q;
    if (q) { reset(); send(q); }
  };

  log.onclick = e => {
    const d = e.target.dataset;
    if ('new' in d) return reset();
    if (d.claim) { box.hidden = true; return openClaim(d.claim); }
    if (d.show) {
      box.hidden = true;
      state.type = '';
      document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', !t.dataset.type));
      $('fQ').value = itemCache[d.show].title;
      $('fCategory').value = '';
      $('fLocation').value = '';
      showView('app');
      setTimeout(() => $('grid').scrollIntoView({ behavior: 'smooth' }), 400);
    }
  };
})();