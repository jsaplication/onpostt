/*!
 * onpostt · camada de mídia do cliente
 *
 * Responsabilidades:
 * - enviar arquivos por streaming assinado para qualquer relay configurado;
 * - buscar/verificar bytes com fallback entre relays e timeout;
 * - descriptografar mídia E2E (AES-GCM) antes de renderizar;
 * - manter cache curto de origem, falha e blobs para não repetir requisições;
 * - renderizar galerias (imagem, vídeo, áudio, arquivo) com estados de
 *   indisponibilidade e botão de nova tentativa.
 *
 * Depende de `window.onpostt` (js/onpostt.js ou onpostt.min.js) e, quando
 * presente, de `window.onposttRelay` (js/relay.js).
 */
(function (global) {
  'use strict';

  var onpostt = global.onpostt || null;
  var RELAY = global.onposttRelay || null;

  var FETCH_TIMEOUT_MS = 20000;
  var PROBE_TIMEOUT_MS = 5000;
  var ORIGIN_TTL_MS = 5 * 60 * 1000;
  var FAILURE_TTL_MS = 12 * 1000;
  var MAX_CACHED_BLOBS = 60;

  var MESSAGES = {
    unavailable: 'Mídia indisponível neste relay',
    not_found: 'Mídia não encontrada nos relays disponíveis.',
    network: 'Falha de rede ao carregar a mídia.',
    auth: 'Você não tem autorização para abrir esta mídia.',
    integrity: 'A mídia foi recebida corrompida ou alterada.',
    decrypt: 'Não foi possível descriptografar esta mídia.',
    invalid: 'Referência de mídia inválida.',
    unsupported: 'Formato de mídia não suportado por este navegador.',
  };

  var originCache = new Map();
  var failureCache = new Map();
  var blobCache = new Map();
  var objectUrls = new Set();

  /* ---------------------------------------------------------------------- */
  /* Utilidades                                                              */
  /* ---------------------------------------------------------------------- */

  function mediaError(code, message, cause) {
    var error = new Error(message || MESSAGES[code] || MESSAGES.unavailable);
    error.code = code || 'unavailable';
    if (cause) error.cause = cause;
    return error;
  }

  function isRef(ref) {
    return Boolean(
      ref &&
        typeof ref === 'object' &&
        typeof ref.id === 'string' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          ref.id
        ) &&
        ['image', 'video', 'audio', 'file'].indexOf(ref.kind) !== -1
    );
  }

  function kindOf(ref) {
    return ref && typeof ref.kind === 'string' ? ref.kind : 'file';
  }

  function isEncrypted(ref) {
    if (!ref || ref.encrypted !== true) return false;
    return Boolean(ref.encryption && ref.encryption.key && ref.encryption.iv);
  }

  function encryptionOf(ref) {
    if (!isEncrypted(ref)) return null;
    return {
      key: String(ref.encryption.key),
      iv: String(ref.encryption.iv),
    };
  }

  function normalizeOrigin(value) {
    if (typeof value !== 'string' || !value) return '';
    try {
      var url = new URL(value);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
      return url.origin;
    } catch (error) {
      return '';
    }
  }

  function hostList() {
    var list = [];
    function add(host) {
      var origin = normalizeOrigin(host);
      if (origin && list.indexOf(origin) === -1) list.push(origin);
    }
    if (RELAY) {
      (RELAY.activeHosts || []).forEach(add);
      (RELAY.hosts || []).forEach(add);
    }
    // Só assume a origem da página como relay quando não há configuração
    // explícita. Cliente e relay podem estar em domínios diferentes.
    if (!list.length && global.location && global.location.origin) add(global.location.origin);
    return list;
  }

  /**
   * Ordem de busca: origem anunciada com sucesso recente, origens declaradas
   * no bloco e, por fim, relays configurados/atual. Nunca assume um domínio
   * único compartilhado entre cliente e relay.
   *
   * O limite existe porque referências de mídia em conversas privadas não são
   * validadas pelo relay: um par malicioso poderia declarar milhares de
   * origens e forçar o cliente a tentar todas em sequência.
   */
  var MAX_MEDIA_ORIGINS = 8;
  var MAX_DECLARED_ORIGINS = 4;

  function originsFor(ref) {
    var list = [];
    function add(value) {
      var origin = normalizeOrigin(value);
      if (origin && list.indexOf(origin) === -1) list.push(origin);
    }
    function full() {
      return list.length >= MAX_MEDIA_ORIGINS;
    }
    // Origens declaradas dentro de um bloco são não confiáveis: só aceitamos
    // HTTPS. HTTP fica restrito aos relays configurados pelo próprio usuário
    // (hostList), evitando que um post faça o navegador sondar localhost/LAN.
    function addDeclared(value) {
      var origin = normalizeOrigin(value);
      if (!origin) return;
      try {
        if (new URL(origin).protocol !== 'https:') return;
      } catch (error) {
        return;
      }
      add(origin);
    }

    var cached = ref && ref.id ? originCache.get(ref.id) : null;
    if (cached && cached.expires > Date.now()) add(cached.origin);

    var declared = ref && Array.isArray(ref.origins) ? ref.origins : [];
    var declaredLimit = Math.min(declared.length, MAX_DECLARED_ORIGINS);
    for (var i = 0; i < declaredLimit && !full(); i += 1) addDeclared(declared[i]);

    // Os relays do próprio usuário sempre entram antes das origens extras
    // declaradas por terceiros.
    hostList().forEach(function (origin) {
      if (!full()) add(origin);
    });

    for (var j = declaredLimit; j < declared.length && !full(); j += 1) addDeclared(declared[j]);
    return list;
  }

  /**
   * O token de leitura prova posse de uma chave e não deve trafegar em HTTP
   * aberto para um host arbitrário declarado no bloco. HTTP só é aceito em
   * loopback (desenvolvimento local).
   */
  function canSendAuth(origin) {
    try {
      var url = new URL(origin);
      if (url.protocol === 'https:') return true;
      if (url.protocol !== 'http:') return false;
      var host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
      return host === 'localhost' || host === '127.0.0.1' || host === '::1';
    } catch (error) {
      return false;
    }
  }

  function mediaUrl(origin, id) {
    return String(origin).replace(/\/+$/, '') + '/media/' + encodeURIComponent(id);
  }

  function readerHeader() {
    if (!onpostt || typeof onpostt.getReaderToken !== 'function') return '';
    var token = onpostt.getReaderToken();
    if (!token) return '';
    try {
      return encodeToken(token);
    } catch (error) {
      return '';
    }
  }

  function encodeToken(value) {
    var json = JSON.stringify(value);
    var base64 =
      typeof global.btoa === 'function'
        ? global.btoa(unescape(encodeURIComponent(json)))
        : '';
    if (!base64 && typeof Buffer !== 'undefined') {
      return Buffer.from(json, 'utf8').toString('base64url');
    }
    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function withTimeout(ms) {
    var controller =
      typeof global.AbortController === 'function' ? new global.AbortController() : null;
    var timer = null;
    if (controller && ms > 0) {
      timer = setTimeout(function () {
        controller.abort();
      }, ms);
    }
    return {
      signal: controller ? controller.signal : undefined,
      done: function () {
        if (timer) clearTimeout(timer);
      },
    };
  }

  function timeoutError(url) {
    return mediaError('network', 'Tempo esgotado ao carregar ' + url);
  }

  function formatBytes(bytes) {
    var value = Number(bytes);
    if (!Number.isFinite(value) || value <= 0) return '';
    if (value < 1024) return value + ' B';
    if (value < 1024 * 1024) return (value / 1024).toFixed(value < 10240 ? 1 : 0) + ' KB';
    if (value < 1024 * 1024 * 1024) return (value / (1024 * 1024)).toFixed(1) + ' MB';
    return (value / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
  }

  function rememberOrigin(id, origin) {
    if (!id || !origin) return;
    originCache.set(id, { origin: origin, expires: Date.now() + ORIGIN_TTL_MS });
  }

  function rememberFailure(id, error) {
    if (!id) return;
    failureCache.set(id, {
      code: error.code || 'unavailable',
      message: error.message,
      expires: Date.now() + FAILURE_TTL_MS,
    });
  }

  function clearFailure(id) {
    if (!id) return;
    // Limpa apenas o cache de falha. O blob em si é gerenciado por loadBlob:
    // revogá-lo aqui mataria a URL recém-criada no caminho de sucesso.
    failureCache.delete(id);
  }

  function cachedFailure(id) {
    var entry = id ? failureCache.get(id) : null;
    if (!entry) return null;
    if (entry.expires <= Date.now()) {
      failureCache.delete(id);
      return null;
    }
    return mediaError(entry.code, entry.message);
  }

  function trackObjectUrl(url) {
    if (url) objectUrls.add(url);
    return url;
  }

  function revokeObjectUrl(url) {
    if (!url) return;
    objectUrls.delete(url);
    try {
      global.URL.revokeObjectURL(url);
    } catch (error) {
      /* ignore */
    }
  }

  function dropBlob(id) {
    var cached = blobCache.get(id);
    if (!cached) return;
    blobCache.delete(id);
    cached
      .then(function (entry) {
        if (entry && entry.url) revokeObjectUrl(entry.url);
      })
      .catch(function () {
        /* ignore */
      });
  }

  function trimBlobCache() {
    while (blobCache.size > MAX_CACHED_BLOBS) {
      var oldest = blobCache.keys().next().value;
      dropBlob(oldest);
      if (oldest === undefined) break;
    }
  }

  function mediaLabel(ref, text) {
    if (text) return text;
    var kind = kindOf(ref);
    if (kind === 'video') return 'Vídeo';
    if (kind === 'audio') return 'Áudio';
    if (kind === 'image') return 'Imagem';
    return 'Arquivo';
  }

  /* ---------------------------------------------------------------------- */
  /* Upload                                                                  */
  /* ---------------------------------------------------------------------- */

  function uniqueOrigins(list) {
    return list
      .map(normalizeOrigin)
      .filter(Boolean)
      .filter(function (value, index, values) {
        return values.indexOf(value) === index;
      });
  }

  function uploadHosts(explicit) {
    if (Array.isArray(explicit) && explicit.length) return uniqueOrigins(explicit);
    var hosts = hostList();
    if (RELAY) return hosts;
    return hosts.filter(function (origin) {
      return !global.location || origin !== global.location.origin;
    }).concat(
      hosts.filter(function (origin) {
        return global.location && origin === global.location.origin;
      })
    );
  }

  function uploadError(status, body, fallback) {
    var code =
      body && typeof body.code === 'string'
        ? body.code
        : status === 413
          ? 'media_too_large'
          : status === 415
            ? 'media_type_mismatch'
            : status === 401 || status === 403
              ? 'auth'
              : 'network';
    var message =
      (body && typeof body.message === 'string' && body.message) ||
      fallback ||
      'Falha ao enviar a mídia.';
    var error = mediaError(code, message);
    error.status = status;
    return error;
  }

  /**
   * Envia um Blob/File assinado para o primeiro relay que aceitar.
   *
   * Retorna `{ promise, abort }`. `onProgress(loaded, total)` é chamado durante
   * o upload. O token assinado amarra dono, tipo, tamanho e hash do arquivo.
   */
  function upload(options) {
    var settings = options || {};
    var blob = settings.blob;
    var kind = settings.kind || 'file';
    var mime = settings.mime || (blob && blob.type) || 'application/octet-stream';
    var encrypted = Boolean(settings.encrypted);
    var privateKey = settings.privateKey;
    var hosts = uploadHosts(settings.hosts);
    var aborted = false;
    var xhr = null;

    if (!blob || typeof blob.size !== 'number') {
      return {
        promise: Promise.reject(mediaError('invalid', 'Arquivo inválido.')),
        abort: function () {},
      };
    }
    if (!privateKey || !onpostt || typeof onpostt.signMediaToken !== 'function') {
      return {
        promise: Promise.reject(
          mediaError('invalid', 'Chave privada indisponível para enviar mídia.')
        ),
        abort: function () {},
      };
    }
    if (!hosts.length) {
      return {
        promise: Promise.reject(
          mediaError('network', 'Nenhum relay configurado para enviar mídia.')
        ),
        abort: function () {},
      };
    }

    function sendTo(host, token, size) {
      return new Promise(function (resolve, reject) {
        xhr = new global.XMLHttpRequest();
        xhr.open('POST', host + '/media', true);
        xhr.responseType = 'text';
        xhr.setRequestHeader('Accept', 'application/json');
        xhr.setRequestHeader('X-Onpostt-Media', encodeToken(token));
        // Upload cifrado é opaco para o relay: nem o MIME nem o nome original
        // são enviados fora do envelope E2E.
        var headerMime = encrypted ? 'application/octet-stream' : mime;
        xhr.setRequestHeader('X-Onpostt-Mime', headerMime);
        xhr.setRequestHeader('Content-Type', headerMime);
        if (settings.name && !encrypted) {
          xhr.setRequestHeader(
            'X-Onpostt-Name',
            encodeURIComponent(String(settings.name).slice(0, 180))
          );
        }
        var tokenHeader = readerHeader();
        if (tokenHeader) xhr.setRequestHeader('Authorization', 'Onpostt ' + tokenHeader);

        if (xhr.upload && typeof settings.onProgress === 'function') {
          xhr.upload.onprogress = function (event) {
            if (!event.lengthComputable) return;
            settings.onProgress(event.loaded, event.total || size);
          };
        }

        xhr.onload = function () {
          var body = null;
          try {
            body = xhr.responseText ? JSON.parse(xhr.responseText) : null;
          } catch (error) {
            body = null;
          }
          if (xhr.status >= 200 && xhr.status < 300 && body && body.media) {
            if (typeof settings.onProgress === 'function') settings.onProgress(size, size);
            resolve(body.media);
            return;
          }
          if (xhr.status === 401 || xhr.status === 403) {
            reject(uploadError(xhr.status, body, MESSAGES.auth));
            return;
          }
          reject(uploadError(xhr.status, body));
        };
        xhr.onerror = function () {
          reject(mediaError('network', 'Falha de rede ao enviar a mídia.'));
        };
        xhr.onabort = function () {
          reject(mediaError('cancelled', 'Envio de mídia cancelado.'));
        };
        xhr.ontimeout = function () {
          reject(mediaError('network', 'Tempo esgotado ao enviar a mídia.'));
        };

        xhr.send(blob);
      });
    }

    var promise = Promise.resolve()
      .then(async function () {
        var bytes = new Uint8Array(await blob.arrayBuffer());
        var size = bytes.length;
        var sha256 = await onpostt.sha256Bytes(bytes);
        if (!size || !sha256) throw mediaError('invalid', 'Não foi possível ler o arquivo.');
        if (aborted) throw mediaError('cancelled', 'Envio de mídia cancelado.');

        var token = await onpostt.signMediaToken(privateKey, {
          kind: kind,
          size: size,
          sha256: sha256,
          encrypted: encrypted,
        });

        var lastError = null;
        for (var i = 0; i < hosts.length; i += 1) {
          if (aborted) throw mediaError('cancelled', 'Envio de mídia cancelado.');
          try {
            var media = await sendTo(hosts[i], token, size);
            rememberOrigin(media.id, media.origin || hosts[i]);
            clearFailure(media.id);
            return media;
          } catch (error) {
            lastError = error;
            if (
              error &&
              (error.code === 'cancelled' ||
                error.code === 'media_too_large' ||
                error.code === 'media_type_mismatch' ||
                error.code === 'media_dimension_too_large' ||
                error.code === 'media_integrity')
            ) {
              break;
            }
          }
        }
        throw lastError || mediaError('network', 'Nenhum relay aceitou a mídia.');
      })
      .catch(function (error) {
        if (error && error.code === 'cancelled') throw error;
        throw error;
      });

    return {
      promise: promise,
      abort: function () {
        aborted = true;
        if (xhr) {
          try {
            xhr.abort();
          } catch (error) {
            /* ignore */
          }
        }
      },
    };
  }

  /**
   * Converte o resultado do upload em referência persistida no bloco.
   * Para mídia privada o chamador pode acrescentar a chave do envelope E2E.
   */
  function reference(media, options) {
    var settings = options || {};
    var ref = {
      id: media.id,
      kind: media.kind,
      mime: settings.mime || media.mime || 'application/octet-stream',
      size: Number(media.size),
      sha256: String(media.sha256 || '').toLowerCase(),
    };
    var origin = normalizeOrigin(media.origin);
    if (origin) ref.origins = [origin];
    if (Number.isFinite(Number(media.width)) && Number(media.width) > 0) {
      ref.width = Number(media.width);
    }
    if (Number.isFinite(Number(media.height)) && Number(media.height) > 0) {
      ref.height = Number(media.height);
    }
    if (Number.isFinite(Number(media.duration)) && Number(media.duration) > 0) {
      ref.duration = Number(media.duration);
    }
    // Dimensões/duration do relay vencem: ele pode ter reprocessado a imagem.
    // O fallback do cliente cobre mídia cifrada, cujo conteúdo é opaco.
    if (!ref.width && settings.width) ref.width = Number(settings.width);
    if (!ref.height && settings.height) ref.height = Number(settings.height);
    if (!ref.duration && settings.duration) ref.duration = Number(settings.duration);
    if (settings.encrypted) {
      ref.encrypted = true;
      // Nome e chave só existem dentro do envelope cifrado; blocos públicos
      // rejeitam esses campos.
      if (settings.name) ref.name = String(settings.name).slice(0, 180);
      if (settings.encryption) ref.encryption = settings.encryption;
    }
    if (settings.origins) {
      ref.origins = uniqueOrigins(settings.origins);
    }
    return ref;
  }

  /**
   * Remove uma mídia do relay. Só o dono do upload consegue; a chamada é
   * melhor esforço e nunca deve impedir a exclusão da mensagem em si.
   */
  function remove(ref, options) {
    var id = ref && ref.id ? String(ref.id) : '';
    if (!id || !onpostt || typeof onpostt.getReaderToken !== 'function') {
      return Promise.resolve(false);
    }
    var token = onpostt.getReaderToken();
    if (!token) return Promise.resolve(false);

    var settings = options || {};
    var hosts = uploadHosts(
      Array.isArray(settings.hosts) && settings.hosts.length ? settings.hosts : originsFor(ref)
    );
    if (!hosts.length || typeof global.fetch !== 'function') return Promise.resolve(false);

    var header;
    try {
      header = encodeToken(token);
    } catch (error) {
      return Promise.resolve(false);
    }
    if (!header) return Promise.resolve(false);

    return Promise.all(
      hosts.map(function (host) {
        var handle = withTimeout(15000);
        return global
          .fetch(host + '/media/' + encodeURIComponent(id), {
            method: 'DELETE',
            headers: {
              Accept: 'application/json',
              Authorization: 'Onpostt ' + header,
            },
            credentials: 'omit',
            signal: handle.signal,
          })
          .then(function (response) {
            handle.done();
            return Boolean(response && response.ok);
          })
          .catch(function () {
            handle.done();
            return false;
          });
      })
    ).then(function (results) {
      return results.some(Boolean);
    });
  }

  /* ---------------------------------------------------------------------- */
  /* Download / verificação                                                   */
  /* ---------------------------------------------------------------------- */

  async function fetchBytes(ref, options) {
    var settings = options || {};
    if (!isRef(ref)) throw mediaError('invalid');

    if (!settings.retry) {
      var known = cachedFailure(ref.id);
      if (known) throw known;
    }

    var origins = originsFor(ref);
    if (!origins.length) {
      var none = mediaError('not_found');
      rememberFailure(ref.id, none);
      throw none;
    }

    var sawAuth = false;
    var sawMissing = 0;
    var sawNetwork = false;
    var sawUnavailable = false;
    var sawIntegrity = false;
    var lastError = null;

    for (var i = 0; i < origins.length; i += 1) {
      var origin = origins[i];
      var url = mediaUrl(origin, ref.id);
      var timer = withTimeout(settings.timeoutMs || FETCH_TIMEOUT_MS);
      try {
        var headers = { Accept: '*/*' };
        var token = settings.auth && canSendAuth(origin) ? readerHeader() : '';
        if (token) headers.Authorization = 'Onpostt ' + token;
        var response = await global.fetch(url, {
          method: 'GET',
          headers: headers,
          credentials: 'omit',
          cache: 'no-store',
          signal: timer.signal,
        });
        timer.done();

        if (response.status === 401 || response.status === 403) {
          sawAuth = true;
          lastError = mediaError('auth');
          continue;
        }
        if (response.status === 404) {
          sawMissing += 1;
          lastError = mediaError('not_found');
          continue;
        }
        if (!response.ok) {
          // O relay respondeu, mas não entregou a mídia: indisponível, não
          // necessariamente um problema de rede do dispositivo.
          sawUnavailable = true;
          lastError = mediaError('unavailable', 'Relay respondeu HTTP ' + response.status + '.');
          continue;
        }

        var bytes = new Uint8Array(await response.arrayBuffer());
        if (
          Number.isFinite(Number(ref.size)) &&
          Number(ref.size) > 0 &&
          bytes.length !== Number(ref.size)
        ) {
          sawIntegrity = true;
          lastError = mediaError('integrity', 'Tamanho recebido diferente do esperado.');
          continue;
        }
        if (ref.sha256 && onpostt && typeof onpostt.sha256Bytes === 'function') {
          var digest = await onpostt.sha256Bytes(bytes);
          if (digest !== String(ref.sha256).toLowerCase()) {
            sawIntegrity = true;
            lastError = mediaError('integrity');
            continue;
          }
        }

        rememberOrigin(ref.id, origin);
        clearFailure(ref.id);
        return {
          bytes: bytes,
          origin: origin,
          mime: response.headers.get('content-type') || ref.mime,
        };
      } catch (error) {
        timer.done();
        if (error && error.name === 'AbortError') {
          sawNetwork = true;
          lastError = timeoutError(url);
          continue;
        }
        sawNetwork = true;
        lastError = mediaError('network', 'Falha de rede ao carregar a mídia.', error);
      }
    }

    var finalError = lastError || mediaError('unavailable');
    if (sawAuth) finalError = mediaError('auth');
    else if (sawIntegrity) finalError = mediaError('integrity');
    else if (sawMissing === origins.length) finalError = mediaError('not_found');
    else if (sawUnavailable) finalError = mediaError('unavailable');
    else if (sawNetwork) finalError = mediaError('network', MESSAGES.network);

    rememberFailure(ref.id, finalError);
    throw finalError;
  }

  /**
   * Baixa, verifica e (quando necessário) descriptografa a mídia. Retorna um
   * blob local com URL de objeto estável dentro da sessão.
   */
  function loadBlob(ref, options) {
    var settings = options || {};
    if (!isRef(ref)) return Promise.reject(mediaError('invalid'));

    var useCache = !settings.retry && !settings.noCache;
    if (useCache && blobCache.has(ref.id)) return blobCache.get(ref.id);

    // Uma nova tentativa substitui o blob anterior; sem isso a URL antiga
    // continuaria válida (e possivelmente corrompida) no cache.
    if (!useCache && blobCache.has(ref.id)) dropBlob(ref.id);

    var encryption = encryptionOf(ref);
    var auth = Boolean(settings.auth || encryption);

    var promise = fetchBytes(ref, {
      auth: auth,
      retry: settings.retry,
      timeoutMs: settings.timeoutMs,
    })
      .then(async function (result) {
        var bytes = result.bytes;
        if (encryption) {
          if (!onpostt || typeof onpostt.decryptMediaBytes !== 'function') {
            throw mediaError('decrypt', MESSAGES.decrypt);
          }
          try {
            bytes = await onpostt.decryptMediaBytes(bytes, encryption.key, encryption.iv);
          } catch (error) {
            throw mediaError('decrypt', MESSAGES.decrypt, error);
          }
        }
        var mime = settings.mime || ref.mime || result.mime || 'application/octet-stream';
        var blob = new global.Blob([bytes], { type: mime });
        var url = trackObjectUrl(global.URL.createObjectURL(blob));
        return { blob: blob, url: url, origin: result.origin, mime: mime };
      })
      .catch(function (error) {
        var normalized =
          error && error.code ? error : mediaError('unavailable', MESSAGES.unavailable, error);
        rememberFailure(ref.id, normalized);
        throw normalized;
      });

    if (useCache) {
      blobCache.set(ref.id, promise);
      promise.catch(function () {
        if (blobCache.get(ref.id) === promise) blobCache.delete(ref.id);
      });
      trimBlobCache();
    }

    return promise;
  }

  async function probe(ref, options) {
    var settings = options || {};
    if (!isRef(ref)) return null;
    var origins = originsFor(ref);

    for (var i = 0; i < origins.length; i += 1) {
      var origin = origins[i];
      var url = mediaUrl(origin, ref.id);
      var timer = withTimeout(settings.timeoutMs || PROBE_TIMEOUT_MS);
      try {
        var headers = { Accept: '*/*' };
        var token = settings.auth && canSendAuth(origin) ? readerHeader() : '';
        if (token) headers.Authorization = 'Onpostt ' + token;
        var response = await global.fetch(url, {
          method: 'HEAD',
          headers: headers,
          credentials: 'omit',
          cache: 'no-store',
          signal: timer.signal,
        });
        timer.done();
        if (response.ok) {
          rememberOrigin(ref.id, origin);
          return { origin: origin, size: Number(response.headers.get('content-length')) || null };
        }
      } catch (error) {
        timer.done();
      }
    }
    return null;
  }

  /* ---------------------------------------------------------------------- */
  /* Renderização                                                             */
  /* ---------------------------------------------------------------------- */

  function placeholder(message, onRetry, code) {
    var box = global.document.createElement('div');
    box.className = 'media-placeholder';
    if (code) box.dataset.code = code;

    var icon = global.document.createElement('span');
    icon.className = 'media-placeholder-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '⚠';
    box.appendChild(icon);

    var text = global.document.createElement('span');
    text.className = 'media-placeholder-text';
    text.textContent = message || MESSAGES.unavailable;
    box.appendChild(text);

    if (typeof onRetry === 'function') {
      var retry = global.document.createElement('button');
      retry.type = 'button';
      retry.className = 'btn btn-small btn-ghost media-retry';
      retry.textContent = 'Tentar novamente';
      retry.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        onRetry();
      });
      box.appendChild(retry);
    }

    return box;
  }

  function whenVisible(node, callback) {
    if (typeof global.IntersectionObserver !== 'function') {
      callback();
      return;
    }
    var observer = new global.IntersectionObserver(
      function (entries) {
        var visible = entries.some(function (entry) {
          return entry.isIntersecting;
        });
        if (!visible) return;
        observer.disconnect();
        callback();
      },
      { rootMargin: '450px 0px' }
    );
    observer.observe(node);
  }

  function attachImage(img, ref, options) {
    var settings = options || {};
    if (!img || !isRef(ref)) {
      if (settings.onError) settings.onError(mediaError('invalid'));
      return Promise.reject(mediaError('invalid'));
    }

    if (settings.previewUrl) {
      img.src = settings.previewUrl;
      if (settings.onLoad) settings.onLoad(settings.previewUrl);
      return Promise.resolve({ url: settings.previewUrl });
    }

    return loadBlob(ref, {
      auth: Boolean(settings.auth),
      retry: settings.retry,
    }).then(function (entry) {
      return new Promise(function (resolve, reject) {
        img.onload = function () {
          img.onload = null;
          img.onerror = null;
          if (settings.onLoad) settings.onLoad(entry.url);
          resolve(entry);
        };
        img.onerror = function () {
          img.onload = null;
          img.onerror = null;
          var error = mediaError('unsupported', MESSAGES.unsupported);
          if (settings.onError) settings.onError(error);
          reject(error);
        };
        img.src = entry.url;
      });
    });
  }

  function renderImageCard(ref, options) {
    var settings = options || {};
    var img = global.document.createElement('img');
    img.alt = settings.alt || mediaLabel(ref, settings.text);
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.dataset.imageModal = 'true';
    img.tabIndex = 0;
    img.setAttribute('role', 'button');
    img.setAttribute(
      'aria-label',
      img.alt ? 'Ampliar imagem: ' + img.alt : 'Ampliar imagem'
    );

    var card = global.document.createElement('div');
    card.className = 'media-card media-image-card is-loading';
    if (ref.width && ref.height) {
      card.style.aspectRatio = ref.width + ' / ' + ref.height;
      img.width = ref.width;
      img.height = ref.height;
    }

    var loading = global.document.createElement('div');
    loading.className = 'media-loading';
    loading.textContent = 'Carregando imagem…';
    card.appendChild(loading);
    card.appendChild(img);

    var started = false;
    var retrying = false;

    function fail(error) {
      if (loading.parentNode) loading.remove();
      img.hidden = true;
      card.classList.remove('is-loading', 'is-ready');
      card.classList.add('is-error');
      var stale = card.querySelector('.media-placeholder');
      if (stale) stale.remove();
      var box = placeholder(
        error.message,
        function () {
          retrying = true;
          clearFailure(ref.id);
          card.classList.remove('is-error');
          card.classList.add('is-loading');
          var next = placeholder('Tentando novamente…');
          if (box.parentNode) card.replaceChild(next, box);
          loadMedia();
        },
        error.code
      );
      card.appendChild(box);
    }

    function loadMedia() {
      setImmediate(function () {
        // A partir daqui o card já está visível ou em nova tentativa. `eager`
        // evita o impasse de uma imagem `hidden` + `loading=lazy` que nunca
        // dispara `onload` após uma falha.
        img.loading = 'eager';
        attachImage(img, ref, {
          auth: settings.auth,
          retry: retrying,
          onLoad: function () {
            card.classList.remove('is-loading', 'is-error');
            card.classList.add('is-ready');
            img.hidden = false;
            if (loading.parentNode) loading.remove();
            var stale = card.querySelector('.media-placeholder');
            if (stale) stale.remove();
          },
        }).catch(fail);
      });
    }

    function start() {
      if (started) return;
      started = true;
      loadMedia();
    }

    whenVisible(card, start);
    return card;
  }

  function setImmediateSafe(fn) {
    if (typeof global.requestAnimationFrame === 'function') {
      global.requestAnimationFrame(function () {
        fn();
      });
      return;
    }
    setTimeout(fn, 0);
  }

  function setImmediate(fn) {
    setImmediateSafe(fn);
  }

  function renderMediaElement(ref, options) {
    var settings = options || {};
    var kind = kindOf(ref);
    var tag = kind === 'video' ? 'video' : 'audio';
    var node = global.document.createElement(tag);
    node.className = kind === 'video' ? 'media-video' : 'media-audio';
    node.controls = true;
    node.preload = 'metadata';
    node.playsInline = true;
    node.setAttribute('controlsList', 'nodownload noplaybackrate');
    if (kind === 'video' && ref.width && ref.height) {
      node.width = ref.width;
      node.height = ref.height;
      node.style.aspectRatio = ref.width + ' / ' + ref.height;
    }

    var card = global.document.createElement('div');
    card.className = 'media-card media-' + kind + '-card is-loading';
    card.appendChild(node);

    var status = global.document.createElement('span');
    status.className = 'media-loading';
    status.textContent = kind === 'video' ? 'Carregando vídeo…' : 'Carregando áudio…';
    card.appendChild(status);

    var encrypted = isEncrypted(ref);
    var origins = originsFor(ref);
    var index = 0;
    var failed = false;
    var started = false;
    var lastMediaError = 0;

    function showError(error) {
      if (failed) return;
      failed = true;
      card.classList.remove('is-loading', 'is-ready');
      card.classList.add('is-error');
      if (status.parentNode) status.remove();
      if (node.parentNode) node.remove();
      var box = placeholder(
        error && error.message ? error.message : MESSAGES.unavailable,
        function () {
          failed = false;
          index = 0;
          clearFailure(ref.id);
          card.classList.remove('is-error');
          card.classList.add('is-loading');
          card.textContent = '';
          card.appendChild(node);
          card.appendChild(status);
          tryNext(true);
        },
        error && error.code
      );
      card.appendChild(box);
    }

    function ready() {
      card.classList.remove('is-loading', 'is-error');
      card.classList.add('is-ready');
      if (status.parentNode) status.remove();
    }

    function tryEncrypted(retry) {
      loadBlob(ref, { auth: true, retry: retry })
        .then(function (entry) {
          node.src = entry.url;
          node.load();
        })
        .catch(showError);
    }

    function tryNext(retry) {
      if (failed) return;
      if (encrypted) {
        tryEncrypted(retry);
        return;
      }
      if (index >= origins.length) {
        // Diferencia "não existe em lugar nenhum" de "relay fora do ar" e de
        // arquivo existente que o navegador não consegue decodificar.
        probe(ref, { timeoutMs: PROBE_TIMEOUT_MS })
          .then(function (found) {
            if (!found) {
              showError(mediaError('not_found'));
              return;
            }
            if (lastMediaError === 3 || lastMediaError === 4) {
              showError(mediaError('unsupported'));
            } else {
              showError(mediaError('unavailable'));
            }
          })
          .catch(function () {
            showError(mediaError('unavailable'));
          });
        return;
      }
      var origin = origins[index];
      index += 1;
      if (retry) clearFailure(ref.id);
      node.src = mediaUrl(origin, ref.id);
      node.load();
    }

    node.addEventListener('loadedmetadata', ready);
    node.addEventListener('canplay', ready);
    node.addEventListener('error', function () {
      lastMediaError = node.error ? node.error.code : 0;
      if (encrypted) {
        // Para mídia criptografada os bytes já foram verificados e
        // descriptografados; qualquer falha aqui é do decodificador.
        showError(mediaError('unsupported'));
        return;
      }
      tryNext(false);
    });

    function start() {
      if (started) return;
      started = true;
      tryNext(false);
    }

    whenVisible(card, start);

    return card;
  }

  function downloadBlob(blob, name) {
    var url = trackObjectUrl(global.URL.createObjectURL(blob));
    var link = global.document.createElement('a');
    link.href = url;
    link.download = name || 'arquivo';
    link.rel = 'noopener';
    global.document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () {
      revokeObjectUrl(url);
    }, 30000);
  }

  function renderFileCard(ref, options) {
    var settings = options || {};
    var card = global.document.createElement('div');
    card.className = 'media-card media-file-card';

    var label = ref.name || mediaLabel(ref, settings.text);
    var link = global.document.createElement('a');
    link.className = 'media-file-link';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.download = ref.name || '';
    link.textContent = label;
    link.setAttribute(
      'aria-label',
      'Abrir ' + (ref.name || 'arquivo') + (ref.size ? ' (' + formatBytes(ref.size) + ')' : '')
    );

    if (ref.size) {
      var meta = global.document.createElement('span');
      meta.className = 'media-file-size';
      meta.textContent = formatBytes(ref.size);
      link.appendChild(meta);
    }

    if (isEncrypted(ref)) {
      link.href = '#';
      link.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        var previous = link.querySelector('.media-file-state');
        if (previous) previous.remove();
        var state = global.document.createElement('span');
        state.className = 'media-file-state';
        state.textContent = 'Preparando download…';
        link.appendChild(state);
        loadBlob(ref, { auth: true })
          .then(function (entry) {
            downloadBlob(entry.blob, ref.name || ref.id);
            state.remove();
          })
          .catch(function (error) {
            state.textContent = error.message || MESSAGES.unavailable;
            state.classList.add('is-error');
          });
      });
      card.appendChild(link);
      return card;
    }

    var origins = originsFor(ref);
    if (!origins.length) {
      card.appendChild(placeholder(MESSAGES.not_found, null, 'not_found'));
      return card;
    }
    link.href = mediaUrl(origins[0], ref.id);
    card.appendChild(link);
    return card;
  }

  /**
   * Renderiza uma galeria responsiva. `container` deve ser um elemento já
   * criado (normalmente `<figure class="post-media">`). Os cards são anexados
   * assim que cada mídia fica pronta, sem bloquear as demais.
   */
  function renderGallery(container, refs, options) {
    if (!container) return Promise.resolve([]);
    var list = (Array.isArray(refs) ? refs : []).filter(isRef);
    if (!list.length) return Promise.resolve([]);

    var settings = options || {};
    container.classList.add('media-gallery');
    container.classList.toggle('is-single', list.length === 1);
    container.classList.toggle('is-multiple', list.length > 1);

    var tasks = list.map(function (ref) {
      var card;
      try {
        if (kindOf(ref) === 'image') card = renderImageCard(ref, settings);
        else if (kindOf(ref) === 'video' || kindOf(ref) === 'audio') {
          card = renderMediaElement(ref, settings);
        } else card = renderFileCard(ref, settings);
      } catch (error) {
        card = placeholder(error.message || MESSAGES.unavailable, null, error.code);
      }
      container.appendChild(card);
      return card;
    });

    return Promise.all(tasks);
  }

  function revokeAll() {
    objectUrls.forEach(function (url) {
      try {
        global.URL.revokeObjectURL(url);
      } catch (error) {
        /* ignore */
      }
    });
    objectUrls.clear();
    blobCache.clear();
  }

  global.onposttMedia = {
    MESSAGES: MESSAGES,
    isRef: isRef,
    kindOf: kindOf,
    isEncrypted: isEncrypted,
    originsFor: originsFor,
    mediaUrl: mediaUrl,
    formatBytes: formatBytes,
    upload: upload,
    reference: reference,
    remove: remove,
    dropBlob: dropBlob,
    fetchBytes: fetchBytes,
    loadBlob: loadBlob,
    probe: probe,
    attachImage: attachImage,
    renderGallery: renderGallery,
    placeholder: placeholder,
    revokeAll: revokeAll,
    clearFailure: clearFailure,
  };

  if (global.addEventListener) {
    global.addEventListener('beforeunload', revokeAll);
  }
})(typeof window !== 'undefined' ? window : globalThis);
