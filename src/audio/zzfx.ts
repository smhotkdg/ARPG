// ZzFX - Zuper Zmall Zound Zynth (Micro Edition)
// MIT License - Copyright 2019 Frank Force — https://github.com/KilledByAPixel/ZzFX
// 원본 생성기(zzfxG)를 TypeScript로 옮겼다. 재생은 sfx.ts가 Web Audio로 직접 한다.

export const ZZFX_RATE = 44100;

/** ZzFX 파라미터 배열 → 샘플 배열 (-1~1). 무작위성(randomness)은 결정적으로 0을 쓰고, 변주는 재생할 때 준다 */
export function zzfxG(
  volume = 1, randomness = 0.05, frequency = 220, attack = 0, sustain = 0, release = 0.1, shape = 0, shapeCurve = 1,
  slide = 0, deltaSlide = 0, pitchJump = 0, pitchJumpTime = 0, repeatTime = 0, noise = 0, modulation = 0, bitCrush = 0,
  delay = 0, sustainVolume = 1, decay = 0, tremolo = 0, filter = 0,
): number[] {
  const R = ZZFX_RATE, PI2 = Math.PI * 2;
  const sign = (v: number) => (v < 0 ? -1 : 1);
  let startSlide = (slide *= (500 * PI2) / R / R);
  let startFrequency = (frequency *= ((1 + randomness * 2 * Math.random() - randomness) * PI2) / R);
  const b: number[] = [];
  let t = 0, tm = 0, i = 0, j = 1, r = 0, c = 0, s = 0, f: number;
  const quality = 2, w = (PI2 * Math.abs(filter) * 2) / R;
  const cos = Math.cos(w), alpha = Math.sin(w) / 2 / quality;
  const a0 = 1 + alpha, a1 = (-2 * cos) / a0, a2 = (1 - alpha) / a0;
  const b0 = (1 + sign(filter) * cos) / 2 / a0, b1 = -(sign(filter) + cos) / a0, b2 = b0;
  let x2 = 0, x1 = 0, y2 = 0, y1 = 0;
  attack = attack * R + 9; decay *= R; sustain *= R; release *= R; delay *= R;
  deltaSlide *= (500 * PI2) / R ** 3; modulation *= PI2 / R; pitchJump *= PI2 / R; pitchJumpTime *= R;
  repeatTime = (repeatTime * R) | 0;
  const length = (attack + decay + sustain + release + delay) | 0;
  for (; i < length; b[i++] = s * volume) {
    if (!(++c % ((bitCrush * 100) | 0))) {
      s = shape ? (shape > 1 ? (shape > 2 ? (shape > 3 ? Math.sin(t ** 3) : Math.max(Math.min(Math.tan(t), 1), -1)) : 1 - (((2 * t) / PI2 % 2) + 2) % 2) : 1 - 4 * Math.abs(Math.round(t / PI2) - t / PI2)) : Math.sin(t);
      s = (repeatTime ? 1 - tremolo + tremolo * Math.sin((PI2 * i) / repeatTime) : 1) * sign(s) * Math.abs(s) ** shapeCurve *
        (i < attack ? i / attack : i < attack + decay ? 1 - ((i - attack) / decay) * (1 - sustainVolume) : i < attack + decay + sustain ? sustainVolume : i < length - delay ? ((length - i - delay) / release) * sustainVolume : 0);
      s = delay ? s / 2 + (delay > i ? 0 : ((i < length - delay ? 1 : (length - i) / delay) * b[(i - delay) | 0]) / 2 / volume) : s;
      if (filter) s = y1 = b2 * x2 + b1 * (x2 = x1) + b0 * (x1 = s) - a2 * y2 - a1 * (y2 = y1);
    }
    f = (frequency += slide += deltaSlide) * Math.cos(modulation * tm++);
    t += f + f * noise * Math.sin(i ** 5);
    if (j && ++j > pitchJumpTime) { frequency += pitchJump; startFrequency += pitchJump; j = 0; }
    if (repeatTime && !(++r % repeatTime)) { frequency = startFrequency; slide = startSlide; j = j || 1; }
  }
  return b;
}
