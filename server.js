'use strict';

/*
 * Servidor estático do cliente onpostt.
 *
 * O relay/protocolo roda em http://localhost:3000; este processo serve apenas
 * os arquivos deste diretório (HTML, CSS, JS) na porta 3003.
 *
 * Uso:
 *   node server.js           -> http://localhost:3003
 *   node server.js 8080      -> http://localhost:8080
 */

const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PORT = Number(process.argv[2] || process.env.PORT || 3003);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

// Arquivos e diretórios que nunca podem ser servidos como estáticos. A checagem
// é feita sobre o caminho já resolvido (relativo a ROOT), e não sobre a URL
// crua, para que variantes como /./server.js, /x/../server.js e /relay/... não
// escapem da lista.
const BLOCKED_STATIC_FILES = new Set([
  'server.js',
  'package.json',
  'package-lock.json',
  '.env',
]);

const BLOCKED_STATIC_DIRS = new Set([
  'relay',
  'node_modules',
  'logs',
  'data',
  'database',
  'coverage',
]);

// Pastas privadas criadas por ferramentas (ex.: .git, .vscode, .cache).
function isPrivateStaticSegment(segment) {
  return segment.startsWith('.') && segment !== '.' && segment !== '..';
}

// Nomes de dispositivo do Windows que, se abertos, apontam para o dispositivo
// em vez de um arquivo.
const WINDOWS_RESERVED_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

/**
 * Recebe o caminho absoluto já normalizado. Retorna true para qualquer arquivo
 * fora da raiz do cliente, dotfiles/dotdirs, fontes do servidor e diretórios
 * internos do projeto (relay, dependências, banco, logs).
 *
 * Também rejeita formas que o NTFS resolve para outro arquivo: segmentos com
 * ":" (fluxos alternativos, ex. `server.js::$DATA`), ponto/espaço no final
 * (`server.js.`) e nomes reservados de dispositivo.
 */
function isBlockedStaticPath(filePath) {
  const relative = path.relative(ROOT, filePath);
  if (!relative || path.isAbsolute(relative) || relative === '..') return true;
  if (relative.startsWith('..' + path.sep)) return true;

  const segments = relative.split(path.sep).filter(Boolean);
  if (segments.length === 0) return true;

  for (const segment of segments) {
    if (segment.includes(':')) return true;
    if (/[. ]$/.test(segment)) return true;
    if (isPrivateStaticSegment(segment)) return true;
    if (WINDOWS_RESERVED_RE.test(segment)) return true;
  }

  const first = segments[0].toLowerCase();
  if (BLOCKED_STATIC_DIRS.has(first)) return true;

  const file = segments[segments.length - 1].toLowerCase();
  return BLOCKED_STATIC_FILES.has(file);
}

function send(res, status, body, headers) {
  res.writeHead(status, Object.assign({}, SECURITY_HEADERS, {
    'Cache-Control': 'no-store',
  }, headers || {}));
  res.end(body);
}

function resolvePath(pathname) {
  // O pathname já chega decodificado pelo handler. Decodificar de novo abriria
  // espaço para URIError em entradas como "%25E0%25A4%25A" e para bypass de
  // caracteres especiais. NUL também não pode chegar ao fs.
  if (typeof pathname !== 'string' || pathname.indexOf('\0') !== -1) return null;

  const target = path.normalize(path.join(ROOT, pathname));

  // Impede acesso fora da pasta do cliente, inclusive em outra unidade.
  const relative = path.relative(ROOT, target);
  if (
    relative === '..' ||
    relative.startsWith('..' + path.sep) ||
    path.isAbsolute(relative)
  ) {
    return null;
  }
  return target;
}

/* ------------------------------------------------------------------------- */
/* Prévia de links (Open Graph / Twitter Card)                                */
/* ------------------------------------------------------------------------- */

const PREVIEW_MAX_BYTES = 512 * 1024;
const PREVIEW_TIMEOUT_MS = 6500;
const PREVIEW_MAX_REDIRECTS = 3;
const PREVIEW_CACHE_TTL_MS = 10 * 60 * 1000;
const PREVIEW_CACHE_MAX_ENTRIES = 200;

const previewCache = new Map();

// Limite por cliente para evitar que /api/link-preview vire um proxy aberto.
const PREVIEW_RATE_WINDOW_MS = 60 * 1000;
const PREVIEW_RATE_MAX = 60;
const PREVIEW_RATE_MAX_CLIENTS = 5000;
// Teto de buscas simultâneas: o cache deduplica a mesma URL, mas URLs
// diferentes poderiam abrir conexões externas sem limite.
const PREVIEW_MAX_INFLIGHT = 8;

const previewRate = new Map();
let previewInflight = 0;

function previewClientKey(req) {
  const address = (req.socket && req.socket.remoteAddress) || 'desconhecido';
  return address;
}

function allowPreview(req) {
  const now = Date.now();
  const key = previewClientKey(req);
  let entry = previewRate.get(key);
  if (!entry || entry.reset <= now) {
    entry = { count: 0, reset: now + PREVIEW_RATE_WINDOW_MS };
  }

  entry.count += 1;

  // Reinserir mantém a ordem de uso para a limpeza abaixo.
  previewRate.delete(key);
  previewRate.set(key, entry);

  while (previewRate.size > PREVIEW_RATE_MAX_CLIENTS) {
    const oldest = previewRate.keys().next().value;
    if (oldest === undefined) break;
    previewRate.delete(oldest);
  }

  return entry.count <= PREVIEW_RATE_MAX;
}

function cachePreview(key, entry) {
  // Reinserir move a chave para o fim da ordem de inserção.
  previewCache.delete(key);
  previewCache.set(key, entry);

  while (previewCache.size > PREVIEW_CACHE_MAX_ENTRIES) {
    const oldest = previewCache.keys().next().value;
    if (oldest === undefined) break;
    previewCache.delete(oldest);
  }
}

function safeDecodeURIComponent(value) {
  try {
    return decodeURIComponent(String(value || ''));
  } catch (error) {
    return String(value || '');
  }
}

function sendJson(res, status, data, headers) {
  send(
    res,
    status,
    JSON.stringify(data),
    Object.assign(
      {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
      headers || {}
    )
  );
}

function decodeHtmlEntities(value) {
  return String(value || '').replace(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,
    (match, entity) => {
      const key = entity.toLowerCase();
      if (key === 'amp') return '&';
      if (key === 'lt') return '<';
      if (key === 'gt') return '>';
      if (key === 'quot') return '"';
      if (key === 'apos') return "'";
      if (key === 'nbsp') return ' ';
      if (key.charAt(0) === '#') {
        const code =
          key.charAt(1) === 'x'
            ? Number.parseInt(key.slice(2), 16)
            : Number.parseInt(key.slice(1), 10);
        if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
          try {
            return String.fromCodePoint(code);
          } catch (error) {
            return '';
          }
        }
      }
      return '';
    }
  );
}

function cleanPreviewText(value, maxLength) {
  return decodeHtmlEntities(String(value || '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function tagAttribute(tag, name) {
  const pattern = new RegExp(
    name + '\\s*=\\s*(?:"([^"]*)"|' + "'([^']*)'" + '|([^\\s>]+))',
    'i'
  );
  const match = pattern.exec(tag);
  if (!match) return '';
  return decodeHtmlEntities(match[1] || match[2] || match[3] || '').trim();
}

function isPrivateAddress(address) {
  const value = String(address || '').toLowerCase();
  if (!value) return true;

  if (net.isIPv4(value)) {
    const parts = value.split('.').map(Number);
    return (
      parts[0] === 0 ||
      parts[0] === 10 ||
      parts[0] === 127 ||
      (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 0 && parts[2] === 0) ||
      (parts[0] === 192 && parts[1] === 0 && parts[2] === 2) ||
      (parts[0] === 192 && parts[1] === 168) ||
      (parts[0] === 198 && parts[1] === 18) ||
      (parts[0] === 198 && parts[1] === 19) ||
      (parts[0] === 198 && parts[1] === 51 && parts[2] === 100) ||
      (parts[0] === 203 && parts[1] === 0 && parts[2] === 113) ||
      parts[0] >= 224
    );
  }

  if (net.isIPv6(value)) {
    // Apenas 2000::/3 é unicast global. Isso cobre link-local, ULA, multicast,
    // loopback, unspecified e também IPv4 mapeado (::ffff:7f00:1 etc.).
    const first = Number.parseInt(value.split(':')[0] || '0', 16);
    if (!(first >= 0x2000 && first <= 0x3fff)) return true;
    // Documentação (TEST-NET equivalente em IPv6).
    if (value === '2001:db8::' || value.startsWith('2001:db8:')) return true;
    return false;
  }

  return true;
}

async function assertPublicHost(hostname) {
  const host = String(hostname || '')
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^\[|\]$/g, '');
  if (!host) throw new Error('A URL não possui um host válido.');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw new Error('Hosts locais não são permitidos.');
  }

  const literalFamily = net.isIP(host);
  if (literalFamily) {
    if (isPrivateAddress(host)) throw new Error('Endereços privados não são permitidos.');
    return {
      addresses: [{ address: host, family: literalFamily }],
      address: host,
      family: literalFamily,
    };
  }

  const resolved = await dns.promises.lookup(host, { all: true, verbatim: true });
  if (!resolved.length) throw new Error('Host não encontrado.');

  const addresses = resolved.map((entry) => ({
    address: entry.address,
    family: entry.family || net.isIP(entry.address),
  }));

  addresses.forEach((entry) => {
    if (isPrivateAddress(entry.address)) {
      throw new Error('Endereços privados não são permitidos.');
    }
  });

  const first = addresses[0];
  return {
    addresses,
    address: first.address,
    family: first.family || net.isIP(first.address),
  };
}

function normalizePreviewUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  let parsed;
  try {
    parsed = new URL(raw.trim());
  } catch (error) {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  parsed.hash = '';
  return parsed;
}

function parseLinkPreview(html, finalUrl) {
  const head = html.slice(0, PREVIEW_MAX_BYTES);
  const metaTags = head.match(/<meta\b[^>]*>/gi) || [];
  const meta = Object.create(null);

  metaTags.forEach((tag) => {
    const key = (
      tagAttribute(tag, 'property') ||
      tagAttribute(tag, 'name') ||
      tagAttribute(tag, 'itemprop') ||
      ''
    ).toLowerCase();
    if (!key || meta[key] !== undefined) return;
    const content = tagAttribute(tag, 'content');
    if (content) meta[key] = content;
  });

  const titleTag = head.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title =
    cleanPreviewText(meta['og:title'] || meta['twitter:title'], 220) ||
    (titleTag ? cleanPreviewText(titleTag[1], 220) : '');

  const description =
    cleanPreviewText(meta['og:description'] || meta['twitter:description'], 420) ||
    cleanPreviewText(meta.description, 420);

  const imageCandidate =
    meta['og:image:secure_url'] ||
    meta['og:image:url'] ||
    meta['og:image'] ||
    meta['twitter:image'] ||
    meta['twitter:image:src'] ||
    '';

  let image = '';
  if (imageCandidate) {
    try {
      const resolved = new URL(imageCandidate, finalUrl);
      if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
        image = resolved.href;
      }
    } catch (error) {
      /* imagem inválida: segue sem thumbnail */
    }
  }

  const site =
    cleanPreviewText(meta['og:site_name'] || meta['application-name'], 90) ||
    new URL(finalUrl).hostname.replace(/^www\./i, '');

  return {
    url: finalUrl,
    finalUrl,
    title,
    description,
    image,
    site,
  };
}

function pinnedLookup(pinned) {
  const entries = (pinned.addresses || [])
    .map((entry) => ({
      address: entry.address,
      family: entry.family === 6 ? 6 : 4,
    }))
    .filter((entry) => entry.address);
  const fallback = entries[0] || {
    address: pinned.address,
    family: pinned.family === 6 ? 6 : 4,
  };

  return function lookup(hostname, options, callback) {
    let opts = options;
    let done = callback;
    if (typeof opts === 'function') {
      done = opts;
      opts = {};
    }

    if (opts && opts.all) {
      done(null, entries.length ? entries : [fallback]);
      return;
    }
    done(null, fallback.address, fallback.family);
  };
}

function fetchLinkPreview(targetUrl, redirectsLeft) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error, data) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(data);
    };

    assertPublicHost(targetUrl.hostname)
      .then((pinned) => {
        const client = targetUrl.protocol === 'https:' ? https : http;
        let request;

        try {
          request = client.get(
            targetUrl,
            {
              headers: {
                'User-Agent': 'onpostt-link-preview/1.0',
                Accept:
                  'text/html,application/xhtml+xml,image/*;q=0.8,*/*;q=0.5',
                'Accept-Encoding': 'identity',
              },
              // Fixa o IP já validado para impedir DNS rebinding entre a
              // checagem e a conexão real.
              lookup: pinnedLookup(pinned),
              timeout: PREVIEW_TIMEOUT_MS,
            },
            (response) => {
              const status = response.statusCode || 0;
              const location = response.headers.location;

              if ([301, 302, 303, 307, 308].includes(status) && location) {
                response.resume();
                if (redirectsLeft <= 0) {
                  finish(new Error('Muitos redirecionamentos.'));
                  return;
                }
                let next;
                try {
                  next = normalizePreviewUrl(new URL(location, targetUrl).href);
                } catch (error) {
                  next = null;
                }
                if (!next) {
                  finish(new Error('Redirecionamento inválido.'));
                  return;
                }
                fetchLinkPreview(next, redirectsLeft - 1).then(
                  (data) => finish(null, data),
                  finish
                );
                return;
              }

              if (status < 200 || status >= 300) {
                response.resume();
                finish(new Error('O site respondeu com status ' + status + '.'));
                return;
              }

              const contentType = String(
                response.headers['content-type'] || ''
              ).toLowerCase();

              if (contentType.startsWith('image/')) {
                response.resume();
                const parsed = new URL(targetUrl.href);
                const fileName = safeDecodeURIComponent(
                  parsed.pathname.split('/').pop() || 'Imagem'
                );
                finish(null, {
                  url: targetUrl.href,
                  finalUrl: targetUrl.href,
                  title: fileName.slice(0, 160),
                  description: '',
                  image: targetUrl.href,
                  site: parsed.hostname.replace(/^www\./i, ''),
                });
                return;
              }

              if (
                !contentType.includes('text/html') &&
                !contentType.includes('application/xhtml+xml')
              ) {
                response.resume();
                finish(new Error('O link não é uma página HTML.'));
                return;
              }

              const chunks = [];
              let size = 0;

              const finishHtml = () => {
                if (settled) return;
                try {
                  const html = Buffer.concat(chunks).toString('utf8');
                  finish(null, parseLinkPreview(html, targetUrl.href));
                } catch (error) {
                  finish(error);
                }
              };

              response.on('data', (chunk) => {
                if (settled) return;
                const previousSize = size;
                size += chunk.length;
                if (size >= PREVIEW_MAX_BYTES) {
                  const remaining = Math.max(
                    0,
                    PREVIEW_MAX_BYTES - previousSize
                  );
                  if (remaining) chunks.push(chunk.subarray(0, remaining));
                  response.destroy();
                  finishHtml();
                  return;
                }
                chunks.push(chunk);
                if (
                  Buffer.concat(chunks)
                    .toString('utf8')
                    .toLowerCase()
                    .includes('</head>')
                ) {
                  response.destroy();
                  finishHtml();
                }
              });

              response.on('end', finishHtml);
              response.on('error', (error) => finish(error));
            }
          );
        } catch (error) {
          finish(error);
          return;
        }

        request.on('timeout', () => {
          request.destroy(new Error('Tempo esgotado ao abrir o link.'));
        });
        request.on('error', (error) => finish(error));
      })
      .catch(finish);
  });
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, 'Método não permitido', { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' });
    return;
  }

  let pathname;
  try {
    const requested = new URL(req.url, 'http://localhost');
    pathname = decodeURIComponent(requested.pathname || '/');
  } catch (error) {
    send(res, 400, 'URL inválida', { 'Content-Type': 'text/plain; charset=utf-8' });
    return;
  }

  if (pathname === '/') pathname = '/index.html';

  if (pathname === '/api/link-preview') {
    if (!allowPreview(req)) {
      sendJson(
        res,
        429,
        { error: 'Muitas prévias solicitadas. Tente novamente em instantes.' },
        { 'Retry-After': String(Math.ceil(PREVIEW_RATE_WINDOW_MS / 1000)) }
      );
      return;
    }
    let requestedUrl = '';
    try {
      requestedUrl = new URL(req.url, 'http://localhost').searchParams.get('url') || '';
    } catch (error) {
      requestedUrl = '';
    }

    const target = normalizePreviewUrl(requestedUrl);
    if (!target) {
      sendJson(res, 400, { error: 'URL inválida. Use http:// ou https://.' });
      return;
    }

    const key = target.href;
    const now = Date.now();
    const cached = previewCache.get(key);

    if (cached && cached.expires > now) {
      if (cached.promise) {
        cached.promise
          .then((data) => sendJson(res, 200, data, { 'Cache-Control': 'public, max-age=600' }))
          .catch((error) =>
            sendJson(res, 502, { error: error.message || 'Falha ao carregar a prévia.' })
          );
      } else {
        sendJson(res, 200, cached.data, { 'Cache-Control': 'public, max-age=600' });
      }
      return;
    }

    if (cached) previewCache.delete(key);

    if (previewInflight >= PREVIEW_MAX_INFLIGHT) {
      sendJson(res, 503, { error: 'Serviço de prévias ocupado. Tente novamente.' }, { 'Retry-After': '5' });
      return;
    }

    previewInflight += 1;
    const promise = fetchLinkPreview(target, PREVIEW_MAX_REDIRECTS);
    promise
      .catch(() => {})
      .finally(() => {
        previewInflight = Math.max(0, previewInflight - 1);
      });
    cachePreview(key, { expires: now + PREVIEW_CACHE_TTL_MS, promise });

    promise
      .then((data) => {
        cachePreview(key, {
          expires: Date.now() + PREVIEW_CACHE_TTL_MS,
          data,
        });
      })
      .catch(() => previewCache.delete(key));

    promise
      .then((data) => sendJson(res, 200, data, { 'Cache-Control': 'public, max-age=600' }))
      .catch((error) =>
        sendJson(res, 502, { error: error.message || 'Falha ao carregar a prévia.' })
      );
    return;
  }

  const filePath = resolvePath(pathname);
  if (!filePath) {
    send(res, 403, 'Acesso negado', { 'Content-Type': 'text/plain; charset=utf-8' });
    return;
  }

  if (isBlockedStaticPath(filePath)) {
    send(res, 404, 'Arquivo não encontrado', { 'Content-Type': 'text/plain; charset=utf-8' });
    return;
  }

  try {
    fs.stat(filePath, (statError, stats) => {
      if (statError || !stats.isFile()) {
        send(res, 404, 'Arquivo não encontrado', { 'Content-Type': 'text/plain; charset=utf-8' });
        return;
      }

      const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, Object.assign({}, SECURITY_HEADERS, {
        'Content-Type': type,
        'Content-Length': stats.size,
        'Cache-Control': 'no-store',
      }));

      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      try {
        fs.createReadStream(filePath)
          .on('error', () => res.destroy())
          .pipe(res);
      } catch (error) {
        res.destroy();
      }
    });
  } catch (error) {
    send(res, 400, 'Caminho inválido', { 'Content-Type': 'text/plain; charset=utf-8' });
  }
});

server.listen(PORT, () => {
  console.log('onpostt cliente em http://localhost:' + PORT);
  console.log('relays configurados em js/relay.js (padrão: onrender + localhost:3000)');
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error('A porta ' + PORT + ' já está em uso.');
  } else {
    console.error('Falha no servidor:', error.message);
  }
  process.exit(1);
});
