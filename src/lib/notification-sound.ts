// Shared notification chime with autoplay-policy unlock.
let audio: HTMLAudioElement | null = null;
let unlocked = false;

const get = () => {
  if (!audio && typeof Audio !== 'undefined') {
    audio = new Audio('/sounds/notify.ogg');
    audio.volume = 0.4;
    audio.preload = 'auto';
  }
  return audio;
};

/** Call once on first user gesture to satisfy browser autoplay policy. */
export const unlockNotifySound = () => {
  if (unlocked) return;
  const a = get();
  if (!a) return;
  const prev = a.volume;
  a.volume = 0;
  a.play().then(() => {
    a.pause();
    a.currentTime = 0;
    a.volume = prev;
    unlocked = true;
  }).catch(() => {
    a.volume = prev;
  });
};

/** Play the notification chime (no-op if blocked). */
export const playNotifySound = () => {
  const a = get();
  if (!a) return;
  try {
    a.currentTime = 0;
    void a.play();
  } catch { /* ignored */ }
};
