/** Lightweight UA parser — no extra deps. Returns browser, OS, and device type. */
export interface DeviceInfo {
  browser: string;
  browser_version: string;
  os: string;
  device_type: 'mobile' | 'tablet' | 'desktop';
  user_agent: string;
}

export function getDeviceInfo(): DeviceInfo {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  let browser = 'Unknown', version = '';
  const matchers: Array<[string, RegExp]> = [
    ['Edge', /Edg\/([\d.]+)/],
    ['Opera', /OPR\/([\d.]+)/],
    ['Chrome', /Chrome\/([\d.]+)/],
    ['Safari', /Version\/([\d.]+).*Safari/],
    ['Firefox', /Firefox\/([\d.]+)/],
  ];
  for (const [name, re] of matchers) {
    const m = ua.match(re);
    if (m) { browser = name; version = m[1]; break; }
  }

  let os = 'Unknown';
  if (/Windows NT/.test(ua)) os = 'Windows';
  else if (/Mac OS X/.test(ua)) os = 'macOS';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
  else if (/Linux/.test(ua)) os = 'Linux';

  let device_type: DeviceInfo['device_type'] = 'desktop';
  if (/iPad|Tablet/i.test(ua)) device_type = 'tablet';
  else if (/Mobi|Android/i.test(ua)) device_type = 'mobile';

  return { browser, browser_version: version, os, device_type, user_agent: ua };
}
