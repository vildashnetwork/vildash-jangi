import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';

const MAX_HTML_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;
const REQUEST_TIMEOUT_MS = 5000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_SIZE = 500;
const previewCache = new Map();
const pendingPreviews = new Map();

export class LinkPreviewError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LinkPreviewError';
    this.statusCode = 422;
  }
}

function isPublicIpv4(address) {
  if (isIP(address) !== 4) return false;
  const [first, second, third] = address.split('.').map(Number);
  return !(
    first === 0 || first === 10 || first === 127 || first >= 224
    || (first === 100 && second >= 64 && second <= 127)
    || (first === 169 && second === 254)
    || (first === 172 && second >= 16 && second <= 31)
    || (first === 192 && (
      second === 0 || second === 168 || (second === 88 && third === 99)
    ))
    || (first === 198 && (
      second === 18 || second === 19 || (second === 51 && third === 100)
    ))
    || (first === 203 && second === 0 && third === 113)
  );
}

function parseWebUrl(value, base) {
  let url;
  try { url = base ? new URL(value, base) : new URL(value); }
  catch { throw new LinkPreviewError('The link is not a valid web address.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new LinkPreviewError('Only public HTTP and HTTPS links can have previews.');
  }
  const standardPort = url.protocol === 'https:' ? '443' : '80';
  if (url.port && url.port !== standardPort) {
    throw new LinkPreviewError('Link previews are only available on standard web ports.');
  }
  return url;
}

async function resolvePublicIpv4(url) {
  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (isIP(hostname) === 4) {
    if (!isPublicIpv4(hostname)) throw new LinkPreviewError('Private and reserved network links cannot be previewed.');
    return hostname;
  }
  if (isIP(hostname) !== 0) throw new LinkPreviewError('Only public IPv4 web hosts can be previewed.');
  let addresses;
  try { addresses = await lookup(hostname, { family: 4, all: true, verbatim: true }); }
  catch { throw new LinkPreviewError('The link host does not resolve to a public IPv4 address.'); }
  if (!addresses.length || addresses.some(({ address }) => !isPublicIpv4(address))) {
    throw new LinkPreviewError('Private and reserved network links cannot be previewed.');
  }
  return addresses[0].address;
}

function requestHtml(url, address) {
  return new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)({
      hostname: url.hostname,
      port: url.port || undefined,
      path: `${url.pathname}${url.search}`,
      method: 'GET',
      headers: { Accept: 'text/html', 'User-Agent': 'VildashJangiLinkPreview/1.0' },
      ...(url.protocol === 'https:' && isIP(url.hostname) === 0 ? { servername: url.hostname } : {}),
      lookup: (_hostname, options, callback) => {
        if (options?.all) callback(null, [{ address, family: 4 }]);
        else callback(null, address, 4);
      },
    }, (response) => {
      const location = response.headers.location;
      if (response.statusCode >= 300 && response.statusCode < 400 && location) {
        response.resume();
        resolve({ redirect: location });
        return;
      }
      if (response.statusCode < 200 || response.statusCode >= 300
        || !String(response.headers['content-type'] || '').toLowerCase().includes('text/html')) {
        response.resume();
        resolve({ html: '' });
        return;
      }
      const chunks = [];
      let totalBytes = 0;
      response.on('data', (chunk) => {
        totalBytes += chunk.length;
        if (totalBytes > MAX_HTML_BYTES) {
          request.destroy(new LinkPreviewError('The linked page is too large to preview.'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => resolve({ html: Buffer.concat(chunks).toString('utf8') }));
      response.on('error', reject);
    });
    request.setTimeout(REQUEST_TIMEOUT_MS, () => request.destroy(new Error('Link preview request timed out.')));
    request.on('error', reject);
    request.end();
  });
}

async function fetchHtml(rawUrl) {
  let url = parseWebUrl(rawUrl);
  for (let redirects = 0; ; redirects += 1) {
    const address = await resolvePublicIpv4(url);
    const result = await requestHtml(url, address);
    if (!result.redirect) return { url, html: result.html };
    if (redirects >= MAX_REDIRECTS) throw new LinkPreviewError('The link redirects too many times.');
    url = parseWebUrl(result.redirect, url);
  }
}

function decodeHtml(value) {
  const named = { amp: '&', apos: "'", gt: '>', lt: '<', nbsp: ' ', quot: '"' };
  return value
    .replace(/&([a-z]+);/gi, (entity, name) => named[name.toLowerCase()] || entity)
    .replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (entity, hex, decimal) => {
      const point = Number.parseInt(hex || decimal, hex ? 16 : 10);
      return Number.isInteger(point) && point >= 0 && point <= 0x10ffff
        ? String.fromCodePoint(point) : entity;
    });
}

function cleanText(value, maxLength) {
  return decodeHtml(String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, maxLength);
}

function metadataValue(html, keys) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const attributes = {};
    for (const match of tag.matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      attributes[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? '';
    }
    const key = (attributes.property || attributes.name || attributes.itemprop || '').toLowerCase();
    if (keys.includes(key) && attributes.content) return attributes.content;
  }
  return '';
}

export function parseLinkMetadata(html, url) {
  const titleTag = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '';
  const title = cleanText(metadataValue(html, ['og:title', 'twitter:title']) || titleTag, 180);
  const description = cleanText(metadataValue(html, ['og:description', 'twitter:description', 'description']), 320);
  const siteName = cleanText(metadataValue(html, ['og:site_name']), 100) || url.hostname;
  const imageValue = metadataValue(html, ['og:image', 'og:image:url', 'twitter:image']);
  let image = null;
  if (imageValue) {
    try { image = parseWebUrl(imageValue, url).href; } catch { image = null; }
  }
  if (!title && !description && !image) return null;
  return { url: url.href, title, description, image, siteName };
}

async function fetchPreview(rawUrl) {
  const { url, html } = await fetchHtml(rawUrl);
  const preview = parseLinkMetadata(html, url);
  if (!preview?.image) return preview;
  try { await resolvePublicIpv4(parseWebUrl(preview.image)); }
  catch { preview.image = null; }
  return preview;
}

export async function getLinkPreview(rawUrl) {
  const url = parseWebUrl(rawUrl);
  const key = url.href;
  const cached = previewCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.preview;
  if (pendingPreviews.has(key)) return pendingPreviews.get(key);
  const pending = fetchPreview(key);
  pendingPreviews.set(key, pending);
  try {
    const preview = await pending;
    if (previewCache.size >= MAX_CACHE_SIZE) previewCache.delete(previewCache.keys().next().value);
    previewCache.set(key, { preview, expiresAt: Date.now() + CACHE_TTL_MS });
    return preview;
  } finally {
    pendingPreviews.delete(key);
  }
}
