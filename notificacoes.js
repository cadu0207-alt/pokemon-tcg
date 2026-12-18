// ================================================================
// MyDeck — NOTIFICAÇÕES (02/10/2026)
// Etapa 1 (no app): sino no cabeçalho + aviso ao vivo (realtime) quando
// chega uma notificação. As linhas vêm da tabela `notifications`,
// gravadas por gatilhos do banco (ver notificacoes_setup_02out2026.sql) —
// o client só LÊ, marca como lida e escuta INSERT.
//
// As etapas seguintes (push do celular e e-mail) leem as MESMAS linhas;
// nada aqui precisa mudar quando elas entrarem.
// ================================================================

let notifItems=[];        // mais recentes primeiro (máx. NOTIF_LIMIT)
let notifUnread=0;
let notifUserId=null;     // dono da assinatura atual
let notifChannel=null;
let notifPanelOpen=false;
let notifSubscribedOnce=false;
let notifEmailEnabled=null; // null = ainda carregando; sem linha em notification_prefs = ligado
let notifEmailBusy=false;
let notifNewsEnabled=null;  // novidades/notícias no sino e push (notification_prefs.news_enabled); null = carregando
let notifNewsBusy=false;
let notifDropsEnabled=null; // novos leilões e rifas (notification_prefs.drops_enabled); null = carregando
let notifDropsBusy=false;
let notifLotsEnabled=null;  // e-mails de novos leilões (notification_prefs.lots_email_enabled); null = carregando
let notifLotsBusy=false;
let notifMinigameEnabled=null; // avisos de evento do minigame (notification_prefs.minigame_enabled); null = carregando ou coluna ausente
let notifMinigameBusy=false;

const NOTIF_LIMIT=30;
// 18/12/2026: ícones desenhados do site (sem emojis)
const NOTIF_ICON_NAME={auction_outbid:'bell',auction_closed:'check',auction_won:'trophy',auction_ending:'bell',site_update:'megaphone',news:'news',new_auction:'coins',new_raffle:'coins',mk_order_new:'box',mk_consign:'box',mk_order_update:'box',wild_event:'bolt',wild_event_info:'bolt'};
function notifIco(type,size){
  const n=NOTIF_ICON_NAME[type]||'bell';
  try{if(typeof MD_ICO==='function')return MD_ICO(n,{size:size||18});}catch(e){}
  return'';
}

// ── CARGA ──────────────────────────────────────────────────────────
async function notifLoad(){
  if(!sbClient||!notifUserId)return;
  const uidAtStart=notifUserId;
  const{data,error}=await sbClient.from('notifications')
    .select('id,type,auction_id,title,body,data,read_at,created_at')
    .order('created_at',{ascending:false}).limit(NOTIF_LIMIT);
  if(error){console.error('[notif] load',error);return;}
  if(uidAtStart!==notifUserId)return; // trocou de conta no meio da consulta
  notifItems=data||[];
  // contagem à parte: pode haver mais não lidas do que cabem na lista
  const{count}=await sbClient.from('notifications')
    .select('id',{count:'exact',head:true}).is('read_at',null);
  if(uidAtStart!==notifUserId)return;
  notifUnread=count!=null?count:notifItems.filter(n=>!n.read_at).length;
  notifRender();
}

// ── REALTIME ───────────────────────────────────────────────────────
function notifSubscribe(userId){
  notifChannel=sbClient.channel('notif-'+userId)
    .on('postgres_changes',
      {event:'INSERT',schema:'public',table:'notifications',filter:'user_id=eq.'+userId},
      payload=>notifOnInsert(payload.new))
    .subscribe((status,err)=>{
      if(status==='SUBSCRIBED'){
        // reconexão: o que chegou enquanto estava fora do ar não vem pelo
        // canal — ressincroniza pela consulta normal.
        if(notifSubscribedOnce)notifLoad();
        notifSubscribedOnce=true;
      }else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'){
        console.warn('[notif] realtime',status,err||'');
      }
    });
}

function notifOnInsert(row){
  if(!row||notifItems.some(n=>n.id===row.id))return;
  notifItems.unshift(row);
  if(notifItems.length>NOTIF_LIMIT)notifItems.length=NOTIF_LIMIT;
  if(!row.read_at)notifUnread++;
  notifRender();
  notifShowToast(row);
}

// ── CICLO DE VIDA (login/logout) ───────────────────────────────────
function notifTeardown(){
  if(notifChannel&&sbClient){sbClient.removeChannel(notifChannel);}
  notifChannel=null;
  notifSubscribedOnce=false;
  notifItems=[];
  notifUnread=0;
  notifEmailEnabled=null;
  notifNewsEnabled=null;
  notifDropsEnabled=null;
  notifLotsEnabled=null;
  notifMinigameEnabled=null;
  notifClosePanel();
  notifRender();
}

function notifOnSession(user){
  const id=(user&&user.id)||null;
  if(id===notifUserId)return; // TOKEN_REFRESHED e afins: mesma pessoa, nada a fazer
  notifTeardown();
  notifUserId=id;
  const wrap=document.getElementById('notif-wrap');
  if(wrap)wrap.style.display=id?'':'none';
  if(!id||!sbClient)return;
  notifLoad();
  notifSubscribe(id);
  notifPushSync();
  notifEmailLoad();
  notifHandlePrefsLink();
}

// Mesmo padrão do hookLeilaoTabVisibility (leilao.js): _updateUserChip roda a
// cada mudança de sessão, então é o gancho de login/logout.
(function hookNotifSession(){
  function tryHook(){
    if(typeof window._updateUserChip!=='function'){setTimeout(tryHook,50);return;}
    const original=window._updateUserChip;
    window._updateUserChip=function(user){original(user);notifOnSession(user);};
    notifOnSession(typeof currentUser!=='undefined'?currentUser:null);
  }
  tryHook();
})();

// Aba que ficou em segundo plano pode ter perdido eventos (o navegador
// segura o websocket) — ao voltar, confere de novo.
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible'&&notifUserId)notifLoad();
});

// ── LEITURA ────────────────────────────────────────────────────────
async function notifMarkRead(ids){
  const targets=notifItems.filter(n=>ids.includes(n.id)&&!n.read_at);
  if(!targets.length)return;
  const now=new Date().toISOString();
  targets.forEach(n=>{n.read_at=now;});
  notifUnread=Math.max(0,notifUnread-targets.length);
  notifRender();
  const{error}=await sbClient.from('notifications').update({read_at:now}).in('id',targets.map(n=>n.id));
  if(error){console.error('[notif] markRead',error);notifLoad();} // desfaz o otimista
}

async function notifMarkAllRead(){
  if(!notifUnread)return;
  const now=new Date().toISOString();
  notifItems.forEach(n=>{if(!n.read_at)n.read_at=now;});
  notifUnread=0;
  notifRender();
  const{error}=await sbClient.from('notifications').update({read_at:now}).is('read_at',null);
  if(error){console.error('[notif] markAllRead',error);notifLoad();}
}

// ── AÇÃO: abrir o leilão da notificação ────────────────────────────
function notifOpen(id){
  const n=notifItems.find(x=>x.id===id);
  if(!n)return;
  notifClosePanel();
  notifMarkRead([id]);
  notifRoute(n);
}

// Pra onde cada tipo de notificação leva. Leilão abre a carta; notícia abre
// a matéria; novidade do site leva pro Início (onde fica o mural).
function notifRoute(n){
  const d=n.data||{};
  const aid=n.auction_id||d.auction_id;
  if(aid){
    // leilao.js abre a carta em renderLeilaoTab() → scrollToSharedAuction()
    if(typeof aucPendingOpenId!=='undefined')aucPendingOpenId=aid;
    if(typeof goToTab==='function')goToTab('leilao');
    return;
  }
  if(d.raffle_id){
    if(typeof goToTab==='function')goToTab('rifas');
    return;
  }
  if(d.mk_consignment_id){   // consignação (23/10/2026): a equipe cai na aba Consignação do painel, o dono na Compra/Venda
    if(d.panel==='consignacao'){
      if(typeof goToTab==='function')goToTab('mk');
      setTimeout(async()=>{try{if(typeof mkLoadAll==='function')await mkLoadAll(false);if(typeof mkGoPanel==='function'&&mk.isMember)mkGoPanel('consignacao');}catch(e){}},300);
    }else if(typeof goToTab==='function')goToTab('cartas');
    return;
  }
  if(d.mk_order_id){   // pedidos da Loja Toybox: lojista cai na aba Pedidos, comprador em "Meus pedidos"
    if(typeof goToTab==='function')goToTab('mk');
    setTimeout(async()=>{
      try{
        if(typeof mkLoadAll==='function')await mkLoadAll(false);
        if(n.type==='mk_order_new'&&typeof mkGoPanel==='function'&&mk.isMember)mkGoPanel('pedidos');
        else if(typeof mkOpenMyOrders==='function')mkOpenMyOrders();
      }catch(e){}
    },300);
    return;
  }
  if(d.news_id){
    const openNews=()=>{
      if(typeof goToTab==='function')goToTab('inicio');
      if(typeof openInicioArticle==='function')setTimeout(()=>openInicioArticle(d.news_id),250);
    };
    // 18/12/2026: notícia nova pode depender de código novo (ex.: cartas na matéria) — com deploy novo,
    // recarrega já abrindo a notícia (atualizacao.js); senão abre direto.
    if(typeof mdUpdateNavigate==='function'){mdUpdateNavigate(location.pathname+'?noticia='+encodeURIComponent(d.news_id)).then(took=>{if(!took)openNews();});return;}
    openNews();
    return;
  }
  if(d.event_id){   // evento de aparição do minigame: leva pra Início, onde fica o banner
    if(typeof goToTab==='function')goToTab('inicio');
    setTimeout(()=>{const w=document.getElementById('inicio-wild-event-slot');if(w)w.scrollIntoView({behavior:'smooth',block:'center'});},300);
    return;
  }
  if(n.type==='site_update'){
    if(typeof goToTab==='function')goToTab('inicio');
    setTimeout(()=>{const w=document.getElementById('inicio-updates-wrap');if(w)w.scrollIntoView({behavior:'smooth',block:'center'});},300);
  }
}

// ── RENDER ─────────────────────────────────────────────────────────
function notifTimeAgo(iso){
  const s=Math.max(0,(Date.now()-new Date(iso).getTime())/1000);
  if(s<60)return'agora';
  if(s<3600)return Math.floor(s/60)+' min';
  if(s<86400)return Math.floor(s/3600)+' h';
  if(s<172800)return'ontem';
  return new Date(iso).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'});
}

function notifRender(){
  const badge=document.getElementById('notif-badge');
  const bell=document.getElementById('notif-bell');
  if(badge){
    badge.style.display=notifUnread?'':'none';
    badge.textContent=notifUnread>99?'99+':String(notifUnread);
  }
  if(bell){
    bell.setAttribute('aria-label',notifUnread?`Notificações (${notifUnread} não lidas)`:'Notificações');
  }
  notifRefreshUi();
}

// textos que já vieram com emoji do banco aparecem sem eles (18/12/2026)
function notifPlain(t){ return String(t||'').replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}\u{20E3}]\s?/gu,'').trim(); }
function notifRenderPanel(){
  const panel=document.getElementById('notif-panel');
  if(!panel)return;
  const items=notifItems.length
    ?notifItems.map(n=>`
      <button type="button" class="notif-item${n.read_at?'':' unread'}" onclick="notifOpen(${n.id})">
        <span class="notif-item-ic">${notifIco(n.type,18)}</span>
        <span class="notif-item-main">
          <span class="notif-item-title">${esc(notifPlain(n.title))}</span>
          <span class="notif-item-body">${esc(notifPlain(n.body))}</span>
        </span>
        <span class="notif-item-time">${notifTimeAgo(n.created_at)}</span>
      </button>`).join('')
    :`<div class="notif-empty">Nenhuma notificação ainda.<br>Você será avisado aqui quando o MyDeck tiver novidades, notícias ou eventos do minigame.</div>`;
  panel.innerHTML=`
    <div class="notif-panel-head">
      <span>Notificações</span>
      <button type="button" class="notif-markall" onclick="notifMarkAllRead()"${notifUnread?'':' disabled'}>Marcar todas como lidas</button>
    </div>
    <div class="notif-list">${items}</div>
    <div class="notif-foot"><button type="button" class="notif-cfg" onclick="notifOpenSettings()">${(typeof MD_ICO==='function'?MD_ICO('settings',{size:15}):'')}<span>Configurar avisos</span></button></div>`;
}

// ── PAINEL (abrir/fechar/posicionar) ───────────────────────────────
function notifPositionPanel(){
  const panel=document.getElementById('notif-panel');
  const bell=document.getElementById('notif-bell');
  if(!panel||!bell)return;
  const r=bell.getBoundingClientRect();
  panel.style.top=(r.bottom+8)+'px';
  if(window.innerWidth<=600){
    panel.style.left='8px';panel.style.right='8px';panel.style.width='auto';
  }else{
    const w=Math.min(380,window.innerWidth-16);
    panel.style.width=w+'px';
    panel.style.left=Math.max(8,Math.min(r.right-w,window.innerWidth-w-8))+'px';
    panel.style.right='auto';
  }
}

function notifTogglePanel(ev){
  if(ev)ev.stopPropagation();
  notifPanelOpen?notifClosePanel():notifOpenPanel();
}

function notifOpenPanel(){
  const panel=document.getElementById('notif-panel');
  if(!panel)return;
  // o header cria contexto de empilhamento próprio (o z-index do painel só
  // valeria DENTRO dele e os botões fixos do topo, z-index 999, passavam por
  // cima) — no body ele compete de igual pra igual com o resto da página.
  if(panel.parentElement!==document.body)document.body.appendChild(panel);
  notifPanelOpen=true;
  notifRenderPanel();
  notifPushRefreshState(); // a permissão pode ter mudado nas configurações do navegador
  panel.style.display='flex';
  notifPositionPanel();
  const bell=document.getElementById('notif-bell');
  if(bell)bell.setAttribute('aria-expanded','true');
}

function notifClosePanel(){
  notifPanelOpen=false;
  const panel=document.getElementById('notif-panel');
  if(panel)panel.style.display='none';
  const bell=document.getElementById('notif-bell');
  if(bell)bell.setAttribute('aria-expanded','false');
}

document.addEventListener('click',e=>{
  if(!notifPanelOpen)return;
  const wrap=document.getElementById('notif-wrap');
  const panel=document.getElementById('notif-panel');
  // composedPath() é gravado no INÍCIO do disparo: clicar num botão do painel
  // re-desenha o painel (innerHTML) antes do evento chegar aqui, e aí
  // panel.contains(e.target) daria false (alvo já fora da árvore) e o painel
  // fecharia sozinho a cada clique em "Ativar"/"Marcar todas como lidas".
  const path=typeof e.composedPath==='function'?e.composedPath():[];
  const inside=(el)=>!!el&&(path.includes(el)||el.contains(e.target));
  if(inside(wrap)||inside(panel))return;
  notifClosePanel();
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&notifPanelOpen)notifClosePanel();});
window.addEventListener('resize',()=>{if(notifPanelOpen)notifPositionPanel();});

// ── AVISO AO VIVO (clicável) ───────────────────────────────────────
// toast() do app.js é texto puro e #md-toast-wrap tem pointer-events:none —
// aqui precisa ser clicável (leva direto pro leilão), então monta o próprio.
function notifShowToast(n){
  let wrap=document.getElementById('md-toast-wrap');
  if(!wrap){
    wrap=document.createElement('div');
    wrap.id='md-toast-wrap';
    wrap.setAttribute('aria-live','polite');
    document.body.appendChild(wrap);
  }
  const el=document.createElement('div');
  el.className='md-toast md-toast-info notif-toast';
  el.setAttribute('role','status');
  el.innerHTML=`<strong>${esc(notifPlain(n.title))}</strong><span>${esc(notifPlain(n.body))}</span>`;
  el.onclick=()=>{el.remove();notifOpen(n.id);};
  wrap.appendChild(el);
  requestAnimationFrame(()=>el.classList.add('show'));
  setTimeout(()=>{
    el.classList.remove('show');
    setTimeout(()=>el.remove(),350);
  },9000);
}

// ================================================================
// PUSH (etapa 2, 02/10/2026) — aviso no celular/PC com o app FECHADO.
// Cada aparelho/navegador tem a própria inscrição, guardada no servidor
// por RPC (o client nunca lê as chaves de volta). Quem envia é a Edge
// Function notify-dispatch, disparada pelo banco a cada nova notificação.
// ================================================================
let notifPushState='unknown'; // 'unsupported'|'ios-install'|'blocked'|'off'|'on'|'busy'|'unknown'
let notifVapidKey=null;

function notifIsIOS(){
  return /iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
}
function notifIsStandalone(){
  return (window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches)||navigator.standalone===true;
}
function notifPushSupported(){
  return 'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
}
function notifB64ToBytes(b64){
  const raw=atob((b64+'='.repeat((4-b64.length%4)%4)).replace(/-/g,'+').replace(/_/g,'/'));
  return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
function notifBytesToB64(buf){
  return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
// navigator.serviceWorker.ready nunca resolve se não há SW registrado — não
// deixa o painel nem o logout ficarem pendurados esperando.
function notifSwReady(ms){
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_,rej)=>setTimeout(()=>rej(new Error('service worker indisponível')),ms||4000)),
  ]);
}

// "Ativei push NESTE aparelho com ESTA conta" — por usuário, só no navegador.
// Sem isso, a conta B que entrasse num computador onde a A já liberou as
// notificações passaria a receber os avisos de B sem nunca ter pedido.
function notifPushOptInKey(){return notifUserId?'notifPushOptIn:'+notifUserId:null;}
function notifPushOptIn(){
  try{const k=notifPushOptInKey();return !!k&&localStorage.getItem(k)==='1';}catch(e){return false;}
}
function notifPushSetOptIn(on){
  try{const k=notifPushOptInKey();if(!k)return;on?localStorage.setItem(k,'1'):localStorage.removeItem(k);}catch(e){}
}

async function notifPushRefreshState(){
  if(notifPushState==='busy')return;
  let next;
  // iPhone no Safari comum (fora da Tela de Início): o iOS expõe PushManager mas
  // reporta permission='denied' — não é bloqueio do usuário, é falta de instalar.
  if(notifIsIOS()&&!notifIsStandalone()){
    next='ios-install';
  }else if(!notifPushSupported()){
    next='unsupported';
  }else if(Notification.permission==='denied'){
    next='blocked';
  }else{
    try{
      const reg=await notifSwReady();
      const sub=await reg.pushManager.getSubscription();
      next=(sub&&Notification.permission==='granted'&&notifPushOptIn())?'on':'off';
    }catch(e){next='off';}
  }
  if(next!==notifPushState){notifPushState=next;notifRefreshUi();}
}

function notifPushRowHtml(){
  const s=notifPushState;
  if(s==='unknown'||s==='unsupported')return'';
  let txt,btn='';
  if(s==='ios-install'){
    txt='📲 No iPhone, adicione o MyDeck à Tela de Início (Compartilhar → Adicionar à Tela de Início) e abra por lá pra receber avisos com o app fechado.';
  }else if(s==='blocked'){
    txt='🔕 Avisos bloqueados neste navegador. Libere nas configurações do site pra receber com o app fechado.';
  }else if(s==='on'){
    txt='📲 Avisos neste aparelho: <strong>ativados</strong>';
    btn='<button type="button" class="notif-push-btn ghost" onclick="notifPushDisable()">Desativar</button>';
  }else if(s==='busy'){
    txt='📲 Aguarde…';
  }else{
    txt='📲 Receba os avisos mesmo com o app fechado';
    btn='<button type="button" class="notif-push-btn" onclick="notifPushEnable()">Ativar neste aparelho</button>';
  }
  return `<div class="notif-push-row"><span>${txt}</span>${btn}</div>`;
}

async function notifFetchVapidKey(){
  if(notifVapidKey)return notifVapidKey;
  const{data,error}=await sbClient.from('app_public_config').select('value').eq('key','vapid_public_key').maybeSingle();
  if(error){console.error('[notif] chave VAPID',error);return null;}
  notifVapidKey=(data&&data.value)||null;
  return notifVapidKey;
}

async function notifPushRegister(sub){
  const p256dh=sub.getKey('p256dh'),auth=sub.getKey('auth');
  if(!p256dh||!auth)throw new Error('inscrição sem chaves');
  const{error}=await sbClient.rpc('register_push_subscription',{
    p_endpoint:sub.endpoint,
    p_p256dh_key:notifBytesToB64(p256dh),
    p_auth_key:notifBytesToB64(auth),
    p_user_agent:navigator.userAgent,
  });
  if(error)throw error;
}

async function notifPushEnable(){
  if(notifPushState==='busy'||!notifPushSupported())return;
  notifPushState='busy';notifRefreshUi();
  try{
    // requestPermission precisa sair DIRETO do clique (nenhum await antes)
    const perm=await Notification.requestPermission();
    if(perm!=='granted'){
      if(perm==='denied')toast('Notificações bloqueadas neste navegador. Libere nas configurações do site.','error');
      return;
    }
    const key=await notifFetchVapidKey();
    if(!key)throw new Error('chave VAPID indisponível');
    const reg=await notifSwReady();
    let sub=await reg.pushManager.getSubscription();
    // inscrição feita com outra chave VAPID (se algum dia as chaves mudarem)
    if(sub&&sub.options&&sub.options.applicationServerKey&&notifBytesToB64(sub.options.applicationServerKey)!==key){
      await sub.unsubscribe();sub=null;
    }
    if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:notifB64ToBytes(key)});
    await notifPushRegister(sub);
    notifPushSetOptIn(true);
    toast('Avisos ativados neste aparelho 🔔');
  }catch(e){
    console.error('[notif] push enable',e);
    toast('Não consegui ativar os avisos agora. Tente de novo em instantes.','error');
  }finally{
    notifPushState='unknown';
    await notifPushRefreshState();
  }
}

async function notifPushDisable(){
  if(notifPushState==='busy')return;
  notifPushState='busy';notifRefreshUi();
  try{
    notifPushSetOptIn(false);
    const reg=await notifSwReady();
    const sub=await reg.pushManager.getSubscription();
    if(sub){
      try{await sbClient.rpc('unregister_push_subscription',{p_endpoint:sub.endpoint});}catch(e){}
      await sub.unsubscribe();
    }
    toast('Avisos desativados neste aparelho');
  }catch(e){
    console.error('[notif] push disable',e);
    toast('Não consegui desativar agora. Tente de novo.','error');
  }finally{
    notifPushState='unknown';
    await notifPushRefreshState();
  }
}

// Ao entrar: se ESTA conta já ativou push neste aparelho, reafirma a
// inscrição no servidor (idempotente — reaponta o aparelho pra conta certa
// e renova se o navegador trocou o endpoint).
async function notifPushSync(){
  try{
    if(notifPushSupported()&&Notification.permission==='granted'&&notifPushOptIn()){
      const reg=await notifSwReady();
      const sub=await reg.pushManager.getSubscription();
      if(sub)await notifPushRegister(sub);
    }
  }catch(e){console.warn('[notif] push sync',e);}
  notifPushRefreshState();
}

// Ao sair: tira o aparelho desta conta no servidor ANTES do logout (depois
// não há mais sessão pra autorizar a chamada) — senão o próximo a usar o
// aparelho receberia os avisos de quem saiu. A inscrição do navegador fica;
// o opt-in guardado reativa tudo no próximo login desta conta.
async function notifPushUnbind(){
  if(!sbClient||!notifPushSupported()||Notification.permission!=='granted')return;
  const reg=await notifSwReady(1500);
  const sub=await reg.pushManager.getSubscription();
  if(sub)await sbClient.rpc('unregister_push_subscription',{p_endpoint:sub.endpoint});
}
(function hookSignOutPush(){
  function tryHook(){
    if(typeof window.signOut!=='function'){setTimeout(tryHook,50);return;}
    const original=window.signOut;
    window.signOut=async function(){
      try{await notifPushUnbind();}catch(e){console.warn('[notif] push unbind',e);}
      return original.apply(this,arguments);
    };
  }
  tryHook();
})();

// Clique numa notificação do sistema com o app JÁ aberto: o sw.js traz a
// janela pra frente e manda esta mensagem (sem recarregar a página).
async function notifMarkReadById(id){
  if(notifItems.some(n=>n.id===id)){notifMarkRead([id]);return;}
  if(!sbClient)return;
  await sbClient.from('notifications').update({read_at:new Date().toISOString()}).eq('id',id);
  notifLoad();
}
if('serviceWorker' in navigator){
  navigator.serviceWorker.addEventListener('message',e=>{
    const d=e.data;
    if(!d||d.type!=='notif-click')return;
    if(d.notificationId)notifMarkReadById(d.notificationId);
    // 18/12/2026: app parado em segundo plano numa versão velha — se teve deploy, recarrega indo pro destino do aviso
    if(d.auctionId&&d.url&&typeof mdUpdateNavigate==='function'){
      mdUpdateNavigate(d.url).then(took=>{if(took)return;if(typeof aucPendingOpenId!=='undefined')aucPendingOpenId=d.auctionId;if(typeof goToTab==='function')goToTab('leilao');});
      return;
    }
    const clicked=d.notificationId?notifItems.find(x=>x.id===d.notificationId):null;
    if(clicked&&!d.auctionId){notifRoute(clicked);return;}
    if(d.auctionId){
      if(typeof aucPendingOpenId!=='undefined')aucPendingOpenId=d.auctionId;
      if(typeof goToTab==='function')goToTab('leilao');
    }
  });
}

// ================================================================
// E-MAIL (etapa 3, 02/10/2026) — o envio é feito pela Edge Function
// notify-dispatch (Resend); aqui fica só a preferência do usuário. Sem
// linha em notification_prefs = ligado. O link "desativar avisos por
// e-mail" dos e-mails abre /?notif=prefs, que abre este painel.
// ================================================================
async function notifEmailLoad(){
  if(!sbClient||!notifUserId)return;
  const uidAtStart=notifUserId;
  // tenta com todas as colunas; se o banco ainda não tem alguma (migração pendente), cai pro conjunto menor
  let data=null,error=null,loaded='';
  for(const cols of['email_enabled,news_enabled,drops_enabled,lots_email_enabled,minigame_enabled','email_enabled,news_enabled,drops_enabled,lots_email_enabled','email_enabled,news_enabled,drops_enabled','email_enabled,news_enabled','email_enabled']){
    const r=await sbClient.from('notification_prefs').select(cols).maybeSingle();
    data=r.data;error=r.error;
    if(!error){loaded=cols;break;}
  }
  if(uidAtStart!==notifUserId)return;
  if(error){console.warn('[notif] preferência de e-mail',error);return;} // fica sem a linha em vez de mostrar estado falso
  notifEmailEnabled=data?data.email_enabled!==false:true;
  notifNewsEnabled=data?('news_enabled' in data?data.news_enabled!==false:null):true;
  notifDropsEnabled=data?('drops_enabled' in data?data.drops_enabled!==false:null):true;
  notifLotsEnabled=data?('lots_email_enabled' in data?data.lots_email_enabled!==false:null):true;
  // só mostra o botão se a coluna existe no banco (com ou sem linha salva)
  notifMinigameEnabled=loaded.includes('minigame_enabled')?(data?data.minigame_enabled!==false:true):null;
  notifRefreshUi();
}

function notifEmailRowHtml(){
  if(notifEmailEnabled===null)return'';
  const mail=(typeof currentUser!=='undefined'&&currentUser&&currentUser.email)?currentUser.email:'';
  const who=mail?` (${esc(mail)})`:'';
  return notifEmailEnabled
    ?`<div class="notif-push-row"><span>✉️ Avisos por e-mail${who}: <strong>ativados</strong></span><button type="button" class="notif-push-btn ghost" onclick="notifEmailSet(false)">Desativar</button></div>`
    :`<div class="notif-push-row"><span>✉️ Avisos por e-mail${who}: desativados</span><button type="button" class="notif-push-btn" onclick="notifEmailSet(true)">Ativar</button></div>`;
}

async function notifEmailSet(on){
  if(notifEmailBusy||!sbClient||!notifUserId)return;
  notifEmailBusy=true;
  const prev=notifEmailEnabled;
  notifEmailEnabled=on;               // otimista; volta se o banco recusar
  notifRefreshUi();
  const{error}=await sbClient.from('notification_prefs')
    .upsert({user_id:notifUserId,email_enabled:on,updated_at:new Date().toISOString()},{onConflict:'user_id'});
  notifEmailBusy=false;
  if(error){
    console.error('[notif] salvar preferência de e-mail',error);
    notifEmailEnabled=prev;
    toast('Não consegui salvar agora. Tente de novo.','error');
  }else{
    toast(on?'Avisos por e-mail ativados':'Avisos por e-mail desativados');
  }
  notifRefreshUi();
}

// Novidades e notícias (etapa 4): liga/desliga sino + push desse tipo.
function notifNewsRowHtml(){
  if(notifNewsEnabled===null)return'';
  return notifNewsEnabled
    ?`<div class="notif-push-row"><span>🆕 Novidades e notícias do MyDeck: <strong>ativadas</strong></span><button type="button" class="notif-push-btn ghost" onclick="notifNewsSet(false)">Desativar</button></div>`
    :`<div class="notif-push-row"><span>🆕 Novidades e notícias do MyDeck: desativadas</span><button type="button" class="notif-push-btn" onclick="notifNewsSet(true)">Ativar</button></div>`;
}

async function notifNewsSet(on){
  if(notifNewsBusy||!sbClient||!notifUserId)return;
  notifNewsBusy=true;
  const prev=notifNewsEnabled;
  notifNewsEnabled=on;
  notifRefreshUi();
  const{error}=await sbClient.from('notification_prefs')
    .upsert({user_id:notifUserId,news_enabled:on,updated_at:new Date().toISOString()},{onConflict:'user_id'});
  notifNewsBusy=false;
  if(error){
    console.error('[notif] salvar preferência de novidades',error);
    notifNewsEnabled=prev;
    toast('Não consegui salvar agora. Tente de novo.','error');
  }else{
    toast(on?'Novidades e notícias ativadas':'Novidades e notícias desativadas');
  }
  notifRefreshUi();
}

// Avisos do minigame (E2, 27/11/2026): sino + push dos eventos de aparição, sem desligar as novidades do site.
// Com as novidades desligadas o aviso de evento já não chega, então a linha some.
function notifMinigameRowHtml(){
  if(notifMinigameEnabled===null||notifNewsEnabled===false)return'';
  return notifMinigameEnabled
    ?`<div class="notif-push-row"><span>🎮 Eventos do minigame: <strong>ativados</strong></span><button type="button" class="notif-push-btn ghost" onclick="notifMinigameSet(false)">Desativar</button></div>`
    :`<div class="notif-push-row"><span>🎮 Eventos do minigame: desativados</span><button type="button" class="notif-push-btn" onclick="notifMinigameSet(true)">Ativar</button></div>`;
}

async function notifMinigameSet(on){
  if(notifMinigameBusy||!sbClient||!notifUserId)return;
  notifMinigameBusy=true;
  const prev=notifMinigameEnabled;
  notifMinigameEnabled=on;
  notifRefreshUi();
  const{error}=await sbClient.from('notification_prefs')
    .upsert({user_id:notifUserId,minigame_enabled:on,updated_at:new Date().toISOString()},{onConflict:'user_id'});
  notifMinigameBusy=false;
  if(error){
    console.error('[notif] salvar preferência do minigame',error);
    notifMinigameEnabled=prev;
    toast('Não consegui salvar agora. Tente de novo.','error');
  }else{
    toast(on?'Avisos de eventos do minigame ativados':'Avisos de eventos do minigame desativados');
  }
  notifRefreshUi();
}

// E-mails de novos leilões (1 por rodada): liga/desliga só esse e-mail. O "desativar
// todos os e-mails" é a linha de cima (email_enabled).
function notifLotsRowHtml(){
  if(notifLotsEnabled===null||notifEmailEnabled===false)return'';
  return notifLotsEnabled
    ?`<div class="notif-push-row"><span>✉️ E-mails de novos leilões: <strong>ativados</strong></span><button type="button" class="notif-push-btn ghost" onclick="notifLotsSet(false)">Desativar</button></div>`
    :`<div class="notif-push-row"><span>✉️ E-mails de novos leilões: desativados</span><button type="button" class="notif-push-btn" onclick="notifLotsSet(true)">Ativar</button></div>`;
}

async function notifLotsSet(on){
  if(notifLotsBusy||!sbClient||!notifUserId)return;
  notifLotsBusy=true;
  const prev=notifLotsEnabled;
  notifLotsEnabled=on;
  notifRefreshUi();
  const{error}=await sbClient.from('notification_prefs')
    .upsert({user_id:notifUserId,lots_email_enabled:on,updated_at:new Date().toISOString()},{onConflict:'user_id'});
  notifLotsBusy=false;
  if(error){
    console.error('[notif] salvar preferência de e-mails de novos leilões',error);
    notifLotsEnabled=prev;
    toast('Não consegui salvar agora. Tente de novo.','error');
  }else{
    toast(on?'E-mails de novos leilões ativados':'E-mails de novos leilões desativados');
  }
  notifRefreshUi();
}

// Novos leilões e rifas (etapa 5): liga/desliga sino + push desse tipo.
function notifDropsRowHtml(){
  if(notifDropsEnabled===null)return'';
  return notifDropsEnabled
    ?`<div class="notif-push-row"><span>🔨 Novos leilões e rifas: <strong>ativados</strong></span><button type="button" class="notif-push-btn ghost" onclick="notifDropsSet(false)">Desativar</button></div>`
    :`<div class="notif-push-row"><span>🔨 Novos leilões e rifas: desativados</span><button type="button" class="notif-push-btn" onclick="notifDropsSet(true)">Ativar</button></div>`;
}

async function notifDropsSet(on){
  if(notifDropsBusy||!sbClient||!notifUserId)return;
  notifDropsBusy=true;
  const prev=notifDropsEnabled;
  notifDropsEnabled=on;
  notifRefreshUi();
  const{error}=await sbClient.from('notification_prefs')
    .upsert({user_id:notifUserId,drops_enabled:on,updated_at:new Date().toISOString()},{onConflict:'user_id'});
  notifDropsBusy=false;
  if(error){
    console.error('[notif] salvar preferência de leilões e rifas',error);
    notifDropsEnabled=prev;
    toast('Não consegui salvar agora. Tente de novo.','error');
  }else{
    toast(on?'Avisos de novos leilões e rifas ativados':'Avisos de novos leilões e rifas desativados');
  }
  notifRefreshUi();
}


// ================================================================
// CONFIGURAÇÕES DE AVISOS NA EDIÇÃO DE PERFIL (18/12/2026)
// As opções saíram do painel do sino e foram para Editar perfil → Notificações. Mesmo estado e mesmas
// funções de salvar; qualquer lugar com [data-notif-settings] é redesenhado quando algo muda.
// Leilões: uma opção só ("Novos leilões"), que liga/desliga o aviso no sino/celular e o e-mail de novo leilão.
// ================================================================
function notifRefreshUi(){
  if(notifPanelOpen)notifRenderPanel();
  document.querySelectorAll('[data-notif-settings]').forEach(function(el){el.innerHTML=notifSettingsHtml();});
}
function notifSwitchRow(title,sub,on,fn,disabled){
  return `<label class="nset-row${disabled?' is-off':''}"><span class="nset-tx"><b>${title}</b>${sub?`<small>${sub}</small>`:''}</span>`+
    `<span class="nset-sw"><input type="checkbox" role="switch" ${on?'checked':''} ${disabled?'disabled':''} onchange="${fn}(this.checked)"><i></i></span></label>`;
}
function notifSettingsHtml(){
  if(!notifUserId)return'<p class="nset-note">Entre na sua conta para configurar os avisos.</p>';
  if(notifEmailEnabled===null)return'<p class="nset-note">Carregando…</p>';
  const mail=(typeof currentUser!=='undefined'&&currentUser&&currentUser.email)?esc(currentUser.email):'';
  let h='<div class="nset-group"><div class="nset-h">No site e no celular</div>';
  if(notifNewsEnabled!==null)h+=notifSwitchRow('Novidades e notícias do MyDeck','Aparecem no sino e, se ativado abaixo, no celular.',notifNewsEnabled,'notifNewsSet');
  if(notifMinigameEnabled!==null)h+=notifSwitchRow('Eventos do minigame','Quando aparece um evento de Pokémon.',notifNewsEnabled!==false&&notifMinigameEnabled,'notifMinigameSet',notifNewsEnabled===false);
  h+=notifPushSettingsRow()+'</div>';
  // 18/12/2026: uma opção só para leilões (aviso no sino/celular e o e-mail de novo leilão juntos)
  if(notifDropsEnabled!==null){
    h+='<div class="nset-group"><div class="nset-h">Leilões</div>';
    h+=notifSwitchRow('Novos leilões','Avisa quando abre uma rodada de leilão: no sino, no celular e por e-mail.',notifDropsEnabled!==false&&notifLotsEnabled!==false,'notifAuctionSet');
    h+='</div>';
  }
  h+='<div class="nset-group"><div class="nset-h">Por e-mail</div>';
  h+=notifSwitchRow('Avisos por e-mail',mail?'Enviados para '+mail+'.':'',notifEmailEnabled,'notifEmailSet');
  h+='</div><p class="nset-note">As mudanças são salvas na hora.</p>';
  return h;
}
function notifPushSettingsRow(){
  const s=notifPushState;
  if(s==='unknown'||s==='unsupported')return'';
  if(s==='ios-install')return'<div class="nset-row is-info"><span class="nset-tx"><b>Avisos com o app fechado</b><small>No iPhone, adicione o MyDeck à Tela de Início (Compartilhar, depois Adicionar à Tela de Início) e abra por lá.</small></span></div>';
  if(s==='blocked')return'<div class="nset-row is-info"><span class="nset-tx"><b>Avisos com o app fechado</b><small>Bloqueados neste navegador. Libere nas configurações do site para receber.</small></span></div>';
  if(s==='busy')return'<div class="nset-row is-info"><span class="nset-tx"><b>Avisos com o app fechado</b><small>Aguarde…</small></span></div>';
  return notifSwitchRow('Avisos com o app fechado','Neste aparelho, mesmo sem o site aberto.',s==='on','notifPushToggle');
}
let notifAuctionBusy=false;
async function notifAuctionSet(on){
  if(notifAuctionBusy||!sbClient||!notifUserId)return;
  notifAuctionBusy=true;
  const prevD=notifDropsEnabled,prevL=notifLotsEnabled;
  notifDropsEnabled=on; if(notifLotsEnabled!==null)notifLotsEnabled=on;
  notifRefreshUi();
  const row={user_id:notifUserId,drops_enabled:on,updated_at:new Date().toISOString()};
  if(prevL!==null)row.lots_email_enabled=on;
  const{error}=await sbClient.from('notification_prefs').upsert(row,{onConflict:'user_id'});
  notifAuctionBusy=false;
  if(error){
    console.error('[notif] salvar preferência de leilões',error);
    notifDropsEnabled=prevD; notifLotsEnabled=prevL;
    toast('Não consegui salvar agora. Tente de novo.','error');
  }else toast(on?'Avisos de novos leilões ativados':'Avisos de novos leilões desativados');
  notifRefreshUi();
}
function notifPushToggle(on){ if(on)notifPushEnable(); else notifPushDisable(); }
// Botão "Configurar avisos" do sino e link dos e-mails: abre Editar perfil → Notificações
function notifOpenSettings(){
  notifClosePanel();
  if(typeof window.perfilOpenEdit==='function')window.perfilOpenEdit('notif');
}

// /?notif=prefs (link do rodapé dos e-mails): abre o painel e limpa o
// parâmetro da URL pra não reabrir a cada recarregamento.
function notifHandlePrefsLink(){
  try{
    const p=new URLSearchParams(window.location.search);
    if(p.get('notif')!=='prefs')return;
    p.delete('notif');
    const q=p.toString();
    history.replaceState(null,'',window.location.pathname+(q?'?'+q:'')+window.location.hash);
    setTimeout(()=>{if(notifUserId)notifOpenSettings();},900);
  }catch(e){}
}

// ================================================================
// DESCADASTRO DE E-MAIL POR LINK (?emails=sair&t=<token>) — 03/10/2026
// Todo e-mail de "novo leilão" leva um link pessoal pra cá. Funciona SEM login:
// o token identifica a conta no banco (email_unsub_info / email_unsub_apply).
// ================================================================
const EMSAIR_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let emsairToken=null;
let emsairBusy=false;

function emsairShell(inner){
  let ov=document.getElementById('emsair-ov');
  if(!ov){
    ov=document.createElement('div');
    ov.id='emsair-ov';
    ov.className='emsair-ov';
    ov.addEventListener('click',e=>{if(e.target===ov)emsairClose();});
    document.body.appendChild(ov);
  }
  ov.innerHTML=`<div class="emsair-card" role="dialog" aria-modal="true" aria-label="E-mails do MyDeck">${inner}</div>`;
}
function emsairClose(){const ov=document.getElementById('emsair-ov');if(ov)ov.remove();}

function emsairInvalid(){
  emsairShell(`<div class="emsair-title">🔗 Link inválido ou expirado</div>
    <div class="emsair-text">Não consegui identificar a sua conta por esse link. Entre no MyDeck e ajuste os avisos pelo sino 🔔 (no fim do painel).</div>
    <div class="emsair-actions"><button type="button" class="emsair-btn primary" onclick="emsairClose()">Ir para o MyDeck</button></div>`);
}

function emsairView(info,flash){
  const allOff=info.email_enabled===false;
  const lotsOff=info.lots_email_enabled===false;
  const status=allOff?'Você <strong>não recebe nenhum e-mail</strong> do MyDeck.'
    :lotsOff?'Você <strong>não recebe e-mails de novos leilões</strong>.'
    :'Você recebe e-mails quando sai um novo leilão.';
  const buttons=allOff
    ?'<button type="button" class="emsair-btn primary" onclick="emsairApply(\'undo\')">Voltar a receber e-mails</button>'
    :lotsOff
      ?'<button type="button" class="emsair-btn" onclick="emsairApply(\'all\')">Parar TODOS os e-mails do MyDeck</button><button type="button" class="emsair-btn primary" onclick="emsairApply(\'undo\')">Voltar a receber</button>'
      :'<button type="button" class="emsair-btn primary" onclick="emsairApply(\'lots\')">Parar e-mails de novos leilões</button><button type="button" class="emsair-btn" onclick="emsairApply(\'all\')">Parar TODOS os e-mails do MyDeck</button>';
  emsairShell(`<div class="emsair-title">📭 Seus e-mails do MyDeck</div>
    <div class="emsair-text">Conta: <strong>${esc(info.email||'')}</strong></div>
    ${flash?`<div class="emsair-flash">${flash}</div>`:''}
    <div class="emsair-text">${status}</div>
    <div class="emsair-actions">${buttons}</div>
    <div class="emsair-foot"><button type="button" class="emsair-link" onclick="emsairClose()">Ir para o MyDeck</button></div>`);
}

async function emsairWaitClient(){
  for(let i=0;i<50;i++){
    if(typeof sbClient!=='undefined'&&sbClient)return true;
    await new Promise(r=>setTimeout(r,100));
  }
  return false;
}

async function emsairOpen(token){
  emsairShell('<div class="emsair-text">Carregando…</div>');
  if(!EMSAIR_UUID.test(token)||!(await emsairWaitClient())){emsairInvalid();return;}
  emsairToken=token;
  const{data,error}=await sbClient.rpc('email_unsub_info',{p_token:token});
  if(error||!data||!data.ok){if(error)console.warn('[emails] info',error);emsairInvalid();return;}
  emsairView(data,'');
}

async function emsairApply(scope){
  if(emsairBusy||!emsairToken)return;
  emsairBusy=true;
  const{data,error}=await sbClient.rpc('email_unsub_apply',{p_token:emsairToken,p_scope:scope});
  emsairBusy=false;
  if(error||!data||!data.ok){
    console.warn('[emails] apply',error);
    toast('Não consegui salvar agora. Tente de novo.','error');
    return;
  }
  const msg=scope==='lots'?'✔ Pronto! Você não receberá mais e-mails de novos leilões.'
    :scope==='all'?'✔ Pronto! Você não receberá mais nenhum e-mail do MyDeck.'
    :'✔ Tudo certo, os e-mails voltaram.';
  emsairView(data,msg);
}

function emsairBoot(){
  try{
    const p=new URLSearchParams(window.location.search);
    if(p.get('emails')!=='sair')return;
    const t=p.get('t')||'';
    p.delete('emails');p.delete('t');
    const q=p.toString();
    history.replaceState(null,'',window.location.pathname+(q?'?'+q:'')+window.location.hash);
    emsairOpen(t);
  }catch(e){}
}
emsairBoot();
