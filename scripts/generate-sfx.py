#!/usr/bin/env python3
"""COSMIC CHESS — original sound-effect generator.

All effects are synthesized from scratch here (no third-party samples), which
keeps the project free of additional audio licensing. 22.05 kHz / 16-bit mono.

Usage: python3 scripts/generate-sfx.py
"""
import math
import os
import random
import struct
import wave

SR = 22050
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'sfx')


def silence(dur):
    return [0.0] * int(SR * dur)


def noise(dur, decay=40.0, amp=0.5, seed=1, lp=0.35):
    """Decaying filtered noise burst."""
    rnd = random.Random(seed)
    n = int(SR * dur)
    out, prev = [], 0.0
    for i in range(n):
        white = rnd.uniform(-1.0, 1.0)
        prev = prev + lp * (white - prev)  # one-pole low-pass -> "wood", not "hiss"
        env = math.exp(-decay * i / SR)
        out.append(prev * amp * env)
    return out


def tone(freq, dur, amp=0.4, decay=6.0, harmonics=(1.0, 0.35, 0.12), attack=0.004):
    n = int(SR * dur)
    out = []
    for i in range(n):
        t = i / SR
        env = math.exp(-decay * t)
        if t < attack:
            env *= t / attack
        s = 0.0
        for h, w in enumerate(harmonics, start=1):
            s += w * math.sin(2 * math.pi * freq * h * t)
        out.append(s * amp * env)
    return out


def glide(f0, f1, dur, amp=0.35, decay=2.0):
    n = int(SR * dur)
    out, phase = [], 0.0
    for i in range(n):
        t = i / SR
        f = f0 + (f1 - f0) * (t / dur)
        phase += 2 * math.pi * f / SR
        env = math.exp(-decay * t) * min(1.0, t / 0.01)
        out.append(math.sin(phase) * amp * env)
    return out


def mix(*tracks):
    length = max(len(t) for t in tracks)
    out = [0.0] * length
    for tr in tracks:
        for i, v in enumerate(tr):
            out[i] += v
    return out


def offset(track, seconds):
    return silence(seconds) + track


def write(name, samples):
    peak = max(1e-9, max(abs(s) for s in samples))
    gain = 0.62 / peak
    path = os.path.join(OUT, name)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, s * gain)) * 32767)) for s in samples))
    print(f'{name}: {os.path.getsize(path) / 1024:.1f} KB, {len(samples) / SR:.2f}s')


def piece_knock(freq=170, amp=0.55, seed=3):
    return mix(
        noise(0.09, decay=70, amp=amp * 0.7, seed=seed, lp=0.22),
        tone(freq, 0.14, amp=amp * 0.5, decay=32, harmonics=(1.0, 0.25)),
        tone(freq * 2.6, 0.05, amp=amp * 0.2, decay=60),
    )


def main():
    os.makedirs(OUT, exist_ok=True)

    # A soft wooden placement: filtered noise transient + low body thump.
    write('move.wav', mix(piece_knock(168, 0.55, 3), offset(noise(0.05, 120, 0.12, 7, 0.5), 0.012)))

    # Capture: heavier, slightly longer, with a second small knock.
    write('capture.wav', mix(
        piece_knock(120, 0.8, 11),
        offset(noise(0.12, 55, 0.35, 13, 0.18), 0.01),
        offset(piece_knock(210, 0.25, 17), 0.055),
    ))

    # Castling: two quick placements (king, rook).
    write('castle.wav', mix(piece_knock(160, 0.5, 23), offset(piece_knock(185, 0.42, 29), 0.085)))

    # Promotion: bright rising chime.
    write('promote.wav', mix(
        tone(523.25, 0.5, 0.3, 6.0),
        offset(tone(659.25, 0.45, 0.26, 6.0), 0.06),
        offset(tone(880.0, 0.5, 0.22, 5.0), 0.12),
        piece_knock(175, 0.3, 31),
    ))

    # Check: short two-tone alert, non-harsh.
    write('check.wav', mix(
        tone(880.0, 0.18, 0.24, 12.0, (1.0, 0.2)),
        offset(tone(1174.7, 0.22, 0.22, 10.0, (1.0, 0.2)), 0.11),
    ))

    # Checkmate: dramatic descending minor figure.
    write('mate.wav', mix(
        tone(440.0, 1.0, 0.3, 3.0),
        offset(tone(349.2, 1.0, 0.3, 3.0), 0.16),
        offset(tone(261.6, 1.2, 0.34, 2.4), 0.34),
        offset(noise(0.4, 12, 0.12, 41, 0.12), 0.34),
    ))

    # Victory: optimistic arpeggio.
    write('win.wav', mix(
        tone(523.25, 0.7, 0.26, 4.0),
        offset(tone(659.25, 0.7, 0.24, 4.0), 0.12),
        offset(tone(783.99, 0.8, 0.24, 3.6), 0.24),
        offset(tone(1046.5, 1.1, 0.26, 2.6), 0.36),
    ))

    # Defeat: calm, low, no harshness.
    write('lose.wav', mix(
        tone(233.1, 1.0, 0.3, 3.0),
        offset(tone(196.0, 1.1, 0.28, 2.8), 0.2),
        offset(tone(155.6, 1.4, 0.26, 2.2), 0.42),
    ))

    # Draw: neutral two-note.
    write('draw.wav', mix(
        tone(392.0, 0.7, 0.26, 4.0),
        offset(tone(392.0, 0.9, 0.22, 3.4), 0.22),
    ))

    # Interface error: subtle, short, low-mid.
    write('error.wav', mix(
        tone(196.0, 0.12, 0.3, 26.0, (1.0, 0.5)),
        offset(tone(174.6, 0.14, 0.26, 24.0, (1.0, 0.5)), 0.09),
    ))

    # UI click.
    write('click.wav', mix(
        noise(0.02, 300, 0.3, 53, 0.8),
        tone(1450.0, 0.03, 0.12, 120.0),
    ))


if __name__ == '__main__':
    main()
