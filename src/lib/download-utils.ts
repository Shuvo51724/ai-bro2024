/**
 * Download a (possibly cross-origin) file by fetching it as a blob and
 * triggering a synthetic anchor click. Required because browsers ignore
 * the `download` attribute on cross-origin URLs (e.g. Supabase Storage).
 *
 * Falls back to opening the URL in a new tab if fetching fails (CORS, offline).
 */
export const downloadFile = async (url: string, filename?: string) => {
  // Create the anchor synchronously inside the user gesture so the gesture
  // context is preserved even after the awaited fetch.
  const a = document.createElement('a');
  a.style.display = 'none';
  a.rel = 'noopener noreferrer';
  a.target = '_blank';
  document.body.appendChild(a);

  try {
    const response = await fetch(url, { credentials: 'omit' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    a.href = blobUrl;
    if (filename) a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  } catch {
    // Fallback — at least let the user reach the file
    a.href = url;
    if (filename) a.download = filename;
    a.click();
  } finally {
    setTimeout(() => {
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 1000);
  }
};