'use strict';

(function () {
  var APP = 'onpostt-demo';
  // A página messages.html reaproveita este mesmo app.js, mas carrega somente
  // o necessário para as conversas (sem feed, trending e notificações).
  var MESSAGES_PAGE = document.body.classList.contains('messages-body');
  // post.html também reaproveita o app.js, mas exibe somente uma publicação.
  var POST_PAGE = document.body.classList.contains('post-body');

  // Configuração central em js/relay.js, que precisa ser carregado antes
  // deste arquivo. Não há lista de fallback aqui: a fonte única é
  // `window.relays`, mantida em sincronia com `onposttRelay.hosts`.
  var RELAY = window.onposttRelay;
  if (!RELAY || !Array.isArray(RELAY.hosts) || !Array.isArray(window.relays)) {
    throw new Error('onpostt: carregue js/relay.js antes de js/app.js.');
  }

  var ORIGIN = window.relays;

  // Relays que responderam à última verificação. O relay.js remove da
  // conexão os hosts fora do ar para não travar as listagens (a biblioteca
  // espera todos os hosts responderem).
  function relayConnectOptions() {
    if (typeof RELAY.connectOptions === 'function') return RELAY.connectOptions();
    return { host: ORIGIN, socket: RELAY.sockets };
  }
  // O feed carrega uma página pequena e cresce sob demanda com offset.
  var FEED_PAGE_SIZE = 20;
  var MAX_FEED_PAGE_SIZE = 200;
  var MAX_TOPIC_POSTS = 100;
  var MAX_TOPICS = 5;
  var MAX_LINK_PREVIEWS = 3;
  var LINK_PREVIEW_DELAY_MS = 450;
  var TRENDING_LIMIT = 10;
  var TRENDING_WINDOW_SECONDS = 7 * 24 * 60 * 60;
  var TRENDING_REFRESH_MS = 15000;
  var MAX_REPOSTS = 100;
  var MAX_REPOST_FETCHES = 30;
  var MAX_REPOST_PROFILE_LOOKUPS = 50;
  var MAX_SOCIAL = 500;
  var MAX_COMMENT_INDEX = 200;
  var MAX_COMMENTS_PER_POST = 200;
  var MAX_PRESENCE_WATCH = 500;
  var COMMENT_RENDER_DELAY_MS = 80;
  var PRESENCE_SYNC_DELAY_MS = 200;

  // Presença portátil para relays que ainda não anunciam a extensão
  // `presence`. O relay antigo não conhece presença, mas aceita blocos
  // assinados comuns. Publicamos um "beacon" (bloco delete minúsculo) em
  // intervalos regulares e observamos os beacons dos contatos. O bloco delete
  // aponta para uma âncora própria criada uma única vez por sessão; assim ele
  // não interfere no feed nem apaga conteúdo real.
  var PRESENCE_BEACON_PREFIX = 'onpostt-presence';
  var PRESENCE_BEACON_ANCHOR_APP = 'onpostt-presence-anchor';
  var PRESENCE_BEACON_SHARDS = 8;
  var PRESENCE_BEACON_HEARTBEAT_MS = 45000;
  var PRESENCE_BEACON_TTL_MS = 120000;
  var PRESENCE_BEACON_SWEEP_MS = 10000;
  var PRESENCE_BEACON_LIMIT = 200;
  var MAX_PROFILE_SUGGESTIONS = 24;
  var MAX_NEW_CHAT_PROFILE_LOOKUPS = 120;
  var PROFILE_SEARCH_PAGE = 100;
  var MAX_PROFILE_SEARCH = 500;
  var MAX_NOTIFICATIONS = 200;
  var MAX_INBOX = 1000;
  var MAX_MESSAGE_READS = 1000;
  var MESSAGE_READ_BATCH = 500;
  var MAX_CHAT_IMAGE_DIMENSION = 1600;
  var MAX_CHAT_IMAGE_BYTES = 4 * 1024 * 1024;
  var MAX_CHAT_AUDIO_BYTES = 16 * 1024 * 1024;
  var CHAT_AUDIO_LIMIT_MS = 60000;
  var HIDDEN_CHATS_PREFIX = 'onpostt.demo.hidden.';
  var HIDDEN_MESSAGES_PREFIX = 'onpostt.demo.hiddenMessages.';
  var PENDING_DELETES_PREFIX = 'onpostt.demo.pendingDeletes.';
  var READ_AT_PREFIX = 'onpostt.demo.readAt.';
  var MAX_HIDDEN_MESSAGES = 5000;
  var MAX_READ_TIMES = 5000;
  var CHAT_TTL_PRESETS = [0, 10, 60, 3600, 86400, 604800];
  var COMMENT_LIKE = '👍';
  var COMMENT_DISLIKE = '👎';
  var COMMENT_REACTIONS = [COMMENT_LIKE, COMMENT_DISLIKE];
  var REACTION_SEP = '\u0000';

  var state = {
    identity: null,
    posts: [],
    profiles: new Map(),
    likes: new Map(),
    reactions: new Map(),
    comments: new Map(),
    commentLoading: new Set(),
    commentLoaded: new Set(),
    reposts: new Map(),
    repostBlocks: [],
    repostPosts: new Map(),
    following: new Set(),
    followers: new Set(),
    blocked: new Set(),
    blockedBy: new Set(),
    likedByMe: new Set(),
    myReactions: new Set(),
    repostedByMe: new Set(),
    reactionPending: new Set(),
    repostPending: new Set(),
    openComments: new Set(),
    commentDrafts: new Map(),
    commentSubscriptions: new Map(),
    replyTo: new Map(),
    view: 'feed',
    feedMode: 'global',
    feedPageCount: 1,
    feedOffset: 0,
    feedHasMore: false,
    feedLoadingMore: false,
    composeTopics: [],
    topicFilter: null,
    topicPosts: [],
    topicLoading: false,
    trending: [],
    trendingLoading: false,
    trendingError: '',
    trendingFetchedAt: 0,
    peer: null,
    chatQuery: '',
    newChatQuery: '',
    chat: new Map(),
    chatPending: new Set(),
    chatUnsubs: [],
    chatOpenSeq: 0,
    chatOpeningPeer: '',
    inbox: new Map(),
    outbox: new Map(),
    hiddenChats: new Map(),
    messageRead: new Set(),
    peerReads: new Map(),
    peerReadAt: new Map(),
    readAt: new Map(),
    hiddenMessages: new Set(),
    pendingDeletes: new Set(),
    flushingDeletes: false,
    chatTtl: 0,
    selectionMode: false,
    selectedMessages: new Set(),
    chatMediaBusy: false,
    audioRecording: null,
    profileDirty: false,
    profileLookups: new Set(),
    refreshing: false,
    refreshQueued: false,
    composeMedia: [],
    composeMediaBusy: false,
    chatMediaQueue: [],
    profilePhoto: null,
    pendingProfileImage: null,
    profileImageBusy: false,
    profileImageRemoved: false,
    profileQuery: '',
    suggestedPubkeys: [],
    profileSearchResults: new Map(),
    profileSearchTerm: '',
    profileSearchOffset: 0,
    profileSearchHasMore: false,
    profileSearchLoading: false,
    profileSearchSeq: 0,
    notifications: [],
    notificationRead: new Set(),
    showReadNotifications: false,
    presence: new Map(),
    presenceSources: new Map(),
    presenceWatch: null,
    presenceWatchSignature: '',
    presenceWatched: new Set(),
    presenceBeaconSeen: new Map(),
    presenceBeaconSubs: new Map(),
    presenceBeaconAnchor: null,
    presenceBeaconStarted: false,
    presenceBeaconBusy: false,
    detail: null,
    connectedOnce: false,
    ready: false,
  };

  var MAX_IMAGE_BYTES = 64 * 1024;
  var MAX_IMAGE_SOURCE_BYTES = 12 * 1024 * 1024;
  var MAX_IMAGE_DIMENSION = 500;
  var MAX_PROFILE_IMAGE_DIMENSION = 150;

  // Limites alinhados com os padrões do relay. O servidor é a autoridade
  // final; estes valores evitam enviar algo que será rejeitado.
  var MEDIA_LIMITS = {
    image: 10 * 1024 * 1024,
    video: 50 * 1024 * 1024,
    audio: 16 * 1024 * 1024,
    file: 32 * 1024 * 1024,
  };
  var MAX_MEDIA_FILES = 10;
  var MAX_VIDEO_DURATION = 600;
  var MAX_AUDIO_DURATION = 60;
  var MAX_IMAGE_UPLOAD_DIMENSION = 2048;
  var MAX_PARALLEL_UPLOADS = 3;

  var refreshTimer = null;
  var notificationRefreshTimer = null;
  var composePreviewTimer = null;
  var profileSearchTimer = null;
  var commentSurfaceTimer = null;
  var commentSurfacePending = new Set();
  var chatRenderTimer = null;
  var chatReconnectTimer = null;
  var chatTtlTimer = null;
  var chatVisibilityObserver = null;
  var pendingDeleteRetryAt = 0;
  var presenceBeaconTimer = null;
  var presenceBeaconSweepTimer = null;
  var linkPreviewCache = new Map();
  var errorTimes = new Map();

  /* ---------------------------------------------------------------------- */
  /* DOM helpers                                                            */
  /* ---------------------------------------------------------------------- */

  function byId(id) {
    return document.getElementById(id);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clear(node) {
    if (node) node.textContent = '';
  }

  function shortKey(pubkey) {
    if (typeof pubkey !== 'string' || pubkey.length < 16) return pubkey || '—';
    return pubkey.slice(0, 8) + '…' + pubkey.slice(-6);
  }

  function sameKey(a, b) {
    return (
      typeof a === 'string' &&
      typeof b === 'string' &&
      a.toLowerCase() === b.toLowerCase()
    );
  }

  function initials(name, pubkey) {
    if (name) {
      var parts = String(name).trim().split(/\s+/).filter(Boolean);
      if (parts.length) return (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
    }
    return String(pubkey || '?').replace(/^0x/, '').slice(0, 2).toUpperCase();
  }

  function mediaApi() {
    return window.onposttMedia || null;
  }

  function isMediaRef(value) {
    var api = mediaApi();
    return Boolean(api && api.isRef(value));
  }

  function mediaRefsOf(content) {
    if (!content || typeof content !== 'object' || Array.isArray(content)) return [];
    if (!Array.isArray(content.media)) return [];
    // Conteúdo de conversa privada é cifrado e não passa pela validação do
    // relay; limita a quantidade para um par malicioso não montar DOM demais.
    return content.media.filter(isMediaRef).slice(0, MAX_MEDIA_FILES);
  }

  function firstImageRef(content) {
    var refs = mediaRefsOf(content);
    for (var i = 0; i < refs.length; i += 1) {
      if (refs[i].kind === 'image') return refs[i];
    }
    return null;
  }

  function mediaKindFromMime(mime) {
    if (window.onpostt && typeof window.onpostt.mediaKindForMime === 'function') {
      return window.onpostt.mediaKindForMime(mime);
    }
    var value = typeof mime === 'string' ? mime.split(';')[0].toLowerCase() : '';
    if (value.indexOf('image/') === 0) return 'image';
    if (value.indexOf('video/') === 0) return 'video';
    if (value.indexOf('audio/') === 0) return 'audio';
    return 'file';
  }

  function mediaLimitFor(kind) {
    return MEDIA_LIMITS[kind] || MEDIA_LIMITS.file;
  }

  function fillAvatarContent(box, name, pubkey, image) {
    if (!box) return;
    clear(box);
    box.classList.remove('has-photo');

    var ref = isMediaRef(image) ? image : null;
    var preview =
      image && typeof image.previewUrl === 'string' && image.previewUrl ? image.previewUrl : '';

    if (!ref && !preview) {
      box.textContent = initials(name, pubkey);
      return;
    }

    var img = document.createElement('img');
    img.alt = name ? 'Foto de ' + name : 'Foto do perfil';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    if (ref && ref.width) img.width = ref.width;
    if (ref && ref.height) img.height = ref.height;

    function fail() {
      img.remove();
      box.classList.remove('has-photo');
      box.textContent = initials(name, pubkey);
    }

    box.classList.add('has-photo');
    box.appendChild(img);

    if (preview) {
      img.src = preview;
      return;
    }

    var api = mediaApi();
    if (!api) {
      fail();
      return;
    }
    api.attachImage(img, ref).catch(fail);
  }

  function avatarNode(name, pubkey, image, className) {
    var avatar = el('div', 'avatar' + (className ? ' ' + className : ''));
    fillAvatarContent(avatar, name, pubkey, image);
    return avatar;
  }

  function formatTime(timestamp) {
    if (!timestamp) return '';
    var date = new Date(timestamp * 1000);
    if (!Number.isFinite(date.getTime())) return '';
    return date.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatRelative(timestamp) {
    if (!timestamp) return '';
    var seconds = Math.max(0, Math.round(Date.now() / 1000 - timestamp));
    if (seconds < 60) return 'agora';
    if (seconds < 3600) return Math.floor(seconds / 60) + ' min';
    if (seconds < 86400) return Math.floor(seconds / 3600) + ' h';
    return formatTime(timestamp);
  }

  function formatDayLabel(timestamp) {
    if (!timestamp) return '';
    var date = new Date(timestamp * 1000);
    if (!Number.isFinite(date.getTime())) return '';

    var today = new Date();
    var yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    if (date.toDateString() === today.toDateString()) return 'Hoje';
    if (date.toDateString() === yesterday.toDateString()) return 'Ontem';
    return date.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }

  function queryValue(block, key) {
    if (!block || !Array.isArray(block.query)) return undefined;
    for (var i = 0; i < block.query.length; i += 1) {
      if (Array.isArray(block.query[i]) && block.query[i][0] === key) return block.query[i][1];
    }
    return undefined;
  }

  function contentObject(block) {
    var content = block && block.content;
    if (typeof content === 'string') {
      try {
        content = JSON.parse(content);
      } catch (error) {
        return null;
      }
    }
    return content && typeof content === 'object' ? content : null;
  }

  var TOPIC_RE = /^[a-z0-9](?:[a-z0-9._-]{0,48}[a-z0-9])?$/;
  var TOPIC_CONTROL_RE = /[\u0000-\u001F\u007F\u2028\u2029]/;

  function normalizeTopic(value) {
    if (typeof value !== 'string' || TOPIC_CONTROL_RE.test(value)) return '';
    var topic = value.trim().toLowerCase();
    if (topic.charAt(0) === '#') topic = topic.slice(1);

    try {
      topic = topic.normalize('NFD').replace(/[\u0300-\u036F]/g, '');
    } catch (error) {
      /* mantém o texto original em motores sem normalize */
    }

    topic = topic
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^[-._]+|[-._]+$/g, '');

    if (topic.length > 50) topic = topic.slice(0, 50).replace(/[-._]+$/g, '');
    return TOPIC_RE.test(topic) ? topic : '';
  }

  function extractTopicsFromText(text) {
    if (typeof text !== 'string' || !text) return [];
    var topics = [];
    var seen = Object.create(null);
    var re = /(^|[\s([{>])#([^\s#<>"'`]+)/g;
    var match;

    while ((match = re.exec(text))) {
      var raw = match[2].replace(/[.,;:!?)\]}]+$/g, '');
      var topic = normalizeTopic(raw);
      if (!topic || seen[topic]) continue;
      seen[topic] = true;
      topics.push(topic);
    }

    return topics;
  }

  function trimUrlCandidate(value) {
    var candidate = String(value || '').replace(/[.,;:!?]+$/g, '');

    while (candidate) {
      var last = candidate.charAt(candidate.length - 1);
      if (
        last === ')' &&
        (candidate.match(/\)/g) || []).length > (candidate.match(/\(/g) || []).length
      ) {
        candidate = candidate.slice(0, -1);
        continue;
      }
      if (
        last === ']' &&
        (candidate.match(/\]/g) || []).length > (candidate.match(/\[/g) || []).length
      ) {
        candidate = candidate.slice(0, -1);
        continue;
      }
      if (
        last === '}' &&
        (candidate.match(/\}/g) || []).length > (candidate.match(/\{/g) || []).length
      ) {
        candidate = candidate.slice(0, -1);
        continue;
      }
      break;
    }

    return candidate;
  }

  function hrefForUrl(value) {
    return /^www\./i.test(value) ? 'https://' + value : value;
  }

  function hostnameOf(value) {
    try {
      return new URL(value).hostname.replace(/^www\./i, '');
    } catch (error) {
      return '';
    }
  }

  function extractUrls(text) {
    if (typeof text !== 'string' || !text) return [];
    var results = [];
    var seen = Object.create(null);
    var re = /(?:\bhttps?:\/\/|\bwww\.)[^\s<>"']+/gi;
    var match;

    while ((match = re.exec(text))) {
      var candidate = trimUrlCandidate(match[0]);
      if (!candidate) continue;
      var href = hrefForUrl(candidate);
      try {
        var parsed = new URL(href);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
        href = parsed.href;
      } catch (error) {
        continue;
      }
      var key = href.toLowerCase();
      if (seen[key]) continue;
      seen[key] = true;
      results.push({ text: candidate, href: href });
    }

    return results;
  }

  function appendLinkifiedText(parent, text) {
    var re = /(?:\bhttps?:\/\/|\bwww\.)[^\s<>"']+/gi;
    var last = 0;
    var match;

    while ((match = re.exec(text))) {
      var candidate = trimUrlCandidate(match[0]);
      if (!candidate) continue;
      var href = hrefForUrl(candidate);
      try {
        var parsed = new URL(href);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
        href = parsed.href;
      } catch (error) {
        continue;
      }

      if (match.index > last) {
        parent.appendChild(document.createTextNode(text.slice(last, match.index)));
      }

      var link = document.createElement('a');
      link.className = 'post-link';
      link.href = href;
      link.textContent = candidate;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      parent.appendChild(link);

      last = match.index + candidate.length;
      re.lastIndex = last;
    }

    if (last < text.length) {
      parent.appendChild(document.createTextNode(text.slice(last)));
    }
  }

  function appendPostText(article, text) {
    if (!text) return;

    var paragraph = el('p', 'post-content');
    appendLinkifiedText(paragraph, text);
    article.appendChild(paragraph);

    if (extractUrls(text).length) {
      var previews = el('div', 'link-previews');
      article.appendChild(previews);
      renderLinkPreviews(previews, text);
    }
  }

  /*
   * Prévia de link 100% local: o cliente funciona em qualquer hospedagem
   * estática, sem depender de um backend. Metadados remotos (Open Graph)
   * exigiriam um proxy e não são necessários para o cartão básico.
   */
  function buildLinkPreview(url) {
    if (linkPreviewCache.has(url)) return linkPreviewCache.get(url);

    var promise = Promise.resolve({
      url: url,
      finalUrl: url,
      site: 'Link externo',
      title: hostnameOf(url) || url,
      description: '',
      image: '',
    });

    linkPreviewCache.set(url, promise);
    return promise;
  }

  function createLinkPreviewCard(link) {
    var card = document.createElement('a');
    card.className = 'link-preview';
    card.href = link.href;
    card.target = '_blank';
    card.rel = 'noopener noreferrer';
    card.hidden = true;

    var media = el('div', 'link-preview-media');
    media.hidden = true;
    var image = document.createElement('img');
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
    media.appendChild(image);
    card.appendChild(media);

    var body = el('div', 'link-preview-body');
    var site = el('span', 'link-preview-site', hostnameOf(link.href));
    var title = el('strong', 'link-preview-title', '');
    var description = el('span', 'link-preview-description', '');
    description.hidden = true;
    var urlText = el('span', 'link-preview-url', link.text);
    body.appendChild(site);
    body.appendChild(title);
    body.appendChild(description);
    body.appendChild(urlText);
    card.appendChild(body);

    return card;
  }

  function fillLinkPreview(card, data) {
    var href = data.finalUrl || data.url || card.href;
    try {
      var parsed = new URL(href);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        href = parsed.href;
        card.href = href;
      }
    } catch (error) {
      /* mantém o endereço original */
    }

    var label = data.site || hostnameOf(href) || 'Link';
    var site = card.querySelector('.link-preview-site');
    var title = card.querySelector('.link-preview-title');
    var description = card.querySelector('.link-preview-description');
    var urlText = card.querySelector('.link-preview-url');
    var media = card.querySelector('.link-preview-media');
    var image = media ? media.querySelector('img') : null;

    if (site) site.textContent = label;
    if (title) title.textContent = data.title || label;
    if (description) {
      description.textContent = data.description || '';
      description.hidden = !data.description;
    }
    if (urlText) {
      urlText.textContent = href.replace(/^https?:\/\//i, '').replace(/\/$/, '');
    }
    if (media && image) {
      if (data.image && /^https?:\/\//i.test(data.image)) {
        image.src = data.image;
        image.alt = data.title || label;
        media.hidden = false;
      } else {
        media.hidden = true;
      }
    }

    card.hidden = false;
  }

  function renderLinkPreviews(container, text) {
    if (!container) return;

    clear(container);
    var links = extractUrls(text).slice(0, MAX_LINK_PREVIEWS);
    if (!links.length) {
      container.hidden = true;
      return;
    }

    container.hidden = false;
    links.forEach(function (link) {
      var card = createLinkPreviewCard(link);
      container.appendChild(card);

      buildLinkPreview(link.href).then(function (data) {
        if (!card.isConnected) return;
        if (!data) {
          card.remove();
          if (!container.querySelector('.link-preview')) container.hidden = true;
          return;
        }
        fillLinkPreview(card, data);
      });
    });
  }

  function syncComposeTopics() {
    var textarea = byId('post-content');
    if (!textarea) return;

    var detected = extractTopicsFromText(textarea.value);
    state.composeTopics = detected.slice(0, MAX_TOPICS);
    renderComposeTopics();

    var hint = byId('compose-topic-hint');
    if (hint) {
      hint.textContent =
        detected.length > MAX_TOPICS
          ? 'Detectamos ' +
            detected.length +
            ' tópicos; apenas os ' +
            MAX_TOPICS +
            ' primeiros serão publicados.'
          : 'Digite #tópicos no texto. Até ' +
            MAX_TOPICS +
            ' são publicados automaticamente.';
    }
  }

  function scheduleComposeLinkPreviews() {
    var container = byId('compose-link-previews');
    if (!container) return;

    if (composePreviewTimer) {
      clearTimeout(composePreviewTimer);
      composePreviewTimer = null;
    }

    var textarea = byId('post-content');
    var text = textarea ? textarea.value : '';
    if (!extractUrls(text).length) {
      clear(container);
      container.hidden = true;
      return;
    }

    composePreviewTimer = setTimeout(function () {
      composePreviewTimer = null;
      renderLinkPreviews(container, text);
    }, LINK_PREVIEW_DELAY_MS);
  }

  function topicsOf(block) {
    if (!block || block.mode !== 'post') return [];
    var topics = [];
    var seen = Object.create(null);
    var content = contentObject(block);

    function add(value) {
      var topic = normalizeTopic(value);
      if (!topic || seen[topic]) return;
      seen[topic] = true;
      topics.push(topic);
    }

    if (content && Array.isArray(content.topics)) content.topics.forEach(add);
    if (typeof block.content === 'string') {
      extractTopicsFromText(block.content).slice(0, MAX_TOPICS).forEach(add);
    } else if (content && typeof content.text === 'string') {
      extractTopicsFromText(content.text).slice(0, MAX_TOPICS).forEach(add);
    }
    if (Array.isArray(block.query)) {
      block.query.forEach(function (pair) {
        if (Array.isArray(pair) && pair[0] === 'topic') add(pair[1]);
      });
    }
    return topics.slice(0, MAX_TOPICS);
  }

  function topicLabel(topic) {
    return '#' + topic;
  }

  function trendingCount(topic) {
    var found = state.trending.find(function (item) {
      return item && item.topic === topic;
    });
    return found ? found.count : null;
  }

  function messagePayload(text) {
    if (typeof text !== 'string') return null;

    var trimmed = text.trim();
    if (trimmed.charAt(0) === '{') {
      try {
        var parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          var body = typeof parsed.text === 'string' ? parsed.text : '';
          var media = mediaRefsOf(parsed);
          if (media.length || typeof parsed.text === 'string' || typeof parsed.ttl === 'number') {
            var ttl = Number(parsed.ttl);
            return {
              text: body,
              media: media,
              // O TTL viaja cifrado dentro do envelope: o relay nunca o vê.
              ttl: CHAT_TTL_PRESETS.indexOf(ttl) > 0 ? ttl : 0,
            };
          }
        }
      } catch (error) {
        /* texto comum que começa com chave */
      }
    }

    return { text: text, media: [], ttl: 0 };
  }

  function toast(message, isError) {
    var stack = byId('toast-stack');
    if (!stack) return;
    var item = el('div', 'toast' + (isError ? ' error' : ''), message);
    stack.appendChild(item);
    setTimeout(function () {
      item.remove();
    }, 7000);
  }

  function reportError(message) {
    var key = String(message || 'erro');
    var now = Date.now();
    if (now - (errorTimes.get(key) || 0) < 8000) return;
    errorTimes.set(key, now);
    toast(key, true);
  }

  function setNet(status, label) {
    var pill = byId('net-status');
    var dot = pill && pill.querySelector('.status-dot');
    if (dot) {
      dot.classList.remove('ok', 'warn', 'error');
      if (status) dot.classList.add(status);
    }
    var text = byId('net-label');
    if (text) text.textContent = label;
    if (pill && Array.isArray(window.relays)) {
      pill.title = 'Relays (clique para gerenciar): ' + window.relays.join(' · ');
    }
  }

  function setBusy(button, busy) {
    if (!button) return;
    button.disabled = Boolean(busy);
    if (!button.dataset.label) button.dataset.label = button.textContent;
    button.textContent = busy ? 'Aguarde…' : button.dataset.label;
  }

  /* ---------------------------------------------------------------------- */
  /* Identidade                                                             */
  /* ---------------------------------------------------------------------- */

  function hiddenChatsKey() {
    return state.identity ? HIDDEN_CHATS_PREFIX + state.identity.publicKey : null;
  }

  function loadHiddenChats() {
    state.hiddenChats = new Map();
    var key = hiddenChatsKey();
    if (!key) return;

    try {
      var parsed = JSON.parse(window.localStorage.getItem(key) || '{}');
      if (!parsed || typeof parsed !== 'object') return;
      Object.keys(parsed).forEach(function (peer) {
        var entry = parsed[peer];
        if (!entry || !Array.isArray(entry.known)) return;
        state.hiddenChats.set(peer, {
          cutoff: Number(entry.cutoff) || 0,
          known: new Set(
            entry.known.filter(function (id) {
              return typeof id === 'string' && id;
            })
          ),
        });
      });
    } catch (error) {
      /* localStorage indisponível: conversas apagadas valem só nesta sessão */
    }
  }

  function saveHiddenChats() {
    var key = hiddenChatsKey();
    if (!key) return;

    var output = {};
    state.hiddenChats.forEach(function (entry, peer) {
      output[peer] = {
        cutoff: entry.cutoff || 0,
        known: Array.from(entry.known || []),
      };
    });

    try {
      window.localStorage.setItem(key, JSON.stringify(output));
    } catch (error) {
      /* sem persistência local */
    }
  }

  function isChatHidden(peer) {
    return Boolean(peer && state.hiddenChats.has(peer));
  }

  function unhideChat(peer) {
    if (!peer || !state.hiddenChats.has(peer)) return false;
    state.hiddenChats.delete(peer);
    saveHiddenChats();
    return true;
  }

  /* ---------------------------------------------------------------------- */
  /* Mensagens ocultas / autodestrutivas                                    */
  /* ---------------------------------------------------------------------- */

  function hiddenMessagesKey() {
    return state.identity ? HIDDEN_MESSAGES_PREFIX + state.identity.publicKey : null;
  }

  function normalizeMessageId(value) {
    return typeof value === 'string'
      ? value.replace(/_rcp$/i, '').toLowerCase()
      : '';
  }

  function loadHiddenMessages() {
    state.hiddenMessages = new Set();
    var key = hiddenMessagesKey();
    if (!key) return;

    try {
      var parsed = JSON.parse(window.localStorage.getItem(key) || '[]');
      if (!Array.isArray(parsed)) return;
      parsed.forEach(function (id) {
        var normalized = normalizeMessageId(id);
        if (normalized) state.hiddenMessages.add(normalized);
      });
    } catch (error) {
      /* localStorage indisponível: ocultação vale só nesta sessão */
    }
  }

  function saveHiddenMessages() {
    var key = hiddenMessagesKey();
    if (!key) return;

    try {
      window.localStorage.setItem(key, JSON.stringify(Array.from(state.hiddenMessages)));
    } catch (error) {
      /* sem persistência local */
    }
  }

  function isMessageHidden(id) {
    var normalized = normalizeMessageId(id);
    return Boolean(normalized && state.hiddenMessages.has(normalized));
  }

  function hideMessages(ids) {
    var changed = false;
    (ids || []).forEach(function (id) {
      var normalized = normalizeMessageId(id);
      if (!normalized || state.hiddenMessages.has(normalized)) return;
      state.hiddenMessages.add(normalized);
      changed = true;
    });
    if (!changed) return false;

    while (state.hiddenMessages.size > MAX_HIDDEN_MESSAGES) {
      var oldest = state.hiddenMessages.values().next().value;
      if (!oldest) break;
      state.hiddenMessages.delete(oldest);
    }
    saveHiddenMessages();
    return true;
  }

  /* ---------------------------------------------------------------------- */
  /* Instante de leitura local (base do prazo de autodestruição)             */
  /* ---------------------------------------------------------------------- */

  function readTimesKey() {
    return state.identity ? READ_AT_PREFIX + state.identity.publicKey : null;
  }

  function loadReadTimes() {
    state.readAt = new Map();
    var key = readTimesKey();
    if (!key) return;

    try {
      var parsed = JSON.parse(window.localStorage.getItem(key) || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      Object.keys(parsed).forEach(function (id) {
        var normalized = normalizeMessageId(id);
        var at = Number(parsed[id]) || 0;
        if (normalized && at > 0) state.readAt.set(normalized, at);
      });
      trimReadTimes();
    } catch (error) {
      /* localStorage indisponível: o prazo vale só nesta sessão */
    }
  }

  function trimReadTimes() {
    while (state.readAt.size > MAX_READ_TIMES) {
      var oldest = state.readAt.keys().next().value;
      if (!oldest) break;
      state.readAt.delete(oldest);
    }
  }

  function saveReadTimes() {
    var key = readTimesKey();
    if (!key) return;
    try {
      var data = {};
      state.readAt.forEach(function (at, id) {
        data[id] = at;
      });
      window.localStorage.setItem(key, JSON.stringify(data));
    } catch (error) {
      /* sem persistência local */
    }
  }

  function rememberLocalRead(id, at) {
    var normalized = normalizeMessageId(id);
    var moment = Number(at) || 0;
    if (!normalized || moment <= 0) return false;
    if (Number(state.readAt.get(normalized)) >= moment) return false;
    state.readAt.set(normalized, moment);
    trimReadTimes();
    return true;
  }

  function forgetLocalReads(ids) {
    var changed = false;
    (ids || []).forEach(function (id) {
      var normalized = normalizeMessageId(id);
      if (normalized && state.readAt.delete(normalized)) changed = true;
    });
    if (changed) saveReadTimes();
    return changed;
  }

  function pendingDeletesKey() {
    return state.identity ? PENDING_DELETES_PREFIX + state.identity.publicKey : null;
  }

  function loadPendingDeletes() {
    state.pendingDeletes = new Set();
    var key = pendingDeletesKey();
    if (!key) return;

    try {
      var parsed = JSON.parse(window.localStorage.getItem(key) || '[]');
      if (!Array.isArray(parsed)) return;
      parsed.forEach(function (id) {
        var normalized = normalizeMessageId(id);
        if (normalized) state.pendingDeletes.add(normalized);
      });
    } catch (error) {
      /* localStorage indisponível */
    }
  }

  function savePendingDeletes() {
    var key = pendingDeletesKey();
    if (!key) return;
    try {
      window.localStorage.setItem(key, JSON.stringify(Array.from(state.pendingDeletes)));
    } catch (error) {
      /* sem persistência local */
    }
  }

  function queuePendingDelete(id) {
    var normalized = normalizeMessageId(id);
    if (!normalized) return;
    if (state.pendingDeletes.has(normalized)) return;
    state.pendingDeletes.add(normalized);
    savePendingDeletes();
  }

  function clearPendingDelete(id) {
    var normalized = normalizeMessageId(id);
    if (!normalized || !state.pendingDeletes.delete(normalized)) return;
    savePendingDeletes();
  }

  /**
   * Publica o tombstone de uma mensagem própria e mantém a intenção em
   * localStorage até o relay confirmar. Exclusão é idempotente, então repetir
   * depois de uma reconexão é seguro.
   */
  async function publishDeleteFor(id) {
    var normalized = normalizeMessageId(id);
    if (!normalized) return false;
    queuePendingDelete(normalized);
    try {
      await publish({ mode: 'delete', query: [['block', normalized]] });
      clearPendingDelete(normalized);
      return true;
    } catch (error) {
      // Se outro dispositivo/relay já aplicou o tombstone, o alvo não existe
      // mais: a intenção está cumprida e não deve ficar presa na fila.
      if (error && /n[ãa]o encontrado|not found|j[áa] (foi )?exclu/i.test(error.message || '')) {
        clearPendingDelete(normalized);
        return true;
      }
      return false;
    }
  }

  async function flushPendingDeletes() {
    if (state.flushingDeletes || state.pendingDeletes.size === 0) return;
    if (!state.identity || !onpostt.isConnected) return;
    state.flushingDeletes = true;
    var ids = Array.from(state.pendingDeletes).slice(0, 100);
    try {
      for (var i = 0; i < ids.length; i += 1) {
        if (!onpostt.isConnected) break;
        await publishDeleteFor(ids[i]);
      }
    } finally {
      state.flushingDeletes = false;
    }
  }

  function profileHref(pubkey) {
    return '/perfil.html?pubkey=' + encodeURIComponent(pubkey);
  }

  function keepProfile(profile) {
    if (!profile || typeof profile.pubkey !== 'string') return;
    var current = state.profiles.get(profile.pubkey);
    if (!current || (profile.created_at || 0) >= (current.created_at || 0)) {
      state.profiles.set(profile.pubkey, profile);
    }
  }

  function fillAvatarBox(box, name, pubkey, image) {
    fillAvatarContent(box, name, pubkey, image);
  }

  function closeProfileMenu() {
    var button = byId('identity-button');
    var dropdown = byId('profile-dropdown');
    if (dropdown) dropdown.hidden = true;
    if (button) button.setAttribute('aria-expanded', 'false');
  }

  function toggleProfileMenu() {
    var button = byId('identity-button');
    var dropdown = byId('profile-dropdown');
    if (!button || !dropdown) return;
    var open = dropdown.hidden;
    dropdown.hidden = !open;
    button.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function renderSettings() {
    if (!state.identity) return;
    var nameNode = byId('settings-name');
    if (!nameNode) return;

    var me = state.identity.publicKey;
    var data = profileData(profileOf(me));
    var name = data.name || state.identity.username || shortKey(me);

    nameNode.textContent = name;
    var pubkeyNode = byId('settings-pubkey');
    if (pubkeyNode) {
      pubkeyNode.textContent = shortKey(me);
      pubkeyNode.title = me;
    }
    fillAvatarBox(byId('settings-avatar'), name, me, data.image);

    var profileLink = byId('settings-profile-link');
    if (profileLink) profileLink.href = profileHref(me);
    var editLink = byId('settings-edit-link');
    if (editLink) editLink.href = '/?view=profile-edit';
  }

  function updateIdentityUi() {
    var button = byId('identity-button');
    if (!button || !state.identity) return;

    var me = state.identity.publicKey;
    var data = profileData(profileOf(me));
    var name = data.name || state.identity.username || shortKey(me);

    var nameNode = byId('nav-profile-name');
    if (nameNode) nameNode.textContent = name;
    var menuNameNode = byId('nav-profile-name-menu');
    if (menuNameNode) menuNameNode.textContent = name;
    var handleNode = byId('nav-profile-handle');
    if (handleNode) {
      handleNode.textContent = '@' + (state.identity.username || shortKey(me));
    }

    fillAvatarBox(byId('nav-avatar'), name, me, data.image);
    fillAvatarBox(byId('nav-avatar-menu'), name, me, data.image);

    button.title = 'Abrir menu do perfil de ' + name;
    button.setAttribute('aria-label', 'Abrir menu do perfil de ' + name);

    var profileLink = byId('menu-profile');
    if (profileLink) profileLink.href = profileHref(me);
    var editLink = byId('menu-edit');
    if (editLink) editLink.href = '/?view=profile-edit';
    var settingsLink = byId('menu-settings');
    if (settingsLink) settingsLink.href = '/?view=settings';

    renderSettings();
  }

  /* ---------------------------------------------------------------------- */
  /* Mídia (composição)                                                     */
  /* ---------------------------------------------------------------------- */

  function prepareMediaFor(file, options) {
    var settings = options || {};
    var kind = mediaKindFromMime(file && file.type);
    if (settings.imageOnly && kind !== 'image') {
      return Promise.reject(new Error('Escolha um arquivo de imagem.'));
    }
    if (!window.onpostt || typeof window.onpostt.prepareMedia !== 'function') {
      return Promise.reject(new Error('Biblioteca de mídia desatualizada. Recarregue a página.'));
    }

    var maxBytes = settings.maxBytes || mediaLimitFor(kind);
    var imageBytes =
      settings.maxImageBytes ||
      (kind === 'image'
        ? Math.min(maxBytes, Math.max(MAX_IMAGE_BYTES, 4 * 1024 * 1024))
        : maxBytes);

    return window.onpostt
      .prepareMedia(file, {
        maxBytes: maxBytes,
        maxImageBytes: imageBytes,
        maxImageDimension: settings.imageDimension || MAX_IMAGE_UPLOAD_DIMENSION,
        maxSourceBytes: settings.maxSourceBytes || 64 * 1024 * 1024,
      })
      .then(function (prepared) {
        if (!prepared || !prepared.size) throw new Error('Não foi possível ler o arquivo.');
        if (prepared.size > maxBytes) {
          throw new Error('O arquivo é grande demais para este relay.');
        }
        if (kind === 'video') {
          if (!prepared.width || !prepared.height) {
            throw new Error('Não foi possível ler as dimensões do vídeo.');
          }
          if (prepared.duration && prepared.duration > MAX_VIDEO_DURATION) {
            throw new Error('O vídeo excede ' + Math.round(MAX_VIDEO_DURATION / 60) + ' minutos.');
          }
        }
        if (kind === 'audio' && prepared.duration && prepared.duration > MAX_AUDIO_DURATION) {
          throw new Error(
            'O áudio excede ' +
              (MAX_AUDIO_DURATION < 120
                ? MAX_AUDIO_DURATION + ' segundos'
                : Math.round(MAX_AUDIO_DURATION / 60) + ' minutos') +
              '.'
          );
        }
        return prepared;
      });
  }

  function mediaEntryUid() {
    return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  /**
   * Executa uploads com concorrência limitada, preservando a ordem dos
   * resultados. Cada falha é devolvida em vez de interromper os demais envios:
   * um arquivo inválido não deve impedir o upload dos outros.
   */
  async function runMediaUploads(entries, worker, onProgress) {
    var list = Array.isArray(entries) ? entries : [];
    var results = new Array(list.length);
    var next = 0;
    var done = 0;

    async function run() {
      while (next < list.length) {
        var index = next;
        next += 1;
        try {
          results[index] = { ok: true, value: await worker(list[index], index) };
        } catch (error) {
          results[index] = { ok: false, error: error };
        }
        done += 1;
        if (typeof onProgress === 'function') onProgress(done, list.length);
      }
    }

    var workers = [];
    var count = Math.min(MAX_PARALLEL_UPLOADS, list.length);
    for (var i = 0; i < count; i += 1) workers.push(run());
    await Promise.all(workers);
    return results;
  }

  function createMediaEntry(file) {
    return {
      uid: mediaEntryUid(),
      file: file,
      prepared: null,
      previewUrl: '',
      status: 'preparing',
      progress: 0,
      ref: null,
      error: '',
      upload: null,
    };
  }

  function releaseMediaEntry(entry) {
    if (!entry) return;
    if (entry.upload) {
      try {
        entry.upload.abort();
      } catch (error) {
        /* ignore */
      }
      entry.upload = null;
    }
    if (entry.previewUrl) {
      try {
        URL.revokeObjectURL(entry.previewUrl);
      } catch (error) {
        /* ignore */
      }
      entry.previewUrl = '';
    }
  }

  function mediaStatusText(entry) {
    if (!entry) return '';
    if (entry.status === 'preparing') return 'Preparando…';
    if (entry.status === 'encrypting') return 'Cifrando…';
    if (entry.status === 'uploading') return 'Enviando ' + Math.round(entry.progress || 0) + '%';
    if (entry.status === 'error') return entry.error || 'Falha ao preparar o arquivo.';
    if (entry.ref) return 'Pronto para enviar';
    if (!entry.prepared) return '';
    var info = mediaApi() ? mediaApi().formatBytes(entry.prepared.size) : '';
    if (entry.prepared.width && entry.prepared.height) {
      info = entry.prepared.width + ' × ' + entry.prepared.height + (info ? ' · ' + info : '');
    } else if (entry.prepared.duration) {
      info = Math.round(entry.prepared.duration * 10) / 10 + 's' + (info ? ' · ' + info : '');
    }
    return info;
  }

  function renderMediaQueue(container, entries, options) {
    if (!container) return;
    var settings = options || {};
    var list = Array.isArray(entries) ? entries : [];
    clear(container);
    container.hidden = list.length === 0;
    if (!list.length) return;

    list.forEach(function (entry) {
      var prepared = entry.prepared;
      var kind = prepared ? prepared.kind : mediaKindFromMime(entry.file && entry.file.type);
      var item = el(
        'div',
        'media-queue-item media-kind-' + kind + ' is-' + (entry.status || 'ready')
      );
      item.dataset.uid = entry.uid;

      var preview = el('div', 'media-queue-preview');
      if (entry.previewUrl && kind === 'image') {
        var img = document.createElement('img');
        img.src = entry.previewUrl;
        img.alt = 'Prévia ' + (prepared.originalName || 'da mídia');
        img.loading = 'lazy';
        preview.appendChild(img);
      } else if (entry.previewUrl && kind === 'video') {
        var video = document.createElement('video');
        video.src = entry.previewUrl;
        video.muted = true;
        video.playsInline = true;
        video.preload = 'metadata';
        video.setAttribute('aria-hidden', 'true');
        preview.appendChild(video);
        preview.appendChild(el('span', 'media-kind-badge', '▶'));
      } else {
        var icon = kind === 'audio' ? '♪' : kind === 'file' ? '📄' : '⏳';
        preview.appendChild(el('span', 'media-kind-icon', icon));
      }
      item.appendChild(preview);

      var info = el('div', 'media-queue-info');
      var name = prepared && prepared.originalName ? prepared.originalName : entry.file ? entry.file.name : 'Arquivo';
      info.appendChild(el('span', 'media-queue-name', name));
      info.appendChild(el('span', 'media-queue-status', mediaStatusText(entry)));

      if (entry.status === 'uploading' || entry.status === 'encrypting') {
        var progress = el('div', 'media-progress');
        var bar = el('span', 'media-progress-bar');
        bar.style.width = Math.max(2, Math.min(100, entry.progress || 2)) + '%';
        progress.appendChild(bar);
        info.appendChild(progress);
      }
      item.appendChild(info);

      if (entry.status === 'error') {
        var retry = el('button', 'btn btn-small btn-ghost media-queue-retry', 'Tentar novamente');
        retry.type = 'button';
        retry.addEventListener('click', function (event) {
          event.preventDefault();
          if (typeof settings.onRetry === 'function') settings.onRetry(entry);
        });
        item.appendChild(retry);
      }

      if (typeof settings.onRemove === 'function') {
        var remove = el('button', 'media-queue-remove', '×');
        remove.type = 'button';
        remove.setAttribute('aria-label', 'Remover ' + name);
        remove.addEventListener('click', function (event) {
          event.preventDefault();
          settings.onRemove(entry);
        });
        item.appendChild(remove);
      }

      container.appendChild(item);
    });
  }

  var mediaQueueRenderTimer = null;

  function scheduleMediaQueueRender() {
    if (mediaQueueRenderTimer) return;
    mediaQueueRenderTimer = setTimeout(function () {
      mediaQueueRenderTimer = null;
      renderComposeMedia();
      renderChatMediaQueue();
    }, 100);
  }

  /* ---------------------------- composição ------------------------------ */

  function renderComposeMedia() {
    renderMediaQueue(byId('compose-media-list'), state.composeMedia, {
      onRemove: removeComposeMediaEntry,
      onRetry: retryComposeMediaEntry,
    });
  }

  async function prepareComposeMediaEntry(entry) {
    if (!entry || !entry.file) return;
    entry.status = 'preparing';
    entry.error = '';
    scheduleMediaQueueRender();
    try {
      var prepared = await prepareMediaFor(entry.file, {
        imageDimension: MAX_IMAGE_UPLOAD_DIMENSION,
      });
      entry.prepared = prepared;
      if (entry.previewUrl) {
        try {
          URL.revokeObjectURL(entry.previewUrl);
        } catch (error) {
          /* ignore */
        }
      }
      entry.previewUrl = URL.createObjectURL(prepared.blob || prepared.file || entry.file);
      entry.status = 'ready';
    } catch (error) {
      entry.status = 'error';
      entry.error = error.message;
    }
    scheduleMediaQueueRender();
  }

  function addComposeMedia(files) {
    var list = Array.prototype.slice.call(files || []).filter(function (file) {
      return file && file.size > 0;
    });
    if (!list.length) return;

    var room = MAX_MEDIA_FILES - state.composeMedia.length;
    if (room <= 0) {
      toast('Você já selecionou ' + MAX_MEDIA_FILES + ' arquivos.', true);
      return;
    }
    if (list.length > room) {
      toast('Apenas ' + room + ' arquivo(s) foram adicionados (limite de ' + MAX_MEDIA_FILES + ').', true);
    }

    list.slice(0, room).forEach(function (file) {
      var entry = createMediaEntry(file);
      state.composeMedia.push(entry);
      prepareComposeMediaEntry(entry);
    });
    renderComposeMedia();
  }

  function removeComposeMediaEntry(entry) {
    var index = state.composeMedia.indexOf(entry);
    if (index === -1) return;
    state.composeMedia.splice(index, 1);
    releaseMediaEntry(entry);
    renderComposeMedia();
  }

  function retryComposeMediaEntry(entry) {
    if (!entry) return;
    if (!entry.prepared) {
      prepareComposeMediaEntry(entry);
      return;
    }
    entry.status = 'ready';
    entry.error = '';
    renderComposeMedia();
  }

  function clearComposeMedia() {
    state.composeMedia.forEach(releaseMediaEntry);
    state.composeMedia = [];
    renderComposeMedia();
    var input = byId('post-media');
    if (input) input.value = '';
  }

  function uploadComposeEntry(entry) {
    if (!entry || !entry.prepared) {
      return Promise.reject(new Error('Arquivo ainda não está pronto.'));
    }
    if (entry.ref) return Promise.resolve(entry.ref);

    var prepared = entry.prepared;
    entry.status = 'uploading';
    entry.progress = 0;
    entry.error = '';
    scheduleMediaQueueRender();

    entry.upload = mediaApi().upload({
      blob: prepared.blob || prepared.file || entry.file,
      kind: prepared.kind,
      mime: prepared.mime,
      name: prepared.originalName || (entry.file && entry.file.name) || '',
      encrypted: false,
      privateKey: state.identity.privateKey,
      onProgress: function (loaded, total) {
        entry.progress = total ? Math.min(100, (loaded / total) * 100) : 0;
        scheduleMediaQueueRender();
      },
    });

    return entry.upload.promise
      .then(function (media) {
        entry.ref = mediaApi().reference(media, {
          mime: prepared.mime,
          width: prepared.width,
          height: prepared.height,
          duration: prepared.duration,
        });
        entry.status = 'ready';
        entry.progress = 100;
        entry.upload = null;
        scheduleMediaQueueRender();
        return entry.ref;
      })
      .catch(function (error) {
        entry.upload = null;
        entry.status = 'error';
        entry.error = error.message || 'Falha ao enviar a mídia.';
        scheduleMediaQueueRender();
        throw error;
      });
  }

  /* ------------------------------ perfil -------------------------------- */

  function renderProfilePhoto() {
    var preview = byId('profile-photo-preview');
    var remove = byId('remove-profile-image');
    if (!preview) return;

    var nameInput = byId('profile-name');
    var pending = state.pendingProfileImage;
    var image = pending && pending.previewUrl ? pending : state.profilePhoto;
    fillAvatarContent(preview, nameInput ? nameInput.value : '', state.identity.publicKey, image);

    if (remove) remove.hidden = !(pending || state.profilePhoto);
  }

  async function handleProfileImageSelection(file) {
    if (state.profileImageBusy) return;
    state.profileImageBusy = true;
    var hint = byId('profile-image-hint');
    var previousHint = hint ? hint.textContent : '';
    if (hint) hint.textContent = 'Preparando foto do perfil…';

    try {
      var prepared = await prepareMediaFor(file, {
        imageOnly: true,
        imageDimension: MAX_PROFILE_IMAGE_DIMENSION,
        maxImageBytes: Math.min(mediaLimitFor('image'), 1024 * 1024),
        maxBytes: mediaLimitFor('image'),
      });
      if (state.pendingProfileImage && state.pendingProfileImage.previewUrl) {
        try {
          URL.revokeObjectURL(state.pendingProfileImage.previewUrl);
        } catch (error) {
          /* ignore */
        }
      }
      prepared.previewUrl = URL.createObjectURL(prepared.blob || prepared.file || file);
      state.pendingProfileImage = prepared;
      state.profileImageRemoved = false;
      state.profileDirty = true;
      renderProfilePhoto();
      toast('Foto do perfil pronta.');
    } catch (error) {
      reportError(error.message);
    } finally {
      state.profileImageBusy = false;
      if (hint) {
        hint.textContent = previousHint || 'JPEG, PNG, WebP ou GIF (até 10 MB).';
      }
      var input = byId('profile-image');
      if (input) input.value = '';
    }
  }

  function removeProfileImage() {
    if (state.pendingProfileImage && state.pendingProfileImage.previewUrl) {
      try {
        URL.revokeObjectURL(state.pendingProfileImage.previewUrl);
      } catch (error) {
        /* ignore */
      }
    }
    state.profilePhoto = null;
    state.pendingProfileImage = null;
    state.profileImageRemoved = true;
    state.profileDirty = true;
    renderProfilePhoto();
    toast('Foto do perfil removida do rascunho.');
  }

  /* ---------------------------------------------------------------------- */
  /* Publicação                                                             */
  /* ---------------------------------------------------------------------- */

  async function publish(partial) {
    var signed = await onpostt.signBlock(partial, state.identity.privateKey);
    if (typeof signed === 'string') throw new Error(signed);

    // relay.js roteia interações apenas para relays que possuem o bloco alvo.
    var responses =
      RELAY && typeof RELAY.sendBlock === 'function'
        ? await RELAY.sendBlock(signed)
        : await onpostt.sendBlock(signed);
    var success = responses.filter(function (response) {
      return response && response.status === 'success';
    });

    if (success.length === 0) {
      var message = responses
        .map(function (response) {
          return response && response.message;
        })
        .filter(Boolean)
        .join(' · ');
      throw new Error(message || 'O relay não confirmou o bloco.');
    }

    return { block: signed, responses: responses, result: success[0] };
  }

  function findKnownBlock(id) {
    if (typeof id !== 'string' || !id) return null;

    var post = state.posts.find(function (candidate) {
      return candidate.id === id;
    });
    if (post) return post;

    post = state.topicPosts.find(function (candidate) {
      return candidate.id === id;
    });
    if (post) return post;

    var repostPost = state.repostPosts.get(id);
    if (repostPost) return repostPost;

    var repost = state.repostBlocks.find(function (candidate) {
      return candidate && candidate.id === id;
    });
    if (repost) return repost;

    var found = null;
    state.comments.forEach(function (comments) {
      if (found) return;
      found = comments.find(function (candidate) {
        return candidate.id === id;
      });
    });
    return found;
  }

  /**
   * Envia a notificação depois que a interação já foi aceita pelo relay.
   * É best-effort: a curtida/comentário continua válido mesmo se a notificação
   * falhar (por exemplo, se outro cliente já criou uma para a mesma interação).
   */
  async function notifyInteraction(targetBlockId, interaction, kind) {
    var target = findKnownBlock(targetBlockId);
    if (!target || !interaction) return;

    var owner = target.pubkey;
    if (!owner || owner === state.identity.publicKey) return;

    try {
      await publish({
        mode: 'notification',
        query: [
          ['to', owner],
          ['block', target.id],
          ['interaction', interaction.id],
          ['kind', kind],
        ],
        app: APP,
      });
    } catch (error) {
      if (window.console && typeof window.console.warn === 'function') {
        window.console.warn('Notificação não enviada:', error.message);
      }
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Feed                                                                   */
  /* ---------------------------------------------------------------------- */

  function profileOf(pubkey) {
    return state.profiles.get(pubkey) || null;
  }

  function profileData(profile) {
    var content = profile && profile.content;
    if (typeof content === 'string') {
      try {
        content = JSON.parse(content);
      } catch (error) {
        content = { name: content, bio: '' };
      }
    }
    if (!content || typeof content !== 'object') content = {};
    return {
      name: typeof content.name === 'string' ? content.name : '',
      bio: typeof content.bio === 'string' ? content.bio : '',
      image: firstImageRef(content),
    };
  }

  function displayName(pubkey) {
    var profile = profileOf(pubkey);
    var data = profileData(profile);
    var ownName =
      state.identity && sameKey(pubkey, state.identity.publicKey)
        ? state.identity.username
        : '';
    return data.name || ownName || shortKey(pubkey);
  }

  function profileHref(pubkey) {
    return '/perfil.html?pubkey=' + encodeURIComponent(pubkey);
  }

  function postDetailUrl(postId, repostId) {
    var params = new URLSearchParams();
    if (postId) params.set('post', postId);
    if (repostId) params.set('repost', repostId);
    var query = params.toString();
    return '/post.html' + (query ? '?' + query : '');
  }

  function profileLink(className, pubkey, label) {
    var link = el('a', className, label);
    link.href = profileHref(pubkey);
    link.setAttribute('aria-label', 'Abrir perfil de ' + displayName(pubkey));
    return link;
  }

  function ensurePeerProfile(pubkey) {
    if (
      !pubkey ||
      state.profiles.has(pubkey) ||
      state.profileLookups.has(pubkey)
    ) {
      return;
    }

    state.profileLookups.add(pubkey);
    onpostt
      .list({ mode: 'profile', pubkey: pubkey, limit: 1 })
      .then(function (profiles) {
        if (!profiles || !profiles[0]) return;
        state.profiles.set(pubkey, profiles[0]);
        renderContacts();
        updateChatHeader();
        if (sameKey(state.peer, pubkey)) renderChat();
      })
      .catch(function () {
        /* sem perfil público: usa a pubkey abreviada */
      });
  }

  function loadProfilesForKeys(pubkeys) {
    var missing = Array.from(new Set(pubkeys || [])).filter(function (pubkey) {
      return (
        typeof pubkey === 'string' &&
        pubkey &&
        !state.profiles.has(pubkey) &&
        !state.profileLookups.has(pubkey)
      );
    });

    missing.forEach(function (pubkey) {
      state.profileLookups.add(pubkey);
    });

    return Promise.all(
      missing.map(function (pubkey) {
        return onpostt
          .list({ mode: 'profile', pubkey: pubkey, limit: 1 })
          .then(function (profiles) {
            if (profiles && profiles[0]) keepProfile(profiles[0]);
          })
          .catch(function () {
            /* sem perfil público: usa as iniciais da pubkey */
          });
      })
    );
  }

  function repostPostFor(block) {
    var target = queryValue(block, 'block');
    if (!target) return null;
    if (state.repostPosts.has(target)) return state.repostPosts.get(target);
    return (
      state.posts.find(function (post) {
        return post.id === target;
      }) || null
    );
  }

  function buildFeedItems() {
    var items = [];

    state.posts.forEach(function (post) {
      if (!post || !post.id) return;
      items.push({
        kind: 'post',
        post: post,
        created_at: post.created_at || 0,
        sortKey: post.id,
      });
    });

    var seenReposts = new Set();
    state.repostBlocks
      .slice()
      .sort(function (a, b) {
        return (b.created_at || 0) - (a.created_at || 0);
      })
      .slice(0, MAX_REPOSTS)
      .forEach(function (repost) {
        if (!repost || !repost.id || seenReposts.has(repost.id)) return;
        var post = repostPostFor(repost);
        if (!post) return;
        seenReposts.add(repost.id);
        items.push({
          kind: 'repost',
          post: post,
          repost: repost,
          created_at: repost.created_at || post.created_at || 0,
          sortKey: repost.id,
        });
      });

    return items.sort(function (a, b) {
      var byTime = (b.created_at || 0) - (a.created_at || 0);
      if (byTime) return byTime;
      return String(b.sortKey || '').localeCompare(String(a.sortKey || ''));
    });
  }

  function isBlockedPubkey(pubkey) {
    if (typeof pubkey !== 'string' || !pubkey) return false;
    return state.blocked.has(pubkey) || state.blockedBy.has(pubkey);
  }

  function feedItemAllowed(item) {
    var me = state.identity ? state.identity.publicKey : null;
    var actor = item.kind === 'repost' ? item.repost.pubkey : item.post.pubkey;
    if (isBlockedPubkey(actor)) return false;
    if (item.post && isBlockedPubkey(item.post.pubkey)) return false;
    if (state.feedMode !== 'following') return true;
    return Boolean(actor && (actor === me || state.following.has(actor)));
  }

  function buildTopicItems() {
    return state.topicPosts
      .filter(function (post) {
        return post && post.id && post.mode === 'post';
      })
      .map(function (post) {
        return {
          kind: 'post',
          post: post,
          created_at: post.created_at || 0,
          sortKey: post.id,
        };
      })
      .sort(function (a, b) {
        var byTime = (b.created_at || 0) - (a.created_at || 0);
        if (byTime) return byTime;
        return String(b.sortKey || '').localeCompare(String(a.sortKey || ''));
      });
  }

  function updateFeedMoreButton() {
    var button = byId('load-more-posts');
    if (!button) return;
    var visible = Boolean(state.feedHasMore && !state.topicFilter);
    button.hidden = !visible;
    button.disabled = state.feedLoadingMore;
    button.textContent = state.feedLoadingMore ? 'Carregando…' : 'Carregar mais posts';
  }

  function renderFeed() {
    var list = byId('feed-list');
    var empty = byId('feed-empty');
    if (!list) return;

    clear(list);
    updateFeedMoreButton();
    var items = state.topicFilter
      ? buildTopicItems().filter(feedItemAllowed)
      : buildFeedItems().filter(feedItemAllowed);
    var emptyTitle = byId('feed-empty-title');
    var emptyNote = byId('feed-empty-note');

    if (items.length === 0) {
      if (state.topicFilter) {
        if (emptyTitle) {
          emptyTitle.textContent = state.topicLoading
            ? 'Carregando #' + state.topicFilter + '…'
            : 'Nenhum post sobre ' + topicLabel(state.topicFilter) + '.';
        }
        if (emptyNote) {
          emptyNote.textContent = state.topicLoading
            ? 'Buscando publicações no relay.'
            : 'Publique com esse tópico para iniciar a conversa.';
        }
      } else if (emptyTitle) {
        emptyTitle.textContent =
          state.feedMode === 'following'
            ? 'Nenhum post de quem você segue.'
            : 'Nenhum post ainda.';
        if (emptyNote) {
          emptyNote.textContent =
            state.feedMode === 'following'
              ? 'Siga alguém na aba Perfis ou publique o primeiro bloco.'
              : 'Publique o primeiro bloco para ver o protocolo em ação.';
        }
      }
      if (empty) empty.hidden = false;
      return;
    }
    if (empty) empty.hidden = true;

    items.forEach(function (item) {
      list.appendChild(
        renderPost(item.post, item.kind === 'repost' ? item.repost : null)
      );
    });
  }

  function setFeedMode(mode) {
    if (mode !== 'global' && mode !== 'following') return;
    state.feedMode = mode;
    document.querySelectorAll('[data-feed-mode]').forEach(function (button) {
      var active = button.dataset.feedMode === mode;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    renderFeed();
  }

  function renderPostSurfaces() {
    if (!POST_PAGE) renderFeed();
    if (state.detail) renderPostDetail();
  }

  function renderPostDetail() {
    var container = byId('post-detail');
    if (!container) return;

    clear(container);
    var detail = state.detail;
    if (!detail || !detail.post) {
      container.appendChild(
        el('p', 'post-detail-empty', 'Publicação não encontrada ou indisponível.')
      );
      return;
    }

    var title = byId('post-detail-title');
    if (title) title.textContent = detail.repost ? 'Repost' : 'Publicação';

    var article = renderPost(detail.post, detail.repost);
    article.classList.add('post-detail-card');
    container.appendChild(article);
  }

  async function ensureDetailProfiles(post, repost, targetId) {
    var pubkeys = new Set();
    if (post && post.pubkey) pubkeys.add(post.pubkey);
    if (repost && repost.pubkey) pubkeys.add(repost.pubkey);
    (state.comments.get(targetId) || []).forEach(function (comment) {
      if (comment && comment.pubkey) pubkeys.add(comment.pubkey);
    });

    var missing = [];
    pubkeys.forEach(function (pubkey) {
      if (!state.profiles.has(pubkey) && !state.profileLookups.has(pubkey)) {
        missing.push(pubkey);
      }
    });
    missing.forEach(function (pubkey) {
      state.profileLookups.add(pubkey);
    });

    await Promise.all(
      missing.map(function (pubkey) {
        return onpostt
          .list({ mode: 'profile', app: APP, pubkey: pubkey, limit: 1 })
          .then(function (profiles) {
            if (profiles && profiles[0]) state.profiles.set(pubkey, profiles[0]);
          })
          .catch(function () {
            /* sem perfil público: usa a pubkey abreviada */
          });
      })
    );
  }

  async function openPostDetailPage(postId, repostId) {
    var post = null;
    var repost = null;
    var postKey = String(postId || '').trim();
    var repostKey = String(repostId || '').trim();

    if (repostKey) {
      repost = findKnownBlock(repostKey);
      if (!repost || repost.mode !== 'repost') repost = await loadBlockById(repostKey);
      if (repost && repost.mode === 'repost') {
        var repostTarget = queryValue(repost, 'block');
        post = findKnownBlock(repostTarget);
        if (!post || post.mode !== 'post') post = await loadBlockById(repostTarget);
      }
    }

    if (!post && postKey) {
      var candidate = findKnownBlock(postKey);
      if (!candidate || (candidate.mode !== 'post' && candidate.mode !== 'repost')) {
        candidate = await loadBlockById(postKey);
      }
      if (candidate && candidate.mode === 'repost') {
        repost = candidate;
        var target = queryValue(candidate, 'block');
        post = findKnownBlock(target);
        if (!post || post.mode !== 'post') post = await loadBlockById(target);
      } else if (candidate && candidate.mode === 'post') {
        post = candidate;
      }
    }

    if (!post || post.mode !== 'post') {
      state.detail = null;
      renderPostDetail();
      switchView('post');
      return false;
    }

    if (repost && repost.mode !== 'repost') repost = null;

    // Mantém os blocos conhecidos para rotear notificações e interações.
    if (!state.posts.some(function (item) { return item.id === post.id; })) {
      state.posts.unshift(post);
    }
    if (repost && !state.repostBlocks.some(function (item) { return item.id === repost.id; })) {
      state.repostBlocks.unshift(repost);
    }
    if (repost) state.repostPosts.set(post.id, post);

    var targetId = repost ? repost.id : post.id;
    state.detail = { post: post, repost: repost, targetId: targetId };
    // Os comentários não são abertos automaticamente na página de detalhe.
    // O usuário precisa clicar em "Comentar" para carregar a thread.
    await ensureDetailProfiles(post, repost, targetId);
    renderPostDetail();
    switchView('post');
    return true;
  }

  /* ---------------------------------------------------------------------- */
  /* Tópicos e trending                                                     */
  /* ---------------------------------------------------------------------- */

  function renderComposeTopics() {
    var box = byId('compose-topic-chips');
    if (!box) return;

    clear(box);
    if (state.composeTopics.length === 0) {
      box.hidden = true;
      return;
    }

    box.hidden = false;
    state.composeTopics.forEach(function (topic) {
      var chip = el('span', 'topic-chip topic-chip-detected', topicLabel(topic));
      chip.title = 'Tópico detectado no texto';
      chip.setAttribute('aria-label', 'Tópico detectado no texto: ' + topicLabel(topic));
      box.appendChild(chip);
    });
  }

  function updateTopicUrl() {
    if (!window.history || typeof window.history.replaceState !== 'function') return;
    var params = new URLSearchParams(window.location.search);
    params.set('view', 'feed');
    if (state.topicFilter) params.set('topic', state.topicFilter);
    else params.delete('topic');
    var query = params.toString();
    window.history.replaceState(
      null,
      '',
      window.location.pathname + (query ? '?' + query : '')
    );
  }

  function updateTopicBanner() {
    var box = byId('active-topic');
    if (!box) return;

    if (!state.topicFilter) {
      box.hidden = true;
      return;
    }

    box.hidden = false;
    var label = byId('active-topic-name');
    var countNode = byId('active-topic-count');
    if (label) label.textContent = topicLabel(state.topicFilter);

    var count = trendingCount(state.topicFilter);
    if (count === null) count = state.topicPosts.length;
    if (countNode) {
      countNode.textContent = count
        ? count + (count === 1 ? ' post' : ' posts')
        : (state.topicLoading ? 'carregando…' : '');
    }
  }

  async function refreshTopicPosts() {
    var topic = state.topicFilter;
    if (!topic) {
      state.topicPosts = [];
      state.topicLoading = false;
      updateTopicBanner();
      return;
    }

    state.topicLoading = true;
    updateTopicBanner();
    try {
      var posts = await onpostt.list({
        mode: 'post',
        app: APP,
        topic: topic,
        limit: MAX_TOPIC_POSTS,
      });
      if (state.topicFilter !== topic) return;
      state.topicPosts = posts.filter(function (post) {
        return post && post.mode === 'post' && topicsOf(post).indexOf(topic) !== -1;
      });
    } catch (error) {
      if (state.topicFilter === topic) reportError(error.message);
    } finally {
      if (state.topicFilter === topic) {
        state.topicLoading = false;
        updateTopicBanner();
        renderFeed();
      }
    }
  }

  function openTopic(value, options) {
    var topic = normalizeTopic(value);
    if (!topic) {
      reportError('Tópico inválido.');
      return;
    }

    if (POST_PAGE) {
      window.location.assign('/?view=feed&topic=' + encodeURIComponent(topic));
      return;
    }

    var changed = state.topicFilter !== topic;
    state.topicFilter = topic;
    if (changed) state.topicPosts = [];
    state.topicLoading = true;
    updateTopicBanner();
    updateTopicUrl();
    switchView('feed');
    renderFeed();
    refreshTopicPosts().catch(function (error) {
      reportError(error.message);
    });
  }

  function clearTopicFilter() {
    state.topicFilter = null;
    state.topicPosts = [];
    state.topicLoading = false;
    updateTopicBanner();
    updateTopicUrl();
    renderFeed();
  }

  function renderTrending() {
    var list = byId('trending-list');
    var empty = byId('trending-empty');
    var status = byId('trending-status');
    if (!list) return;

    clear(list);
    if (status) status.textContent = state.trendingLoading ? 'Atualizando…' : '';

    if (state.trendingError) {
      if (empty) {
        empty.textContent = state.trendingError;
        empty.hidden = false;
      }
      return;
    }

    if (state.trending.length === 0) {
      if (empty) {
        empty.textContent = state.trendingLoading
          ? 'Carregando tópicos…'
          : 'Nenhum tópico ainda. Publique com #nome para criar o primeiro.';
        empty.hidden = false;
      }
      return;
    }

    if (empty) empty.hidden = true;
    state.trending.forEach(function (item, index) {
      if (!item || !item.topic) return;
      var li = el('li', 'trending-item');
      var button = el('button', 'trending-topic');
      button.type = 'button';
      button.dataset.topic = item.topic;
      button.setAttribute(
        'aria-label',
        'Ver posts sobre ' + topicLabel(item.topic) + ' (' + item.count + ')'
      );

      button.appendChild(el('span', 'trending-rank', String(index + 1)));
      button.appendChild(el('span', 'trending-name', topicLabel(item.topic)));
      button.appendChild(
        el('span', 'trending-count', item.count + (item.count === 1 ? ' post' : ' posts'))
      );
      if (item.latestAt) {
        button.appendChild(el('span', 'trending-time', formatRelative(item.latestAt)));
      }

      li.appendChild(button);
      list.appendChild(li);
    });
  }

  async function refreshTrending(force) {
    var now = Date.now();
    if (!force && now - state.trendingFetchedAt < TRENDING_REFRESH_MS) return;

    state.trendingLoading = true;
    state.trendingError = '';
    renderTrending();

    try {
      var path =
        '/api/trending?app=' +
        encodeURIComponent(APP) +
        '&limit=' +
        TRENDING_LIMIT +
        '&window=' +
        TRENDING_WINDOW_SECONDS;
      var body;
      if (RELAY && typeof RELAY.fetchJSON === 'function') {
        body = await RELAY.fetchJSON(path, {
          headers: { Accept: 'application/json' },
          credentials: 'omit',
        });
      } else {
        var response = await fetch(RELAY.url(path), {
          headers: { Accept: 'application/json' },
          credentials: 'omit',
        });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        body = await response.json();
      }
      if (!body || !Array.isArray(body.topics)) throw new Error('Resposta inválida do relay.');

      state.trending = body.topics
        .filter(function (item) {
          return item && typeof item.topic === 'string';
        })
        .map(function (item) {
          return {
            topic: normalizeTopic(item.topic),
            count: Number.isInteger(item.count) ? item.count : 0,
            latestAt: Number.isFinite(item.latestAt) ? item.latestAt : 0,
          };
        })
        .filter(function (item) {
          return item.topic;
        });
      state.trendingFetchedAt = Date.now();
    } catch (error) {
      state.trendingError = 'Não foi possível carregar os tópicos em alta.';
      if (window.console && typeof window.console.warn === 'function') {
        window.console.warn('Trending indisponível:', error.message);
      }
    } finally {
      state.trendingLoading = false;
      renderTrending();
    }
  }

  function renderPostContent(article, post) {
    var content = post.content;

    if (typeof content === 'string') {
      appendPostText(article, content);
      return;
    }

    if (Array.isArray(content)) {
      if (content.length) article.appendChild(el('p', 'post-content', JSON.stringify(content)));
      return;
    }

    if (!content || typeof content !== 'object') {
      if (content !== undefined && content !== null && content !== '') {
        article.appendChild(el('p', 'post-content', JSON.stringify(content)));
      }
      return;
    }

    var text = typeof content.text === 'string' ? content.text : '';
    if (text) appendPostText(article, text);

    var refs = mediaRefsOf(content);
    if (refs.length) {
      var figure = el('figure', 'post-media');
      article.appendChild(figure);
      var api = mediaApi();
      if (api) {
        api.renderGallery(figure, refs, { alt: text, text: text });
      } else {
        figure.appendChild(el('p', 'post-content muted', 'Mídia indisponível neste relay'));
      }
      return;
    }

    // Objetos com tópicos (e sem texto) são conteúdo válido, não JSON cru.
    if (!text && !Array.isArray(content.topics)) {
      article.appendChild(el('p', 'post-content', JSON.stringify(content)));
    }
  }

  function renderTopics(article, post) {
    var topics = topicsOf(post);
    if (!topics.length) return;

    var row = el('div', 'post-topics');
    row.setAttribute('aria-label', 'Tópicos da publicação');
    topics.forEach(function (topic) {
      var button = el('button', 'topic-chip', topicLabel(topic));
      button.type = 'button';
      button.dataset.action = 'topic';
      button.dataset.topic = topic;
      button.setAttribute('aria-label', 'Ver posts sobre ' + topicLabel(topic));
      row.appendChild(button);
    });
    article.appendChild(row);
  }

  function renderPost(post, repost) {
    var from = post.pubkey;
    var social = repost || post;
    var profile = profileData(profileOf(from));
    var name = profile.name || shortKey(from);
    var isMine = from === state.identity.publicKey;
    var liked = state.likedByMe.has(social.id);
    var likeCount = state.likes.get(social.id) || 0;
    var reposted = state.repostedByMe.has(post.id);
    var repostCount = state.reposts.get(post.id) || 0;
    var comments = state.comments.get(social.id) || [];
    var commentsLoading = state.commentLoading.has(social.id);

    var article = el('article', 'post' + (repost ? ' post-repost' : ''));
    article.dataset.block = post.id;
    article.dataset.social = social.id;
    if (repost) article.dataset.repost = repost.id;

    if (repost) {
      var reposterProfile = profileData(profileOf(repost.pubkey));
      var reposterName =
        repost.pubkey === state.identity.publicKey ? 'Você' : displayName(repost.pubkey);
      var banner = el('div', 'repost-banner');
      banner.appendChild(el('span', 'repost-mark', '↻'));
      var actorLink = profileLink('repost-actor', repost.pubkey, '');
      actorLink.appendChild(
        avatarNode(reposterProfile.name, repost.pubkey, reposterProfile.image)
      );
      actorLink.appendChild(el('span', 'repost-actor-name', reposterName));
      banner.appendChild(actorLink);
      banner.appendChild(el('span', 'repost-text', ' repostou '));
      banner.appendChild(el('span', 'repost-time', formatRelative(repost.created_at)));
      article.appendChild(banner);
    }

    var head = el('div', 'post-head');
    var authorLink = profileLink('post-author-link', from, '');
    authorLink.appendChild(avatarNode(profile.name, from, profile.image));

    var author = el('div', 'post-author');
    author.appendChild(el('strong', '', name));
    author.appendChild(el('small', '', shortKey(from)));
    authorLink.appendChild(author);
    head.appendChild(authorLink);
    head.appendChild(el('span', 'post-time', formatRelative(post.created_at)));
    article.appendChild(head);

    renderPostContent(article, post);
    renderTopics(article, post);

    var actions = el('div', 'post-actions');

    var likeButton = el('button', 'action-button' + (liked ? ' liked' : ''), (liked ? '♥ ' : '♡ ') + 'Curtir' + (likeCount ? ' (' + likeCount + ')' : ''));
    likeButton.type = 'button';
    likeButton.dataset.action = 'like';
    likeButton.dataset.block = social.id;
    likeButton.setAttribute('aria-pressed', liked ? 'true' : 'false');
    actions.appendChild(likeButton);

    // O botão de repost continua apontando para o post original. Em um card de
    // repost ele mostra/remove o repost do usuário; curtidas e comentários,
    // porém, pertencem ao bloco do repost (social.id).
    var repostButton = el(
      'button',
      'action-button' + (reposted ? ' reposted' : ''),
      (reposted ? '↻ Repostado' : '↻ Repostar') + (repostCount ? ' (' + repostCount + ')' : '')
    );
    repostButton.type = 'button';
    repostButton.disabled = state.repostPending.has(post.id);
    repostButton.dataset.action = 'repost';
    repostButton.dataset.block = post.id;
    actions.appendChild(repostButton);

    var commentButton = el(
      'button',
      'action-button',
      'Comentar' +
        (commentsLoading && comments.length === 0
          ? '…'
          : comments.length
            ? ' (' + comments.length + ')'
            : '')
    );
    commentButton.type = 'button';
    commentButton.dataset.action = 'comment';
    commentButton.dataset.block = social.id;
    actions.appendChild(commentButton);

    if (!repost && isMine) {
      var deleteButton = el('button', 'action-button', 'Excluir');
      deleteButton.type = 'button';
      deleteButton.dataset.action = 'delete';
      deleteButton.dataset.block = post.id;
      actions.appendChild(deleteButton);
    }

    if (window.onposttSignature && typeof window.onposttSignature.button === 'function') {
      actions.appendChild(window.onposttSignature.button(post));
    }

    var idLabel = el(
      'span',
      'block-id',
      (repost ? 'repost id ' : 'id ') + String(social.id).slice(0, 12)
    );
    actions.appendChild(idLabel);
    article.appendChild(actions);

    if (state.openComments.has(social.id)) {
      article.appendChild(renderComments(social, comments));
    }

    return article;
  }

  function commentReactionPending(commentId) {
    return (
      state.reactionPending.has(commentId + REACTION_SEP + COMMENT_LIKE) ||
      state.reactionPending.has(commentId + REACTION_SEP + COMMENT_DISLIKE)
    );
  }

  function renderCommentReactions(postId, comment) {
    var reactions = state.reactions.get(comment.id) || new Map();
    var row = el('div', 'comment-reactions');

    COMMENT_REACTIONS.forEach(function (emoji) {
      var count = reactions.get(emoji) || 0;
      var active = state.myReactions.has(comment.id + REACTION_SEP + emoji);
      var label =
        emoji === COMMENT_LIKE ? 'Curtir comentário' : 'Não curtir comentário';
      var removeLabel =
        emoji === COMMENT_LIKE
          ? 'Remover curtida do comentário'
          : 'Remover não curtida do comentário';
      var button = el(
        'button',
        'comment-reaction ' +
          (emoji === COMMENT_LIKE ? 'like' : 'dislike') +
          (active ? ' active' : ''),
        emoji + (count ? ' ' + count : '')
      );
      button.type = 'button';
      button.disabled = commentReactionPending(comment.id);
      button.dataset.action = 'comment-reaction';
      button.dataset.block = postId;
      button.dataset.comment = comment.id;
      button.dataset.emoji = emoji;
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      button.setAttribute(
        'aria-label',
        (active ? removeLabel : label) + (count ? ' (' + count + ')' : '')
      );
      row.appendChild(button);
    });

    return row;
  }

  function renderComments(post, comments) {
    var box = el('div', 'comment-box');
    var list = el('div', 'comment-list');
    var sorted = comments.slice().sort(function (a, b) {
      return a.created_at - b.created_at;
    });
    var loading = state.commentLoading.has(post.id);

    if (loading && sorted.length === 0) {
      list.appendChild(el('p', 'faint small mb-0', 'Carregando comentários…'));
    } else if (sorted.length === 0) {
      list.appendChild(el('p', 'faint small mb-0', 'Nenhum comentário ainda.'));
    } else {
      var ids = new Set(
        sorted
          .map(function (comment) {
            return comment.id;
          })
          .filter(Boolean)
      );
      var byParent = new Map();
      var roots = [];

      sorted.forEach(function (comment) {
        var parent = queryValue(comment, 'parent');
        if (typeof parent === 'string' && parent !== comment.id && ids.has(parent)) {
          if (!byParent.has(parent)) byParent.set(parent, []);
          byParent.get(parent).push(comment);
        } else {
          roots.push(comment);
        }
      });

      var rendered = new Set();

      function buildComment(comment, depth) {
        if (!comment || rendered.has(comment.id)) return null;
        rendered.add(comment.id);

        var item = el('div', 'comment' + (depth ? ' reply' : ''));
        var meta = el('div', 'comment-meta');
        var commentData = profileData(profileOf(comment.pubkey));
        var author = profileLink('comment-author-link', comment.pubkey, '');
        author.appendChild(
          avatarNode(commentData.name, comment.pubkey, commentData.image, 'avatar-small')
        );

        var authorMeta = el('div', 'post-author');
        authorMeta.appendChild(el('strong', '', displayName(comment.pubkey)));
        authorMeta.appendChild(el('small', '', formatRelative(comment.created_at)));
        author.appendChild(authorMeta);
        meta.appendChild(author);

        var actions = el('div', 'comment-actions');
        var replyButton = el('button', 'comment-action', 'Responder');
        replyButton.type = 'button';
        replyButton.dataset.action = 'reply';
        replyButton.dataset.block = post.id;
        replyButton.dataset.comment = comment.id;
        actions.appendChild(replyButton);

        if (comment.pubkey === state.identity.publicKey) {
          var deleteButton = el('button', 'comment-action danger', 'Excluir');
          deleteButton.type = 'button';
          deleteButton.dataset.action = 'delete-comment';
          deleteButton.dataset.block = post.id;
          deleteButton.dataset.comment = comment.id;
          actions.appendChild(deleteButton);
        }

        meta.appendChild(actions);
        item.appendChild(meta);
        item.appendChild(
          el('span', 'comment-text', typeof comment.content === 'string' ? comment.content : '')
        );
        item.appendChild(renderCommentReactions(post.id, comment));

        var replies = byParent.get(comment.id) || [];
        if (replies.length) {
          var childBox = el('div', 'comment-replies');
          replies.forEach(function (reply) {
            var child = buildComment(reply, depth + 1);
            if (child) childBox.appendChild(child);
          });
          item.appendChild(childBox);
        }

        return item;
      }

      roots.forEach(function (comment) {
        var node = buildComment(comment, 0);
        if (node) list.appendChild(node);
      });

      // Proteção contra ciclos ou pais ausentes.
      sorted.forEach(function (comment) {
        if (rendered.has(comment.id)) return;
        var node = buildComment(comment, 0);
        if (node) list.appendChild(node);
      });
    }

    box.appendChild(list);

    var replyId = state.replyTo.get(post.id) || null;
    if (replyId && !sorted.some(function (comment) { return comment.id === replyId; })) {
      state.replyTo.delete(post.id);
      replyId = null;
    }

    if (replyId) {
      var replyComment = sorted.find(function (comment) { return comment.id === replyId; });
      var indicator = el('div', 'reply-indicator');
      indicator.appendChild(
        el(
          'span',
          '',
          'Respondendo a ' + (replyComment ? displayName(replyComment.pubkey) : 'comentário') + '…'
        )
      );
      var cancelButton = el('button', 'comment-action', 'Cancelar');
      cancelButton.type = 'button';
      cancelButton.dataset.action = 'cancel-reply';
      cancelButton.dataset.block = post.id;
      indicator.appendChild(cancelButton);
      box.appendChild(indicator);
    }

    var form = el('form', 'comment-form');
    form.dataset.block = post.id;

    var input = el('input', 'input');
    input.type = 'text';
    input.maxLength = 1000;
    input.placeholder = replyId ? 'Escreva uma resposta…' : 'Escreva um comentário…';
    input.value = state.commentDrafts.get(post.id) || '';
    input.dataset.draft = post.id;
    form.appendChild(input);

    var submit = el('button', 'btn btn-primary btn-small', 'Enviar');
    submit.type = 'submit';
    form.appendChild(submit);

    box.appendChild(form);
    return box;
  }

  /**
   * Atualiza apenas os botões de curtir de um bloco, sem recriar o feed.
   * Um re-render completo limpava a lista e forçava imagens/vídeos a serem
   * recarregados, causando o "flash" visual ao curtir.
   */
  function updateLikeSurface(blockId) {
    if (!blockId) return;
    var liked = state.likedByMe.has(blockId);
    var count = state.likes.get(blockId) || 0;
    var label = (liked ? '♥ ' : '♡ ') + 'Curtir' + (count ? ' (' + count + ')' : '');

    document.querySelectorAll('[data-action="like"]').forEach(function (button) {
      if (button.dataset.block !== blockId) return;
      button.classList.toggle('liked', liked);
      button.dataset.label = label;
      button.textContent = label;
      button.setAttribute('aria-pressed', liked ? 'true' : 'false');
    });
  }

  async function handleLike(button, blockId) {
    setBusy(button, true);
    try {
      var output = await publish({
        mode: 'like',
        query: [['block', blockId]],
        app: APP,
      });

      var added = false;
      if (output.result.action === 'removed') {
        state.likes.set(blockId, Math.max(0, (state.likes.get(blockId) || 1) - 1));
        state.likedByMe.delete(blockId);
      } else {
        state.likes.set(blockId, (state.likes.get(blockId) || 0) + 1);
        state.likedByMe.add(blockId);
        added = true;
      }

      // Atualiza o botão imediatamente; a notificação é best-effort e não pode
      // atrasar o feedback nem disparar recarga do feed.
      updateLikeSurface(blockId);
      if (added) {
        notifyInteraction(blockId, output.block, 'like').catch(function () {
          /* notificação é opcional e já registra aviso no console */
        });
      }
    } catch (error) {
      reportError(error.message);
    } finally {
      setBusy(button, false);
    }
  }

  function rememberRepost(block) {
    if (!block || block.mode !== 'repost') return;
    var target = queryValue(block, 'block');
    state.repostBlocks = state.repostBlocks.filter(function (candidate) {
      return !(
        candidate &&
        candidate.pubkey === block.pubkey &&
        queryValue(candidate, 'block') === target
      );
    });
    state.repostBlocks.unshift(block);

    var post =
      state.posts.find(function (candidate) {
        return candidate.id === target;
      }) ||
      state.repostPosts.get(target) ||
      null;
    if (post) state.repostPosts.set(target, post);
  }

  function forgetRepost(blockId) {
    var me = state.identity ? state.identity.publicKey : null;
    state.repostBlocks = state.repostBlocks.filter(function (candidate) {
      return !(
        candidate &&
        candidate.pubkey === me &&
        queryValue(candidate, 'block') === blockId
      );
    });
  }

  async function handleRepost(button, blockId) {
    if (state.repostPending.has(blockId)) return;
    state.repostPending.add(blockId);
    setBusy(button, true);

    try {
      var output = await publish({
        mode: 'repost',
        query: [['block', blockId]],
        app: APP,
      });

      if (output.result.action === 'removed') {
        state.reposts.set(blockId, Math.max(0, (state.reposts.get(blockId) || 1) - 1));
        state.repostedByMe.delete(blockId);
        forgetRepost(blockId);
        if (
          state.detail &&
          state.detail.repost &&
          state.detail.repost.pubkey === state.identity.publicKey &&
          queryValue(state.detail.repost, 'block') === blockId
        ) {
          state.detail = {
            post: state.detail.post,
            repost: null,
            targetId: state.detail.post.id,
          };
          state.openComments.add(state.detail.targetId);
          if (POST_PAGE && window.history && typeof window.history.replaceState === 'function') {
            window.history.replaceState(null, '', postDetailUrl(state.detail.post.id));
          }
        }
        toast('Repost removido.');
      } else {
        state.reposts.set(blockId, (state.reposts.get(blockId) || 0) + 1);
        state.repostedByMe.add(blockId);
        rememberRepost(output.block);
        await notifyInteraction(blockId, output.block, 'repost');
        toast('Post repostado.');
      }

      renderPostSurfaces();
    } catch (error) {
      reportError(error.message);
    } finally {
      state.repostPending.delete(blockId);
      setBusy(button, false);
    }
  }

  async function toggleReaction(blockId, emoji) {
    var output = await publish({
      mode: 'reaction',
      query: [
        ['block', blockId],
        ['reaction', emoji],
      ],
      app: APP,
    });

    var key = blockId + REACTION_SEP + emoji;
    var reactions = state.reactions.get(blockId) || new Map();
    var count = reactions.get(emoji) || 0;

    if (output.result.action === 'removed') {
      reactions.set(emoji, Math.max(0, count - 1));
      state.myReactions.delete(key);
    } else {
      reactions.set(emoji, count + 1);
      state.myReactions.add(key);
      await notifyInteraction(blockId, output.block, 'reaction');
    }

    state.reactions.set(blockId, reactions);
    return output;
  }

  async function handleCommentReaction(button, commentId, emoji) {
    // O alvo da reação é o bloco do post (dataset.block). Sem esta referência,
    // o finally falhava antes de atualizar a thread de comentários.
    var blockId = button && button.dataset ? button.dataset.block : '';
    var likeKey = commentId + REACTION_SEP + COMMENT_LIKE;
    var dislikeKey = commentId + REACTION_SEP + COMMENT_DISLIKE;
    if (state.reactionPending.has(likeKey) || state.reactionPending.has(dislikeKey)) return;
    if (!onpostt.isValidReaction(emoji)) {
      reportError('Reação inválida.');
      return;
    }

    state.reactionPending.add(likeKey);
    state.reactionPending.add(dislikeKey);
    button.disabled = true;

    try {
      var active = state.myReactions.has(commentId + REACTION_SEP + emoji);
      if (active) {
        await toggleReaction(commentId, emoji);
      } else {
        var opposite = emoji === COMMENT_LIKE ? COMMENT_DISLIKE : COMMENT_LIKE;
        if (state.myReactions.has(commentId + REACTION_SEP + opposite)) {
          await toggleReaction(commentId, opposite);
        }
        await toggleReaction(commentId, emoji);
      }
    } catch (error) {
      reportError(error.message);
    } finally {
      state.reactionPending.delete(likeKey);
      state.reactionPending.delete(dislikeKey);
      button.disabled = false;
      // Atualiza só a thread de comentários; o post e suas imagens continuam
      // intactos, sem o re-render completo do feed.
      updateCommentSurface(blockId, true);
    }
  }

  function handleReply(blockId, commentId) {
    state.replyTo.set(blockId, commentId);
    state.openComments.add(blockId);
    updateCommentSurface(blockId);
    if (!state.commentLoaded.has(blockId)) {
      loadCommentsFor(blockId).catch(function (error) {
        reportError(error.message);
      });
    } else {
      ensureCommentSubscription(blockId);
    }

    var form =
      (byId('feed-list') &&
        byId('feed-list').querySelector('.comment-form[data-block="' + blockId + '"]')) ||
      (byId('post-detail') &&
        byId('post-detail').querySelector('.comment-form[data-block="' + blockId + '"]'));
    if (form) {
      var input = form.querySelector('input');
      if (input) input.focus();
    }
  }

  function handleCancelReply(blockId) {
    state.replyTo.delete(blockId);
    updateCommentSurface(blockId);
  }

  function handleCommentToggle(blockId) {
    if (state.openComments.has(blockId)) {
      state.openComments.delete(blockId);
      commentSurfacePending.delete(blockId);
      stopCommentSubscription(blockId);
      // Ao reabrir, o histórico é consultado de novo. Isso reflete exclusões
      // feitas enquanto a thread estava fechada e evita reutilizar cache velho.
      state.commentLoaded.delete(blockId);
      updateCommentSurface(blockId);
      return;
    }

    state.openComments.add(blockId);
    updateCommentSurface(blockId);
    if (state.commentLoaded.has(blockId)) {
      ensureCommentSubscription(blockId);
    } else {
      loadCommentsFor(blockId).catch(function (error) {
        reportError(error.message);
      });
    }
  }

  async function handleComment(form, blockId) {
    var input = form.querySelector('input');
    var content = input ? input.value.trim() : '';
    if (!content) return;

    var button = form.querySelector('button[type="submit"]');
    setBusy(button, true);

    var query = [['block', blockId]];
    var parent = state.replyTo.get(blockId);
    if (parent) query.push(['parent', parent]);

    try {
      var output = await publish({
        mode: 'comment',
        query: query,
        content: content,
        app: APP,
      });
      mergeLiveComments(blockId, [output.block]);
      ensureCommentSubscription(blockId);
      await notifyInteraction(blockId, output.block, 'comment');
      state.commentDrafts.delete(blockId);
      state.replyTo.delete(blockId);
      updateCommentSurface(blockId);
      toast(parent ? 'Resposta publicada.' : 'Comentário publicado.');
    } catch (error) {
      reportError(error.message);
    } finally {
      setBusy(button, false);
    }
  }

  async function handleDeleteComment(blockId, commentId) {
    var confirmed = window.confirm('Excluir este comentário?');
    if (!confirmed) return;

    try {
      await publish({
        mode: 'delete',
        query: [['block', commentId]],
        app: APP,
      });
      state.replyTo.delete(blockId);
      state.comments.set(
        blockId,
        (state.comments.get(blockId) || []).filter(function (comment) {
          return comment.id !== commentId;
        })
      );
      updateCommentSurface(blockId);
      toast('Comentário excluído.');
    } catch (error) {
      reportError(error.message);
    }
  }

  function clearCommentThreadState(blockId) {
    if (!blockId) return;
    state.openComments.delete(blockId);
    state.commentLoaded.delete(blockId);
    state.commentLoading.delete(blockId);
    state.commentDrafts.delete(blockId);
    state.replyTo.delete(blockId);
    state.comments.delete(blockId);
    stopCommentSubscription(blockId);
    commentSurfacePending.delete(blockId);
  }

  async function handleDelete(blockId) {
    var confirmed = window.confirm('Excluir este post? O bloco de exclusão é público.');
    if (!confirmed) return;

    try {
      await publish({
        mode: 'delete',
        query: [['block', blockId]],
        app: APP,
      });
      var wasInFeed = state.posts.some(function (post) {
        return post && post.id === blockId;
      });
      // Comentários de cartões de repost usam o id do repost, não o do post
      // original. Ao excluir o post, essas threads também precisam sumir.
      var removedRepostIds = state.repostBlocks
        .filter(function (repost) {
          return (
            repost &&
            repost.id &&
            String(queryValue(repost, 'block') || '').toLowerCase() ===
              String(blockId).toLowerCase()
          );
        })
        .map(function (repost) {
          return repost.id;
        });

      state.posts = state.posts.filter(function (post) {
        return post.id !== blockId;
      });
      state.topicPosts = state.topicPosts.filter(function (post) {
        return !post || post.id !== blockId;
      });
      state.repostPosts.delete(blockId);
      state.repostBlocks = state.repostBlocks.filter(function (block) {
        return queryValue(block, 'block') !== blockId;
      });
      if (wasInFeed && state.feedOffset > 0) state.feedOffset -= 1;
      removedRepostIds.forEach(clearCommentThreadState);
      clearCommentThreadState(blockId);
      if (state.detail && state.detail.post && state.detail.post.id === blockId) {
        state.detail = null;
        if (POST_PAGE) {
          window.location.assign('/?view=feed');
          return;
        }
      }
      renderPostSurfaces();
      toast('Post marcado como excluído.');
    } catch (error) {
      reportError(error.message);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Perfis                                                                 */
  /* ---------------------------------------------------------------------- */

  function renderProfiles() {
    var list = byId('profiles-list');
    var empty = byId('profiles-empty');
    if (!list) return;

    clear(list);
    var rawTerm = state.profileQuery.trim();
    var term = rawTerm.toLowerCase();
    var context = byId('profiles-context');
    var loadMore = byId('load-more-profiles');

    var profiles;
    if (term) {
      profiles = Array.from(state.profileSearchResults.values())
        .filter(function (profile) {
          if (!profile || typeof profile.pubkey !== 'string') return false;
          if (isBlockedPubkey(profile.pubkey)) return false;
          return (
            displayName(profile.pubkey).toLowerCase().includes(term) ||
            profile.pubkey.toLowerCase().includes(term)
          );
        })
        .sort(function (a, b) {
          return displayName(a.pubkey).localeCompare(displayName(b.pubkey), 'pt-BR');
        });
    } else {
      profiles = state.suggestedPubkeys
        .map(function (pubkey) {
          return state.profiles.get(pubkey);
        })
        .filter(function (profile) {
          return (
            profile &&
            typeof profile.pubkey === 'string' &&
            !isBlockedPubkey(profile.pubkey)
          );
        })
        .sort(function (a, b) {
          return displayName(a.pubkey).localeCompare(displayName(b.pubkey), 'pt-BR');
        });
    }

    if (context) {
      if (term) {
        context.textContent = state.profileSearchLoading
          ? 'Buscando perfis no relay…'
          : 'Resultados para “' + rawTerm + '”.';
      } else {
        context.textContent =
          'Perfis sugeridos a partir de quem você segue, seus seguidores e autores do feed.';
      }
    }

    if (loadMore) {
      loadMore.hidden = !term || !state.profileSearchHasMore;
      loadMore.disabled = state.profileSearchLoading;
      loadMore.textContent = state.profileSearchLoading
        ? 'Carregando…'
        : 'Carregar mais perfis';
    }

    if (profiles.length === 0) {
      if (empty) {
        empty.hidden = false;
        var title = empty.querySelector('p');
        var note = empty.querySelectorAll('p')[1];
        if (title) {
          title.textContent = term
            ? state.profileSearchLoading
              ? 'Buscando perfis…'
              : 'Nenhum perfil corresponde a “' + rawTerm + '”.'
            : 'Nenhum perfil sugerido ainda.';
        }
        if (note) {
          note.textContent = term
            ? state.profileSearchLoading
              ? 'Consultando o relay.'
              : 'Tente outro nome ou uma pubkey completa.'
            : 'Siga alguém, interaja no feed ou busque por nome/pubkey.';
        }
      }
      return;
    }
    if (empty) empty.hidden = true;

    profiles.forEach(function (profile) {
      list.appendChild(renderProfileCard(profile));
    });
  }

  function resetProfileSearch() {
    state.profileSearchSeq += 1;
    state.profileSearchResults = new Map();
    state.profileSearchTerm = '';
    state.profileSearchOffset = 0;
    state.profileSearchHasMore = false;
    state.profileSearchLoading = false;
  }

  async function searchProfilesFromRelay(term, options) {
    var value = typeof term === 'string' ? term.trim() : '';
    if (!value) {
      resetProfileSearch();
      renderProfiles();
      return;
    }

    var append = Boolean(options && options.append);
    if (append && (!state.profileSearchHasMore || state.profileSearchLoading)) return;

    if (!append) {
      state.profileSearchResults = new Map();
      state.profileSearchOffset = 0;
      state.profileSearchHasMore = false;
    }

    var seq = ++state.profileSearchSeq;
    state.profileSearchTerm = value;
    state.profileSearchLoading = true;
    renderProfiles();

    try {
      var list;
      if (!append && window.onpostt.isValidPublicKey(value)) {
        // Pubkey completa é consulta exata, independente da paginação.
        list = await onpostt.list({
          mode: 'profile',
          app: APP,
          pubkey: value,
          limit: 1,
        });
        list.forEach(keepProfile);
        list.forEach(function (profile) {
          if (profile && profile.pubkey) {
            state.profileSearchResults.set(profile.pubkey, profile);
          }
        });
        state.profileSearchOffset = 1;
        state.profileSearchHasMore = false;
      } else {
        var offset = append ? state.profileSearchOffset : 0;
        list = await onpostt.list({
          mode: 'profile',
          app: APP,
          limit: PROFILE_SEARCH_PAGE,
          offset: offset,
        });
        list.forEach(keepProfile);
        list.forEach(function (profile) {
          if (profile && profile.pubkey) {
            state.profileSearchResults.set(profile.pubkey, profile);
          }
        });
        state.profileSearchOffset = offset + PROFILE_SEARCH_PAGE;
        state.profileSearchHasMore =
          (list.length >= PROFILE_SEARCH_PAGE || Boolean(list.truncated)) &&
          state.profileSearchOffset < MAX_PROFILE_SEARCH;
      }
    } catch (error) {
      if (seq === state.profileSearchSeq) {
        state.profileSearchHasMore = false;
        reportError(error.message);
      }
    } finally {
      if (seq === state.profileSearchSeq) {
        state.profileSearchLoading = false;
        renderProfiles();
      }
    }
  }

  function scheduleProfileSearch() {
    if (profileSearchTimer) {
      clearTimeout(profileSearchTimer);
      profileSearchTimer = null;
    }

    var term = state.profileQuery.trim();
    if (!term) {
      resetProfileSearch();
      renderProfiles();
      return;
    }

    state.profileSearchSeq += 1;
    state.profileSearchResults = new Map();
    state.profileSearchOffset = 0;
    state.profileSearchHasMore = false;
    state.profileSearchLoading = true;
    renderProfiles();

    profileSearchTimer = setTimeout(function () {
      profileSearchTimer = null;
      searchProfilesFromRelay(term).catch(function (error) {
        reportError(error.message);
      });
    }, 350);
  }

  function renderProfileCard(profile) {
    var data = profileData(profile);
    var pubkey = profile.pubkey;
    var isMine = pubkey === state.identity.publicKey;
    var following = state.following.has(pubkey);
    var followsMe = state.followers.has(pubkey);

    var card = el('article', 'profile-card');
    var head = el('div', 'profile-card-head');
    var headLink = profileLink('profile-card-link', pubkey, '');
    headLink.appendChild(avatarNode(data.name, pubkey, data.image));

    var meta = el('div', 'post-author');
    meta.appendChild(el('strong', '', data.name || shortKey(pubkey)));
    meta.appendChild(el('small', '', shortKey(pubkey)));
    headLink.appendChild(meta);
    head.appendChild(headLink);
    card.appendChild(head);

    card.appendChild(el('p', 'profile-bio', data.bio || (isMine ? 'Sem bio ainda.' : 'Sem bio.')));

    var actions = el('div', 'profile-actions');
    actions.appendChild(profileLink('btn btn-small btn-ghost', pubkey, 'Ver perfil'));

    if (isMine) {
      actions.appendChild(el('span', 'pill pill-accent', 'você'));
    } else {
      var followLabel = following
        ? 'Deixar de seguir'
        : followsMe
          ? 'Seguir de volta'
          : 'Seguir';
      var followButton = el('button', 'btn btn-small' + (following ? ' btn-ghost' : ' btn-primary'), followLabel);
      followButton.type = 'button';
      followButton.dataset.action = 'follow';
      followButton.dataset.pubkey = pubkey;
      actions.appendChild(followButton);

      var chatButton = el('button', 'btn btn-small', 'Mensagem');
      chatButton.type = 'button';
      chatButton.dataset.action = 'chat';
      chatButton.dataset.pubkey = pubkey;
      actions.appendChild(chatButton);
    }

    card.appendChild(actions);
    return card;
  }

  function fillProfileForm() {
    if (state.profileDirty) return;
    var profile = state.profiles.get(state.identity.publicKey);
    var data = profileData(profile);
    var name = byId('profile-name');
    var bio = byId('profile-bio');
    var fallback =
      state.identity.username || 'anon-' + state.identity.publicKey.slice(2, 6);
    if (name) name.value = data.name || fallback;
    if (bio) bio.value = data.bio || '';
    if (state.pendingProfileImage && state.pendingProfileImage.previewUrl) {
      try {
        URL.revokeObjectURL(state.pendingProfileImage.previewUrl);
      } catch (error) {
        /* ignore */
      }
    }
    state.profilePhoto = data.image;
    state.pendingProfileImage = null;
    state.profileImageRemoved = false;
    renderProfilePhoto();
  }

  async function ensureOwnProfileBlock() {
    if (!state.identity || !state.identity.username || !state.identity.privateKey) {
      return;
    }

    var me = state.identity.publicKey;
    var unreachable = false;
    var stopWatch = onpostt.on('error', function (event) {
      if (event && event.type === 'http') unreachable = true;
    });
    var existing;
    try {
      existing = await onpostt.list({ mode: 'profile', pubkey: me, app: APP, limit: 1 });
    } finally {
      if (typeof stopWatch === 'function') stopWatch();
    }
    if (existing && existing.length) return;
    // Relays fora do ar também devolvem lista vazia. Nesse caso não publique
    // um perfil vazio por cima de um perfil que já existe.
    if (unreachable) return;

    var output = await publish({
      mode: 'profile',
      query: [],
      content: { name: state.identity.username, bio: '' },
      app: APP,
    });

    if (output && output.block && output.block.pubkey) {
      state.profiles.set(output.block.pubkey, output.block);
      fillProfileForm();
      renderProfiles();
      renderFeed();
    }

    await refreshProfiles();
    renderFeed();
  }

  async function handleProfileSave(event) {
    event.preventDefault();
    var nameInput = byId('profile-name');
    var bioInput = byId('profile-bio');
    var name = nameInput ? nameInput.value.trim() : '';
    var bio = bioInput ? bioInput.value.trim() : '';
    if (!name) {
      toast('Informe um nome para o perfil.', true);
      nameInput && nameInput.focus();
      return;
    }

    var content = { name: name, bio: bio };
    var pending = state.pendingProfileImage;
    var existing = !state.profileImageRemoved ? state.profilePhoto : null;

    var button = byId('save-profile');
    var hint = byId('profile-image-hint');
    var previousHint = hint ? hint.textContent : '';
    setBusy(button, true);

    try {
      var imageRef = isMediaRef(existing) ? existing : null;
      if (pending) {
        if (hint) hint.textContent = 'Enviando foto do perfil…';
        var upload = mediaApi().upload({
          blob: pending.blob || pending.file,
          kind: 'image',
          mime: pending.mime,
          name: pending.originalName || '',
          encrypted: false,
          privateKey: state.identity.privateKey,
        });
        var media = await upload.promise;
        imageRef = mediaApi().reference(media, {
          mime: pending.mime,
          width: pending.width,
          height: pending.height,
        });
      }

      if (imageRef) content.media = [imageRef];

      var output = await publish({
        mode: 'profile',
        query: [],
        content: content,
        app: APP,
      });
      if (output && output.block && output.block.pubkey) {
        state.profiles.set(output.block.pubkey, output.block);
        updateIdentityUi();
      }
      if (pending && pending.previewUrl) {
        try {
          URL.revokeObjectURL(pending.previewUrl);
        } catch (error) {
          /* ignore */
        }
      }
      state.profileDirty = false;
      state.pendingProfileImage = null;
      state.profileImageRemoved = false;
      state.profilePhoto = imageRef;
      await refreshProfiles();
      renderProfiles();
      renderFeed();
      toast('Perfil atualizado.');
    } catch (error) {
      reportError(error.message);
    } finally {
      if (hint) hint.textContent = previousHint || 'JPEG, PNG, WebP ou GIF (até 10 MB).';
      setBusy(button, false);
    }
  }

  async function notifyFollow(followBlock, pubkey) {
    if (!followBlock || !followBlock.id || !pubkey) return;
    try {
      await publish({
        mode: 'notification',
        query: [
          ['to', pubkey],
          ['block', followBlock.id],
          ['interaction', followBlock.id],
          ['kind', 'follow'],
        ],
        app: APP,
      });
    } catch (error) {
      if (window.console && typeof window.console.warn === 'function') {
        window.console.warn('Notificação de follow não enviada:', error.message);
      }
    }
  }

  async function handleFollow(button, pubkey) {
    if (isBlockedPubkey(pubkey)) {
      toast('Desbloqueie este usuário para seguir.', true);
      return;
    }

    setBusy(button, true);
    try {
      var output = await publish({
        mode: 'follow',
        query: [
          ['follower', state.identity.publicKey],
          ['following', pubkey],
        ],
        app: APP,
      });

      if (output.result.action === 'removed') {
        state.following.delete(pubkey);
      } else {
        state.following.add(pubkey);
        await notifyFollow(output.block, pubkey);
      }

      renderProfiles();
      renderNotifications();
      renderFeed();
      toast(output.result.action === 'removed' ? 'Deixou de seguir.' : 'Seguindo.');
    } catch (error) {
      reportError(error.message);
    } finally {
      setBusy(button, false);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Notificações                                                           */
  /* ---------------------------------------------------------------------- */

  function notificationPhrase(kind, targetMode) {
    var onComment = targetMode === 'comment';
    if (kind === 'follow') return 'começou a te seguir';
    if (kind === 'comment') {
      return onComment ? 'comentou no seu comentário' : 'comentou na sua publicação';
    }
    if (kind === 'reaction') {
      return onComment ? 'reagiu ao seu comentário' : 'reagiu à sua publicação';
    }
    if (kind === 'repost') return 'repostou sua publicação';
    return onComment ? 'curtiu seu comentário' : 'curtiu sua publicação';
  }

  function blockSnippet(block) {
    if (!block) return '';
    if (typeof block.content === 'string') return block.content.trim();
    if (block.content && typeof block.content === 'object') {
      if (typeof block.content.text === 'string') return block.content.text.trim();
      if (mediaRefsOf(block.content).length) return 'publicação com mídia';
    }
    return '';
  }

  function unreadNotificationCount() {
    return state.notifications.filter(function (notification) {
      return (
        notification &&
        notification.id &&
        !isBlockedPubkey(notification.pubkey) &&
        !state.notificationRead.has(notification.id)
      );
    }).length;
  }

  function updateNotificationBadge() {
    var badge = byId('notification-badge');
    if (!badge) return;
    var unread = unreadNotificationCount();
    badge.hidden = unread === 0;
    badge.textContent = unread > 99 ? '99+' : String(unread);
  }

  async function persistNotificationReads(ids) {
    if (!ids.length) return;
    await publish({
      mode: 'notification_read',
      query: [],
      content: { read: ids },
      app: APP,
    });
  }

  async function markNotificationRead(id) {
    if (!id || state.notificationRead.has(id)) return;
    state.notificationRead.add(id);
    renderNotifications();

    try {
      await persistNotificationReads([id]);
      // Uma atualização automática pode ter recarregado as confirmações
      // enquanto o bloco era publicado. Reaplica o estado local confirmado.
      state.notificationRead.add(id);
      renderNotifications();
    } catch (error) {
      state.notificationRead.delete(id);
      renderNotifications();
      reportError(error.message);
    }
  }

  async function markAllNotificationsRead() {
    var unread = state.notifications
      .filter(function (notification) {
        return notification && notification.id && !state.notificationRead.has(notification.id);
      })
      .map(function (notification) {
        return notification.id;
      });

    if (unread.length === 0) {
      toast('Nenhuma notificação nova.');
      return;
    }

    var button = byId('mark-notifications-read');
    setBusy(button, true);
    unread.forEach(function (id) {
      state.notificationRead.add(id);
    });
    renderNotifications();

    try {
      await persistNotificationReads(unread);
      unread.forEach(function (id) {
        state.notificationRead.add(id);
      });
      renderNotifications();
      toast(unread.length === 1 ? 'Notificação marcada como lida.' : unread.length + ' notificações marcadas como lidas.');
    } catch (error) {
      unread.forEach(function (id) {
        state.notificationRead.delete(id);
      });
      renderNotifications();
      reportError(error.message);
    } finally {
      setBusy(button, false);
    }
  }

  function toggleReadNotifications() {
    state.showReadNotifications = !state.showReadNotifications;
    var button = byId('toggle-read-notifications');
    if (button) {
      button.textContent = state.showReadNotifications ? 'Ocultar lidas' : 'Mostrar lidas';
      button.setAttribute('aria-pressed', state.showReadNotifications ? 'true' : 'false');
    }
    renderNotifications();
  }

  function renderNotifications() {
    var list = byId('notification-list');
    var empty = byId('notifications-empty');
    if (!list) return;

    clear(list);
    updateNotificationBadge();

    var visible = state.notifications
      .filter(function (notification) {
        if (!notification || !notification.id) return false;
        if (isBlockedPubkey(notification.pubkey)) return false;
        return state.showReadNotifications || !state.notificationRead.has(notification.id);
      })
      .sort(function (a, b) {
        return b.created_at - a.created_at;
      });

    if (visible.length === 0) {
      if (empty) {
        empty.hidden = false;
        var title = empty.querySelector('p');
        if (title) {
          title.textContent = state.showReadNotifications
            ? 'Nenhuma notificação.'
            : 'Nenhuma notificação nova.';
        }
      }
      return;
    }
    if (empty) empty.hidden = true;

    visible.forEach(function (notification) {
      var targetId = queryValue(notification, 'block');
      var interactionId = queryValue(notification, 'interaction');
      var kind = queryValue(notification, 'kind');
      var target = findKnownBlock(targetId);
      var interaction = findKnownBlock(interactionId);
      var targetMode = kind === 'follow' ? 'follow' : target ? target.mode : 'post';
      var unread = !state.notificationRead.has(notification.id);
      var name = displayName(notification.pubkey);

      var item = el('article', 'notification-item' + (unread ? ' unread' : ''));
      item.dataset.action = 'open-notification';
      item.dataset.notification = notification.id;
      item.dataset.block = targetId || '';
      item.tabIndex = 0;
      item.setAttribute('role', 'button');
      item.setAttribute(
        'aria-label',
        name + ' ' + notificationPhrase(kind, targetMode) + (unread ? ' (não lida)' : '')
      );

      var head = el('div', 'notification-head');
      head.appendChild(
        avatarNode(
          name,
          notification.pubkey,
          profileData(profileOf(notification.pubkey)).image
        )
      );

      var text = el('p', 'notification-text');
      text.appendChild(el('strong', '', name));
      text.appendChild(document.createTextNode(' ' + notificationPhrase(kind, targetMode)));
      head.appendChild(text);
      head.appendChild(el('span', 'notification-time', formatRelative(notification.created_at)));
      item.appendChild(head);

      var excerpt =
        kind === 'follow'
          ? ''
          : kind === 'comment' && interaction
            ? blockSnippet(interaction)
            : blockSnippet(target);
      if (excerpt) {
        item.appendChild(el('p', 'notification-quote', '“' + excerpt.slice(0, 240) + '”'));
      }

      if (kind === 'follow' && !state.following.has(notification.pubkey)) {
        var actions = el('div', 'notification-actions');
        var followBack = el('button', 'btn btn-small btn-primary', 'Seguir de volta');
        followBack.type = 'button';
        followBack.dataset.action = 'follow';
        followBack.dataset.pubkey = notification.pubkey;
        actions.appendChild(followBack);
        item.appendChild(actions);
      }

      if (kind !== 'follow') {
        var meta = el('div', 'notification-meta');
        meta.appendChild(el('span', 'block-id', 'interação ' + String(interactionId || '').slice(0, 12)));
        meta.appendChild(el('span', 'block-id', 'bloco ' + String(targetId || '').slice(0, 12)));
        item.appendChild(meta);
      }

      list.appendChild(item);
    });
  }

  async function refreshNotifications() {
    var results = await Promise.all([
      onpostt.list({
        mode: 'notification',
        app: APP,
        query: [['to', state.identity.publicKey]],
        limit: MAX_NOTIFICATIONS,
      }),
      onpostt.list({
        mode: 'notification_read',
        app: APP,
        pubkey: state.identity.publicKey,
        limit: MAX_SOCIAL,
      }),
    ]);

    state.notifications = results[0].filter(function (notification) {
      return notification && notification.mode === 'notification';
    });

    var read = new Set();
    results[1].forEach(function (receipt) {
      var ids = receipt && receipt.content && receipt.content.read;
      if (!Array.isArray(ids)) return;
      ids.forEach(function (id) {
        if (typeof id === 'string' && id) read.add(id);
      });
    });
    state.notificationRead = read;
    renderNotifications();
  }

  async function loadBlockById(id) {
    if (typeof id !== 'string' || !id) return null;
    var modes = ['post', 'repost', 'comment'];
    for (var i = 0; i < modes.length; i += 1) {
      var blocks = await onpostt.list({ mode: modes[i], app: APP, id: id, limit: 1 });
      if (blocks && blocks[0]) return blocks[0];
    }
    return null;
  }

  async function openNotification(notification) {
    if (!notification || !notification.id) return;

    // A confirmação de leitura é publicada em paralelo. Só esperamos por ela
    // antes de redirecionar a página (o redirecionamento cancelaria o envio).
    var readPromise = markNotificationRead(notification.id);

    var kind = queryValue(notification, 'kind');
    if (kind === 'follow') {
      await readPromise;
      window.location.assign('/perfil.html?pubkey=' + encodeURIComponent(notification.pubkey));
      return;
    }

    var targetId = queryValue(notification, 'block');
    var target = findKnownBlock(targetId);

    if (!target) {
      try {
        target = await loadBlockById(targetId);
      } catch (error) {
        reportError(error.message);
      }
    }
    if (!target) {
      toast('O bloco desta notificação não está mais disponível.', true);
      switchView('notifications');
      return;
    }

    if (target.mode === 'repost') {
      await readPromise;
      window.location.assign(postDetailUrl(queryValue(target, 'block'), target.id));
      return;
    }

    // Em notificações de comentário, `block` aponta para o post e `interaction`
    // para o comentário. O código antigo só olhava `block` e por isso acabava
    // abrindo o feed sem a thread.
    var postId = target.mode === 'comment' ? queryValue(target, 'block') : target.id;
    var commentBlock = target.mode === 'comment' ? target : null;
    var interactionId = queryValue(notification, 'interaction');

    if (!commentBlock && kind === 'comment' && interactionId) {
      commentBlock = findKnownBlock(interactionId);
      if (!commentBlock) {
        try {
          commentBlock = await loadBlockById(interactionId);
        } catch (error) {
          reportError(error.message);
        }
      }
    }

    if (commentBlock && commentBlock.mode === 'comment') {
      if (!state.comments.has(postId)) state.comments.set(postId, []);
      var comments = state.comments.get(postId);
      if (!comments.some(function (comment) { return comment.id === commentBlock.id; })) {
        comments.push(commentBlock);
      }
    }

    if (!state.posts.some(function (post) { return post.id === postId; })) {
      try {
        var posts = await onpostt.list({ mode: 'post', app: APP, id: postId, limit: 1 });
        if (posts && posts[0]) state.posts.unshift(posts[0]);
      } catch (error) {
        reportError(error.message);
      }
    }

    var opensCommentThread = Boolean(commentBlock && commentBlock.mode === 'comment');
    if (opensCommentThread) state.openComments.add(postId);
    switchView('feed');
    renderFeed();

    if (opensCommentThread) {
      // A notificação traz só o comentário que a disparou. Carrega o histórico
      // completo e cria a assinatura da thread; sem isso o contador fica errado
      // e o primeiro clique em "Comentar" fecharia a conversa recém-aberta.
      loadCommentsFor(postId).catch(function (error) {
        reportError(error.message);
      });
    }

    setTimeout(function () {
      var node = byId('feed-list').querySelector('.post[data-block="' + postId + '"]');
      if (!node) return;
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
      node.classList.add('post-flash');
      setTimeout(function () {
        node.classList.remove('post-flash');
      }, 1600);
    }, 60);
  }

  /* ---------------------------------------------------------------------- */
  /* Conversas                                                              */
  /* ---------------------------------------------------------------------- */

  function logicalId(block) {
    return String(block.id || '').replace(/_rcp$/i, '').toLowerCase();
  }

  function peerLabel(pubkey) {
    var profile = profileOf(pubkey);
    var data = profileData(profile);
    return data.name || shortKey(pubkey);
  }

  function inboxMessagesFor(peer) {
    if (!peer) return [];
    var messages = state.inbox.get(peer);
    if (messages) {
      return Array.from(messages.values()).filter(function (block) {
        return !isMessageHidden(logicalId(block));
      });
    }

    var found = null;
    state.inbox.forEach(function (candidate, pubkey) {
      if (!found && sameKey(pubkey, peer)) found = candidate;
    });
    return found
      ? Array.from(found.values()).filter(function (block) {
          return !isMessageHidden(logicalId(block));
        })
      : [];
  }

  function outboxMessagesFor(peer) {
    if (!peer) return [];
    var messages = state.outbox.get(peer);
    if (messages) {
      return Array.from(messages.values()).filter(function (block) {
        return !isMessageHidden(logicalId(block));
      });
    }

    var found = null;
    state.outbox.forEach(function (candidate, pubkey) {
      if (!found && sameKey(pubkey, peer)) found = candidate;
    });
    return found
      ? Array.from(found.values()).filter(function (block) {
          return !isMessageHidden(logicalId(block));
        })
      : [];
  }

  function conversationMessagesFor(peer) {
    return inboxMessagesFor(peer).concat(outboxMessagesFor(peer));
  }

  function peerReadSet(peer) {
    var key = typeof peer === 'string' ? peer.toLowerCase() : '';
    if (!key) return null;

    var set = state.peerReads.get(key);
    if (!set) {
      set = new Set();
      state.peerReads.set(key, set);
    }
    return set;
  }

  function peerHasRead(peer, messageId) {
    var key = typeof peer === 'string' ? peer.toLowerCase() : '';
    var normalized = typeof messageId === 'string' ? messageId.toLowerCase() : '';
    if (!key || !normalized) return false;

    var set = state.peerReads.get(key);
    return Boolean(set && set.has(normalized));
  }

  function peerReadTime(peer, messageId) {
    var key = typeof peer === 'string' ? peer.toLowerCase() : '';
    var normalized = typeof messageId === 'string' ? messageId.toLowerCase() : '';
    if (!key || !normalized) return 0;
    var times = state.peerReadAt.get(key);
    return times ? Number(times.get(normalized)) || 0 : 0;
  }

  function rememberPeerReadTime(peer, messageId, at) {
    var key = typeof peer === 'string' ? peer.toLowerCase() : '';
    var normalized = typeof messageId === 'string' ? messageId.toLowerCase() : '';
    if (!key || !normalized || !(at > 0)) return;
    if (!state.peerReadAt.has(key)) state.peerReadAt.set(key, new Map());
    var times = state.peerReadAt.get(key);
    if ((Number(times.get(normalized)) || 0) >= at) return;
    times.set(normalized, at);
  }

  function mergePeerReads(peer, receipts) {
    if (!peer || !Array.isArray(receipts) || receipts.length === 0) return false;

    var set = peerReadSet(peer);
    if (!set) return false;

    var changed = false;
    receipts.forEach(function (receipt) {
      if (!receipt || receipt.mode !== 'message_read' || receipt.app !== APP) return;
      if (!sameKey(receipt.pubkey, peer)) return;

      var content = contentObject(receipt);
      var ids = content && content.read;
      if (!Array.isArray(ids)) return;
      var at = Number(receipt.created_at) || 0;

      ids.forEach(function (id) {
        var normalized = typeof id === 'string' ? id.toLowerCase() : '';
        if (!normalized) return;
        if (at > 0) rememberPeerReadTime(peer, normalized, at);
        if (set.has(normalized)) return;
        set.add(normalized);
        changed = true;
      });
    });

    return changed;
  }

  function unreadMessagesFor(peer) {
    if (isChatHidden(peer) || isBlockedPubkey(peer)) return [];
    return inboxMessagesFor(peer).filter(function (block) {
      return !state.messageRead.has(logicalId(block));
    });
  }

  function unreadMessageCount() {
    var total = 0;
    state.inbox.forEach(function (messages, peer) {
      total += unreadMessagesFor(peer).length;
    });
    return total;
  }

  function updateMessageBadge() {
    var badge = byId('message-badge');
    if (!badge) return;
    var total = unreadMessageCount();
    badge.hidden = total === 0;
    badge.textContent = total > 99 ? '99+' : String(total);
  }

  function normalizedPresenceKey(pubkey) {
    return typeof pubkey === 'string' ? pubkey.toLowerCase() : '';
  }

  function presenceFor(pubkey) {
    var key = normalizedPresenceKey(pubkey);
    return key ? state.presence.get(key) || null : null;
  }

  function presenceDot(pubkey) {
    var status = presenceFor(pubkey);
    if (!status || !status.known) return null;
    var dot = el('span', 'presence-dot ' + (status.online ? 'is-online' : 'is-offline'));
    dot.setAttribute('aria-hidden', 'true');
    dot.title = status.online ? 'Online' : 'Offline';
    return dot;
  }

  function presenceLabel(pubkey) {
    var status = presenceFor(pubkey);
    if (!status || !status.known) return '';
    if (status.online) return 'Online';
    if (status.lastSeen) {
      return 'Visto ' + formatRelative(Math.floor(status.lastSeen / 1000));
    }
    return 'Offline';
  }

  function ensurePresenceDot(container, pubkey) {
    if (!container) return;
    var current = container.querySelector('.presence-dot');
    if (current && current.parentNode) current.parentNode.removeChild(current);
    var dot = presenceDot(pubkey);
    if (dot) container.appendChild(dot);
  }

  function updateContactPresence(pubkey) {
    var key = normalizedPresenceKey(pubkey);
    if (!key) return;
    // Comparar com sameKey em vez de um seletor de atributo: pubkeys podem
    // aparecer em caixa alta em URLs antigas e o seletor é case-sensitive.
    document.querySelectorAll('.contact-button').forEach(function (button) {
      if (!sameKey(button.dataset.pubkey, key)) return;
      var avatar = button.querySelector('.contact-avatar');
      ensurePresenceDot(avatar || button, key);
    });
    if (state.peer && sameKey(state.peer, key)) updateChatHeader();
  }

  function recomputePresence(key) {
    var sources = state.presenceSources.get(key);
    if (!sources || sources.size === 0) {
      state.presence.delete(key);
      return;
    }

    var online = false;
    var lastSeen = 0;
    sources.forEach(function (entry) {
      if (entry.online) online = true;
      lastSeen = Math.max(lastSeen, Number(entry.lastSeen) || 0);
    });
    state.presence.set(key, { known: true, online: online, lastSeen: lastSeen });
  }

  function applyPresenceStates(states, source) {
    if (!Array.isArray(states)) return;
    var origin = source || 'default';
    var changed = new Set();

    states.forEach(function (item) {
      if (!item || typeof item.pubkey !== 'string') return;
      var key = normalizedPresenceKey(item.pubkey);
      if (!key || !state.presenceWatched.has(key)) return;

      var sources = state.presenceSources.get(key);
      if (!sources) {
        sources = new Map();
        state.presenceSources.set(key, sources);
      }
      sources.set(origin, {
        online: Boolean(item.online),
        lastSeen: Number(item.lastSeen) || 0,
      });
      recomputePresence(key);
      changed.add(key);
    });

    changed.forEach(updateContactPresence);
  }

  /**
   * Ao fechar um relay, descarta apenas o que veio dele. Se outro relay
   * continua conectado, o status online não é derrubado por engano.
   */
  function clearPresenceSource(source) {
    if (!source) return;
    var changed = new Set();
    state.presenceSources.forEach(function (sources, key) {
      if (!sources.delete(source)) return;
      recomputePresence(key);
      changed.add(key);
    });
    changed.forEach(updateContactPresence);
  }

  function clearPresenceState() {
    state.presence.clear();
    state.presenceSources.clear();
    state.presenceBeaconSeen.clear();
    document.querySelectorAll('.presence-dot').forEach(function (dot) {
      if (dot.parentNode) dot.parentNode.removeChild(dot);
    });
    updateChatHeader();
  }

  function presenceWatchKeys() {
    var me = state.identity ? state.identity.publicKey : '';
    var keys = [];
    var seen = new Set();

    function add(pubkey) {
      if (
        typeof pubkey !== 'string' ||
        !onpostt.isValidPublicKey(pubkey) ||
        sameKey(pubkey, me) ||
        isBlockedPubkey(pubkey)
      ) {
        return;
      }
      var key = normalizedPresenceKey(pubkey);
      if (!key || seen.has(key)) return;
      seen.add(key);
      keys.push(key);
    }

    if (state.peer) add(state.peer);
    state.inbox.forEach(function (messages, pubkey) {
      add(pubkey);
    });
    state.outbox.forEach(function (messages, pubkey) {
      add(pubkey);
    });

    return keys.slice(0, MAX_PRESENCE_WATCH);
  }

  function syncPresenceWatch() {
    if (!state.presenceWatch || typeof state.presenceWatch.update !== 'function') return;
    var keys = presenceWatchKeys();
    var signature = keys.join('|');
    if (signature === state.presenceWatchSignature) return;

    state.presenceWatchSignature = signature;
    var nextWatched = new Set(keys);
    state.presenceWatched.forEach(function (key) {
      if (nextWatched.has(key)) return;
      state.presenceSources.delete(key);
      state.presence.delete(key);
    });
    state.presenceWatched = nextWatched;
    state.presenceWatch.update(keys);
    syncPresenceBeaconSubscriptions(keys);
    applyPresenceBeaconSnapshot(keys);
  }

  function startPresence() {
    if (!MESSAGES_PAGE || state.presenceWatch || typeof onpostt.watchPresence !== 'function') {
      return;
    }
    state.presenceWatch = onpostt.watchPresence([], function (states, source) {
      applyPresenceStates(states, source);
    });
    syncPresenceWatch();
  }

  /* ---------------------------------------------------------------------- */
  /* Presença portátil (relays sem a extensão `presence`)                   */
  /* ---------------------------------------------------------------------- */

  function presenceBeaconApp(shard) {
    return PRESENCE_BEACON_PREFIX + '-' + String(shard);
  }

  function presenceBeaconShard(pubkey) {
    var key = normalizedPresenceKey(pubkey);
    if (!key) return 0;
    var tail = key.slice(-8);
    var value = parseInt(tail, 16);
    if (!isFinite(value)) value = 0;
    return Math.abs(value) % PRESENCE_BEACON_SHARDS;
  }

  function presenceBeaconHostFromUrl(url) {
    if (RELAY && typeof RELAY.hostFromSocket === 'function') {
      return RELAY.hostFromSocket(url);
    }
    return String(url || '')
      .replace(/^ws/i, 'http')
      .replace(/\/+$/, '');
  }

  /**
   * Relays conectados que não anunciaram `presence: true`. Neles a extensão
   * nativa não existe, então usamos apenas os beacons.
   */
  function presenceBeaconOldHosts() {
    var hosts = new Set();
    if (!window.onpostt || !onpostt._connections) return hosts;

    onpostt._connections.forEach(function (entry) {
      var socket = entry && entry.ws;
      if (!socket || socket.readyState !== 1) return;
      if (socket.__onposttPresence !== false) return;
      var host = presenceBeaconHostFromUrl(entry.url);
      if (host) hosts.add(host);
    });

    return hosts;
  }

  async function savePresenceBlock(host, block) {
    var response = await fetch(host + '/save_block', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      credentials: 'omit',
      body: JSON.stringify(block),
    });
    var text = await response.text();
    try {
      return JSON.parse(text);
    } catch (error) {
      return { status: 'erro', message: 'Resposta inválida do relay.' };
    }
  }

  /**
   * Cria uma âncora própria por sessão. O beacon é um bloco `delete` que aponta
   * para ela; depois do primeiro delete a âncora continua existindo como alvo
   * (o relay mantém o tombstone), então os próximos beacons são aceitos.
   */
  async function ensurePresenceBeaconAnchor(hosts) {
    if (!state.identity || !state.identity.privateKey) return null;

    var anchor = state.presenceBeaconAnchor;
    if (!anchor) {
      var signed = await onpostt.signBlock(
        {
          mode: 'post',
          app: PRESENCE_BEACON_ANCHOR_APP,
          content: '1',
        },
        state.identity.privateKey
      );
      if (typeof signed === 'string') throw new Error(signed);
      anchor = { id: signed.id, block: signed, hosts: new Set() };
      state.presenceBeaconAnchor = anchor;
    }

    var missing = [];
    hosts.forEach(function (host) {
      if (!anchor.hosts.has(host)) missing.push(host);
    });
    if (!missing.length) return anchor;

    await Promise.all(
      missing.map(async function (host) {
        try {
          var body = await savePresenceBlock(host, anchor.block);
          if (body && body.status === 'success') anchor.hosts.add(host);
        } catch (error) {
          /* melhor esforço: novo hello/intervalo tenta de novo */
        }
      })
    );

    return anchor;
  }

  async function publishPresenceBeacon() {
    if (state.presenceBeaconBusy || !state.identity) return;

    var hosts = presenceBeaconOldHosts();
    if (hosts.size === 0) return;

    state.presenceBeaconBusy = true;
    try {
      var anchor = await ensurePresenceBeaconAnchor(hosts);
      if (!anchor || anchor.hosts.size === 0) return;

      var shard = presenceBeaconShard(state.identity.publicKey);
      var signed = await onpostt.signBlock(
        {
          mode: 'delete',
          app: presenceBeaconApp(shard),
          query: [['block', anchor.id]],
        },
        state.identity.privateKey
      );
      if (typeof signed === 'string') throw new Error(signed);

      var targets = Array.from(anchor.hosts);
      await Promise.all(
        targets.map(async function (host) {
          if (!hosts.has(host)) return;
          try {
            var body = await savePresenceBlock(host, signed);
            if (!body || body.status !== 'success') {
              var code = body && body.code;
              if (code === 'target_not_found' || code === 'target_not_owned') {
                anchor.hosts.delete(host);
              }
            }
          } catch (error) {
            /* relay indisponível: o próximo intervalo tenta novamente */
          }
        })
      );
    } catch (error) {
      /* presença é melhor esforço; nunca deve quebrar a interface */
    } finally {
      state.presenceBeaconBusy = false;
    }
  }

  function handlePresenceBeaconBlocks(blocks, shard) {
    if (!Array.isArray(blocks) || blocks.length === 0) return;

    var expectedApp = presenceBeaconApp(shard);
    var now = Date.now();
    var states = [];

    blocks.forEach(function (block) {
      if (!block || block.mode !== 'delete' || block.app !== expectedApp) return;
      if (typeof block.pubkey !== 'string') return;

      var key = normalizedPresenceKey(block.pubkey);
      if (!key) return;

      var created = (Number(block.created_at) || 0) * 1000;
      if (!created) return;
      // Evita que um relógio muito adiantado deixe alguém online para sempre.
      if (created > now + 5 * 60 * 1000) return;

      var seen = Math.min(created, now);
      if (now - seen > PRESENCE_BEACON_TTL_MS) return;

      var previous = state.presenceBeaconSeen.get(key) || 0;
      if (previous >= seen) return;
      state.presenceBeaconSeen.set(key, seen);

      if (!state.presenceWatched.has(key)) return;
      states.push({ pubkey: key, online: true, lastSeen: seen });
    });

    if (states.length) applyPresenceStates(states, 'beacon');
  }

  function applyPresenceBeaconSnapshot(keys) {
    var now = Date.now();
    var states = [];

    keys.forEach(function (key) {
      var lastSeen = state.presenceBeaconSeen.get(key) || 0;
      if (!lastSeen || now - lastSeen > PRESENCE_BEACON_TTL_MS) return;
      states.push({ pubkey: key, online: true, lastSeen: lastSeen });
    });

    if (states.length) applyPresenceStates(states, 'beacon');
  }

  function syncPresenceBeaconSubscriptions(keys) {
    if (!MESSAGES_PAGE || typeof onpostt.sub !== 'function') return;

    // Em relays atualizados a extensão nativa já cobre tudo; não cria
    // assinaturas extras. Elas só existem enquanto houver relay antigo.
    var hasOldHosts = presenceBeaconOldHosts().size > 0;
    var wanted = new Set();
    if (hasOldHosts) {
      keys.forEach(function (key) {
        wanted.add(presenceBeaconShard(key));
      });
    }

    state.presenceBeaconSubs.forEach(function (unsubscribe, shard) {
      if (wanted.has(shard)) return;
      try {
        unsubscribe();
      } catch (error) {
        /* assinatura já encerrada */
      }
      state.presenceBeaconSubs.delete(shard);
    });

    wanted.forEach(function (shard) {
      if (state.presenceBeaconSubs.has(shard)) return;
      try {
        var unsubscribe = onpostt.sub(
          {
            mode: 'delete',
            app: presenceBeaconApp(shard),
            since: Math.floor((Date.now() - PRESENCE_BEACON_TTL_MS) / 1000),
            limit: PRESENCE_BEACON_LIMIT,
          },
          function (event) {
            handlePresenceBeaconBlocks(event && event.blocks, shard);
          }
        );
        state.presenceBeaconSubs.set(shard, unsubscribe);
      } catch (error) {
        /* melhor esforço */
      }
    });
  }

  function sweepPresenceBeacons() {
    var now = Date.now();
    var states = [];

    state.presenceBeaconSeen.forEach(function (lastSeen, key) {
      if (now - lastSeen <= PRESENCE_BEACON_TTL_MS) return;
      state.presenceBeaconSeen.delete(key);
      if (!state.presenceWatched.has(key)) return;
      states.push({ pubkey: key, online: false, lastSeen: lastSeen });
    });

    if (states.length) applyPresenceStates(states, 'beacon');
  }

  function startPresenceBeacon() {
    if (state.presenceBeaconStarted) return;
    state.presenceBeaconStarted = true;

    if (!presenceBeaconTimer) {
      presenceBeaconTimer = setInterval(publishPresenceBeacon, PRESENCE_BEACON_HEARTBEAT_MS);
    }
    if (!presenceBeaconSweepTimer) {
      presenceBeaconSweepTimer = setInterval(sweepPresenceBeacons, PRESENCE_BEACON_SWEEP_MS);
    }

    // Anuncia imediatamente ao entrar/sair de uma reconexão.
    publishPresenceBeacon();
  }

  function clearPresenceBeaconIfNoOldHosts() {
    if (presenceBeaconOldHosts().size > 0) return;
    state.presenceBeaconSeen.clear();
    clearPresenceSource('beacon');
  }

  function updateChatHeader() {
    var label = byId('chat-peer-label');
    var key = byId('chat-peer-key');
    var presence = byId('chat-peer-presence');
    var presenceLabelNode = byId('chat-peer-presence-label');
    var avatar = byId('chat-peer-avatar');
    var input = byId('chat-input');
    var send = byId('chat-send');
    var refresh = byId('refresh-chat');
    var remove = byId('delete-chat');
    var image = byId('chat-image');
    var audio = byId('chat-audio');
    var audioLabel = byId('chat-audio-label');
    var mediaSend = byId('chat-media-send');
    var mediaClear = byId('chat-media-clear');
    var hasPeer = Boolean(state.peer);
    var hasQueuedMedia = state.chatMediaQueue.length > 0;

    if (label) label.textContent = hasPeer ? peerLabel(state.peer) : 'Nenhuma conversa';
    if (key) key.textContent = hasPeer ? state.peer : 'Escolha um contato ao lado';

    if (presence) {
      var peerStatus = hasPeer ? presenceFor(state.peer) : null;
      var known = Boolean(peerStatus && peerStatus.known);
      presence.hidden = !known;
      presence.classList.toggle('is-online', Boolean(known && peerStatus.online));
      presence.classList.toggle('is-offline', Boolean(known && !peerStatus.online));
      if (presenceLabelNode) {
        presenceLabelNode.textContent = known ? presenceLabel(state.peer) : '';
      }
    }

    if (avatar) {
      clear(avatar);
      avatar.hidden = !hasPeer;
      if (hasPeer) {
        var peerInfo = profileData(profileOf(state.peer));
        avatar.appendChild(
          avatarNode(peerInfo.name || peerLabel(state.peer), state.peer, peerInfo.image)
        );
        ensurePresenceDot(avatar, state.peer);
      }
    }

    var layout = byId('direct-layout');
    if (layout && !hasPeer) layout.classList.remove('thread-open');

    if (input) input.disabled = !hasPeer;
    if (send) send.disabled = !hasPeer || state.chatMediaBusy;
    if (refresh) refresh.disabled = !hasPeer;
    if (remove) remove.disabled = !hasPeer || state.chatMediaBusy || hasQueuedMedia;
    var select = byId('select-messages');
    if (select) select.disabled = !hasPeer;
    var ttl = byId('chat-ttl');
    if (ttl) {
      ttl.disabled = !hasPeer;
      ttl.value = String(state.chatTtl);
    }
    if (mediaSend) {
      mediaSend.hidden = !hasQueuedMedia;
      mediaSend.disabled = !hasPeer || state.chatMediaBusy;
    }
    if (mediaClear) {
      mediaClear.hidden = !hasQueuedMedia;
      mediaClear.disabled = state.chatMediaBusy;
    }
    if (image) {
      image.disabled = !hasPeer || state.chatMediaBusy || Boolean(state.audioRecording);
    }
    if (audio) {
      var audioText = state.audioRecording ? 'Parar e enviar' : 'Gravar áudio';
      audio.disabled = !hasPeer || (state.chatMediaBusy && !state.audioRecording);
      if (audioLabel) audioLabel.textContent = audioText;
      else audio.textContent = audioText;
      audio.title = audioText;
      audio.setAttribute('aria-label', audioText);
      audio.classList.toggle('recording', Boolean(state.audioRecording));
    }
  }

  function renderContacts() {
    var list = byId('contact-list');
    if (!list) return;
    clear(list);

    var peers = new Map();
    state.inbox.forEach(function (messages, pubkey) {
      if (
        !sameKey(pubkey, state.identity.publicKey) &&
        !isChatHidden(pubkey) &&
        !isBlockedPubkey(pubkey)
      ) {
        peers.set(pubkey, peerLabel(pubkey));
      }
    });
    state.outbox.forEach(function (messages, pubkey) {
      if (
        !sameKey(pubkey, state.identity.publicKey) &&
        !isChatHidden(pubkey) &&
        !isBlockedPubkey(pubkey) &&
        !peers.has(pubkey)
      ) {
        peers.set(pubkey, peerLabel(pubkey));
      }
    });
    if (
      state.peer &&
      !isChatHidden(state.peer) &&
      !isBlockedPubkey(state.peer) &&
      !peers.has(state.peer)
    ) {
      peers.set(state.peer, peerLabel(state.peer));
    }

    if (peers.size === 0) {
      list.appendChild(
        el('p', 'faint small mb-0', 'Nenhuma conversa ainda. Envie ou receba uma mensagem.')
      );
      updateMessageBadge();
      syncPresenceWatch();
      return;
    }

    var me = state.identity ? state.identity.publicKey : '';
    var entries = Array.from(peers.entries()).map(function (entry) {
      var pubkey = entry[0];
      var messages = conversationMessagesFor(pubkey);
      var last = messages.length
        ? messages.slice().sort(function (a, b) {
            return (Number(a.created_at) || 0) - (Number(b.created_at) || 0);
          })[messages.length - 1]
        : null;
      var lastAt = last ? Number(last.created_at) || 0 : 0;
      var mineLast = Boolean(last && me && sameKey(queryValue(last, 'from'), me));
      var cached = last ? state.chat.get(logicalId(last)) : null;
      var preview = '';

      if (cached && cached.payload) {
        var cachedMedia = cached.payload.media || [];
        var mediaPreview = cachedMedia.length
          ? cachedMedia[0].kind === 'image'
            ? '📷 Imagem'
            : cachedMedia[0].kind === 'video'
              ? '🎬 Vídeo'
              : cachedMedia[0].kind === 'audio'
                ? '🎙️ Áudio'
                : '📄 Arquivo'
          : '';
        preview = cached.payload.text || mediaPreview;
      }
      if (!preview) {
        preview = last
          ? mineLast
            ? 'Você: mensagem'
            : 'Mensagem recebida'
          : 'Nenhuma mensagem';
      }

      return {
        pubkey: pubkey,
        name: entry[1],
        unread: unreadMessagesFor(pubkey).length,
        lastAt: lastAt,
        preview: preview,
      };
    });

    var query = state.chatQuery.trim().toLowerCase();
    if (query) {
      entries = entries.filter(function (entry) {
        return (
          entry.name.toLowerCase().includes(query) ||
          entry.pubkey.toLowerCase().includes(query)
        );
      });
    }

    if (entries.length === 0) {
      list.appendChild(el('p', 'faint small mb-0', 'Nenhuma conversa encontrada.'));
      updateMessageBadge();
      return;
    }

    entries
      .sort(function (a, b) {
        if (a.unread !== b.unread) return b.unread - a.unread;
        if (a.lastAt !== b.lastAt) return b.lastAt - a.lastAt;
        return a.name.localeCompare(b.name, 'pt-BR');
      })
      .forEach(function (entry) {
        var pubkey = entry.pubkey;
        var name = entry.name;
        var unread = entry.unread;
        var button = el(
          'button',
          'contact-button' +
            (sameKey(state.peer, pubkey) ? ' active' : '') +
            (unread ? ' has-unread' : '')
        );
        button.type = 'button';
        button.dataset.pubkey = pubkey;
        button.title = name + ' · ' + shortKey(pubkey);
        button.setAttribute(
          'aria-label',
          unread
            ? name + ', ' + unread + (unread === 1 ? ' mensagem não lida' : ' mensagens não lidas')
            : name
        );

        var profileInfo = profileData(profileOf(pubkey));
        var avatarWrap = el('span', 'contact-avatar');
        avatarWrap.appendChild(avatarNode(name, pubkey, profileInfo.image));
        ensurePresenceDot(avatarWrap, pubkey);
        button.appendChild(avatarWrap);

        var meta = el('div', 'contact-meta');
        meta.appendChild(el('strong', '', name));
        meta.appendChild(
          el(
            'small',
            'contact-preview',
            unread
              ? 'Nova mensagem'
              : entry.preview
          )
        );
        button.appendChild(meta);

        var side = el('div', 'contact-side');
        side.appendChild(
          el('span', 'contact-time', entry.lastAt ? formatRelative(entry.lastAt) : '')
        );
        if (unread) {
          side.appendChild(
            el('span', 'contact-badge', unread > 99 ? '99+' : String(unread))
          );
        }
        button.appendChild(side);

        list.appendChild(button);
      });

    updateMessageBadge();
    syncPresenceWatch();
  }

  function renderNewChatContacts() {
    var list = byId('new-chat-list');
    if (!list) return;

    clear(list);

    var me = state.identity ? state.identity.publicKey : '';
    var entries = Array.from(state.following)
      .filter(function (pubkey) {
        return (
          typeof pubkey === 'string' &&
          onpostt.isValidPublicKey(pubkey) &&
          !sameKey(pubkey, me) &&
          !isBlockedPubkey(pubkey)
        );
      })
      .map(function (pubkey) {
        return {
          pubkey: pubkey,
          name: peerLabel(pubkey),
        };
      });

    var query = state.newChatQuery.trim().toLowerCase();
    if (query) {
      entries = entries.filter(function (entry) {
        return (
          entry.name.toLowerCase().includes(query) ||
          entry.pubkey.toLowerCase().includes(query)
        );
      });
    }

    if (entries.length === 0) {
      list.appendChild(
        el(
          'p',
          'faint small mb-0',
          query
            ? 'Nenhum contato encontrado.'
            : 'Você ainda não segue ninguém. Abra uma conversa pela pubkey acima.'
        )
      );
      return;
    }

    entries
      .sort(function (a, b) {
        return a.name.localeCompare(b.name, 'pt-BR');
      })
      .forEach(function (entry) {
        var button = el(
          'button',
          'contact-button new-chat-contact' +
            (sameKey(state.peer, entry.pubkey) ? ' active' : '')
        );
        button.type = 'button';
        button.dataset.pubkey = entry.pubkey;
        button.title = entry.name + ' · ' + shortKey(entry.pubkey);
        button.setAttribute('aria-label', 'Conversar com ' + entry.name);

        var info = profileData(profileOf(entry.pubkey));
        var avatarWrap = el('span', 'contact-avatar');
        avatarWrap.appendChild(avatarNode(entry.name, entry.pubkey, info.image));
        ensurePresenceDot(avatarWrap, entry.pubkey);
        button.appendChild(avatarWrap);

        var meta = el('div', 'contact-meta');
        meta.appendChild(el('strong', '', entry.name));
        meta.appendChild(el('small', 'contact-preview mono', shortKey(entry.pubkey)));
        button.appendChild(meta);

        list.appendChild(button);
      });
  }

  function ensureFollowedProfiles() {
    var missing = Array.from(state.following).filter(function (pubkey) {
      return (
        typeof pubkey === 'string' &&
        onpostt.isValidPublicKey(pubkey) &&
        !state.profiles.has(pubkey) &&
        !state.profileLookups.has(pubkey)
      );
    });
    if (!missing.length) return Promise.resolve();

    return loadProfilesForKeys(missing.slice(0, MAX_NEW_CHAT_PROFILE_LOOKUPS)).then(function () {
      renderNewChatContacts();
      renderContacts();
    });
  }

  async function refreshInbox() {
    var me = state.identity.publicKey;
    var results = await Promise.all([
      onpostt.list({ mode: 'message', pubkey: me, app: APP, limit: MAX_INBOX }),
      onpostt.list({ mode: 'message_read', pubkey: me, app: APP, limit: MAX_MESSAGE_READS }),
    ]);

    var inbox = new Map();
    var outbox = new Map();
    results[0].forEach(function (block) {
      if (!block || block.mode !== 'message' || block.app !== APP) return;
      var from = queryValue(block, 'from');
      var to = queryValue(block, 'to');
      if (!from || !to) return;

      var id = logicalId(block);
      if (!id || isMessageHidden(id)) return;

      if (sameKey(from, me) && !sameKey(to, me)) {
        if (!outbox.has(to)) outbox.set(to, new Map());
        outbox.get(to).set(id, block);
        return;
      }

      if (!sameKey(from, me) && sameKey(to, me)) {
        if (!inbox.has(from)) inbox.set(from, new Map());
        inbox.get(from).set(id, block);
      }
    });

    state.inbox = inbox;
    state.outbox = outbox;

    var read = new Set(state.messageRead);
    var readAt = new Map(state.readAt);
    var readAtChanged = false;
    results[1].forEach(function (receipt) {
      if (!receipt || receipt.mode !== 'message_read' || receipt.app !== APP) return;
      var content = contentObject(receipt);
      var ids = content && content.read;
      if (!Array.isArray(ids)) return;
      var at = Number(receipt.created_at) || 0;
      ids.forEach(function (id) {
        if (typeof id !== 'string' || !id) return;
        var normalized = id.toLowerCase();
        read.add(normalized);
        if (at > 0 && !(Number(readAt.get(normalized)) >= at)) {
          readAt.set(normalized, at);
          readAtChanged = true;
        }
      });
    });
    state.messageRead = read;
    state.readAt = readAt;
    if (readAtChanged) saveReadTimes();

    var hiddenChanged = false;
    state.hiddenChats.forEach(function (entry, peer) {
      var hasNew = conversationMessagesFor(peer).some(function (block) {
        var id = logicalId(block);
        return !entry.known.has(id) || (Number(block.created_at) || 0) > entry.cutoff;
      });
      if (hasNew) {
        state.hiddenChats.delete(peer);
        hiddenChanged = true;
      }
    });
    if (hiddenChanged) saveHiddenChats();

    var peers = new Set();
    state.inbox.forEach(function (messages, peer) {
      peers.add(peer);
    });
    state.outbox.forEach(function (messages, peer) {
      peers.add(peer);
    });
    peers.forEach(ensurePeerProfile);
    renderContacts();
  }

  async function persistMessageReads(ids) {
    var unique = [];
    var seen = new Set();
    ids.forEach(function (id) {
      var normalized = typeof id === 'string' ? id.toLowerCase() : '';
      if (!normalized || seen.has(normalized)) return;
      seen.add(normalized);
      unique.push(normalized);
    });

    for (var index = 0; index < unique.length; index += MESSAGE_READ_BATCH) {
      await publish({
        mode: 'message_read',
        query: [],
        content: { read: unique.slice(index, index + MESSAGE_READ_BATCH) },
        app: APP,
      });
    }
  }

  async function markMessagesRead(ids) {
    var pending = [];
    ids.forEach(function (id) {
      var normalized = typeof id === 'string' ? id.toLowerCase() : '';
      if (!normalized || state.messageRead.has(normalized)) return;
      pending.push(normalized);
    });
    if (pending.length === 0) return;

    pending.forEach(function (id) {
      state.messageRead.add(id);
      rememberLocalRead(id, Math.floor(Date.now() / 1000));
    });
    saveReadTimes();
    renderContacts();

    try {
      await persistMessageReads(pending);
    } catch (error) {
      pending.forEach(function (id) {
        state.messageRead.delete(id);
        state.readAt.delete(id);
      });
      saveReadTimes();
      renderContacts();
      reportError(error.message);
    }
  }

  function markConversationRead(peer) {
    if (!peer) return;
    var ids = unreadMessagesFor(peer)
      .filter(function (block) {
        var cached = state.chat.get(logicalId(block));
        // Sem payload carregado ainda não é possível saber se a mensagem tem
        // TTL; o ingest/observer marca depois de descriptografar.
        return Boolean(cached) && messageTtlOf(cached) === 0;
      })
      .map(function (block) {
        return logicalId(block);
      });
    if (ids.length) markMessagesRead(ids);
  }

  function maybeUnhideChat(peer, block) {
    var entry = state.hiddenChats.get(peer);
    if (!entry) return false;

    var id = logicalId(block);
    if (entry.known.has(id) && (Number(block.created_at) || 0) <= entry.cutoff) {
      return false;
    }
    return unhideChat(peer);
  }

  function handleMessageBlock(block) {
    if (!block || block.mode !== 'message' || block.app !== APP) return;

    var me = state.identity.publicKey;
    var from = queryValue(block, 'from');
    var to = queryValue(block, 'to');
    if (!from || !to) return;

    var id = logicalId(block);
    if (!id || isMessageHidden(id)) return;

    if (sameKey(from, me)) {
      if (sameKey(to, me)) return;
      if (!state.outbox.has(to)) state.outbox.set(to, new Map());
      state.outbox.get(to).set(id, block);
      maybeUnhideChat(to, block);
      ensurePeerProfile(to);
      renderContacts();
      ingestMessageForOpenChat(block).catch(function (error) {
        reportError(error.message);
      });
      return;
    }

    if (!sameKey(to, me)) return;

    if (!state.inbox.has(from)) state.inbox.set(from, new Map());
    state.inbox.get(from).set(id, block);
    maybeUnhideChat(from, block);
    ensurePeerProfile(from);
    renderContacts();

    // A assinatura global de mensagens já recebe tudo que entra ou sai da
    // pubkey atual. Se a conversa estiver aberta, atualiza somente o chat;
    // mensagens comuns são marcadas como lidas pelo ingest e mensagens com
    // TTL aguardam o observer de visibilidade.
    ingestMessageForOpenChat(block).catch(function (error) {
      reportError(error.message);
    });
  }

  function subscribeInbox() {
    onpostt.sub(
      { mode: 'message', app: APP, pubkey: state.identity.publicKey, limit: 20 },
      function (event) {
        (event.blocks || []).forEach(function (block) {
          if (block && block.mode === 'delete') handleDeleteBlock(block);
          else handleMessageBlock(block);
        });
      }
    );

    onpostt.sub(
      { mode: 'message_read', app: APP, pubkey: state.identity.publicKey, limit: 1 },
      function (event) {
        var changed = false;
        (event.blocks || []).forEach(function (receipt) {
          if (!receipt || receipt.mode !== 'message_read' || receipt.app !== APP) return;
          var content = contentObject(receipt);
          var ids = content && content.read;
          if (!Array.isArray(ids)) return;
          var at = Number(receipt.created_at) || 0;
          ids.forEach(function (id) {
            var normalized = typeof id === 'string' ? id.toLowerCase() : '';
            if (!normalized) return;
            if (!state.messageRead.has(normalized)) {
              state.messageRead.add(normalized);
              changed = true;
            }
            if (rememberLocalRead(normalized, at)) changed = true;
          });
        });
        if (changed) {
          saveReadTimes();
          renderContacts();
          updateMessageBadge();
        }
      }
    );
  }

  function formatAudioDuration(seconds) {
    var total = Math.max(1, Math.round(Number(seconds) || 0));
    return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
  }

  function scheduleChatRender() {
    if (chatRenderTimer) return;
    chatRenderTimer = setTimeout(function () {
      chatRenderTimer = null;
      renderChat();
    }, 30);
  }

  function renderChat() {
    var list = byId('chat-messages');
    if (!list) return;
    if (chatVisibilityObserver) {
      chatVisibilityObserver.disconnect();
      chatVisibilityObserver = null;
    }
    clear(list);

    if (!state.peer) {
      list.appendChild(el('p', 'empty-state-inline', 'Abra uma conversa para começar.'));
      return;
    }

    var messages = Array.from(state.chat.values())
      .filter(function (entry) {
        // Uma mensagem cujo prazo local já venceu não deve piscar na tela
        // enquanto a varredura assíncrona publica o tombstone e limpa o cache.
        var ttl = messageTtlOf(entry);
        if (!ttl) return true;
        var readAt = messageReadMoment(entry, messageIsMine(entry));
        return !readAt || readAt + ttl > Math.floor(Date.now() / 1000);
      })
      .sort(function (a, b) {
        return (Number(a.block.created_at) || 0) - (Number(b.block.created_at) || 0);
      });

    if (messages.length === 0) {
      list.appendChild(el('p', 'empty-state-inline', 'Nenhuma mensagem. Diga olá!'));
      return;
    }

    var me = state.identity.publicKey;
    var lastDay = '';
    var now = Math.floor(Date.now() / 1000);

    messages.forEach(function (entry, index) {
      var block = entry.block;
      var mine = sameKey(queryValue(block, 'from'), me);
      var messageId = logicalId(block);
      var selected = state.selectionMode && state.selectedMessages.has(messageId);
      var day = formatDayLabel(block.created_at);

      if (day && day !== lastDay) {
        list.appendChild(el('div', 'message-date', day));
        lastDay = day;
      }

      var bubble = el(
        'div',
        'message' + (mine ? ' mine' : '') + (entry.text === null ? ' failed' : '')
      );
      var prev = messages[index - 1];
      var next = messages[index + 1];
      var prevMine = prev && sameKey(queryValue(prev.block, 'from'), me);
      var nextMine = next && sameKey(queryValue(next.block, 'from'), me);

      if (!prev || prevMine !== mine) bubble.classList.add('group-start');
      if (!next || nextMine !== mine) bubble.classList.add('group-end');
      bubble.dataset.mine = mine ? 'true' : 'false';
      bubble.dataset.messageId = messageId;
      bubble.title = formatTime(block.created_at);

      if (state.selectionMode) {
        bubble.classList.add('selectable');
        bubble.classList.toggle('selected', selected);
        bubble.setAttribute('role', 'button');
        bubble.setAttribute('aria-pressed', selected ? 'true' : 'false');
        bubble.tabIndex = 0;
        bubble.appendChild(el('span', 'message-select-mark', selected ? '✓' : ''));
      }

      if (entry.text === null) {
        bubble.appendChild(el('span', '', '[não foi possível descriptografar]'));
      } else {
        var payload = entry.payload || messagePayload(entry.text);

        if (payload.media && payload.media.length) {
          var api = mediaApi();
          var gallery = el('figure', 'message-media media-gallery');
          if (api) {
            api.renderGallery(gallery, payload.media, {
              auth: true,
              alt: payload.text || 'Mídia enviada na conversa',
              text: payload.text || '',
            });
          } else {
            gallery.appendChild(el('p', 'faint small mb-0', 'Mídia indisponível neste relay'));
          }
          bubble.appendChild(gallery);
        }

        if (payload.text) bubble.appendChild(el('span', 'message-text', payload.text));
      }

      var meta = el(
        'span',
        'message-meta',
        (mine ? 'você' : peerLabel(state.peer)) + ' · ' + formatTime(block.created_at)
      );

      if (mine) {
        var read = peerHasRead(state.peer, logicalId(block));
        meta.appendChild(
          el(
            'span',
            'message-status' + (read ? ' is-read' : ''),
            ' · ' + (read ? 'visualizado' : 'enviado')
          )
        );
      }

      var timerLabel = chatTimerLabel(entry, mine, now);
      if (timerLabel) {
        var timer = el('span', 'message-timer', ' · ' + timerLabel);
        timer.dataset.id = messageId;
        meta.appendChild(timer);
      }

      bubble.appendChild(meta);
      list.appendChild(bubble);
    });

    list.scrollTop = list.scrollHeight;
    observeChatVisibility(list);
  }

  function messageIsMine(entry) {
    return Boolean(
      entry &&
        state.identity &&
        sameKey(queryValue(entry.block, 'from'), state.identity.publicKey)
    );
  }

  function messageTtlOf(entry) {
    var ttl = entry && entry.payload ? Number(entry.payload.ttl) : 0;
    return CHAT_TTL_PRESETS.indexOf(ttl) > 0 ? ttl : 0;
  }

  function messageReadMoment(entry, mine) {
    if (!entry) return 0;
    var id = logicalId(entry.block);
    if (!id) return 0;
    if (mine) return peerReadTime(state.peer, id);
    return Number(state.readAt.get(id)) || 0;
  }

  function formatTtlRemaining(seconds) {
    var value = Math.max(0, Math.ceil(Number(seconds) || 0));
    if (value < 60) return value + 's';
    if (value < 3600) return Math.ceil(value / 60) + ' min';
    if (value < 86400) return Math.ceil(value / 3600) + ' h';
    return Math.ceil(value / 86400) + ' d';
  }

  function chatTimerLabel(entry, mine, now) {
    var ttl = messageTtlOf(entry);
    if (!ttl) return '';
    var readAt = messageReadMoment(entry, mine);
    if (!readAt) return mine ? '⏳ aguardando leitura' : '⏳ autodestrutiva';
    var remaining = readAt + ttl - now;
    if (remaining <= 0) return '⏳ expirou';
    return '⏳ ' + formatTtlRemaining(remaining);
  }

  function chatTimerNodeId(node) {
    return normalizeMessageId(node && node.dataset ? node.dataset.id : '');
  }

  function refreshChatTimerFor(id) {
    var normalized = normalizeMessageId(id);
    if (!normalized) return;
    var bubble = document.querySelector(
      '#chat-messages .message[data-message-id="' + normalized + '"]'
    );
    if (!bubble) return;
    var meta = bubble.querySelector('.message-meta');
    var entry = state.chat.get(normalized);
    if (!meta || !entry) return;

    var existing = meta.querySelector('.message-timer');
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

    var label = chatTimerLabel(entry, messageIsMine(entry), Math.floor(Date.now() / 1000));
    if (!label) return;
    var timer = el('span', 'message-timer', ' · ' + label);
    timer.dataset.id = normalized;
    meta.appendChild(timer);
  }

  function updateChatTimers() {
    if (!state.peer || !state.identity) return;
    var now = Math.floor(Date.now() / 1000);
    document.querySelectorAll('#chat-messages .message-timer').forEach(function (node) {
      var id = chatTimerNodeId(node);
      var entry = state.chat.get(id);
      if (!entry) return;
      var label = chatTimerLabel(entry, messageIsMine(entry), now);
      if (label) node.textContent = ' · ' + label;
      else if (node.parentNode) node.parentNode.removeChild(node);
    });
  }

  function tickChatTtl() {
    if (!state.peer) return;
    updateChatTimers();
    sweepExpiredMessages().catch(function () {
      /* melhor esforço: a próxima checagem tenta de novo */
    });
    if (
      state.pendingDeletes.size > 0 &&
      onpostt.isConnected &&
      Date.now() >= pendingDeleteRetryAt
    ) {
      pendingDeleteRetryAt = Date.now() + 30000;
      flushPendingDeletes();
    }
  }

  function ensureChatTtlTimer() {
    if (chatTtlTimer) return;
    chatTtlTimer = setInterval(tickChatTtl, 1000);
  }

  function stopChatTtlTimer() {
    if (!chatTtlTimer) return;
    clearInterval(chatTtlTimer);
    chatTtlTimer = null;
  }

  function dropLocalMedia(refs) {
    var api = mediaApi();
    if (!api || typeof api.dropBlob !== 'function') return;
    (refs || []).forEach(function (ref) {
      if (ref && ref.id) api.dropBlob(ref.id);
    });
  }

  function removeRelayMedia(refs) {
    var api = mediaApi();
    if (!api || typeof api.remove !== 'function') return;
    (refs || []).forEach(function (ref) {
      if (!ref || !ref.id) return;
      api.remove(ref).catch(function () {
        /* mídia órfã é removida pela limpeza do relay */
      });
    });
  }

  function purgeMessageLocally(id, persistHidden) {
    var normalized = normalizeMessageId(id);
    if (!normalized) return null;

    var entry = state.chat.get(normalized);
    var info = { id: normalized, mine: false, refs: [] };

    if (entry) {
      info.mine = messageIsMine(entry);
      info.refs = entry.payload && Array.isArray(entry.payload.media) ? entry.payload.media : [];
      dropLocalMedia(info.refs);
      state.chat.delete(normalized);
    }

    state.chatPending.delete(normalized);
    state.selectedMessages.delete(normalized);
    forgetLocalReads([normalized]);

    [state.inbox, state.outbox].forEach(function (maps) {
      if (maps) maps.forEach(function (messages) {
        messages.delete(normalized);
      });
    });

    if (persistHidden) hideMessages([normalized]);
    return info;
  }

  function mapContainingMessage(id) {
    var found = false;
    [state.inbox, state.outbox].forEach(function (maps) {
      if (!maps || found) return;
      maps.forEach(function (messages) {
        if (messages.has(id)) found = true;
      });
    });
    return found;
  }

  async function sweepExpiredMessages(options) {
    if (!state.peer || !state.identity) return;
    var opts = options || {};
    var now = Math.floor(Date.now() / 1000);
    var expired = [];

    state.chat.forEach(function (entry, id) {
      var ttl = messageTtlOf(entry);
      if (!ttl) return;
      var mine = messageIsMine(entry);
      var readAt = messageReadMoment(entry, mine);
      if (!readAt || readAt + ttl > now) return;
      expired.push({ id: id, mine: mine });
    });

    if (!expired.length) return;

    var own = [];
    expired.forEach(function (item) {
      var info = purgeMessageLocally(item.id, true);
      if (item.mine) own.push({ id: item.id, refs: info ? info.refs : [] });
    });

    renderChat();
    renderContacts();
    updateMessageBadge();
    updateSelectionToolbar();

    if (!opts.silent) {
      toast(
        expired.length === 1
          ? 'Mensagem autodestruída.'
          : expired.length + ' mensagens autodestruídas.'
      );
    }

    // O remetente publica o tombstone que remove a mensagem do relay para os
    // dois lados. Se estiver offline, a intenção fica em localStorage e é
    // retomada na reconexão.
    for (var i = 0; i < own.length; i += 1) {
      var published = await publishDeleteFor(own[i].id);
      if (published) removeRelayMedia(own[i].refs);
    }
  }

  function handleDeleteBlock(block) {
    if (!block || block.mode !== 'delete') return;
    var target = queryValue(block, 'block');
    var id = normalizeMessageId(target);
    if (!id) return;
    if (!state.chat.has(id) && !mapContainingMessage(id)) return;

    purgeMessageLocally(id, true);
    renderChat();
    renderContacts();
    updateMessageBadge();
    updateSelectionToolbar();
  }

  function selectedMessageIds() {
    return Array.from(state.selectedMessages);
  }

  function updateSelectionToolbar() {
    var bar = byId('chat-selection');
    var selectButton = byId('select-messages');
    var count = state.selectedMessages.size;
    var hasPeer = Boolean(state.peer);

    if (selectButton) {
      selectButton.disabled = !hasPeer;
      selectButton.setAttribute('aria-pressed', state.selectionMode ? 'true' : 'false');
      selectButton.textContent = state.selectionMode ? 'Cancelar' : 'Selecionar';
    }

    if (bar) bar.hidden = !hasPeer || !state.selectionMode;

    var label = byId('chat-selection-count');
    if (label) {
      label.textContent =
        count === 0
          ? 'Nenhuma mensagem selecionada'
          : count === 1
            ? '1 mensagem selecionada'
            : count + ' mensagens selecionadas';
    }

    var deleteMe = byId('chat-delete-me');
    if (deleteMe) deleteMe.disabled = count === 0;

    var deleteAll = byId('chat-delete-all');
    if (deleteAll) {
      var allMine =
        count > 0 &&
        selectedMessageIds().every(function (id) {
          return messageIsMine(state.chat.get(id));
        });
      deleteAll.disabled = !allMine;
      deleteAll.title = allMine
        ? 'Apagar as mensagens selecionadas do relay para os dois participantes.'
        : 'Só é possível apagar para todos as mensagens que você enviou.';
    }
  }

  function setSelectionMode(open) {
    state.selectionMode = Boolean(open);
    state.selectedMessages.clear();
    renderChat();
    updateSelectionToolbar();
  }

  function toggleMessageSelection(id) {
    var normalized = normalizeMessageId(id);
    if (!normalized || !state.chat.has(normalized)) return;

    var selected = state.selectedMessages.has(normalized);
    if (selected) state.selectedMessages.delete(normalized);
    else state.selectedMessages.add(normalized);

    var bubble = document.querySelector(
      '#chat-messages .message[data-message-id="' + normalized + '"]'
    );
    if (bubble) {
      bubble.classList.toggle('selected', !selected);
      bubble.setAttribute('aria-pressed', selected ? 'false' : 'true');
      var mark = bubble.querySelector('.message-select-mark');
      if (mark) mark.textContent = selected ? '' : '✓';
    }

    updateSelectionToolbar();
  }

  async function deleteSelectedMessages(scope) {
    var ids = selectedMessageIds();
    if (!ids.length) {
      toast('Selecione ao menos uma mensagem.', true);
      return;
    }

    var entries = ids
      .map(function (id) {
        return { id: id, entry: state.chat.get(id) };
      })
      .filter(function (item) {
        return Boolean(item.entry);
      });
    if (!entries.length) {
      toast('As mensagens selecionadas não estão mais disponíveis.', true);
      setSelectionMode(false);
      return;
    }

    if (scope === 'all') {
      var notMine = entries.filter(function (item) {
        return !messageIsMine(item.entry);
      });
      if (notMine.length) {
        toast('Só é possível apagar para todos as mensagens que você enviou.', true);
        return;
      }

      var confirmed = window.confirm(
        'Apagar ' +
          (entries.length === 1 ? 'esta mensagem' : 'estas ' + entries.length + ' mensagens') +
          ' para todos? O conteúdo será removido dos relays e não poderá ser recuperado.'
      );
      if (!confirmed) return;

      var failed = [];
      for (var i = 0; i < entries.length; i += 1) {
        var item = entries[i];
        var published = await publishDeleteFor(item.id);
        if (!published) {
          failed.push(item.id);
          continue;
        }
        var info = purgeMessageLocally(item.id, true);
        if (info) removeRelayMedia(info.refs);
      }

      state.selectedMessages = new Set(failed);
      state.selectionMode = failed.length > 0;
      renderChat();
      renderContacts();
      updateMessageBadge();
      updateSelectionToolbar();

      if (failed.length) {
        toast(
          failed.length +
            (failed.length === 1
              ? ' mensagem não pôde ser apagada. Tente novamente.'
              : ' mensagens não puderam ser apagadas. Tente novamente.'),
          true
        );
      } else {
        toast(
          entries.length === 1
            ? 'Mensagem apagada para todos.'
            : entries.length + ' mensagens apagadas para todos.'
        );
      }
      return;
    }

    var confirmedMe = window.confirm(
      'Apagar ' +
        (entries.length === 1 ? 'esta mensagem' : 'estas ' + entries.length + ' mensagens') +
        ' somente deste dispositivo? Os outros participantes continuam vendo.'
    );
    if (!confirmedMe) return;

    entries.forEach(function (item) {
      purgeMessageLocally(item.id, true);
    });
    state.selectionMode = false;
    state.selectedMessages.clear();
    renderChat();
    renderContacts();
    updateMessageBadge();
    updateSelectionToolbar();
    toast(
      entries.length === 1
        ? 'Mensagem apagada deste dispositivo.'
        : entries.length + ' mensagens apagadas deste dispositivo.'
    );
  }

  function observeChatVisibility(list) {
    if (chatVisibilityObserver) {
      chatVisibilityObserver.disconnect();
      chatVisibilityObserver = null;
    }
    if (!list || !state.peer || !state.identity) return;

    if (typeof IntersectionObserver !== 'function') {
      // Fallback: sem observer, a conversa aberta marca os TTL como lidos.
      var fallback = [];
      state.chat.forEach(function (entry, id) {
        if (messageIsMine(entry) || !messageTtlOf(entry)) return;
        if (state.messageRead.has(id)) return;
        fallback.push(id);
      });
      if (fallback.length) markMessagesRead(fallback);
      return;
    }

    chatVisibilityObserver = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (item) {
          if (!item.isIntersecting) return;
          var id = normalizeMessageId(item.target.dataset.messageId);
          var entry = state.chat.get(id);
          if (!entry || messageIsMine(entry) || !messageTtlOf(entry)) return;
          if (state.messageRead.has(id)) return;
          markMessagesRead([id]);
          refreshChatTimerFor(id);
        });
      },
      { root: list, threshold: 0.35 }
    );

    list.querySelectorAll('.message[data-message-id]').forEach(function (node) {
      chatVisibilityObserver.observe(node);
    });
  }

  function stopChatSubscriptions() {
    state.chatUnsubs.forEach(function (unsubscribe) {
      try {
        unsubscribe();
      } catch (error) {
        /* ignore */
      }
    });
    state.chatUnsubs = [];
  }

  async function consumeMessages(blocks, peer) {
    if (!peer || state.peer !== peer) return;

    for (var i = 0; i < blocks.length; i += 1) {
      var block = blocks[i];
      if (!block || block.mode !== 'message') continue;

      var key = logicalId(block);
      if (!key || state.chat.has(key) || state.chatPending.has(key)) continue;
      if (block.app !== APP || isMessageHidden(key)) continue;

      state.chatPending.add(key);

      var text = null;
      try {
        text = await onpostt.decryptMessage(state.identity.privateKey, block);
      } catch (error) {
        text = null;
      }

      if (state.peer !== peer) {
        state.chatPending.delete(key);
        return;
      }

      var payload = text === null ? null : messagePayload(text);
      state.chat.set(key, {
        block: block,
        text: text,
        payload: payload,
      });
      state.chatPending.delete(key);

      if (
        messageTtlOf({ block: block, payload: payload }) === 0 &&
        !sameKey(queryValue(block, 'from'), state.identity.publicKey)
      ) {
        markMessagesRead([key]);
      }

      handleMessageBlock(block);
    }

    renderChat();
  }

  async function ingestMessageForOpenChat(block) {
    if (!block || block.mode !== 'message' || block.app !== APP || !state.peer) return;
    if (!state.identity) return;

    var me = state.identity.publicKey;
    var from = queryValue(block, 'from');
    var to = queryValue(block, 'to');
    var peer = sameKey(from, me) ? to : sameKey(to, me) ? from : null;
    if (!peer || !sameKey(peer, state.peer)) return;

    var key = logicalId(block);
    if (!key || state.chat.has(key) || state.chatPending.has(key)) return;
    if (isMessageHidden(key)) return;

    state.chatPending.add(key);
    var text = null;
    try {
      text = await onpostt.decryptMessage(state.identity.privateKey, block);
    } catch (error) {
      text = null;
    }

    if (!sameKey(state.peer, peer)) {
      state.chatPending.delete(key);
      return;
    }

    var payload = text === null ? null : messagePayload(text);
    state.chat.set(key, {
      block: block,
      text: text,
      payload: payload,
    });
    state.chatPending.delete(key);

    if (messageTtlOf({ block: block, payload: payload }) === 0 && !sameKey(from, me)) {
      markMessagesRead([key]);
    }

    scheduleChatRender();
  }

  async function loadConversation(peer) {
    var me = state.identity.publicKey;
    var filters = [
      { mode: 'message', app: APP, query: [['from', peer], ['to', me]], limit: 200 },
      { mode: 'message', app: APP, query: [['from', me], ['to', peer]], limit: 200 },
      { mode: 'message_read', app: APP, pubkey: peer, limit: MAX_MESSAGE_READS },
    ];

    var results = await Promise.all(
      filters.map(function (filter) {
        return onpostt.list(filter);
      })
    );

    await consumeMessages(results[0], peer);
    await consumeMessages(results[1], peer);

    if (state.peer && sameKey(state.peer, peer) && mergePeerReads(peer, results[2])) {
      renderChat();
    }

    // Mensagens cujo prazo venceu enquanto o app estava fechado são limpas
    // assim que a conversa é carregada; o tombstone é reenviado se necessário.
    if (state.peer && sameKey(state.peer, peer)) {
      sweepExpiredMessages({ silent: true }).catch(function () {
        /* melhor esforço */
      });
    }
  }

  function subscribeConversation(peer) {
    // As mensagens em si chegam pela assinatura global de `subscribeInbox`.
    // Mantemos apenas uma assinatura para os recibos de leitura da conversa
    // aberta, evitando três assinaturas por contato.
    var readReceipt = onpostt.sub(
      { mode: 'message_read', app: APP, pubkey: peer, limit: 1 },
      function (event) {
        if (!state.peer || !sameKey(state.peer, peer)) return;
        if (mergePeerReads(peer, event.blocks)) renderChat();
      }
    );

    state.chatUnsubs.push(readReceipt);
  }

  function setNewChatFormOpen(open) {
    var panel = byId('new-chat-panel');
    if (!panel) return;
    panel.hidden = !open;

    var toggle = byId('toggle-new-chat');
    if (toggle) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');

    var search = byId('new-chat-search');

    if (open) {
      renderNewChatContacts();
      ensureFollowedProfiles();
      if (search) search.focus();
      else {
        var input = byId('peer-input');
        if (input) input.focus();
      }
    } else {
      state.newChatQuery = '';
      if (search) search.value = '';
    }
  }

  async function openChat(peer) {
    if (!peer || !onpostt.isValidPublicKey(peer)) {
      toast('Pubkey inválida. Use 66 ou 130 caracteres hex.', true);
      return;
    }
    if (sameKey(peer, state.identity.publicKey)) {
      toast('Você não precisa conversar consigo mesmo.', true);
      return;
    }
    if (isBlockedPubkey(peer)) {
      toast('Não é possível conversar com um usuário bloqueado.', true);
      return;
    }

    // Fora da página dedicada, "Conversar" leva para messages.html em vez de
    // abrir a view interna do index.
    if (!MESSAGES_PAGE) {
      window.location.assign('/messages.html?peer=' + encodeURIComponent(peer));
      return;
    }

    // Um clique duplo no mesmo contato não deve abrir duas cargas da conversa
    // nem registrar duas assinaturas de recibo de leitura.
    if (state.chatOpeningPeer && sameKey(state.chatOpeningPeer, peer)) return;

    if (state.peer && !sameKey(state.peer, peer)) clearChatMedia();

    var openSeq = state.chatOpenSeq + 1;
    state.chatOpenSeq = openSeq;
    state.chatOpeningPeer = peer;

    stopAudioRecording(true);
    setNewChatFormOpen(false);
    unhideChat(peer);
    ensurePeerProfile(peer);
    stopChatSubscriptions();
    state.peer = peer;
    state.chat = new Map();
    state.chatPending = new Set();
    state.chatUnsubs = [];
    state.selectionMode = false;
    state.selectedMessages.clear();
    ensureChatTtlTimer();

    updateChatHeader();
    updateSelectionToolbar();
    var layout = byId('direct-layout');
    if (layout) layout.classList.add('thread-open');
    renderChat();
    renderContacts();
    switchView('chat');

    try {
      await loadConversation(peer);
      if (openSeq !== state.chatOpenSeq || !sameKey(state.peer, peer)) return;
      subscribeConversation(peer);
      flushPendingDeletes();
    } catch (error) {
      reportError(error.message);
    } finally {
      if (openSeq === state.chatOpenSeq) state.chatOpeningPeer = '';
    }
  }

  function deleteConversation() {
    var peer = state.peer;
    if (!peer) return;
    if (state.chatMediaBusy) {
      toast('Aguarde o envio de mídia terminar antes de apagar a conversa.', true);
      return;
    }
    if (state.chatMediaQueue.length) {
      toast('Envie ou remova os anexos antes de apagar a conversa.', true);
      return;
    }

    var confirmed = window.confirm(
      'Apagar esta conversa deste dispositivo? As mensagens continuam no relay e novas mensagens podem reabrir o contato.'
    );
    if (!confirmed) return;

    var messages = conversationMessagesFor(peer);
    var cutoff = messages.reduce(function (max, block) {
      return Math.max(max, Number(block.created_at) || 0);
    }, 0);
    var known = new Set(
      messages.map(function (block) {
        return logicalId(block);
      })
    );

    state.hiddenChats.set(peer, { cutoff: cutoff, known: known });
    saveHiddenChats();

    stopAudioRecording(true);
    stopChatSubscriptions();
    stopChatTtlTimer();
    state.peer = null;
    state.chat = new Map();
    state.chatPending = new Set();
    state.chatUnsubs = [];
    state.selectionMode = false;
    state.selectedMessages.clear();

    updateChatHeader();
    updateSelectionToolbar();
    var layout = byId('direct-layout');
    if (layout) layout.classList.remove('thread-open');
    renderChat();
    renderContacts();
    toast('Conversa apagada deste dispositivo.');
  }

  function setChatHint(message) {
    var hint = byId('chat-media-hint');
    if (hint) hint.textContent = message || 'Fotos, vídeos e áudios · vários arquivos.';
  }

  function chooseAudioMime() {
    if (typeof MediaRecorder === 'undefined') return '';
    var candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
    for (var i = 0; i < candidates.length; i += 1) {
      if (typeof MediaRecorder.isTypeSupported !== 'function') return candidates[0];
      if (MediaRecorder.isTypeSupported(candidates[i])) return candidates[i];
    }
    return '';
  }

  async function sendMessageContent(content) {
    if (!state.peer) return null;
    if (isBlockedPubkey(state.peer)) {
      throw new Error('Não é possível enviar mensagens para um usuário bloqueado.');
    }

    var peer = state.peer;
    var base =
      typeof content === 'string'
        ? { text: content }
        : {
            text: content && typeof content.text === 'string' ? content.text : '',
            media: content && Array.isArray(content.media) ? content.media : [],
            ttl: content && content.ttl,
          };
    var ttl = CHAT_TTL_PRESETS.indexOf(Number(base.ttl)) > 0 ? Number(base.ttl) : 0;
    if (!ttl && CHAT_TTL_PRESETS.indexOf(Number(state.chatTtl)) > 0) {
      ttl = Number(state.chatTtl);
    }
    if (ttl) base.ttl = ttl;
    var serialized =
      ttl || (base.media && base.media.length)
        ? JSON.stringify(base)
        : typeof content === 'string'
          ? content
          : base.text;
    var output = await publish({
      mode: 'message',
      query: [
        ['from', state.identity.publicKey],
        ['to', peer],
      ],
      content: serialized,
      app: APP,
    });

    var key = logicalId(output.block);
    if (sameKey(state.peer, peer) && !state.chat.has(key)) {
      state.chat.set(key, {
        block: output.block,
        text: serialized,
        payload: messagePayload(serialized),
      });
    }

    handleMessageBlock(output.block);
    if (sameKey(state.peer, peer)) renderChat();
    return output;
  }

  /* --------------------------- mídia no chat ---------------------------- */

  function renderChatMediaQueue() {
    renderMediaQueue(byId('chat-media-queue'), state.chatMediaQueue, {
      onRemove: removeChatMediaEntry,
      onRetry: retryChatMediaEntry,
    });
    updateChatHeader();
  }

  async function prepareChatMediaEntry(entry) {
    if (!entry || !entry.file) return;
    entry.status = 'preparing';
    entry.error = '';
    entry.ref = null;
    renderChatMediaQueue();
    try {
      var prepared = await prepareMediaFor(entry.file, {
        imageDimension: MAX_CHAT_IMAGE_DIMENSION,
        maxImageBytes: MAX_CHAT_IMAGE_BYTES,
        maxSourceBytes: 64 * 1024 * 1024,
      });
      entry.prepared = prepared;
      if (entry.previewUrl) {
        try {
          URL.revokeObjectURL(entry.previewUrl);
        } catch (error) {
          /* ignore */
        }
      }
      entry.previewUrl = URL.createObjectURL(prepared.blob || prepared.file || entry.file);
      entry.status = 'ready';
    } catch (error) {
      entry.status = 'error';
      entry.error = error.message;
    }
    renderChatMediaQueue();
  }

  function addChatMedia(files) {
    if (!state.peer) {
      toast('Abra uma conversa antes de enviar mídia.', true);
      return;
    }
    var list = Array.prototype.slice.call(files || []).filter(function (file) {
      return file && file.size > 0;
    });
    if (!list.length) return;

    var room = MAX_MEDIA_FILES - state.chatMediaQueue.length;
    if (room <= 0) {
      toast('Você já selecionou ' + MAX_MEDIA_FILES + ' arquivos.', true);
      return;
    }
    if (list.length > room) {
      toast(
        'Apenas ' + room + ' arquivo(s) foram adicionados (limite de ' + MAX_MEDIA_FILES + ').',
        true
      );
    }

    list.slice(0, room).forEach(function (file) {
      var entry = createMediaEntry(file);
      state.chatMediaQueue.push(entry);
      prepareChatMediaEntry(entry);
    });
    setChatHint('');
    renderChatMediaQueue();
  }

  function removeChatMediaEntry(entry) {
    var index = state.chatMediaQueue.indexOf(entry);
    if (index === -1) return;
    state.chatMediaQueue.splice(index, 1);
    releaseMediaEntry(entry);
    renderChatMediaQueue();
  }

  function clearChatMedia() {
    state.chatMediaQueue.forEach(releaseMediaEntry);
    state.chatMediaQueue = [];
    renderChatMediaQueue();
    var picker = byId('chat-image');
    if (picker) picker.value = '';
  }

  function retryChatMediaEntry(entry) {
    if (!entry) return;
    if (!entry.prepared) {
      prepareChatMediaEntry(entry);
      return;
    }
    entry.status = 'ready';
    entry.error = '';
    renderChatMediaQueue();
  }

  async function uploadChatMediaEntry(entry) {
    if (!entry || !entry.prepared) {
      throw new Error('Arquivo ainda não está pronto.');
    }
    if (entry.ref) return entry.ref;

    var prepared = entry.prepared;
    var blob = prepared.blob || prepared.file || entry.file;
    entry.status = 'encrypting';
    entry.progress = 0;
    entry.error = '';
    renderChatMediaQueue();

    var encrypted;
    try {
      var bytes = new Uint8Array(await blob.arrayBuffer());
      encrypted = await onpostt.encryptMediaBytes(bytes);
    } catch (error) {
      entry.status = 'error';
      entry.error = 'Não foi possível cifrar a mídia: ' + (error.message || 'erro desconhecido');
      renderChatMediaQueue();
      throw error;
    }

    var ciphertext = onpostt.bytesToBlob(encrypted.ciphertext, 'application/octet-stream');
    entry.status = 'uploading';
    entry.progress = 0;

    entry.upload = mediaApi().upload({
      blob: ciphertext,
      kind: prepared.kind,
      mime: prepared.mime,
      // O nome original viaja cifrado no envelope; não é enviado ao relay.
      encrypted: true,
      privateKey: state.identity.privateKey,
      onProgress: function (loaded, total) {
        entry.progress = total ? Math.min(100, (loaded / total) * 100) : 0;
        scheduleMediaQueueRender();
      },
    });

    return entry.upload.promise
      .then(function (media) {
        entry.ref = mediaApi().reference(media, {
          mime: prepared.mime,
          width: prepared.width,
          height: prepared.height,
          duration: prepared.duration,
          encrypted: true,
          name: prepared.originalName || (entry.file && entry.file.name) || '',
          encryption: { key: encrypted.key, iv: encrypted.iv },
        });
        entry.status = 'ready';
        entry.progress = 100;
        entry.upload = null;
        renderChatMediaQueue();
        return entry.ref;
      })
      .catch(function (error) {
        entry.upload = null;
        entry.status = 'error';
        entry.error = error.message || 'Falha ao enviar a mídia.';
        renderChatMediaQueue();
        throw error;
      });
  }

  async function sendChatMediaQueue() {
    if (state.chatMediaBusy) return;
    if (!state.peer) return;
    if (!state.chatMediaQueue.length) return;

    var peer = state.peer;
    var input = byId('chat-input');
    var caption = input ? input.value.trim() : '';
    var queue = state.chatMediaQueue.slice();
    var refs = [];
    var sent = [];
    var failed = 0;

    state.chatMediaBusy = true;
    updateChatHeader();
    setChatHint('Preparando mídia…');

    try {
      var readyEntries = queue.filter(function (entry) {
        return Boolean(entry.prepared);
      });
      failed += queue.length - readyEntries.length;

      var uploads = await runMediaUploads(
        readyEntries,
        function (entry) {
          return uploadChatMediaEntry(entry);
        },
        function (doneCount, total) {
          setChatHint('Enviando mídia ' + doneCount + ' de ' + total + '…');
        }
      );

      uploads.forEach(function (result, index) {
        if (result.ok) {
          refs.push(result.value);
          sent.push(readyEntries[index]);
        } else {
          failed += 1;
        }
      });

      if (refs.length) {
        await sendMessageContent({ text: caption, media: refs });
        if (input && sameKey(state.peer, peer)) input.value = '';
        state.chatMediaQueue = state.chatMediaQueue.filter(function (item) {
          return sent.indexOf(item) === -1;
        });
        sent.forEach(releaseMediaEntry);
        clearFailureCacheFor(refs);
        renderChatMediaQueue();
      }

      if (failed) {
        toast(failed + ' arquivo(s) não puderam ser enviados. Tente novamente.', true);
      } else if (refs.length) {
        toast(refs.length === 1 ? 'Mídia enviada.' : refs.length + ' arquivos enviados.');
      }
    } catch (error) {
      reportError(error.message);
    } finally {
      state.chatMediaBusy = false;
      updateChatHeader();
      setChatHint('');
    }
  }

  function clearFailureCacheFor(refs) {
    var api = mediaApi();
    if (!api) return;
    (refs || []).forEach(function (ref) {
      if (ref && ref.id) api.clearFailure(ref.id);
    });
  }

  async function handleChatMediaSelection(files) {
    var picker = byId('chat-image');
    if (!state.peer) {
      if (picker) picker.value = '';
      toast('Abra uma conversa antes de enviar mídia.', true);
      return;
    }
    if (state.audioRecording) {
      if (picker) picker.value = '';
      toast('Pare a gravação antes de anexar outros arquivos.', true);
      return;
    }
    addChatMedia(files);
    if (picker) picker.value = '';
  }

  function cleanupAudioRecording(recording) {
    if (recording.interval) clearInterval(recording.interval);
    if (recording.stream) {
      recording.stream.getTracks().forEach(function (track) {
        track.stop();
      });
    }
    if (state.audioRecording === recording) state.audioRecording = null;
    updateChatHeader();
  }

  async function finishAudioRecording(recording, blob) {
    var duration = Math.min(
      CHAT_AUDIO_LIMIT_MS / 1000,
      Math.max(0.5, (Date.now() - recording.startedAt) / 1000)
    );
    var cancelled = recording.cancelled;
    var mime = recording.mimeType || 'audio/webm';
    cleanupAudioRecording(recording);

    if (cancelled) {
      setChatHint('');
      return;
    }

    if (!blob || !blob.size) {
      toast('O áudio ficou vazio. Tente novamente.', true);
      setChatHint('');
      return;
    }

    if (blob.size > MAX_CHAT_AUDIO_BYTES) {
      toast('O áudio ficou grande demais. Tente gravar um trecho menor.', true);
      setChatHint('');
      return;
    }

    var extension = /ogg/i.test(mime) ? 'ogg' : /mp4|m4a/i.test(mime) ? 'm4a' : 'webm';
    var file;
    try {
      file = new File([blob], 'audio-' + Date.now() + '.' + extension, { type: mime });
    } catch (error) {
      file = blob;
    }

    var entry = createMediaEntry(file);
    entry.durationHint = Math.round(duration * 10) / 10;
    state.chatMediaQueue.push(entry);
    renderChatMediaQueue();
    await prepareChatMediaEntry(entry);
    if (entry.prepared && !entry.prepared.duration) {
      entry.prepared.duration = entry.durationHint;
    }
    if (entry.status === 'error') {
      reportError(entry.error || 'Não foi possível preparar o áudio.');
      return;
    }
    await sendChatMediaQueue();
  }

  function stopAudioRecording(cancel) {
    var recording = state.audioRecording;
    if (!recording) return;

    if (cancel) recording.cancelled = true;
    if (recording.stopping) return;
    recording.stopping = true;

    try {
      if (recording.recorder.state !== 'inactive') recording.recorder.stop();
      else finishAudioRecording(recording, null);
    } catch (error) {
      recording.cancelled = true;
      finishAudioRecording(recording, null);
    }
  }

  async function startAudioRecording() {
    if (!state.peer) {
      toast('Abra uma conversa antes de gravar áudio.', true);
      return;
    }
    if (state.audioRecording) {
      stopAudioRecording(false);
      return;
    }
    if (state.chatMediaBusy) {
      toast('Aguarde o envio da mídia terminar.', true);
      return;
    }
    if (
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      toast('Este navegador não suporta gravação de áudio.', true);
      return;
    }

    var peer = state.peer;
    state.chatMediaBusy = true;
    updateChatHeader();
    setChatHint('Pedindo acesso ao microfone…');

    try {
      var stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!sameKey(state.peer, peer) || state.audioRecording) {
        stream.getTracks().forEach(function (track) {
          track.stop();
        });
        state.chatMediaBusy = false;
        updateChatHeader();
        setChatHint('');
        return;
      }

      var mime = chooseAudioMime();
      var options = { audioBitsPerSecond: 24000 };
      if (mime) options.mimeType = mime;

      var recorder;
      try {
        recorder = new MediaRecorder(stream, options);
      } catch (error) {
        recorder = new MediaRecorder(stream);
      }

      var recording = {
        recorder: recorder,
        stream: stream,
        chunks: [],
        mimeType: recorder.mimeType || mime || 'audio/webm',
        startedAt: Date.now(),
        interval: null,
        cancelled: false,
        stopping: false,
      };
      state.audioRecording = recording;

      recorder.ondataavailable = function (event) {
        if (event.data && event.data.size > 0) recording.chunks.push(event.data);
      };
      recorder.onerror = function () {
        toast('Falha ao gravar áudio.', true);
        stopAudioRecording(true);
      };
      recorder.onstop = function () {
        var blob = recording.chunks.length
          ? new Blob(recording.chunks, { type: recording.mimeType })
          : null;
        finishAudioRecording(recording, blob);
      };

      recorder.start(250);
      state.chatMediaBusy = false;
      updateChatHeader();
      var audioLimitLabel = Math.round(CHAT_AUDIO_LIMIT_MS / 1000) + 's';
      setChatHint('Gravando… 0,0s de ' + audioLimitLabel + '. Clique em Parar e enviar.');

      recording.interval = setInterval(function () {
        if (state.audioRecording !== recording) return;
        var elapsed = Date.now() - recording.startedAt;
        if (elapsed >= CHAT_AUDIO_LIMIT_MS) {
          stopAudioRecording(false);
          return;
        }
        setChatHint(
          'Gravando… ' + (elapsed / 1000).toFixed(1) + 's de ' + audioLimitLabel + '.'
        );
      }, 200);
    } catch (error) {
      if (state.audioRecording) {
        state.audioRecording.cancelled = true;
        cleanupAudioRecording(state.audioRecording);
      } else if (stream) {
        stream.getTracks().forEach(function (track) {
          track.stop();
        });
      }
      state.chatMediaBusy = false;
      updateChatHeader();
      setChatHint('');
      reportError('Não foi possível acessar o microfone: ' + error.message);
    }
  }

  async function handleSendMessage(event) {
    event.preventDefault();
    if (!state.peer) return;

    if (state.chatMediaQueue.length) {
      await sendChatMediaQueue();
      return;
    }

    var peer = state.peer;
    var input = byId('chat-input');
    var button = byId('chat-send');
    var content = input ? input.value.trim() : '';
    if (!content) return;

    setBusy(button, true);
    try {
      await sendMessageContent(content);
      if (input && sameKey(state.peer, peer)) input.value = '';
    } catch (error) {
      reportError(error.message);
    } finally {
      setBusy(button, false);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Carregamento                                                           */
  /* ---------------------------------------------------------------------- */

  function scheduleRefresh() {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(function () {
      refreshTimer = null;
      refreshAll();
    }, 450);
  }

  async function refreshFeed() {
    // Mantém a quantidade de páginas que o usuário já pediu. Assim um refresh
    // ao vivo não faz o feed voltar para a primeira página.
    var limit = Math.min(state.feedPageCount * FEED_PAGE_SIZE, MAX_FEED_PAGE_SIZE);
    var posts = await onpostt.list({ mode: 'post', app: APP, limit: limit, offset: 0 });
    state.posts = posts.filter(function (post) {
      return post && post.mode === 'post';
    });
    state.feedOffset = posts.length;
    state.feedHasMore =
      state.feedOffset >= limit && state.feedOffset < MAX_FEED_PAGE_SIZE;
    if (posts.truncated) state.feedHasMore = true;
    renderFeed();
  }

  async function loadMoreFeed() {
    if (state.feedLoadingMore || !state.feedHasMore || state.topicFilter) return;
    state.feedLoadingMore = true;
    updateFeedMoreButton();

    try {
      var posts = await onpostt.list({
        mode: 'post',
        app: APP,
        limit: FEED_PAGE_SIZE,
        offset: state.feedOffset,
      });
      var existing = new Set(
        state.posts
          .map(function (post) {
            return post && post.id;
          })
          .filter(Boolean)
      );
      var added = posts.filter(function (post) {
        return post && post.mode === 'post' && !existing.has(post.id);
      });
      if (added.length) state.posts = state.posts.concat(added);
      state.feedOffset += posts.length;
      state.feedPageCount += 1;
      state.feedHasMore =
        posts.length >= FEED_PAGE_SIZE || Boolean(posts.truncated);
      renderFeed();

      if (added.length) {
        // Só carrega os dados extras dos novos posts quando o usuário pede.
        await Promise.all([refreshSocial(), refreshSuggestedProfiles()]);
        renderPostSurfaces();
      }
    } catch (error) {
      reportError(error.message);
    } finally {
      state.feedLoadingMore = false;
      updateFeedMoreButton();
    }
  }

  async function refreshProfiles() {
    // Antes o app baixava 200 perfis globais em toda atualização. Agora só o
    // próprio perfil é atualizado aqui; os demais são carregados por demanda.
    var me = state.identity.publicKey;
    var profiles = await onpostt.list({ mode: 'profile', app: APP, pubkey: me, limit: 1 });
    if (profiles && profiles[0]) keepProfile(profiles[0]);

    fillProfileForm();
    updateIdentityUi();
    renderProfiles();
    renderContacts();
    updateChatHeader();
  }

  function collectSuggestedPubkeys() {
    var seen = new Set([state.identity.publicKey]);
    var list = [];

    function add(pubkey) {
      if (typeof pubkey !== 'string' || !pubkey || seen.has(pubkey)) return;
      seen.add(pubkey);
      list.push(pubkey);
    }

    // Autores visíveis primeiro, para o feed não ficar só com pubkeys
    // abreviadas; depois entram as relações e demais interações conhecidas.
    state.posts.forEach(function (post) {
      if (post) add(post.pubkey);
    });
    state.topicPosts.forEach(function (post) {
      if (post) add(post.pubkey);
    });
    state.repostBlocks.forEach(function (block) {
      if (block) add(block.pubkey);
    });
    state.repostPosts.forEach(function (post) {
      if (post) add(post.pubkey);
    });
    state.following.forEach(add);
    state.followers.forEach(add);
    state.comments.forEach(function (comments) {
      comments.forEach(function (comment) {
        if (comment) add(comment.pubkey);
      });
    });
    state.notifications.forEach(function (notification) {
      if (notification) add(notification.pubkey);
    });

    return list.slice(0, MAX_PROFILE_SUGGESTIONS);
  }

  async function refreshSuggestedProfiles() {
    var candidates = collectSuggestedPubkeys();
    state.suggestedPubkeys = candidates;

    await loadProfilesForKeys(candidates);

    // Sem relações/feed, mostra ao menos o próprio perfil em vez de uma lista
    // global de desconhecidos.
    if (state.suggestedPubkeys.length === 0 && state.profiles.has(state.identity.publicKey)) {
      state.suggestedPubkeys = [state.identity.publicKey];
    }

    renderProfiles();
  }

  async function refreshSocial() {
    var me = state.identity.publicKey;

    var results = await Promise.all([
      onpostt.list({ mode: 'like', app: APP, limit: MAX_SOCIAL }),
      onpostt.list({ mode: 'comment', app: APP, limit: MAX_COMMENT_INDEX }),
      onpostt.list({ mode: 'reaction', app: APP, limit: MAX_SOCIAL }),
      onpostt.list({ mode: 'repost', app: APP, limit: MAX_SOCIAL }),
      onpostt.list({ mode: 'follow', app: APP, query: [['follower', me]], limit: MAX_SOCIAL }),
      onpostt.list({ mode: 'follow', app: APP, query: [['following', me]], limit: MAX_SOCIAL }),
      onpostt.list({ mode: 'block', app: APP, query: [['blocker', me]], limit: MAX_SOCIAL }),
      onpostt.list({ mode: 'block', app: APP, query: [['blocked', me]], limit: MAX_SOCIAL }),
    ]);

    var likes = new Map();
    var likedByMe = new Set();
    results[0].forEach(function (block) {
      var target = queryValue(block, 'block');
      if (!target) return;
      likes.set(target, (likes.get(target) || 0) + 1);
      if (block.pubkey === me) likedByMe.add(target);
    });

    var comments = new Map();
    results[1].forEach(function (block) {
      var target = queryValue(block, 'block');
      if (!target) return;
      if (!comments.has(target)) comments.set(target, []);
      comments.get(target).push(block);
    });

    // A consulta acima é só um índice recente para contadores. Se uma thread
    // já foi aberta, preserva os comentários completos carregados sob demanda.
    state.commentLoaded.forEach(function (target) {
      var loaded = state.comments.get(target) || [];
      if (!loaded.length) return;
      if (!comments.has(target)) comments.set(target, []);
      var merged = new Map();
      comments.get(target).forEach(function (comment) {
        if (comment && comment.id) merged.set(comment.id, comment);
      });
      loaded.forEach(function (comment) {
        if (comment && comment.id) merged.set(comment.id, comment);
      });
      comments.set(target, Array.from(merged.values()));
    });

    var reactions = new Map();
    var myReactions = new Set();
    results[2].forEach(function (block) {
      var target = queryValue(block, 'block');
      var emoji = queryValue(block, 'reaction');
      if (!target || typeof emoji !== 'string') return;

      if (!reactions.has(target)) reactions.set(target, new Map());
      var targetReactions = reactions.get(target);
      targetReactions.set(emoji, (targetReactions.get(emoji) || 0) + 1);

      if (block.pubkey === me) {
        myReactions.add(target + REACTION_SEP + emoji);
      }
    });

    var repostBlocks = results[3].filter(function (block) {
      return block && block.mode === 'repost';
    });
    var reposts = new Map();
    var repostedByMe = new Set();
    repostBlocks.forEach(function (block) {
      var target = queryValue(block, 'block');
      if (!target) return;
      reposts.set(target, (reposts.get(target) || 0) + 1);
      if (block.pubkey === me) repostedByMe.add(target);
    });

    var following = new Set();
    results[4].forEach(function (block) {
      var target = queryValue(block, 'following');
      if (typeof target === 'string') following.add(target);
    });

    var followers = new Set();
    results[5].forEach(function (block) {
      var target = queryValue(block, 'follower');
      if (typeof target === 'string') followers.add(target);
    });

    var blocked = new Set();
    results[6].forEach(function (block) {
      var target = queryValue(block, 'blocked');
      if (typeof target === 'string') blocked.add(target);
    });

    var blockedBy = new Set();
    results[7].forEach(function (block) {
      var target = queryValue(block, 'blocker');
      if (typeof target === 'string') blockedBy.add(target);
    });

    state.likes = likes;
    state.likedByMe = likedByMe;
    state.reactions = reactions;
    state.myReactions = myReactions;
    state.comments = comments;
    state.reposts = reposts;
    state.repostedByMe = repostedByMe;
    state.repostBlocks = repostBlocks;
    state.following = following;
    state.followers = followers;
    state.blocked = blocked;
    state.blockedBy = blockedBy;
  }

  async function refreshRepostPosts() {
    var posts = new Map();
    state.posts.forEach(function (post) {
      if (post && post.id) posts.set(post.id, post);
    });

    var missing = [];
    var seen = new Set();
    state.repostBlocks
      .slice()
      .sort(function (a, b) {
        return (b.created_at || 0) - (a.created_at || 0);
      })
      .slice(0, MAX_REPOSTS)
      .forEach(function (block) {
        var target = queryValue(block, 'block');
        if (!target || seen.has(target) || posts.has(target)) return;
        seen.add(target);
        missing.push(target);
      });

    var fetched = await Promise.all(
      missing.slice(0, MAX_REPOST_FETCHES).map(function (id) {
        return onpostt
          .list({ mode: 'post', app: APP, id: id, limit: 1 })
          .then(function (list) {
            return list && list[0] && list[0].mode === 'post' ? list[0] : null;
          })
          .catch(function () {
            return null;
          });
      })
    );

    fetched.forEach(function (post) {
      if (post && post.id) posts.set(post.id, post);
    });
    state.repostPosts = posts;
  }

  async function refreshRepostProfiles() {
    var missing = new Set();

    function add(pubkey) {
      if (!pubkey || typeof pubkey !== 'string') return;
      if (state.profiles.has(pubkey) || state.profileLookups.has(pubkey)) return;
      missing.add(pubkey);
    }

    state.repostBlocks.forEach(function (block) {
      if (block) add(block.pubkey);
    });
    state.repostPosts.forEach(function (post) {
      if (post) add(post.pubkey);
    });

    var candidates = Array.from(missing).slice(0, MAX_REPOST_PROFILE_LOOKUPS);
    candidates.forEach(function (candidate) {
      state.profileLookups.add(candidate);
    });

    await Promise.all(
      candidates.map(function (candidate) {
        return onpostt
          .list({ mode: 'profile', pubkey: candidate, limit: 1 })
          .then(function (profiles) {
            if (profiles && profiles[0]) state.profiles.set(candidate, profiles[0]);
          })
          .catch(function () {
            /* perfil ausente: usa as iniciais da pubkey */
          });
      })
    );
  }

  function normalizeCommentList(blocks) {
    var map = new Map();
    (blocks || []).forEach(function (comment) {
      if (!comment || comment.mode !== 'comment' || typeof comment.id !== 'string') return;
      map.set(comment.id, comment);
    });

    var list = Array.from(map.values()).sort(function (a, b) {
      var left = Number(a.created_at) || 0;
      var right = Number(b.created_at) || 0;
      if (left !== right) return left - right;
      return String(a.id).localeCompare(String(b.id));
    });

    return list.length > MAX_COMMENTS_PER_POST ? list.slice(-MAX_COMMENTS_PER_POST) : list;
  }

  function commentSocialFor(blockId) {
    var social = findKnownBlock(blockId);
    if (social && (social.mode === 'post' || social.mode === 'repost')) return social;
    if (state.detail && state.detail.targetId === blockId) {
      return state.detail.repost || state.detail.post;
    }
    return null;
  }

  function updateCommentButton(article, blockId) {
    if (!article) return;
    var button = article.querySelector('[data-action="comment"]');
    if (!button) return;
    var count = (state.comments.get(blockId) || []).length;
    var loading = state.commentLoading.has(blockId);
    button.textContent =
      'Comentar' +
      (loading && count === 0 ? '…' : count ? ' (' + count + ')' : '');
  }

  /**
   * Atualiza somente a superfície de comentários de um bloco. Evita
   * re-renderizar o feed inteiro quando chega um comentário em tempo real.
   */
  function updateCommentSurface(blockId, preserveForm) {
    if (!blockId) return;
    var social = commentSocialFor(blockId);
    var comments = state.comments.get(blockId) || [];
    var articles = document.querySelectorAll('.post[data-social="' + blockId + '"]');

    articles.forEach(function (article) {
      var existing = article.querySelector('.comment-box');
      if (state.openComments.has(blockId)) {
        var box = renderComments(social || { id: blockId }, comments);
        var oldList = preserveForm && existing ? existing.querySelector('.comment-list') : null;
        var newList = box.querySelector('.comment-list');

        if (existing && existing.parentNode && oldList && newList) {
          // Atualização em tempo real: troca só a lista, preservando o texto
          // que o usuário está digitando e o foco do formulário.
          existing.replaceChild(newList, oldList);
        } else if (existing && existing.parentNode) {
          existing.parentNode.replaceChild(box, existing);
        } else {
          article.appendChild(box);
        }
      } else if (existing && existing.parentNode) {
        existing.parentNode.removeChild(existing);
      }
      updateCommentButton(article, blockId);
    });
  }

  function scheduleCommentSurfaceUpdate(blockId) {
    if (!blockId) return;
    commentSurfacePending.add(blockId);
    if (commentSurfaceTimer) return;

    commentSurfaceTimer = setTimeout(function () {
      commentSurfaceTimer = null;
      var pending = Array.from(commentSurfacePending);
      commentSurfacePending.clear();
      pending.forEach(function (pendingId) {
        updateCommentSurface(pendingId, true);
      });
    }, COMMENT_RENDER_DELAY_MS);
  }

  function stopCommentSubscription(blockId) {
    var unsubscribe = state.commentSubscriptions.get(blockId);
    if (typeof unsubscribe !== 'function') {
      state.commentSubscriptions.delete(blockId);
      return;
    }
    state.commentSubscriptions.delete(blockId);
    try {
      unsubscribe();
    } catch (error) {
      /* a assinatura pode já ter sido encerrada pelo relay */
    }
  }

  function ensureCommentSubscription(blockId) {
    if (!blockId || state.commentSubscriptions.has(blockId)) return;
    if (!state.openComments.has(blockId)) return;

    var comments = state.comments.get(blockId) || [];
    var latest = comments.reduce(function (max, comment) {
      return Math.max(max, Number(comment && comment.created_at) || 0);
    }, 0);

    var filter = {
      mode: 'comment',
      app: APP,
      query: [['block', blockId]],
      limit: MAX_COMMENTS_PER_POST,
    };
    // O histórico já foi carregado por `list`. Recuamos um segundo para não
    // perder comentários criados no mesmo instante do mais recente; a
    // deduplicação por id absorve a pequena sobreposição.
    if (latest > 0) filter.since = Math.max(0, latest - 1);

    var unsubscribe = onpostt.sub(filter, function (event) {
      if (!state.openComments.has(blockId)) return;
      mergeLiveComments(blockId, event.blocks);
    });

    if (typeof unsubscribe === 'function') {
      state.commentSubscriptions.set(blockId, unsubscribe);
    }
  }

  function mergeLiveComments(blockId, blocks) {
    var incoming = (blocks || []).filter(function (comment) {
      if (!comment || comment.mode !== 'comment' || typeof comment.id !== 'string') return false;
      var target = queryValue(comment, 'block');
      return (
        typeof target === 'string' &&
        target.toLowerCase() === String(blockId).toLowerCase()
      );
    });
    if (incoming.length === 0) return;

    var byId = new Map();
    (state.comments.get(blockId) || []).forEach(function (comment) {
      if (comment && comment.id) byId.set(comment.id, comment);
    });

    var added = false;
    var authors = [];
    incoming.forEach(function (comment) {
      if (byId.has(comment.id)) return;
      byId.set(comment.id, comment);
      added = true;
      if (comment.pubkey) authors.push(comment.pubkey);
    });
    if (!added) return;

    state.comments.set(blockId, normalizeCommentList(Array.from(byId.values())));
    if (state.openComments.has(blockId)) state.commentLoaded.add(blockId);

    if (state.openComments.has(blockId)) scheduleCommentSurfaceUpdate(blockId);
    if (authors.length > 0) {
      loadProfilesForKeys(authors)
        .then(function () {
          if (state.openComments.has(blockId)) scheduleCommentSurfaceUpdate(blockId);
        })
        .catch(function () {
          /* o comentário usa as iniciais da pubkey */
        });
    }
  }

  async function loadCommentsFor(blockId) {
    if (!blockId || state.commentLoading.has(blockId)) return;
    state.commentLoading.add(blockId);
    state.commentLoaded.delete(blockId);
    if (state.openComments.has(blockId)) updateCommentSurface(blockId);

    try {
      var comments = await onpostt.list({
        mode: 'comment',
        app: APP,
        query: [['block', blockId]],
        limit: MAX_COMMENTS_PER_POST,
      });
      var list = normalizeCommentList(
        comments.filter(function (comment) {
          return comment && comment.mode === 'comment';
        })
      );
      state.comments.set(blockId, list);
      // Se a thread foi fechada durante o carregamento, não guardamos o cache:
      // ao reabrir, o histórico precisa ser consultado de novo para refletir
      // exclusões feitas nesse intervalo.
      if (state.openComments.has(blockId)) state.commentLoaded.add(blockId);
      await refreshCommenterProfiles();
    } catch (error) {
      reportError(error.message);
    } finally {
      state.commentLoading.delete(blockId);
      if (state.openComments.has(blockId)) {
        // Preserva um rascunho digitado enquanto o histórico carregava.
        updateCommentSurface(blockId, true);
        ensureCommentSubscription(blockId);
      }
    }
  }

  async function refreshCommenterProfiles() {
    var pubkeys = new Set();
    state.comments.forEach(function (comments) {
      comments.forEach(function (comment) {
        if (comment && comment.pubkey) pubkeys.add(comment.pubkey);
      });
    });

    var missing = Array.from(pubkeys)
      .filter(function (candidate) {
        return (
          candidate &&
          !state.profiles.has(candidate) &&
          !state.profileLookups.has(candidate)
        );
      })
      .slice(0, 50);

    missing.forEach(function (candidate) {
      state.profileLookups.add(candidate);
    });

    await Promise.all(
      missing.map(function (candidate) {
        return onpostt
          .list({ mode: 'profile', pubkey: candidate, limit: 1 })
          .then(function (profiles) {
            if (profiles && profiles[0]) state.profiles.set(candidate, profiles[0]);
          })
          .catch(function () {
            /* sem perfil público: o comentário usa as iniciais da pubkey */
          });
      })
    );
  }

  async function refreshAll() {
    if (state.refreshing) {
      state.refreshQueued = true;
      return;
    }
    state.refreshing = true;

    try {
      // messages.html não precisa baixar feed, trending e notificações.
      if (MESSAGES_PAGE) {
        await Promise.all([refreshProfiles(), refreshSocial(), refreshInbox()]);
        renderContacts();
        renderNewChatContacts();
        var newChatPanel = byId('new-chat-panel');
        if (newChatPanel && !newChatPanel.hidden) ensureFollowedProfiles();
        updateChatHeader();
        return;
      }

      // post.html só precisa da publicação aberta, dos perfis e das interações.
      if (POST_PAGE) {
        await Promise.all([
          refreshProfiles(),
          refreshSocial(),
          refreshNotifications(),
          refreshInbox(),
        ]);
        await refreshCommenterProfiles();
        if (
          state.detail &&
          state.detail.repost &&
          !state.repostBlocks.some(function (block) {
            return block.id === state.detail.repost.id;
          })
        ) {
          state.repostBlocks.unshift(state.detail.repost);
        }
        renderPostDetail();
        return;
      }

      await Promise.all([
        refreshFeed(),
        refreshProfiles(),
        refreshSocial(),
        refreshNotifications(),
        refreshInbox(),
        refreshTrending(),
        state.topicFilter ? refreshTopicPosts() : Promise.resolve(),
      ]);
      await Promise.all([refreshCommenterProfiles(), refreshRepostPosts()]);
      await refreshRepostProfiles();
      await refreshSuggestedProfiles();
      // `refreshFeed` pode terminar antes de curtidas/comentários/reações.
      // Renderiza de novo com todos os estados atualizados.
      renderPostSurfaces();
      renderProfiles();
      renderNotifications();
      renderContacts();
      updateChatHeader();
    } catch (error) {
      reportError(error.message || 'Falha ao atualizar o demo.');
    } finally {
      state.refreshing = false;
      if (state.refreshQueued) {
        state.refreshQueued = false;
        scheduleRefresh();
      }
    }
  }

  function subscribeLive() {
    // O feed e os comentários não têm mais assinatura em tempo real. Eles só
    // são atualizados em uma carga manual da página ou pelo botão Atualizar.
    // Isso evita que uma enxurrada de posts/comentários re-renderize o feed.
    //
    // Notificações continuam chegando, mas atualizam somente a lista de
    // notificações; não chamam refreshAll() nem recarregam posts/comentários.
    function refreshNotificationsSoon() {
      if (notificationRefreshTimer) clearTimeout(notificationRefreshTimer);
      notificationRefreshTimer = setTimeout(function () {
        notificationRefreshTimer = null;
        refreshNotifications().catch(function (error) {
          reportError(error.message);
        });
      }, 1000);
    }

    // Notificações são assinadas por outros usuários. A assinatura fica
    // restrita ao destinatário atual para não baixar notificações de terceiros.
    onpostt.sub(
      {
        mode: 'notification',
        app: APP,
        query: [['to', state.identity.publicKey]],
        limit: 1,
      },
      refreshNotificationsSoon
    );

    onpostt.sub(
      {
        mode: 'notification_read',
        app: APP,
        pubkey: state.identity.publicKey,
        limit: 1,
      },
      refreshNotificationsSoon
    );
  }

  /* ---------------------------------------------------------------------- */
  /* Navegação e eventos                                                    */
  /* ---------------------------------------------------------------------- */

  function switchView(name, options) {
    if (name !== 'chat' && state.audioRecording) stopAudioRecording(true);
    state.view = name;

    document.querySelectorAll('.nav-button').forEach(function (button) {
      button.classList.toggle('active', button.dataset.view === name);
    });
    var identityButton = byId('identity-button');
    if (identityButton) {
      identityButton.classList.toggle('active', name === 'profile-edit' || name === 'settings');
    }
    closeProfileMenu();

    ['feed', 'profiles', 'profile-edit', 'settings', 'notifications', 'chat', 'post', 'about'].forEach(function (view) {
      var section = byId('view-' + view);
      if (section) section.hidden = view !== name;
    });

    if (options && options.skipRender) return;

    if (name === 'post') renderPostDetail();
    if (name === 'profiles') {
      renderProfiles();
    }
    if (name === 'profile-edit') {
      fillProfileForm();
      renderProfilePhoto();
    }
    if (name === 'settings') {
      renderSettings();
    }
    if (name === 'notifications') {
      renderNotifications();
    }
    if (name === 'chat') {
      renderContacts();
      updateChatHeader();
      renderChat();
      if (state.peer) markConversationRead(state.peer);
    }
  }

  function openIdentityDialog() {
    var dialog = byId('key-dialog');
    if (!dialog || !state.identity) return;

    var publicField = byId('key-public');
    var privateField = byId('key-private');
    if (publicField) publicField.value = state.identity.publicKey;
    if (privateField) privateField.value = state.identity.privateKey;

    var password = byId('export-password');
    if (password) password.value = '';

    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', 'open');
    }
  }

  async function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    var area = document.createElement('textarea');
    area.value = text;
    area.className = 'sr-only';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }

  async function exportIdentityVault() {
    if (!window.onposttAuth) {
      toast('O módulo de sessão não carregou.', true);
      return;
    }

    var passwordInput = byId('export-password');
    var button = byId('export-identity');
    var password = passwordInput ? passwordInput.value : '';

    try {
      window.onposttAuth.validatePassword(password);
    } catch (error) {
      toast(error.message, true);
      if (passwordInput) passwordInput.focus();
      return;
    }

    setBusy(button, true);
    try {
      var vault = await window.onposttAuth.createVault(state.identity, password);
      window.onposttAuth.downloadVault(vault, state.identity.username || vault.username);
      if (passwordInput) passwordInput.value = '';
      toast('Cofre cifrado exportado. Guarde o arquivo e a senha.');
    } catch (error) {
      toast(error.message, true);
    } finally {
      setBusy(button, false);
    }
  }

  async function logoutIdentity() {
    var confirmed = window.confirm(
      'Sair deste dispositivo? A sessão local e a chave lembrada serão apagadas. Baixe o cofre antes de sair.'
    );
    if (!confirmed) return;

    try {
      await window.onposttAuth.logout({
        notice: 'Sessão encerrada neste dispositivo. Entre novamente para continuar.',
      });
    } catch (error) {
      toast(error.message, true);
    }
  }

  function runPostAction(button) {
    if (!button) return;
    if (button.dataset.action === 'topic' && button.dataset.topic) {
      openTopic(button.dataset.topic);
      return;
    }

    var blockId = button.dataset.block;
    if (!blockId) return;
    var commentId = button.dataset.comment;

    if (button.dataset.action === 'like') handleLike(button, blockId);
    if (button.dataset.action === 'repost') handleRepost(button, blockId);
    if (button.dataset.action === 'comment-reaction' && commentId) {
      handleCommentReaction(button, commentId, button.dataset.emoji);
    }
    if (button.dataset.action === 'comment') handleCommentToggle(blockId);
    if (button.dataset.action === 'reply' && commentId) handleReply(blockId, commentId);
    if (button.dataset.action === 'cancel-reply') handleCancelReply(blockId);
    if (button.dataset.action === 'delete-comment' && commentId) {
      handleDeleteComment(blockId, commentId);
    }
    if (button.dataset.action === 'delete') handleDelete(blockId);
  }

  function openPostFromCard(event) {
    if (
      event.target.closest(
        '[data-action], a, button, input, textarea, select, label, form, img, .comment-box, .post-actions, .post-topics'
      )
    ) {
      return;
    }

    var article = event.target.closest('.post[data-block]');
    if (!article) return;
    var postId = article.dataset.block;
    if (!postId) return;
    window.location.assign(postDetailUrl(postId, article.dataset.repost || ''));
  }

  function goBackFromPost() {
    var referrer = document.referrer;
    if (referrer) {
      try {
        if (new URL(referrer).origin === window.location.origin) {
          window.history.back();
          return;
        }
      } catch (error) {
        /* referrer inválido: volta para o feed */
      }
    }
    window.location.assign('/?view=feed');
  }

  function bindEvents() {
    document.querySelectorAll('.nav-button').forEach(function (button) {
      button.addEventListener('click', function () {
        var view = button.dataset.view;

        if (view === 'chat') {
          if (!MESSAGES_PAGE) {
            window.location.assign(
              '/messages.html' +
                (state.peer ? '?peer=' + encodeURIComponent(state.peer) : '')
            );
            return;
          }

          // Na página de conversas, o clique no item do menu volta para a
          // lista no mobile e apenas reforça a view no desktop.
          var layout = byId('direct-layout');
          if (layout) layout.classList.remove('thread-open');
          switchView('chat');
          return;
        }

        if (MESSAGES_PAGE || POST_PAGE) {
          window.location.assign('/?view=' + encodeURIComponent(view));
          return;
        }

        switchView(view);
      });
    });

    document.querySelectorAll('[data-feed-mode]').forEach(function (button) {
      button.addEventListener('click', function () {
        setFeedMode(button.dataset.feedMode);
      });
    });

    var identityButton = byId('identity-button');
    if (identityButton) {
      identityButton.addEventListener('click', function (event) {
        event.stopPropagation();
        toggleProfileMenu();
      });
    }

    var menuKeys = byId('menu-keys');
    if (menuKeys) {
      menuKeys.addEventListener('click', function () {
        closeProfileMenu();
        openIdentityDialog();
      });
    }

    var menuLogout = byId('menu-logout');
    if (menuLogout) {
      menuLogout.addEventListener('click', function () {
        closeProfileMenu();
        logoutIdentity();
      });
    }

    var settingsKeys = byId('settings-keys');
    if (settingsKeys) {
      settingsKeys.addEventListener('click', openIdentityDialog);
    }

    var settingsLogout = byId('settings-logout');
    if (settingsLogout) {
      settingsLogout.addEventListener('click', logoutIdentity);
    }

    document.addEventListener('click', function (event) {
      var menu = byId('profile-menu');
      if (menu && event.target instanceof Node && !menu.contains(event.target)) {
        closeProfileMenu();
      }
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') closeProfileMenu();
    });

    var aboutIdentity = byId('about-identity');
    if (aboutIdentity) aboutIdentity.addEventListener('click', openIdentityDialog);

    byId('compose-form').addEventListener('submit', async function (event) {
      event.preventDefault();
      if (state.composeMediaBusy) {
        reportError('Aguarde o envio da mídia terminar.');
        return;
      }
      if (
        state.composeMedia.some(function (entry) {
          return entry.status === 'preparing';
        })
      ) {
        reportError('Aguarde o preparo dos arquivos.');
        return;
      }

      var text = byId('post-content').value.trim();
      if (!text && !state.composeMedia.length) return;

      var broken = state.composeMedia.filter(function (entry) {
        return entry && !entry.prepared;
      });
      if (broken.length) {
        reportError('Remova ou tente novamente os arquivos que falharam.');
        return;
      }

      var topics = extractTopicsFromText(text).slice(0, MAX_TOPICS);
      state.composeTopics = topics;

      var button = byId('publish-button');
      var hint = byId('image-hint');
      var previousHint = hint ? hint.textContent : '';
      state.composeMediaBusy = true;
      setBusy(button, true);
      try {
        var composeEntries = state.composeMedia.slice();
        var uploads = await runMediaUploads(
          composeEntries,
          function (entry) {
            return uploadComposeEntry(entry);
          },
          function (doneCount, total) {
            if (hint) {
              hint.textContent = 'Enviando mídia ' + doneCount + ' de ' + total + '…';
            }
          }
        );

        var refs = [];
        var uploadFailure = null;
        uploads.forEach(function (result) {
          if (result.ok) refs.push(result.value);
          else if (!uploadFailure) uploadFailure = result.error;
        });
        if (uploadFailure) throw uploadFailure;

        var content;
        if (refs.length) {
          content = { media: refs };
          if (text) content.text = text;
        } else {
          content = text;
        }
        if (topics.length) {
          if (typeof content === 'string') content = { text: content };
          content.topics = topics;
        }

        var output = await publish({
          mode: 'post',
          query: [],
          content: content,
          app: APP,
        });
        byId('post-content').value = '';
        state.composeTopics = [];
        syncComposeTopics();
        if (composePreviewTimer) {
          clearTimeout(composePreviewTimer);
          composePreviewTimer = null;
        }
        var composePreviews = byId('compose-link-previews');
        if (composePreviews) {
          clear(composePreviews);
          composePreviews.hidden = true;
        }
        clearComposeMedia();
        state.trendingFetchedAt = 0;

        // Insere apenas o post recém-publicado. Não recarrega o feed inteiro,
        // para não trazer publicações de outras pessoas sem uma atualização.
        var published = output && output.block;
        if (published && published.mode === 'post') {
          var alreadyListed = state.posts.some(function (post) {
            return post && post.id === published.id;
          });
          state.posts = state.posts.filter(function (post) {
            return post && post.id !== published.id;
          });
          state.posts.unshift(published);
          if (!alreadyListed) state.feedOffset += 1;
          renderPostSurfaces();
        }

        toast(refs.length ? 'Publicação com mídia publicada.' : 'Post publicado.');
      } catch (error) {
        reportError(error.message);
      } finally {
        state.composeMediaBusy = false;
        if (hint) hint.textContent = previousHint || 'Fotos, vídeos e áudios · até 10 arquivos.';
        setBusy(button, false);
      }
    });

    var composeContent = byId('post-content');
    if (composeContent) {
      composeContent.addEventListener('input', function () {
        syncComposeTopics();
        scheduleComposeLinkPreviews();
      });
    }

    var clearTopicButton = byId('clear-topic');
    if (clearTopicButton) clearTopicButton.addEventListener('click', clearTopicFilter);

    var trendingList = byId('trending-list');
    if (trendingList) {
      trendingList.addEventListener('click', function (event) {
        var button = event.target.closest('[data-topic]');
        if (button) openTopic(button.dataset.topic);
      });
    }

    var refreshTrendingButton = byId('refresh-trending');
    if (refreshTrendingButton) {
      refreshTrendingButton.addEventListener('click', function () {
        refreshTrending(true);
      });
    }

    var postMediaInput = byId('post-media');
    if (postMediaInput) {
      postMediaInput.addEventListener('change', function (event) {
        var files = event.target.files ? Array.prototype.slice.call(event.target.files) : [];
        if (files.length) addComposeMedia(files);
        postMediaInput.value = '';
      });
    }

    byId('profile-form').addEventListener('submit', handleProfileSave);

    byId('profile-image').addEventListener('change', function (event) {
      var file = event.target.files && event.target.files[0];
      if (file) handleProfileImageSelection(file);
    });

    byId('remove-profile-image').addEventListener('click', removeProfileImage);

    ['profile-name', 'profile-bio'].forEach(function (id) {
      byId(id).addEventListener('input', function () {
        state.profileDirty = true;
        if (id === 'profile-name') renderProfilePhoto();
      });
    });

    byId('feed-list').addEventListener('click', function (event) {
      runPostAction(event.target.closest('[data-action]'));
    });

    // Clicar no corpo do post abre a página de detalhe. Botões, links,
    // formulários, chips e a área de comentários continuam com suas ações.
    byId('feed-list').addEventListener('click', openPostFromCard);

    byId('feed-list').addEventListener('input', function (event) {
      var input = event.target;
      if (input && input.dataset && input.dataset.draft) {
        state.commentDrafts.set(input.dataset.draft, input.value);
      }
    });

    byId('feed-list').addEventListener('submit', function (event) {
      var form = event.target.closest('.comment-form');
      if (!form) return;
      event.preventDefault();
      handleComment(form, form.dataset.block);
    });

    var detailBox = byId('post-detail');
    if (detailBox) {
      detailBox.addEventListener('click', function (event) {
        runPostAction(event.target.closest('[data-action]'));
      });
      detailBox.addEventListener('input', function (event) {
        var input = event.target;
        if (input && input.dataset && input.dataset.draft) {
          state.commentDrafts.set(input.dataset.draft, input.value);
        }
      });
      detailBox.addEventListener('submit', function (event) {
        var form = event.target.closest('.comment-form');
        if (!form) return;
        event.preventDefault();
        handleComment(form, form.dataset.block);
      });
    }

    var postBack = byId('post-back');
    if (postBack) postBack.addEventListener('click', goBackFromPost);

    byId('profiles-list').addEventListener('click', function (event) {
      var button = event.target.closest('[data-action]');
      if (!button) return;
      var pubkey = button.dataset.pubkey;
      if (!pubkey) return;

      if (button.dataset.action === 'chat') openChat(pubkey);
      if (button.dataset.action === 'follow') handleFollow(button, pubkey);
    });

    function openNotificationFromNode(node) {
      if (!node) return;
      var notification = state.notifications.find(function (candidate) {
        return candidate.id === node.dataset.notification;
      });
      if (notification) {
        openNotification(notification).catch(function (error) {
          reportError(error.message);
        });
      }
    }

    byId('notification-list').addEventListener('click', function (event) {
      var followButton = event.target.closest('[data-action="follow"]');
      if (followButton) {
        event.preventDefault();
        event.stopPropagation();
        var item = followButton.closest('[data-notification]');
        if (item && item.dataset.notification) {
          markNotificationRead(item.dataset.notification).catch(function (error) {
            reportError(error.message);
          });
        }
        handleFollow(followButton, followButton.dataset.pubkey);
        return;
      }
      openNotificationFromNode(event.target.closest('[data-action="open-notification"]'));
    });

    byId('notification-list').addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (event.target.closest('button, a')) return;
      var node = event.target.closest('[data-action="open-notification"]');
      if (!node) return;
      event.preventDefault();
      openNotificationFromNode(node);
    });

    byId('refresh-notifications').addEventListener('click', function () {
      refreshNotifications().catch(function (error) {
        reportError(error.message);
      });
    });

    byId('mark-notifications-read').addEventListener('click', function () {
      markAllNotificationsRead();
    });
    byId('toggle-read-notifications').addEventListener('click', toggleReadNotifications);

    var profilesSearch = byId('profiles-search');
    if (profilesSearch) {
      profilesSearch.addEventListener('input', function (event) {
        state.profileQuery = event.target.value || '';
        scheduleProfileSearch();
      });

      profilesSearch.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') {
          event.preventDefault();
          if (profileSearchTimer) {
            clearTimeout(profileSearchTimer);
            profileSearchTimer = null;
          }
          searchProfilesFromRelay(state.profileQuery.trim()).catch(function (error) {
            reportError(error.message);
          });
        }
        if (event.key === 'Escape') {
          profilesSearch.value = '';
          state.profileQuery = '';
          resetProfileSearch();
          renderProfiles();
        }
      });
    }

    var loadMoreProfiles = byId('load-more-profiles');
    if (loadMoreProfiles) {
      loadMoreProfiles.addEventListener('click', function () {
        searchProfilesFromRelay(state.profileQuery.trim(), { append: true }).catch(function (error) {
          reportError(error.message);
        });
      });
    }

    var loadMorePosts = byId('load-more-posts');
    if (loadMorePosts) {
      loadMorePosts.addEventListener('click', function () {
        loadMoreFeed().catch(function (error) {
          reportError(error.message);
        });
      });
    }

    byId('open-chat-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var value = byId('peer-input').value.trim();
      openChat(value);
    });

    var toggleNewChat = byId('toggle-new-chat');
    if (toggleNewChat) {
      toggleNewChat.addEventListener('click', function () {
        var panel = byId('new-chat-panel');
        setNewChatFormOpen(Boolean(panel && panel.hidden));
      });
    }

    var newChatSearch = byId('new-chat-search');
    if (newChatSearch) {
      newChatSearch.addEventListener('input', function () {
        state.newChatQuery = newChatSearch.value || '';
        renderNewChatContacts();
      });
    }

    var newChatList = byId('new-chat-list');
    if (newChatList) {
      newChatList.addEventListener('click', function (event) {
        var button = event.target.closest('[data-pubkey]');
        if (button) {
          openChat(button.dataset.pubkey).catch(function (error) {
            reportError(error.message);
          });
        }
      });
    }

    var contactSearch = byId('contact-search');
    if (contactSearch) {
      contactSearch.addEventListener('input', function () {
        state.chatQuery = contactSearch.value || '';
        renderContacts();
      });
    }

    var chatBack = byId('chat-back');
    if (chatBack) {
      chatBack.addEventListener('click', function () {
        var layout = byId('direct-layout');
        if (layout) layout.classList.remove('thread-open');
        var firstContact = document.querySelector('#contact-list .contact-button');
        if (firstContact) firstContact.focus();
      });
    }

    byId('contact-list').addEventListener('click', function (event) {
      var button = event.target.closest('[data-pubkey]');
      if (button) openChat(button.dataset.pubkey);
    });

    byId('chat-form').addEventListener('submit', handleSendMessage);

    byId('chat-image').addEventListener('change', function (event) {
      var files = event.target.files ? Array.prototype.slice.call(event.target.files) : [];
      if (files.length) {
        handleChatMediaSelection(files).catch(function (error) {
          reportError(error.message);
        });
      }
    });

    var chatMediaSend = byId('chat-media-send');
    if (chatMediaSend) {
      chatMediaSend.addEventListener('click', function () {
        sendChatMediaQueue();
      });
    }

    var chatMediaClear = byId('chat-media-clear');
    if (chatMediaClear) {
      chatMediaClear.addEventListener('click', function () {
        if (state.chatMediaBusy) return;
        clearChatMedia();
      });
    }

    byId('chat-audio').addEventListener('click', function () {
      startAudioRecording();
    });

    byId('delete-chat').addEventListener('click', deleteConversation);

    var selectMessages = byId('select-messages');
    if (selectMessages) {
      selectMessages.addEventListener('click', function () {
        setSelectionMode(!state.selectionMode);
      });
    }

    var selectionCancel = byId('chat-selection-cancel');
    if (selectionCancel) {
      selectionCancel.addEventListener('click', function () {
        setSelectionMode(false);
      });
    }

    var deleteMe = byId('chat-delete-me');
    if (deleteMe) {
      deleteMe.addEventListener('click', function () {
        deleteSelectedMessages('me').catch(function (error) {
          reportError(error.message);
        });
      });
    }

    var deleteAll = byId('chat-delete-all');
    if (deleteAll) {
      deleteAll.addEventListener('click', function () {
        deleteSelectedMessages('all').catch(function (error) {
          reportError(error.message);
        });
      });
    }

    var chatTtl = byId('chat-ttl');
    if (chatTtl) {
      chatTtl.addEventListener('change', function () {
        var value = Number(chatTtl.value);
        state.chatTtl = CHAT_TTL_PRESETS.indexOf(value) > 0 ? value : 0;
      });
    }

    var chatMessages = byId('chat-messages');
    if (chatMessages) {
      chatMessages.addEventListener(
        'click',
        function (event) {
          if (!state.selectionMode) return;
          var bubble =
            event.target && event.target.closest
              ? event.target.closest('.message[data-message-id]')
              : null;
          if (!bubble) return;
          event.preventDefault();
          event.stopPropagation();
          toggleMessageSelection(bubble.dataset.messageId);
        },
        true
      );

      chatMessages.addEventListener('keydown', function (event) {
        if (!state.selectionMode) return;
        if (event.key !== 'Enter' && event.key !== ' ') return;
        var bubble =
          event.target && event.target.closest
            ? event.target.closest('.message[data-message-id]')
            : null;
        if (!bubble) return;
        event.preventDefault();
        toggleMessageSelection(bubble.dataset.messageId);
      });
    }

    byId('refresh-chat').addEventListener('click', function () {
      if (!state.peer) return;
      state.chat = new Map();
      state.chatPending = new Set();
      loadConversation(state.peer).catch(function (error) {
        reportError(error.message);
      });
    });

    byId('refresh-feed').addEventListener('click', function () {
      refreshAll();
    });

    var refreshProfilesButton = byId('refresh-profiles');
    if (refreshProfilesButton) {
      refreshProfilesButton.addEventListener('click', function () {
        var term = state.profileQuery.trim();
        if (term) {
          searchProfilesFromRelay(term).catch(function (error) {
            reportError(error.message);
          });
          return;
        }

        Promise.all([refreshProfiles(), refreshSocial()])
          .then(refreshSuggestedProfiles)
          .catch(function (error) {
            reportError(error.message);
          });
      });
    }

    byId('copy-private').addEventListener('click', function () {
      copyText(state.identity.privateKey)
        .then(function () {
          toast('Chave privada copiada. Cuidado.');
        })
        .catch(function () {
          toast('Não foi possível copiar.', true);
        });
    });

    byId('export-identity').addEventListener('click', exportIdentityVault);
    byId('logout-identity').addEventListener('click', logoutIdentity);

    window.addEventListener('onpostt:logout', function () {
      window.location.replace(
        '/login.html?next=' + encodeURIComponent('/')
      );
    });

    // Voltar para a aba não atualiza o feed sozinho. A atualização acontece
    // só na carga da página ou pelo botão "Atualizar".
  }

  async function reconnectRelays() {
    if (!state.ready) return;
    setNet('warn', 'conectando');
    try {
      await onpostt.connect(relayConnectOptions());
      await refreshAll();
      setNet(onpostt.isConnected ? 'ok' : 'warn', onpostt.isConnected ? 'online' : 'offline');
      window.dispatchEvent(new CustomEvent('onpostt:relays-reconnected'));
      toast('Relays atualizados.');
    } catch (error) {
      setNet('warn', 'offline');
      reportError(error.message);
    }
  }

  function bindLibraryEvents() {
    onpostt.on('open', function (event) {
      if (RELAY && typeof RELAY.setHostStatus === 'function' && event && event.url) {
        RELAY.setHostStatus(event.url, true);
      }
      setNet('ok', 'online');
    });

    onpostt.on('close', function (event) {
      if (RELAY && typeof RELAY.setHostStatus === 'function' && event && event.url) {
        RELAY.setHostStatus(event.url, false);
      }
      clearPresenceSource(event && event.url);
      clearPresenceBeaconIfNoOldHosts();
      if (MESSAGES_PAGE && state.presenceWatch) {
        syncPresenceBeaconSubscriptions(Array.from(state.presenceWatched));
      }
      if (!onpostt.isConnected) {
        setNet('warn', 'offline');
        // Sem conexão não há como saber quem está online. Esconde os
        // indicadores em vez de exibir um status possivelmente falso.
        clearPresenceState();
      }
    });

    onpostt.on('reconnect', function (event) {
      if (RELAY && typeof RELAY.setHostStatus === 'function' && event && event.url) {
        RELAY.setHostStatus(event.url, false);
      }
      setNet('warn', 'reconectando em ' + Math.round(event.delay / 1000) + 's');
    });

    onpostt.on('hello', function () {
      setNet('ok', 'online');
      // Em relays antigos, o hello não traz `presence`; começa/retoma o
      // beacon assim que sabemos que aquele host precisa do fallback.
      publishPresenceBeacon();
      if (MESSAGES_PAGE && state.presenceWatch) {
        syncPresenceBeaconSubscriptions(Array.from(state.presenceWatched));
      }

      // Exclusões que ficaram pendentes enquanto o relay estava offline são
      // reenviadas assim que a conexão volta, mesmo sem conversa aberta.
      if (state.ready) flushPendingDeletes();

      // Em uma reconexão, a assinatura global pode ter perdido mensagens
      // acima do pequeno lote inicial. Recarrega uma vez a conversa aberta
      // para garantir consistência sem criar assinaturas por contato.
      if (!state.ready || !state.connectedOnce || !state.peer) return;
      var peer = state.peer;
      if (chatReconnectTimer) clearTimeout(chatReconnectTimer);
      chatReconnectTimer = setTimeout(function () {
        chatReconnectTimer = null;
        if (!state.peer || !sameKey(state.peer, peer)) return;
        loadConversation(peer).catch(function (error) {
          reportError(error.message);
        });
      }, 400);
    });

    onpostt.on('error', function (event) {
      var message = event && (event.message || (event.error && event.error.message));
      if (message) reportError(message);
    });

    // A lista de relays mudou (interface): reconecta com os hosts atualizados.
    window.addEventListener('onpostt:relays-changed', function () {
      reconnectRelays();
    });

    window.addEventListener('onpostt:relays-reconnected', function () {
      flushPendingDeletes();
    });
  }

  async function init() {
    if (!window.onpostt) {
      toast('Biblioteca onpostt não carregou.', true);
      return;
    }
    if (!window.onposttAuth) {
      toast('O módulo de sessão não carregou.', true);
      return;
    }

    try {
      state.identity = await window.onposttAuth.ensureSession();
    } catch (error) {
      toast(error.message, true);
    }

    if (!state.identity) {
      var next = window.location.pathname + window.location.search;
      window.location.replace('/login.html?next=' + encodeURIComponent(next));
      return;
    }

    var notice = window.onposttAuth.consumeNotice();
    if (notice) toast(notice);

    var params = new URLSearchParams(window.location.search);

    // Links antigos para /?view=chat passam a abrir a página dedicada.
    if (!MESSAGES_PAGE && params.get('view') === 'chat') {
      var entryPeer = params.get('peer');
      window.location.replace(
        '/messages.html' + (entryPeer ? '?peer=' + encodeURIComponent(entryPeer) : '')
      );
      return;
    }

    loadHiddenChats();
    loadHiddenMessages();
    loadReadTimes();
    loadPendingDeletes();
    updateIdentityUi();
    bindEvents();
    bindLibraryEvents();

    // Esconde o feed/composer antes de qualquer chamada de rede. Sem isso,
    // abrir /?view=profiles (por exemplo, pelo menu de outro perfil) mostra o
    // composer por um instante antes de trocar para a busca.
    if (!MESSAGES_PAGE && !POST_PAGE) {
      var earlyView = params.get('view');
      if (
        ['feed', 'profiles', 'profile-edit', 'settings', 'notifications', 'about'].includes(
          earlyView
        )
      ) {
        switchView(earlyView, { skipRender: true });
      }
    }

    try {
      await onpostt.setReaderKey(state.identity.privateKey);
    } catch (error) {
      reportError('Não foi possível preparar a leitura autenticada: ' + error.message);
    }

    setNet('warn', 'conectando');
    if (RELAY && typeof RELAY.probe === 'function') {
      try {
        await RELAY.probe();
      } catch (error) {
        /* segue com a lista configurada */
      }
    }
    try {
      await onpostt.connect(relayConnectOptions());
    } catch (error) {
      reportError(error.message);
    }

    // A partir daqui, um novo `hello` representa reconexão/novo relay, não a
    // conexão inicial que acabou de acontecer.
    state.connectedOnce = true;
    startPresenceBeacon();

    await refreshAll();
    if (!MESSAGES_PAGE) subscribeLive();
    subscribeInbox();
    if (MESSAGES_PAGE) startPresence();
    state.ready = true;
    flushPendingDeletes();

    if (POST_PAGE) {
      var requestedPost = params.get('post');
      var requestedRepost = params.get('repost');
      await openPostDetailPage(requestedPost || '', requestedRepost || '');
    } else {
      var requestedView = MESSAGES_PAGE ? 'chat' : params.get('view');
      if (
        ['feed', 'profiles', 'profile-edit', 'settings', 'notifications', 'chat', 'about'].includes(
          requestedView
        )
      ) {
        switchView(requestedView);
      }
    }

    // Permite abrir uma conversa direto, por exemplo /messages.html?peer=<pubkey>.
    var requestedPeer = params.get('peer');
    if (!POST_PAGE && requestedPeer && onpostt.isValidPublicKey(requestedPeer)) {
      openChat(requestedPeer).catch(function (error) {
        reportError(error.message);
      });
    }

    var requestedTopic = MESSAGES_PAGE || POST_PAGE ? '' : normalizeTopic(params.get('topic'));
    if (requestedTopic) openTopic(requestedTopic);

    // O username local vira um bloco `profile` inicial se a pubkey ainda não
    // tiver perfil público. Um perfil existente nunca é sobrescrito aqui.
    ensureOwnProfileBlock().catch(function () {
      /* o perfil público inicial é opcional; o formulário continua utilizável */
    });

    document.body.classList.add('app-ready');
    window.dispatchEvent(new CustomEvent('onpostt:app-ready'));
  }

  init();
})();
