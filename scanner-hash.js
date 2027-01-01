// 01/01/2027 — "Impressão digital" da arte de uma carta, usada pelo escaneamento (scanner-teste.html) e pela
// automação que gera o índice do catálogo (scripts/indice_cartas_gerar.mjs). O MESMO código roda nos dois lados,
// para que a carta na câmera e a imagem do catálogo sejam resumidas do mesmo jeito.
//
// Entrada: os pixels RGB(A) da ÁREA DA ARTE já reduzida para 32×32.
// Saída: { p: pHash de 64 bits (16 letras hex), c: assinatura de cor (32 valores 0–255, 4×4 células × 2 proporções) }.
// - pHash: tons de cinza → DCT → os 8×8 coeficientes de baixa frequência comparados com a mediana. Aguenta bem
//   diferença de nitidez, brilho e pequenos deslocamentos.
// - Cor: em cada uma das 16 células, a proporção de vermelho e de verde no total (r/(r+g+b), g/(r+g+b)). Por ser
//   proporção, muda pouco com luz mais forte ou mais fraca.
(function (root) {
  'use strict';
  var N = 32;
  // recorte da arte dentro da carta (frações da carta inteira): pega a ilustração nos cartões comuns e, nas
  // cartas de arte total, uma parte do desenho também
  var ART = { x: 0.08, y: 0.1, w: 0.84, h: 0.4 };

  var COS = null;
  function cosTable() {
    if (COS) return COS;
    COS = new Float64Array(8 * N);
    for (var u = 0; u < 8; u++) for (var x = 0; x < N; x++) COS[u * N + x] = Math.cos(((2 * x + 1) * u * Math.PI) / (2 * N));
    return COS;
  }

  // px: Uint8(Clamped)Array com 32×32 pixels; ch = 3 (RGB) ou 4 (RGBA)
  function features(px, ch) {
    var gray = new Float64Array(N * N), i, x, y;
    for (i = 0; i < N * N; i++) gray[i] = px[i * ch] * 0.299 + px[i * ch + 1] * 0.587 + px[i * ch + 2] * 0.114;
    // DCT 2D só dos 8×8 primeiros coeficientes
    var C = cosTable(), tmp = new Float64Array(8 * N), coef = new Float64Array(64), u, v, s;
    for (u = 0; u < 8; u++) for (y = 0; y < N; y++) { s = 0; for (x = 0; x < N; x++) s += gray[y * N + x] * C[u * N + x]; tmp[u * N + y] = s; }
    for (v = 0; v < 8; v++) for (u = 0; u < 8; u++) { s = 0; for (y = 0; y < N; y++) s += tmp[u * N + y] * C[v * N + y]; coef[v * 8 + u] = s; }
    var vals = []; for (i = 1; i < 64; i++) vals.push(coef[i]);
    var sorted = vals.slice().sort(function (a, b) { return a - b; }), med = sorted[31];
    var hex = '', nib = 0;
    for (i = 0; i < 64; i++) {
      var bit = i === 0 ? 0 : (coef[i] > med ? 1 : 0);
      nib = (nib << 1) | bit;
      if ((i & 3) === 3) { hex += nib.toString(16); nib = 0; }
    }
    // cor: 4×4 células de 8×8 pixels
    var col = [];
    for (var cy = 0; cy < 4; cy++) for (var cx = 0; cx < 4; cx++) {
      var r = 0, g = 0, b = 0;
      for (y = cy * 8; y < cy * 8 + 8; y++) for (x = cx * 8; x < cx * 8 + 8; x++) { i = (y * N + x) * ch; r += px[i]; g += px[i + 1]; b += px[i + 2]; }
      var t = r + g + b || 1;
      col.push(Math.round((r / t) * 255), Math.round((g / t) * 255));
    }
    return { p: hex, c: col };
  }

  var POP = new Uint8Array(16); for (var k = 0; k < 16; k++) POP[k] = (k & 1) + ((k >> 1) & 1) + ((k >> 2) & 1) + ((k >> 3) & 1);
  function hamming(a, b) { var d = 0; for (var i = 0; i < 16; i++) d += POP[parseInt(a[i], 16) ^ parseInt(b[i], 16)]; return d; }
  // distância de 0 (idêntica) para cima; abaixo de ~0,30 costuma ser a mesma arte
  function distance(fa, fb) {
    var h = hamming(fa.p, fb.p) / 64, c = 0;
    for (var i = 0; i < 32; i++) c += Math.abs(fa.c[i] - fb.c[i]);
    c = c / (32 * 60);   // diferença típica de cor entre artes diferentes fica perto de 1
    return h + 0.35 * Math.min(1, c);
  }

  var api = { N: N, ART: ART, features: features, distance: distance, hamming: hamming };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.mdCardHash = api;
})(typeof window !== 'undefined' ? window : this);
