"""Draws the app icons: a neon 52 on the title screen's curtain, a heart on the
felt. Needs Pillow. Run from the repo root: python3 scripts/make-icons.py

  public/icon-192.png, icon-512.png   browser tab, desktop shortcut (gold frame)
  public/icon-maskable-512.png        Android: it cuts its own shape out of this
  public/apple-touch-icon.png         iPhone home screen (rounds the corners itself)
  public/favicon.svg                  the framed one again, as shapes
"""
from PIL import Image

N = 64
FIVE = ['1111110', '1100000', '1111110', '0000011', '0000011', '1100011', '0111110']
TWO = ['0111110', '1100011', '0000111', '0011110', '0111100', '1110000', '1111111']
HEART = ['01110001110', '11111011111', '11111111111', '11111111111', '01111111110', '00111111100', '00011111000', '00001110000', '00000100000']
EDGE = '#1a0e06'


def draw(framed: bool) -> Image.Image:
    im = Image.new('RGBA', (N, N))
    px = im.load()

    def put(x, y, c):
        if 0 <= x < N and 0 <= y < N:
            px[x, y] = tuple(int(c[i:i + 2], 16) for i in (1, 3, 5)) + (255,)

    rail = 44
    for y in range(N):
        for x in range(N):
            put(x, y, ('#5a1a35', '#5a1a35', '#74284a', '#5a1a35', '#421127', '#421127')[(x + 1) // 2 % 6])
            if y >= rail:
                put(x, y, {0: EDGE, 1: '#e2a15a', 2: '#a0652f', 3: '#5a3416', 4: EDGE}.get(y - rail, '#1f6350'))

    # The neon: dark halo, pink edge, then the tube.
    dots = set()
    for g, x0 in ((FIVE, 0), (TWO, 8)):
        for r, row in enumerate(g):
            for c, on in enumerate(row):
                if on == '1':
                    dots |= {(10 + (x0 + c) * 3 + i, 17 + r * 3 + j) for i in range(3) for j in range(3)}
    for reach, colour in ((3, '#2a0716'), (1, '#ff3f6c')):
        for x, y in dots:
            for i in range(-reach, reach + 1):
                for j in range(-reach, reach + 1):
                    if abs(i) + abs(j) <= reach + (reach > 1):
                        put(x + i, y + j, colour)
    for x, y in dots:
        put(x, y, '#ffdbe3')

    heart = [(27 + c, 45 + r) for r, row in enumerate(HEART) for c, on in enumerate(row) if on == '1']
    for x, y in heart:
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                put(x + i, y + j, EDGE)
    for x, y in heart:
        put(x, y, '#e8405a')
    for x, y in ((29, 46), (30, 46), (29, 47)):
        put(x, y, '#ffb3c0')

    if framed:
        for y in range(N):
            for x in range(N):
                d = min(x, y, N - 1 - x, N - 1 - y)
                corner = min(x, N - 1 - x) + min(y, N - 1 - y)
                if corner < 3:
                    px[x, y] = (0, 0, 0, 0)
                elif d == 0 or corner == 3:
                    put(x, y, EDGE)
                elif d <= 4:
                    put(x, y, ('', '#fff1c4', '#f0c674', '#a8742a', EDGE)[d])
    return im


def svg(im: Image.Image) -> str:
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {N} {N}" shape-rendering="crispEdges">']
    paths: dict[str, list[str]] = {}
    for y in range(N):
        x = 0
        while x < N:
            c = im.getpixel((x, y))
            w = 1
            while x + w < N and im.getpixel((x + w, y)) == c:
                w += 1
            if c[3]:
                paths.setdefault('#%02x%02x%02x' % c[:3], []).append(f'M{x} {y}h{w}v1h-{w}z')
            x += w
    out += [f'<path fill="{c}" d="{"".join(d)}"/>' for c, d in paths.items()]
    return '\n'.join(out) + '\n</svg>\n'


framed, full = draw(True), draw(False)
up = lambda im, s: im.resize((s, s), Image.NEAREST)
up(framed, 192).save('public/icon-192.png', optimize=True)
up(framed, 512).save('public/icon-512.png', optimize=True)
up(full, 512).convert('RGB').save('public/icon-maskable-512.png', optimize=True)
up(full, 192).convert('RGB').save('public/apple-touch-icon.png', optimize=True)
open('public/favicon.svg', 'w').write(svg(framed))
