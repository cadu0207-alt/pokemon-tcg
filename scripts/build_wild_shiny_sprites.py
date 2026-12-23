#!/usr/bin/env python3
"""
Gera os sprites SHINY do minigame "Pokémon Escondidos" (assets/wild/shiny/<dex>.webp), 1..151.

Mesma fonte e mesmo tamanho dos sprites normais (scripts/build_wild_sprites.py): official-artwork/shiny do
repositório PokeAPI/sprites (imagens © The Pokémon Company; o site mostra o aviso de fã). 160 px, WebP q82.

Uso:  python scripts/build_wild_shiny_sprites.py [pasta_local_com_os_png]
Sem a pasta, baixa de raw.githubusercontent.com. Com a pasta (ex.: clone esparso do PokeAPI/sprites em
sprites/pokemon/other/official-artwork/shiny), lê os PNG de lá.
"""
import io
import os
import sys
import urllib.request

from PIL import Image

RAW = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'wild', 'shiny')
SIZE = 160
QUALITY = 82


def load(dex, src_dir):
    if src_dir:
        with open(os.path.join(src_dir, f'{dex}.png'), 'rb') as f:
            return f.read()
    req = urllib.request.Request(RAW + f'{dex}.png', headers={'User-Agent': 'MyDeck sprite build'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


def main():
    src_dir = sys.argv[1] if len(sys.argv) > 1 else None
    os.makedirs(OUT, exist_ok=True)
    total = 0
    for dex in range(1, 152):
        dest = os.path.join(OUT, f'{dex}.webp')
        img = Image.open(io.BytesIO(load(dex, src_dir))).convert('RGBA').resize((SIZE, SIZE), Image.LANCZOS)
        img.save(dest, 'WEBP', quality=QUALITY, method=6)
        total += os.path.getsize(dest)
    print(f'pronto: 151 sprites shiny = {total/1024:.0f} KB em {os.path.normpath(OUT)}')


if __name__ == '__main__':
    sys.exit(main())
