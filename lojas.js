// ================================================================
// MyDeck — Lojas & Ofertas (lojas.js)
// Aba de indicação de lojas parceiras + vitrine de ofertas rastreadas
// no Mercado Livre. O cadastro de termos de busca é restrito ao admin
// (Eduardo) — os demais usuários só veem a vitrine já pronta, com
// imagem do produto, menor preço já registrado e link de afiliado.
//
// IMPORTANTE: o Mercado Livre não tem API pública pra gerar link de
// afiliado — o "Gerador de produtos recomendados" só funciona logado,
// manualmente, dentro da Central de Afiliados e Criadores. Por isso o
// link de afiliado de cada produto é colado à mão pelo admin (campo
// affiliate_url), depois de gerado em:
// https://www.mercadolivre.com.br/l/afiliados-gere-seus-links
//
// Carregado depois de app.js — reaproveita sbClient, currentUser,
// uid() e USD_BRL já definidos lá.
// ================================================================

// ── CONFIG: admin (único que cadastra/edita termos de busca) ────
// PRIVACIDADE 18/08/2026: antes esse arquivo tinha os e-mails reais do
// Eduardo e do ajudante em texto puro — como lojas.js é baixado por
// QUALQUER visitante do site (client-side) e o repo é público no GitHub,
// isso vazava os dois e-mails pra internet inteira. A checagem agora usa
// só o UID do Supabase (que sozinho não dá acesso a nada — quem protege
// de verdade são as policies de RLS no banco, checando auth.uid()).
const ADMIN_UID = 'eb9da0ad-9877-4f17-ac5a-6f1da5eebc9b'; // dono (leiloeiro principal)
// 18/12/2026: admins completos do site vivem na tabela site_admins (is_site_admin() no banco) e são dados/tirados
// pelo próprio painel (Equipe). A tela sabe por window.__isSiteAdmin (am_i_site_admin, carregado em staff_access.js);
// aqui fica só o dono, que nunca perde o cargo. Quem protege de verdade continua sendo o banco.
const ADMIN_UIDS = [ADMIN_UID];
// EQUIPE 21/08/2026: em vez de um único UID fixo de "ajudante", a lista de
// quem enxerga a aba Admin (view-only por padrão) agora vive na tabela
// staff_access (Supabase) — gerida na própria aba Admin (staff_access.js),
// carregada de forma assíncrona em window.__isStaffMember/__staffPerms
// assim que a pessoa loga (ver hookStaffAccess em staff_access.js).
// isAdmin() continua true pra quem está em staff_access, mas NÃO pode
// salvar/editar/excluir nada por padrão — isso é gated por isAdminEditor()
// (só Eduardo) ou por hasPerm('area') pra quem ganhou aquela permissão
// específica (ver staff_access.js). As policies de RLS no Supabase também
// checam a permissão por dentro (staff_access_setup.sql), então mesmo que
// algum botão escape da checagem no front, o banco recusa.
function isAdmin() {
  return ADMIN_UIDS.indexOf(uid()) !== -1 || window.__isSiteAdmin === true || window.__isStaffMember === true;
}
// Admin "de verdade": pode salvar/editar/excluir QUALQUER coisa. Só o Eduardo.
function isAdminEditor() {
  return ADMIN_UIDS.indexOf(uid()) !== -1 || window.__isSiteAdmin === true;
}
// Admin só-leitura pura: vê tudo, não tem nenhuma permissão de edição.
function isAdminViewer() {
  return isAdmin() && !isAdminEditor() && (typeof hasPerm !== 'function' || window.__staffPerms.length === 0);
}

// Link da Central de Afiliados do Mercado Livre (gerador manual de links)
const ML_AFFILIATE_TOOL_URL = 'https://www.mercadolivre.com.br/l/afiliados-gere-seus-links';

// Edge Function (Supabase) que faz a busca autenticada no catálogo do ML.
// Existe porque /products/{id} e /products/{id}/items exigem token OAuth —
// e esse token não pode ficar no JS público, então quem chama a API de
// verdade é a function (server-side), não o navegador.
const ML_CATALOG_FN_URL = SUPABASE_URL + '/functions/v1/ml-catalog';

function extractCatalogId(input) {
  const trimmed = (input || '').trim();
  const pathMatch = trimmed.match(/\/p\/MLB-?(\d{6,})/i);
  if (pathMatch) return 'MLB' + pathMatch[1];
  const bareMatch = trimmed.match(/^MLB-?(\d{6,})$/i);
  if (bareMatch) return 'MLB' + bareMatch[1];
  return null;
}

async function fetchCatalogPreview(catalogIdOrLink) {
  const catalogId = extractCatalogId(catalogIdOrLink);
  if (!catalogId) return { ok: false, error: 'Link/ID de catálogo inválido. Use o formato .../p/MLB1234567 ou MLB1234567.' };
  try {
    const res = await fetch(ML_CATALOG_FN_URL + '?catalogId=' + encodeURIComponent(catalogId), {
      headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY }
    });
    return await res.json();
  } catch (e) {
    return { ok: false, error: 'Falha ao chamar a busca de catálogo: ' + e.message };
  }
}

// ── CONFIG: lojas parceiras ─────────────────────────────────────
const STORES = [
  // 15/10/2026: só a TOYBOX fica na lista (as demais lojas indicadas foram retiradas a pedido do Eduardo).
  // shop:true = a loja tem vitrine própria dentro do MyDeck (aba "Loja Toybox", mk_store.js).
  {
    name: 'TOYBOX Artes 3D',
    city: 'José Bonifácio · SP',
    logo: 'https://toyboxtcg.netlify.app/assets/logo.jpeg',
    tiktok: 'https://www.tiktok.com/@toyboxtcg',
    instagram: 'https://www.instagram.com/toybox_colecionaveis/',
    whatsapp: 'https://wa.me/5517991620996',
    color: '#0e7898',
    tag: '⭐ Loja parceira',
    shop: true
  }
];

function mlSearchUrl(term) {
  return 'https://lista.mercadolivre.com.br/' + encodeURIComponent(term).replace(/%20/g, '-');
}

function fmtBRLLoja(v) {
  return (+v || 0).toFixed(2).replace('.', ',');
}

function copyToClipboard(text, btn) {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).then(() => {
      if (btn) { const old = btn.textContent; btn.textContent = '✓ Copiado'; setTimeout(() => btn.textContent = old, 1400); }
    }).catch(() => {});
  }
}

// ── DATA: termos de busca (Supabase) — leitura pública, escrita admin ──
async function loadSearchTerms() {
  if (!sbClient) return [];
  const { data, error } = await withTimeout(
    sbClient.from('ml_search_terms').select('*').eq('active', true)
      .order('featured', { ascending: false }).order('created_at', { ascending: false }),
    10000, 'ml_search_terms'
  );
  if (error) { console.error('loadSearchTerms', error); return []; }
  return data || [];
}

async function addSearchTerm(linkOrId, label, collection) {
  if (!hasPerm('lojas') || !linkOrId.trim()) return;
  const preview = await fetchCatalogPreview(linkOrId);
  if (!preview.ok) { alert('Não consegui cadastrar: ' + preview.error); return; }

  const finalLabel = (label || '').trim() || preview.name || preview.catalogId;
  const { data, error } = await sbClient
    .from('ml_search_terms')
    .insert({
      user_id: uid(),
      term: preview.name || preview.catalogId,
      label: finalLabel,
      catalog_product_id: preview.catalogId,
      image_url: preview.image || null,
      collection: (collection || '').trim() || null
    })
    .select()
    .single();
  if (error) { alert('Erro ao salvar produto: ' + error.message); return; }

  if (preview.lowestPrice != null) await insertCatalogPriceRecord(data.id, preview);
  renderLojas();
}

async function saveCollection(id) {
  if (!hasPerm('lojas')) return;
  const input = document.getElementById('coll-' + id);
  if (!input) return;
  const val = input.value.trim();
  const { error } = await sbClient.from('ml_search_terms').update({ collection: val || null }).eq('id', id);
  if (error) { alert('Erro ao salvar coleção: ' + error.message); return; }
  renderLojas();
}

async function removeSearchTerm(id) {
  if (!isAdminEditor()) return;
  await sbClient.from('ml_search_terms').delete().eq('id', id);
  renderLojas();
}

// 21/10/2026: avisos de promoção — escopo (todas as promoções ou só os produtos marcados) e marcação por produto.
// Regra do aviso (banco, ml_check_deals): preço parado por mais de 24 h não é promoção; só volta a ser se o preço baixar.
async function loadDealScope() {
  try { const { data, error } = await sbClient.rpc('ml_get_deal_scope'); return error ? 'all' : (data || 'all'); } catch (e) { return 'all'; }
}
async function saveDealScope(scope) {
  if (!isAdminEditor()) return;
  const { error } = await sbClient.rpc('ml_set_deal_scope', { p_scope: scope });
  if (error) { alert('Não consegui salvar: ' + error.message); return; }
  renderAdminPanel();
}
async function toggleDealWatch(id, current) {
  if (!isAdminEditor()) return;
  const { error } = await sbClient.from('ml_search_terms').update({ deal_watch: !current }).eq('id', id);
  if (error) { alert('Erro ao salvar: ' + error.message); return; }
  renderAdminPanel();
}
window.saveDealScope = saveDealScope; window.toggleDealWatch = toggleDealWatch;

async function toggleFeatured(id, current) {
  if (!hasPerm('lojas')) return;
  await sbClient.from('ml_search_terms').update({ featured: !current }).eq('id', id);
  renderLojas();
}

// Nº de boosters do produto (só preencha quando tiver certeza): a tela mostra o valor por booster.
async function saveBoosters(id) {
  if (!isAdminEditor()) return;
  const input = document.getElementById('boost-' + id);
  if (!input) return;
  const n = parseInt(input.value, 10);
  if (input.value.trim() && !(n >= 1 && n <= 100)) { alert('Informe um número de 1 a 100 (ou deixe em branco).'); return; }
  const { error } = await sbClient.from('ml_search_terms').update({ boosters: input.value.trim() ? n : null, boosters_estimado: false, boosters_nota: input.value.trim() ? 'Informado pelo admin' : null }).eq('id', id);
  if (error) { alert('Erro ao salvar boosters: ' + error.message); return; }
  renderLojas();
}
window.saveBoosters = saveBoosters;

async function saveAffiliateUrl(id) {
  if (!isAdminEditor()) return;
  const input = document.getElementById('aff-' + id);
  if (!input) return;
  const val = input.value.trim();
  const { error } = await sbClient.from('ml_search_terms').update({ affiliate_url: val || null }).eq('id', id);
  if (error) { alert('Erro ao salvar link de afiliado: ' + error.message); return; }
  renderLojas();
}

async function loadPriceHistory(termId) {
  if (!sbClient) return [];
  // Pega os registros mais RECENTES (desc + limit) e depois inverte pra
  // ordem cronológica — antes pegava os mais ANTIGOS (asc + limit), então
  // depois de ~2,5 dias de cron horário os preços de ontem/hoje ficavam
  // de fora e "menor preço já registrado" comparava só dados velhos.
  const { data, error } = await withTimeout(
    sbClient.from('ml_price_history').select('*').eq('term_id', termId)
      .order('found_at', { ascending: false }).limit(500),
    10000, 'ml_price_history'
  );
  if (error) { console.error('loadPriceHistory', error); return []; }
  return (data || []).slice().reverse();
}

async function insertCatalogPriceRecord(termId, preview) {
  if (!sbClient || preview.lowestPrice == null) return;
  const row = {
    term_id: termId,
    ml_item_id: preview.catalogId,
    title: preview.name || preview.catalogId,
    price: preview.lowestPrice,
    currency: 'BRL',
    url: preview.lowestPriceUrl || preview.catalogUrl,
    thumbnail: preview.image || null,
    seller: preview.sellersCount ? preview.sellersCount + ' vendedores' : ''
  };
  const { error } = await sbClient.from('ml_price_history').insert([row]);
  if (error) console.error('insertCatalogPriceRecord', error);
}

// ── Blindagem: uma query travada (lock no banco, rede lenta etc.)
// não pode congelar a aba inteira de Lojas & Ofertas. Qualquer leitura
// que passar do prazo aqui é tratada como "sem dados" em vez de travar
// o await pra sempre.
function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => {
      console.error('[lojas] timeout (' + ms + 'ms) em: ' + label);
      resolve({ data: null, error: { message: 'timeout' } });
    }, ms))
  ]);
}

// ── DATA: cupons (leitura pública) ──────────────────────────────
async function loadCoupons() {
  if (!sbClient) return [];
  const { data, error } = await withTimeout(
    sbClient.from('ml_coupons').select('*').eq('active', true).order('created_at', { ascending: false }),
    10000, 'ml_coupons'
  );
  if (error) { console.error('loadCoupons', error); return []; }
  return data || [];
}

function couponForTerm(coupons, termId) {
  return coupons.find(c => c.term_id === termId) || null;
}

// ── CUPONS POR REGRA GERAL ───────────────────────────────────────
// Em vez de vincular um cupom testado a um produto por vez, o admin
// cadastra a regra do cupom (código, %/R$, compra mínima, teto de
// desconto) UMA vez, e ela é aplicada automaticamente em qualquer
// produto rastreado cujo preço bata as condições.
async function loadCouponRules() {
  if (!sbClient) return [];
  const { data, error } = await withTimeout(
    sbClient.from('ml_coupon_rules').select('*').eq('active', true).order('created_at', { ascending: false }),
    10000, 'ml_coupon_rules'
  );
  if (error) { console.error('loadCouponRules', error); return []; }
  return data || [];
}

// Calcula o desconto de UMA regra pra um preço — retorna null se a
// regra não se aplica (preço abaixo da compra mínima, ou expirada).
function ruleDiscountForPrice(rule, price) {
  if (rule.valid_until && new Date(rule.valid_until) < new Date()) return null;
  if (rule.min_purchase != null && price < +rule.min_purchase) return null;
  const value = +rule.discount_value;
  let discount = rule.discount_type === 'percent' ? price * (value / 100) : value;
  if (rule.max_discount != null) discount = Math.min(discount, +rule.max_discount);
  discount = Math.min(discount, price); // nunca passa do preço original
  return discount > 0 ? discount : null;
}

// Entre todas as regras ativas, acha a que dá o MAIOR desconto pra esse preço.
function bestRuleForPrice(rules, price) {
  let best = null, bestDiscount = 0;
  for (const rule of rules) {
    const d = ruleDiscountForPrice(rule, price);
    if (d != null && d > bestDiscount) { best = rule; bestDiscount = d; }
  }
  return best ? { rule: best, discount: bestDiscount, finalPrice: price - bestDiscount } : null;
}

async function saveCouponRule(existingId) {
  if (!hasPerm('lojas')) return;
  const code = document.getElementById('rule-code').value.trim();
  const type = document.getElementById('rule-type').value;
  const value = parseFloat(document.getElementById('rule-value').value);
  const minPurchase = parseFloat(document.getElementById('rule-min').value);
  const maxDiscount = parseFloat(document.getElementById('rule-max').value);
  const validUntil = document.getElementById('rule-until').value;
  if (!code || isNaN(value) || value <= 0) {
    alert('Preencha o código do cupom e um valor de desconto válido.');
    return;
  }
  const row = {
    code,
    discount_type: type,
    discount_value: value,
    min_purchase: isNaN(minPurchase) ? null : minPurchase,
    max_discount: isNaN(maxDiscount) ? null : maxDiscount,
    valid_until: validUntil || null,
    active: true
  };
  const { error } = existingId
    ? await sbClient.from('ml_coupon_rules').update(row).eq('id', existingId)
    : await sbClient.from('ml_coupon_rules').insert(row);
  if (error) { alert('Erro ao salvar regra de cupom: ' + error.message); return; }
  renderLojas();
}

async function removeCouponRule(id) {
  if (!isAdminEditor()) return;
  await sbClient.from('ml_coupon_rules').delete().eq('id', id);
  renderLojas();
}

async function toggleCouponRule(id, current) {
  if (!hasPerm('lojas')) return;
  await sbClient.from('ml_coupon_rules').update({ active: !current }).eq('id', id);
  renderLojas();
}

// ── INTEGRAÇÃO: preço real pro Preço Justo / Simulador ──────────
// Exposta globalmente porque ev_calculator.js (Preço Justo) chama isso
// direto — mesmo carregando antes de lojas.js no <head>, essa função só
// é de fato CHAMADA depois (quando o usuário abre a aba), quando lojas.js
// já rodou e já definiu window.mydeckGetRealPrice.
async function saveProductKey(termId) {
  if (!hasPerm('lojas')) return;
  const sel = document.getElementById('pkey-' + termId);
  if (!sel) return;
  const val = sel.value || null;
  const { error } = await sbClient.from('ml_search_terms').update({ product_key: val }).eq('id', termId);
  if (error) alert('Erro ao vincular produto: ' + error.message);
}

function productKeyOptionsHtml(selected) {
  const catalog = (typeof CATALOG !== 'undefined') ? CATALOG : [];
  let html = '<option value="">— nenhum —</option>';
  let lastGrupo = null;
  catalog.forEach(p => {
    if (p.grupo !== lastGrupo) {
      if (lastGrupo !== null) html += '</optgroup>';
      html += '<optgroup label="' + p.grupo + '">';
      lastGrupo = p.grupo;
    }
    html += '<option value="' + p.id + '"' + (p.id === selected ? ' selected' : '') + '>' + p.nome + '</option>';
  });
  if (lastGrupo !== null) html += '</optgroup>';
  return html;
}

window.mydeckGetRealPrice = async function(productKey) {
  if (!sbClient || !productKey) return null;
  const { data: term, error: e1 } = await sbClient
    .from('ml_search_terms')
    .select('id, affiliate_url, catalog_product_id')
    .eq('product_key', productKey)
    .eq('active', true)
    .limit(1)
    .maybeSingle();
  if (e1 || !term) return null;
  // 17/10/2026: antes devolvia o MENOR preço de TODO o histórico — um anúncio errado antigo (ME05 Display a R$ 19,90,
  // com mediana de R$ 360) virava o "preço real" e a calculadora dava "compra imediata". Agora: só os últimos 7 dias e
  // sem outliers (abaixo de 50% da mediana da janela). Sem dado recente = null (a calculadora volta ao preço de tabela).
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const { data: rows, error: e2 } = await sbClient
    .from('ml_price_history')
    .select('price, found_at')
    .eq('term_id', term.id)
    .gte('found_at', since)
    .order('price', { ascending: true })
    .limit(500);
  if (e2 || !rows || !rows.length) return null;
  const pick = mydeckPickRealPrice(rows);
  if (pick) Object.assign(pick, mydeckRealPriceLink(term));
  return pick;
};

// Link pra ver o produto no ML: o de afiliado do cadastro, se houver; senão a página de catálogo do ML.
// Só https (nada de javascript:/data:). `affiliate` avisa a tela pra mostrar o aviso de link de afiliado.
function mydeckRealPriceLink(term) {
  const aff = term && typeof term.affiliate_url === 'string' && /^https:\/\//i.test(term.affiliate_url) ? term.affiliate_url : null;
  if (aff) return { url: aff, affiliate: true };
  const id = term && typeof term.catalog_product_id === 'string' && /^MLB\d+$/.test(term.catalog_product_id) ? term.catalog_product_id : null;
  return id ? { url: 'https://www.mercadolivre.com.br/p/' + id, affiliate: false } : { url: null, affiliate: false };
}

// rows ordenadas por preço crescente → o menor preço que não seja outlier (< 50% da mediana)
function mydeckPickRealPrice(rows) {
  if (!rows || !rows.length) return null;
  const mid = Math.floor(rows.length / 2);
  const median = rows.length % 2 ? +rows[mid].price : (+rows[mid - 1].price + +rows[mid].price) / 2;
  const best = rows.find(r => +r.price >= median * 0.5);
  return best ? { price: +best.price, updatedAt: best.found_at } : null;
}

// 17/10/2026 (Preço Justo): preço real (menor dos últimos 7 dias, sem outliers) de VÁRIOS termos de uma vez.
// Recebe linhas de ml_search_terms (precisa de id; affiliate_url/catalog_product_id viram o link) e devolve
// { term_id: {price, updatedAt, url, affiliate} }. Duas consultas no total, em vez de duas por produto.
async function mydeckPricesByTerm(terms) {
  const out = {};
  if (!sbClient || !terms || !terms.length) return out;
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  // O PostgREST devolve no máximo 1000 linhas por chamada (e 14 produtos × ~78 leituras em 7 dias já passam disso):
  // sem paginar, as linhas de maior preço eram cortadas e produtos inteiros (ex.: ETB ME02) sumiam do resultado.
  const rows = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await sbClient.from('ml_price_history').select('id, term_id, price, found_at')
      .in('term_id', terms.map(t => t.id)).gte('found_at', since)
      .order('price', { ascending: true }).order('id', { ascending: true }).range(from, from + 999);
    if (error) return out;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  terms.forEach(t => {
    const p = mydeckPickRealPrice(rows.filter(r => r.term_id === t.id));
    if (p) out[t.id] = Object.assign(p, mydeckRealPriceLink(t));
  });
  return out;
}

// todos os produtos ligados ao catálogo do Preço Justo — { product_key: {price, updatedAt, url, affiliate} }
window.mydeckGetAllRealPrices = async function() {
  if (!sbClient) return {};
  const { data: terms, error } = await sbClient.from('ml_search_terms').select('id, product_key, affiliate_url, catalog_product_id').eq('active', true).not('product_key', 'is', null);
  if (error || !terms || !terms.length) return {};
  const byTerm = await mydeckPricesByTerm(terms);
  const out = {};
  terms.forEach(t => { if (byTerm[t.id]) out[t.product_key] = byTerm[t.id]; });
  return out;
};

// Celebração 30 Anos & cia: termos com preço sugerido do fabricante (msrp) — usado pelo Preço Justo pra mostrar
// o ágio do ML sobre o preço oficial. Devolve [{ term, price: {…} | null }].
window.mydeckGetMsrpProducts = async function() {
  if (!sbClient) return [];
  const { data: terms, error } = await sbClient.from('ml_search_terms')
    .select('id, term, label, collection, msrp, release_date, affiliate_url, catalog_product_id')
    .eq('active', true).not('msrp', 'is', null).order('msrp', { ascending: true });
  if (error || !terms || !terms.length) return [];
  const byTerm = await mydeckPricesByTerm(terms);
  return terms.map(t => ({ term: t, price: byTerm[t.id] || null }));
};

function applyCouponDiscount(price, coupon) {
  if (!coupon || !coupon.discount_type || coupon.discount_value == null) return null;
  const value = +coupon.discount_value;
  if (coupon.discount_type === 'percent') return Math.max(0, price * (1 - value / 100));
  if (coupon.discount_type === 'fixed') return Math.max(0, price - value);
  return null;
}

async function saveProductCoupon(termId) {
  if (!hasPerm('lojas')) return;
  const codeEl = document.getElementById('cupom-code-' + termId);
  const typeEl = document.getElementById('cupom-type-' + termId);
  const valueEl = document.getElementById('cupom-value-' + termId);
  const code = codeEl.value.trim();
  const discountType = typeEl.value;
  const discountValue = parseFloat(valueEl.value);
  if (!code || isNaN(discountValue) || discountValue <= 0) {
    alert('Preencha o código do cupom e um valor de desconto válido.');
    return;
  }
  const discountLabel = discountType === 'percent' ? discountValue + '% OFF' : 'R$ ' + fmtBRLLoja(discountValue) + ' OFF';

  const coupons = await loadCoupons();
  const existing = couponForTerm(coupons, termId);
  const row = {
    term_id: termId,
    code,
    description: 'Cupom exclusivo testado neste produto',
    discount: discountLabel,
    discount_type: discountType,
    discount_value: discountValue,
    source: 'manual',
    active: true
  };
  const { error } = existing
    ? await sbClient.from('ml_coupons').update(row).eq('id', existing.id)
    : await sbClient.from('ml_coupons').insert(row);
  if (error) { alert('Erro ao salvar cupom: ' + error.message); return; }
  renderLojas();
}

async function removeProductCoupon(couponId) {
  if (!isAdminEditor()) return;
  await sbClient.from('ml_coupons').delete().eq('id', couponId);
  renderLojas();
}

// ── BUSCA EM LOTE: atualiza todos os produtos rastreados de uma vez ──
// Botão manual pro admin — evita ter que clicar "Buscar agora" produto
// por produto. Roda em sequência (não em paralelo) com uma pequena
// pausa entre chamadas pra não sobrecarregar a Edge Function/API do ML.
async function refreshAllTerms() {
  if (!hasPerm('lojas')) return;
  const btn = document.getElementById('btn-refresh-all');
  const statusEl = document.getElementById('refresh-all-status');
  const terms = await loadSearchTerms();
  if (!terms.length) return;

  if (btn) { btn.disabled = true; }
  let ok = 0, fail = 0;
  for (let i = 0; i < terms.length; i++) {
    const t = terms[i];
    if (statusEl) statusEl.textContent = 'Atualizando ' + (i + 1) + '/' + terms.length + ': ' + (t.label || t.term) + '...';
    try {
      const preview = await fetchCatalogPreview(t.catalog_product_id || t.term);
      if (preview.ok && preview.lowestPrice != null) {
        await insertCatalogPriceRecord(t.id, preview);
        if (preview.image && preview.image !== t.image_url) {
          await sbClient.from('ml_search_terms').update({ image_url: preview.image }).eq('id', t.id);
        }
        ok++;
      } else {
        fail++;
      }
    } catch (e) {
      fail++;
    }
    await new Promise(r => setTimeout(r, 700)); // pausa entre chamadas
  }
  if (statusEl) statusEl.textContent = '✅ Atualizado: ' + ok + ' produto(s)' + (fail ? ' · ⚠️ ' + fail + ' falharam' : '') + '.';
  if (btn) { btn.disabled = false; }
  renderLojas();
}

// ── BUSCA no catálogo do Mercado Livre (via Edge Function) — admin ──
async function runSearchForTerm(termObj, containerEl) {
  if (!hasPerm('lojas')) return;
  const label = termObj.label || termObj.term;
  containerEl.innerHTML = '<div class="ml-loading">🔎 Buscando vendedores para "' + label + '"...</div>';

  const preview = await fetchCatalogPreview(termObj.catalog_product_id || termObj.term);
  if (!preview.ok) {
    containerEl.innerHTML = '<div class="ml-loading">⚠️ ' + preview.error + '</div>';
    return;
  }
  if (!preview.sellersCount) {
    containerEl.innerHTML = '<div class="ml-loading">Nenhum vendedor encontrado agora para "' + label + '".</div>';
    return;
  }

  await insertCatalogPriceRecord(termObj.id, preview);
  if (preview.image && preview.image !== termObj.image_url) {
    await sbClient.from('ml_search_terms').update({ image_url: preview.image }).eq('id', termObj.id);
  }

  const rows = preview.sellers.slice(0, 6).map(s => (
    '<div class="ml-admin-result">' +
      '<div class="ml-admin-result-info">' +
        '<div class="ml-result-title">Vendedor #' + s.seller_id + (s.free_shipping ? ' · frete grátis' : '') + '</div>' +
        '<div class="ml-result-price">R$ ' + fmtBRLLoja(s.price) + '</div>' +
      '</div>' +
    '</div>'
  )).join('');
  containerEl.innerHTML =
    '<div class="ml-loading">✅ ' + preview.sellersCount + ' vendedores encontrados — menor preço agora: R$ ' + fmtBRLLoja(preview.lowestPrice) + '</div>' +
    '<div class="ml-admin-results">' + rows + '</div>' +
    '<div class="ml-admin-hint">Copie o link do catálogo (' +
      '<button class="btn-mini" onclick="copyToClipboard(' + JSON.stringify(preview.catalogUrl) + ', this)">📋 Copiar link</button>' +
      '), cole em <a href="' + ML_AFFILIATE_TOOL_URL + '" target="_blank" rel="noopener">Central de Afiliados → Gerador de links</a>, e cole o link meli.la gerado no campo "Link de afiliado" abaixo.</div>';
  renderShowcaseSection();
}

// ── RENDER: cartão de loja ───────────────────────────────────────
function renderStoreCard(s) {
  const links = [];
  if (s.tiktok) links.push('<a href="' + s.tiktok + '" target="_blank" rel="noopener">🎵 TikTok</a>');
  if (s.instagram) links.push('<a href="' + s.instagram + '" target="_blank" rel="noopener">📸 Instagram</a>');
  if (s.whatsapp) links.push('<a href="' + s.whatsapp + '" target="_blank" rel="noopener">💬 WhatsApp</a>');
  const linksHtml = links.length ? links.join(' &nbsp;·&nbsp; ') : '<span style="opacity:.5">links em breve</span>';
  return (
    '<div class="store-card" style="--store-color:' + s.color + '">' +
      (s.logo ? '<img class="store-logo" src="' + s.logo + '" alt="' + s.name + '">' : '<div class="store-logo store-logo-fallback">🛍️</div>') +
      '<div class="store-info">' +
        '<div class="store-tag">' + s.tag + '</div>' +
        '<div class="store-name">' + s.name + '</div>' +
        (s.city ? '<div class="store-city">📍 ' + s.city + '</div>' : '') +
        '<div class="store-links">' + linksHtml + '</div>' +
      '</div>' +
    '</div>'
  );
}

// ── RENDER: vitrine pública de produtos rastreados ──────────────
function bestRecord(history) {
  if (!history.length) return null;
  return history.reduce((min, r) => (+r.price < +min.price ? r : min), history[0]);
}
function latestRecord(history) {
  return history.length ? history[history.length - 1] : null;
}
function computePriceStats(history) {
  const prices = (history || [])
    .map(r => +r.price)
    .filter(p => Number.isFinite(p) && p > 0)
    .sort((a, b) => a - b);
  if (!prices.length) return null;
  const n = prices.length;
  const sum = prices.reduce((a, b) => a + b, 0);
  const avg = sum / n;
  const median = n % 2 === 1 ? prices[(n - 1) / 2] : (prices[n / 2 - 1] + prices[n / 2]) / 2;
  return { min: prices[0], max: prices[n - 1], avg, median, count: n };
}

// ── SISTEMA DE DESTAQUES AUTOMÁTICO ─────────────────────────────
// "Desconto real" de um produto = o quanto o preço mais recente está
// abaixo da MEDIANA do próprio histórico dele (não comparado a outros
// produtos — cada um só compete com o próprio passado). Precisa de
// pelo menos 2 registros de preço pra fazer sentido (senão não há
// "normal" pra comparar) — com só 1 registro, retorna null e o produto
// não entra no ranking por desconto até o cron rodar mais vezes.
function computeDealScore(history) {
  const stats = computePriceStats(history);
  if (!stats || stats.count < 2) return null;
  const latest = latestRecord(history);
  if (!latest) return null;
  const current = +latest.price;
  if (!Number.isFinite(current) || current <= 0) return null;
  const basis = stats.median || stats.avg;
  if (!basis) return null;
  return (basis - current) / basis; // >0 = mais barato que o normal agora; <0 = mais caro
}

// Fisher-Yates — usado pra embaralhar os produtos que não entraram
// no top de desconto (a partir do 10º), pra não sempre mostrar os
// mesmos produtos "de baixo" na mesma ordem.
function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  }
  return arr;
}

function renderProductCard(term, history, featured, coupon, rules, dealScore) {
  const best = bestRecord(history);
  const latest = latestRecord(history);
  const label = term.label || term.term;
  const linkUrl = term.affiliate_url || (best ? best.url : null);

  const collectionAttr = ' data-collection="' + (term.collection || '').replace(/"/g, '&quot;') + '"';
  const scoreAttr = ' data-deal-score="' + (dealScore == null ? '' : dealScore) + '"';

  if (!best) {
    return (
      '<div class="product-card' + (featured ? ' product-card-featured' : '') + '"' + collectionAttr + scoreAttr + '>' +
        '<div class="product-img product-img-empty">📦</div>' +
        '<div class="product-info">' +
          '<div class="product-name">' + label + '</div>' +
          '<div class="product-empty-note">Ainda sem preços registrados — em breve.</div>' +
        '</div>' +
      '</div>'
    );
  }

  const updatedStr = latest && latest.found_at ? new Date(latest.found_at).toLocaleDateString('pt-BR') : '';
  const imgSrc = term.image_url || best.thumbnail;

  // Compara o cupom vinculado direto ao produto (manual) com a melhor
  // regra geral aplicável ao preço — usa o que der mais desconto.
  const productCouponDiscount = coupon ? applyCouponDiscount(+best.price, coupon) : null;
  const ruleMatch = (rules && rules.length) ? bestRuleForPrice(rules, +best.price) : null;

  let discounted = null, badgeCode = null, badgeLabel = null;
  const productSaved = productCouponDiscount != null ? (+best.price - productCouponDiscount) : null;
  if (productSaved != null && (!ruleMatch || productSaved <= ruleMatch.finalPrice)) {
    discounted = productSaved;
    badgeCode = coupon.code;
    badgeLabel = coupon.discount || '';
  } else if (ruleMatch) {
    discounted = ruleMatch.finalPrice;
    badgeCode = ruleMatch.rule.code;
    const r = ruleMatch.rule;
    badgeLabel = r.discount_type === 'percent' ? (+r.discount_value) + '% OFF' : 'R$ ' + fmtBRLLoja(r.discount_value) + ' OFF';
  }

  const stats = computePriceStats(history);
  const statsHtml = (stats && stats.count > 1)
    ? (
        '<div class="product-stats">' +
          '<div class="product-stat"><span class="product-stat-lbl">Menor</span><span class="product-stat-val">R$ ' + fmtBRLLoja(stats.min) + '</span></div>' +
          '<div class="product-stat"><span class="product-stat-lbl">Mediana</span><span class="product-stat-val">R$ ' + fmtBRLLoja(stats.median) + '</span></div>' +
          '<div class="product-stat"><span class="product-stat-lbl">Média</span><span class="product-stat-val">R$ ' + fmtBRLLoja(stats.avg) + '</span></div>' +
          '<div class="product-stat"><span class="product-stat-lbl">Maior</span><span class="product-stat-val">R$ ' + fmtBRLLoja(stats.max) + '</span></div>' +
        '</div>'
      )
    : '';

  const priceHtml = discounted != null
    ? (
        '<div class="product-price product-price-with-coupon">' +
          '<span class="product-price-old">R$ ' + fmtBRLLoja(best.price) + '</span>' +
          '<span class="product-price-new">R$ ' + fmtBRLLoja(discounted) + '</span>' +
        '</div>' +
        '<div class="product-coupon-badge">🎟️ Cupom <code>' + badgeCode + '</code> · ' + badgeLabel + '</div>'
      )
    : '<div class="product-price">R$ ' + fmtBRLLoja(best.price) + '</div>';
  return (
    '<a class="product-card' + (featured ? ' product-card-featured' : '') + '"' + collectionAttr + scoreAttr + ' href="' + linkUrl + '" target="_blank" rel="noopener' + (term.affiliate_url ? ' sponsored' : '') + '" onclick="if(typeof logProductRedirect===\'function\')logProductRedirect(' + term.id + ')">' +
      (featured ? '<div class="product-badge">🔥 OFERTA IMPERDÍVEL</div>' : '') +
      '<img class="product-img" src="' + imgSrc + '" alt="' + label + '" loading="lazy" decoding="async">' +
      '<div class="product-info">' +
        '<div class="product-name">' + label + '</div>' +
        priceHtml +
        '<div class="product-note">menor preço já registrado' + (updatedStr ? ' · atualizado ' + updatedStr : '') + '</div>' +
        '<div class="product-note-warn">💡 Se o preço na página não bater, veja "Outras opções de compra"/"Mais vendedores" ao lado do produto — o valor listado costuma estar lá.</div>' +
        statsHtml +
      '</div>' +
    '</a>'
  );
}

// Filtro por coleção (Caos Ascendente, Inglês etc.) — 100% client-side:
// já temos todos os cards renderizados no DOM, então filtrar é só
// mostrar/esconder por data-collection, sem nova consulta ao banco.
function renderCollectionFilterBar(terms) {
  const set = new Set();
  terms.forEach(function(t) { if (t.collection) set.add(t.collection); });
  if (!set.size) return '';
  const options = Array.from(set).sort();
  const chips = ['<button class="filter-chip filter-chip-active" data-filter="" onclick="filterLojasByCollection(\'\', this)">Todos</button>']
    .concat(options.map(function(c) {
      return '<button class="filter-chip" data-filter="' + c.replace(/"/g, '&quot;') + '" onclick="filterLojasByCollection(\'' + c.replace(/'/g, "\\'") + '\', this)">' + c + '</button>';
    }));
  return '<div class="collection-filter-bar">' + chips.join('') + '</div>';
}

function filterLojasByCollection(collection, btn) {
  const bar = btn ? btn.closest('.collection-filter-bar') : null;
  if (bar) {
    bar.querySelectorAll('.filter-chip').forEach(function(el) { el.classList.remove('filter-chip-active'); });
    btn.classList.add('filter-chip-active');
  }
  document.querySelectorAll('#lojas-showcase .product-card').forEach(function(card) {
    const match = !collection || card.getAttribute('data-collection') === collection;
    card.classList.toggle('product-card-hidden', !match);
  });
  // Some seção some se nenhum card dela sobreviveu ao filtro.
  document.querySelectorAll('#lojas-showcase .products-grid').forEach(function(grid) {
    const visible = grid.querySelectorAll('.product-card:not(.product-card-hidden)').length;
    const title = grid.previousElementSibling;
    const hide = visible === 0;
    grid.classList.toggle('products-grid-hidden', hide);
    if (title && title.classList.contains('sec-title')) title.classList.toggle('products-grid-hidden', hide);
  });
}

async function renderShowcaseSection() {
  const holder = document.getElementById('lojas-showcase');
  if (!holder) return;
  const terms = await loadSearchTerms();
  if (!terms.length) {
    holder.innerHTML = '<div class="ml-loading">Nenhuma oferta cadastrada ainda.</div>';
    return;
  }
  const [histories, coupons, rules] = await Promise.all([
    Promise.all(terms.map(t => loadPriceHistory(t.id))),
    loadCoupons(),
    loadCouponRules()
  ]);
  const featuredCards = [];
  const normalCards = [];
  terms.forEach((t, i) => {
    const html = renderProductCard(t, histories[i], !!t.featured, couponForTerm(coupons, t.id), rules);
    if (t.featured) featuredCards.push(html); else normalCards.push(html);
  });

  let html = '<div class="ml-price-warning">⚠️ Os preços aqui mostram sempre o <strong>menor valor encontrado entre todos os vendedores</strong> do produto no Mercado Livre — mesmo que esse vendedor tenha poucas vendas ou pouca reputação ainda. Antes de comprar, confira a avaliação e o histórico do vendedor na página do anúncio. Preços são atualizados a cada hora — mudanças recentes no ML podem levar até 1h pra aparecer aqui.</div>';
  html += renderCollectionFilterBar(terms);
  if (featuredCards.length) {
    html += '<div class="sec-title" style="margin-top:8px">🔥 Ofertas em Destaque</div>';
    html += '<div class="products-grid products-grid-featured">' + featuredCards.join('') + '</div>';
  }
  html += '<div class="sec-title" style="margin-top:24px">🛒 Ofertas Rastreadas · Mercado Livre</div>';
  html += '<div class="products-grid">' + (normalCards.join('') || '<div class="ml-loading">Nenhuma outra oferta cadastrada.</div>') + '</div>';

  holder.innerHTML = html;
}

// ── RENDER: painel do admin (só aparece para o Eduardo logado) ──
async function renderAdminPanel() {
  const holder = document.getElementById('lojas-admin');
  if (!holder) return;
  if (!isAdmin()) { holder.innerHTML = ''; return; }

  const [terms, coupons, rules, dealScope] = await Promise.all([loadSearchTerms(), loadCoupons(), loadCouponRules(), loadDealScope()]);
  const watchCount = terms.filter(function (t) { return t.deal_watch; }).length;
  const termsListHtml = terms.length
    ? terms.map(t => {
        const coupon = couponForTerm(coupons, t.id);
        return (
        '<div class="ml-term-card">' +
          '<div class="ml-term-hdr">' +
            '<span class="ml-term-name">' + (t.featured ? '🔥 ' : '🔎 ') + esc(t.label || t.term) + '</span>' +
            '<span class="ml-term-actions">' +
              '<button class="btn-mini" onclick="runSearchForTerm(' + JSON.stringify(t).replace(/"/g, '&quot;') + ', document.getElementById(\'res-' + t.id + '\'))">Buscar agora</button>' +
              '<button class="btn-mini' + (t.featured ? ' btn-mini-active' : '') + '" onclick="toggleFeatured(' + t.id + ',' + (!!t.featured) + ')">' + (t.featured ? '★ Destaque' : '☆ Destacar') + '</button>' +
              '<button class="btn-mini' + (t.deal_watch ? ' btn-mini-active' : '') + '" title="Marca este produto para receber aviso de promoção (vale quando o escopo é \'só os marcados\')" onclick="toggleDealWatch(' + t.id + ',' + (!!t.deal_watch) + ')">' + (t.deal_watch ? '🔔 Marcado' : '🔕 Marcar') + '</button>' +
              '<button class="btn-mini btn-mini-danger" onclick="removeSearchTerm(' + t.id + ')">✕</button>' +
            '</span>' +
          '</div>' +
          '<div class="ml-term-sub">catálogo: <code>' + esc(t.catalog_product_id || t.term) + '</code>' +
            ' · <a href="https://www.mercadolivre.com.br/p/' + (t.catalog_product_id || '') + '" target="_blank" rel="noopener">ver no ML →</a></div>' +
          '<div class="ml-aff-row">' +
            '<input id="boost-' + t.id + '" type="number" min="1" max="100" style="max-width:90px" placeholder="Nº boosters" title="Quantos boosters (pacotes) vêm no produto — só preencha se tiver certeza" value="' + (t.boosters || '') + '">' +
            '<button class="btn-mini" onclick="saveBoosters(' + t.id + ')">Salvar boosters</button>' +
          '</div>' +
          '<div class="ml-aff-row">' +
            '<input id="aff-' + t.id + '" placeholder="Cole aqui o link meli.la gerado" value="' + (t.affiliate_url || '') + '">' +
            '<button class="btn-mini" onclick="saveAffiliateUrl(' + t.id + ')">Salvar link</button>' +
          '</div>' +
          '<div class="ml-coupon-row">' +
            '<input id="cupom-code-' + t.id + '" placeholder="Código do cupom testado" value="' + (coupon ? coupon.code : '') + '">' +
            '<select id="cupom-type-' + t.id + '">' +
              '<option value="percent"' + (coupon && coupon.discount_type === 'fixed' ? '' : ' selected') + '>%</option>' +
              '<option value="fixed"' + (coupon && coupon.discount_type === 'fixed' ? ' selected' : '') + '>R$</option>' +
            '</select>' +
            '<input id="cupom-value-' + t.id + '" type="number" step="0.01" min="0" placeholder="Valor" value="' + (coupon ? coupon.discount_value : '') + '">' +
            '<button class="btn-mini" onclick="saveProductCoupon(' + t.id + ')">' + (coupon ? 'Atualizar cupom' : 'Salvar cupom') + '</button>' +
            (coupon ? '<button class="btn-mini btn-mini-danger" onclick="removeProductCoupon(' + coupon.id + ')">Remover</button>' : '') +
          '</div>' +
          '<div class="ml-coupon-row">' +
            '<span style="font-size:11px;color:var(--muted);white-space:nowrap">Vincular ao Preço Justo/Simulador:</span>' +
            '<select id="pkey-' + t.id + '" onchange="saveProductKey(' + t.id + ')">' + productKeyOptionsHtml(t.product_key) + '</select>' +
          '</div>' +
          '<div class="ml-coupon-row">' +
            '<span style="font-size:11px;color:var(--muted);white-space:nowrap">Coleção/filtro:</span>' +
            '<input id="coll-' + t.id + '" list="ml-collections-datalist" placeholder="ex: Caos Ascendente, Inglês" value="' + (t.collection || '') + '">' +
            '<button class="btn-mini" onclick="saveCollection(' + t.id + ')">Salvar</button>' +
          '</div>' +
          '<div id="res-' + t.id + '" class="ml-term-results"></div>' +
        '</div>'
        );
      }).join('')
    : '<div class="ml-loading">Nenhum termo cadastrado ainda — adicione um acima.</div>';

  const rulesListHtml = rules.length
    ? rules.map(function(r) {
        return (
          '<div class="ml-term-card">' +
            '<div class="ml-term-hdr">' +
              '<span class="ml-term-name">🎟️ ' + r.code + '</span>' +
              '<span class="ml-term-actions">' +
                '<button class="btn-mini' + (r.active ? ' btn-mini-active' : '') + '" onclick="toggleCouponRule(' + r.id + ',' + (!!r.active) + ')">' + (r.active ? '✓ Ativo' : '✕ Pausado') + '</button>' +
                '<button class="btn-mini btn-mini-danger" onclick="removeCouponRule(' + r.id + ')">✕</button>' +
              '</span>' +
            '</div>' +
            '<div class="ml-term-sub">' +
              (r.discount_type === 'percent' ? (+r.discount_value) + '% OFF' : 'R$ ' + fmtBRLLoja(r.discount_value) + ' OFF') +
              (r.min_purchase != null ? ' · compra mínima R$ ' + fmtBRLLoja(r.min_purchase) : '') +
              (r.max_discount != null ? ' · teto R$ ' + fmtBRLLoja(r.max_discount) : '') +
              (r.valid_until ? ' · até ' + new Date(r.valid_until).toLocaleDateString('pt-BR') : '') +
            '</div>' +
          '</div>'
        );
      }).join('')
    : '<div class="ml-loading">Nenhuma regra geral cadastrada ainda.</div>';

  holder.innerHTML =
    '<div class="sec-title" style="margin-top:28px">🎟️ Admin · Regra Geral de Cupom</div>' +
    '<div class="ml-add-hint">Cadastre a regra do cupom UMA vez (ex: "20% OFF acima de R$79, teto R$50") — o site calcula sozinho, em cada produto rastreado, se ela se aplica e mostra o preço com desconto automaticamente. Não precisa vincular produto por produto.</div>' +
    '<div class="ml-coupon-row">' +
      '<input id="rule-code" placeholder="Código do cupom (ex: VALEOFERTA)">' +
      '<select id="rule-type">' +
        '<option value="percent">%</option>' +
        '<option value="fixed">R$</option>' +
      '</select>' +
      '<input id="rule-value" type="number" step="0.01" min="0" placeholder="Valor (ex: 20)">' +
    '</div>' +
    '<div class="ml-coupon-row">' +
      '<input id="rule-min" type="number" step="0.01" min="0" placeholder="Compra mínima R$ (opcional)">' +
      '<input id="rule-max" type="number" step="0.01" min="0" placeholder="Teto de desconto R$ (opcional)">' +
      '<input id="rule-until" type="date" title="Válido até (opcional)">' +
      '<button class="btn-mini" onclick="saveCouponRule()">+ Adicionar regra</button>' +
    '</div>' +
    '<div class="ml-terms-list">' + rulesListHtml + '</div>' +
    '<div class="sec-title" style="margin-top:28px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">' +
      '<span>⚙️ Admin · Cadastrar Produto Rastreado</span>' +
      '<span style="display:flex;align-items:center;gap:10px">' +
        '<button class="btn-mini" id="btn-refresh-all" onclick="refreshAllTerms()">🔄 Atualizar todos agora</button>' +
        '<span id="refresh-all-status" style="font-size:11px;color:var(--muted)"></span>' +
      '</span>' +
    '</div>' +
    '<div class="ml-deal-scope" style="margin:6px 0 14px;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--surface2);font-size:13px">' +
      '<b>🔔 Avisos de promoção</b> <span style="color:var(--muted)">— preço parado por mais de 24 h não é promoção; só volta a avisar se o preço baixar.</span><br>' +
      '<label style="margin-right:14px"><input type="radio" name="deal-scope" value="all"' + (dealScope !== 'marked' ? ' checked' : '') + ' onchange="saveDealScope(\'all\')"> Todas as promoções</label>' +
      '<label><input type="radio" name="deal-scope" value="marked"' + (dealScope === 'marked' ? ' checked' : '') + ' onchange="saveDealScope(\'marked\')"> Só os produtos que eu marcar (' + watchCount + ' marcado' + (watchCount === 1 ? '' : 's') + ')</label>' +
    '</div>' +
    '<div class="ml-add-term">' +
      '<input id="new-ml-label" placeholder="Nome do produto (opcional — puxa do ML se deixar em branco)">' +
      '<input id="new-ml-term" placeholder="Link de catálogo do ML (.../p/MLB1234567) ou o ID (MLB1234567)">' +
      '<input id="new-ml-collection" list="ml-collections-datalist" placeholder="Coleção/filtro (ex: Caos Ascendente, Inglês)">' +
      '<button class="btn-add" id="btn-add-ml-term" onclick="onAddCatalogClick()">+ RASTREAR PRODUTO</button>' +
    '</div>' +
    '<datalist id="ml-collections-datalist">' + collectionsDatalistHtml(terms) + '</datalist>' +
    '<div class="ml-add-hint">Cole o link da página de catálogo do produto (a que junta os vários vendedores) — o nome, a imagem e o menor preço são carregados automaticamente. O campo "Coleção/filtro" alimenta o filtro que aparece pros usuários na aba Lojas.</div>' +
    '<div class="ml-terms-list">' + termsListHtml + '</div>';
}

function collectionsDatalistHtml(terms) {
  const set = new Set();
  (terms || []).forEach(function(t) { if (t.collection) set.add(t.collection); });
  return Array.from(set).sort().map(function(c) { return '<option value="' + c + '">'; }).join('');
}

async function onAddCatalogClick() {
  const btn = document.getElementById('btn-add-ml-term');
  const labelEl = document.getElementById('new-ml-label');
  const linkEl = document.getElementById('new-ml-term');
  const collEl = document.getElementById('new-ml-collection');
  if (!linkEl.value.trim()) return;
  const oldText = btn.textContent;
  btn.textContent = 'Buscando...';
  btn.disabled = true;
  await addSearchTerm(linkEl.value, labelEl.value, collEl ? collEl.value : '');
  linkEl.value = '';
  labelEl.value = '';
  if (collEl) collEl.value = '';
  btn.textContent = oldText;
  btn.disabled = false;
}

// ── RENDER: cupons ───────────────────────────────────────────────
function renderCouponsBlock(allCoupons) {
  const coupons = allCoupons.filter(c => !c.term_id); // cupons de produto aparecem no card dele
  const query = encodeURIComponent('cupom mercado livre pokemon tcg');
  const extLinks = (
    '<a href="https://www.pelando.com.br/busca?q=' + query + '" target="_blank" rel="noopener">Pelando</a> · ' +
    '<a href="https://www.cuponomia.com.br/busca?q=' + query + '" target="_blank" rel="noopener">Cuponomia</a> · ' +
    '<a href="https://www.google.com/search?q=' + query + '" target="_blank" rel="noopener">Google</a>'
  );
  const list = coupons.length
    ? coupons.map(c => (
        '<div class="coupon-card">' +
          '<div class="coupon-code">' + (c.code || '🎟️') + '</div>' +
          '<div class="coupon-desc">' + (c.description || '') + '</div>' +
          '<div class="coupon-discount">' + (c.discount || '') + '</div>' +
          (c.valid_until ? '<div class="coupon-valid">até ' + new Date(c.valid_until).toLocaleDateString('pt-BR') + '</div>' : '') +
        '</div>'
      )).join('')
    : '<div class="ml-loading">Nenhum cupom cadastrado ainda.</div>';

  return (
    '<div class="sec-title" style="margin-top:28px">🎟️ Cupons</div>' +
    '<div class="coupons-grid">' + list + '</div>' +
    '<div class="coupon-search-more">Não achou um cupom aqui? Verifique cupons atualizados: ' + extLinks + '</div>'
  );
}

// ── RENDER PRINCIPAL ─────────────────────────────────────────────
async function renderLojas() {
  const wrap = document.getElementById('lojas-wrap');
  if (!wrap) return;

  const storesHtml = STORES.map(renderStoreCard).join('');
  const coupons = await loadCoupons();

  wrap.innerHTML =
    '<div class="sec-title" style="margin:0 0 4px">🛍️ Lojas Recomendadas</div>' +
    '<div class="affiliate-disclosure">🔗 Esta aba contém links de afiliado do Mercado Livre — ao comprar por eles, o MyDeck pode receber uma pequena comissão, sem custo adicional para você.</div>' +
    '<div class="stores-grid">' + storesHtml + '</div>' +
    '<div id="lojas-showcase"></div>' +
    renderCouponsBlock(coupons);

  await renderShowcaseSection();
  // ADMIN 11/08/2026: o painel de cadastro de produtos/cupons (#lojas-admin)
  // saiu da aba pública Lojas & Ofertas e virou parte da aba Admin —
  // renderAdminPanel() agora é chamado só de lá (admin_panel.js), não mais
  // toda vez que essa aba pública abre.
}

// Auto-render se a aba já estiver ativa no load (ex: refresh na URL)
document.addEventListener('DOMContentLoaded', () => {
  const pane = document.getElementById('lojas');
  if (pane && pane.classList.contains('active')) renderLojas();
});
