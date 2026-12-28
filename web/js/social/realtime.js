/* ──────────────────────────────────────────────────────────────────────────
   MOETIFY · social/realtime.js — socket.io connection to Agora
   Connect shape matches docs/MANIFEST.md §4:
     io(origin, { auth: { token }, query: { projectId } })
   ────────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const SERVER_EVENTS = [
    'message:created', 'message:updated', 'message:deleted', 'message:removed', 'message:reaction',
    'thread:reply_count', 'typing:start', 'typing:stop', 'member:joined', 'member:left',
    'conversation:updated', 'conversation:deleted', 'conversation:created', 'notification:created',
  ];

  const subs = {};
  function on(evt, fn) {
    (subs[evt] = subs[evt] || []).push(fn);
    return () => { const a = subs[evt]; if (!a) return; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); };
  }
  function emit(evt, data) {
    (subs[evt] || []).slice().forEach((fn) => { try { fn(data); } catch (e) { console.error('[social rt]', e); } });
  }

  let socket = null;
  let state = 'idle';           // idle | connecting | connected | error
  const joined = new Set();

  function setState(next, detail) {
    if (state === next && !detail) return;
    state = next;
    emit('status', { state, detail: detail || '' });
  }

  function disconnect() {
    if (socket) {
      try { socket.removeAllListeners(); socket.disconnect(); } catch (e) {}
      socket = null;
    }
    joined.clear();
    if (state !== 'idle') setState('idle');
  }

  function connect() {
    if (!SocialAPI.isSignedIn() || !SocialConfig.isConfigured()) { disconnect(); return; }
    if (typeof window.io !== 'function') { setState('error', 'Realtime library missing'); return; }
    disconnect();
    const s = SocialAPI.getSession();
    setState('connecting');
    let sock;
    try {
      sock = window.io(SocialConfig.socketUrl(), {
        auth: { token: s.accessToken },
        query: { projectId: SocialConfig.get().projectId },
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionDelay: 900,
        reconnectionDelayMax: 9000,
        timeout: 12000,
      });
    } catch (e) {
      setState('error', 'Could not open the realtime connection');
      return;
    }
    socket = sock;
    sock.on('connect', () => {
      if (socket !== sock) return;
      setState('connected');
      /* re-join conversation rooms after a reconnect */
      joined.forEach((id) => { try { sock.emit('join:conversation', { conversationId: id }); } catch (e) {} });
    });
    sock.on('disconnect', (reason) => {
      if (socket !== sock) return;
      setState('connecting', String(reason || ''));
    });
    sock.on('connect_error', (err) => {
      if (socket !== sock) return;
      const msg = String((err && err.message) || 'connect error');
      setState('error', msg);
      /* an expired token is the one error worth reacting to: refresh, then retry */
      if (/unauthorized|expired|jwt|token/i.test(msg) && SocialAPI.isSignedIn()) {
        SocialAPI.refresh().then(() => {
          if (socket === sock && sock.auth) {
            sock.auth.token = SocialAPI.getSession().accessToken;
            try { sock.connect(); } catch (e) {}
          }
        }).catch(() => {});
      }
    });
    SERVER_EVENTS.forEach((name) => {
      sock.on(name, (payload) => { if (socket === sock) emit(name, payload); });
    });
  }

  /** Subscribe the socket to a conversation's room (typing events live there). */
  function joinConversation(id) {
    if (!id) return;
    joined.add(id);
    if (socket && socket.connected) { try { socket.emit('join:conversation', { conversationId: id }); } catch (e) {} }
  }
  function leaveConversation(id) {
    if (!id) return;
    joined.delete(id);
    if (socket && socket.connected) { try { socket.emit('leave:conversation', { conversationId: id }); } catch (e) {} }
  }
  function typing(conversationId, isTyping) {
    if (!socket || !socket.connected || !conversationId) return;
    try { socket.emit(isTyping ? 'typing:start' : 'typing:stop', { conversationId }); } catch (e) {}
  }

  /* session changes drive the connection lifecycle */
  SocialAPI.on('session', (ev) => {
    if (ev && ev.reason === 'refresh') {
      if (socket && socket.auth) { socket.auth.token = SocialAPI.getSession().accessToken; }
      return;
    }
    if (SocialAPI.isSignedIn()) connect(); else disconnect();
  });

  window.SocialRT = {
    on, connect, disconnect, joinConversation, leaveConversation, typing,
    get state() { return state; },
    get connected() { return !!(socket && socket.connected); },
  };
})();
