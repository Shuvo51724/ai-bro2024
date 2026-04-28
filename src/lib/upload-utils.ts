import { supabase } from '@/integrations/supabase/client';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

export interface UploadProgress {
  loaded: number;
  total: number;
  /** 0-100 */
  percent: number;
}

export interface UploadResult {
  path: string;
  publicUrl: string;
}

/**
 * Upload a file to a Supabase Storage bucket using XHR so we can report progress.
 * Falls back to Supabase JS on environments without XHR support.
 */
export const uploadWithProgress = (
  bucket: string,
  path: string,
  file: File | Blob,
  onProgress?: (p: UploadProgress) => void
): Promise<UploadResult> => {
  return new Promise(async (resolve, reject) => {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token || SUPABASE_PUBLISHABLE_KEY;

      const url = `${SUPABASE_URL}/storage/v1/object/${bucket}/${path}`;
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
      xhr.setRequestHeader('apikey', SUPABASE_PUBLISHABLE_KEY);
      xhr.setRequestHeader('x-upsert', 'true');
      // Strip codec parameters (e.g. "audio/webm;codecs=opus" -> "audio/webm")
      // because Supabase Storage's allowed_mime_types check does exact-string
      // matching on the Content-Type header.
      const rawType = (file as File).type;
      if (rawType) {
        const cleanType = rawType.split(';')[0].trim();
        xhr.setRequestHeader('Content-Type', cleanType);
      }

      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable || !onProgress) return;
        onProgress({
          loaded: event.loaded,
          total: event.total,
          percent: Math.round((event.loaded / event.total) * 100),
        });
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          const { data } = supabase.storage.from(bucket).getPublicUrl(path);
          resolve({ path, publicUrl: data.publicUrl });
        } else {
          let msg = `Upload failed (${xhr.status})`;
          try {
            const body = JSON.parse(xhr.responseText);
            if (body?.message) msg = body.message;
          } catch {
            /* ignore */
          }
          reject(new Error(msg));
        }
      };

      xhr.onerror = () => reject(new Error('Network error during upload'));
      xhr.send(file);
    } catch (err) {
      reject(err as Error);
    }
  });
};