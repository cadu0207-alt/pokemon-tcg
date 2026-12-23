#!/usr/bin/env python3
"""
Gera as 4 esferas de captura do minigame "Pokémon Escondidos" (assets/wild/esfera-<tier>.svg).

Item 21 (23/12/2026): arte própria no lugar das pokébolas oficiais (antes vinham da PokeAPI, sprites/items).
Desenho original do MyDeck, sem a faixa do meio nem o botão central das bolas oficiais:
  pokeball   -> Esfera Broto   : esfera verde com uma folha creme (a básica)
  greatball  -> Esfera Órbita  : esfera azul com um anel claro inclinado em volta
  ultraball  -> Esfera Prisma  : gema octogonal carmim, lapidada, com brilho no centro
  masterball -> Esfera Estelar : esfera dourada com 4 raios e estrela branca (a especial, sempre captura)
Os nomes exibidos no jogo continuam os de WP_BALL_META em wild_pokemon.js.

Uso: python scripts/build_wild_esferas.py   (só biblioteca padrão; não baixa nada)
"""
import math
import os

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'wild')
INK = '#1b1a24'  # contorno escuro: dá leitura em fundo claro e escuro


def f(v):
    return ('%.2f' % v).rstrip('0').rstrip('.')


def pts(points):
    return ' '.join(f'{f(x)},{f(y)}' for x, y in points)


def svg(body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">{body}</svg>\n'


def broto():
    return svg(
        f'<circle cx="16" cy="16" r="13" fill="#2b8a40"/>'
        f'<circle cx="14.6" cy="14.6" r="11.1" fill="#45b05b"/>'
        f'<circle cx="16" cy="16" r="13" fill="none" stroke="{INK}" stroke-width="2"/>'
        f'<path d="M8.6 22.6C8.8 14.6 14.4 9 23.4 8.6C23 17.4 17.2 22.8 8.6 22.6Z" fill="#f6f0d4" stroke="{INK}" stroke-width="1.7" stroke-linejoin="round"/>'
        f'<path d="M10.4 20.8L20.6 10.6" stroke="#45b05b" stroke-width="1.6" stroke-linecap="round"/>'
        f'<ellipse cx="9.6" cy="9.4" rx="2.4" ry="1.4" transform="rotate(-40 9.6 9.4)" fill="#fff" fill-opacity=".75"/>'
    )


def orbita():
    ring = 'cx="16" cy="16" rx="14.6" ry="4.4"'
    rot = 'transform="rotate(-24 16 16)"'
    front = 'd="M1.4 16A14.6 4.4 0 0 0 30.6 16"'
    return svg(
        f'<ellipse {ring} {rot} fill="none" stroke="{INK}" stroke-width="4.6"/>'
        f'<ellipse {ring} {rot} fill="none" stroke="#dff1ff" stroke-width="2.2"/>'
        f'<circle cx="16" cy="16" r="10.6" fill="#1d5aa8"/>'
        f'<circle cx="14.9" cy="14.9" r="9" fill="#3d8be3"/>'
        f'<circle cx="16" cy="16" r="10.6" fill="none" stroke="{INK}" stroke-width="2"/>'
        f'<path {front} {rot} fill="none" stroke="{INK}" stroke-width="4.6" stroke-linecap="round"/>'
        f'<path {front} {rot} fill="none" stroke="#dff1ff" stroke-width="2.2" stroke-linecap="round"/>'
        f'<ellipse cx="11.8" cy="10.6" rx="2.2" ry="1.3" transform="rotate(-40 11.8 10.6)" fill="#fff" fill-opacity=".8"/>'
    )


def prisma():
    def octo(r, cy=16.0):
        return [(16 + r * math.cos(math.radians(22.5 + 45 * i)), cy + r * math.sin(math.radians(22.5 + 45 * i))) for i in range(8)]
    outer = octo(14)
    inner = octo(7.2, 15.2)
    # cada faceta liga 2 vértices de fora aos 2 de dentro; sombra pela posição (luz de cima à esquerda)
    shades = {0: '#c2185b', 1: '#9d1049', 2: '#8a0d3f', 3: '#a3124d', 4: '#d63a78', 5: '#ef6ea1', 6: '#f58bb5', 7: '#e0457f'}
    facets = ''.join(
        f'<polygon points="{pts([outer[i], outer[(i + 1) % 8], inner[(i + 1) % 8], inner[i]])}" fill="{shades[i]}"/>'
        for i in range(8)
    )
    star = [(16, 10.6), (17.3, 13.9), (20.6, 15.2), (17.3, 16.5), (16, 19.8), (14.7, 16.5), (11.4, 15.2), (14.7, 13.9)]
    return svg(
        facets
        + f'<polygon points="{pts(inner)}" fill="#f06a9c" stroke="#7a0b36" stroke-width=".8" stroke-opacity=".55"/>'
        + f'<polygon points="{pts(star)}" fill="#fff4f8"/>'
        + f'<polygon points="{pts(outer)}" fill="none" stroke="{INK}" stroke-width="2" stroke-linejoin="round"/>'
    )


def estelar():
    rays = ''
    for a in (0, 90, 180, 270):
        def p(r, da):
            t = math.radians(a + da)
            return (16 + r * math.sin(t), 16 - r * math.cos(t))
        rays += f'<polygon points="{pts([p(15.8, 0), p(10.9, 27), p(7, 40), p(7, -40), p(10.9, -27)])}" fill="#ffd94d" stroke="{INK}" stroke-width="1.3" stroke-linejoin="round"/>'
    star = [(16, 8.4), (17.9, 14.1), (23.6, 16), (17.9, 17.9), (16, 23.6), (14.1, 17.9), (8.4, 16), (14.1, 14.1)]
    return svg(
        '<defs><radialGradient id="g" cx=".38" cy=".34" r=".75">'
        '<stop offset="0" stop-color="#fff6c4"/><stop offset=".45" stop-color="#f7c31a"/><stop offset="1" stop-color="#b9770b"/>'
        '</radialGradient></defs>'
        + rays
        + f'<circle cx="16" cy="16" r="10.3" fill="url(#g)" stroke="{INK}" stroke-width="2"/>'
        + f'<polygon points="{pts(star)}" fill="#fffdf3" stroke="#9a5f06" stroke-width="1" stroke-linejoin="round"/>'
    )


ESFERAS = {'pokeball': broto, 'greatball': orbita, 'ultraball': prisma, 'masterball': estelar}


def main():
    os.makedirs(OUT, exist_ok=True)
    for tier, fn in ESFERAS.items():
        dest = os.path.join(OUT, f'esfera-{tier}.svg')
        with open(dest, 'w', encoding='utf-8') as fh:
            fh.write(fn())
        print(f'{os.path.relpath(dest)}  {os.path.getsize(dest)} bytes')


if __name__ == '__main__':
    main()
