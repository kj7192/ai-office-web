/* AI 비서실 대시보드 — 로그인 게이트, 비서실 지시, 에이전트 채팅방 */
(function () {
  'use strict';

  const CFG = window.AI_OFFICE_CONFIG || {};
  const KEYS = {
    session: 'aiOffice.session.v1',
    mode: 'aiOffice.chatMode.v1',
    turns: 'aiOffice.meetingTurns.v1',
    cleared: 'aiOffice.clearedAt.v1'
  };
  const MEETING_HEADER = /^\[자동 회의\s+(\d+)\s*\/\s*(\d+)\]\s*주제:\s*([\s\S]*)$/;
  const AGENTS = {
    muse: { label: '메타 뮤즈', short: '메타 뮤즈', emoji: '🧠', className: 'msg--muse' },
    pickle: { label: '피클 AI', short: '피클AI', emoji: '🥒', className: 'msg--pickle' }
  };

  const state = {
    api: null,
    session: null,
    tab: 'office',
    target: 'web',
    feedItems: [],
    chatMode: 'single',
    meetingTurns: 4,
    clearedAt: null,
    ackedIds: new Set(),
    ackQueue: [],
    ackTimer: null,
    sendingOffice: false,
    sendingChat: false,
    fetchingFeed: false,
    forceScroll: false,
    timers: { office: null, chat: null, expiry: null },
    toastTimer: null
  };

  let els = {};

  /* ------------------------------------------------------------- utilities */
  function byId(id) { return document.getElementById(id); }

  function storageGet(area, key) {
    try { return window[area].getItem(key); } catch (error) { return null; }
  }

  function storageSet(area, key, value) {
    try { window[area].setItem(key, value); } catch (error) { /* private mode */ }
  }

  function storageRemove(area, key) {
    try { window[area].removeItem(key); } catch (error) { /* ignore */ }
  }

  function agentKey(source) { return source === 'pickle' ? 'pickle' : 'muse'; }
  function agentFor(source) { return AGENTS[agentKey(source)]; }

  function humanizeMeetingMessage(text) {
    const value = String(text || '');
    const lines = value.split('\n');
    const match = lines[0].trim().match(MEETING_HEADER);
    if (!match) return value.trim();
    const rest = lines.slice(1).join('\n').trim();
    return rest || match[3].trim();
  }

  function formatTime(iso) {
    const date = new Date(iso);
    if (isNaN(date.getTime())) return '';
    return date.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  }

  function dayKey(iso) {
    const date = new Date(iso);
    if (isNaN(date.getTime())) return '';
    return date.getFullYear() + '-' + (date.getMonth() + 1) + '-' + date.getDate();
  }

  function dayLabel(iso) {
    const date = new Date(iso);
    const today = new Date();
    const yesterday = new Date(today.getTime() - 86400000);
    if (dayKey(iso) === dayKey(today.toISOString())) return '오늘';
    if (dayKey(iso) === dayKey(yesterday.toISOString())) return '어제';
    return date.getFullYear() + '년 ' + (date.getMonth() + 1) + '월 ' + date.getDate() + '일';
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function toast(message) {
    if (!message) return;
    els.toast.textContent = message;
    els.toast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { els.toast.hidden = true; }, 3400);
  }

  /* ------------------------------------------------------------- boot */
  document.addEventListener('DOMContentLoaded', init);

  function init() {
    cacheElements();
    bindEvents();

    const missing = [];
    if (!CFG.GOOGLE_CLIENT_ID) missing.push('GOOGLE_CLIENT_ID — Google Cloud OAuth 웹 클라이언트 ID');
    if (!CFG.RELAY_URL) missing.push('RELAY_URL — Render에 배포한 릴레이 주소');
    if (missing.length) {
      showSetup(missing);
      return;
    }

    state.api = new window.RelayApi({
      baseUrl: String(CFG.RELAY_URL).replace(/\/+$/, ''),
      getToken: function () { return state.session ? state.session.token : null; }
    });

    restoreSession();
  }

  function cacheElements() {
    els = {
      loginScreen: byId('login-screen'),
      setupScreen: byId('setup-screen'),
      app: byId('app'),
      gsiButton: byId('gsi-button'),
      loginError: byId('login-error'),
      setupMissing: byId('setup-missing'),
      accountEmail: byId('account-email'),
      logout: byId('logout-button'),
      tabButtons: Array.prototype.slice.call(document.querySelectorAll('.tab')),
      panels: { office: byId('tab-office'), chat: byId('tab-chat') },
      officeForm: byId('office-form'),
      officeInput: byId('office-input'),
      officeSend: byId('office-send'),
      officeCounter: byId('office-counter'),
      officeStatus: byId('office-status'),
      officeThread: byId('office-thread'),
      officeEmpty: byId('office-empty'),
      officePending: byId('office-pending'),
      targetButtons: Array.prototype.slice.call(document.querySelectorAll('.seg')),
      chatLog: byId('chat-log'),
      chatStatus: byId('chat-status'),
      chatForm: byId('chat-form'),
      chatInput: byId('chat-input'),
      chatSend: byId('chat-send'),
      modeButtons: Array.prototype.slice.call(document.querySelectorAll('.mode')),
      turnPills: byId('turn-pills'),
      pillButtons: Array.prototype.slice.call(document.querySelectorAll('.pill')),
      modeHint: byId('mode-hint'),
      chatClear: byId('chat-clear'),
      chatRestore: byId('chat-restore'),
      toast: byId('toast')
    };
  }

  function bindEvents() {
    els.tabButtons.forEach(function (button) {
      button.addEventListener('click', function () { setTab(button.dataset.tab); });
    });

    els.logout.addEventListener('click', function () {
      logout('로그아웃했어요.');
    });

    els.targetButtons.forEach(function (button) {
      button.addEventListener('click', function () { setTarget(button.dataset.target); });
    });

    els.officeForm.addEventListener('submit', submitOffice);
    els.officeInput.addEventListener('input', function () {
      updateCounter(els.officeInput, els.officeCounter);
      autoGrow(els.officeInput);
    });

    els.chatForm.addEventListener('submit', submitChat);
    els.chatInput.addEventListener('input', function () { autoGrow(els.chatInput); });
    els.chatInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        els.chatForm.requestSubmit();
      }
    });

    els.modeButtons.forEach(function (button) {
      button.addEventListener('click', function () { setChatMode(button.dataset.mode); });
    });

    els.pillButtons.forEach(function (button) {
      button.addEventListener('click', function () { setMeetingTurns(Number(button.dataset.turns)); });
    });

    els.chatClear.addEventListener('click', clearChatView);
    els.chatRestore.addEventListener('click', restoreChatView);

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.session) refreshFeed();
    });
  }

  /* ------------------------------------------------------------- session */
  function restoreSession() {
    const raw = storageGet('sessionStorage', KEYS.session);
    if (raw) {
      try {
        const saved = JSON.parse(raw);
        if (saved && saved.token && saved.expires_at * 1000 > Date.now() + 30000) {
          state.session = saved;
          startApp();
          return;
        }
      } catch (error) { /* fall through to login */ }
      storageRemove('sessionStorage', KEYS.session);
    }
    showLogin();
  }

  function saveSession(session) {
    state.session = session;
    storageSet('sessionStorage', KEYS.session, JSON.stringify(session));
  }

  function showLogin() {
    showScreen('login');
    els.loginError.hidden = true;
    els.loginError.textContent = '';
    renderGoogleButton();
  }

  function showSetup(missing) {
    showScreen('setup');
    els.setupMissing.textContent = '';
    missing.forEach(function (item) { els.setupMissing.appendChild(el('li', null, item)); });
  }

  function showScreen(name) {
    els.loginScreen.hidden = name !== 'login';
    els.setupScreen.hidden = name !== 'setup';
    els.app.hidden = name !== 'app';
  }

  function setLoginError(message) {
    els.loginError.textContent = message || '';
    els.loginError.hidden = !message;
  }

  function loadGoogleScript() {
    return new Promise(function (resolve, reject) {
      if (window.google && window.google.accounts && window.google.accounts.id) {
        resolve();
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = function () { resolve(); };
      script.onerror = function () { reject(new Error('google script failed')); };
      document.head.appendChild(script);
    });
  }

  async function renderGoogleButton() {
    els.gsiButton.textContent = '';
    try {
      await loadGoogleScript();
      window.google.accounts.id.initialize({
        client_id: CFG.GOOGLE_CLIENT_ID,
        callback: onGoogleCredential,
        auto_select: false,
        cancel_on_tap_outside: true,
        ux_mode: 'popup',
        locale: 'ko'
      });
      window.google.accounts.id.renderButton(els.gsiButton, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        shape: 'pill',
        text: 'signin_with',
        logo_alignment: 'left',
        width: 300
      });
    } catch (error) {
      setLoginError('Google 로그인을 불러오지 못했어요. 네트워크를 확인하고 새로고침해 주세요.');
    }
  }

  async function onGoogleCredential(response) {
    if (!response || !response.credential) return;
    setLoginError('');
    try {
      const data = await state.api.loginWithGoogle(response.credential);
      saveSession({ token: data.token, email: data.email, expires_at: data.expires_at });
      startApp();
    } catch (error) {
      if (error && error.status === 403) {
        setLoginError('이 Google 계정은 허용 목록에 없어요. ALLOWED_EMAILS 설정을 확인해 주세요.');
      } else if (error && error.status === 401) {
        setLoginError('Google 로그인 확인에 실패했어요. 다시 시도해 주세요.');
      } else {
        setLoginError((error && error.message) || '로그인하지 못했어요. 잠시 후 다시 시도해 주세요.');
      }
    }
  }

  function startApp() {
    showScreen('app');
    els.accountEmail.textContent = state.session.email || '';
    els.accountEmail.title = state.session.email || '';
    restorePreferences();
    updateModeUi();
    updateTargetUi();
    setTab(state.tab, { render: true, refresh: true });
    startTimers();
    scheduleExpiry();
  }

  function scheduleExpiry() {
    clearTimeout(state.timers.expiry);
    if (!state.session || !state.session.expires_at) return;
    const ms = state.session.expires_at * 1000 - Date.now();
    if (ms <= 0) {
      logout('세션이 만료됐어요. 다시 로그인해 주세요.');
      return;
    }
    state.timers.expiry = setTimeout(function () {
      logout('세션이 만료됐어요. 다시 로그인해 주세요.');
    }, Math.min(ms, 2147483647));
  }

  function logout(message) {
    stopTimers();
    storageRemove('sessionStorage', KEYS.session);
    state.session = null;
    state.feedItems = [];
    state.ackedIds = new Set();
    state.ackQueue = [];
    els.accountEmail.textContent = '';
    if (window.google && window.google.accounts && window.google.accounts.id) {
      try { window.google.accounts.id.disableAutoSelect(); } catch (error) { /* ignore */ }
    }
    showLogin();
    if (message) setLoginError(message);
  }

  function handleApiError(error) {
    if (!error) return false;
    if (error.status === 401) {
      logout('세션이 만료됐어요. 다시 로그인해 주세요.');
      return true;
    }
    if (error.status === 429) {
      const wait = error.retryAfter ? error.retryAfter + '초 뒤에' : '잠시 뒤에';
      toast('요청이 너무 잦아요. ' + wait + ' 다시 시도해 주세요.');
      return true;
    }
    return false;
  }

  /* ------------------------------------------------------------- polling */
  function startTimers() {
    stopTimers();
    state.timers.office = setInterval(function () {
      if (!document.hidden) refreshFeed();
    }, Number(CFG.OFFICE_POLL_MS) || 25000);
    state.timers.chat = setInterval(function () {
      if (!document.hidden) refreshFeed();
    }, Number(CFG.CHAT_POLL_MS) || 28000);
  }

  function stopTimers() {
    clearInterval(state.timers.office);
    clearInterval(state.timers.chat);
    clearTimeout(state.timers.expiry);
    state.timers.office = null;
    state.timers.chat = null;
    state.timers.expiry = null;
  }

  async function refreshFeed(forceToast) {
    if (!state.api || !state.session || state.fetchingFeed) return;
    state.fetchingFeed = true;
    try {
      const data = await state.api.feed(100);
      state.feedItems = Array.isArray(data.items) ? data.items : [];
      renderActiveTab();
    } catch (error) {
      if (!handleApiError(error) && forceToast) toast(error.message);
    } finally {
      state.fetchingFeed = false;
    }
  }

  /* ------------------------------------------------------------- tabs */
  function setTab(tab, options) {
    const opts = options || {};
    if (tab !== 'office' && tab !== 'chat') return;
    state.tab = tab;
    els.tabButtons.forEach(function (button) {
      const active = button.dataset.tab === tab;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    Object.keys(els.panels).forEach(function (key) {
      els.panels[key].hidden = key !== tab;
    });
    if (opts.render !== false) renderActiveTab();
    if (opts.refresh !== false) refreshFeed();
  }

  function renderActiveTab() {
    if (state.tab === 'office') renderOffice();
    else renderChat();
  }

  /* ------------------------------------------------------------- office */
  function setTarget(target) {
    state.target = target === 'pickle' ? 'pickle' : 'web';
    updateTargetUi();
  }

  function updateTargetUi() {
    els.targetButtons.forEach(function (button) {
      const active = button.dataset.target === state.target;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-checked', active ? 'true' : 'false');
    });
  }

  function ackIfNeeded(item) {
    if (!item || item.status !== 'done' || item.acked) return;
    if (state.ackedIds.has(item.id)) return;
    state.ackedIds.add(item.id);
    state.ackQueue.push(item.id);
    if (!state.ackTimer) state.ackTimer = setTimeout(flushAcks, 250);
  }

  async function flushAcks() {
    state.ackTimer = null;
    const ids = state.ackQueue.splice(0, state.ackQueue.length);
    if (!ids.length || !state.api) return;
    try {
      await state.api.ack(ids);
    } catch (error) {
      ids.forEach(function (id) { state.ackedIds.delete(id); });
      handleApiError(error);
    }
  }

  function renderOffice() {
    const all = state.feedItems.filter(function (item) { return !item.meeting_id; });
    const pending = all.filter(function (item) { return item.status === 'pending'; });
    const items = all.slice(-40).reverse();

    els.officePending.hidden = pending.length === 0;
    els.officePending.textContent = '답변 대기 ' + pending.length;
    els.officeEmpty.hidden = items.length > 0;
    els.officeStatus.hidden = pending.length === 0;
    els.officeStatus.textContent = pending.length
      ? '답변을 기다리는 중이에요 · 25초마다 확인해요'
      : '';

    els.officeThread.textContent = '';
    items.forEach(function (item) {
      els.officeThread.appendChild(officeCard(item));
      ackIfNeeded(item);
    });
  }

  function officeCard(item) {
    const agent = agentFor(item.source);
    const card = el('li', 'office-card');

    const head = el('div', 'office-card__head');
    const to = el('span', 'office-card__to', '→ ' + agent.emoji + ' ' + agent.label);
    const chip = el('span', 'chip ' + (item.status === 'done' ? 'chip--done' : 'chip--pending'),
      item.status === 'done' ? '답변 완료' : '대기 중');
    head.appendChild(to);
    head.appendChild(chip);
    head.appendChild(el('span', 'office-card__time', formatTime(item.created_at)));
    card.appendChild(head);

    card.appendChild(el('p', 'office-card__msg', humanizeMeetingMessage(item.message)));

    if (item.status === 'done' && item.reply) {
      const reply = el('div', 'office-card__reply');
      reply.appendChild(el('span', 'office-card__reply-label', agent.emoji + ' ' + agent.label + '의 답변'));
      reply.appendChild(document.createTextNode(item.reply));
      card.appendChild(reply);
    } else {
      const waiting = el('div', 'office-card__waiting');
      waiting.appendChild(typingDots());
      waiting.appendChild(document.createTextNode('답변을 기다리는 중'));
      card.appendChild(waiting);
    }
    return card;
  }

  function submitOffice(event) {
    event.preventDefault();
    const text = els.officeInput.value.trim();
    if (!text || state.sendingOffice) {
      if (!text) els.officeInput.focus();
      return;
    }
    state.sendingOffice = true;
    els.officeSend.disabled = true;
    els.officeSend.textContent = '보내는 중';
    state.api.send({ message: text, source: state.target, meeting_turns: 1 })
      .then(function () {
        els.officeInput.value = '';
        updateCounter(els.officeInput, els.officeCounter);
        autoGrow(els.officeInput);
        toast(state.target === 'pickle'
          ? '피클에게 전달했어요 · 5분 안에 확인해요'
          : '뮤즈에게 전달했어요 · 60초 안에 답해요');
        return refreshFeed(true);
      })
      .catch(function (error) {
        if (!handleApiError(error)) toast(error.message || '보내지 못했어요.');
      })
      .finally(function () {
        state.sendingOffice = false;
        els.officeSend.disabled = false;
        els.officeSend.textContent = '보내기';
      });
  }

  /* ------------------------------------------------------------- chat */
  function restorePreferences() {
    const mode = storageGet('sessionStorage', KEYS.mode);
    state.chatMode = mode === 'meeting' ? 'meeting' : 'single';
    const turns = Number(storageGet('sessionStorage', KEYS.turns));
    state.meetingTurns = turns === 6 || turns === 8 ? turns : 4;
    state.clearedAt = storageGet('localStorage', KEYS.cleared);
    updateClearButtons();
  }

  function setChatMode(mode) {
    state.chatMode = mode === 'meeting' ? 'meeting' : 'single';
    storageSet('sessionStorage', KEYS.mode, state.chatMode);
    updateModeUi();
  }

  function setMeetingTurns(turns) {
    state.meetingTurns = turns === 6 || turns === 8 ? turns : 4;
    storageSet('sessionStorage', KEYS.turns, String(state.meetingTurns));
    updateModeUi();
  }

  function updateModeUi() {
    const meeting = state.chatMode === 'meeting';
    els.modeButtons.forEach(function (button) {
      const active = button.dataset.mode === state.chatMode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    els.turnPills.hidden = !meeting;
    els.pillButtons.forEach(function (button) {
      const active = Number(button.dataset.turns) === state.meetingTurns;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    if (meeting) {
      els.chatInput.placeholder = '회의 주제를 적어 주세요 (' + state.meetingTurns + '턴)';
      els.modeHint.textContent = '피클과 메타 뮤즈가 ' + state.meetingTurns +
        '턴 동안 번갈아 답해요. 뮤즈가 60초마다 확인해서 몇 분 걸릴 수 있어요.';
    } else {
      els.chatInput.placeholder = '피클에게 바로 물어보기';
      els.modeHint.textContent = '한 번 묻고 한 번 답해요.';
    }
  }

  function visibleChatItems() {
    const cutoff = state.clearedAt ? Date.parse(state.clearedAt) : 0;
    if (!cutoff || isNaN(cutoff)) return state.feedItems.slice();
    return state.feedItems.filter(function (item) {
      const created = Date.parse(item.created_at);
      const replied = item.replied_at ? Date.parse(item.replied_at) : NaN;
      return (created && created > cutoff) || (replied && replied > cutoff);
    });
  }

  function renderChat() {
    const log = els.chatLog;
    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
    const previousTop = log.scrollTop;

    log.textContent = '';
    const items = visibleChatItems();
    updateClearButtons();

    if (!items.length) {
      const empty = el('p', 'empty', state.clearedAt
        ? '정리된 상태예요. 되돌리기를 누르면 다시 보여요.'
        : '아직 대화가 없어요. 아래에 회의 주제를 던져 보세요.');
      log.appendChild(empty);
    } else {
      let lastDay = '';
      items.forEach(function (item) {
        const key = dayKey(item.created_at);
        if (key !== lastDay) {
          log.appendChild(dayDivider(item.created_at));
          lastDay = key;
        }
        appendChatItem(log, item);
      });
    }

    updateChatStatus(items);

    if (nearBottom || state.forceScroll) {
      log.scrollTop = log.scrollHeight;
      state.forceScroll = false;
    } else {
      log.scrollTop = previousTop;
    }
  }

  function dayDivider(iso) {
    const divider = el('div', 'day-divider');
    divider.appendChild(el('span', null, dayLabel(iso)));
    return divider;
  }

  function appendChatItem(container, item) {
    const meeting = Boolean(item.meeting_id);
    const turn = Number(item.turn_index) || 0;
    const max = Number(item.max_turns) || 0;

    if (meeting && turn >= 2) {
      container.appendChild(relayBadge(item));
    } else {
      container.appendChild(questionMessage(item));
    }

    if (item.status === 'done' && item.reply) {
      container.appendChild(replyMessage(item));
    } else {
      container.appendChild(typingMessage(item));
    }
    ackIfNeeded(item);
  }

  function metaLine(agent, item, isMe) {
    const meta = el('div', 'msg__meta');
    meta.appendChild(el('span', 'msg__name', isMe ? '나' : agent.emoji + ' ' + agent.label));
    meta.appendChild(el('span', null, formatTime(item.created_at)));
    if (item.meeting_id && item.turn_index) {
      meta.appendChild(el('span', 'tag-meeting', '회의 ' + item.turn_index + '/' + item.max_turns));
    }
    return meta;
  }

  function questionMessage(item) {
    const message = el('div', 'msg msg--me');
    message.appendChild(el('div', 'msg__avatar', '나'));

    const body = el('div', 'msg__body');
    const meta = metaLine(AGENTS.muse, item, true);
    if (!item.meeting_id) {
      const agent = agentFor(item.source);
      meta.appendChild(el('span', 'tag-meeting', '→ ' + agent.label));
    }
    body.appendChild(meta);
    body.appendChild(el('div', 'msg__bubble', humanizeMeetingMessage(item.message)));
    message.appendChild(body);
    return message;
  }

  function replyMessage(item) {
    const agent = agentFor(item.source);
    const message = el('div', 'msg ' + agent.className);
    message.appendChild(el('div', 'msg__avatar', agent.emoji));

    const body = el('div', 'msg__body');
    body.appendChild(metaLine(agent, item, false));
    body.appendChild(el('div', 'msg__bubble', item.reply));
    message.appendChild(body);
    return message;
  }

  function typingMessage(item) {
    const agent = agentFor(item.source);
    const message = el('div', 'msg ' + agent.className);
    message.appendChild(el('div', 'msg__avatar', agent.emoji));

    const body = el('div', 'msg__body');
    const meta = el('div', 'msg__meta');
    meta.appendChild(el('span', 'msg__name', agent.emoji + ' ' + agent.label));
    meta.appendChild(el('span', null, '답변 준비 중'));
    body.appendChild(meta);

    const bubble = el('div', 'msg__bubble typing');
    bubble.appendChild(el('i'));
    bubble.appendChild(el('i'));
    bubble.appendChild(el('i'));
    bubble.appendChild(el('span', 'sr-only', agent.label + '이 답변을 준비하고 있어요'));
    body.appendChild(bubble);
    message.appendChild(body);
    return message;
  }

  function relayBadge(item) {
    const agent = agentFor(item.source);
    const text = item.status === 'done'
      ? '🤝 회의 ' + item.turn_index + '/' + item.max_turns + ' · ' + agent.short + ' 답변 도착'
      : '🤝 회의 ' + item.turn_index + '/' + item.max_turns + ' · ' + agent.short + '에게 전달 중';
    const badge = el('div', 'relay-badge');
    badge.appendChild(el('span', null, text));
    return badge;
  }

  function typingDots() {
    const dots = el('span', 'typing');
    dots.appendChild(el('i'));
    dots.appendChild(el('i'));
    dots.appendChild(el('i'));
    return dots;
  }

  function updateChatStatus(items) {
    const pending = items.filter(function (item) { return item.status === 'pending'; });
    if (pending.length) {
      const latest = pending[pending.length - 1];
      const agent = agentFor(latest.source);
      if (latest.meeting_id) {
        els.chatStatus.textContent = '🤝 회의 ' + latest.turn_index + '/' + latest.max_turns +
          ' · 다음 답변을 기다려요 (' + agent.label + ')';
      } else {
        els.chatStatus.textContent = agent.label + ' 답변을 기다리는 중이에요 · 28초마다 확인해요';
      }
    } else if (items.length) {
      els.chatStatus.textContent = '모든 답변이 도착했어요 · 28초마다 새로 확인해요';
    } else {
      els.chatStatus.textContent = '';
    }
  }

  function submitChat(event) {
    event.preventDefault();
    const text = els.chatInput.value.trim();
    if (!text || state.sendingChat) {
      if (!text) els.chatInput.focus();
      return;
    }
    const meeting = state.chatMode === 'meeting';
    state.sendingChat = true;
    els.chatSend.disabled = true;
    els.chatSend.textContent = '보내는 중';

    state.api.send({
      message: text,
      source: meeting ? 'agent-room' : 'web',
      meeting_turns: meeting ? state.meetingTurns : 1
    }).then(function () {
      els.chatInput.value = '';
      autoGrow(els.chatInput);
      state.forceScroll = true;
      return refreshFeed(true);
    }).catch(function (error) {
      if (!handleApiError(error)) toast(error.message || '보내지 못했어요.');
    }).finally(function () {
      state.sendingChat = false;
      els.chatSend.disabled = false;
      els.chatSend.textContent = '보내기';
    });
  }

  /* ------------------------------------------------------------- clear / restore */
  function clearChatView() {
    if (!state.feedItems.length) {
      toast('정리할 대화가 없어요.');
      return;
    }
    state.clearedAt = new Date().toISOString();
    storageSet('localStorage', KEYS.cleared, state.clearedAt);
    renderChat();
    updateClearButtons();
    toast('대화를 화면에서 접었어요. 되돌리기로 복원할 수 있어요.');
  }

  function restoreChatView() {
    state.clearedAt = null;
    storageRemove('localStorage', KEYS.cleared);
    state.forceScroll = true;
    renderChat();
    updateClearButtons();
    toast('접었던 대화를 다시 보여요.');
  }

  function updateClearButtons() {
    els.chatRestore.disabled = !state.clearedAt;
    els.chatClear.disabled = !state.feedItems.length;
  }

  /* ------------------------------------------------------------- form helpers */
  function updateCounter(input, counter) {
    counter.textContent = input.value.length + ' / 4000';
  }

  function autoGrow(textarea) {
    textarea.style.height = 'auto';
    textarea.style.height = Math.min(textarea.scrollHeight, 160) + 'px';
  }
})();
