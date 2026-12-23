import { validateOpenURL, validatePhoneCall, validateComposeEmail, composeEmailURI, validateKeepScreenOn } from './system-validation.mjs';
import { validateVibrateShort, validateScreenBrightness, validateFeedbackNoArgs, validateNotificationFeedback } from './haptic-validation.mjs';
const fail = (code, message) => { const error = new Error(message); error.code = code; throw error; };
/** Main-thread confirmation and per-owner leases; never mutate global wake state. */
export function createWebSystemActions(browser, { panel, button }) {
  const doc = browser?.document; const nav = browser?.navigator;
  const vibrationAvailable = () => typeof nav?.vibrate === 'function';
  const cleanups = new Set(); const leases = new Map(); const desired = new Set();
  let disposed = false; let confirmation = false; let queue = Promise.resolve();
  const active = () => { if (disposed) fail('CANCELLED', 'System actions were disposed'); };
  const requestVibration = duration => {
    if(!vibrationAvailable())fail('UNSUPPORTED','Browser vibration is unavailable');
    let accepted;
    try{accepted=nav.vibrate(duration);}catch{fail('SYSTEM_ERROR','The browser rejected the vibration request');}
    if(accepted!==true)fail('SYSTEM_ERROR','The browser rejected the vibration request');
  };
  const owner = payload => {
    const value = payload.ownerId ?? 'direct';
    if (typeof value !== 'string' || !value || value.length > 160) fail('INVALID_ARGUMENT', 'Invalid screen lease owner');
    return value;
  };
  const confirm = (title, detail, label, work) => {
    active();
    if (confirmation) fail('RESOURCE_EXHAUSTED', 'A system confirmation is already open');
    confirmation = true;
    return new Promise((resolve, reject) => {
      const previous = doc.activeElement; const { layer, card } = panel(title); let done = false;
      const finish = (value, error) => {
        if (done) return; done = true; clearTimeout(timer); confirmation = false;
        layer.remove(); cleanups.delete(cancel); browser.removeEventListener('keydown', escape); previous?.focus?.();
        if (error) reject(error); else resolve(value);
      };
      const cancel = () => { const error = new Error('System action cancelled'); error.code = 'CANCELLED'; finish(undefined, error); };
      const escape = event => { if (event.key === 'Escape') cancel(); };
      const timer = setTimeout(() => { const error = new Error('System confirmation timed out'); error.code = 'TIMEOUT'; finish(undefined, error); }, 120000);
      const text = doc.createElement('p'); text.textContent = detail; text.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere';
      const open = button(label, () => {
        // Do not await before work: transient activation belongs to this click.
        try { active(); finish(work()); } catch (error) { finish(undefined, error); }
      });
      card.append(text, open, button('取消', cancel)); cleanups.add(cancel); browser.addEventListener('keydown', escape); open.focus();
    });
  };
  const acquire = async id => {
    if (leases.has(id) && !leases.get(id).released) return;
    const sentinel = await nav.wakeLock.request('screen');
    if (!sentinel || typeof sentinel.release !== 'function' || sentinel.released) fail('SYSTEM_ERROR', 'Browser did not grant a live screen wake lease');
    if (disposed || !desired.has(id)) { await sentinel.release(); return; }
    leases.set(id, sentinel);
    sentinel.addEventListener?.('release', () => { if (leases.get(id) === sentinel) leases.delete(id); }, { once: true });
  };
  const enqueue = work => { const task = queue.then(work); queue = task.catch(() => {}); return task; };
  const visibility = () => {
    if (disposed || doc.visibilityState !== 'visible') return;
    for (const id of desired) void enqueue(() => disposed || !desired.has(id) ? undefined : acquire(id)).catch(() => {});
  };
  if (nav?.wakeLock?.request && doc?.addEventListener) doc.addEventListener('visibilitychange', visibility);
  return {
    supported: {
      openURL: !!doc?.body && typeof browser?.open === 'function',
      makePhoneCall: !!doc?.body && typeof browser?.location?.assign === 'function',
      composeEmail: !!doc?.body && typeof browser?.location?.assign === 'function',
      openSystemSettings: false,
      getBatteryInfo: browser?.isSecureContext === true && typeof nav?.getBattery === 'function',
      setKeepScreenOn: browser?.isSecureContext === true && typeof nav?.wakeLock?.request === 'function',
      getHapticCapabilities: true,
      vibrateShort: vibrationAvailable(), vibrateLong: vibrationAvailable(),
      selectionFeedback: false, notificationFeedback: false,
      getScreenBrightness: false, setScreenBrightness: false, restoreScreenBrightness: false,
    },
    methods: {
      getHapticCapabilities: async input => {
        active(); validateFeedbackNoArgs(input); const available=vibrationAvailable();
        return {platform:'web',vibrateShort:available,vibrateLong:available,shortTypes:available?['medium']:[],intensityControl:false,hardware:null,selectionFeedback:false,notificationFeedback:false,notificationTypes:[]};
      },
      vibrateShort: async input => {
        active(); const {type}=validateVibrateShort(input);
        if(!vibrationAvailable()||type!=='medium')fail('UNSUPPORTED','Browser vibration has no semantic intensity control');
        // Request acknowledgement is not evidence that a physical motor exists.
        requestVibration(15);
      },
      vibrateLong: async input => {
        active();validateFeedbackNoArgs(input);
        if(!vibrationAvailable())fail('UNSUPPORTED','Browser vibration is unavailable');
        requestVibration(400);
      },
      selectionFeedback: async input => { active(); validateFeedbackNoArgs(input); fail('UNSUPPORTED', 'Browser vibration is not semantic selection feedback'); },
      notificationFeedback: async input => { active(); validateNotificationFeedback(input); fail('UNSUPPORTED', 'Browser vibration is not semantic notification feedback'); },
      getScreenBrightness: async input => {active();validateFeedbackNoArgs(input);fail('UNSUPPORTED','The browser has no public screen brightness API');},
      setScreenBrightness: async input => {active();validateScreenBrightness(input);fail('UNSUPPORTED','The browser has no public screen brightness API');},
      restoreScreenBrightness: async input => {active();validateFeedbackNoArgs(input);fail('UNSUPPORTED','The browser has no public screen brightness API');},
      openURL: options => {
        const { url } = validateOpenURL(options);
        const webpage = /^https?:/i.test(url);
        return confirm('打开外部链接', url, webpage ? '在浏览器打开' : '打开应用', () => {
          if (!webpage) {
            if (typeof browser?.location?.assign !== 'function') fail('UNSUPPORTED', 'External application links are unavailable');
            // Stay in the activation click. No blank tab and no guessed app-install result.
            browser.location.assign(url);
            return { opened: true };
          }
          // noopener features return null even on success. Detect blocked blank
          // windows, then sever opener BEFORE external navigation.
          const popup = browser.open('about:blank', '_blank');
          if (!popup) fail('PERMISSION_DENIED', 'The browser blocked opening an external page');
          try { popup.opener = null; popup.location.replace(url); } catch (error) { popup.close?.(); throw error; }
          return { opened: true };
        });
      },
      makePhoneCall: options => {
        const { phoneNumber } = validatePhoneCall(options);
        return confirm('打开拨号确认', phoneNumber, '打开拨号器', () => { browser.location.assign(`tel:${encodeURIComponent(phoneNumber)}`); return { opened: true }; });
      },
      composeEmail: options => {
        const value = validateComposeEmail(options); const uri = composeEmailURI(value);
        return confirm('打开邮件撰写器', `${value.to.join(', ')}\n${value.subject ?? ''}\n仅打开撰写器，不会发送邮件。`, '撰写邮件', () => { browser.location.assign(uri); return { opened: true }; });
      },
      getBatteryInfo: async () => {
        const battery = await nav.getBattery(); active();
        return { level: typeof battery?.level === 'number' && Number.isFinite(battery.level) && battery.level >= 0 && battery.level <= 1 ? battery.level : null, isCharging: typeof battery?.charging === 'boolean' ? battery.charging : null };
      },
      setKeepScreenOn: payload => {
        const { keepScreenOn } = validateKeepScreenOn({ keepScreenOn: payload.keepScreenOn }); const id = owner(payload);
        return enqueue(async () => {
          active();
          if (keepScreenOn) {
            desired.add(id);
            try { await acquire(id); active(); } catch (error) { desired.delete(id); throw error; }
          } else {
            desired.delete(id); const sentinel = leases.get(id);
            if (sentinel) { await sentinel.release(); if (leases.get(id) === sentinel) leases.delete(id); }
          }
        });
      },
    },
    dispose() {
      if (disposed) return; disposed = true; desired.clear(); doc?.removeEventListener?.('visibilitychange', visibility);
      for (const cancel of [...cleanups]) cancel();
      for (const sentinel of leases.values()) void Promise.resolve().then(() => sentinel.release()).catch(() => {});
      leases.clear(); // Late acquisitions see disposed and release themselves.
    },
  };
}
