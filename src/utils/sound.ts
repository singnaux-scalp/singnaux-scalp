let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      audioCtx = new Ctx();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playToneSequence(notes: Array<{ freq: number; duration: number; delay: number; type?: OscillatorType; gain?: number }>) {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  for (const n of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = n.type || 'sine';
    osc.frequency.setValueAtTime(n.freq, now + n.delay);
    gain.gain.setValueAtTime(0.001, now + n.delay);
    gain.gain.exponentialRampToValueAtTime(n.gain ?? 0.14, now + n.delay + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + n.delay + n.duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + n.delay);
    osc.stop(now + n.delay + n.duration + 0.02);
  }
}

export function playBuySound() {
  playToneSequence([
    { freq: 523.25, duration: 0.14, delay: 0, type: 'triangle', gain: 0.14 }, // C5
    { freq: 659.25, duration: 0.16, delay: 0.11, type: 'triangle', gain: 0.14 }, // E5
    { freq: 783.99, duration: 0.28, delay: 0.22, type: 'triangle', gain: 0.16 }, // G5
  ]);
}

export function playSellSound() {
  playToneSequence([
    { freq: 659.25, duration: 0.14, delay: 0, type: 'triangle', gain: 0.14 }, // E5
    { freq: 523.25, duration: 0.16, delay: 0.12, type: 'triangle', gain: 0.14 }, // C5
    { freq: 392.0, duration: 0.28, delay: 0.24, type: 'triangle', gain: 0.16 }, // G4
  ]);
}

export function playDisconnectSound() {
  playToneSequence([
    { freq: 240, duration: 0.22, delay: 0, type: 'sawtooth', gain: 0.08 },
    { freq: 196, duration: 0.3, delay: 0.26, type: 'sawtooth', gain: 0.08 },
  ]);
}
