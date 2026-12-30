export interface DeviceSummary { type: string; os: string; browser: string; model: string | null }
/** Passive user-agent parsing only. No high-entropy client hints, device probing or network. */
export function detectDevice(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent): DeviceSummary {
  const android = /Android/i.test(ua), ios = /iPhone|iPad|iPod/i.test(ua);
  const type = /iPad|Tablet/i.test(ua) || (android && !/Mobile/i.test(ua)) ? 'Планшет'
    : /iPhone|iPod|Mobile/i.test(ua) ? 'Телефон' : ua ? 'Компьютер' : 'Неизвестно';
  const os = android ? 'Android' : ios ? 'iOS / iPadOS' : /Windows/i.test(ua) ? 'Windows'
    : /CrOS/i.test(ua) ? 'ChromeOS' : /Macintosh|Mac OS X/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : 'Неизвестно';
  const browser = /SamsungBrowser\//i.test(ua) ? 'Samsung Internet' : /(?:Edg|EdgA|EdgiOS)\//i.test(ua) ? 'Microsoft Edge'
    : /YaBrowser\//i.test(ua) ? 'Яндекс Браузер' : /OPR\/|Opera/i.test(ua) ? 'Opera'
    : /Firefox\/|FxiOS\//i.test(ua) ? 'Firefox' : /Chrome\/|CriOS\//i.test(ua) ? 'Chrome / Chromium'
    : /Safari\//i.test(ua) ? 'Safari' : 'Неизвестно';
  // Android's reduced UA often reports only "K": never guess a device model.
  const explicit = android ? ua.match(/(?:^|;\s*)((?:SM-[A-Z0-9-]{3,18}|Pixel [A-Z0-9][A-Z0-9 +.-]{0,20}?))(?=\s+Build\/|[;)])/i)?.[1]?.trim() : undefined;
  return {type,os,browser,model:explicit || null};
}
