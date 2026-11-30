"use client";

/** Pitido del lector: agudo y corto si entró, grave y largo si no (con vibración en el celular). */
export function scanBeep(ok: boolean) {
  try {
    const Ctx = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
    const ctx = new Ctx();
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = ok ? 1250 : 220; g.gain.value = 0.08;
    o.connect(g); g.connect(ctx.destination); o.start();
    o.stop(ctx.currentTime + (ok ? 0.08 : 0.25));
    window.setTimeout(() => void ctx.close(), 400);
    if (navigator.vibrate) navigator.vibrate(ok ? 30 : [60, 40, 60]);
  } catch { /* sin sonido */ }
}
