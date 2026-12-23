"""Three original loops for 52!, synthesised from scratch (no samples).
Everything is written into a circular buffer, so tails wrap from the end of
the loop back to its start and the loop point has no gap.
Usage: python3 make-music.py OUTDIR [NAME]   (needs numpy, scipy, ffmpeg)"""
import sys, re, zlib, subprocess, json, os
import numpy as np
from scipy.signal import butter, sosfilt
SR = 44100
PC = {'C':0,'D':2,'E':4,'F':5,'G':7,'A':9,'B':11}
def pc(s): return (PC[s[0]] + s.count('#') - s[1:].count('b')) % 12
def midi(s):
    m = re.fullmatch(r'([A-G][#b]?)(\d)', s); return pc(m[1]) + 12*(int(m[2])+1)
def hz(m): return 440*2**((m-69)/12)
# chord: root, tones (bass note may differ)
def ch(s):
    b, *t = s.split(); return dict(bass=pc(b), tones=[pc(x) for x in t], name=s)
def bars(txt):
    out = []
    for line in txt.strip().split('|'):
        ev, t = [], 0.
        for tok in line.split():
            n, d = tok.split(':'); d = float(d)
            if n != 'r': ev.append((t, d, midi(n)))
            t += d
        assert abs(t-4) < 1e-9, (line, t)
        out.append(ev)
    return out
def voicing(c, lo):
    v = sorted(lo + (p-lo) % 12 for p in set(c['tones']) - {c['tones'][0]}) if len(set(c['tones'])) > 3 \
        else sorted(lo + (p-lo) % 12 for p in set(c['tones']))
    for i in range(len(v)-1):
        if v[i+1]-v[i] == 1: v[i] += 12          # open up semitone rubs
    return sorted(v)
def filt(x, f, kind='low', order=2):
    return sosfilt(butter(order, f, kind, fs=SR, output='sos'), x, axis=-1)
def cfilt(x, f, kind='low', order=2):            # circular filter: run-in with the loop's end
    n = SR*2; return filt(np.concatenate([x[..., -n:], x], -1), f, kind, order)[..., n:]

class Song:
    def __init__(s, bpm, nbars, swing=.5, seed=1):
        s.beat = 60/bpm; s.swing = swing; s.nbars = nbars
        s.N = round(nbars*4*s.beat*SR); s.tracks = {}; s.cache = {}
        s.rng = np.random.default_rng(seed); s.lead_log = []
    def time(s, b):
        w, f = divmod(b, 1)
        f = f*2*s.swing if f < .5 else s.swing + (f-.5)*2*(1-s.swing)
        return (w+f)*s.beat
    def put(s, track, b, wave, gain=1., pan=0., late=0.):
        t = s.tracks.setdefault(track, np.zeros((2, s.N)))
        i = round((s.time(b)+late)*SR); idx = (i+np.arange(len(wave))) % s.N
        a = (pan+1)*np.pi/4
        t[0, idx] += wave*gain*np.cos(a)*1.414; t[1, idx] += wave*gain*np.sin(a)*1.414
    def note(s, track, inst, b, d, m, gain=1., pan=0., late=0., **k):
        dur = round(s.time(b+d)-s.time(b), 3)
        key = (inst.__name__, m, dur, tuple(k.items()))
        if key not in s.cache: s.cache[key] = inst(m, dur, **k)
        s.put(track, b, s.cache[key], gain, pan, late)
    def balance(s, **db):                        # set each part's average level in dB
        for k, v in db.items(): s.tracks[k] *= 10**(v/20)/np.sqrt((s.tracks[k]**2).mean())
        return s.tracks
    def verb(s, x, secs, wet, cut=3500, pre=.02):
        r = np.random.default_rng(9); n = int(secs*2.2*SR); t = np.arange(n)/SR
        out = []
        for c in (0, 1):
            ir = r.standard_normal(n)*10**(-3*t/secs)
            ir = filt(filt(ir, cut), 200, 'high'); ir /= np.sqrt((ir**2).sum())
            ir = np.concatenate([np.zeros(int(pre*SR)), ir])
            out.append(np.fft.irfft(np.fft.rfft(x[c])*np.fft.rfft(ir, s.N), s.N))
        return x + wet*np.array(out)
    def echo(s, x, beats, fb=.35, wet=.3):
        o = x.copy(); y = x
        for k in range(1, 5):
            y = cfilt(np.roll(y[::-1], round(beats*s.beat*SR), 1), 2500, order=1)*(wet if k == 1 else fb); o += y
        return o

# ---------- instruments ----------
def env(n, a, r, dec=None, sus=1.):
    """attack / exponential decay to sustain / release; n = held samples"""
    R = int(r*SR); t = np.arange(n+R)/SR
    e = np.minimum(t/a, 1)
    if dec: e = e*(sus+(1-sus)*np.exp(-t/dec))
    rel = np.ones(n+R); rel[n:] = .5+.5*np.cos(np.linspace(0, np.pi, R)); return e*rel, t
def rhodes(m, d, bright=1.):
    f = hz(m); e, t = env(int(d*SR), .004, .18)
    w = 2*np.pi*f*t; body = np.exp(-t/(2.2*(60/m)**1.5))
    mod = bright*.95*np.exp(-t/.5)*np.sin(w) + .10*bright*np.exp(-t/.06)*np.sin(7*w)
    return (np.sin(w+mod)+.25*np.sin(w*1.0015)*np.exp(-t/1.5))*body*e*.5
def vibes(m, d):
    f = hz(m); e, t = env(int(d*SR), .003, .5); w = 2*np.pi*f*t
    return (np.sin(w)*np.exp(-t/1.3)+.22*np.sin(4*w)*np.exp(-t/.22)+.05*np.sin(10*w)*np.exp(-t/.05))*(1+.18*np.sin(2*np.pi*4.6*t))*e*.55
def softbass(m, d):
    f = hz(m); e, t = env(int(d*SR), .008, .06, .7, .45); w = 2*np.pi*f*t
    return (np.sin(w)+.5*np.sin(2*w)*np.exp(-t/.4)+.22*np.sin(3*w)*np.exp(-t/.25))*e*.7
def harmonics(f, t, amps, vib=0., cap=7000):
    ph = 2*np.pi*f*t
    if vib: ph = ph + f*vib/5.2*np.clip((t-.22)/.25, 0, 1)*np.sin(2*np.pi*5.2*t)
    x = np.zeros_like(t)
    for k, a in amps:
        if k*f > cap: break
        x += a/(1+(k*f/3000)**2)*np.sin(k*ph)     # rounded top end: no harsh pulse edges
    return x
def pulse(m, d, duty=.5, vib=.006, dec=.35, sus=.55, rel=.05, a=.006):
    e, t = env(int(d*SR), a, rel, dec, sus)
    amps = [(k, 2/np.pi/k*np.sin(np.pi*k*duty)) for k in range(1, 40)]
    return harmonics(hz(m), t, amps, vib)*e
def tri(m, d, dec=.6, sus=.6):                   # NES-style triangle
    e, t = env(int(d*SR), .004, .03, dec, sus)
    return harmonics(hz(m), t, [(k, .8*(-1)**((k-1)//2)/k**2) for k in range(1, 26, 2)])*e
def bell(m, d):
    e, t = env(int(d*SR), .003, .7); w = 2*np.pi*hz(m)*t
    return (np.sin(w)*np.exp(-t/.8)+.3*np.sin(3*w)*np.exp(-t/.25)+.12*np.sin(5.4*w)*np.exp(-t/.08))*e*.5
def noise(d, lo, hi, dec, seed=0):
    n = int(d*SR); r = np.random.default_rng(seed)
    x = filt(filt(r.standard_normal(n), hi), lo, 'high')*np.exp(-np.arange(n)/SR/dec)
    x *= np.minimum(np.arange(n)/60, 1)*np.linspace(1, 0, n)**.3; return x/np.abs(x).max()
def kick(f0=48, punch=70, d=.35):
    t = np.arange(int(d*SR))/SR
    return np.sin(2*np.pi*(f0*t+punch*.03*(1-np.exp(-t/.03))))*np.exp(-t/.12)*np.minimum(t/.002, 1)*np.linspace(1,0,len(t))**.3

# ---------- arrangement helpers ----------
def melody(s, track, inst, start, mel, chords, gain, pan=0, late=0, shift=0, **k):
    for i, (ev, c) in enumerate(zip(mel, chords)):
        for b, d, m in ev:
            g = gain*(1 if b % 2 == 0 else .9 if b % 1 == 0 else .8)
            s.note(track, inst, (start+i)*4+b, d*.93, m+shift, g, pan, late, **k)
            s.lead_log.append((start+i, b, d, m+shift, c))
def near(p, target): return min((p+12*o for o in range(1, 9)), key=lambda x: abs(x-target))

# ========== 1. lo-fi casino lounge, E flat, 76 bpm ==========
def lofi():
    s = Song(76, 40, swing=.58, seed=52); r = s.rng
    A = [ch(x) for x in ['F F Ab C Eb G','Bb Bb D F Ab G','Eb Eb G Bb D F','C C Eb G Bb D','Ab Ab C Eb G Bb','G G Bb D F','F F Ab C Eb G','Bb Bb D Ab B G']]
    A2 = [ch(x) for x in ['F F Ab C Eb G','Bb Bb D F Ab G','Eb Eb G Bb D F','C C E G Bb Db','F F Ab C Eb G','Ab Ab B Eb F','G Eb G Bb D F','Bb Bb D F Ab C']]
    B = [ch(x) for x in ['Ab Ab C Eb G Bb','Db Db F Ab B Eb','G G Bb D F','C C E G Bb Db','F F Ab C Eb G','Bb Bb D F Ab C','Eb Eb G Bb D F','Eb Eb G Bb C F']]
    B2 = B[:6]+[ch('Eb Eb G Bb D F'), ch('Bb Bb D F Ab G')]
    mA = bars('''r:1 C5:1 Eb5:.5 C5:.5 Ab4:1 | G4:1.5 F4:.5 r:2 | r:.5 Bb4:.5 D5:1 F5:.5 D5:.5 Bb4:1 | G4:2.5 r:1.5 |
      r:1 C5:.5 Eb5:.5 G5:1 Eb5:1 | D5:1.5 Bb4:.5 F4:1 r:1 | Ab4:1 C5:1 Eb5:.5 C5:.5 Ab4:1 | G4:3 r:1''')
    mB = bars('''Eb5:1.5 C5:.5 G5:2 | F5:1 Eb5:.5 B4:.5 Ab4:2 | Bb4:1 D5:1 F5:1 D5:1 | E5:1.5 Db5:.5 Bb4:1 r:1 |
      C5:1 Ab4:.5 C5:.5 Eb5:1 G5:1 | F5:1.5 D5:.5 C5:1 Ab4:1 | Bb4:3 r:1 | r:4''')
    mA2 = bars('''r:.5 Ab4:.5 C5:.5 Eb5:.5 G5:1 F5:1 | D5:1.5 G4:.5 Ab4:1 r:1 | r:.5 G4:.5 Bb4:.5 D5:.5 F5:1 D5:1 | E5:1 Db5:.5 Bb4:.5 G4:1 r:1 |
      Ab4:1.5 C5:.5 Eb5:2 | F5:1 Eb5:.5 B4:.5 Ab4:2 | G4:1.5 Bb4:.5 D5:2 | C5:2 r:2''')
    mB2 = bars('''r:4 | r:2 Ab4:.5 B4:.5 Eb5:1 | r:4 | r:2 Bb4:.5 Db5:.5 E5:1 | r:4 | r:2 F4:.5 Ab4:.5 C5:1 | D5:2 Bb4:2 | r:4''')
    prog = A+A+B+A2+B2
    melody(s, 'lead', vibes, 8, mA, A, .34, .15, .012)
    melody(s, 'lead', vibes, 16, mB, B, .34, .15, .012)
    melody(s, 'lead', rhodes, 24, mA2, A2, .36, -.1, .012, bright=1.2)
    melody(s, 'lead', vibes, 32, mB2, B2, .26, .25, .012)
    hit = [[(0,1.4),(1.5,2.2)], [(0,2.3),(2.5,1.3)], [(0,1.4),(1.5,.4),(2.5,1.4)], [(0,3.4)]]
    for i, c in enumerate(prog):
        v = voicing(c, 53); b0 = i*4
        for k, (b, d) in enumerate(hit[int(r.integers(4)) if i % 8 != 7 else 3]):
            for j, m in enumerate(v):
                s.note('keys', rhodes, b0+b, d, m, (.21 if k == 0 else .15)*r.uniform(.9, 1.08), (j-1.5)*.18, .011*j+r.uniform(0, .006), bright=.7)
        root = near(c['bass'], 34); nxt = near(prog[(i+1) % 40]['bass'], 34)
        fifth = root+7 if (root+7) % 12 in c['tones'] else root
        s.note('bass', softbass, b0, 1.4, root, .52)
        s.note('bass', softbass, b0+1.5, .9, root if i % 2 else fifth, .38)
        s.note('bass', softbass, b0+2.5, .9, fifth if i % 2 else root, .44)
        if i % 4 == 3: s.note('bass', softbass, b0+3.5, .4, nxt+(1 if nxt < root else -1), .32)
        quiet = i < 4 or i in (38, 39)
        K = kick()
        for b in ([0, 2.5] if i % 2 == 0 else [0, 1.5, 2.5]): s.put('kick', b0+b, K, .62 if b == 0 else .45)
        if not quiet:
            for b in (1, 3):
                s.put('snare', b0+b, noise(.22, 900, 5200, .05, i*2+int(b)), .17, .05, .014)
                s.put('snare', b0+b, kick(185, 20, .12), .13, 0, .014)
        for k in range(8):
            if quiet and k % 2 == 0: continue
            s.put('hat', b0+k/2, noise(.07, 5200, 9500, .016, k), (.05 if k % 2 else .032)*r.uniform(.75, 1.15), .3, r.uniform(0, .007))
        if i % 8 == 7:                            # soft card riffle leading into each section
            for k in range(14): s.put('hat', b0+3+k/14*.95, noise(.03, 1200, 4500, .006, 50+k), .03+.03*k/14, -.5+k/14)
    t = s.balance(keys=-20, lead=-20.5, bass=-20, kick=-24, snare=-31, hat=-38); n = np.arange(s.N)
    duck = np.ones(s.N); kd = np.exp(-np.arange(int(.35*SR))/SR/.11)
    for i in range(40):
        for b in ([0, 2.5] if i % 2 == 0 else [0, 1.5, 2.5]):
            idx = (round(s.time(i*4+b)*SR)+np.arange(len(kd))) % s.N; duck[idx] = np.minimum(duck[idx], 1-.22*kd)
    wet = s.verb(t['keys']+s.echo(t['lead'], 1.5, wet=.22), 1.5, .20)*duck
    mix = cfilt(wet, 4200) + cfilt(t['bass'], 900)*duck + t['kick'] + s.verb(t['snare']+t['hat'], .6, .12, 5000)
    # tape wow: whole number of cycles per loop, so it wraps too
    L = s.N/SR
    dev = sum(a*np.sin(2*np.pi*round(f*L)*n/s.N+p) for a, f, p in ((.0009,.55,0),(.00004,6.3,1)))*SR
    pos = n+dev; i0 = np.floor(pos).astype(int); fr = pos-i0
    mix = mix[:, i0 % s.N]*(1-fr)+mix[:, (i0+1) % s.N]*fr
    cr = np.zeros((2, s.N)); k = r.integers(0, s.N, int(L*7)); cr[r.integers(0, 2, len(k)), k] = r.exponential(.12, len(k)).clip(0, .5)*r.choice([-1, 1], len(k))
    mix += cfilt(cfilt(cr, 5000), 900, 'high')*.22 + cfilt(cfilt(r.standard_normal((2, s.N)), 3000), 300, 'high')*.0022
    return s, np.tanh(mix*1.15)/1.15, prog

# ========== 2. 8-bit jazz, F, swing, 138 bpm ==========
def jazz():
    s = Song(138, 64, swing=.64, seed=8); r = s.rng
    Gm, C7, F, Dm, F6, D7, F7 = [ch(x) for x in ['G G Bb D F','C C E G Bb A','F F A C E','D D F A C','F F A C D','D D F# A C Eb','F F A C Eb']]
    A = [Gm, C7, F, Dm, Gm, C7, F6, D7]; A2 = A[:7]+[F7]
    B = [ch(x) for x in ['Bb Bb D F A','Bb Bb Db F G','A A C E G']]+[D7, Gm, ch('B B D F Ab'), ch('C F A C E'), C7]
    h = '''D5:.5 F5:.5 A5:1 G5:.5 F5:.5 D5:1 | E5:1.5 C5:.5 Bb4:1 r:1 | A4:.5 C5:.5 E5:1 D5:.5 C5:.5 A4:1 | F4:.5 A4:.5 C5:2 r:1 |
      Bb4:.5 D5:.5 F5:1 r:.5 D5:.5 F5:1 | A5:.5 G5:.5 E5:1 D5:.5 C5:.5 Bb4:1 | '''
    m1 = bars(h+'A4:1 r:.5 C5:.5 D5:1 C5:1 | Eb5:.5 C5:.5 A4:.5 F#4:.5 r:2')
    m2 = bars(h+'A4:.5 C5:.5 F5:1 r:.5 D5:.5 C5:1 | Eb5:1.5 C5:.5 A4:1 r:1')
    m3 = bars(h+'F5:1 r:.5 C5:.5 D5:.5 C5:.5 A4:1 | r:4')
    mB = bars('''D5:1 F5:.5 A5:1.5 F5:1 | G5:1 F5:.5 Db5:1.5 Bb4:1 | C5:.5 E5:.5 G5:1 E5:.5 C5:.5 A4:1 | F#5:1.5 Eb5:.5 C5:1 A4:1 |
      Bb4:1 D5:.5 F5:1.5 D5:1 | Ab5:1 F5:.5 D5:1.5 B4:1 | C5:1 A4:.5 C5:.5 E5:2 | G5:.5 E5:.5 D5:.5 Bb4:.5 C5:1 r:1''')
    s1 = bars('''G4:.5 Bb4:.5 D5:.5 F5:.5 A5:.5 F5:.5 D5:.5 Bb4:.5 | E5:.5 G5:.5 Bb5:1 A5:.5 G5:.5 E5:1 | r:.5 C5:.5 E5:.5 G5:.5 A5:1 E5:1 | D5:.5 F5:.5 E5:.5 C5:.5 A4:1 r:1 |
      r:1 D5:.5 r:.5 D5:.5 F5:.5 D5:1 | Bb4:.5 D5:.5 E5:.5 G5:.5 A5:1 G5:1 | F5:.5 D5:.5 C5:.5 A4:.5 C5:2 | r:1 F#4:.5 A4:.5 C5:.5 Eb5:.5 D5:1''')
    s2 = bars('''F5:1.5 D5:.5 Bb4:1 A4:1 | G4:.5 Bb4:.5 D5:.5 E5:.5 G5:1 r:1 | E5:.5 C5:.5 A4:.5 G4:.5 A4:1 C5:1 | F5:1 E5:.5 C5:.5 D5:1 r:1 |
      A5:.5 F5:.5 D5:.5 Bb4:.5 D5:1 F5:1 | E5:.5 D5:.5 Bb4:.5 G4:.5 E4:1 r:1 | A4:.5 C5:.5 D5:.5 F5:.5 A5:1 r:1 | Eb5:1 C5:1 A4:1 r:1''')
    prog = A+A2+B+A+A+A2+B+A
    P = dict(duty=.25); Q = dict(duty=.5, dec=.25, sus=.35)
    for st, m, c in ((0, m1, A), (8, m2, A2), (16, mB, B), (24, m3, A), (56, m3, A)): melody(s, 'lead', pulse, st, m, c, .36, .08, **P)
    for st, m, c in ((32, s1, A), (40, s2, A2)): melody(s, 'lead', pulse, st, m, c, .30, -.08, **Q)
    comp = [[(0,.9),(1.5,.4)], [(1.5,.4),(3,.5)], [(.5,.4),(2.5,.8)], [(0,.4),(2.5,.4)]]
    for i, c in enumerate(prog):
        b0 = i*4; v = voicing(c, 55); solo = 32 <= i < 48; brk = 48 <= i < 56
        if brk:                                   # bridge the second time: quiet broken chords, no lead
            seq = v+v[-2:0:-1]
            for k in range(8): s.note('comp', pulse, b0+k/2, .45, seq[k % len(seq)]+12, .17, -.3+.6*(k % 2), duty=.5, vib=0., dec=.12, sus=.15)
        else:
            for b, d in comp[int(r.integers(4))]:
                for m in v: s.note('comp', pulse, b0+b, d, m, .095, -.28, duty=.5, vib=0., dec=.12, sus=.25)
        # walking bass: root, chord tone, chord tone, step into the next root
        root = near(c['bass'], 41); nxt = near(prog[(i+1) % 64]['bass'], 41)
        tones = sorted({near(p, root+4) for p in c['tones']}-{root}, key=lambda x: abs(x-root))
        w = [root, tones[0], tones[1] if i % 2 else tones[-1], nxt+(-1 if nxt >= root else 1)]
        if w[3] == w[2]: w[3] = nxt+(1 if nxt >= root else -1)
        for k, m in enumerate(w): s.note('bass', tri, b0+k, .88, m, .62 if k % 2 == 0 else .55)
        if i % 8 == 5: s.note('bass', tri, b0+2.5, .4, w[2], .4)
        for b, g in ((0,.075),(1,.10),(1.5,.055),(2,.075),(3,.10),(3.5,.055)):
            s.put('drum', b0+b, noise(.16, 4200, 8500, .035 if b % 2 == 1 else .022, int(b*2)), g*r.uniform(.85, 1.1)*(.7 if brk else 1), .25)
        if not brk:
            s.put('drum', b0, kick(55, 60, .2), .26); s.put('drum', b0+2, kick(55, 60, .2), .18)
            if i % 2: s.put('drum', b0+3, noise(.12, 900, 4500, .03, i), .12)
        if i % 8 == 7:
            for b in (2, 2.5, 3, 3.5): s.put('drum', b0+b, noise(.1, 700, 4000, .025, int(b*2)), .07+.03*(b-2))
    t = s.balance(lead=-19, comp=-25, bass=-20, drum=-29)
    mix = s.verb(cfilt(s.echo(t['lead'], .75, wet=.16), 5000, order=1)+t['comp'], .7, .15, 4000)+t['bass']+s.verb(t['drum'], .4, .10, 5000)
    return s, np.tanh(mix), prog

# ========== 3. cozy chiptune, D, 96 bpm ==========
def cozy():
    s = Song(96, 48, swing=.5, seed=3); r = s.rng
    A = [ch(x) for x in ['D D F# A C#','C# A C# E','B B D F# A','F# F# A C# E','G G B D F#','F# D F# A','E E G B D','A A C# E G']]
    B = [ch(x) for x in ['G G B D F#','A A C# E','F# F# A C# E','B B D F# A','E E G B D','A A C# E G','D D F# A C#','D D F# A C']]
    C = [ch(x) for x in ['Bb Bb D F A','C C E G','D D F# A','D D F# A','Bb Bb D F A','C C E G','A A D E G','A A C# E G']]
    B2 = B[:7]+[ch('A A C# E G')]
    mA = bars('''F#5:1.5 E5:.5 D5:1 A4:1 | C#5:1.5 D5:.5 E5:2 | D5:1 F#5:1 A5:1 F#5:1 | E5:2 C#5:1 r:1 |
      B4:1 D5:1 F#5:1.5 D5:.5 | F#5:1 A4:1 D5:2 | G5:1 F#5:.5 E5:.5 B4:2 | C#5:1 E5:1 A4:1 r:1''')
    mA2 = bars('''F#5:.5 A5:.5 F#5:.5 E5:.5 D5:1 A4:1 | C#5:1 E5:.5 D5:.5 E5:2 | D5:.5 E5:.5 F#5:1 A5:1 F#5:1 | E5:1.5 F#5:.5 C#5:1 r:1 |
      B4:.5 D5:.5 G5:1 F#5:1.5 D5:.5 | F#5:1 D5:.5 A4:.5 D5:2 | G5:.5 F#5:.5 E5:1 B4:2 | C#5:.5 D5:.5 E5:1 A4:1 r:1''')
    mB = bars('''D5:.5 G5:.5 B5:2 A5:1 | C#5:.5 E5:.5 A5:2 E5:1 | A5:1 E5:1 C#5:1 E5:1 | F#5:2 D5:1 r:1 |
      G5:1 E5:.5 B4:.5 D5:1 E5:1 | E5:1 C#5:.5 A4:.5 G4:1 A4:1 | F#4:1 A4:1 F#5:2 | A5:1 F#5:1 r:2''')
    mC = bars('''F5:2 D5:1 A4:1 | G5:1.5 E5:.5 C5:2 | F#5:1 E5:.5 D5:.5 A4:2 | r:4 | D5:1 F5:1 A5:2 | G5:1 E5:1 C5:1 E5:1 | D5:3 r:1 | C#5:2 r:2''')
    mB2 = mB[:7]+bars('E5:2 r:2')
    prog = A+A+B+A+C+B2
    P = dict(duty=.5, vib=.007, dec=.5, sus=.6, rel=.09, a=.012)
    melody(s, 'lead', pulse, 8, mA, A, .30, .06, **P); melody(s, 'lead', pulse, 16, mB, B, .27, .06, **P)
    melody(s, 'lead', pulse, 24, mA2, A, .28, .06, **P); melody(s, 'lead', bell, 24, mA2, A, .13, -.25, shift=12)
    melody(s, 'lead', bell, 32, mC, C, .42, .1); melody(s, 'lead', bell, 40, mB2, B2, .40, .1)
    pat = [0, 2, 1, 3, 2, 1, 3, 1]
    for i, c in enumerate(prog):
        b0 = i*4; sec = i//8; v = voicing(c, 57); v = (v+[v[0]+12])[:4] if len(v) < 4 else v
        for k in range(8):
            m = v[pat[(k+(i % 2)*2) % 8]]+(12 if sec in (0, 4) and k % 4 == 3 else 0)
            s.note('arp', pulse, b0+k/2, .48, m, .125 if sec else .16, .35*np.sin(k*.8+i), duty=.25 if sec in (1, 3) else .5, vib=0., dec=.14, sus=.12, rel=.12)
        for j, p in enumerate(voicing(c, 50)): s.note('pad', pulse, b0, 3.9, p, .05, (j-1)*.4, duty=.5, vib=.003, dec=1.5, sus=.7, rel=.25, a=.12)
        root = near(c['bass'], 43); fifth = root+7 if (root+7) % 12 in c['tones'] else root
        for b, d, m in ([(0, 3.6, root)] if sec in (0, 4) else [(0, 1.4, root), (1.5, .45, root), (2, 1.4, fifth), (3.5, .45, root)]): s.note('bass', tri, b0+b, d, m, .56)
        if sec not in (0, 4) or i % 8 == 7:
            s.put('drum', b0, kick(52, 55, .25), .36); s.put('drum', b0+2, kick(52, 55, .25), .30)
            if sec != 5:
                for b in (1, 3): s.put('drum', b0+b, noise(.13, 1200, 5000, .032, i), .10)
        for k in range(1, 8, 2 if sec in (0, 4) else 1):
            s.put('drum', b0+k/2, noise(.06, 5000, 9000, .012, k), (.034 if k % 2 else .02)*r.uniform(.8, 1.1), -.2)
    t = s.balance(lead=-19, arp=-23.5, pad=-29, bass=-21, drum=-29)
    mix = s.verb(s.echo(cfilt(t['lead'], 4500, order=1), .75, wet=.22)+s.echo(t['arp'], 1.5, wet=.18)+cfilt(t['pad'], 1400), 1.3, .20, 3500)+t['bass']+s.verb(t['drum'], .4, .08, 5000)
    return s, np.tanh(mix), prog

def ff(args, data=None): return subprocess.run(['ffmpeg', '-hide_banner', '-y']+args, input=data, capture_output=True, check=True)
def lufs(x):
    e = ff(['-f','f32le','-ar',str(SR),'-ac','2','-i','-','-af','ebur128=peak=true:framelog=quiet','-f','null','-'], x.T.astype('<f4').tobytes()).stderr.decode()
    return float(re.findall(r'I:\s+(-?[\d.]+) LUFS', e)[-1]), float(re.findall(r'Peak:\s+(-?[\d.]+) dBFS', e)[-1])
def clashes(s):
    out = []
    for bar, b, d, m, c in s.lead_log:
        rel = {(m-p) % 12 for p in c['tones']}
        if 0 not in rel and 1 in rel and d >= 1: out.append((bar+1, b, m, c['name']))
    return out
if __name__ == '__main__':
    out = sys.argv[1]; os.makedirs(out, exist_ok=True)
    for name, fn, title in (('lofi-52', lofi, 'Lo-fi 52!'), ('jazzy-casino', jazz, 'Jazzy Casino'), ('chiptown', cozy, 'Chiptown')):
        if len(sys.argv) > 2 and sys.argv[2] != name: continue
        s, x, prog = fn(); x = x-x.mean(1, keepdims=True); x = cfilt(x, 28, 'high')
        x *= 10**((-18-lufs(x)[0])/20)
        I, tp = lufs(x); raw = lambda y: y.T.astype('<f4').tobytes()
        meta = ['-metadata','title='+title, '-metadata','album=52!']
        inp = ['-f','f32le','-ar',str(SR),'-ac','2','-i','-']; enc = ['-c:a','libmp3lame','-b:a','160k']
        ff(inp+meta+enc+[f'{out}/{name}.mp3'], raw(x))
        # game version (src/assets/music): small, with half a second of overlap each side, so
        # looping from 0.5 s for exactly `loop` seconds is gapless whatever the MP3 decoder trims
        h = SR//2; ff(inp+['-ar','32000','-c:a','libmp3lame','-b:a','64k',f'{out}/{name}.loop.mp3'], raw(np.concatenate([x[:, -h:], x, x[:, :h]], 1)))
        mid = x.mean(0); sp = np.abs(np.fft.rfft(mid))**2; f = np.fft.rfftfreq(s.N, 1/SR)
        step = np.abs(np.diff(mid)); q = s.N*8//s.nbars
        dec = np.frombuffer(ff(['-i', f'{out}/{name}.loop.mp3','-ar',str(SR),'-f','f32le','-ac','1','-']).stdout, '<f4')
        o = h; a, b = dec[o:o+2000], dec[o+s.N:o+s.N+2000]
        print(json.dumps(dict(name=name, loop=s.N/SR, bars=s.nbars, lufs=I, true_peak=tp,
            seam_step=float(abs(mid[0]-mid[-1])), p99_step=float(np.quantile(step, .99)),
            mp3_seam_err_db=round(float(20*np.log10(np.abs(a-b).max()+1e-9)), 1),
            pct_above_4k=round(100*float(sp[f > 4000].sum()/sp.sum()), 2), pct_below_120=round(100*float(sp[f < 120].sum()/sp.sum()), 1),
            section_db=[round(float(20*np.log10(np.sqrt((x[:, i*q:(i+1)*q]**2).mean()))), 1) for i in range(s.nbars//8)],
            clashes=clashes(s), tracks={k: round(float(20*np.log10(np.sqrt((v**2).mean()))),1) for k, v in s.tracks.items()})))
