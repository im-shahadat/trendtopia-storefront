export const previewOrigin = 'https://trendtopia.shahadatsarker.com/wp-content/uploads/trendtopia-mobile/';
export const validFile = file => typeof file === 'string' && /^[1-9]\d{0,15}-[a-f0-9]{16}-400w-q80\.webp$/.test(file);

export function previewPath(url) {
  if (!url?.startsWith(previewOrigin)) return null;
  const file = url.slice(previewOrigin.length);
  return validFile(file) ? '/api/mobile-preview?file=' + file : null;
}
