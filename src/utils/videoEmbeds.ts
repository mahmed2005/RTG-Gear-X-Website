export type VideoEmbedType = 'drive' | 'youtube' | 'tiktok' | 'tiktok-link' | 'direct' | 'none';

export interface VideoEmbedInfo {
  type: VideoEmbedType;
  embedUrl: string;
  directDownloadUrl?: string;
  rawUrl: string;
  fileId?: string;
}

const isTikTokHost = (hostname: string) =>
  hostname === 'tiktok.com' || hostname.endsWith('.tiktok.com');

const tiktokPlayerUrl = (videoId: string) =>
  'https://www.tiktok.com/player/v1/' + encodeURIComponent(videoId) + '?controls=1&description=0&music_info=0';

export const getEmbeddableVideoUrl = (rawUrl?: string): VideoEmbedInfo => {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { type: 'none', embedUrl: '', rawUrl: '' };
  }

  const value = rawUrl.trim();
  if (value.startsWith('blob:') || value.startsWith('data:video/')) {
    return { type: 'direct', embedUrl: value, rawUrl: value };
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return { type: 'none', embedUrl: '', rawUrl: '' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { type: 'none', embedUrl: '', rawUrl: '' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');

  if (isTikTokHost(hostname)) {
    const idFromPath = parsed.pathname.match(/\/(?:@[^/]+\/)?video\/(\d+)/i)?.[1]
      || parsed.pathname.match(/\/player\/v1\/(\d+)/i)?.[1]
      || parsed.pathname.match(/\/v\/(\d+)/i)?.[1];
    const videoId = idFromPath || parsed.searchParams.get('item_id') || parsed.searchParams.get('share_item_id');
    if (videoId && /^\d+$/.test(videoId)) {
      return { type: 'tiktok', embedUrl: tiktokPlayerUrl(videoId), rawUrl: value };
    }
    // TikTok short links need TikTok's oEmbed endpoint to resolve their post ID.
    return { type: 'tiktok-link', embedUrl: '', rawUrl: value };
  }

  if (hostname === 'drive.google.com' || hostname === 'docs.google.com') {
    const fileId = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/)?.[1]
      || parsed.searchParams.get('id')
      || '';
    if (fileId) {
      return {
        type: 'drive',
        fileId,
        embedUrl: 'https://drive.google.com/file/d/' + encodeURIComponent(fileId) + '/preview',
        directDownloadUrl: 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(fileId),
        rawUrl: value,
      };
    }
    return { type: 'none', embedUrl: '', rawUrl: '' };
  }

  if (hostname === 'youtu.be' || hostname === 'youtube.com' || hostname.endsWith('.youtube.com') || hostname === 'youtube-nocookie.com') {
    const videoId = (hostname === 'youtu.be' ? parsed.pathname.split('/').filter(Boolean)[0] : '')
      || parsed.pathname.match(/\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]+)/)?.[1]
      || parsed.searchParams.get('v')
      || '';
    if (videoId) {
      return {
        type: 'youtube',
        embedUrl: 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(videoId) + '?autoplay=1&rel=0&playsinline=1',
        rawUrl: value,
      };
    }
    return { type: 'none', embedUrl: '', rawUrl: '' };
  }

  return { type: 'direct', embedUrl: value, rawUrl: value };
};

export const resolveEmbeddableVideoUrl = async (rawUrl?: string): Promise<VideoEmbedInfo> => {
  const parsed = getEmbeddableVideoUrl(rawUrl);
  if (parsed.type !== 'tiktok-link') return parsed;

  try {
    const oEmbedUrl = 'https://www.tiktok.com/oembed?url=' + encodeURIComponent(parsed.rawUrl);
    const response = await fetch(oEmbedUrl, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error('TikTok oEmbed request failed');
    const payload = await response.json() as { html?: string };
    const iframeSrc = String(payload.html || '').match(/<iframe\b[^>]*\bsrc=["']([^"']+)["']/i)?.[1]
      ?.replace(/&amp;/g, '&');
    if (!iframeSrc) throw new Error('TikTok player URL is missing');

    const resolved = getEmbeddableVideoUrl(iframeSrc);
    if (resolved.type !== 'tiktok') throw new Error('TikTok player URL is invalid');
    return { ...resolved, rawUrl: parsed.rawUrl };
  } catch {
    return { type: 'none', embedUrl: '', rawUrl: parsed.rawUrl };
  }
};
