/* Relay API client — 브라우저에는 세션 토큰만 있고 공용 키는 없습니다. */
(function (global) {
  'use strict';

  class RelayApiError extends Error {
    constructor(message, options) {
      super(message);
      this.name = 'RelayApiError';
      const opts = options || {};
      this.status = opts.status || 0;
      this.code = opts.code || '';
      this.retryAfter = typeof opts.retryAfter === 'number' ? opts.retryAfter : null;
    }
  }

  function query(params) {
    if (!params) return '';
    const search = new URLSearchParams();
    Object.keys(params).forEach(function (key) {
      const value = params[key];
      if (value !== undefined && value !== null && value !== '') search.set(key, value);
    });
    const text = search.toString();
    return text ? '?' + text : '';
  }

  class RelayApi {
    constructor(options) {
      this.baseUrl = String(options.baseUrl || '').replace(/\/+$/, '');
      this.getToken = options.getToken || function () { return null; };
      this.timeoutMs = options.timeoutMs || 30000;
    }

    async request(path, options) {
      const opts = options || {};
      const headers = { Accept: 'application/json' };
      if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
      if (opts.auth !== false) {
        const token = this.getToken();
        if (token) headers.Authorization = 'Bearer ' + token;
      }

      const controller = new AbortController();
      const timer = setTimeout(function () { controller.abort(); }, this.timeoutMs);
      let response;
      try {
        response = await fetch(this.baseUrl + path + query(opts.params), {
          method: opts.method || 'GET',
          headers: headers,
          body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
          signal: controller.signal,
          credentials: 'omit',
          cache: 'no-store'
        });
      } catch (error) {
        const message = controller.signal.aborted
          ? '응답이 너무 늦어요. 잠시 후 다시 시도해 주세요.'
          : '릴레이에 연결하지 못했어요. 네트워크를 확인해 주세요.';
        throw new RelayApiError(message, { status: 0 });
      } finally {
        clearTimeout(timer);
      }

      let data = null;
      try {
        data = await response.json();
      } catch (error) {
        data = null;
      }

      if (!response.ok || (data && data.ok === false)) {
        const detail = (data && data.error) || {};
        const retryHeader = response.headers.get('Retry-After');
        const retryAfter = retryHeader && !isNaN(Number(retryHeader)) ? Number(retryHeader) : null;
        throw new RelayApiError(detail.message || '요청에 실패했어요 (' + response.status + ')', {
          status: response.status,
          code: detail.code || '',
          retryAfter: retryAfter
        });
      }
      return data || {};
    }

    loginWithGoogle(credential) {
      return this.request('/api/auth/google', { method: 'POST', body: { credential: credential }, auth: false });
    }

    signal() {
      return this.request('/api/muse-chat/signal');
    }

    pending(source) {
      return this.request('/api/muse-chat/pending', {
        params: { source: source || '', limit: 100 }
      });
    }

    send(payload) {
      return this.request('/api/muse-chat/send', { method: 'POST', body: payload });
    }

    reply(id, text) {
      return this.request('/api/muse-chat/reply', { method: 'POST', body: { id: id, reply: text } });
    }

    ack(ids) {
      return this.request('/api/muse-chat/ack', { method: 'POST', body: { ids: ids } });
    }

    feed(limit) {
      return this.request('/api/agent-chat/feed', { params: { limit: limit || 100 } });
    }

    replies(ids) {
      return this.request('/api/muse-chat/replies', { method: 'POST', body: { ids: ids } });
    }
  }

  global.RelayApi = RelayApi;
  global.RelayApiError = RelayApiError;
})(window);
