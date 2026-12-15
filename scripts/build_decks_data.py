#!/usr/bin/env python3
"""Gera decks_data.js (catálogo da página Decks) a partir do repositório aberto
https://github.com/PokemonTCG/pokemon-tcg-data. Rode de novo quando sair coleção nova:

    git clone --depth 1 https://github.com/PokemonTCG/pokemon-tcg-data
    python3 scripts/build_decks_data.py caminho/para/pokemon-tcg-data
"""
import hashlib, io, json, os, sys

SERIES = {'Black & White', 'XY', 'Sun & Moon', 'Sword & Shield', 'Scarlet & Violet', 'Mega Evolution'}  # base do Expanded
SKIP_SETS = {'cel25c', 'me55c'}                                  # Classic Collection: não vale em torneio

def kind(c):
    sub = c.get('subtypes') or []
    if c['supertype'] == 'Pokémon':
        return 'PB' if 'Basic' in sub else 'P1' if 'Stage 1' in sub else 'P2' if 'Stage 2' in sub else 'PO'
    if c['supertype'] == 'Energy':
        return 'EB' if 'Basic' in sub else 'ES'
    if 'Pokémon Tool' in sub: return 'TT'
    if 'Supporter' in sub: return 'TU'
    if 'Stadium' in sub: return 'TS'
    return 'TI'

def flags(c):
    sub = c.get('subtypes') or []
    return ('a' if 'ACE SPEC' in sub or c.get('rarity') == 'ACE SPEC Rare' else '') + \
           ('r' if 'Radiant' in sub else '') + ('p' if '◇' in c['name'] else '')

def signature(c):
    """Pokémon com o mesmo nome só são 'a mesma carta' se o texto de jogo for igual."""
    if c['supertype'] != 'Pokémon': return ''
    txt = json.dumps([c.get('hp'), [a['name'] for a in c.get('abilities') or []],
                      [[a['name'], a.get('damage')] for a in c.get('attacks') or []]], ensure_ascii=False)
    return hashlib.sha1(txt.encode()).hexdigest()[:6]

def main(src):
    load = lambda p: json.load(io.open(os.path.join(src, p), encoding='utf-8'))
    out = []
    for s in sorted(load('sets/en.json'), key=lambda s: s['releaseDate']):
        if s['series'] not in SERIES or s['id'] in SKIP_SETS or s['id'].startswith('mcd'):
            continue
        path = 'cards/en/%s.json' % s['id']
        if not os.path.exists(os.path.join(src, path)):
            continue
        cards, host = [], None
        for c in load(path):
            img = (c.get('images') or {}).get('small', '')
            default = 'https://images.pokemontcg.io/%s/%s.png' % (s['id'], c['number'])
            alt = 'https://images.scrydex.com/pokemon/%s/small' % c['id']
            extra = '' if img == default else 's' if img == alt else img
            row = [c['number'], c['name'], kind(c), c.get('regulationMark') or '', flags(c), signature(c),
                   (c.get('types') or [''])[0], extra]
            while row and row[-1] == '': row.pop()
            cards.append(row)
        code = s.get('ptcgoCode') or s['id'].upper()
        out.append([s['id'], code, s['name'], s['releaseDate'].replace('/', '-'), cards])
    body = ',\n'.join(json.dumps(x, ensure_ascii=False, separators=(',', ':')) for x in out)
    dest = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'decks_data.js')
    io.open(dest, 'w', encoding='utf-8', newline='\n').write(
        '// Gerado por scripts/build_decks_data.py — não editar à mão.\n'
        '// [set, código PTCG Live, nome, lançamento, [[número, nome, tipo, marca, flags, assinatura, energia, imagem]]]\n'
        'window.MD_DECK_SETS = [\n' + body + '\n];\n')
    print(len(out), 'coleções,', sum(len(x[4]) for x in out), 'cartas,', os.path.getsize(dest) // 1024, 'KB')

if __name__ == '__main__':
    main(sys.argv[1])
