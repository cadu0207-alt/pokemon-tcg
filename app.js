// ================================================================
// Pokémon TCG Dashboard — app.js v4 (multi-user + Google Auth)
// ================================================================
const SUPABASE_URL='https://dvkiodmhtzlkvmyyzelx.supabase.co';
const SUPABASE_KEY='sb_publishable_f4d1JHAzTWPWYAI0Vm6aRA_NwM-uzr3';

// Supabase JS client (CDN carregado antes deste script em index.html)
if(!window.supabase){
  console.error('❌ Supabase CDN não carregou — verifique conexão ou bloqueador de scripts');
}
const sbClient=window.supabase ? window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY) : null;
let currentUser=null;

// 21/08/2026 — movida pro topo do arquivo (era declarada perto de updateHsub(),
// lá embaixo). updateHsub() é chamada logo no carregamento da home (init()
// roda imediatamente, antes do script terminar de rodar até aquele ponto) —
// como MAX_HSUB_SETS era `const` declarada bem mais abaixo, toda chamada
// inicial de updateHsub() (e também as chamadas via renderTabs() depois)
// caía num "Cannot access 'MAX_HSUB_SETS' before initialization" (temporal
// dead zone do JS) e quebrava silenciosamente. Isso travava updateHsub() —
// a função que decide quais sets aparecem disponíveis vs "Em Breve" na
// home — sempre no estado padrão, mesmo com os dados certos disponíveis.
const MAX_HSUB_SETS=4;

// Escapa texto livre digitado pelo usuário (ex: nome de produto em compras)
// antes de injetar em innerHTML — evita XSS caso o campo contenha <script>,
// onerror=, etc. Usar sempre que um campo de texto livre for renderizado.
function esc(str){
  if(str===null||str===undefined)return'';
  return String(str).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// ── TOAST GLOBAL (sucesso/erro/info) ─────────────────────────────
// Uso: toast('Compra salva!') · toast('Preço inválido','error') · toast('...','info')
function toast(msg,type='success'){
  let wrap=document.getElementById('md-toast-wrap');
  if(!wrap){
    wrap=document.createElement('div');
    wrap.id='md-toast-wrap';
    wrap.setAttribute('aria-live','polite');
    document.body.appendChild(wrap);
  }
  const el=document.createElement('div');
  el.className='md-toast md-toast-'+type;
  el.setAttribute('role','status');
  el.textContent=msg;
  wrap.appendChild(el);
  requestAnimationFrame(()=>el.classList.add('show'));
  setTimeout(()=>{
    el.classList.remove('show');
    setTimeout(()=>el.remove(),350);
  },3200);
}

// ── LINK PÚBLICO ANTIGO (?share=<token>) ──────────────────────────
// Quem abre um link antigo vai para o visualizador do fichário novo (?s=). O visualizador antigo saiu em
// 14/12/2026; shareMode fica fixo em false até a limpeza do código que ainda o consulta.
const shareMode=false;
(function(){
  const t=new URLSearchParams(location.search).get('share');
  if(t) location.replace('fichario-novo.html?s='+encodeURIComponent(t));
})();

// ── ROTEAMENTO POR HASH (13/08/2026) ───────────────────────────────
// Antes, toda navegação (go()/switchSet()) só trocava classes .active no
// DOM — a URL nunca mudava. Resultado: impossível compartilhar link direto
// pra uma aba (#preco, #cartas...) ou pra um fichário específico dentro de
// Fichário (#fichario/me04, #fichario/__cb__<id>), e o botão voltar do
// navegador não fazia nada. go() escreve o hash da aba (pushState — cada
// troca de aba vira uma entrada no histórico); switchSet() escreve o hash
// do fichário ativo (replaceState — trocar de fichário não empilha
// histórico, senão o botão voltar vira uma lista de binders visitados).
// _routingFromHash evita que routeFromHash() reescreva o hash que ela
// mesma acabou de ler (senão pushState empilharia de novo em loop).
let _routingFromHash=false;
let _visitorRouted=false; // ver onAuthStateChange: rota do link para quem chega sem conta
let _mdDomReady=false; document.addEventListener('DOMContentLoaded',()=>{ _mdDomReady=true; },{once:true});
function routeFromHash(){
  if(shareMode) return; // link público (?share=) tem seu próprio fluxo — ver loadSharedBinder()
  const h=(location.hash||'').replace(/^#/,'');
  if(!h) return;
  const[tabId,setId]=h.split('/');
  const el=document.getElementById('nav-tab-'+tabId);
  if(!el) return; // hash inválido/antigo — fica no Dashboard (aba padrão)
  // 28/08/2026: qualquer hash de aba (#rifas, #fichario/..., etc) só existe
  // porque o usuário JÁ estava dentro do app (pg-app) quando navegou — mas
  // essa função nunca chamava goPage('app'), só trocava a aba DENTRO de
  // pg-app. Resultado: toda vez que o navegador recarregava a página sozinho
  // (celular descartando a aba em segundo plano, ou um refresh manual), o
  // usuário caía de volta na página inicial (pg-home) mesmo com o hash
  // correto na URL — a aba certa ficava ativa por baixo, só que escondida.
  // Ver relato do Eduardo: "sempre que saio da aba e volto, dá refresh e
  // volta pra página inicial".
  if(typeof goPage==='function')goPage('app');
  _routingFromHash=true;
  go(tabId,el);
  if(tabId==='fichario' && setId) switchSet(decodeURIComponent(setId));
  _routingFromHash=false;
}
window.addEventListener('popstate',routeFromHash);

// ── AUTH ────────────────────────────────────────────────────────
function uid(){return currentUser?.id||null;}

async function signInGoogle(){
  await sbClient.auth.signInWithOAuth({
    provider:'google',
    options:{redirectTo:window.location.href.split('?')[0].split('#')[0]}
  });
}
async function signOut(){
  await sbClient.auth.signOut();
  currentUser=null;
  // 29/08/2026: não força mais o overlay de login na cara — a Início é
  // pública, então quem sai da conta só volta pra ela (visitante comum).
  // O overlay só aparece se a pessoa tentar entrar numa aba pessoal.
  const inicioBtn=document.getElementById('nav-tab-inicio');
  if(typeof go==='function'&&inicioBtn) go('inicio',inicioBtn);
  _showAuth(false);
}

// ── LOGIN/CADASTRO POR EMAIL+SENHA (18/08/2026) ────────────────────
// Antes só existia "Entrar com Google" — pedido: oferecer também
// cadastro tradicional (email/senha/usuário), com aceite explícito de
// termos de uso + política de privacidade, igual concorrência.
function authSwitchTab(tab){
  const tabLogin=document.getElementById('auth-tab-login'), tabSignup=document.getElementById('auth-tab-signup');
  const formLogin=document.getElementById('auth-form-login'), formSignup=document.getElementById('auth-form-signup');
  const msg=document.getElementById('auth-msg'); if(msg) msg.style.display='none';
  const isLogin=tab==='login';
  if(tabLogin){tabLogin.classList.toggle('is-on',isLogin);tabLogin.setAttribute('aria-selected',isLogin?'true':'false');}
  if(tabSignup){tabSignup.classList.toggle('is-on',!isLogin);tabSignup.setAttribute('aria-selected',!isLogin?'true':'false');}
  if(formLogin) formLogin.style.display=isLogin?'flex':'none';
  if(formSignup) formSignup.style.display=!isLogin?'flex':'none';
}
window.authSwitchTab=authSwitchTab;

function authTogglePw(id,btn){
  const inp=document.getElementById(id);
  if(!inp) return;
  const show=inp.type==='password';
  inp.type=show?'text':'password';
  if(btn){ btn.innerHTML=show
    ?'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.7 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-2.2 3.2M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M2 2l20 20"/></svg>'
    :'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
    btn.setAttribute('aria-label',show?'Esconder senha':'Mostrar senha'); }
}
window.authTogglePw=authTogglePw;

function _authMsg(text,type){
  const el=document.getElementById('auth-msg');
  if(!el) return;
  el.textContent=text;
  el.style.display='block';
  el.classList.toggle('is-error',type==='error');
  el.classList.toggle('is-ok',type!=='error');
}

// 24/12/2026: confirmação de e-mail — botão para reenviar e aviso claro quando o link expirou
// (cada novo cadastro/reenvio invalida o link anterior; o Gmail agrupa os e-mails e mostra o mais antigo primeiro)
function _authResendOffer(email,text,type){
  _authMsg(text,type||'error');
  const el=document.getElementById('auth-msg'); if(!el) return;
  const wrap=document.createElement('div'); wrap.className='auth-resend';
  // 29/12/2026: com o email já conhecido (cadastro ou tentativa de entrar), ele fica fixo — sem campo para trocar.
  // O campo só aparece quando não sabemos o email (link expirado). O Supabase só reenvia para quem tem cadastro
  // pendente com aquele email, então digitar outro email não confirma a conta de ninguém.
  const inp=document.createElement('input'); inp.type='email'; inp.placeholder='Email do cadastro'; inp.value=email||''; inp.autocomplete='email'; inp.setAttribute('aria-label','Email usado no cadastro');
  if(email){ inp.type='hidden'; }
  const b=document.createElement('button'); b.type='button'; b.textContent='Reenviar email de confirmação';
  b.onclick=async()=>{
    const em=(inp.value||'').trim(); if(!em){inp.focus();return;}
    b.disabled=true; b.textContent='Enviando...';
    const{error}=await sbClient.auth.resend({type:'signup',email:em,options:{emailRedirectTo:window.location.href.split('?')[0].split('#')[0]}});
    if(error){
      const m=/after (\d+) seconds/.exec(error.message||'');
      _authResendOffer(em,m?('Aguarde '+m[1]+' segundos para pedir outro email.'):/rate limit/i.test(error.message||'')?'O envio de emails está pausado por alguns minutos (muitos pedidos agora há pouco). Tente de novo mais tarde.':'Não foi possível reenviar agora. Tente de novo em instantes.','error');
      return;
    }
    _authMsg('Enviamos um novo email de confirmação para '+em+'. Use o link desse email mais recente — os anteriores deixam de valer.','success');
  };
  wrap.append(inp,b); el.appendChild(wrap);
}
function _authCheckLinkError(hash,search){
  const h=new URLSearchParams((hash||'').replace(/^#/,'')), q=new URLSearchParams(search||'');
  const code=h.get('error_code')||q.get('error_code'), err=h.get('error')||q.get('error');
  if(!code&&!err) return;
  try{history.replaceState(null,'',location.pathname);}catch(e){}
  _showAuth(true); authSwitchTab('login');
  if(code==='otp_expired'||/expired|invalid/i.test(h.get('error_description')||'')){
    _authResendOffer('','Esse link de confirmação expirou ou já foi trocado por um mais novo. Se você pediu mais de um email, use o link do mais recente. Ou peça um novo aqui:','error');
  }else{
    _authMsg('Não foi possível concluir pelo link do email. Tente entrar de novo.','error');
  }
}

async function doSignInEmail(){
  const email=(document.getElementById('auth-login-email')?.value||'').trim();
  const password=document.getElementById('auth-login-password')?.value||'';
  if(!email||!password){_authMsg('Preencha email e senha.','error');return;}
  const btn=document.querySelector('#auth-form-login .auth-submit');
  if(btn){btn.disabled=true;btn.textContent='Entrando...';}
  const{error}=await sbClient.auth.signInWithPassword({email,password});
  if(btn){btn.disabled=false;btn.textContent='Entrar';}
  if(error){
    if(error.code==='email_not_confirmed'||/not confirmed/i.test(error.message||'')){
      _authResendOffer(email,'Seu email ainda não foi confirmado. Abra o link do email de confirmação mais recente que enviamos, ou peça outro:','error');
      return;
    }
    _authMsg(error.message.includes('Invalid login credentials')?'Email ou senha incorretos.':error.message,'error');
    return;
  }
  // onAuthStateChange cuida de fechar o overlay e carregar os dados
}
window.doSignInEmail=doSignInEmail;

async function doSignUpEmail(){
  const email=(document.getElementById('auth-signup-email')?.value||'').trim();
  const username=(document.getElementById('auth-signup-username')?.value||'').trim();
  const password=document.getElementById('auth-signup-password')?.value||'';
  const password2=document.getElementById('auth-signup-password2')?.value||'';
  const age=document.getElementById('auth-signup-age')?.checked;
  const terms=document.getElementById('auth-signup-terms')?.checked;

  if(!email||!username||!password||!password2){_authMsg('Preencha todos os campos.','error');return;}
  if(username.length<3){_authMsg('Nome de usuário precisa ter pelo menos 3 caracteres.','error');return;}
  // 18/12/2026: mesma regra configurada no Supabase (8+ caracteres, com letra e número)
  if(password.length<8||!/[A-Za-z]/.test(password)||!/[0-9]/.test(password)){_authMsg('A senha precisa ter pelo menos 8 caracteres, com letras e números.','error');return;}
  if(password!==password2){_authMsg('As senhas não coincidem.','error');return;}
  if(!age){_authMsg('É necessário declarar que você é maior de 18 anos.','error');return;}
  if(!terms){_authMsg('É necessário aceitar os Termos de Uso e a Política de Privacidade.','error');return;}

  const btn=document.querySelector('#auth-form-signup .auth-submit');
  if(btn&&btn.disabled) return; // evita cadastro duplo (cada envio troca o link do email anterior)
  if(btn){btn.disabled=true;btn.textContent='Cadastrando...';}
  const{data,error}=await sbClient.auth.signUp({
    email,password,
    options:{
      data:{username,full_name:username,terms_accepted_at:new Date().toISOString(),terms_version:'v1'},
      emailRedirectTo:window.location.href.split('?')[0].split('#')[0]
    }
  });
  if(btn){btn.disabled=false;btn.textContent='🐾 Cadastrar';}
  if(error){
    // 24/12/2026: limite de envio de emails do Supabase (o serviço de email padrão manda poucos por hora)
    if(error.code==='over_email_send_rate_limit'||/rate limit/i.test(error.message||'')){
      _authMsg('Muitos emails de confirmação foram enviados agora há pouco e o envio está pausado por alguns minutos. Sua conta pode já ter sido criada: tente de novo mais tarde em “Entrar” e peça o email de confirmação por lá.','error');
      return;
    }
    _authMsg(error.message.includes('already registered')||error.message.includes('already exists')?'Esse email já tem uma conta cadastrada.':error.message,'error');
    return;
  }
  // Supabase, por padrão, exige confirmação de email antes de liberar a sessão
  // (data.session vem null nesse caso) — se emailConfirm estiver desligado no
  // projeto, a sessão já vem pronta e onAuthStateChange loga direto.
  if(data?.session){
    _authMsg('Conta criada! Entrando...','success');
  }else{
    _authResendOffer(email,'Conta criada! Enviamos um email de confirmação para '+email+'. Abra o link desse email para entrar (se não chegar em alguns minutos, olhe o spam ou peça outro):','success');
  }
}
window.doSignUpEmail=doSignUpEmail;

async function authForgotPassword(){
  const email=(document.getElementById('auth-login-email')?.value||'').trim();
  if(!email){_authMsg('Digite seu email no campo acima e clique em "Esqueci minha senha" de novo.','error');return;}
  const{error}=await sbClient.auth.resetPasswordForEmail(email,{
    redirectTo:window.location.href.split('?')[0].split('#')[0]
  });
  if(error){_authMsg(error.message,'error');return;}
  _authMsg('Enviamos um link de redefinição de senha pro seu email.','success');
}
window.authForgotPassword=authForgotPassword;

function _showAuth(show){
  const ov=document.getElementById('auth-overlay');
  if(ov) ov.style.display=show?'block':'none';
  if(show&&typeof window.authMosaicLoad==='function') window.authMosaicLoad();
}
// Saída da tela de login (14/12/2026): antes o visitante só escapava recarregando a página.
function authClose(){
  _showAuth(false);
  const pane=document.querySelector('.pane.active');
  if(pane&&!uid()&&tabRequiresAuth(pane.id)){
    const inicio=document.getElementById('nav-tab-inicio');
    if(inicio)go('inicio',inicio);
  }
}
window.authClose=authClose;
document.addEventListener('keydown',e=>{
  const ov=document.getElementById('auth-overlay');
  if(e.key==='Escape'&&ov&&ov.style.display!=='none')authClose();
});

// "Esqueci minha senha": o link do e-mail volta para o site e é aqui que a pessoa digita a senha nova.
function showNewPasswordModal(){
  if(document.getElementById('newpw-overlay'))return;
  const campo='width:100%;box-sizing:border-box;padding:13px 16px;margin-bottom:10px;border-radius:12px;border:1px solid #2c3150;background:#12152a;color:#fff;font:14px \'DM Sans\',sans-serif';
  const d=document.createElement('div');
  d.id='newpw-overlay';
  d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');d.setAttribute('aria-label','Criar nova senha');
  d.style.cssText='position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(5,6,9,.9)';
  d.innerHTML='<form style="width:100%;max-width:360px;background:#0b0d17;border:1px solid #2c3150;border-radius:20px;padding:28px 24px;color:#fff;font-family:\'DM Sans\',sans-serif">'+
    '<h2 style="margin:0 0 6px;font-size:20px">Criar nova senha</h2>'+
    '<p style="margin:0 0 16px;font-size:13px;color:#9aa0b8">Digite a senha que você vai usar para entrar.</p>'+
    '<input type="password" name="a" autocomplete="new-password" minlength="8" required placeholder="Nova senha (mín. 8, com letras e números)" aria-label="Nova senha" style="'+campo+'">'+
    '<input type="password" name="b" autocomplete="new-password" minlength="8" required placeholder="Repita a nova senha" aria-label="Repita a nova senha" style="'+campo+'">'+
    '<p data-msg role="status" style="margin:0 0 10px;font-size:12.5px;min-height:16px"></p>'+
    '<button type="submit" class="auth-submit" style="width:100%;min-height:44px;border:0;border-radius:12px;background:#e63946;color:#fff;font-weight:700;cursor:pointer">Salvar senha</button>'+
    '<button type="button" data-skip style="width:100%;min-height:40px;margin-top:8px;border:0;background:transparent;color:#9aa0b8;cursor:pointer">Agora não</button>'+
    '</form>';
  document.body.appendChild(d);
  const f=d.querySelector('form'),msg=d.querySelector('[data-msg]'),btn=f.querySelector('[type=submit]');
  const say=(t,ok)=>{msg.textContent=t;msg.style.color=ok?'#6ee7c2':'#ff8a94';};
  d.querySelector('[data-skip]').onclick=()=>d.remove();
  f.onsubmit=async e=>{
    e.preventDefault();
    if(f.a.value.length<8||!/[A-Za-z]/.test(f.a.value)||!/[0-9]/.test(f.a.value))return say('A senha precisa ter pelo menos 8 caracteres, com letras e números.');
    if(f.a.value!==f.b.value)return say('As senhas não coincidem.');
    btn.disabled=true;say('Salvando…',true);
    const{error}=await sbClient.auth.updateUser({password:f.a.value});
    btn.disabled=false;
    if(error)return say(/different from the old|same_password/i.test(error.message)?'A nova senha precisa ser diferente da anterior.':'Não foi possível salvar. Peça um novo link e tente de novo.');
    say('Senha alterada.',true);btn.style.display='none';
    setTimeout(()=>d.remove(),1500);
  };
  f.a.focus();
}
window.showNewPasswordModal=showNewPasswordModal;
function _updateUserChip(user){
  const chip=document.getElementById('user-chip');
  const entrar=document.getElementById('header-login-btn');
  if(entrar) entrar.style.display=user?'none':'';
  document.body.classList.toggle('sem-conta',!user);
  if(!chip) return;
  chip.style.display=user?'flex':'none';
  // 17/10/2026: o "Conectando..." do HTML só faz sentido pra quem tem conta (loadAll troca o texto). Visitante
  // sem login ficava lendo "Conectando..." pra sempre — esconde bolinha e texto até haver sessão.
  const _sd=document.getElementById('status-dot'),_st=document.getElementById('status-txt');
  if(_sd)_sd.style.display=user?'':'none';
  if(_st)_st.style.display=user?'':'none';
  if(!user){if(typeof window.perfilOnAuth==='function')window.perfilOnAuth(null);return;}
  const m=user.user_metadata||{};
  const av=document.getElementById('user-avatar');
  const nm=document.getElementById('user-display-name');
  if(av) av.src=m.avatar_url||m.picture||'';
  // CORRIGIDO 18/08/2026: contas criadas por email/senha não têm avatar_url/
  // full_name do Google — usam m.username (definido no cadastro) como nome
  // de exibição, com fallback pro email caso nem isso exista.
  if(nm) nm.textContent=(m.full_name||m.name||m.username||user.email||'').split(' ')[0];
  const ini=document.getElementById('user-initial');
  if(ini) ini.textContent=((m.full_name||m.name||m.username||user.email||'?').trim().charAt(0)||'?').toUpperCase();
  if(typeof window.perfilOnAuth==='function')window.perfilOnAuth(user);
}

// Estado da última carga de dados do usuário logado (loadAll): null = nunca rodou / saiu da conta,
// 'loading' = em andamento, 'ok' = tudo carregado, 'partial'/'fail' = deu problema (tenta de novo no próximo evento).
let _authLoadState=null;

// 24/12/2026: depois de excluir a conta, a página inicial confirma
try{ if(new URLSearchParams(location.search).get('conta')==='excluida'){ history.replaceState(null,'',location.pathname); setTimeout(()=>{ if(typeof toast==='function') toast('Sua conta e seus dados foram excluídos permanentemente.','success'); },800); } }catch(e){}
// Link de email com erro (ex.: confirmação expirada) volta para o site com #error_code=… — mostra o aviso
try{ const _lh=location.hash, _ls=location.search; if(/error_code=|[#&?]error=/.test(_lh+_ls)) setTimeout(()=>_authCheckLinkError(_lh,_ls),300); }catch(e){}

// Escuta mudanças de sessão (login/logout/refresh)
if(sbClient){
  sbClient.auth.onAuthStateChange((_event,session)=>{
    if(shareMode) return; // visitante de link compartilhado: não mexe na tela de login
    if(_event==='PASSWORD_RECOVERY') showNewPasswordModal();
    // 04/10/2026 — "a página dá refresh quando volto pra aba": toda vez que a aba volta a ficar visível o
    // supabase-js (v2) dispara SIGNED_IN de novo com a MESMA sessão (e INITIAL_SESSION junto, ao abrir a página).
    // Até aqui isso refazia a tela inteira: loadAll() (6 consultas + coleção inteira), renderAll(), initFichario(),
    // routeFromHash() e todos os ganchos de _updateUserChip. Medido: cada volta = ~31 requisições e a tela
    // redesenhada. Agora, mesmo usuário + dados já carregados (ou carregando) => só atualiza o objeto da sessão.
    // Não pula: SIGNED_OUT, troca de usuário nem carga que falhou ('partial'/'fail' => o evento da volta serve
    // de nova tentativa, como antes). USER_UPDATED (nome/avatar mudou) só atualiza o chip do topo.
    const _nextUser=session?.user??null;
    if(_nextUser&&currentUser&&_nextUser.id===currentUser.id
       &&_event!=='SIGNED_OUT'
       &&(_authLoadState==='ok'||_authLoadState==='loading')){
      currentUser=_nextUser;
      if(_event==='USER_UPDATED') _updateUserChip(currentUser);
      return;
    }
    if(!_nextUser) _authLoadState=null; // saiu da conta: o próximo login carrega do zero
    currentUser=session?.user??null;
    _updateUserChip(currentUser);
    if(currentUser){
      _showAuth(false);
      // Sessão logada: Dashboard/Fichário vão precisar dos sets SV/legados
      // mais cedo ou mais tarde, então dispara o lazy-load aqui em vez de
      // esperar o visitante clicar em algo (idempotente — ver loadLazySets).
      if(typeof loadLazySets==='function')loadLazySets();
      // TOKEN_REFRESHED (20/08/2026): o Supabase renova o JWT sozinho de tempo
      // em tempo (a cada ~1h de sessão aberta) e dispara esse mesmo evento —
      // sem isso, loadAll() rodava de novo a cada renovação e re-renderizava
      // a tela inteira (Dashboard, Fichário, gráficos...) do nada, mesmo sem
      // nenhum dado ter mudado no Supabase. Parecia a página "atualizando
      // sozinha" enquanto o usuário só estava com a aba aberta. Só recarrega
      // dados em eventos que de fato significam login novo/trocado.
      if(_event==='TOKEN_REFRESHED') return;
      // 28/08/2026: troca de conta (logout de um usuário de teste e login
      // com outro) enquanto a aba Rifas já estava aberta NÃO disparava
      // renderRifasTab() de novo — loadAll() só recarrega dashboard/fichário
      // e só revisita a aba ativa via hash (routeFromHash). Resultado: "Seus
      // números" e as ações de rifeiro ficavam com o estado do usuário
      // ANTERIOR até a pessoa clicar em outra aba e voltar pra Rifas — o
      // bug relatado de números aparecendo como "seus" sem ser. Aqui força
      // um re-render da aba Rifas (se for a que está aberta no momento) a
      // cada login/logout de verdade, não só em refresh de token.
      if(typeof rifMyNumbers!=='undefined')rifMyNumbers={};
      if(typeof rifNumberCounts!=='undefined')rifNumberCounts={};
      const _rifPane=document.getElementById('rifas');
      const _rifWasActive=_rifPane&&_rifPane.classList.contains('active');
      // Só carrega dados se o DOM estiver pronto
      if(document.readyState==='complete'||document.readyState==='interactive'){
        loadAll().then(()=>{ if(_rifWasActive&&typeof renderRifasTab==='function')renderRifasTab(); });
      }else{
        document.addEventListener('DOMContentLoaded',()=>loadAll().then(()=>{ if(_rifWasActive&&typeof renderRifasTab==='function')renderRifasTab(); }));
      }
    }else{
      // 29/08/2026 (Opção 1): sem sessão, só mostra o overlay se a aba
      // ativa no momento for uma aba pessoal — a Início fica visível
      // (renderInicio() já roda pelo hook em inicio.js, via
      // _updateUserChip). Cobre tanto a carga inicial (visitante sem
      // conta cai direto na Início, sem tela de login) quanto um logout
      // acontecendo enquanto a pessoa estava numa aba pessoal (aí sim
      // pede login, sem trocar de aba escondido).
      // 29/12/2026: visitante que chega por link (#perfil/<token>) caía na Início — o roteamento pelo hash só rodava
      // depois do login (loadAll). Na primeira resposta sem sessão, abre a aba pública pedida no link.
      if(!_visitorRouted){
        _visitorRouted=true;
        const _tab=(location.hash||'').replace(/^#/,'').split('/')[0];
        if(_tab&&_tab!=='inicio'&&PUBLIC_TABS.has(_tab)){
          // A sessão costuma responder enquanto os outros scripts (perfil.js etc.) ainda carregam: aí a aba abria vazia.
          // Espera o DOMContentLoaded (que só vem depois de todos os scripts) e sai do callback do Supabase.
          const _go=()=>setTimeout(()=>{ if(!uid()) routeFromHash(); },0);
          if(_mdDomReady) _go(); else document.addEventListener('DOMContentLoaded',_go,{once:true});
        }
      }
      const activePane=document.querySelector('.pane.active');
      const activeId=activePane?activePane.id:'inicio';
      _showAuth(tabRequiresAuth(activeId));
    }
  });
} else {
  // sbClient nulo = CDN da Supabase não carregou (rede, bloqueador de scripts, CDN fora do ar).
  // Sem isso, o resto do app.js quebrava silenciosamente e a tela ficava em branco.
  // Ver ANALISE_GERAL_15jul2026.md item 1.3.
  document.addEventListener('DOMContentLoaded',()=>{
    const b=document.createElement('div');
    b.style.cssText='position:fixed;inset:0;z-index:99999;background:#1c1c1c;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;font-family:sans-serif;text-align:center;padding:24px';
    b.innerHTML='<div style="font-size:40px">⚠️</div>'+
      '<div style="font-size:18px;font-weight:600">Não foi possível conectar ao MyDeck</div>'+
      '<div style="font-size:13px;color:#9aa">O serviço de dados (Supabase) não carregou. Verifique sua conexão ou desative bloqueadores de script e recarregue a página.</div>'+
      '<button onclick="location.reload()" style="margin-top:8px;padding:10px 20px;background:#e63946;color:#fff;border:none;border-radius:6px;font-size:14px;cursor:pointer">Recarregar</button>';
    document.body.appendChild(b);
  });
}

// ── IMAGENS ──────────────────────────────────────────────────────
// FONTE ÚNICA (19/11/2026): imagens de carta vêm da Limitless (CDN do limitlesstcg.com), pasta "tpci" (internacional),
// com arte em PT e EN para todas as coleções abaixo — antes eram 4 fontes (scrydex, pokemontcg.io, tcgdex, pkmncards).
//   padrão: .../tpci/<SET>/<SET>_<NNN>_R_<PT|EN>_<XS|SM|MD|LG>.png  (XS 18 KB · SM 60 KB · MD 92 KB · LG 150 KB)
// Verificado carta a carta (scripts/limitless_check.js): 100% das cartas das coleções mapeadas respondem 200 em PT e EN,
// exceto MEP 093/140 e SVP 085 (a Limitless não tem) e SVP 102 só em PT. A numeração é a mesma da fonte antiga
// (comparado visualmente). O que NÃO está no mapa (legados SM/XY/BW…, cel30) segue na fonte antiga.
// FALLBACK: se uma imagem da Limitless falha, o listener 'error' lá embaixo tenta EN e depois a fonte antiga (imgLmt devolve
// null enquanto LMT_OFF=true, então getBinderImg percorre o caminho antigo sem mexer nele).
const LMT_BASE='https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci/';
const LMT_CODES={me06:'DLR',me05:'PBL',me04:'CRI',me03:'POR',me02:'PFL',meg:'MEG',me2pt5:'ASC',mep:'MEP',
  zsv10pt5:'BLK',rsv10pt5:'WHT',pgo:'PGO',svp:'SVP',sv10:'DRI',sv9:'JTG',sv8pt5:'PRE',sv8:'SSP',sv7:'SCR',
  sv6pt5:'SFA',sv6:'TWM',sv5:'TEF',sv4pt5:'PAF',sv4:'PAR',sv3pt5:'MEW',sv3:'OBF',sv2:'PAL',sv1:'SVI'};
const LMT_REV=Object.fromEntries(Object.entries(LMT_CODES).map(([k,v])=>[v,k]));
const LMT_SKIP={mep:new Set([93,140]),svp:new Set([85])}; // cartas que a Limitless não tem
let LMT_OFF=false;
// lang: 'pt' => arte PT; qualquer outra coisa => EN. size: XS|SM|MD|LG (padrão LG; imgThumb/imgMedium trocam).
function imgLmt(setId,n,lang,size){
  if(LMT_OFF)return null;
  const code=LMT_CODES[setId];if(!code)return null;
  const s=String(n==null?'':n).trim();if(!s)return null;
  const isNum=/^\d+$/.test(s);
  if(isNum&&LMT_SKIP[setId]&&LMT_SKIP[setId].has(parseInt(s,10)))return null;
  const nn=isNum?String(parseInt(s,10)).padStart(3,'0'):s;
  return`${LMT_BASE}${code}/${code}_${nn}_R_${lang==='pt'?'PT':'EN'}_${size||'LG'}.png`;
}
// Caminho antigo (scrydex/pokemontcg.io/tcgdex/pkmncards) para uma carta — usado só como último fallback.
function imgLegacy(setId,n,lang){
  LMT_OFF=true;
  try{return getBinderImg({n:String(n)},setId,lang)||'';}catch(e){return '';}
  finally{LMT_OFF=false;}
}
// A CDN da Limitless NÃO envia CORS (Access-Control-Allow-Origin): serve pra <img>, mas fetch()/canvas falham.
// Quem precisa baixar a imagem como blob (compartilhar leilão) usa esta função pra achar a URL da fonte antiga (que tem CORS).
function imgLegacyFromLmt(url){
  const m=/\/tpci\/([A-Z0-9]+)\/\1_([^_\/]+)_R_(PT|EN)_(XS|SM|MD|LG)\.png/.exec(url||'');
  if(!m||!LMT_REV[m[1]])return null;
  return imgLegacy(LMT_REV[m[1]],m[2],m[3].toLowerCase())||null;
}
window.addEventListener('error',function(e){
  const img=e.target;
  if(!img||img.tagName!=='IMG')return;
  const m=/\/tpci\/([A-Z0-9]+)\/\1_([^_\/]+)_R_(PT|EN)_(XS|SM|MD|LG)\.png/.exec(img.src||'');
  if(!m)return;
  const setId=LMT_REV[m[1]];if(!setId)return;
  if(!img.dataset.lmLang)img.dataset.lmLang=m[3].toLowerCase();
  let next=null;
  if(m[3]==='PT'){next=img.src.replace('_R_PT_','_R_EN_');}                       // 1º: arte EN da própria Limitless
  else{
    let u=imgLegacy(setId,m[2],img.dataset.lmLang);                                  // 2º: fonte antiga
    if(u){next=m[4]==='SM'?imgThumb(u):(m[4]==='MD'?imgMedium(u):u);}
  }
  if(!next||next===img.src)return;
  e.stopImmediatePropagation();                                                      // não deixa o onerror inline esconder a imagem
  img.src=next;
},true);
// me04: 04/10/2026 — mesmo padrão do me05/me2pt5 (arte por idioma, tcgdex slug "me04"; jp = `img` da carta,
// set JP M4 "Ninja Spinner", 3 cartas vêm do MP — ver cards_me04.js). Aceita `n` OU a carta inteira; sem
// `lang` cai no scrydex EN de antes (chamadores genéricos, hero card, etc.).
function imgMe04(nOrCard,lang){
  const isCard=nOrCard&&typeof nOrCard==='object';
  const n=isCard?nOrCard.n:nOrCard;
  if(lang==='jp')return(isCard&&nOrCard.img)||'';
  {const u=imgLmt('me04',n,lang);if(u)return u;}
  if(lang==='pt'||lang==='en'){
    return`https://assets.tcgdex.net/${lang}/me/me04/${String(parseInt(n,10)).padStart(3,'0')}/high.png`;
  }
  return`https://images.scrydex.com/pokemon/me4-${parseInt(n)}/large`;
}
// me03: 04/10/2026 — mesmo padrão do me04/me05 (tcgdex slug "me03"; jp = `img` da carta, set JP M3
// "Nihil Zero" + reimpressões de outros sets — ver cards_me03.js). Sem `lang` = scrydex EN de antes.
function imgMe03(nOrCard,lang){
  const isCard=nOrCard&&typeof nOrCard==='object';
  const n=isCard?nOrCard.n:nOrCard;
  if(lang==='jp')return(isCard&&nOrCard.img)||'';
  {const u=imgLmt('me03',n,lang);if(u)return u;}
  if(lang==='pt'||lang==='en'){
    return`https://assets.tcgdex.net/${lang}/me/me03/${String(parseInt(n,10)).padStart(3,'0')}/high.png`;
  }
  return`https://images.scrydex.com/pokemon/me3-${parseInt(n)}/large`;
}
// me02: 11/12/2026 — mesmo padrão do me03/me04/me05 (tcgdex slug "me02"; jp = `img` da carta, set JP M2
// "Inferno X" + algumas cartas dos decks MBD/MBG e promos — ver cards_me02.js). Aceita `n` OU a carta
// inteira; sem `lang` cai no scrydex EN de antes (chamadores genéricos, hero card, etc.).
function imgMe02(nOrCard,lang){
  const isCard=nOrCard&&typeof nOrCard==='object';
  const n=isCard?nOrCard.n:nOrCard;
  if(lang==='jp')return(isCard&&nOrCard.img)||'';
  {const u=imgLmt('me02',n,lang);if(u)return u;}
  if(lang==='pt'||lang==='en'){
    return`https://assets.tcgdex.net/${lang}/me/me02/${String(parseInt(n,10)).padStart(3,'0')}/high.png`;
  }
  return`https://images.scrydex.com/pokemon/me2-${parseInt(n)}/large`;
}
// me05: 03/10/2026 — mesma estrutura do me2pt5 (arte por idioma, tcgdex slug "me05"):
// pt = arte em português da Copag, en = arte americana, jp = URL pronta no campo `img`
// da carta (limitlesstcg, set JP M5; 3 cartas vêm do set MP — ver cards_me05.js).
// Aceita `n` OU a carta inteira (chamadores genéricos só têm o número). Sem `lang`
// cai no scrydex EN de antes, que é o que os chamadores sem idioma já usavam.
function imgMe05(nOrCard,lang){
  const isCard=nOrCard&&typeof nOrCard==='object';
  const n=isCard?nOrCard.n:nOrCard;
  if(lang==='jp')return(isCard&&nOrCard.img)||'';
  {const u=imgLmt('me05',n,lang);if(u)return u;}
  if(lang==='pt'||lang==='en'){
    return`https://assets.tcgdex.net/${lang}/me/me05/${String(parseInt(n,10)).padStart(3,'0')}/high.png`;
  }
  return`https://images.scrydex.com/pokemon/me5-${parseInt(n)}/large`;
}
// 11/12/2026: aceita número OU carta (JP usa card.img, print M6/MEE/MEM/MEZ/MP carta a carta — ver cabeçalho de cards_me06.js)
function imgMe06(nOrCard,lang){
  const isCard=nOrCard&&typeof nOrCard==='object';
  const n=isCard?nOrCard.n:nOrCard;
  if(lang==='jp')return(isCard&&nOrCard.img)||'';
  const u=imgLmt('me06',n,lang);if(u)return u;
  return`https://images.scrydex.com/pokemon/me6-${parseInt(n)}/large`;
}
// me2pt5: CORRIGIDO 01/10/2026 (pedido do Eduardo: "fichário em português
// mostrando foto em inglês") — trocado de scrydex (sem idioma, só arte EN)
// pra tcgdex, que cataloga este set ("me02.5") com arte própria por idioma.
// `lang` segue o mesmo padrão de imgCel30: 'en' pega a arte americana,
// qualquer outra coisa (undefined incluso) cai em português — não precisa
// de capitalização nem fallback especial porque tcgdex já usa esses 2
// códigos exatamente (pt/en), confirmado card a card nesta sessão.
// JAPONÊS (01/10/2026): Ascended Heroes NÃO tem set japonês próprio — é uma
// compilação de 27 (!) lançamentos JP diferentes (confirmado carta a carta
// via limitlesstcg.com/cards/ASC, campo "JP. Prints"), cada carta com seu
// próprio set/número de origem. Por isso, ao contrário de pt/en (onde a URL
// é sempre calculável só com `n`), jp precisa da carta inteira — guarda a
// URL pronta no campo `img` (hotlink direto no CDN do limitlesstcg, mesmo
// provedor do cel30jp). Aceita `n` OU a carta completa no 1º parâmetro
// pra não quebrar os 2 chamadores genéricos que só têm o número
// (hero card e fallback de imgFn — nenhum dos dois pede jp).
function imgMe2pt5(nOrCard,lang){
  if(lang==='jp'){
    return(nOrCard&&typeof nOrCard==='object'&&nOrCard.img)||'';
  }
  const l=lang==='en'?'en':'pt';
  const n=(nOrCard&&typeof nOrCard==='object')?nOrCard.n:nOrCard;
  {const u=imgLmt('me2pt5',n,l);if(u)return u;}
  const id=String(parseInt(n,10)).padStart(3,'0');
  return`https://assets.tcgdex.net/${l}/me/me02.5/${id}/high.png`;
}
// cel30: CEL30_CC_IMG e imgCel30() agora moram em img_cel30.js (17/10/2026) — o Simulador usa as mesmas artes.
// cel30jp: set japones M6a (checklist DIFERENTE do cel30, nao e so tradução
// — ver cards_cel30_jp.js). CDN confirmado 30/09/2026: mesmo provedor do
// EN, mas pasta "tpc" (nao "tpci") e set "M6a" — numeros 001-103 e as 8
// letras de energia G/R/W/L/P/F/D/M usam o proprio `n` sem padding (o CDN já
// aceita "1" solto, sem zero à esquerda, testado).
function imgCel30Jp(n){
  const code=/^\d+$/.test(n)?parseInt(n,10):n;
  return`https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M6a/M6a_${code}_R_JP_LG.png`;
}
// 11/12/2026: aceita número OU carta (JP usa card.img, print M1L/M1S carta a carta — ver cabeçalho de cards_meg.js)
function imgMeg(nOrCard,lang){
  const isCard=nOrCard&&typeof nOrCard==='object';
  const n=isCard?nOrCard.n:nOrCard;
  if(lang==='jp')return(isCard&&nOrCard.img)||'';
  const u=imgLmt('meg',n,lang);if(u)return u;
  return`https://images.scrydex.com/pokemon/me1-${parseInt(n)}/large`;
}
// LOGO DA COLEÇÃO (12/08/2026) — pedido do Eduardo: mostrar a arte oficial de
// cada set em vez do código (ME06/SV10/etc). Confirmado na doc pública da
// Scrydex (scrydex.com/docs/pokemon/expansions) que o logo sempre segue esse
// padrão fixo: https://images.scrydex.com/pokemon/{expansion-id}-logo/logo
// Bate 100% com o id interno do SET_CATALOG/LEGACY_SETS PRA QUASE TUDO — SV,
// SWSH, SM, XY, BW, HGSS, DP, EX, clássicos. EXCEÇÃO: os sets ME02–ME06/MEG
// (esses SIM têm id de expansion diferente do id interno do site — o mesmo
// motivo pelo qual imgMe04/imgMe03/imgMe02/imgMe05/imgMe06/imgMeg acima usam
// "me4"/"me3"/"me2"/"me5"/"me6"/"me1" em vez de "me04"/"me03"/"me02"/"me05"/
// "me06"/"meg"). CORRIGIDO 12/08/2026: a primeira versão desta função ignorou
// essa exceção e usava o id interno puro — resultado: essas 6 coleções
// carregavam um logo genérico "Pokémon TCG" (a Scrydex responde 200 com uma
// arte placeholder pra id de expansion que não existe, em vez de 404, então
// o <img onerror> nunca disparava pra pegar o emoji de fallback). ME2PT5 e
// MEP não entram na exceção — o id interno já bate com o da Scrydex nesses
// dois.
const SET_LOGO_ID_OVERRIDES={me06:'me6',me05:'me5',me04:'me4',me03:'me3',me02:'me2',meg:'me1'};
// Overrides pra cartas MEP que o pkmncards.com (URL genérica abaixo) não tem —
// achadas individualmente em 16/07/2026 checando site por site (pkmncards não
// cataloga essas ainda, provavelmente por serem promos muito recentes/exclusivas).
// 26 vêm do CDN oficial assets.pokemon.com (mesmo padrão MEP_EN_{n}.png),
// 17 vêm do CDN da tcgcollector.com (sem padrão previsível, URL direta por carta).
// Ver [[project_pokemon_tcg]] antes de mexer aqui de novo.
const MEP_IMG_OVERRIDE={
  46:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_46.png',
  47:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_47.png',
  48:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_48.png',
  49:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_49.png',
  50:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_50.png',
  51:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_51.png',
  52:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_52.png',
  53:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_53.png',
  54:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_54.png',
  72:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_72.png',
  73:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_73.png',
  82:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_82.png',
  83:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_83.png',
  84:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_84.png',
  85:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_85.png',
  94:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_94.png',
  95:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_95.png',
  99:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_99.png',
  100:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_100.png',
  101:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_101.png',
  102:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_102.png',
  103:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_103.png',
  107:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_107.png',
  108:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_108.png',
  109:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_109.png',
  110:'https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/MEP/MEP_EN_110.png',
  55:'https://static.tcgcollector.com/content/images/41/3f/aa/413faa60dd1079901a094874a37d5987b54384788ca8bd7e0f3a675ba4c80211.webp',
  56:'https://static.tcgcollector.com/content/images/b3/7d/94/b37d941db9cd1b81f16f5093b4d60e6b2af13b8f3ded3b9fd384ce42a91acda1.webp',
  57:'https://static.tcgcollector.com/content/images/20/eb/70/20eb70a81fda26eaac3d3e3a8467f8d48cbe0898d8c023ffbd18767accc0a07c.webp',
  58:'https://static.tcgcollector.com/content/images/78/0f/1b/780f1b1c27872aec47e1901b9e6e4047eb476cb408067985ad4640079d18df5f.webp',
  59:'https://static.tcgcollector.com/content/images/e4/67/51/e467512598b5cee7292960177c6ebc12e77f3d6ab9115c0952ec8c1ad0b6edbf.webp',
  60:'https://static.tcgcollector.com/content/images/c8/ff/1c/c8ff1c16ac373a3fa139bb8f5e4c4c22e458727f2d4c1f770025f7a11e62f607.webp',
  61:'https://static.tcgcollector.com/content/images/28/d4/c6/28d4c6dbadee916c1185122e4ce96b1a5584452e0e85495c133dfc9f015ba6e7.webp',
  62:'https://static.tcgcollector.com/content/images/cc/6a/33/cc6a33efa2a8cf3394f2ee7df6b6122306a53163d54e03ba6712f17856bb658c.webp',
  63:'https://static.tcgcollector.com/content/images/08/74/d6/0874d67be78a4bd9825e4edc88000836a3b9c28417efbc04d0a2dadf5e48f668.webp',
  92:'https://static.tcgcollector.com/content/images/a9/71/cb/a971cba625db58900669cd9cce483a9e9c4ed889ab200d40fcdfde03ca0447e9.webp',
  93:'https://static.tcgcollector.com/content/images/9d/b7/a5/9db7a51af4c729807c969548f74034fa809f38b3bb58c378b404f119b23bbc08.webp',
  96:'https://static.tcgcollector.com/content/images/51/e2/8b/51e28b591884a949c45459931bad3405f7d731cda135b53dbb361a3ea6351a1c.webp',
  97:'https://static.tcgcollector.com/content/images/ec/48/28/ec48286e43c64c66bab7d33617f92656fc5bc7e40b5caaca383ee44488a22629.webp',
  98:'https://static.tcgcollector.com/content/images/8b/65/63/8b6563570443b1595d5103d47d83fdc69ad1248b47fbd8919d51ea364bc6b78b.webp',
  104:'https://static.tcgcollector.com/content/images/86/90/08/869008497cda2dd5466d528b92c4f7f90279ea54a241529cf68241074c18f06b.webp',
  105:'https://static.tcgcollector.com/content/images/32/03/19/320319115a12af25e9feea99f189423f73972410ee301c3c0a18298c65837666.webp',
  106:'https://static.tcgcollector.com/content/images/55/47/48/554748fad514a556add0c8180b9eb1a423ff876ab7440b93d0115f75bb4c348f.webp',
};

// 11/12/2026: aceita número OU carta. JP = print japonês da carta (card.img, mesmo ilustrador — ver cabeçalho de cards_mep.js);
// promos sem print JP equivalente caem na imagem EN em vez de ficar em branco.
function imgMep(nOrCard,lang) {
  const isCard=nOrCard&&typeof nOrCard==='object';
  const n=isCard?nOrCard.n:nOrCard;
  if(lang==='jp'){
    if(isCard&&nOrCard.img)return nOrCard.img;
    lang='en';
  }
  const num=parseInt(n);
  // 140 (Snover IR) é entrada duplicada — a carta real já existe em cards_meg.js
  // com imagem funcionando via Scrydex (me1-140). Redireciona pra lá em vez de
  // procurar imagem própria pro "mep:140" que não existe de verdade.
  if(num===140) return imgMeg(140,lang);
  {const u=imgLmt('mep',n,lang);if(u)return u;}   // 19/11/2026: Limitless cobre a MEP quase inteira (falta 093) — overrides abaixo só são fallback
  if(MEP_IMG_OVERRIDE[num]) return MEP_IMG_OVERRIDE[num];
  // pkmncards.com tem a maioria das imagens MEP com URL previsível
  // formato: mebsp_en_{número_com_zeros}_std.jpg
  const pad=String(num).padStart(3,'0');
  return`https://pkmncards.com/wp-content/uploads/mebsp_en_${pad}_std.jpg`;
}

function getPurchaseImg(product){
  const p=product.toLowerCase();
  if(p.includes('me06')||p.includes('reinado')||p.includes('delta reign')||p.includes('esmeralda')||p.includes('storm'))  return imgMe06(1);
  if(p.includes('me05')||p.includes('negrura')||p.includes('pitch'))    return imgMe05(61);
  if(p.includes('me04')||p.includes('caos')||p.includes('chaos'))       return p.includes('quádr')||p.includes('quadr')?imgMe04(15):imgMe04(22);
  if(p.includes('me03')||p.includes('ordem')||p.includes('perfect'))    return imgMe03(63);
  if(p.includes('me02')||p.includes('fogo')||p.includes('phantasmal'))  return imgMe02(13);
  if((p.includes('meg')||p.includes('me01'))&&!p.includes('me04'))      return imgMeg(3);
  if(p.includes('parceiros')||p.includes('partner')||p.includes('mep')) return imgMep(38);
  return imgMe04(22);
}


// Cadeia de fallback de imagem: quando o CDN principal (scrydex) ainda não tem
// a carta (comum em sets recém-lançados, ex. ME05 Escuridão Absoluta em jul/2026,
// ou promos MEP), tenta o CDN alternativo (tcgdex) antes de esconder a imagem.
function imgAltUrl(setId,n){
  const num=parseInt(n,10);const safe=isNaN(num)?n:num;
  const map={
    // slug confirmado 01/10/2026: "me02.5" (não "me2pt5") — ver imgMe2pt5()
    me2pt5:`https://assets.tcgdex.net/en/me/me02.5/${safe}/high.png`,
    me05:`https://assets.tcgdex.net/en/me/me05/${safe}/high.png`,
    me06:`https://assets.tcgdex.net/en/me/me06/${safe}/high.png`,
    me04:`https://assets.tcgdex.net/en/me/me04/${safe}/high.png`,
    me03:`https://assets.tcgdex.net/en/me/me03/${safe}/high.png`,
    me02:`https://assets.tcgdex.net/en/me/me02/${safe}/high.png`,
    meg: `https://assets.tcgdex.net/en/me/me01/${safe}/high.png`,
    mep: `https://assets.tcgdex.net/en/me/mep/${safe}/high.png`,
  };
  return map[setId]||null;
}
// Handler global reusado nos onerror de <img> do fichário — tenta o CDN alternativo
// uma única vez (via data-img-try) e só então cai no placeholder "sem imagem".
// PERF 03/08/2026 (auditoria): versão thumbnail de qualquer URL de carta.
// Grids/listas usam /small do scrydex (~10x mais leve que /large); modal e zoom
// continuam com /large. pokemontcg.io já serve o tamanho pequeno por padrão.
function imgThumb(url){
  if(typeof url!=='string')return url;
  // 19/11/2026: Limitless — LG (150 KB) vira SM (60 KB, 274×381) nas grades/listas.
  if(url.includes('/tpci/')&&/_LG\.png$/.test(url))return url.replace(/_LG\.png$/,'_SM.png');
  if(url.includes('images.scrydex.com'))return url.replace(/\/large$/,'/small');
  // 17/10/2026: ME2.5/ME03/ME04/ME05 vêm do tcgdex em /high.png (~320 KB por carta). /low.webp tem 245×337 e
  // ~15–25 KB (medido nas mesmas cartas) — mais que suficiente pro tamanho de grade/fichário. Impressão
  // (imgMedium) e o modal da carta continuam na arte grande.
  if(url.includes('assets.tcgdex.net')&&/\/high\.png$/.test(url))return url.replace(/\/high\.png$/,'/low.webp');
  return url;
}
// PERF 18/08/2026: variante intermediária pra impressão/PDF — /small (~55KB)
// fica granulado demais quando impresso em 63x88mm; /large (~680KB) é peso
// desnecessário pra isso. /medium (~90KB) é o meio-termo, só pro fichário
// virar PDF/impresso — grids continuam em /small.
function imgMedium(url){
  if(typeof url!=='string')return url;
  if(url.includes('/tpci/')&&/_LG\.png$/.test(url))return url.replace(/_LG\.png$/,'_MD.png');
  if(url.includes('images.scrydex.com'))return url.replace(/\/large$/,'/medium');
  return url;
}
function handleCardImgError(img,setId,n){
  if(img.dataset.imgTry!=='1'){
    const alt=imgAltUrl(setId,n);
    if(alt){img.dataset.imgTry='1';img.src=alt;return;}
  }
  img.style.display='none';
  if(img.nextElementSibling)img.nextElementSibling.style.display='flex';
}
function getBinderImg(c,setId,lang){
  // 11/12/2026: sets da era Escarlate e Violeta/Espada e Escudo (e qualquer um que tenha JP fechado carta a carta) guardam o print
  // japonês em card.img (campos nameJp/img — ver cabeçalho do cards_*.js). Vale antes de qualquer fonte por set. cel30* tem fluxo próprio.
  if(lang==='jp'&&c&&c.img&&!/^cel30/.test(setId))return c.img;
  // CORRIGIDO 30/09/2026: cel30 não estava nesta lista — como o `n` das
  // cartas dele não é numérico puro (RGB, "4/102" da Coleção Clássica, "MEE
  // 009" das energias), a função caía direto no fallback genérico do fim
  // (imgMe04, Caos Ascendente) pra TODAS as cartas do set, sem nem tentar o
  // parseInt(c.n) reportado pelo Eduardo ("fotos buscando de caos
  // ascendente em vez da coleção de 30 anos"). imgCel30() já faz seu
  // próprio parsing (número com 3 dígitos / índice CC / letra RGB), então
  // entra antes do parseInt(c.n) genérico abaixo. `lang` (piloto do seletor
  // de idioma do Fichário) só é usado aqui — os outros sets nem têm arte
  // multi-idioma ainda.
  if(setId==='cel30') return imgCel30(c.n,lang);
  // cel30jp/cel30cn: checklists PRÓPRIOS (não são o cel30 traduzido — ver
  // cards_cel30_jp.js/cards_cel30_cn.js). cel30cn já guarda a URL da arte
  // em c.img (hotlink direto no pokipair.com, único checklist chinês achado
  // — limitlesstcg não cataloga simplificado); cel30jp usa o CDN do
  // limitlesstcg como o EN, só que na pasta/set M6a.
  if(setId==='cel30jp') return imgCel30Jp(c.n);
  // listas chinesas (cel30cn, zsv10pt5cn…): a própria carta guarda a URL da arte
  if(/cn$/.test(setId)) return c.img||'';
  const n=parseInt(c.n);
  // 19/11/2026: Limitless primeiro (ver bloco LMT_* acima). JP/CN dos sets que têm print japonês seguem no caminho antigo (c.img).
  if(!((lang==='jp'||lang==='cn')&&(setId==='me2pt5'||setId==='me05'||setId==='me04'||setId==='me03'||setId==='me02'||setId==='meg'||setId==='mep'||setId==='me06'))){
    const lu=imgLmt(setId,c.n,lang||(setId==='me2pt5'?'pt':undefined));
    if(lu)return lu;
  }
  if(setId==='me2pt5') return imgMe2pt5(c,lang);
  if(setId==='me06') return imgMe06(c,lang);
  if(setId==='me05') return imgMe05(c,lang);
  if(setId==='me03') return imgMe03(c,lang);
  if(setId==='me02') return imgMe02(c,lang);
  if(setId==='meg')  return imgMeg(c,lang);
  if(setId==='mep')  return imgMep(c,lang);
  // svp usa o fallback genérico sv* logo abaixo (pokemontcg.io CDN)
  if(setId==='me04') return imgMe04(c,lang);
  // Raio Preto (Black Bolt) e Fogo Branco (White Flare) — EV10.5, jul/2025.
  // Adicionados 19/08/2026 (indicação de usuário). IDs oficiais pokemontcg.io
  // (zsv10pt5/rsv10pt5) não começam com "sv" — não caem no fallback genérico
  // abaixo, por isso entram explicitamente aqui antes dele.
  if(setId==='zsv10pt5'||setId==='rsv10pt5'){
    const num=isNaN(n)?c.n:n;
    return `https://images.pokemontcg.io/${setId}/${num}.png`;
  }
  // Sets Escarlate e Violeta — imagens via pokemontcg.io CDN (público)
  // Usa número sem zero à esquerda (padrão do CDN) ou o valor original para cartas especiais (TG01, ACE01...)
  if(setId.startsWith('sv')||setId==='pgo'||(window.LEGACY_SETS||[]).some(s=>s.id===setId)){
    const num=isNaN(n)?c.n:n;
    // FIX 18/08/2026: "Celebrations: Classic Collection" (cel25c) é um caso
    // especial no pokemontcg.io — cada card real tem id tipo "cel25c-4_A"
    // (ou _A1.._A4 pras variantes de arte de algumas cartas), e o arquivo de
    // imagem segue esse mesmo sufixo (".../cel25c/4_A.png"). Sem o "_A" a
    // URL dá 404 pra TODAS as 25 cartas do set (reportado no console: 51+
    // erros 404 em cel25c/*.png). Confirmado direto na API oficial.
    if(setId==='cel25c') return `https://images.pokemontcg.io/${setId}/${num}_A.png`;
    return `https://images.pokemontcg.io/${setId}/${num}.png`;
  }
  return imgMe04(n);
}

// ── CÂMBIO ──────────────────────────────────────────────────────
let USD_BRL=5.70,EUR_BRL=6.30;
async function fetchCambio(){
  try{
    const[ur,er]=await Promise.all([
      fetch('https://open.er-api.com/v6/latest/USD'),
      fetch('https://open.er-api.com/v6/latest/EUR')
    ]);
    const[ud,ed]=await Promise.all([ur.json(),er.json()]);
    USD_BRL=ud.rates.BRL;EUR_BRL=ed.rates.BRL;
    const el=document.getElementById('usd-brl');
    if(el)el.textContent=`USD/BRL R$${USD_BRL.toFixed(2)}`;
  }catch(e){}
}
// Câmbio ficava travado no valor do momento do login — se a aba fica aberta
// por horas o R$/USD exibido e usado no EV envelhece. Atualiza sozinho.
setInterval(()=>{ if(document.visibilityState==='visible') fetchCambio(); }, 30*60*1000);

// ── PREÇOS AO VIVO (TCGDex — CardMarket EUR + TCGPlayer USD) ─────
const TCGDX={
  me2pt5:'me02.5',me04:'me04',me03:'me03',me02:'me02',meg:'me01',mep:'mep',
  sv1:'sv1',sv2:'sv2',sv3:'sv3',sv3pt5:'sv3pt5',sv4:'sv4',sv4pt5:'sv4pt5',
  sv5:'sv5',sv6:'sv6',sv6pt5:'sv6pt5',sv7:'sv7',sv8:'sv8',sv8pt5:'sv8pt5',
  sv9:'sv9',sv10:'sv10',
  // Raio Preto/Fogo Branco — id tcgdex ainda não confirmado manualmente —
  // deixado best-effort (mesmo id do pokemontcg.io) — se não bater, o fetch
  // simplesmente falha em silêncio (try/catch) e o preço estático continua valendo.
  zsv10pt5:'zsv10pt5',rsv10pt5:'rsv10pt5'
};
const LP_KEY='lp_v2',LP_TTL=24*3600*1000;
const _lp={};  // {setId: {cardN: {eur:float|null, usd:float|null}}}

async function fetchLivePrices(setId,cards){
  const tid=TCGDX[setId];if(!tid)return;
  // Tenta cache local (24h)
  try{
    const raw=localStorage.getItem(LP_KEY+'_'+setId);
    if(raw){const{ts,p}=JSON.parse(raw);if(Date.now()-ts<LP_TTL){_lp[setId]=p;renderBinder();return;}}
  }catch(e){}
  // Apenas cards valiosos (>R$5) para minimizar chamadas API
  const val=cards.filter(c=>(c.price||0)>5);
  const ps={};const B=8;
  for(let i=0;i<val.length;i+=B){
    await Promise.all(val.slice(i,i+B).map(async c=>{
      try{
        const r=await fetch(`https://api.tcgdex.net/v2/en/cards/${tid}-${c.n}`);
        if(!r.ok)return;const d=await r.json();
        const eu=d.pricing?.cardmarket?.trend||null;
        const us=d.pricing?.tcgplayer?.holofoil?.marketPrice||null;
        if(eu!=null||us!=null)ps[c.n]={eur:eu?eu*EUR_BRL:null,usd:us?us*USD_BRL:null};
      }catch(e){}
    }));
  }
  _lp[setId]=ps;
  try{localStorage.setItem(LP_KEY+'_'+setId,JSON.stringify({ts:Date.now(),p:ps}));}catch(e){}
  renderBinder();
  _updateModalPrice();
}

// Atualiza preço no modal se estiver aberto quando os preços ao vivo chegarem
let _modalCard=null,_modalSet=null;
function _updateModalPrice(){
  const sub=document.querySelector('#mbinder-content .mbinder-sub');
  if(!sub||!_modalCard||!_modalSet)return;
  const dp=lprice(_modalSet,_modalCard.n,_modalCard.price);
  const live=!!_lp[_modalSet]?.[_modalCard.n];
  sub.innerHTML=`#${_modalCard.n} · ${_modalCard.type||''} · ${_modalCard.rare||''} ${dp?`· R$${fmtR(dp)}${live?' <span style="color:var(--teal);font-size:10px">● ao vivo</span>':''}`:''}`;
}

// Média das 3 fontes: CardMarket BRL, TCGPlayer BRL, preço hardcoded BRL
function lprice(setId,n,fallback){
  // REGRA (jul/2026): o campo price dos cards_*.js é o preço BR praticado (menor
  // preço Liga Pokémon). O mercado BR é MAIS caro que US/EU convertido para chases,
  // então NUNCA rebaixar o estático com médias internacionais (o antigo ×0.67
  // derrubava Greninja Gold de R$939 para ~R$155).
  if(fallback&&fallback>0)return fallback;
  // Sem preço estático → usa internacional convertido como estimativa
  const p=_lp[setId]?.[n];
  if(!p)return fallback;
  const v=p.usd||p.eur;
  return v?+v.toFixed(2):fallback;
}

// ── ESTADO ──────────────────────────────────────────────────────
let purchases=[],pulledCards=[],collected=new Set(),collectedQty=new Map(),valueHistory=[],cardListings=[],buyOrders=[];

// ── VERSÕES ──────────────────────────────────────────────────────
// CORRIGIDO 18/08/2026: N era #c8cfe8, quase igual a var(--border) — ver
// mesma correção em VERSIONS (fichario_patch.js).
const VER_COLOR={N:'#7c5cff',F:'#118ab2',RH:'#06d6a0',SP:'#ff6b35'};
const VER_LABEL={N:'Normal',F:'Foil',RH:'Reverse Holo',RH2:'Reverse Holo (Bola)',SP:'Especial'};
const VER_SHORT={N:'N',F:'F',RH:'RH',RH2:'RH2',SP:'★'};

function getSlots(c,setId){
  const r=c.rare||'';
  // listas chinesas de coleção SV: uma vaga por número (as variantes de reverse ficam de fora)
  if(/^(z|r)?sv\w+cn$/.test(setId)) return [{ver:(r==='Comum'||r==='Incomum'||r==='Rara')?'N':'F',price:0}];
  if(!c.base) return [{ver:'SP',price:c.price}];
  // 12/11/2026 (André): os 3 Estádios de ME06 (Legendary Pyroduct/Summit/Trench,
  // lados Left e Right = 094–099) só existem na versão NORMAL — sem reverse nem foil.
  // Conferido no banco: só havia marcas :N nessas 6 cartas (nada é orfanado).
  if(setId==='me06'&&/^09[4-9]$/.test(String(c.n))) return [{ver:'N',price:c.price}];
  // ME2.5(ASC) — Heróis Excelsos (01/10/2026, confirmado via tcgdex
  // variants_detailed + cruzado contra ninthpocket.com/sets/ascended-heroes
  // e binderforge.com, que batem no mesmo número: 140 cartas): diferente de
  // QUALQUER outro set ME/SV já catalogado aqui, toda carta Pokémon
  // Comum/Incomum/Rara nasce com DOIS reverse holo distintos (Energia +
  // um padrão de bola/Equipe Rocket), não um só — por isso o 3º slot 'RH2'
  // aqui, exclusivo deste set. Treinador/Energia (38 cartas, mesma faixa de
  // raridade) continuam com só 1 reverse — tratamento genérico mais abaixo,
  // sem mudança. Rara Dupla (ex) e secretas (218+) não entram aqui (já
  // retornam antes: base:false acima, 'Dupla' logo abaixo).
  if(setId==='me2pt5'&&c.category!=='Treinador'&&c.category!=='Energia'&&(r==='Comum'||r==='Incomum'||r==='Rara')){
    if(r==='Rara') return [{ver:'F',price:c.price},{ver:'RH',price:c.priceRH||null},{ver:'RH2',price:null}];
    return [{ver:'N',price:c.price},{ver:'RH',price:c.priceRH||null},{ver:'RH2',price:null}];
  }
  // CORRIGIDO 01/10/2026 (pedido do Eduardo, confirmado contra
  // tcgplayer.com/content/article/Collector-s-Guide-to-Pokémon-TCG-30th-Celebration):
  // o set 30th Celebration (cel30/cel30jp/cel30cn) é "all-foil" — TODA carta
  // da base, até as Comuns, nasce só em foil, sem reverse holo nem versão
  // normal. Sem este caso especial, Comum/Rara/Rara Ilustrada desse set
  // caíam nos ramos genéricos mais abaixo (N+RH ou F+RH), pedindo uma 2ª
  // versão que não existe fisicamente. JP/CN assumidos iguais (mesmo
  // gimmick do produto, não confirmado 1:1 fora do set em inglês).
  if(setId==='cel30'||setId==='cel30jp'||setId==='cel30cn') return [{ver:'F',price:c.price}];
  if(r.includes('Dupla')||r.includes('RR')) return [{ver:'F',price:c.price}];
  // Raridade "Rara" nos sets modernos (ME/SV): a impressão padrão já nasce holo,
  // mas mantemos o slot "N" mesmo assim — remover ele em 09/07/2026 órfãou os
  // registros já coletados de quem tinha marcado a versão N dessas cartas
  // (o app parava de reconhecer o slot e a carta "sumia" do fichário/estatísticas,
  // embora o registro continuasse no Supabase). Ver [[feedback_coding]].
  // CORRIGIDO 24/07/2026: o branch abaixo era `r.startsWith('Rara ')&&!r.includes('Ultra')`
  // — pego geral demais. Até ontem só existiam raridades ME/SV nesse vocabulário
  // (lista abaixo), então funcionava por acidente. Hoje os sets legados (SM/XY/
  // BW/HGSS/DP/EX/Classic) trouxeram dezenas de raridades "Rara X" que NÃO têm
  // reverse-holo físico (GX/EX/V/VMAX/VSTAR, Rainbow, Secreta, Shiny, Incrível,
  // Radiante, BREAK, Prime, Star) — o branch antigo inventava uma 2ª versão (RH)
  // que não existe, inflando o master set com um slot impossível de completar.
  // A lista abaixo trava o comportamento EXATO de antes pros rótulos que já
  // existiam em produção (evita orfanar coleção já marcada — ver
  // [[feedback_coding]]); 'Rara Ultra' fica de fora de propósito, igual sempre
  // esteve (cai no N+RH do final, sem mudança).
  // CORRIGIDO 30/07/2026 (bug relatado pelo Eduardo: "vários fichários de
  // coleções de 2024 pra trás não estão salvando as cartas marcadas") — a
  // condição abaixo (r==='Rara') foi escrita pensando SÓ em sets modernos
  // (ME/SV), onde "Rara" nasce impressa só em holo. Mas nos sets legados
  // (SM/XY/BW/HGSS/DP/EX/Classic) "Rara"/"Rare" é a raridade comum antiga —
  // NÃO nasce holo, tem print Normal + reverse holo igual Comum/Incomum
  // (só "Rara Holo", que é um rótulo DIFERENTE, é que nasce holo mesmo nos
  // sets antigos). Como esta condição batia com r==='Rara' em QUALQUER set,
  // as 2140+ cartas "Rara" dos sets legados (populados 24/07/2026) perderam
  // o slot N do dia pro outro — quem marcava a versão Normal via não via
  // opção nenhuma de N pra clicar (só F/RH), e quem já tinha marcado antes
  // ficou com o registro órfão no Supabase (não deletado, só invisível na
  // tela — mesmo padrão do bug de 13/07 documentado abaixo, só que ao
  // contrário). 'Rara Holo'/'Rara Brilhante'/'Rara Ilustrada'/'Rara
  // Ilustrada Especial' não existem em nenhum set legado (conferido), então
  // continuam holo-only em qualquer set sem risco.
  const isLegacySet=(window.LEGACY_SETS||[]).some(s=>s.id===setId);
  if((r==='Rara'&&!isLegacySet)||r==='Rara Holo'||r==='Rara Brilhante'||r==='Rara Ilustrada'||r==='Rara Ilustrada Especial'){
    // CORRIGIDO 13/07/2026: cartas "Rara"/"Rara Holo" nos sets modernos (ME/SV)
    // nascem impressas SÓ em holo — não existe versão Normal física (conferido
    // contra pokecottage.com: Chesnaught, Ho-Oh, Delphox etc. só têm holo/reverse
    // holo). O slot N antigo inflava o master set com uma versão que não existe.
    // Registros antigos marcados como :N foram migrados para :F no Supabase
    // (ver migracao_rara_holo_n_para_f.sql) antes desta mudança, então nenhuma
    // coleção existente foi perdida. Ver [[feedback_coding]].
    return [
      {ver:'F',price:c.priceF||c.price},
      {ver:'RH',price:c.priceRH||(c.price?+(c.price*1.2).toFixed(2):null)}
    ];
  }
  // NOVO 24/07/2026 — raridades holo-únicas dos sets legados recém-populados
  // (nenhum usuário tinha coleção marcada nesses sets antes de hoje, então não
  // há risco de orfanar registro nenhum ao introduzir esse slot único agora).
  const RARA_HOLO_UNICA_LEGADA=['Rara Holo EX','Rara Holo GX','Rara Holo V','Rara Holo VMAX',
    'Rara Holo VSTAR','Rara Holo LV.X','Rara BREAK','Rara Incrível','Rara Radiante','Rara Rainbow',
    'Rara Secreta','Rara Shiny','Rara Shiny GX','Rara Shiny V','Rara Star','Rara Prime'];
  if(RARA_HOLO_UNICA_LEGADA.includes(r)) return [{ver:'SP',price:c.price}];
  // MEP: só tem IR (SP)
  if(setId==='mep'||setId==='svp') return [{ver:'SP',price:c.price}];
  return [{ver:'N',price:c.price},{ver:'RH',price:c.priceRH||(c.price?+(c.price*1.2).toFixed(2):null)}];
}

function slotKey(pfx,n,ver){return`${pfx}${n}:${ver}`;}

// ── OUTBOX (backup local + auto-sync) — fichário ────────────────────
// 20/08/2026. Quando marcar/desmarcar carta falha por QUEDA DE CONEXÃO
// (não por erro de negócio do banco — RLS, validação etc, esse continua
// revertendo e avisando na hora), guarda a intenção no localStorage em vez
// de desfazer a marcação na tela. Assim que a conexão volta — evento
// 'online' do navegador + retry a cada 20s como reforço, porque nem todo
// navegador/rede dispara 'online' de forma confiável — tenta sincronizar
// sozinho, na ordem em que foi guardado.
// Por que é seguro pra esse caso específico: cada slot_key só tem 2 estados
// (coletado / não coletado) e a gravação é upsert/delete por slot_key — não
// duplica nem interessa em qual ordem várias tentativas cheguem, o
// resultado final converge sempre pro mesmo estado. Esse padrão NÃO foi
// usado no leilão (dar lance) de propósito: lance depende do valor mínimo
// no momento exato e do prazo, guardar e reenviar depois daria uma falsa
// sensação de "já dei o lance" quando ele pode chegar tarde ou inválido —
// lá o certo é erro imediato e claro, como já está.
const MD_OUTBOX_KEY='md_collection_outbox_v1';
// Sem rede o supabase-js não lança: devolve {error, status:0}.
function mdIsNetworkError(res){return !!(res&&res.error)&&(res.status===0||navigator.onLine===false);}
function mdOutboxRead(){
  try{return JSON.parse(localStorage.getItem(MD_OUTBOX_KEY)||'{}');}catch(e){return{};}
}
function mdOutboxWrite(ob){
  try{localStorage.setItem(MD_OUTBOX_KEY,JSON.stringify(ob));}catch(e){console.error('[outbox] falha ao salvar localStorage',e);}
}
// A fila guarda de quem é a marcação (o mesmo aparelho pode ter outra conta) e a quantidade.
function mdOutboxSet(slotKey,action,qty,origins){
  const ob=mdOutboxRead();
  ob[slotKey]={action,ts:Date.now(),user:uid(),qty,origins};
  mdOutboxWrite(ob);
}
function mdOutboxClear(slotKey){
  const ob=mdOutboxRead();
  if(ob[slotKey]){delete ob[slotKey];mdOutboxWrite(ob);}
}
function mdOutboxCount(){return Object.keys(mdOutboxRead()).length;}
// Reaplica sobre collected/collectedQty as pendências ainda não
// sincronizadas — chamado logo depois de carregar os dados do servidor em
// loadAll(), senão um card marcado offline "voltaria a desmarcar" na tela
// assim que os dados do servidor (que ainda não têm essa gravação) chegam.
function mdOutboxApplyToLocalState(){
  const ob=mdOutboxRead();
  for(const slotKey in ob){
    const e=ob[slotKey];
    if(e.user&&e.user!==uid()) continue;
    if(e.action==='add'){collected.add(slotKey);if(e.qty)collectedQty.set(slotKey,{qty:e.qty,origins:e.origins||[]});else if(!collectedQty.has(slotKey))collectedQty.set(slotKey,{qty:1,origins:[]});}
    else{collected.delete(slotKey);collectedQty.delete(slotKey);}
  }
}
let mdOutboxSyncing=false;
async function mdOutboxSync(){
  if(mdOutboxSyncing||!sbClient||!uid()) return;
  const ob=mdOutboxRead();
  const keys=Object.keys(ob);
  if(!keys.length) return;
  mdOutboxSyncing=true;
  for(const slotKey of keys){
    const entry=ob[slotKey];
    if(entry.user&&entry.user!==uid()) continue;
    try{
      let res;
      if(entry.action==='add'){
        const row={slot_key:slotKey,user_id:uid(),quantity:entry.qty||1};
        if(entry.origins)row.origins=entry.origins;
        res=await sbClient.from('collection').upsert(row,{onConflict:'user_id,slot_key'});
      }else{
        res=await sbClient.from('collection').delete().eq('slot_key',slotKey).eq('user_id',uid());
      }
      if(mdIsNetworkError(res))throw res.error; // ainda sem rede: fica na fila
      const error=res.error;
      if(error){
        // chegou no servidor mas foi rejeitado (erro de negócio) — re-tentar
        // sozinho não resolve, reverte o estado otimista e avisa.
        console.error('[outbox] erro ao sincronizar',slotKey,error);
        mdOutboxClear(slotKey);
        if(entry.action==='add'){collected.delete(slotKey);collectedQty.delete(slotKey);}
        else{collected.add(slotKey);collectedQty.set(slotKey,{qty:1,origins:[]});}
        toast('Não foi possível sincronizar uma carta — revertida','error');
      }else{
        mdOutboxClear(slotKey);
      }
    }catch(e){
      // ainda sem conexão — deixa na fila e para por aqui, tenta tudo de
      // novo na próxima chamada (evento online ou o timer de 20s)
      console.warn('[outbox] ainda sem conexão, mantendo na fila',slotKey,e);
      mdOutboxSyncing=false;
      return;
    }
  }
  mdOutboxSyncing=false;
  renderBinder();updateDashProgress();
  const remaining=mdOutboxCount();
  const dotClass=document.getElementById('status-dot')?.className||'';
  if(remaining===0&&dotClass.includes('dot-warning')){
    setStatus('Online ✓','ok'); // tudo sincronizado, tira o aviso de pendência
  }else if(remaining>0){
    setStatus(`Sincronizando ${remaining} pendência(s)...`,'warning');
  }
}
window.addEventListener('online',()=>{mdOutboxSync();});
setInterval(()=>{if(mdOutboxCount()>0)mdOutboxSync();},20000);

// ── CARREGAR ──────────────────────────────────────────────────────
// Busca todas as linhas de uma query paginando em blocos de 1000 (limite
// padrão de "Max Rows" do PostgREST/Supabase) — sem isso, tabelas com mais
// de 1000 registros (ex: collection de quem já coletou muitas cartas)
// ficam travadas exatamente em 1000 linhas lidas, mesmo com mais no banco.
async function fetchAllRows(queryFactory){
  const pageSize=1000;let from=0;let all=[];
  while(true){
    const{data,error}=await queryFactory().range(from,from+pageSize-1);
    if(error) return{data:null,error};
    all=all.concat(data||[]);
    if(!data||data.length<pageSize) break;
    from+=pageSize;
  }
  return{data:all,error:null};
}
// 02/09/2026 — guarda de reentrância: loadAll() é disparado toda vez que
// onAuthStateChange recebe um evento que não seja TOKEN_REFRESHED (ex:
// SIGNED_IN). Isso pode acontecer mais de uma vez em sequência rápida —
// principalmente com várias abas do navegador logadas na mesma conta (o
// supabase-js propaga o evento de sessão entre abas via localStorage) ou
// durante uma reconexão instável. Sem essa guarda, cada disparo abria as 6
// queries de novo (+ até 2 retries cada, se a conexão estivesse ruim),
// multiplicando pedidos ao Supabase sem necessidade — foi um dos fatores
// do pico de tráfego de 01/09. Mesmo padrão de INICIO_FEED_REQ (inicio.js).
let _loadAllPromise = null;
async function loadAll(){
  if(_loadAllPromise) return _loadAllPromise;
  _authLoadState='loading'; // ver o handler de onAuthStateChange: evita refazer tudo a cada volta à aba
  _loadAllPromise = _loadAllImpl();
  try{
    return await _loadAllPromise;
  } finally {
    _loadAllPromise = null;
    if(_authLoadState==='loading') _authLoadState='fail'; // saiu sem concluir (sem login, erro, exceção)
  }
}
async function _loadAllImpl(){
  setStatus('Conectando...','warning');
  if(!uid()){setStatus('Faça login','warning');return;}
  if(!sbClient){
    // Cliente Supabase não inicializou (CDN do supabase-js não carregou pro
    // usuário) — diferencia esse caso no console pra não confundir com
    // instabilidade real do Supabase.
    setStatus('Erro de conexão','error');
    console.error('loadAll: sbClient é null — Supabase CDN não carregou');
    return;
  }
  const myUid=uid();
  // Cada "query" abaixo é uma fábrica (função que retorna a promise), não a
  // promise já disparada — assim dá pra reexecutar só as que falharem, sem
  // repetir as que já deram certo.
  const queryFactories=[
    ()=>sbClient.from('purchases').select('*').eq('user_id',myUid).order('date',{ascending:false}),
    ()=>sbClient.from('pulled_cards').select('*').eq('user_id',myUid).order('id',{ascending:true}),
    // CORRIGIDO 02/11/2026 (relato de usuário com 1425 cartas: "marco que tenho e ao voltar some"): fetchAllRows
    // pagina em blocos de 1000 e esta consulta NÃO tinha ORDER BY — sem ordem fixa o Postgres pode devolver
    // linhas repetidas/faltando entre as páginas (as linhas recém-gravadas mudam de posição no heap), então quem
    // passa de 1000 cartas via parte da coleção "sumir" ao recarregar, mesmo com tudo salvo no banco.
    // slot_key é único por usuário (collection_user_slot_unique), então ordena de forma estável.
    ()=>fetchAllRows(()=>sbClient.from('collection').select('slot_key,quantity,origins').eq('user_id',myUid).order('slot_key',{ascending:true})),
    ()=>sbClient.from('value_history').select('date,total_value,val_col,val_dex,val_cb').eq('user_id',myUid).order('date',{ascending:true}),
    ()=>sbClient.from('card_listings').select('*').eq('user_id',myUid).order('created_at',{ascending:false}),
    ()=>sbClient.from('buy_orders').select('*').eq('buyer_id',myUid).order('created_at',{ascending:false})
  ];
  const okData=r=>(r.status==='fulfilled'&&!r.value?.error)?(r.value.data||[]):null;
  const isFail=r=>r.status==='rejected'||r.value?.error;
  // Promise.allSettled em vez de Promise.all: se o Supabase estiver
  // instável e só 1 das 6 queries falhar, as outras 5 continuam sendo
  // usadas — antes, qualquer falha isolada derrubava a dashboard inteira
  // com "Erro de conexão", mesmo com o resto dos dados disponível.
  let results=await Promise.allSettled(queryFactories.map(f=>f()));
  // Retry automático: instabilidade do Supabase costuma ser passageira (1-2s),
  // então antes de mostrar dado incompleto pro usuário (ex: "coleção sumiu"),
  // tenta de novo só as queries que falharam, com espera crescente (1.5s,
  // 3s). Assim o usuário só vê o resultado final, quase sempre correto, em
  // vez de um número errado que depois "conserta sozinho" e assusta.
  for(let attempt=1;attempt<=2;attempt++){
    const failedIdx=results.map((r,i)=>isFail(r)?i:-1).filter(i=>i>=0);
    if(!failedIdx.length) break;
    setStatus(`Conectando... (tentativa ${attempt+1})`,'warning');
    await new Promise(r=>setTimeout(r,attempt*1500));
    const retried=await Promise.allSettled(failedIdx.map(i=>queryFactories[i]()));
    failedIdx.forEach((origIdx,j)=>{results[origIdx]=retried[j];});
  }
  const[rp,rc,rcol,rvh,rlst,rbo]=results;
  const failedCount=results.filter(isFail).length;
  const dp=okData(rp),dc=okData(rc),dcol=okData(rcol),dvh=okData(rvh),dlst=okData(rlst),dbo=okData(rbo);
  if(Array.isArray(dp))purchases=dp;
  if(Array.isArray(dc))pulledCards=dc;
  if(Array.isArray(dcol)){
    collected=new Set(dcol.map(r=>r.slot_key));
    collectedQty=new Map(dcol.map(r=>[r.slot_key,{qty:r.quantity||1,origins:r.origins||[]}]));
    // reaplica marcações feitas offline nesta ou numa sessão anterior que
    // ainda não confirmaram no servidor — senão elas "desapareceriam" da
    // tela assim que os dados do servidor (desatualizados) chegam aqui.
    mdOutboxApplyToLocalState();
  }
  if(Array.isArray(dvh))valueHistory=dvh;
  if(Array.isArray(dlst))cardListings=dlst;
  if(Array.isArray(dbo))buyOrders=dbo;
  if(failedCount===results.length){
    // as 6 falharam — sem dados nenhum pra mostrar, aí sim é erro de conexão
    setStatus('Erro de conexão','error');
    console.error('loadAll: todas as queries falharam',results);
    return;
  }
  if(failedCount>0){
    setStatus('Conexão instável','warning');
    console.warn('loadAll: '+failedCount+' de '+results.length+' queries falharam — mostrando dados parciais',results);
    _authLoadState='partial';
  }else{
    setStatus('Online ✓','ok');
    _authLoadState='ok';
  }
  fetchCambio();  // atualiza USD_BRL e EUR_BRL para conversão de preços
  // 19/11/2026: try/catch — na página do fichário novo (sem os painéis do Dashboard) o renderAll antigo pode rodar antes de ser
  // neutralizado e quebrar por elemento nulo; sem isso o resto da carga (fichários personalizados, preços, fila offline) era pulado.
  try{renderAll();}catch(e){console.warn('[loadAll] renderAll falhou (página sem os painéis do site)',e);}
  loadCustomBinders();
  try{renderTabs();}catch(e){console.warn('[loadAll] renderTabs falhou',e);}
  if(typeof initFichario==='function')initFichario();
  mdOutboxSync(); // tenta sincronizar qualquer pendência de sessão anterior
  // Carrega preços ao vivo para o set inicial
  const{cards:_initCards}=getSetData();
  fetchLivePrices(currentSet,_initCards);
  // Se a URL já chegou com #aba (link compartilhado, recarregou a página,
  // favorito etc.), navega pra ela agora que os dados terminaram de
  // carregar — antes disso o fichário renderizaria sem a coleção do usuário.
  routeFromHash();
}
let _statusHideT=null;
function setStatus(txt,state){
  const el=document.getElementById('status-txt');if(el)el.textContent=txt;
  const dot=document.getElementById('status-dot');if(dot)dot.className=`dot dot-${state}`;
  // 17/12/2026 (pedido do Eduardo): "Online ✓" e "Conectando..." saíram do topo. Avisos de problema
  // (erro, conexão instável, salvando depois) continuam aparecendo; recados de sucesso somem em 3 s.
  const quiet=(state==='ok'&&/^Online/.test(txt))||txt==='Conectando...';
  [el,dot].forEach(x=>{if(x)x.style.display=quiet?'none':'';});
  clearTimeout(_statusHideT);
  if(!quiet&&state==='ok')_statusHideT=setTimeout(()=>{[el,dot].forEach(x=>{if(x)x.style.display='none';});},3000);
}

// ── TOGGLE SLOT ──────────────────────────────────────────────────
async function toggleSlot(key){
  if(!uid()) return;
  const wasCollected=collected.has(key);
  const prevEntry=collectedQty.get(key);
  let error=null;
  let networkFailure=false;
  if(wasCollected){
    collected.delete(key);
    collectedQty.delete(key);
  }else{
    collected.add(key);
    collectedQty.set(key,{qty:1,origins:[]});
  }
  try{
    let res;
    if(wasCollected){
      res=await sbClient.from('collection').delete().eq('slot_key',key).eq('user_id',uid());
    }else{
      res=await sbClient.from('collection').upsert({slot_key:key,user_id:uid(),quantity:1},{onConflict:'user_id,slot_key'});
    }
    error=res.error;
    if(mdIsNetworkError(res))throw res.error;
  }catch(e){
    // queda de CONEXÃO (não erro de negócio) — guarda no outbox e mantém o
    // estado otimista na tela em vez de reverter; sincroniza sozinho quando
    // a conexão voltar (ver bloco OUTBOX acima de loadAll()).
    console.warn('Sem conexão ao salvar coleção — guardando pra sincronizar depois:',e);
    networkFailure=true;
  }
  if(networkFailure){
    mdOutboxSet(key,wasCollected?'remove':'add');
    setStatus('Salvando quando a conexão voltar...','warning');
    if(typeof window.mdOnQueued==='function')window.mdOnQueued();
    renderBinder();updateDashProgress();
    return;
  }
  if(error){
    // erro de negócio real (RLS, validação etc — chegou no servidor e foi
    // rejeitado) — aqui sim reverte e avisa, re-tentar sozinho não resolve
    if(wasCollected){collected.add(key);collectedQty.set(key,prevEntry||{qty:1,origins:[]});}else{collected.delete(key);collectedQty.delete(key);}
    console.error('Erro ao salvar coleção:',error);
    setStatus('Erro ao salvar — tente novamente','error');
    alert('Não foi possível salvar essa carta no fichário. Verifique sua conexão e tente de novo.');
  }else{
    mdOutboxClear(key); // garante que não fica pendência velha desse slot
  }
  renderBinder();updateDashProgress();
}

// ── TEMA CLARO/ESCURO ───────────────────────────────────────────
// REVERTIDO 13/08/2026: o tema "pokemon" (3º estado) virou padrão de
// fonte+arte dos quadrados de informação nos dois temas em vez de tema
// à parte — ver .kpi-value/.sec-title/.panel-t (Fredoka + pokébola em
// CSS puro). Volta a ser um toggle simples de 2 estados.
function applyThemeIcon(t){
  const icon=document.getElementById('theme-toggle-icon');
  const meta=document.querySelector('meta[name="theme-color"]');
  if(icon) icon.innerHTML = (typeof MD_ICO==='function') ? MD_ICO(t==='dark' ? 'sun' : 'moon',{size:15}) : (t==='dark' ? '☀️' : '🌙');
  if(meta) meta.setAttribute('content', t==='dark' ? '#1c1c1c' : '#f7f3e9');
}
function toggleTheme(){
  const cur=document.documentElement.getAttribute('data-theme')||'light';
  const next=cur==='dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme',next);
  localStorage.setItem('mydeck-theme',next);
  applyThemeIcon(next);
}
document.addEventListener('DOMContentLoaded',()=>{
  applyThemeIcon(document.documentElement.getAttribute('data-theme')||'light');
});

// ── PÁGINAS / ABAS ───────────────────────────────────────────────
// 29/08/2026: só existe uma página agora (pg-app) — a antiga pg-home foi
// removida (ver [[project_pagina_inicial_unificada]]). goPage() ficou como
// função de compatibilidade pros call sites antigos (loadSharedBinder etc.)
// que ainda chamam goPage('app').
function goPage(id){
  if(id==='app') window.scrollTo(0,0);
}

// Abas que qualquer visitante pode ver sem login — hoje só a Início
// (conteúdo público: novidades/notícias/vídeos/links/revista + atalhos).
// Todo o resto exige conta (Opção 1 — ver conversa de 29/08/2026).
const PUBLIC_TABS = new Set(['inicio','perfil']); // perfil: sem login mostra o perfil público (#perfil/<token>) ou o botão Entrar (17/12/2026)
function tabRequiresAuth(id){ return !PUBLIC_TABS.has(id); }
function go(id,el){
  // GATE 29/08/2026 (Opção 1): abas pessoais exigem login — sem sair da
  // Início, só mostra o overlay por cima. shareMode (link público de
  // fichário compartilhado) tem fluxo próprio, sem login, e não é afetado
  // aqui (loadSharedBinder não passa por go() pra abrir o fichário).
  if(!shareMode && tabRequiresAuth(id) && !uid()){
    _showAuth(true);
    return;
  }
  document.querySelectorAll('.pane').forEach(p=>p.classList.remove('active'));
  document.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));
  document.getElementById(id).classList.add('active');el.classList.add('active');
  syncDesktopNav(id);
  syncMobileNav(id);
  if(id==='fichario'){
    // Restaura controles se estava em fichário personalizado
    const bctl=document.querySelector('.bctl');if(bctl)bctl.style.display='';
    const binderCtrl=document.getElementById('fic-binder-controls');
    const setInfo=document.getElementById('fic-set-info');
    const bstats=document.getElementById('binder-stats');
    if(binderCtrl)binderCtrl.style.display='';
    if(setInfo)setInfo.style.display='';
    if(bstats)bstats.style.display='';
    if(currentSet==='__custom__') renderCustomBindersHome();
    else renderBinder();
  }
  if(id==='inicio'){if(typeof renderInicio==='function')renderInicio();}
  if(id==='perfil'){if(typeof renderPerfil==='function')renderPerfil();}
  if(id==='dash'){renderDash();updateDashProgress();}
  if(id==='cartas'){renderCartas();}
  if(id==='gastos'){renderGastos();}
  if(id==='lojas'){if(typeof renderLojas==='function')renderLojas();}
  if(id==='mercado'){if(typeof renderMercado==='function')renderMercado();}
  if(id==='leilao'){if(typeof renderLeilaoTab==='function')renderLeilaoTab();}
  if(id==='rifas'){if(typeof renderRifasTab==='function')renderRifasTab();}
  if(id==='positivo'){if(typeof renderPositivo==='function')renderPositivo();}
  if(id==='centralizacao'){if(typeof renderCentralizacao==='function')renderCentralizacao();}
  if(id==='admin'){if(typeof renderAdminTab==='function')renderAdminTab();}
  if(!shareMode && !_routingFromHash){
    const h=id==='fichario'?('fichario/'+encodeURIComponent(currentSet||'me04')):id;
    if(location.hash.replace(/^#/,'')!==h) history.pushState(null,'','#'+h);
  }
}
// NOVO 02/08/2026: navega pra uma aba a partir de QUALQUER lugar do site
// (não só clicando na .tab em si) — ex: cards do Dashboard que referenciam
// uma coleção ou uma carta puxada. Acha o elemento da aba pelo id
// `nav-tab-<id>` (index.html) e chama go() com ele, exatamente como um
// clique de verdade na navegação faria.
// CORRIGIDO na mesma tarefa: switchSet() (usado pelos cards de "Destaques
// do Fichário"/fichários fixados) só atualizava o fichário por baixo dos
// panos — nunca chamava go('fichario',...), então clicar neles a partir do
// Dashboard não levava a lugar nenhum visualmente. Qualquer onclick que
// combine switchSet(...) com uma coleção/fichário agora chama goToTab
// primeiro.
// Abas que saíram do menu (Lojas Confiáveis, Cadastro Positivo, a antiga loja, Preço Justo): links e notificações
// antigas caem na Início (ou no Dashboard).
const RETIRED_TABS={mercado:'inicio',positivo:'inicio',mk:'inicio',preco:'dash',
  // 18/11/2026: Gastos, Venda de Produtos (cartas) e Rifas ficam ESCONDIDOS (sem botão de menu); código e dados preservados — ver _ocultos/LEIAME.md
  gastos:'dash',cartas:'dash',rifas:'inicio',
  // 18/11/2026: Leilão "adormecido" (pedido do Eduardo) — sem botão; leilao.js segue carregado e a aba #leilao fica no index.html
  leilao:'inicio',
  // 14/12/2026: Busca de Promoções ML saiu (a integração com o Mercado Livre parou de funcionar)
  lojas:'inicio'};
function goToTab(id){
  if(RETIRED_TABS[id])id=RETIRED_TABS[id];
  const el=document.getElementById('nav-tab-'+id);
  if(el)go(id,el);
}
// NOVO 12/08/2026 (menu desktop): espelha o estado "active" na nav nova
// (.tdrop-item/.tdesk-link + o botão do grupo pai) sempre que go() roda —
// não importa se a navegação veio de um clique na .tdrop-menu, na .tabs
// mobile (escondida no desktop) ou de goToTab() disparado por outro lugar
// da página (cards do Dashboard etc.). Fonte única de verdade: o `id` da
// aba que acabou de ficar ativa.
function syncDesktopNav(id){
  document.querySelectorAll('.tdrop-item.active,.tdesk-link.active,.tdrop-btn.active')
    .forEach(el=>el.classList.remove('active'));
  const item=document.querySelector('.tdrop-item[data-tab="'+id+'"],.tdesk-link[data-tab="'+id+'"]');
  if(!item)return;
  item.classList.add('active');
  const group=item.closest('.tdrop');
  if(group){const btn=group.querySelector('.tdrop-btn');if(btn)btn.classList.add('active');}
}
// NOVO 29/08/2026 (menu mobile): espelha o estado "active" na .mnav (barra
// inferior) e na folha "Mais" (.msheet) — mesmo padrão do syncDesktopNav()
// acima, chamado junto dele de dentro de go(). Se a aba ativa é um dos 4
// botões fixos, marca ele; senão marca o item correspondente dentro da
// folha e acende o botão "Mais" (pra indicar "a aba atual mora aqui dentro").
function syncMobileNav(id){
  document.querySelectorAll('.mnav-btn.active,.msheet-item.active')
    .forEach(el=>el.classList.remove('active'));
  const moreBtn=document.getElementById('mnav-more-btn');
  const primary=document.querySelector('.mnav-btn[data-tab="'+id+'"]');
  if(primary){
    primary.classList.add('active');
    if(moreBtn)moreBtn.classList.remove('active');
    return;
  }
  if(moreBtn)moreBtn.classList.remove('active');
  const item=document.querySelector('.msheet-item[data-tab="'+id+'"]');
  if(!item)return;
  item.classList.add('active');
  if(moreBtn)moreBtn.classList.add('active');
}
function renderAll(){renderDash();renderGastos();renderCartas();updateDashProgress();if(typeof renderEvolucao==='function')renderEvolucao();renderPatrimonio();}

// ── UTILS ────────────────────────────────────────────────────────
const fmtR=v=>(+v||0).toFixed(2).replace('.',',');
// NOVO 02/08/2026: 5º parâmetro opcional `nav` — quando presente, faz a KPI
// virar um link clicável pra aba correspondente (goToTab). Chamadas
// existentes que não passam esse parâmetro continuam idênticas (KPI sem
// onclick), então não muda nada nas outras telas que reusam kpiHTML().
const kpiHTML=(cls,lbl,val,sub,nav)=>`<div class="kpi ${cls}"${nav?` onclick="goToTab('${nav}')" role="link" tabindex="0" style="cursor:pointer" title="Ver na aba correspondente"`:''}><div class="kpi-label">${lbl}</div><div class="kpi-value">${val}</div><div class="kpi-sub">${sub}</div></div>`;

// ── ÍCONES DO DASHBOARD (27/07/2026) ────────────────────────────
// CORRIGIDO: KPIs/títulos do Dashboard usavam emoji solto (💰📦💵📊 etc.),
// que renderiza diferente em cada SO/navegador e destoa do resto do type
// system (Bebas Neue + Space Mono, bem cuidado). Set próprio de ícones SVG
// monocromáticos (herdam currentColor), inline, sem dependência de CDN.
const DICO_PATHS={
  wallet:'<circle cx="12" cy="12" r="9"/><path d="M12 7.5v9M9.7 9.8c0-1.3 1.1-2 2.3-2s2.3.8 2.3 2c0 2.6-4.6 2-4.6 4.4 0 1.2 1.1 2 2.3 2s2.3-.6 2.3-2"/>',
  box:'<path d="M21 8 12 3 3 8l9 5 9-5Z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  coins:'<circle cx="9" cy="9" r="6"/><path d="M15 9a6 6 0 1 1 -5.7 8"/>',
  book:'<path d="M4 5a2 2 0 0 1 2-2h11a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2Z"/><path d="M4 5v14a2 2 0 0 0 2 2h11"/>',
  trend:'<path d="M3 17l6-6 4 4 8-8"/><path d="M15 6h6v6"/>',
  bars:'<rect x="3" y="12" width="4" height="8"/><rect x="10" y="7" width="4" height="13"/><rect x="17" y="3" width="4" height="17"/>',
  cart:'<circle cx="9" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.5 3h2l2.7 12.4a2 2 0 0 0 2 1.6h8.6a2 2 0 0 0 2-1.6L21.5 7H6"/>',
  star:'<path d="M12 2l2.9 6.5L22 9.3l-5 4.9 1.2 7.1L12 17.9l-6.2 3.4L7 14.2 2 9.3l7.1-.8Z"/>',
  lchart:'<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
};
const dico=(name,size=13)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0">${DICO_PATHS[name]||''}</svg>`;
const barHTML=(lbl,v,max,color,txt,dot='')=>{const w=max>0?Math.round(v/max*100):0;
  return`<div class="brow"><div class="blbl">${dot}${lbl}</div><div class="btrack"><div class="bfill" style="width:${w}%;background:${color}">${txt}</div></div></div>`;};
function safeJSON(obj){return JSON.stringify(obj).replace(/"/g,'&quot;').replace(/'/g,'&#39;');}

// (29/08/2026: updateHomeStats()/initParticles()/init3DCards() removidas —
// só existiam pra alimentar a antiga pg-home, página de entrada separada
// que foi eliminada. Ver [[project_pagina_inicial_unificada]].)

// ── VALOR DO FICHÁRIO ────────────────────────────────────────────
// CORRIGIDO 27/07/2026: antes somava só getAllCardsWithSet() (escopado a
// myCollections, que vive só no localStorage). Se um set fosse desativado
// ou o usuário trocasse de navegador, os slots continuavam no Supabase mas
// o valor deles sumia do KPI "Valor Fichário" — enquanto o snapshot diário
// (scripts/snapshot_value.js, usado na "Evolução do Patrimônio") sempre
// somou a tabela `collection` inteira, sem esse filtro. Agora soma por
// TODOS os sets em SET_CARDS_MAP, igual ao snapshot, pra nunca mais
// divergir por causa de myCollections. Ver [[project_mycollections_sync_futuro]].
// 18/12/2026: desconto pela qualidade marcada no fichário (origins "cond:XX" e lotes "lot:{q,c}").
// Sem qualidade marcada = 100% do preço (o preço das cartas caras já é o menor NM da Liga).
// MESMA TABELA em fichario-novo.js e scripts/snapshot_value.js — mudar nos três.
const COND_FACTOR={M:1,NM:1,SP:.85,MP:.7,HP:.5,D:.3};
window.MD_COND_FACTOR=COND_FACTOR;
function condUnits(entry){
  if(!entry)return 1;
  let base=Math.max(0,+entry.qty||0)||1,cond='',extra=0,graded=false; // graduada = preço cheio
  (entry.origins||[]).forEach(o=>{
    const s=String(o||'');
    if(s.startsWith('grade:'))graded=true;
    else if(s.startsWith('cond:')){const c=s.slice(5);if(COND_FACTOR[c]!=null)cond=c;}
    else if(s.startsWith('lot:')){try{const l=JSON.parse(s.slice(4));const q=+l.q||0;if(q>0)extra+=q*(l.g?1:(COND_FACTOR[l.c]!=null?COND_FACTOR[l.c]:1));}catch(e){}}
  });
  return base*(cond&&!graded?COND_FACTOR[cond]:1)+extra;
}
window.mdCondUnits=condUnits;
function calcCollectedValue(){
  let total=0;
  Object.keys(SET_CARDS_MAP).forEach(sid=>{
    const cards=SET_CARDS_MAP[sid]?.()||[];
    cards.forEach(c=>{
      getSlots(c,sid).forEach(s=>{
        const key=slotKey(sid+':',c.n,s.ver);
        if(collected.has(key)){
          const p=s.price||c.price;
          if(p)total+=p*condUnits(collectedQty.get(key));
        }
      });
    });
  });
  return total;
}

// 22/12/2026: valor por carta (chave "set:numero:versão") — usado pelo Dashboard para juntar coleções, Pokédex e
// personalizados sem contar a mesma carta duas vezes (vale o maior valor entre os lugares onde ela está marcada).
const _mdPriceIdx={};
function mdKeyPrice(key){
  const p=String(key).split(':'); if(p.length!==3)return null;
  const sid=p[0]; if(!SET_CARDS_MAP[sid])return null;
  if(!_mdPriceIdx[sid]){const m={};try{(SET_CARDS_MAP[sid]()||[]).forEach(c=>{m[String(c.n)]=c;});}catch(e){} _mdPriceIdx[sid]=m;}
  const c=_mdPriceIdx[sid][p[1]]; if(!c)return null;
  const s=getSlots(c,sid).find(x=>x.ver===p[2]);
  const v=s&&s.price!=null?s.price:c.price; return v?Number(v):0;
}
function mdCollectionValueMap(){
  const out={};
  Object.keys(SET_CARDS_MAP).forEach(sid=>{
    (SET_CARDS_MAP[sid]?.()||[]).forEach(c=>{
      getSlots(c,sid).forEach(s=>{
        const key=slotKey(sid+':',c.n,s.ver);
        if(collected.has(key)){const p=s.price||c.price; if(p)out[key]=p*condUnits(collectedQty.get(key));}
      });
    });
  });
  return out;
}
window.mdKeyPrice=mdKeyPrice; window.mdCollectionValueMap=mdCollectionValueMap;
function mdCardByKey(key){
  const p=String(key).split(':'); if(p.length!==3)return null;
  let sid=p[0]; if(!SET_CARDS_MAP[sid]){const b=sid.replace(/-[a-z]{2}$/,''); if(!SET_CARDS_MAP[b])return null; sid=b;}
  if(!_mdPriceIdx[sid]){const m={};try{(SET_CARDS_MAP[sid]()||[]).forEach(c=>{m[String(c.n)]=c;});}catch(e){} _mdPriceIdx[sid]=m;}
  const c=_mdPriceIdx[sid][p[1]]; return c?{c,sid,ver:p[2]}:null;
}
// 22/12/2026: "Mais valiosas" usa todas as coleções (antes só as ativas, e mostrava "nenhuma carta" para quem tinha cartas)
// e, quando o Dashboard passa os itens da Pokédex e dos personalizados (extra = {chave: preço}), entram também.
function dashRenderHighlights(extra){
  const hl=document.getElementById('dash-highlights'); if(!hl)return;
  const best={};
  const add=(k,fallback)=>{const inf=mdCardByKey(k); if(!inf)return; const pr=mdKeyPrice(k); const v=pr!=null?pr:(+fallback||0); if(!(v>0))return;
    const id=inf.sid+':'+inf.c.n; if(!best[id]||v>best[id].v)best[id]={...inf,v};};
  collected.forEach(k=>add(k,0));
  if(extra)Object.keys(extra).forEach(k=>add(k,extra[k]));
  const pool=Object.values(best).sort((a,b)=>b.v-a.v||String(a.c.name).localeCompare(String(b.c.name))).slice(0,6);
  hl.innerHTML=pool.length?pool.map(({c,sid,ver,v})=>{
    const si=dashSetInfo(sid), rb=dashRarBadge(c.rare);
    return`<a class="dsh-card" href="fichario-novo.html#${encodeURIComponent(sid)}">
      <img class="dsh-card-img" src="${getBinderImg(c,sid)}" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">
      <span class="dsh-card-tx"><b>${esc(dashPlain(c.name))}</b><small>${esc(si.name)} · ${esc(String(c.n))}</small>
        <span class="dsh-card-ver"><i style="background:${VER_COLOR[ver]||'var(--n-muted)'}"></i>${esc(VER_LABEL[ver]||'')}</span></span>
      <span class="dsh-card-r"><span class="dsh-tag">${rb.lbl}</span><b class="dsh-card-p">R$${fmtR(v)}</b></span>
    </a>`;}).join(''):`<div class="dsh-none">Nenhuma carta marcada ainda. <a href="fichario-novo.html">Abrir fichários</a></div>`;
}
window.dashRenderHighlights=dashRenderHighlights;

// ── DASHBOARD ────────────────────────────────────────────────────
// 17/10/2026: etiqueta de raridade dos "Destaques". O código antigo usava c.rare.split(' ')[0], então "Rara Dupla",
// "Rara Ilustrada", "Rara Holo" e "Rara" viravam todas "RARA". Agora cada raridade tem sigla própria; as cores
// existentes em style.css são .br (vermelho), .bi (dourado), .bp (verde) e .bx (cinza).
function dashRarBadge(rare){
  const r=String(rare||'');
  if(/Hiper|Hyper|Secreta/i.test(r))return{lbl:'HIPER',cls:'br'};
  if(/Mega|Attack/i.test(r))return{lbl:'MEGA',cls:'br'};
  if(/Ilustr/i.test(r)&&/Esp/i.test(r))return{lbl:'SAR',cls:'br'};
  if(/Ultra/i.test(r))return{lbl:'UR',cls:'br'};
  if(/Ilustr/i.test(r))return{lbl:'IR',cls:'bi'};
  if(/Dupla/i.test(r))return{lbl:'RR',cls:'bi'};
  if(/Holo/i.test(r))return{lbl:'HOLO',cls:'bi'};
  if(/^Promo/i.test(r))return{lbl:'PROMO',cls:'bp'};
  if(/Cl[aá]ssica/i.test(r))return{lbl:'CLÁSSICA',cls:'bx'};
  if(/^Incomum/i.test(r))return{lbl:'INCOMUM',cls:'bx'};
  if(/^Comum/i.test(r))return{lbl:'COMUM',cls:'bx'};
  return{lbl:(r.split(' ')[0]||'').toUpperCase(),cls:'bx'};
}
window.dashRarBadge=dashRarBadge;

// ══ DASHBOARD (refeito 18/12/2026) ═══════════════════════════════════════════════════════════════
// Visual do site, sem emojis e só com o que existe hoje: coleção (fichários), fichários personalizados, decks,
// sleeves, minigame, conquistas e perfil. Saíram Total investido, Boosters, R$/booster, Fichário ÷ investido,
// Raridades do Pull e Evolução mensal (vinham das Compras, que não estão mais no site).
// Contagens de decks/sleeves/minigame/conquistas vêm de profile_me (o mesmo resumo da página de Perfil).
const DASH_SVG={
  coins:'<circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/><path d="m16.71 13.88.7.71-2.82 2.82"/>',
  book:'<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  check:'<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  folder:'<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/>',
  decks:'<rect x="8" y="6" width="12" height="15" rx="2"/><path d="M16 6V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h2"/>',
  sleeve:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M5 8h14"/>',
  ball:'<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><circle cx="12" cy="12" r="3"/>',
  trophy:'<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  layers:'<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/>',
  arrow:'<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>'
};
function dsvg(n,s){ s=s||18; return `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${DASH_SVG[n]||''}</svg>`; }
function dashPlain(s){ return String(s||'').replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}\u{20E3}]\s?/gu,'').trim(); }
function dashFmtN(v){ return v==null?'–':Number(v).toLocaleString('pt-BR'); }
// nome, sigla e imagem da coleção (a mesma imagem das gavetas do fichário)
function dashSetInfo(id){
  const meta=(typeof SET_META!=='undefined'&&SET_META[id])||null;
  const cat=(typeof SET_CATALOG!=='undefined')?SET_CATALOG.find(s=>s.id===id):null;
  const label=dashPlain(meta?meta.label:(cat?cat.label:String(id).toUpperCase()));
  const parts=label.split(' — '), head=parts[0]||'', name=parts.length>1?parts.slice(1).join(' — '):label;
  const m=head.match(/^([^(]+)\(([^)]+)\)/);
  const code=m?m[1].trim():head.trim();
  let sig=(typeof LMT_CODES!=='undefined'&&LMT_CODES[id])||(m?m[2].trim():'');
  const hasImg=id==='cel30'||(typeof LMT_CODES!=='undefined'&&!!LMT_CODES[id]);
  return{name,sub:sig&&sig!==code?sig+' · '+code:code,img:hasImg?'site-imagens/colecoes/'+id+'.png':'',color:(meta&&meta.color)||(cat&&cat.color)||'var(--accent)',upcoming:!!((meta&&meta.upcoming)||(cat&&cat.upcoming)),release:meta&&meta.releaseDate};
}
function dashSetIco(img){ return img?`<img alt="" loading="lazy" decoding="async" src="${img}" onerror="this.style.display='none'">`:dsvg('layers',20); }
function dashBar(lbl,col,total,color,soft){
  if(!/^(#[0-9a-f]{3,8}|var\(--[a-z0-9-]+\))$/i.test(String(color||'')))color='var(--accent)';
  const p=total>0?(col/total*100):0;
  return `<div class="dsh-bar"><div class="dsh-bar-l"><span>${lbl}</span><span>${col}/${total}</span></div><div class="dsh-bar-t"><i style="width:${p.toFixed(1)}%;background:${color}${soft?';opacity:.55':''}"></i></div></div>`;
}

// Coleções oficiais em que a pessoa tem cartas (pelas chaves marcadas; os fichários de Pokédex "dex-…" não contam)
function dashSetsWithCards(){
  const ids=new Set();
  const known=id=>(typeof SET_CATALOG!=='undefined'&&SET_CATALOG.some(s=>s.id===id))||(typeof SET_META!=='undefined'&&!!SET_META[id]);
  collected.forEach(k=>{const id=String(k).split(':')[0]; if(id&&known(id))ids.add(id);});
  return [...ids];
}
// Contagem real feita no navegador: coleção completa = todas as cartas do master set marcadas.
function dashCollectionStats(){
  const ids=dashSetsWithCards(); let complete=0,unknown=0;
  ids.forEach(id=>{
    const cards=(SET_CARDS_MAP[id]&&SET_CARDS_MAP[id]())||[];
    if(!cards.length){unknown++;return;}
    const st=dashSetStats(cards,id), tot=st.base.total+st.sec.total, col=st.base.col+st.sec.col;
    if(tot>0&&col>=tot)complete++;
  });
  if(unknown&&typeof loadLazySets==='function')loadLazySets(); // carrega as coleções antigas e redesenha
  return{withCards:ids.length,complete,loading:unknown>0};
}
let _dashProfile=null,_dashProfileAt=0,_dashProfileBusy=false;
async function dashLoadProfile(force){
  if(_dashProfileBusy||typeof sbClient==='undefined'||!sbClient||!uid())return;
  if(!force&&_dashProfile&&Date.now()-_dashProfileAt<60000)return;
  _dashProfileBusy=true;
  try{ const r=await sbClient.rpc('profile_me'); if(!r.error&&r.data){_dashProfile=r.data;_dashProfileAt=Date.now();} }catch(e){}
  _dashProfileBusy=false;
  if(document.getElementById('dash')?.classList.contains('active'))dashRenderKpis();
}
// 18/12/2026: valor com separador de milhar e "R$" menor; acima de R$ 100 mil sem centavos (cabe na caixa)
function dashMoney(v){
  v=+v||0;
  const n=v.toLocaleString('pt-BR',v>=100000?{maximumFractionDigits:0}:{minimumFractionDigits:2,maximumFractionDigits:2});
  return `<small class="dsh-cur">R$</small>${n}`;
}
function dashKpi(o){
  const tag=o.href?'a':'button';
  const attr=o.href?`href="${o.href}"`:`type="button" onclick="${o.onclick}"`;
  return `<${tag} class="dsh-kpi" ${attr}><span class="dsh-kpi-ico">${dsvg(o.ico,18)}</span><span class="dsh-kpi-v">${o.v}</span><span class="dsh-kpi-l">${o.l}</span>${o.s?`<span class="dsh-kpi-s">${o.s}</span>`:''}</${tag}>`;
}
function dashRenderKpis(){
  const el=document.getElementById('kpi-dash'); if(!el)return;
  const p=_dashProfile||{}, has=!!_dashProfile;
  const pess=(n,a,b)=>n==null?'':dashFmtN(n)+' '+(Number(n)===1?a:b);
  el.innerHTML=
    (function(){const cs=dashCollectionStats();return dashKpi({ico:'check',v:cs.loading?'…':dashFmtN(cs.complete),l:cs.complete===1?'Coleção completa':'Coleções completas',s:'de '+dashFmtN(cs.withCards)+(cs.withCards===1?' coleção com cartas':' coleções com cartas'),href:'fichario-novo.html'});})()+
    dashKpi({ico:'folder',v:has?dashFmtN(p.ficharios):'–',l:'Fichários personalizados',s:'Seus recortes de cartas',href:'fichario-novo.html'})+
    dashKpi({ico:'decks',v:has?dashFmtN(p.decks):'–',l:'Decks',s:'Montados no MyDeck',href:'decks.html'})+
    dashKpi({ico:'sleeve',v:has?dashFmtN(p.sleeves_unicos):'–',l:'Sleeves',s:has?pess(p.ficharios_sleeves,'fichário de sleeves','fichários de sleeves'):'',href:'sleeves.html'})+
    dashKpi({ico:'ball',v:has?dashFmtN(p.pkm_especies):'–',l:'Pokémon capturados',s:has?pess(p.pkm_capturas,'captura no minigame','capturas no minigame'):'',onclick:"goToTab('inicio')"})+
    dashKpi({ico:'trophy',v:has?dashFmtN(p.conq_feitas):'–',l:'Conquistas',s:has?'de '+dashFmtN(p.conq_total):'',onclick:"goToTab('perfil')"});
}

function renderDash(){
  const _emptyEl=document.getElementById('dash-empty');
  if(_emptyEl){
    const _isNew=typeof _authLoadState!=='undefined'&&_authLoadState==='ok'&&collected.size===0;
    _emptyEl.innerHTML=_isNew
      ?`<section class="dsh-empty" aria-label="Como começar">
          <div class="dsh-empty-tx"><b>Seu Dashboard ainda está vazio</b><span>Marque as cartas que você já tem num fichário e o resumo da sua coleção aparece aqui.</span></div>
          <a class="dsh-btn dsh-btn-pri" href="fichario-novo.html">Abrir fichários ${dsvg('arrow',15)}</a>
        </section>`
      :'';
  }
  dashRenderKpis();
  dashLoadProfile(false);
  try{ if(typeof renderDashExtra==='function') renderDashExtra(); }catch(e){}

  dashRenderHighlights(window._dashExtraHl||null);
}

// ── 151 DE POBRE ────────────────────────────────────────────────
const GEN1=[
  'Bulbasaur','Ivysaur','Venusaur','Charmander','Charmeleon','Charizard',
  'Squirtle','Wartortle','Blastoise','Caterpie','Metapod','Butterfree',
  'Weedle','Kakuna','Beedrill','Pidgey','Pidgeotto','Pidgeot',
  'Rattata','Raticate','Spearow','Fearow','Ekans','Arbok',
  'Pikachu','Raichu','Sandshrew','Sandslash','Nidoran','Nidorina',
  'Nidoqueen','Nidorino','Nidoking','Clefairy','Clefable',
  'Vulpix','Ninetales','Jigglypuff','Wigglytuff','Zubat','Golbat',
  'Oddish','Gloom','Vileplume','Paras','Parasect','Venonat','Venomoth',
  'Diglett','Dugtrio','Meowth','Persian','Psyduck','Golduck',
  'Mankey','Primeape','Growlithe','Arcanine','Poliwag','Poliwhirl','Poliwrath',
  'Abra','Kadabra','Alakazam','Machop','Machoke','Machamp',
  'Bellsprout','Weepinbell','Victreebel','Tentacool','Tentacruel',
  'Geodude','Graveler','Golem','Ponyta','Rapidash','Slowpoke','Slowbro',
  'Magnemite','Magneton',"Farfetch'd",'Doduo','Dodrio','Seel','Dewgong',
  'Grimer','Muk','Shellder','Cloyster','Gastly','Haunter','Gengar',
  'Onix','Drowzee','Hypno','Krabby','Kingler','Voltorb','Electrode',
  'Exeggcute','Exeggutor','Cubone','Marowak','Hitmonlee','Hitmonchan',
  'Lickitung','Koffing','Weezing','Rhyhorn','Rhydon','Chansey','Tangela',
  'Kangaskhan','Horsea','Seadra','Goldeen','Seaking','Staryu','Starmie',
  'Mr. Mime','Scyther','Jynx','Electabuzz','Magmar','Pinsir','Tauros',
  'Magikarp','Gyarados','Lapras','Ditto','Eevee','Vaporeon','Jolteon',
  'Flareon','Porygon','Omanyte','Omastar','Kabuto','Kabutops','Aerodactyl',
  'Snorlax','Articuno','Zapdos','Moltres','Dratini','Dragonair','Dragonite',
  'Mewtwo','Mew'
]; // 151 em ordem de Pokédex

// REMOVIDO 02/08/2026 (confirmado com o Eduardo — feature descontinuada):
// basePokeNames() + renderGen1Pobre() renderizavam um widget "151 de Pobre"
// num elemento #gen1-pobre que nunca existiu em nenhuma página do site —
// código morto, nunca chamado, nunca visível. A ideia sobrevive como o
// preset "🪙 151 de Pobre" dentro de Fichário → Meus Fichários
// (BINDER_PRESETS, key 'budget_151', mais abaixo) — esse continua ativo e
// usa o array GEN1 (mantido). Ver [[project_pokemon_tcg]].

// ── PROGRESS ────────────────────────────────────────────────────
const SET_META={
  cel30:{label:'🎉 CEL30 — Celebração de 30 Anos',color:'#FFD700',chase:'Mew ex Ultra Rare — R$568,40',heroCard:'158',imgFn:imgCel30,releaseDate:'16/set/2026'},
  me06:{label:'💎 ME06 — Reinado Delta',color:'#00c853',chase:'Mega Rayquaza ex Hiper Rara Mega — US$349',heroCard:141,imgFn:imgMe06,releaseDate:'06/nov/2026'},
  me2pt5:{label:'🦸 ME2.5(ASC) — Heróis Excelsos',color:'#5C6BC0',chase:'Mega Charizard Y ex Hiper Rara Mega — preço a confirmar',heroCard:294,imgFn:imgMe2pt5,releaseDate:'30/jan/2026'},
  me05:{label:'🌑 ME05(PBL) — Escuridão Absoluta',color:'#424242',chase:'Batalha Decisiva do Gladio SAR — US$1.090',heroCard:118,imgFn:imgMe05,releaseDate:'17/jul/2026'},
  me04:{label:'🔥 ME04(CRI) — Caos Ascendente',color:'var(--accent)',chase:'Mega Greninja ex Gold — R$1.482',heroCard:22,imgFn:imgMe04},
  me03:{label:'🔵 ME03(POR) — Equilíbrio Perfeito',color:'#1565C0',chase:'Meowth ex SAR — R$870 · Mega Zygarde ex Gold — R$775',heroCard:62,imgFn:imgMe03},
  me02:{label:'👻 ME02(PFL) — Fogo Fantasmagórico',color:'#9C27B0',chase:'Mega Charizard X ex SAR — R$1.809',heroCard:13,imgFn:imgMe02},
  meg: {label:'🌿 MEG(MEG) — Megaevolução',color:'#4CAF50',chase:'Mega Greninja ex UR — R$60',heroCard:3,imgFn:imgMeg},
  mep: {label:'⭐ MEP(MEP) — Parceiros Iniciais',color:'#ffd166',chase:'Charmander MEP038 — R$36',heroCard:38,imgFn:imgMep},
};
const SET_CARDS_MAP={
  cel30:()=>typeof CARDS_CEL30!=='undefined'?CARDS_CEL30:[],
  me06:()=>typeof CARDS_ME06!=='undefined'?CARDS_ME06:[],
  me2pt5:()=>typeof CARDS_ME2PT5!=='undefined'?CARDS_ME2PT5:[],
  me05:()=>typeof CARDS_ME05!=='undefined'?CARDS_ME05:[],
  me04:()=>CARDS,
  me03:()=>typeof CARDS_ME03!=='undefined'?CARDS_ME03:[],
  me02:()=>CARDS_ME02,
  meg:()=>CARDS_MEG,
  mep:()=>CARDS_MEP,
  sv1: ()=>typeof CARDS_SV1!=='undefined'?CARDS_SV1:[],
  sv2: ()=>typeof CARDS_SV2!=='undefined'?CARDS_SV2:[],
  sv3: ()=>typeof CARDS_SV3!=='undefined'?CARDS_SV3:[],
  sv3pt5:()=>typeof CARDS_SV3PT5!=='undefined'?CARDS_SV3PT5:[],
  sv4: ()=>typeof CARDS_SV4!=='undefined'?CARDS_SV4:[],
  sv4pt5:()=>typeof CARDS_SV4PT5!=='undefined'?CARDS_SV4PT5:[],
  sv5: ()=>typeof CARDS_SV5!=='undefined'?CARDS_SV5:[],
  sv6: ()=>typeof CARDS_SV6!=='undefined'?CARDS_SV6:[],
  sv6pt5:()=>typeof CARDS_SV6PT5!=='undefined'?CARDS_SV6PT5:[],
  sv7: ()=>typeof CARDS_SV7!=='undefined'?CARDS_SV7:[],
  sv8: ()=>typeof CARDS_SV8!=='undefined'?CARDS_SV8:[],
  sv8pt5:()=>typeof CARDS_SV8PT5!=='undefined'?CARDS_SV8PT5:[],
  sv9: ()=>typeof CARDS_SV9!=='undefined'?CARDS_SV9:[],
  sv10:()=>typeof CARDS_SV10!=='undefined'?CARDS_SV10:[],
  zsv10pt5:()=>typeof CARDS_ZSV10PT5!=='undefined'?CARDS_ZSV10PT5:[],
  zsv10pt5cn:()=>typeof CARDS_ZSV10PT5CN!=='undefined'?CARDS_ZSV10PT5CN:[],
  rsv10pt5:()=>typeof CARDS_RSV10PT5!=='undefined'?CARDS_RSV10PT5:[],
  rsv10pt5cn:()=>typeof CARDS_RSV10PT5CN!=='undefined'?CARDS_RSV10PT5CN:[],
  svp:()=>typeof CARDS_SVP!=='undefined'?CARDS_SVP:[],
  pgo:()=>typeof CARDS_PGO!=='undefined'?CARDS_PGO:[],
  cel30jp:()=>typeof CARDS_CEL30JP!=='undefined'?CARDS_CEL30JP:[],
  cel30cn:()=>typeof CARDS_CEL30CN!=='undefined'?CARDS_CEL30CN:[],
};
// sets legados entram no mapa dinamicamente
(window.LEGACY_SETS||[]).forEach(ls=>{if(!SET_CARDS_MAP[ls.id])SET_CARDS_MAP[ls.id]=()=>ls.data;});

// ── CATÁLOGO DE COLEÇÕES ─────────────────────────────────────────
const SET_CATALOG=[
  // CORRIGIDO 01/10/2026 (pedido do Eduardo): cel30jp/cel30cn SAÍRAM daqui —
  // antes apareciam como 2 entradas soltas no seletor "Meus Fichários",
  // junto de cel30. Agora só existe UMA entrada (cel30) e JP/CN viram
  // opções dentro do seletor de idioma do próprio fichário (PT/EN/JP/CN —
  // ver setFicLang() em fichario_patch.js), que troca o array de cartas de
  // verdade por baixo. Continuam existindo em SET_CARDS_MAP/getSetData()
  // normalmente — só não têm mais entrada própria no catálogo visível.
  // Padrão pensado pra repetir em futuras coleções multi-região, sem inchar
  // a lista principal com 1 entrada a mais por idioma a cada lançamento.
  {id:'cel30',label:'CEL30 — Celebração de 30 Anos',emoji:'🎉',cards:typeof CARDS_CEL30!=='undefined'?CARDS_CEL30.length:199,color:'#FFD700',series:'ME'},
  {id:'me06',label:'ME06 — Reinado Delta',emoji:'💎',cards:typeof CARDS_ME06!=='undefined'?CARDS_ME06.length:141,color:'#00c853',series:'ME'},
  {id:'me2pt5',label:'ME2.5(ASC) — Heróis Excelsos', emoji:'🦸',cards:typeof CARDS_ME2PT5!=='undefined'?CARDS_ME2PT5.length:295,color:'#5C6BC0',series:'ME'},
  {id:'me05',label:'ME05(PBL) — Escuridão Absoluta', emoji:'🌑',cards:typeof CARDS_ME05!=='undefined'?CARDS_ME05.length:120,color:'#757575',series:'ME'},
  {id:'me04',label:'ME04(CRI) — Caos Ascendente',  emoji:'🔥',cards:122,color:'#FF5722',series:'ME'},
  {id:'me03',label:'ME03(POR) — Equilíbrio Perfeito',   emoji:'🔵',cards:typeof CARDS_ME03!=='undefined'?CARDS_ME03.length:120,color:'#1565C0',series:'ME'},
  {id:'me02',label:'ME02(PFL) — Fogo Fantasmagórico', emoji:'👻',cards:130,color:'#9C27B0',series:'ME'},
  {id:'meg', label:'MEG(MEG) — Megaevolução',       emoji:'🌿',cards:188,color:'#4CAF50',series:'ME'},
  // Raio Preto/Fogo Branco (EV10.5) — jul/2025, era Escarlate e Violeta, lançado
  // pouco antes da Megaevolução começar (por isso entram aqui, não como ME0x).
  // Adicionados 19/08/2026 (indicação de usuário).
  {id:'zsv10pt5',label:'EV10.5(BLK) — Raio Preto', emoji:'🐉',cards:typeof CARDS_ZSV10PT5!=='undefined'?CARDS_ZSV10PT5.length:172,color:'#212121',series:'SV'},
  {id:'rsv10pt5',label:'EV10.5(WHT) — Fogo Branco', emoji:'🦢',cards:typeof CARDS_RSV10PT5!=='undefined'?CARDS_RSV10PT5.length:173,color:'#f5f5f5',series:'SV'},
  {id:'mep', label:'MEP(MEP) — Promos Mega Evolução', emoji:'⭐',cards:typeof CARDS_MEP!=='undefined'?CARDS_MEP.length:54, color:'#ffd166',series:'ME'},
  {id:'pgo', label:'PGO(PGO) — Pokémon GO',emoji:'🗺️',cards:typeof CARDS_PGO!=='undefined'?CARDS_PGO.length:88,color:'#4285F4',series:'SWSH'},
  {id:'svp', label:'SVP(SVP) — Promos Escarlate e Violeta',emoji:'🎫',cards:typeof CARDS_SVP!=='undefined'?CARDS_SVP.length:218,color:'#546E7A',series:'SV'},
  {id:'sv10',label:'SV10(DRI) — Rivais Predestinados',emoji:'⚔️',cards:244,color:'#E91E63',series:'SV'},
  {id:'sv9', label:'SV9(JTG) — Amigos de Jornada',     emoji:'🤝',cards:190,color:'#3F51B5',series:'SV'},
  {id:'sv8pt5',label:'SV8.5(PRE) — Evoluções Prismáticas',emoji:'💫',cards:180,color:'#9C27B0',series:'SV'},
  {id:'sv8', label:'SV8(SSP) — Fagulhas Impetuosas',   emoji:'⚡',cards:252,color:'#FF9800',series:'SV'},
  {id:'sv7', label:'SV7(SCR) — Coroa Estelar',      emoji:'👑',cards:175,color:'#FFC107',series:'SV'},
  {id:'sv6pt5',label:'SV6.5(SFA) — Fábulas Nebulosas',emoji:'🌑',cards:99, color:'#607D8B',series:'SV'},
  {id:'sv6', label:'SV6(TWM) — Máscaras do Crepúsculo',  emoji:'🎭',cards:226,color:'#00BCD4',series:'SV'},
  {id:'sv5', label:'SV5(TEF) — Forças Temporais',     emoji:'💥',cards:218,color:'#FF5722',series:'SV'},
  {id:'sv4pt5',label:'SV4.5(PAF) — Destinos de Paldea',emoji:'✨',cards:245,color:'#FFD700',series:'SV'},
  {id:'sv4', label:'SV4(PAR) — Fenda Paradoxal',     emoji:'⏰',cards:266,color:'#673AB7',series:'SV'},
  {id:'sv3pt5',label:'SV3.5(MEW) — 151',   emoji:'💯',cards:207,color:'#E91E63',series:'SV'},
  {id:'sv3', label:'SV3(OBF) — Obsidiana em Chamas',emoji:'🌋',cards:230,color:'#BF360C',series:'SV'},
  {id:'sv2', label:'SV2(PAL) — Evoluções em Paldea', emoji:'🏔️',cards:279,color:'#00ACC1',series:'SV'},
  {id:'sv1', label:'SV1(SVI) — Escarlate e Violeta',emoji:'🌿',cards:258,color:'#8E24AA',series:'SV'},
];

// ── SÉRIES (ordem de exibição na home e no gerenciador) ─────────
const SERIES_META={
  ME:    {t:'⚡ MEGA EVOLUÇÃO — SÉRIE ATUAL',           sub:'⚡ Mega Evoluções'},
  SV:    {t:'🌋 ESCARLATE & VIOLETA (2023–2025)',       sub:'⚔️ Escarlate & Violeta (2023–2025)'},
  SWSH:  {t:'⚔️ ESPADA & ESCUDO (2020–2022)',           sub:'⚔️ Espada & Escudo (2020–2022)'},
  SM:    {t:'🌙 SOL & LUA (2017–2019)',                 sub:'🌙 Sol & Lua (2017–2019)'},
  XY:    {t:'🧬 XY (2014–2016)',                        sub:'🧬 XY (2014–2016)'},
  BW:    {t:'⚫ PRETO & BRANCO (2011–2013)',            sub:'⚫ Preto & Branco (2011–2013)'},
  HGSS:  {t:'💛 HEARTGOLD & SOULSILVER (2010–2011)',    sub:'💛 HeartGold & SoulSilver (2010–2011)'},
  DP:    {t:'💎 DIAMANTE & PÉROLA / PLATINUM (2007–2010)',sub:'💎 Diamante & Pérola / Platinum (2007–2010)'},
  EX:    {t:'🔷 ERA EX (2003–2007)',                    sub:'🔷 Era EX (2003–2007)'},
  CLASSIC:{t:'🕰️ CLÁSSICOS — BASE A E-CARD (1999–2003)',sub:'🕰️ Clássicos (1999–2003)'},
};

// ── SETS LEGADOS (legacy_*.js, gerados automaticamente) ────────
// Cada entrada: {id,label,emoji,cards,color,series,releaseDate,data:[{n,name,rare,price,base}]}
// Preços legados = TCGplayer market (USD) convertido p/ BRL — estimativa, não Liga.
(window.LEGACY_SETS||[]).forEach(ls=>{
  if(SET_CATALOG.some(s=>s.id===ls.id))return;
  SET_CATALOG.push({id:ls.id,label:ls.label,emoji:ls.emoji,cards:ls.cards,color:ls.color,series:ls.series});
});

// ── BUSCA POR CÓDIGO IMPRESSO NA CARTA (04/09/2026, pedido do Eduardo) ──
// "001/086" acha a carta #001 em toda coleção cujo SET BASE (sem
// secretas) tem exatamente 086 cartas — igual o código físico impresso
// no canto da carta. 086 é o total de cartas com base!==false, NÃO
// set.cards (que inclui as secretas — ex: ME04 tem cards:122 no
// catálogo, mas checklist base é 086; secretas #087+ ainda usam /086 no
// código impresso, então casa pelo mesmo denominador).
// Denominador é OPCIONAL e PARCIAL — "001" sozinho já mostra a carta #001
// de toda coleção (sem filtro); "001/0" restringe a sets cujo total (com
// 3 dígitos, ex: "086") COMEÇA com "0"; "001/08" restringe mais; só
// quando bate 100% vira o match exato. Não precisa digitar o /086
// inteiro pra já ver resultado.
// Compartilhada entre a busca global (initGlobalSearch) e a busca de
// carta pro leilão (searchAuctionCards, leilao.js) — mesmo comportamento
// nos dois lugares, sem duplicar a lógica.
const CARD_CODE_RE = /^(\d{1,4})(?:\s*\/\s*(\d{0,4}))?$/;
function searchCardsByCode(raw, limit){
  const m=(raw||'').trim().match(CARD_CODE_RE);
  if(!m)return null; // não parece um código — quem chamou decide o fallback (busca por nome)
  const n=parseInt(m[1],10), denomPrefix=m[2]||'';
  const cap=limit||24;
  const out=[];
  for(const s of SET_CATALOG){
    const cards=SET_CARDS_MAP[s.id]?.()||[];
    if(!cards.length)continue;
    const setBaseTotal=cards.filter(c=>c.base!==false).length;
    // "086" é sempre 3 dígitos no impresso — padStart(3,'0') deixa "8"
    // virar "008" pra comparar prefixo igual a pessoa digitando vê na
    // própria carta (total com 4+ dígitos não é truncado, só não some).
    if(!String(setBaseTotal).padStart(3,'0').startsWith(denomPrefix))continue;
    const card=cards.find(c=>parseInt(c.n,10)===n);
    if(card){ out.push({set:s,c:card}); if(out.length>=cap)break; }
  }
  return out;
}

function _loadMyCollections(){
  try{const v=JSON.parse(localStorage.getItem('myCollections'));
    return Array.isArray(v)&&v.length?v:['cel30','me06','me2pt5','me05','me04','me03','me02','meg','mep'];}
  catch(e){return['cel30','me06','me2pt5','me05','me04','me03','me02','meg','mep'];}
}
let myCollections=_loadMyCollections();
function saveMyCollections(){try{localStorage.setItem('myCollections',JSON.stringify(myCollections));}catch(e){}}

// ── Fichários personalizados fixados na aba principal (22/07/2026) ──────
// Guardado local (mesmo padrão de myCollections) — não precisa de coluna nova
// no Supabase. Guarda só os IDs; o binder em si continua vindo de customBinders.
function _loadPinnedBinders(){
  try{const v=JSON.parse(localStorage.getItem('pinnedBinders'));return Array.isArray(v)?v:[];}
  catch(e){return[];}
}
let pinnedBinders=_loadPinnedBinders();
function savePinnedBinders(){try{localStorage.setItem('pinnedBinders',JSON.stringify(pinnedBinders));}catch(e){}}
function isBinderPinned(id){return pinnedBinders.includes(String(id));}
function toggleBinderPinned(id){
  id=String(id);
  if(pinnedBinders.includes(id))pinnedBinders=pinnedBinders.filter(x=>x!==id);
  else pinnedBinders.push(id);
  savePinnedBinders();
  renderTabs();
  // NOVO 27/07/2026: fixar/desafixar agora também atualiza o "Progresso
  // Master Set" do Dashboard na hora, sem precisar trocar de aba e voltar.
  if(typeof updateDashProgress==='function')updateDashProgress();
}
function toggleCollection(id){
  if(myCollections.includes(id)){
    myCollections=myCollections.filter(x=>x!==id);
    if(currentSet===id){currentSet='__custom__';}
  }else{
    const order=SET_CATALOG.map(s=>s.id);
    myCollections=[...myCollections,id].sort((a,b)=>order.indexOf(a)-order.indexOf(b));
  }
  saveMyCollections();
  renderTabs();
  if(currentSet==='__custom__'||!myCollections.includes(currentSet))renderCustomBindersHome();
}

function countSlotsFor(cards,pfx){
  let total=0,col=0;
  cards.forEach(c=>{getSlots(c,pfx).forEach(s=>{total++;if(collected.has(slotKey(pfx+':',c.n,s.ver)))col++;});});
  return{total,col};
}
// NOVO 27/07/2026: conta slots + valor (R$ já coletado e R$ faltante pra
// completar) — pedido do Eduardo pro "Progresso Master Set" mostrar preço
// acumulado de cada coleção, não só %/contagem. `sid` fixo pra coleções
// oficiais (mesmo set pra toda a lista); se `sid` for null, usa `c._setId`
// de cada carta — necessário pros fichários personalizados fixados, que
// podem misturar cartas de vários sets diferentes.
function slotsAndValue(cards,sid){
  let total=0,col=0,have=0,missing=0;
  cards.forEach(c=>{
    const s2=sid||c._setId;
    getSlots(c,s2).forEach(s=>{
      total++;
      const key=slotKey(s2+':',c.n,s.ver);
      const p=s.price||c.price||0;
      if(collected.has(key)){
        col++;
        have+=p*(collectedQty.get(key)?.qty||1);
      }else{
        missing+=p;
      }
    });
  });
  return{total,col,have,missing};
}
// 17/10/2026: totais por coleção numa passada só — base/especiais (total e coletados) + R$ coletado e faltante.
// Equivale a countSlotsFor(base) + countSlotsFor(!base) + slotsAndValue(cards,sid) juntos.
function dashSetStats(cards,sid){
  const base={total:0,col:0},sec={total:0,col:0};
  let have=0,missing=0;
  cards.forEach(c=>{
    const acc=c.base?base:sec;
    getSlots(c,sid).forEach(s=>{
      acc.total++;
      const key=slotKey(sid+':',c.n,s.ver);
      const p=s.price||c.price||0;
      if(collected.has(key)){acc.col++;have+=p*(collectedQty.get(key)?.qty||1);}
      else missing+=p;
    });
  });
  return{base,sec,have,missing};
}
function updateDashProgress(){
  // 18/12/2026: nas páginas sem Dashboard (Sleeves, Decks, Fichários) não há onde mostrar — pula a conta pesada (e o erro de innerHTML)
  if(!document.getElementById('progress-sets')&&!document.getElementById('binder-stats'))return;
  let grand=0,grandC=0;

  // Monta lista de sets ativos: usa myCollections se disponível, senão todos
  // do SET_CATALOG. CORRIGIDO 27/07/2026: o fallback antigo usava só
  // Object.keys(SET_META), que só tem os sets ME — se myCollections ficasse
  // vazio, todos os sets SV desapareciam do progresso "Master Set" nesse
  // cenário. SET_CATALOG cobre ME+SV.
  // 18/12/2026: entram as coleções ativas E todas as outras em que a pessoa já tem cartas (antes, sets fora da lista
  // de ativas — como SV9/SV10 — sumiam do progresso mesmo com dezenas de cartas marcadas).
  const _baseIds=(typeof myCollections!=='undefined'&&myCollections.length)?myCollections:SET_CATALOG.map(s=>s.id);
  const activeIds=[...new Set([..._baseIds,...dashSetsWithCards()])];

  // 18/12/2026: cartões no visual do site (imagem da coleção, nome, sigla, barras e valores), sem emojis,
  // abrindo direto o fichário novo.
  const _info={};
  const _htmlArr=activeIds.map(id=>{
    const meta=SET_META[id]||null;
    const cat=SET_CATALOG?SET_CATALOG.find(s=>s.id===id):null;
    const cards=SET_CARDS_MAP[id]?.()||[];
    if(!meta&&!cat)return'';
    const _st=dashSetStats(cards,id);
    const base=_st.base,sec=_st.sec;
    const tot=base.total+sec.total,col=base.col+sec.col;
    grand+=tot;grandC+=col;
    const pct=tot>0?(col/tot*100).toFixed(0):0;
    const{have,missing}=_st;
    const si=dashSetInfo(id);
    const _upc=si.upcoming;
    _info[id]={id,pct:Number(pct)||0,started:col>0&&!_upc,upcoming:_upc,tot,have,missing,lbl:si.name,sub:si.sub,img:si.img,color:si.color};
    const chase=(typeof chaseFor==='function'&&chaseFor(id))||(meta&&dashPlain(meta.chase))||'';
    return`<a class="dsh-set" href="fichario-novo.html#${encodeURIComponent(id)}">
      <div class="dsh-set-top"><span class="dsh-set-ico">${dashSetIco(si.img)}</span>
        <span class="dsh-set-tx"><b>${esc(si.name)}</b><small>${esc(si.sub)}${_upc?' · lançamento '+esc(si.release||'em breve'):(tot>0?' · '+tot+' cartas no master set':'')}</small></span>
        <span class="dsh-set-pct">${_upc?'—':(tot>0?pct+'%':'—')}</span></div>
      ${tot>0&&!_upc?dashBar('Base',base.col,base.total,si.color)+(sec.total>0?dashBar('Especiais',sec.col,sec.total,si.color,true):'')+
        `<div class="dsh-set-foot"><span class="dsh-ok">R$${fmtR(have)} coletado</span><span>faltam R$${fmtR(missing)}</span></div>`:
        `<div class="dsh-set-note">${_upc?'Lançamento em breve':'Abra a coleção no fichário para carregar as cartas'}</div>`}
      ${chase&&tot>0&&!_upc?`<div class="dsh-set-chase">Carta mais cara: <b>${esc(dashPlain(chase))}</b></div>`:''}
    </a>`;
  });

  // Coleções com cartas primeiro (da mais completa); as outras ficam numa lista recolhida.
  const _items=activeIds.map((id,i)=>({html:_htmlArr[i],info:_info[id]})).filter(x=>x.html&&x.info);
  const _started=_items.filter(x=>x.info.started).sort((a,b)=>b.info.pct-a.info.pct||b.info.have-a.info.have);
  const _rest=_items.filter(x=>!x.info.started).sort((a,b)=>(a.info.upcoming-b.info.upcoming)||String(a.info.lbl).localeCompare(String(b.info.lbl)));
  // Só coleções com progresso de verdade: as 6 mais completas em cartões, as demais com cartas em "Outras coleções".
  const _MAXCARDS=6, _extra=_started.slice(_MAXCARDS);
  _started.length=Math.min(_started.length,_MAXCARDS);
  const _restRows=_extra.map(x=>{
    const i=x.info;
    const right=i.pct+'% · faltam R$'+fmtR(i.missing);
    return `<a class="dsh-row" href="fichario-novo.html#${encodeURIComponent(i.id)}"><span class="dsh-row-ico">${dashSetIco(i.img)}</span>
      <span class="dsh-row-tx"><b>${esc(i.lbl)}</b><small>${esc(i.sub)}</small></span><span class="dsh-row-v">${right}</span></a>`;
  }).join('');
  const html=_started.map(x=>x.html).join('')+(_extra.length
    ?`<details class="dsh-others"><summary><span>Outras coleções</span><small>${_extra.length} com cartas marcadas</small></summary><div class="dsh-others-list">${_restRows}</div></details>`
    :'');

  // Fichários personalizados fixados (não entram no total do master set para não contar a mesma carta 2x)
  const pinnedHtml=(typeof pinnedBinders!=='undefined'?pinnedBinders:[]).map(pid=>{
    const b=(typeof customBinders!=='undefined'?customBinders:[]).find(x=>String(x.id)===pid);
    if(!b)return'';
    const cards=getBinderCards(b);
    const{total,col,have,missing}=slotsAndValue(cards,null);
    const pct=total>0?(col/total*100).toFixed(0):0;
    const color=/^#[0-9a-f]{6}$/i.test(b.cover_color||'')?b.cover_color:'var(--accent)'; // só cor válida entra no estilo
    return`<a class="dsh-set" href="fichario-novo.html#cb:${encodeURIComponent(pid)}">
      <div class="dsh-set-top"><span class="dsh-set-ico">${dsvg('folder',20)}</span>
        <span class="dsh-set-tx"><b>${esc(dashPlain(b.name))}</b><small>Fichário personalizado${total>0?' · '+total+' cartas':''}</small></span>
        <span class="dsh-set-pct">${total>0?pct+'%':'—'}</span></div>
      ${total>0?dashBar('Cartas',col,total,color)+`<div class="dsh-set-foot"><span class="dsh-ok">R$${fmtR(have)} coletado</span><span>faltam R$${fmtR(missing)}</span></div>`:'<div class="dsh-set-note">Sem cartas neste filtro</div>'}
    </a>`;
  }).filter(Boolean).join('');

  const _ps=document.getElementById('progress-sets');
  if(_ps)_ps.innerHTML=(html+pinnedHtml)||
    `<div class="dsh-none">Você ainda não marcou cartas em nenhuma coleção. <a href="fichario-novo.html">Abrir fichários</a></div>`;

  const pct=grand>0?(grandC/grand*100).toFixed(1):0;
  const allCards=Object.values(SET_CARDS_MAP).flatMap(fn=>fn());
  const imp=allCards.filter(c=>c.important).length;
  const el=document.getElementById('binder-stats');
  if(el)el.innerHTML=`
    <div><div class="bsv" style="color:var(--teal)">${grandC}</div><div class="bsl">Slots Coletados</div></div>
    <div><div class="bsv" style="color:var(--gold)">${imp}</div><div class="bsl">Importantes</div></div>
    <div><div class="bsv" style="color:var(--muted)">${grand}</div><div class="bsl">Total Slots</div></div>
    <div style="flex:1;min-width:180px">
      <div style="height:6px;background:var(--surface2);border-radius:3px;margin-bottom:5px;overflow:hidden">
        <div style="height:100%;width:${pct}%;background:var(--teal);border-radius:3px"></div></div>
      <div class="bsl"><span style="color:var(--teal)">${pct}%</span> MASTER SET COMPLETO</div>
    </div>`;
  // 22/12/2026: a caixa "se completar as coleções ativas" saiu — cada coleção já mostra quanto falta
}

// Caixa de impacto no Patrimônio (Dashboard): "se você completar os fichários ativos, a coleção valeria +R$X".
// Cruza o preço das cartas faltantes com o painel de Patrimônio. Veio de fichario_melhorias_23jul.js (#36, 23/07/2026),
// movida para cá em 20/11/2026 na retirada do fichário antigo. Roda a cada updateDashProgress().
function injectPatrimonioImpact(){
  const host=document.getElementById('chart-patrimonio');
  if(!host||typeof getAllCardsWithSet!=='function'||typeof getSlots!=='function'||typeof collected==='undefined')return;
  const parent=host.parentElement;
  if(!parent)return;
  const all=getAllCardsWithSet();
  if(!all.length)return;
  let missingValue=0,missingCount=0,ownedValue=0;
  all.forEach(c=>{
    getSlots(c,c._setId).forEach(s=>{
      const v=c.price||0;
      if(collected.has(`${c._setId}:${c.n}:${s.ver}`))ownedValue+=v;
      else{missingValue+=v;missingCount++;}
    });
  });
  let box=document.getElementById('fm-patrimonio-impact');
  if(missingCount===0){if(box)box.remove();return;}
  if(!box){
    box=document.createElement('div');
    box.id='fm-patrimonio-impact';
    box.className='dsh-impact';
    parent.appendChild(box);
  }
  box.innerHTML=`<span>Se completar as coleções ativas: <b class="dsh-ok">+R$${fmtR(missingValue)}</b></span>
    <span class="dsh-muted">${missingCount} cartas faltando · valor já coletado R$${fmtR(ownedValue)}</span>`;
}

// ── GASTOS ──────────────────────────────────────────────────────
let _gastosFilter={tipo:'',mes:''};
function setGastosFilter(k,v){
  if(k===undefined)_gastosFilter={tipo:'',mes:''}; else _gastosFilter[k]=v||'';
  renderGastos();
}
function renderGastos(){
  const total=purchases.reduce((s,p)=>s+Number(p.price),0);
  const bst=purchases.filter(p=>!p.acessorio);
  const tb=bst.reduce((s,p)=>s+p.boost,0),tc=bst.reduce((s,p)=>s+p.cards,0),tg=bst.reduce((s,p)=>s+Number(p.price),0);
  // 17/10/2026 (revisão da página): saíram "Valor Tirado", "Recuperado em Pulls" e o "lucro por compra" — dividiam o
  // valor de TODAS as cartas tiradas pelo gasto total sem vínculo real (0 de 137 cartas tinham purchase_id no banco),
  // então o número era uma soma de universos diferentes. Entrou "Neste mês", que responde "quanto gastei agora?".
  const apb=tb>0?(tg/tb).toFixed(2):'0,00',apc=tc>0?(tg/tc).toFixed(2):'0,00';
  const _now=new Date(),_ym=_now.getFullYear()+'-'+String(_now.getMonth()+1).padStart(2,'0');
  const _mes=purchases.filter(p=>String(p.date||'').slice(0,7)===_ym);
  const _mesTotal=_mes.reduce((s,p)=>s+Number(p.price),0);
  const _tlDet=document.getElementById('gastos-tl-wrap');
  if(!purchases.length){
    // sem compras: em vez de cinco KPIs zerados e uma tela em branco, convida a registrar a primeira
    document.getElementById('gastos-resumo').innerHTML=`<div style="text-align:center;padding:36px 16px;margin-bottom:24px;border:1px dashed var(--border2);border-radius:12px;color:var(--muted)">
      <div style="font-size:34px;margin-bottom:8px">🧾</div>
      <div style="font-weight:700;color:var(--text);margin-bottom:6px">Nenhuma compra registrada ainda</div>
      <div style="font-size:13px;line-height:1.5;margin-bottom:16px">Registre blisters, boxes e coleções que você comprou pra ver quanto investiu, quanto paga por booster e por carta, e como seus gastos evoluem mês a mês.</div>
      <button class="btn-add" onclick="openModal('mp')">+ REGISTRAR PRIMEIRA COMPRA</button></div>`;
    document.getElementById('gastos-cards').innerHTML='';
    document.getElementById('gastos-charts').innerHTML='';
    document.getElementById('gastos-filter').innerHTML='';
    document.getElementById('tlwrap').innerHTML='';
    if(_tlDet)_tlDet.style.display='none';
    return;
  }
  if(_tlDet)_tlDet.style.display='';
  document.getElementById('gastos-resumo').innerHTML=`<div class="kpi-grid">
    ${kpiHTML('red','💰 Total Investido','R$'+fmtR(total),purchases.length+' compras · '+tb+' boosters')}
    ${kpiHTML('gold','📦 R$/Booster','R$'+apb.replace('.',','),'média ponderada · só boosters, sem acessórios')}
    ${kpiHTML('orange','🃏 R$/Carta','R$'+apc.replace('.',','),'~'+tc+' cartas (estimativa: 6 por booster)')}
    ${kpiHTML('teal','🗓️ Neste mês','R$'+fmtR(_mesTotal),_mes.length?_mes.length+' compra'+(_mes.length!==1?'s':''):'nenhuma compra neste mês')}
  </div>`;

  // ── 17/10/2026 (pacote 2): para onde vai o dinheiro + filtros por tipo e mês ──
  const _mesLbl=k=>new Date(k+'-15T12:00:00').toLocaleDateString('pt-BR',{month:'short',year:'2-digit'});
  const _byTipo={},_byMes={};
  purchases.forEach(p=>{
    const t=p.tipo||'Outro',m=String(p.date||'').slice(0,7),v=Number(p.price)||0;
    (_byTipo[t]=_byTipo[t]||{v:0,n:0}).v+=v;_byTipo[t].n++;
    if(m)_byMes[m]=(_byMes[m]||0)+v;
  });
  const _tipos=Object.entries(_byTipo).sort((a,b)=>b[1].v-a[1].v);
  const _meses=Object.keys(_byMes).sort();
  if(_gastosFilter.tipo&&!_byTipo[_gastosFilter.tipo])_gastosFilter.tipo='';
  if(_gastosFilter.mes&&!_byMes[_gastosFilter.mes])_gastosFilter.mes='';
  const _maxT=Math.max(..._tipos.map(([,o])=>o.v),1),_maxM=Math.max(...Object.values(_byMes),1);
  document.getElementById('gastos-charts').innerHTML=`<div class="dual" style="margin-bottom:22px">
    <div class="panel"><div class="panel-t">💸 Gasto por tipo</div><div class="bc">${_tipos.map(([t,o])=>
      barHTML(esc(t)+' <span style="color:var(--muted)">('+o.n+')</span>',o.v,_maxT,'var(--accent)','R$'+fmtR(o.v)+' · '+(total>0?Math.round(o.v/total*100):0)+'%')).join('')}</div></div>
    <div class="panel"><div class="panel-t">🗓️ Gasto por mês</div><div class="bc">${_meses.slice(-12).map(k=>
      barHTML(_mesLbl(k),_byMes[k],_maxM,'var(--gold)','R$'+fmtR(_byMes[k]))).join('')}</div></div>
  </div>`;
  const shown=purchases.filter(p=>(!_gastosFilter.tipo||(p.tipo||'Outro')===_gastosFilter.tipo)&&(!_gastosFilter.mes||String(p.date||'').slice(0,7)===_gastosFilter.mes));
  const shownTotal=shown.reduce((s,p)=>s+Number(p.price),0);
  const _selCss='padding:7px 10px;border-radius:8px;border:1px solid var(--border2);background:var(--surface);color:var(--text);font:inherit;font-size:13px';
  const _filtActive=!!(_gastosFilter.tipo||_gastosFilter.mes);
  document.getElementById('gastos-filter').innerHTML=`<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
    <select style="${_selCss}" aria-label="Filtrar compras por tipo" onchange="setGastosFilter('tipo',this.value)">
      <option value="">Todos os tipos</option>${_tipos.map(([t])=>`<option value="${esc(t)}"${t===_gastosFilter.tipo?' selected':''}>${esc(t)}</option>`).join('')}</select>
    <select style="${_selCss}" aria-label="Filtrar compras por mês" onchange="setGastosFilter('mes',this.value)">
      <option value="">Todos os meses</option>${[..._meses].reverse().map(k=>`<option value="${k}"${k===_gastosFilter.mes?' selected':''}>${_mesLbl(k)}</option>`).join('')}</select>
    <span style="font-size:12px;color:var(--muted)">${_filtActive?'Mostrando '+shown.length+' de '+purchases.length+' compras · R$'+fmtR(shownTotal):purchases.length+' compras'}</span>
    ${_filtActive?'<button type="button" class="btn-cx" onclick="setGastosFilter()">Limpar filtro</button>':''}
  </div>`;

  document.getElementById('gastos-cards').innerHTML=!shown.length?'<div style="color:var(--muted);font-size:13px;padding:18px;text-align:center">Nenhuma compra com esse filtro.</div>':shown.map(p=>{
    const pb=p.boost>0?(Number(p.price)/p.boost).toFixed(2):null;
    const d=new Date(p.date+'T12:00:00').toLocaleDateString('pt-BR',{day:'2-digit',month:'short',year:'numeric'});
    const imgSrc=getPurchaseImg(p.product);
    return`<div class="pcard">
      <div class="pcard-img-wrap">
        <img src="${imgSrc}" alt="${esc(p.product)}" onerror="this.style.display='none'">
        <div class="pcard-img-overlay"></div>
        <div class="pcard-img-label">${esc(p.tipo)}</div>
      </div>
      <div class="pcard-body">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div style="flex:1;min-width:200px">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
              <span class="pill pt">${esc(p.tipo)}</span>
              <span style="font-size:11px;color:var(--muted);font-family:'Space Mono',monospace">${d}</span>
              ${p.acessorio?'<span style="font-family:\'Space Mono\',monospace;font-size:9px;color:var(--muted);background:rgba(107,117,153,.15);padding:2px 7px;border-radius:10px">ACESSÓRIO</span>':''}
            </div>
            <div style="font-weight:700;font-size:14px;margin-bottom:4px">${esc(p.product)}</div>
            ${p.boost>0?`<div style="font-size:11px;color:var(--muted)">${p.boost} boosters · ~${p.cards} cartas</div>`:''}
          </div>
          <div style="display:flex;gap:16px;align-items:center">
            <div style="text-align:center"><div style="font-family:'Bebas Neue',sans-serif;font-size:28px;color:var(--accent);line-height:1">R$${fmtR(p.price)}</div>
              <div style="font-size:9px;color:var(--muted);font-family:'Space Mono',monospace">PAGO</div></div>
            ${pb?`<div style="text-align:center"><div style="font-family:'Bebas Neue',sans-serif;font-size:28px;color:var(--gold);line-height:1">R$${pb.replace('.',',')}</div>
              <div style="font-size:9px;color:var(--muted);font-family:'Space Mono',monospace">POR BOOSTER</div></div>`:''}
            <div class="pcard-actions">
              <button class="pcard-act" aria-label="Editar compra" title="Editar" onclick="editPurchase('${p.id}')">✏️</button>
              <button class="pcard-act pcard-act-del" aria-label="Remover compra" title="Remover" onclick="removePurchase('${p.id}')">🗑️</button>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  }).join('');

  document.getElementById('tlwrap').innerHTML=[...shown].reverse().map(p=>{
    const d=new Date(p.date+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'short',year:'numeric',month:'short',day:'numeric'});
    const pb=p.boost>0?(Number(p.price)/p.boost).toFixed(2):null;
    return`<div class="tli"><div class="tl-date">${d}</div><div class="tl-desc">${esc(p.product)}</div>
      <div class="tl-amt">R$${fmtR(p.price)}${pb?` · <span style="color:var(--gold)">R$${pb.replace('.',',')}/booster</span>`:''}</div></div>`;
  }).join('');
}

// ── CARTAS TIRADAS & À VENDA ─────────────────────────────────────
const cvSetLbl=id=>id.toUpperCase()
  .replace('SV3PT5','151').replace('SV8PT5','SV8.5')
  .replace('SV6PT5','SV6.5').replace('SV4PT5','SV4.5');

const MV_DISCOUNTS=[5,10,15,20,25,30];

// Estado de conservação da carta anunciada (padrão internacional TCG)
const CV_CONDITIONS=[
  {code:'M', label:'Nova',                  sub:'Mint',              color:'#06d6a0'},
  {code:'NM',label:'Praticamente Nova',     sub:'Near Mint',         color:'#ffd166'},
  {code:'MP',label:'Usada Moderadamente',   sub:'Moderately Played', color:'#ff6b35'},
  {code:'D', label:'Danificada',            sub:'Damaged',           color:'#e63946'},
];
const cvCondInfo=code=>CV_CONDITIONS.find(x=>x.code===code)||CV_CONDITIONS[0];

// Idioma da edição da carta anunciada
const CV_LANGUAGES=[
  {code:'pt-BR',flag:'🇧🇷',label:'Português'},
  {code:'en',   flag:'🇺🇸',label:'Inglês'},
  {code:'ja',   flag:'🇯🇵',label:'Japonês'},
];
const cvLangInfo=code=>CV_LANGUAGES.find(x=>x.code===code)||CV_LANGUAGES[0];

function renderCartas(){
  const fichVal=calcCollectedValue();
  const invested=purchases.reduce((s,p)=>s+Number(p.price),0);
  // UNIFICADO 03/08/2026 (auditoria): mesma conta e mesmo nome do KPI
  // "Fichário ÷ Investido" do Dashboard — antes aqui era "% Investimento"
  // sobre o total COM acessórios, enquanto o Dashboard dividia só pelo gasto
  // em cartas. Três nomes diferentes pra métricas parecidas confundiam.
  const tgCartas=purchases.filter(p=>!p.acessorio).reduce((s,p)=>s+Number(p.price),0);
  const roi=tgCartas>0?(fichVal/tgCartas*100).toFixed(0):0;
  const vendaTotal=cardListings.reduce((s,l)=>s+Number(l.price||0)*Number(l.qty||1),0);
  document.getElementById('cards-hdr').innerHTML=`<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:12px;margin-bottom:22px">
    ${kpiHTML('teal','📚 Valor Fichário','R$'+fmtR(fichVal),collected.size+' slots')}
    ${kpiHTML('gold','📊 Fichário ÷ Investido',roi+'%','fichário vale '+roi+'% do investido em cartas')}
    ${kpiHTML('red','🛍️ Investido','R$'+fmtR(invested),purchases.length+' compras')}
    ${kpiHTML('teal','🏷️ À Venda','R$'+fmtR(vendaTotal),cardListings.length+' anúncios')}
  </div>`;
  populateCvSetFilter();
  renderCardsAll();
  renderCardsVenda();
  renderCardsBuySearch();
  renderMyBuyOrders();
}

// Lista achatada de todos os slots coletados (qty>0), 1 item por versão/carta
function getOwnedSlotsFlat(){
  const out=[];
  getAllCatalogCards().forEach(c=>{
    const sid=c._setId;
    getSlots(c,sid).forEach(s=>{
      const key=slotKey(sid+':',c.n,s.ver);
      const entry=collectedQty.get(key);
      if(!entry||!entry.qty)return;
      out.push({c,sid,ver:s.ver,key,qty:entry.qty,ligaPrice:lprice(sid,c.n,s.price)});
    });
  });
  return out;
}

// Preenche o dropdown "coleções" com os sets que têm cartas coletadas,
// preservando a seleção atual do usuário (só reconstrói se a lista mudou).
function populateCvSetFilter(){
  const sel=document.getElementById('cv-filter-set');
  if(!sel)return;
  const sids=[...new Set(getOwnedSlotsFlat().map(s=>s.sid))].sort((a,b)=>cvSetLbl(a).localeCompare(cvSetLbl(b)));
  const sig=sids.join(',');
  if(sel.dataset.sig===sig)return;
  const prev=sel.value;
  sel.innerHTML='<option value="">Todas as coleções</option>'+
    sids.map(sid=>`<option value="${sid}">${cvSetLbl(sid)}</option>`).join('');
  sel.dataset.sig=sig;
  if(sids.includes(prev))sel.value=prev;
}

// Classifica um slot em um dos 4 grupos de versão/raridade do filtro
function cvVerGroup(c,ver){
  if(ver==='N')return'normal';
  if(ver==='F'||ver==='RH')return'foil';
  // ver==='SP' (cartas sem versão base): separa IR das demais especiais (ISR/SAR/UR/Promo/Mega...)
  return(c.rare==='Ilustr. Rara')?'ir':'isr_sar';
}

function renderCardsAll(){
  const q=(document.getElementById('cv-search-all')?.value||'').trim().toLowerCase();
  const setFilter=document.getElementById('cv-filter-set')?.value||'';
  const repFilter=document.getElementById('cv-filter-rep')?.value||'all';
  const verFilter=document.getElementById('cv-filter-ver')?.value||'all';
  let slots=getOwnedSlotsFlat();
  if(setFilter)slots=slots.filter(s=>s.sid===setFilter);
  if(repFilter==='rep')slots=slots.filter(s=>s.qty>1);
  if(verFilter!=='all')slots=slots.filter(({c,ver})=>cvVerGroup(c,ver)===verFilter);
  if(q)slots=slots.filter(({c,sid})=>c.name.toLowerCase().includes(q)||c.n.includes(q)||cvSetLbl(sid).toLowerCase().includes(q));
  slots.sort((a,b)=>a.c.name.localeCompare(b.c.name));
  const cEl=document.getElementById('cv-count-all');if(cEl)cEl.textContent=`(${slots.length})`;
  const wrap=document.getElementById('cards-list-all');if(!wrap)return;
  if(!slots.length){
    wrap.innerHTML=`<div class="cv-item-empty">Nenhuma carta encontrada.<br>Marque cartas no Fichário para elas aparecerem aqui.</div>`;
    return;
  }
  wrap.innerHTML=slots.map(({c,sid,ver,key,qty,ligaPrice})=>{
    const imgSrc=imgThumb(getBinderImg(c,sid));
    const col=VER_COLOR[ver]||'#888';
    const listed=cardListings.find(l=>l.slot_key===key);
    return`<div class="cv-item" onclick="openVendaModal('${sid}','${c.n}','${ver}')" title="Colocar à venda">
      ${imgSrc?`<img class="cv-item-img" src="${imgSrc}" loading="lazy" decoding="async" alt="${c.name}" onerror="this.style.display='none'">`:
        `<div class="cv-item-icon">🃏</div>`}
      <div class="cv-item-info">
        <div class="cv-item-name">${c.name}</div>
        <div class="cv-item-meta">${c.n} · ${cvSetLbl(sid)} · <span style="color:${col}">${VER_SHORT[ver]||ver}</span></div>
      </div>
      <div class="cv-item-right">
        <span class="cv-item-qty">×${qty}</span>
        ${ligaPrice?`<div class="cv-item-price">R$${fmtR(ligaPrice)}</div>`:''}
        ${listed?`<div style="font-size:9px;color:var(--accent);font-family:'Space Mono',monospace;margin-top:3px">🏷️ à venda</div>`:''}
      </div>
    </div>`;
  }).join('');
}

function renderCardsVenda(){
  const q=(document.getElementById('cv-search-venda')?.value||'').trim().toLowerCase();
  let list=cardListings.filter(l=>!q||l.card_name.toLowerCase().includes(q)||l.card_n.includes(q)||cvSetLbl(l.set_id).toLowerCase().includes(q));
  list=[...list].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
  const cEl=document.getElementById('cv-count-venda');if(cEl)cEl.textContent=`(${list.length})`;
  const wrap=document.getElementById('cards-list-venda');if(!wrap)return;
  if(!list.length){
    wrap.innerHTML=`<div class="cv-item-empty">Nenhuma carta à venda ainda.<br>Clique em uma carta à esquerda para anunciar.</div>`;
    updateVendaSelectUI();
    return;
  }
  const allCards=getAllCatalogCards();
  wrap.innerHTML=list.map(l=>{
    const col=VER_COLOR[l.version]||'#888';
    const c=allCards.find(cc=>cc._setId===l.set_id&&cc.n===l.card_n);
    const imgSrc=c?imgThumb(getBinderImg(c,l.set_id)):null;
    const selIdx=_vendaSelected.indexOf(l.slot_key);
    const isSel=selIdx>-1;
    const clickAttr=_vendaSelectMode?`toggleVendaSelect('${l.slot_key}')`:`openVendaModal('${l.set_id}','${l.card_n}','${l.version}')`;
    return`<div class="cv-item${isSel?' cv-selected':''}" onclick="${clickAttr}" title="${_vendaSelectMode?'Selecionar para imagem':'Editar anúncio'}">
      ${_vendaSelectMode?`<div class="cv-select-badge">${isSel?(selIdx+1):''}</div>`:''}
      ${imgSrc?`<img class="cv-item-img" src="${imgSrc}" loading="lazy" decoding="async" alt="${esc(l.card_name)}" onerror="this.style.display='none'">`:
        `<div class="cv-item-icon">🏷️</div>`}
      <div class="cv-item-info">
        <div class="cv-item-name">${esc(l.card_name)}</div>
        <div class="cv-item-meta">${l.card_n} · ${cvSetLbl(l.set_id)} · <span style="color:${col}">${VER_SHORT[l.version]||l.version}</span> · <span class="cv-cond-chip" style="color:${cvCondInfo(l.condition).color};border-color:${cvCondInfo(l.condition).color}55">${l.condition||'M'}</span> ${cvLangInfo(l.language).flag}</div>
      </div>
      <div class="cv-item-right">
        <span class="cv-item-qty">×${l.qty}</span>
        <div class="cv-item-price">R$${fmtR(l.price)}</div>
        ${_vendaSelectMode?'':`<button class="cv-item-remove" onclick="event.stopPropagation();removeVenda('${l.slot_key}')">remover</button>`}
      </div>
    </div>`;
  }).join('');
  updateVendaSelectUI();
}

// ── SELEÇÃO DE CARTAS PARA GERAR IMAGEM/PDF (sem limite) ──────────
// Cada carta selecionada vira uma página no modelo "cartão de produto"
// (ver openVendaPrintView) — sem cap de 9, dá pra imprimir/exportar
// um catálogo inteiro em PDF via window.print().
let _vendaSelectMode=false,_vendaSelected=[];

function toggleVendaSelectMode(){
  _vendaSelectMode=!_vendaSelectMode;
  _vendaSelected=[];
  renderCardsVenda();
}

function toggleVendaSelect(key){
  const i=_vendaSelected.indexOf(key);
  if(i>-1){_vendaSelected.splice(i,1);}
  else{_vendaSelected.push(key);}
  renderCardsVenda();
}

function updateVendaSelectUI(){
  const btn=document.getElementById('cv-select-toggle');
  const bar=document.getElementById('cv-select-bar');
  const cnt=document.getElementById('cv-select-count');
  const genBtn=document.getElementById('cv-gen-img-btn');
  const msgBtn=document.getElementById('cv-copy-msg-btn');
  if(btn)btn.classList.toggle('active',_vendaSelectMode);
  if(btn)btn.textContent=_vendaSelectMode?'✕ Cancelar seleção':'☑️ Selecionar';
  if(bar)bar.style.display=_vendaSelectMode?'flex':'none';
  if(cnt)cnt.textContent=`${_vendaSelected.length} selecionada${_vendaSelected.length!==1?'s':''}`;
  if(genBtn)genBtn.disabled=_vendaSelected.length===0;
  if(msgBtn)msgBtn.disabled=_vendaSelected.length===0;
}

// ── SISTEMA DE COMPRA — buscar carta e registrar ordem de compra ──
// Lado "bid" do livro de ofertas: não exige que o usuário já tenha a
// carta (busca em getAllCardsWithSet(), catálogo inteiro, não só o
// fichário). Guarda em buy_orders com o mesmo formato de slot_key
// usado em card_listings, pra facilitar o cruzamento (match) no futuro.
function renderCardsBuySearch(){
  const q=(document.getElementById('cv-search-buy')?.value||'').trim().toLowerCase();
  const wrap=document.getElementById('cards-list-buy-search');if(!wrap)return;
  if(!q){
    wrap.innerHTML=`<div class="cv-item-empty">Digite o nome de uma carta pra registrar uma ordem de compra — não precisa ser uma carta que você já tem.</div>`;
    return;
  }
  const results=getAllCatalogCards().filter(c=>c.name.toLowerCase().includes(q)||c.n.includes(q)).slice(0,40);
  if(!results.length){
    wrap.innerHTML=`<div class="cv-item-empty">Nenhuma carta encontrada.</div>`;
    return;
  }
  wrap.innerHTML=results.map(c=>{
    const sid=c._setId;
    const imgSrc=imgThumb(getBinderImg(c,sid));
    return`<div class="cv-item" onclick="openBuyOrderModal('${sid}','${c.n}')" title="Registrar ordem de compra">
      ${imgSrc?`<img class="cv-item-img" src="${imgSrc}" loading="lazy" decoding="async" alt="${c.name}" onerror="this.style.display='none'">`:
        `<div class="cv-item-icon">🃏</div>`}
      <div class="cv-item-info">
        <div class="cv-item-name">${c.name}</div>
        <div class="cv-item-meta">${c.n} · ${cvSetLbl(sid)}</div>
      </div>
      <div class="cv-item-right"><span class="cv-item-qty">+</span></div>
    </div>`;
  }).join('');
}

function renderMyBuyOrders(){
  const q=(document.getElementById('cv-search-buyorders')?.value||'').trim().toLowerCase();
  let list=buyOrders.filter(o=>!q||o.card_name.toLowerCase().includes(q)||o.card_n.includes(q)||cvSetLbl(o.set_id).toLowerCase().includes(q));
  list=[...list].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
  const cEl=document.getElementById('cv-count-buyorders');if(cEl)cEl.textContent=`(${list.length})`;
  const wrap=document.getElementById('cards-list-buyorders');if(!wrap)return;
  if(!list.length){
    wrap.innerHTML=`<div class="cv-item-empty">Nenhuma ordem de compra registrada ainda.<br>Busque uma carta à esquerda pra começar.</div>`;
    return;
  }
  const allCards=getAllCatalogCards();
  wrap.innerHTML=list.map(o=>{
    const col=VER_COLOR[o.version]||'#888';
    const c=allCards.find(cc=>cc._setId===o.set_id&&cc.n===o.card_n);
    const imgSrc=c?imgThumb(getBinderImg(c,o.set_id)):null;
    return`<div class="cv-item" onclick="openBuyOrderModal('${o.set_id}','${o.card_n}')" title="Editar ordem">
      ${imgSrc?`<img class="cv-item-img" src="${imgSrc}" loading="lazy" decoding="async" alt="${esc(o.card_name)}" onerror="this.style.display='none'">`:
        `<div class="cv-item-icon">🎯</div>`}
      <div class="cv-item-info">
        <div class="cv-item-name">${esc(o.card_name)}</div>
        <div class="cv-item-meta">${o.card_n} · ${cvSetLbl(o.set_id)} · <span style="color:${col}">${VER_SHORT[o.version]||o.version}</span></div>
      </div>
      <div class="cv-item-right">
        <span class="cv-item-qty">×${o.qty}</span>
        <div class="cv-item-price">R$${fmtR(o.max_price)}</div>
        <button class="cv-item-remove" onclick="event.stopPropagation();removeBuyOrder('${o.slot_key}')">remover</button>
      </div>
    </div>`;
  }).join('');
}

// ── MODAL REGISTRAR ORDEM DE COMPRA ────────────────────────────────
let _mbState=null;
function openBuyOrderModal(setId,n){
  const c=getAllCatalogCards().find(cc=>cc._setId===setId&&cc.n===n);
  if(!c)return;
  const slots=getSlots(c,setId);
  const existing=buyOrders.find(o=>o.set_id===setId&&o.card_n===n);
  const ver=existing?.version||slots[0].ver;
  _mbState={
    setId,n,card:c,slots,ver,
    qty:existing?.qty||1,
    maxPrice:existing?Number(existing.max_price):(lprice(setId,n,slots.find(s=>s.ver===ver)?.price)||0)
  };
  renderBuyOrderModal();
  openModal('mbuy');
}

function renderBuyOrderModal(){
  const st=_mbState;if(!st)return;
  const c=st.card;
  const imgSrc=getBinderImg(c,st.setId);
  const key=slotKey(st.setId+':',st.n,st.ver);
  const existing=buyOrders.find(o=>o.slot_key===key);
  document.getElementById('mbuy-content').innerHTML=`
    ${imgSrc?`<img class="mbinder-img" src="${imgSrc}" alt="${c.name}" onerror="this.style.display='none'">`:''}
    <div class="mbinder-body">
      <div class="mbinder-title">${c.name}</div>
      <div class="mbinder-sub">#${c.n} · ${cvSetLbl(st.setId)}</div>

      <div style="font-family:'Space Mono',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:8px">VERSÃO DESEJADA</div>
      <div class="ver-select-grid">
        ${st.slots.map(s=>{
          const col=VER_COLOR[s.ver];
          const active=st.ver===s.ver;
          return`<div class="ver-card${active?' active':''}" onclick="mbSetVersion('${s.ver}')" style="${active?`border-color:${col};background:${col}18`:''}">
            <div class="ver-card-dot" style="background:${active?col:'transparent'};border-color:${col}"></div>
            <div class="ver-card-label" style="color:${active?col:'var(--text)'}">${VER_LABEL[s.ver]}</div>
          </div>`;
        }).join('')}
      </div>

      <div style="font-family:'Space Mono',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:6px">QUANTIDADE DESEJADA</div>
      <div class="mv-qty-row">
        <button class="mv-qty-btn" onclick="mbChangeQty(-1)">−</button>
        <div class="mv-qty-val" id="mb-qty-val">${st.qty}</div>
        <button class="mv-qty-btn" onclick="mbChangeQty(1)">+</button>
      </div>

      <div style="font-family:'Space Mono',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:8px">VALOR QUE VOCÊ TOPA PAGAR (por unidade)</div>
      <div class="mv-final-price">
        <span style="font-family:'Space Mono',monospace;font-size:10px;color:var(--muted)">R$</span>
        <input type="number" id="mb-price" step="0.01" value="${st.maxPrice}" oninput="mbSetPrice(this.value)">
      </div>

      <div class="mact">
        <button class="btn-cx" onclick="closeModal('mbuy')">Cancelar</button>
        ${existing?`<button class="btn-cx" style="color:var(--accent)" onclick="removeBuyOrder('${key}')">Remover ordem</button>`:''}
        <button class="btn-add" onclick="saveBuyOrder()">✓ Registrar Interesse</button>
      </div>
    </div>`;
}

function mbSetVersion(ver){
  const st=_mbState;if(!st)return;
  st.ver=ver;
  const s=st.slots.find(sl=>sl.ver===ver);
  st.maxPrice=lprice(st.setId,st.n,s?.price)||st.maxPrice;
  renderBuyOrderModal();
}

function mbChangeQty(d){
  const st=_mbState;if(!st)return;
  st.qty=Math.max(1,st.qty+d);
  const el=document.getElementById('mb-qty-val');if(el)el.textContent=st.qty;
}

function mbSetPrice(v){
  const st=_mbState;if(!st)return;
  st.maxPrice=parseFloat(v)||0;
}

async function saveBuyOrder(){
  const st=_mbState;if(!st||!uid())return;
  if(!st.maxPrice||st.maxPrice<=0){alert('Informe um valor válido.');return;}
  const key=slotKey(st.setId+':',st.n,st.ver);
  const payload={
    buyer_id:uid(),slot_key:key,set_id:st.setId,card_n:st.n,version:st.ver,
    card_name:st.card.name,qty:st.qty,max_price:st.maxPrice,status:'ativa',
    updated_at:new Date().toISOString()
  };
  const{data:res,error}=await sbClient.from('buy_orders').upsert(payload,{onConflict:'buyer_id,slot_key'}).select();
  if(error){
    console.error('[buy_orders upsert]',error);
    alert('Não foi possível salvar a ordem de compra. Verifique se a tabela buy_orders já foi criada no Supabase (rode buy_orders_setup.sql).');
    return;
  }
  buyOrders=buyOrders.filter(o=>o.slot_key!==key);
  if(Array.isArray(res))buyOrders.unshift(...res);
  closeModal('mbuy');_mbState=null;
  renderMyBuyOrders();
  setStatus('Ordem de compra registrada','ok');
}

async function removeBuyOrder(key){
  if(!uid())return;
  const{error}=await sbClient.from('buy_orders').delete().eq('slot_key',key).eq('buyer_id',uid());
  if(error){console.error('[buy_orders delete]',error);alert('Não foi possível remover a ordem.');return;}
  buyOrders=buyOrders.filter(o=>o.slot_key!==key);
  closeModal('mbuy');_mbState=null;
  renderMyBuyOrders();
}

// ── MODAL COLOCAR À VENDA ─────────────────────────────────────────
let _mvState=null;
function openVendaModal(setId,n,ver){
  const c=getAllCatalogCards().find(cc=>cc._setId===setId&&cc.n===n);
  if(!c)return;
  const slots=getSlots(c,setId);
  const s=slots.find(sl=>sl.ver===ver)||slots[0];
  const key=slotKey(setId+':',n,ver);
  const owned=collectedQty.get(key)?.qty||0;
  if(!owned){toast('Você não tem essa carta marcada no fichário.','error');return;}
  const ligaPrice=lprice(setId,n,s.price)||0;
  const existing=cardListings.find(l=>l.slot_key===key);
  _mvState={
    setId,n,ver,key,card:c,owned,ligaPrice,
    qty: existing?Math.min(existing.qty,owned):1,
    discountType: existing?existing.discount_type:'liga_10',
    price: existing?Number(existing.price):+(ligaPrice*0.9).toFixed(2),
    condition: existing?.condition||'M',
    language: existing?.language||'pt-BR'
  };
  renderVendaModal();
  openModal('mvenda');
}

function renderVendaModal(){
  const st=_mvState;if(!st)return;
  const c=st.card;
  const imgSrc=getBinderImg(c,st.setId);
  const col=VER_COLOR[st.ver]||'#888';
  const isIndividual=st.discountType==='individual';
  const existing=cardListings.find(l=>l.slot_key===st.key);
  document.getElementById('mvenda-content').innerHTML=`
    ${imgSrc?`<img class="mbinder-img" src="${imgSrc}" alt="${c.name}" onerror="this.style.display='none'">`:''}
    <div class="mbinder-body">
      <div class="mbinder-title">${c.name}</div>
      <div class="mbinder-sub">#${c.n} · ${cvSetLbl(st.setId)} · <span style="color:${col}">${VER_LABEL[st.ver]||st.ver}</span> ${st.ligaPrice?`· Liga R$${fmtR(st.ligaPrice)}`:''}</div>

      <div style="font-family:'Space Mono',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:6px">QUANTIDADE À VENDA (você tem ${st.owned})</div>
      <div class="mv-qty-row">
        <button class="mv-qty-btn" onclick="mvChangeQty(-1)">−</button>
        <div class="mv-qty-val" id="mv-qty-val">${st.qty}</div>
        <button class="mv-qty-btn" onclick="mvChangeQty(1)">+</button>
      </div>

      <div style="font-family:'Space Mono',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:8px">ESTADO DE CONSERVAÇÃO</div>
      <div class="mv-cond-grid">
        ${CV_CONDITIONS.map(cd=>`<div class="mv-cond-opt${st.condition===cd.code?' active':''}" onclick="mvSetCondition('${cd.code}')" style="${st.condition===cd.code?`border-color:${cd.color};background:${cd.color}18`:''}">
          <div class="mv-cond-code" style="color:${cd.color}">${cd.code}</div>
          <div class="mv-cond-label">${cd.label}</div>
          <div class="mv-cond-sub">${cd.sub}</div>
        </div>`).join('')}
      </div>

      <div style="font-family:'Space Mono',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:8px">IDIOMA</div>
      <div class="mv-lang-grid">
        ${CV_LANGUAGES.map(lg=>`<div class="mv-lang-opt${st.language===lg.code?' active':''}" onclick="mvSetLanguage('${lg.code}')">
          <span>${lg.flag}</span><span>${lg.label}</span>
        </div>`).join('')}
      </div>

      <div style="font-family:'Space Mono',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:8px">PREÇO DE VENDA</div>
      <div class="mv-disc-grid">
        ${MV_DISCOUNTS.map(pct=>{
          const dt='liga_'+pct;
          const p=st.ligaPrice?+(st.ligaPrice*(1-pct/100)).toFixed(2):null;
          return`<div class="mv-disc-opt${st.discountType===dt?' active':''}" onclick="mvSetDiscount('${dt}')">
            <div class="mv-disc-label">Liga -${pct}%</div>
            <div class="mv-disc-price">${p?'R$'+fmtR(p):'—'}</div>
          </div>`;
        }).join('')}
        <div class="mv-disc-opt${isIndividual?' active':''}" onclick="mvSetDiscount('individual')">
          <div class="mv-disc-label">Preço individual</div>
          <div class="mv-disc-price">manual</div>
        </div>
      </div>

      <div class="mv-final-price">
        <span style="font-family:'Space Mono',monospace;font-size:10px;color:var(--muted)">R$</span>
        <input type="number" id="mv-price" step="0.01" value="${st.price}" ${isIndividual?'':'disabled'} oninput="mvSetPrice(this.value)">
      </div>

      <div class="mact">
        <button class="btn-cx" onclick="closeModal('mvenda')">Cancelar</button>
        ${existing?`<button class="btn-cx" style="color:var(--accent)" onclick="removeVenda('${st.key}')">Remover da venda</button>`:''}
        <button class="btn-add" onclick="saveVenda()">✓ Colocar à Venda</button>
      </div>
    </div>`;
}

function mvChangeQty(d){
  const st=_mvState;if(!st)return;
  st.qty=Math.max(1,Math.min(st.owned,st.qty+d));
  const el=document.getElementById('mv-qty-val');if(el)el.textContent=st.qty;
}

function mvSetDiscount(dt){
  const st=_mvState;if(!st)return;
  st.discountType=dt;
  if(dt!=='individual'){
    const pct=+dt.split('_')[1];
    st.price=st.ligaPrice?+(st.ligaPrice*(1-pct/100)).toFixed(2):0;
  }
  renderVendaModal();
}

function mvSetPrice(v){
  const st=_mvState;if(!st)return;
  st.price=parseFloat(v)||0;
}

function mvSetCondition(code){
  const st=_mvState;if(!st)return;
  st.condition=code;
  renderVendaModal();
}

function mvSetLanguage(code){
  const st=_mvState;if(!st)return;
  st.language=code;
  renderVendaModal();
}

async function saveVenda(){
  const st=_mvState;if(!st||!uid())return;
  if(st.qty<1||st.qty>st.owned){toast('Quantidade inválida.','error');return;}
  if(!st.price||st.price<=0){toast('Informe um preço de venda válido.','error');return;}
  const payload={
    user_id:uid(),slot_key:st.key,set_id:st.setId,card_n:st.n,version:st.ver,
    card_name:st.card.name,qty:st.qty,price:st.price,discount_type:st.discountType,
    liga_price:st.ligaPrice||null,condition:st.condition||'M',language:st.language||'pt-BR',updated_at:new Date().toISOString()
  };
  const{data:res,error}=await sbClient.from('card_listings').upsert(payload,{onConflict:'user_id,slot_key'}).select();
  if(error){
    console.error('[card_listings upsert]',error);
    alert('Não foi possível salvar o anúncio. Verifique se a tabela card_listings já foi criada no Supabase (rode card_listings_setup.sql).');
    return;
  }
  cardListings=cardListings.filter(l=>l.slot_key!==st.key);
  if(Array.isArray(res))cardListings.unshift(...res);
  closeModal('mvenda');_mvState=null;
  renderCardsAll();renderCardsVenda();
}

async function removeVenda(key){
  if(!uid())return;
  const{error}=await sbClient.from('card_listings').delete().eq('slot_key',key).eq('user_id',uid());
  if(error){console.error('[card_listings delete]',error);alert('Não foi possível remover o anúncio.');return;}
  cardListings=cardListings.filter(l=>l.slot_key!==key);
  closeModal('mvenda');_mvState=null;
  renderCardsAll();renderCardsVenda();
}

// ── GERAR IMAGEM/PDF (modelo "cartão de produto", 1 carta por página) ──
// Sem limite de cartas: cada carta selecionada vira uma página inteira
// no popup de impressão, no modelo de divulgação (imagem grande + painel
// de detalhes). O usuário aperta "Imprimir/Salvar PDF" e usa o diálogo
// nativo do navegador — dá pra baixar 1 carta ou um catálogo com várias.
// Por ser HTML normal (não canvas), o navegador renderiza as imagens das
// cartas do jeito que sempre renderizou — sem risco de bloqueio de CORS
// que existia na exportação em PNG via canvas.
let _vimgItems=[];

function openVendaImageModal(){
  if(!_vendaSelected.length)return;
  const allCards=getAllCatalogCards();
  _vimgItems=_vendaSelected.map(key=>{
    const l=cardListings.find(x=>x.slot_key===key);
    if(!l)return null;
    const c=allCards.find(cc=>cc._setId===l.set_id&&cc.n===l.card_n);
    const imgSrc=c?getBinderImg(c,l.set_id):null;
    return{l,c,imgSrc};
  }).filter(Boolean);
  if(!_vimgItems.length)return;

  const total=_vimgItems.reduce((s,{l})=>s+Number(l.price||0),0);
  document.getElementById('mvimg-content').innerHTML=`
    <div class="vimg-wrap">
      <div class="vimg-title">🖨️ Gerar Imagem/PDF</div>
      <div class="vimg-sub">${_vimgItems.length} carta(s) selecionada(s). Cada carta vira uma página no modelo de divulgação — sem limite de quantidade, ótimo pra imprimir um catálogo.</div>
      <div class="vimg-list-preview">
        ${_vimgItems.map(({l})=>`<div class="vimg-preview-row">
          <span>${esc(l.card_name)} · #${l.card_n} · ${cvCondInfo(l.condition).code} · ${cvLangInfo(l.language).flag}</span>
          <b>R$${fmtR(l.price)}</b>
        </div>`).join('')}
      </div>
      <div class="vimg-actions">
        <div class="vimg-total">Total: <b>R$${fmtR(total)}</b></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn-cx" onclick="closeModal('mvimg')">Fechar</button>
          <button class="cv-msg-btn" onclick="copyVendaMessage(_vimgItems)">📋 Copiar Mensagem</button>
          <button class="btn-add" onclick="openVendaPrintView()">🖨️ Gerar Imagem/PDF</button>
        </div>
      </div>
    </div>`;
  openModal('mvimg');
}

// Uma página completa no modelo "cartão de produto" pra uma carta
function mktProductPageHTML({l,c,imgSrc}){
  const cond=cvCondInfo(l.condition);
  const lang=cvLangInfo(l.language);
  const rarity=c?.rare||'';
  return`<div class="page">
    <div class="mkc-header">
      <div class="mkc-logo">MYDECK</div>
      <div class="mkc-tagline">CARTAS À VENDA</div>
    </div>
    <div class="mkc-main">
      <div class="mkc-imgwrap">
        ${imgSrc?`<img src="${imgSrc}" alt="${esc(l.card_name)}">`:`<div class="mkc-noimg">🃏</div>`}
      </div>
      <div class="mkc-info">
        <div class="mkc-name">${esc(l.card_name)}</div>
        <div class="mkc-pill">${rarity?rarity+' · ':''}#${l.card_n}${l.qty>1?' · '+l.qty+'x':''}</div>
        <div class="mkc-box">
          <div class="mkc-box-label">VALOR</div>
          <div class="mkc-box-value">R$ ${fmtR(l.price)}</div>
        </div>
        <div class="mkc-row">
          <div class="mkc-row-label">QUALIDADE</div>
          <div class="mkc-row-content">
            <div class="mkc-badge" style="border-color:${cond.color};color:${cond.color}">${cond.code}</div>
            <div><b>${cond.label}</b><br><span>(${cond.sub})</span></div>
          </div>
        </div>
        <div class="mkc-row">
          <div class="mkc-row-label">IDIOMA</div>
          <div class="mkc-row-content">
            <div class="mkc-lang-pill">${lang.flag} ${lang.label.toUpperCase()}</div>
          </div>
        </div>
      </div>
    </div>
    <div class="mkc-trust">
      <div class="mkc-trust-item"><span>🛡️</span><div>COMPRA 100%<br>SEGURA</div></div>
      <div class="mkc-trust-item"><span>🚚</span><div>ENVIO<br>RÁPIDO</div></div>
      <div class="mkc-trust-item"><span>✅</span><div>CARTAS ORIGINAIS<br>E AUTÊNTICAS</div></div>
    </div>
    <div class="mkc-cta">
      <div class="mkc-cta-icon">🛒</div>
      <div class="mkc-cta-text"><b>QUER VENDER RÁPIDO E FÁCIL?</b><br>ANUNCIE SUAS CARTAS AGORA MESMO!</div>
      <div class="mkc-cta-btn">ACESSE AGORA →</div>
    </div>
    <div class="mkc-footer">🌐 ${MYDECK_SITE_URL.replace(/^https?:\/\//,'')}</div>
  </div>`;
}

function openVendaPrintView(){
  if(!_vimgItems.length)return;
  const popup=window.open('','_blank');
  if(!popup){alert('Permita pop-ups pra gerar a imagem/PDF.');return;}

  popup.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>MyDeck — Cartas à Venda</title>
  <link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Space+Mono:wght@400;700&family=DM+Sans:wght@300;500;700&display=swap" rel="stylesheet">
  <style>
    * { margin:0; padding:0; box-sizing:border-box; }
    body { background:#141414; font-family:'DM Sans',sans-serif; color:#eef0f8; }
    .page {
      width:210mm; min-height:297mm; padding:14mm; position:relative;
      background:radial-gradient(ellipse at top,#141827,#0a0c14 65%);
      page-break-after:always; break-after:page;
      display:flex; flex-direction:column;
    }
    .mkc-header { text-align:center; padding-bottom:8mm; border-bottom:1px solid #2e2e2e; margin-bottom:10mm; }
    .mkc-logo { font-family:'Bebas Neue',sans-serif; font-size:30pt; letter-spacing:3px; color:#fff; }
    .mkc-tagline { font-family:'Space Mono',monospace; font-size:10pt; letter-spacing:5px; color:#ffd166; margin-top:2mm; }
    .mkc-main { display:flex; gap:10mm; flex:1; }
    .mkc-imgwrap {
      width:85mm; flex-shrink:0; border:2px solid #2e2e2e; border-radius:6mm; padding:5mm;
      background:#1e1e1e; display:flex; align-items:center; justify-content:center;
      box-shadow:0 0 0 1px rgba(255,209,102,.15) inset;
    }
    .mkc-imgwrap img { width:100%; border-radius:3mm; display:block; }
    .mkc-noimg { font-size:48pt; opacity:.3; }
    .mkc-info { flex:1; padding-top:4mm; }
    .mkc-name { font-family:'Bebas Neue',sans-serif; font-size:24pt; letter-spacing:1px; color:#fff; margin-bottom:6mm; }
    .mkc-pill {
      display:inline-block; border:1px solid #2e2e2e; border-radius:8mm; padding:2mm 6mm;
      font-family:'Space Mono',monospace; font-size:10pt; color:#c8cfe8; margin-bottom:8mm;
    }
    .mkc-box { border:1px solid #ffd16655; border-radius:4mm; padding:5mm 6mm; margin-bottom:8mm; background:#1e1e1e; }
    .mkc-box-label { font-family:'Space Mono',monospace; font-size:8pt; letter-spacing:2px; color:#5a5a5a; margin-bottom:2mm; }
    .mkc-box-value { font-family:'Bebas Neue',sans-serif; font-size:30pt; color:#ffd166; }
    .mkc-row { margin-bottom:7mm; }
    .mkc-row-label { font-family:'Space Mono',monospace; font-size:8pt; letter-spacing:2px; color:#5a5a5a; margin-bottom:3mm; }
    .mkc-row-content { display:flex; align-items:center; gap:5mm; }
    .mkc-badge {
      border:2px solid; border-radius:3mm; padding:2mm 4mm; font-family:'Bebas Neue',sans-serif;
      font-size:16pt; text-align:center; min-width:16mm;
    }
    .mkc-row-content > div:last-child { font-size:10pt; line-height:1.5; }
    .mkc-row-content > div:last-child span { color:#5a5a5a; font-size:9pt; }
    .mkc-lang-pill {
      border:1px solid #2e2e2e; border-radius:8mm; padding:2mm 6mm; font-family:'Space Mono',monospace;
      font-size:10pt; letter-spacing:1px; background:#1e1e1e;
    }
    .mkc-trust {
      display:flex; justify-content:space-around; padding:6mm 0; margin-top:8mm;
      border-top:1px solid #2e2e2e; border-bottom:1px solid #2e2e2e;
    }
    .mkc-trust-item { text-align:center; font-family:'Space Mono',monospace; font-size:8pt; letter-spacing:.5px; color:#c8cfe8; }
    .mkc-trust-item span { display:block; font-size:16pt; margin-bottom:2mm; }
    .mkc-cta {
      display:flex; align-items:center; gap:6mm; margin-top:8mm; padding:6mm 8mm; border-radius:4mm;
      background:linear-gradient(120deg,#e63946,#7a0c14);
    }
    .mkc-cta-icon { font-size:20pt; }
    .mkc-cta-text { flex:1; font-size:10pt; line-height:1.5; color:#fff; }
    .mkc-cta-btn {
      background:#ffd166; color:#24211c; font-family:'Space Mono',monospace; font-weight:700;
      font-size:9pt; padding:3mm 6mm; border-radius:2mm; white-space:nowrap;
    }
    .mkc-footer { text-align:center; font-family:'Space Mono',monospace; font-size:9pt; color:#5a5a5a; margin-top:8mm; }
    @media print {
      html,body{width:210mm;}
      .page{page-break-after:always; break-after:page;}
      .no-print{display:none!important;}
    }
  </style></head><body>`);

  popup.document.write(`<div class="no-print" style="position:fixed;top:10px;right:10px;z-index:999;display:flex;gap:8px">
    <span style="font-size:12px;color:#ccc;align-self:center;font-family:sans-serif">${_vimgItems.length} página${_vimgItems.length!==1?'s':''}</span>
    <button onclick="window.print()" style="background:#06d6a0;color:#000;border:none;padding:8px 16px;border-radius:6px;font-weight:700;cursor:pointer;font-size:13px">🖨️ Imprimir / Salvar PDF</button>
    <button onclick="window.close()" style="background:#1e2436;color:#aaa;border:none;padding:8px 12px;border-radius:6px;cursor:pointer">✕</button>
  </div>`);

  _vimgItems.forEach(item=>popup.document.write(mktProductPageHTML(item)));
  popup.document.write(`</body></html>`);
  popup.document.close();
}

// ── MENSAGEM DE VENDA (texto pronto pra colar no WhatsApp/ML) ─────
function buildVendaMessage(items){
  const lines=[`🃏 *CARTAS À VENDA* — MyDeck TCG`,''];
  items.forEach(({l})=>{
    const qtyStr=l.qty>1?` (${l.qty}x)`:'';
    const cond=cvCondInfo(l.condition);
    lines.push(`🔹 ${l.card_name} #${l.card_n} [${VER_LABEL[l.version]||l.version} · ${cond.code} - ${cond.label}]${qtyStr} — *R$${fmtR(l.price)}*`);
  });
  const total=items.reduce((s,{l})=>s+Number(l.price||0)*Number(l.qty||1),0);
  lines.push('',`💰 Total: *R$${fmtR(total)}*`,'',`🔥 Quer vender/comprar rápido e fácil? Acesse ${MYDECK_SITE_URL}`);
  return lines.join('\n');
}

async function copyVendaMessage(items){
  if(!items||!items.length)return;
  const text=buildVendaMessage(items);
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(()=>setStatus('Mensagem copiada! Cole no WhatsApp.','ok')).catch(()=>{});
  }
  showTextExportModal(text,`Cartas à venda — ${items.length} carta${items.length!==1?'s':''}`);
}

function copyVendaMessageFromSelection(){
  if(!_vendaSelected.length){setStatus('Selecione ao menos uma carta','warning');return;}
  const items=_vendaSelected.map(key=>{
    const l=cardListings.find(x=>x.slot_key===key);
    return l?{l}:null;
  }).filter(Boolean);
  copyVendaMessage(items);
}


// ── FICHÁRIO ────────────────────────────────────────────────────
let currentSet='me04';

// ── NAVEGAÇÃO DE BUSCA ───────────────────────────────────────────
let _binderNavIdx=0,_binderNavTotal=0,_lastBinderQuery='';


function renderTabs(){
  const container=document.getElementById('binder-tabs');
  if(!container)return;
  const cur=currentSet;
  const hasME=myCollections.some(id=>SET_CATALOG.find(s=>s.id===id&&s.series==='ME'));
  const hasSV=myCollections.some(id=>SET_CATALOG.find(s=>s.id===id&&s.series==='SV'));
  let html=`<div class="ctab${cur==='__custom__'?' active':''}" id="fic-tab-custom"
    onclick="switchSet('__custom__',this)"
    style="${cur==='__custom__'?'border-bottom:2px solid #a855f7;color:#a855f7':''}">
    ✨ Meus <span class="ctab-n">Fichários</span></div>`;
  // Fichários personalizados fixados (22/07/2026) — aparecem como abas próprias,
  // igual as coleções normais, além de dentro de "Meus Fichários".
  // 20/08/2026: cada iteração ganhou seu próprio try/catch — antes, se UM
  // fichário fixado ou UM set desse erro (ex: dado incompleto por causa da
  // instabilidade do Supabase, ou entrada sem "label" no catálogo), a
  // exceção interrompia o forEach inteiro ANTES do `container.innerHTML=html`
  // no final rodar — resultado: a barra de abas inteira ficava travada no
  // que já estava na tela (só o set inicial), sem "Meus Fichários" nem os
  // outros sets, mesmo os que não tinham nada de errado.
  pinnedBinders.forEach(pid=>{
    try{
      const b=customBinders.find(x=>String(x.id)===pid);
      if(!b)return;
      const tabId='__cb__'+pid;
      const isActive=cur===tabId;
      const col=b.cover_color||'#a855f7';
      html+=`<div class="ctab${isActive?' active':''}" id="fic-tab-cb-${pid}"
        onclick="switchSet('${tabId}',this)"
        style="${isActive?`border-bottom:2px solid ${col};color:${col}`:''}">
        ${b.emoji||'📚'} ${esc(b.name)} <span class="ctab-n">${getBinderCards(b).length}</span></div>`;
    }catch(e){console.error('[renderTabs] falha ao montar aba do fichário fixado',pid,e);}
  });
  let lastSeries='';
  myCollections.forEach(id=>{
    try{
      const s=SET_CATALOG.find(s=>s.id===id);
      if(!s)return;
      if(hasME&&hasSV&&lastSeries&&lastSeries!==s.series){
        html+=`<div style="width:1px;background:var(--border);margin:4px 4px;flex-shrink:0"></div>`;
      }
      lastSeries=s.series;
      const isActive=cur===id;
      const lbl=id.toUpperCase().replace('SV8PT5','SV8.5').replace('SV6PT5','SV6.5')
                  .replace('SV4PT5','SV4.5').replace('SV3PT5','151');
      // NOVO 02/08/2026 (relato de usuários: queriam o nome completo da coleção
      // na aba, não só o código ME05/ME06/etc) — s.label já tinha o nome certo
      // (ex "ME05(PBL) — Escuridão Absoluta"), só nunca era usado aqui. Pega só
      // a parte depois do "—" (o nome bonito, sem repetir o código/sigla entre
      // parênteses) e mostra ao lado do código, num span separado que não herda
      // o uppercase do .ctab (nome próprio fica mais legível em minúsculas).
      const niceName=((s.label||'').split('—')[1]||'').trim();
      html+=`<div class="ctab${isActive?' active':''}" id="fic-tab-${id}"
        onclick="switchSet('${id}',this)"
        ${s.upcoming?'style="opacity:.7"':''}>
        ${s.emoji} ${lbl}${niceName?` <span class="ctab-name">${niceName}</span>`:''} <span class="ctab-n">${s.upcoming?'breve':s.cards}</span></div>`;
    }catch(e){console.error('[renderTabs] falha ao montar aba do set',id,e);}
  });
  container.innerHTML=html;
  if(typeof updateHsub==='function')updateHsub();
}

function switchSet(id,el){
  currentSet=id;
  if(!shareMode && !_routingFromHash){
    const h='fichario/'+encodeURIComponent(id);
    if(location.hash.replace(/^#/,'')!==h) history.replaceState(null,'','#'+h);
  }
  renderTabs();
  if(id==='__custom__'){renderCustomBindersHome();return;}
  if(String(id).startsWith('__cb__')){
    const binderId=id.slice(6);
    const b=customBinders.find(x=>String(x.id)===binderId);
    if(b)openCustomBinderView(b);
    return;
  }
  // CORRIGIDO 22/07/2026: faltava restaurar .bctl aqui — abrir "Meus Fichários"
  // ou um fichário personalizado (openCustomBinderView/renderCustomBindersHome)
  // escondem a barra de busca/filtros/copiar lista/imprimir/compartilhar via
  // display:none direto no elemento. Antes, só o go() (troca de página) restaurava
  // isso — trocar de aba DENTRO do fichário (ex: "Meus Fichários" → ME04) não
  // passava por lá, então a barra sumia pra sempre em qualquer coleção normal
  // até recarregar a página. Ver [[feedback_coding]].
  const bctl=document.querySelector('.bctl');if(bctl)bctl.style.display='';
  const binderCtrl=document.getElementById('fic-binder-controls');
  const setInfo=document.getElementById('fic-set-info');
  const bstats=document.getElementById('binder-stats');
  if(binderCtrl)binderCtrl.style.display='';
  if(setInfo)setInfo.style.display='';
  if(bstats)bstats.style.display='';
  if(typeof updateFicLangVisibility==='function')updateFicLangVisibility();
  renderBinder();
  const{cards:_sc}=getSetData();
  fetchLivePrices(id,_sc);
}
function getSetData(){
  const me03c=typeof CARDS_ME03!=='undefined'?CARDS_ME03:[];
  const me05c=typeof CARDS_ME05!=='undefined'?CARDS_ME05:[];
  const me06c=typeof CARDS_ME06!=='undefined'?CARDS_ME06:[];
  const me2pt5c=typeof CARDS_ME2PT5!=='undefined'?CARDS_ME2PT5:[];
  const map={
    cel30:{cards:typeof CARDS_CEL30!=='undefined'?CARDS_CEL30:[],imgFn:imgCel30,label:'CEL30 — Celebração de 30 Anos',
      // REORGANIZADO 01/10/2026 (pedido do Eduardo): antes era só Base/Resto —
      // agora separa os 6 grupos reais do set. Pikachu Especial (30 cartas
      // ilustradas, base:true mas rare='Rara Ilustrada') precisa vir ANTES do
      // filtro de "Base" genérico pra não cair lá também (mutuamente exclusivos).
      sections:[
        {lbl:'📄 Base',                 filter:c=>c.base&&c.rare!=='Rara Ilustrada'},
        {lbl:'⚡ Pikachu Especial',      filter:c=>c.base&&c.rare==='Rara Ilustrada'},
        {lbl:'✨ Secretas — 129 a 158',  filter:c=>!c.base&&/^\d+$/.test(c.n)},
        {lbl:'🕰️ Coleção Clássica',      filter:c=>c.rare==='Coleção Clássica'},
        {lbl:'🔋 Energias Básicas',      filter:c=>c.n.startsWith('MEE')},
        {lbl:'💎 Especial RGB (Mew)',    filter:c=>c.n==='R/RGB'||c.n==='G/RGB'||c.n==='B/RGB'},   // por último (pedido 01/11/2026)
      ]},
    cel30jp:{cards:typeof CARDS_CEL30JP!=='undefined'?CARDS_CEL30JP:[],imgFn:imgCel30Jp,label:'CEL30(JP) — 30th Celebration',
      sections:[{lbl:'📄 Base — 001 a 103',filter:c=>c.base},{lbl:'✨ Coleção Clássica e Energias',filter:c=>!c.base}]},
    cel30cn:{cards:typeof CARDS_CEL30CN!=='undefined'?CARDS_CEL30CN:[],label:'CEL30(CN) — 30周年庆典',
      sections:[{lbl:'📄 Base — 001 a 103',filter:c=>c.base},{lbl:'✨ Secretas e Coleção Clássica',filter:c=>!c.base}]},
    me06:{cards:me06c,imgFn:imgMe06,label:'ME06 — Reinado Delta', // lançou 06/nov/2026 (EN) — já ativo, consistente com SET_CATALOG
      sections:[{lbl:'📄 Base — 001 a 103',filter:c=>c.base},{lbl:'✨ Secretas — 104 a 141',filter:c=>!c.base}]},
    me2pt5:{cards:me2pt5c,imgFn:imgMe2pt5,label:'ME2.5(ASC) — Heróis Excelsos', // lançou 30/jan/2026
      sections:[{lbl:'📄 Base — 001 a 217',filter:c=>c.base},{lbl:'✨ Secretas — 218 a 295',filter:c=>!c.base}]},
    me05:{cards:me05c,imgFn:imgMe05,label:'ME05(PBL) — Escuridão Absoluta', // lançou 17/jul/2026 — já ativo, consistente com SET_CATALOG
      sections:[{lbl:'📄 Base — 001 a 084',filter:c=>c.base},{lbl:'✨ Secretas — 085 a 120',filter:c=>!c.base}]},
    me04:{cards:CARDS,imgFn:imgMe04,label:'ME04(CRI) — Caos Ascendente',
      sections:[{lbl:'📄 Base — 001 a 086',filter:c=>c.base},{lbl:'✨ Secretas — 087 a 122',filter:c=>!c.base}]},
    me03:{cards:me03c,imgFn:imgMe03,label:'ME03(POR) — Equilíbrio Perfeito',
      sections:[{lbl:'📄 Base — 001 a 088',filter:c=>c.base},{lbl:'✨ Secretas — 089 a 124',filter:c=>!c.base}]},
    me02:{cards:CARDS_ME02,imgFn:imgMe02,label:'ME02(PFL) — Fogo Fantasmagórico',
      sections:[{lbl:'📄 Base — 001 a 094',filter:c=>c.base},{lbl:'✨ Secretas — 095 a 130',filter:c=>!c.base}]},
    meg: {cards:CARDS_MEG,imgFn:imgMeg,label:'MEG(MEG) — Megaevolução',
      sections:[{lbl:'📄 Base — 001 a 132',filter:c=>c.base},{lbl:'✨ Secretas — 133 a 188',filter:c=>!c.base}]},
    mep: {cards:CARDS_MEP,imgFn:imgMep,label:'MEP(MEP) — Promos Mega Evolução (todas)',
      sections:[
        {lbl:'📦 Promos MEP001–036 — Staff/Torneio/Jumbo/Pokémon Center', filter:c=>c.series==='Promos MEP 001–036'},
        {lbl:'⭐ Série 1 — Kanto · Sinnoh · Alola (MEP037–045)',  filter:c=>c.series&&c.series.includes('Série 1')},
        {lbl:'⭐ Série 2 — Johto · Unova · Galar (MEP046–054)',   filter:c=>c.series&&c.series.includes('Série 2')},
        {lbl:'⭐ Série 3 — Hoenn · Kalos · Paldea (MEP055–063)',  filter:c=>c.series&&c.series.includes('Série 3')},
        {lbl:'📦 Promos MEP064–081 — Equilíbrio Perfeito/Caos Ascendente', filter:c=>c.series==='Promos MEP 064–081'},
        {lbl:'📦 Promos MEP082–110 — Ex\'s, Legendary Birds & mais', filter:c=>c.series==='Promos MEP 082–110'},
        {lbl:'🔷 Promos MEP111–120 — Reinado Delta & mais',        filter:c=>c.series==='Promos MEP 111–120'},
        {lbl:'📦 Outros',                                          filter:c=>!c.series||(!c.series.includes('Série')&&c.series!=='Promos MEP 001–036'&&c.series!=='Promos MEP 064–081'&&c.series!=='Promos MEP 082–110'&&c.series!=='Promos MEP 111–120')},
      ]},
    // ── Pokémon GO (2022) ───────────────────────────────────────────
    pgo: {cards:typeof CARDS_PGO!=='undefined'?CARDS_PGO:[], label:'PGO(PGO) — Pokémon GO',
      sections:[{lbl:'📄 Base — 001 a 078',filter:c=>c.base},{lbl:'✨ Secretas — 079 a 088',filter:c=>!c.base}]},
    // ── Escarlate e Violeta (2023-2025) ─────────────────────────────
    svp:   {cards:typeof CARDS_SVP!=='undefined'?CARDS_SVP:[],    label:'SVP(SVP) — Promos Escarlate e Violeta',
      sections:[{lbl:'🎫 Promos (todas)',filter:c=>true}]},
    sv10:  {cards:typeof CARDS_SV10!=='undefined'?CARDS_SV10:[],  label:'SV10(DRI) — Rivais Predestinados',
      sections:[{lbl:'📄 Base',filter:c=>c.base},{lbl:'✨ Especiais',filter:c=>!c.base}]},
    zsv10pt5:{cards:typeof CARDS_ZSV10PT5!=='undefined'?CARDS_ZSV10PT5:[],label:'EV10.5(BLK) — Raio Preto',
      sections:[{lbl:'📄 Base',filter:c=>c.base},{lbl:'✨ Especiais',filter:c=>!c.base}]},
    zsv10pt5cn:{cards:typeof CARDS_ZSV10PT5CN!=='undefined'?CARDS_ZSV10PT5CN:[],label:'CSV10.5C — 黑雷奔流',
      note:'coleção chinesa completa (黑雷奔流, CSV10.5C), com marcações próprias',
      sections:[{lbl:'📄 Base — 001 a 086',filter:c=>c.base},{lbl:'✨ Secretas — 087 a 174',filter:c=>!c.base}]},
    rsv10pt5cn:{cards:typeof CARDS_RSV10PT5CN!=='undefined'?CARDS_RSV10PT5CN:[],label:'CSV10.6C — 白焰迸涌',
      note:'coleção chinesa completa (白焰迸涌, CSV10.6C), com marcações próprias',
      sections:[{lbl:'📄 Base — 001 a 086',filter:c=>c.base},{lbl:'✨ Secretas — 087 a 174',filter:c=>!c.base}]},
    rsv10pt5:{cards:typeof CARDS_RSV10PT5!=='undefined'?CARDS_RSV10PT5:[],label:'EV10.5(WHT) — Fogo Branco',
      sections:[{lbl:'📄 Base',filter:c=>c.base},{lbl:'✨ Especiais',filter:c=>!c.base}]},
    sv9:   {cards:typeof CARDS_SV9!=='undefined'?CARDS_SV9:[],    label:'SV9(JTG) — Amigos de Jornada',
      sections:[{lbl:'📄 Base',filter:c=>c.base},{lbl:'✨ Especiais',filter:c=>!c.base}]},
    sv8pt5:{cards:typeof CARDS_SV8PT5!=='undefined'?CARDS_SV8PT5:[],label:'SV8.5(PRE) — Evoluções Prismáticas',
      sections:[{lbl:'📄 Base',filter:c=>c.base},{lbl:'✨ Especiais',filter:c=>!c.base}]},
    sv8:   {cards:typeof CARDS_SV8!=='undefined'?CARDS_SV8:[],    label:'SV8(SSP) — Fagulhas Impetuosas',
      sections:[{lbl:'📄 Base',filter:c=>c.base},{lbl:'✨ Especiais',filter:c=>!c.base}]},
    sv7:   {cards:typeof CARDS_SV7!=='undefined'?CARDS_SV7:[],    label:'SV7(SCR) — Coroa Estelar',
      sections:[{lbl:'📄 Base',filter:c=>c.base},{lbl:'✨ Especiais',filter:c=>!c.base}]},
    sv6pt5:{cards:typeof CARDS_SV6PT5!=='undefined'?CARDS_SV6PT5:[],label:'SV6.5(SFA) — Fábulas Nebulosas',
      sections:[{lbl:'📄 Base',filter:c=>c.base},{lbl:'✨ Especiais',filter:c=>!c.base}]},
    sv6:   {cards:typeof CARDS_SV6!=='undefined'?CARDS_SV6:[],    label:'SV6(TWM) — Máscaras do Crepúsculo',
      sections:[{lbl:'📄 Base',filter:c=>c.base},{lbl:'✨ Especiais',filter:c=>!c.base}]},
    sv5:   {cards:typeof CARDS_SV5!=='undefined'?CARDS_SV5:[],    label:'SV5(TEF) — Forças Temporais',
      sections:[{lbl:'📄 Base',filter:c=>c.base},{lbl:'✨ Especiais',filter:c=>!c.base}]},
    sv4pt5:{cards:typeof CARDS_SV4PT5!=='undefined'?CARDS_SV4PT5:[],label:'SV4.5(PAF) — Destinos de Paldea',
      sections:[{lbl:'📄 Base',filter:c=>c.base},{lbl:'✨ Especiais',filter:c=>!c.base}]},
    sv4:   {cards:typeof CARDS_SV4!=='undefined'?CARDS_SV4:[],    label:'SV4(PAR) — Fenda Paradoxal',
      sections:[{lbl:'📄 Base',filter:c=>c.base},{lbl:'✨ Especiais',filter:c=>!c.base}]},
    sv3pt5:{cards:typeof CARDS_SV3PT5!=='undefined'?CARDS_SV3PT5:[],label:'SV3.5(MEW) — 151',
      sections:[{lbl:'📄 Base (001-165)',filter:c=>c.base},{lbl:'✨ Especiais',filter:c=>!c.base}]},
    sv3:   {cards:typeof CARDS_SV3!=='undefined'?CARDS_SV3:[],    label:'SV3(OBF) — Obsidiana em Chamas',
      sections:[{lbl:'📄 Base',filter:c=>c.base},{lbl:'✨ Especiais',filter:c=>!c.base}]},
    sv2:   {cards:typeof CARDS_SV2!=='undefined'?CARDS_SV2:[],    label:'SV2(PAL) — Evoluções em Paldea',
      sections:[{lbl:'📄 Base',filter:c=>c.base},{lbl:'✨ Especiais',filter:c=>!c.base}]},
    sv1:   {cards:typeof CARDS_SV1!=='undefined'?CARDS_SV1:[],    label:'SV1(SVI) — Escarlate e Violeta',
      sections:[{lbl:'📄 Base',filter:c=>c.base},{lbl:'✨ Especiais',filter:c=>!c.base}]},
  };
  if(!map[currentSet]){
    const ls=(window.LEGACY_SETS||[]).find(x=>x.id===currentSet);
    if(ls)return{cards:ls.data,label:ls.label,
      sections:[{lbl:'📄 Base',filter:c=>c.base},{lbl:'✨ Especiais / Secretas',filter:c=>!c.base}]};
  }
  return map[currentSet]||map.me04;
}

// renderBinder() foi movida pra fichario_patch.js (carrega depois e sobrescreve
// a global — a versão antiga que ficava aqui nunca era executada). Removida em
// 15/jul/2026 na conferência geral pra não confundir manutenção futura.
// Ver ANALISE_GERAL_15jul2026.md item 1.4.

// ── EXPORTAR LISTA EM TEXTO (para colar na Liga Pokémon / MYP Cards) ──
const MYDECK_SITE_URL='https://mydecktcg.com.br';
const TYPE_ICON={Grama:'🌿',Fogo:'🔥',Aquático:'💧',Raio:'⚡',Psíquico:'🔮',Lutador:'🥊',Escuridão:'⚫',Metal:'⚙️',Dragão:'🐉',Incolor:'⬜',Treinador:'🎴'};

function exportBinderText(){
  const{cards,label}=getSetData();
  const pfx=currentSet;
  const q=document.getElementById('bsrch').value.toLowerCase();
  const oc=document.getElementById('fc').checked,om=document.getElementById('fm').checked,oi=document.getElementById('fi2').checked;

  function visible(c){
    const term=(c.name+c.n+(c.type||'')).toLowerCase();
    if(q&&!term.includes(q))return false;
    const slots=getSlots(c,pfx);
    const anyCol=slots.some(s=>collected.has(slotKey(pfx+':',c.n,s.ver)));
    const allCol=slots.every(s=>collected.has(slotKey(pfx+':',c.n,s.ver)));
    // Mesma correção do cardVisible: "Só faltantes" tem que mostrar cartas que
    // ainda faltam alguma versão (foil/reverse holo), não só as que não têm
    // nenhuma versão. Ver [[feedback_coding]].
    if(oc&&!anyCol)return false;if(om&&allCol)return false;if(oi&&!c.important)return false;
    return true;
  }

  const filterLbl=oc?'✅ Só coletadas':om?'🔍 Só faltantes':'📚 Todas';
  const visibleCards=cards.filter(visible);
  let slotsTotal=0,slotsCol=0,cardsComplete=0;
  // Valor consolidado — pedido do Eduardo: em "Só coletadas" mostra o total já
  // gasto (preço × qtd de cada versão marcada); em "Cartas faltantes" mostra o
  // total que falta pra fechar (preço × 1 de cada versão que ainda não tem,
  // já que "fechar" só precisa de 1 cópia por slot, não da qtd que a pessoa quer).
  let valorColetado=0,valorFaltante=0;
  const rows=visibleCards.map(c=>{
    const slots=getSlots(c,pfx);
    const dp=lprice(pfx,c.n,c.price);
    const priceStr=dp?` — 💰 R$${fmtR(dp)}`:'';
    const icon=TYPE_ICON[c.type||'']||'🃏';

    // Detalha o status de CADA versão da carta (Normal/Foil/Reverse Holo/Especial)
    // em vez de marcar a carta inteira como ✅ só por ter uma versão qualquer.
    // Isso é o que fazia o master set "fechar" no texto exportado mesmo faltando
    // foils/reverse holos. Ver [[feedback_coding]].
    const slotParts=slots.map(s=>{
      const key=slotKey(pfx+':',c.n,s.ver);
      const has=collected.has(key);
      slotsTotal++;if(has)slotsCol++;
      const sp=s.price!=null?s.price:dp;
      if(has){
        const qty=(typeof collectedQty!=='undefined'&&collectedQty.get(key)?.qty)||1;
        if(sp)valorColetado+=sp*qty;
        // "quantidade de cada uma que listei": só faz sentido mostrar ×N em
        // "Só coletadas" — nas outras visões (Todas/Faltantes) fica ruído.
        return oc&&qty>1?`${VER_SHORT[s.ver]}✅×${qty}`:`${VER_SHORT[s.ver]}✅`;
      }
      if(sp)valorFaltante+=sp;
      return`${VER_SHORT[s.ver]}❌`;
    }).join(' ');
    const allCol=slots.every(s=>collected.has(slotKey(pfx+':',c.n,s.ver)));
    const anyCol=slots.some(s=>collected.has(slotKey(pfx+':',c.n,s.ver)));
    if(allCol)cardsComplete++;
    const statusIcon=allCol?'✅':anyCol?'🟡':'❌';
    return`${statusIcon} ${icon} *${c.n}* ${c.name}${c.rare?` _(${c.rare})_`:''} [${slotParts}]${priceStr}`;
  });

  const dateStr=new Date().toLocaleDateString('pt-BR');
  const pctSlots=slotsTotal>0?(slotsCol/slotsTotal*100).toFixed(0):0;
  const header=`🎴✨ *${label}* ✨🎴\n${filterLbl}${q?` · busca: "${q}"`:''}\n📅 ${dateStr}\n━━━━━━━━━━━━━━━━━━`;
  let valorLine='';
  if(oc)valorLine=`\n💰 *Valor total da coleção (o que já tenho):* R$${fmtR(valorColetado)}`;
  else if(om)valorLine=`\n💸 *Valor pra fechar a coleção:* R$${fmtR(valorFaltante)}`;
  const footer=`━━━━━━━━━━━━━━━━━━\n📦 Cartas completas: *${cardsComplete}/${rows.length}*\n🎯 Versões (master set): *${slotsCol}/${slotsTotal}* (${pctSlots}%)${valorLine}\n\n🔥 Confira minha coleção completa e todas as novidades no *MyDeck*! 👉 ${MYDECK_SITE_URL} 🎉🃏`;
  const text=`${header}\n${rows.join('\n')}\n${footer}`;

  // Tentar copiar direto pra área de transferência
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(()=>setStatus('Lista copiada! Cole no WhatsApp.','ok')).catch(()=>{});
  }
  showTextExportModal(text,`${label} — ${rows.length} carta${rows.length!==1?'s':''}`);
}

// Mesma lógica de exportBinderText(), adaptada pra fichário personalizado:
// cartas vêm de vários sets (c._setId por carta) em vez de um currentSet só,
// e os filtros são os do próprio painel (#cb-view-q/oc/om) — ver [[project_pokemon_tcg]].
function exportCustomBinderText(binder){
  if(typeof binder==='string')binder=JSON.parse(binder);
  const cards=getBinderCards(binder);
  const q=(document.getElementById('cb-view-q')?.value||'').toLowerCase();
  const oc=document.getElementById('cb-view-oc')?.checked||false;
  const om=document.getElementById('cb-view-om')?.checked||false;

  function visible(c){
    if(q&&!(c.name+c.n+(c.type||'')).toLowerCase().includes(q))return false;
    const slots=getSlots(c,c._setId);
    const anyCol=slots.some(s=>collected.has(slotKey(c._setId+':',c.n,s.ver)));
    const allCol=slots.every(s=>collected.has(slotKey(c._setId+':',c.n,s.ver)));
    if(oc&&!anyCol)return false;if(om&&allCol)return false;
    return true;
  }

  const filterLbl=oc?'✅ Só coletadas':om?'🔍 Só faltantes':'📚 Todas';
  const visibleCards=cards.filter(visible);
  let slotsTotal=0,slotsCol=0,cardsComplete=0,valorColetado=0,valorFaltante=0;
  const rows=visibleCards.map(c=>{
    const pfx=c._setId;
    const slots=getSlots(c,pfx);
    const dp=lprice(pfx,c.n,c.price);
    const priceStr=dp?` — 💰 R$${fmtR(dp)}`:'';
    const icon=TYPE_ICON[c.type||'']||'🃏';
    const slotParts=slots.map(s=>{
      const key=slotKey(pfx+':',c.n,s.ver);
      const has=collected.has(key);
      slotsTotal++;if(has)slotsCol++;
      const sp=s.price!=null?s.price:dp;
      if(has){
        const qty=(typeof collectedQty!=='undefined'&&collectedQty.get(key)?.qty)||1;
        if(sp)valorColetado+=sp*qty;
        return oc&&qty>1?`${VER_SHORT[s.ver]}✅×${qty}`:`${VER_SHORT[s.ver]}✅`;
      }
      if(sp)valorFaltante+=sp;
      return`${VER_SHORT[s.ver]}❌`;
    }).join(' ');
    const allCol=slots.every(s=>collected.has(slotKey(pfx+':',c.n,s.ver)));
    const anyCol=slots.some(s=>collected.has(slotKey(pfx+':',c.n,s.ver)));
    if(allCol)cardsComplete++;
    const statusIcon=allCol?'✅':anyCol?'🟡':'❌';
    return`${statusIcon} ${icon} *${(SET_CATALOG.find(s=>s.id===pfx)?.label||pfx.toUpperCase())} ${c.n}* ${c.name}${c.rare?` _(${c.rare})_`:''} [${slotParts}]${priceStr}`;
  });

  const dateStr=new Date().toLocaleDateString('pt-BR');
  const pctSlots=slotsTotal>0?(slotsCol/slotsTotal*100).toFixed(0):0;
  const header=`🎴✨ *${binder.emoji||'📚'} ${binder.name}* ✨🎴\n${filterLbl}${q?` · busca: "${q}"`:''}\n📅 ${dateStr}\n━━━━━━━━━━━━━━━━━━`;
  let valorLine='';
  if(oc)valorLine=`\n💰 *Valor total da coleção (o que já tenho):* R$${fmtR(valorColetado)}`;
  else if(om)valorLine=`\n💸 *Valor pra fechar a coleção:* R$${fmtR(valorFaltante)}`;
  const footer=`━━━━━━━━━━━━━━━━━━\n📦 Cartas completas: *${cardsComplete}/${rows.length}*\n🎯 Versões: *${slotsCol}/${slotsTotal}* (${pctSlots}%)${valorLine}\n\n🔥 Confira minha coleção completa e todas as novidades no *MyDeck*! 👉 ${MYDECK_SITE_URL} 🎉🃏`;
  const text=`${header}\n${rows.join('\n')}\n${footer}`;

  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(()=>setStatus('Lista copiada! Cole no WhatsApp.','ok')).catch(()=>{});
  }
  showTextExportModal(text,`${binder.name} — ${rows.length} carta${rows.length!==1?'s':''}`);
}

function showTextExportModal(text,title){
  let ov=document.getElementById('text-export-overlay');
  if(ov)ov.remove();
  ov=document.createElement('div');
  ov.id='text-export-overlay';
  ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px';
  ov.innerHTML=`
    <div style="background:var(--surface,#1e1e1e);border:1px solid var(--border,#2e2e2e);border-radius:10px;max-width:640px;width:100%;max-height:80vh;display:flex;flex-direction:column;padding:16px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
        <div style="font-family:'Bebas Neue',sans-serif;font-size:18px;letter-spacing:1px">${esc(title)}</div>
        <button onclick="document.getElementById('text-export-overlay').remove()" style="background:none;border:none;color:var(--muted,#888);font-size:20px;cursor:pointer">✕</button>
      </div>
      <div style="font-size:11px;color:var(--muted,#888);margin-bottom:8px;font-family:'Space Mono',monospace">
        Lista copiada para a área de transferência (se o navegador permitiu). Se não copiou, selecione tudo abaixo (Ctrl+A) e copie manualmente.
      </div>
      <textarea readonly style="flex:1;min-height:280px;width:100%;background:var(--surface2,#262626);color:var(--text,#eee);border:1px solid var(--border,#2e2e2e);border-radius:6px;padding:10px;font-family:'Space Mono',monospace;font-size:11px;resize:vertical" onclick="this.select()">${esc(text)}</textarea>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px">
        <button class="btn-add" onclick="navigator.clipboard.writeText(document.querySelector('#text-export-overlay textarea').value).then(()=>setStatus('Lista copiada!','ok'))">📋 Copiar de novo</button>
      </div>
    </div>`;
  document.body.appendChild(ov);
}

// ── MODAL FICHÁRIO — marcar versão + origem da compra ────────────
function openBinderModal(card, setId){
  if(typeof card==='string') card=JSON.parse(card);
  _modalCard=card;_modalSet=setId;
  const slots=getSlots(card,setId);
  const pfx=setId+':';
  const imgSrc=getBinderImg(card,setId);

  // Opções de versão
  const verHTML=slots.map(s=>{
    const key=slotKey(pfx,card.n,s.ver);
    const isCol=collected.has(key);
    const col=VER_COLOR[s.ver];
    return`<div class="ver-card${isCol?' active':''}" id="vcard-${s.ver}"
      onclick="toggleVerCard('${key}','${s.ver}')"
      style="${isCol?`border-color:${col};background:${col}18`:''}">
      <div class="ver-card-dot" style="background:${isCol?col:'transparent'};border-color:${col}"></div>
      <div class="ver-card-label" style="color:${isCol?col:'var(--text)'}">${VER_LABEL[s.ver]}</div>
      <div class="ver-card-price">${(()=>{const dp=lprice(setId,card.n,s.price);return dp?'R$'+fmtR(dp):''})()}</div>
      ${isCol?`<div style="color:var(--teal);font-size:10px;margin-top:4px">✓ Coletada</div>`:''}
    </div>`;
  }).join('');

  // Lista de compras (mais recente primeiro)
  const purchaseOpts=purchases.map(p=>`<option value="${p.id}">${new Date(p.date+'T12:00:00').toLocaleDateString('pt-BR',{day:'2-digit',month:'short'})} — ${esc(p.product.substring(0,45))}</option>`).join('');

  document.getElementById('mbinder-content').innerHTML=`
    ${imgSrc?`<img class="mbinder-img" src="${imgSrc}" alt="${card.name}" onerror="this.style.display='none'">`:
      `<div style="height:160px;background:var(--surface2);display:flex;align-items:center;justify-content:center;font-size:36px;border-radius:8px 8px 0 0">🃏</div>`}
    <div class="mbinder-body">
      <div class="mbinder-title">${card.name}</div>
      <div class="mbinder-sub">#${card.n} · ${card.type||''} · ${card.rare||''} ${(()=>{const dp=lprice(setId,card.n,card.price);return dp?'· R$'+fmtR(dp):''})()}</div>
      <div style="font-family:'Space Mono',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:10px">MARCAR VERSÕES COLETADAS</div>
      <div class="ver-select-grid" id="ver-grid-${card.n}">${verHTML}</div>
      <div style="font-family:'Space Mono',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:8px;margin-top:14px">REGISTRAR CARTA TIRADA NESTA COMPRA</div>
      <select class="origin-select" id="origin-purchase">
        <option value="">— Não registrar como tirada —</option>
        ${purchaseOpts}
      </select>
      <div id="origin-ver-wrap" style="display:none;margin-top:8px">
        <div style="font-family:'Space Mono',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:8px">VERSÃO TIRADA</div>
        <div style="display:flex;gap:8px;">
          ${slots.map(s=>`<div class="ver-card" id="pulled-ver-${s.ver}" onclick="selectPulledVer('${s.ver}')"
            style="flex:1;padding:8px">
            <div class="ver-card-dot" style="background:transparent;border-color:${VER_COLOR[s.ver]}"></div>
            <div class="ver-card-label">${VER_LABEL[s.ver]}</div>
          </div>`).join('')}
        </div>
      </div>
      <div class="mact">
        <button class="btn-cx" onclick="closeModal('mbinder')">Cancelar</button>
        <button class="btn-add" onclick='saveBinderModal(${safeJSON(card)},"${setId}")'>✓ Salvar</button>
      </div>
    </div>`;

  // Mostrar seleção de versão quando escolher uma compra
  document.getElementById('origin-purchase').onchange=function(){
    document.getElementById('origin-ver-wrap').style.display=this.value?'block':'none';
  };
  openModal('mbinder');
}

let _selectedPulledVer=null;
function selectPulledVer(ver){
  _selectedPulledVer=ver;
  document.querySelectorAll('[id^="pulled-ver-"]').forEach(el=>{
    const v=el.id.replace('pulled-ver-','');
    const col=VER_COLOR[v];
    el.style.borderColor=v===ver?col:'var(--border)';
    el.style.background=v===ver?col+'22':'';
    el.querySelector('.ver-card-dot').style.background=v===ver?col:'transparent';
  });
}

async function toggleVerCard(key,ver){
  if(!uid()) return;
  const isCol=collected.has(key);
  let error=null;
  let networkFailure=false;
  if(isCol)collected.delete(key);else collected.add(key);
  try{
    const res=isCol
      ?await sbClient.from('collection').delete().eq('slot_key',key).eq('user_id',uid())
      :await sbClient.from('collection').upsert({slot_key:key,user_id:uid()},{onConflict:'user_id,slot_key'});
    error=res.error;
    if(mdIsNetworkError(res))throw res.error;
  }catch(e){
    // queda de conexão — mesma lógica de outbox do toggleSlot(), ver bloco
    // OUTBOX acima de loadAll()
    console.warn('Sem conexão ao salvar coleção — guardando pra sincronizar depois:',e);
    networkFailure=true;
  }
  if(networkFailure){
    mdOutboxSet(key,isCol?'remove':'add');
    setStatus('Salvando quando a conexão voltar...','warning');
  }else if(error){
    if(isCol)collected.add(key);else collected.delete(key);
    console.error('Erro ao salvar coleção:',error);
    setStatus('Erro ao salvar — tente novamente','error');
    alert('Não foi possível salvar essa carta no fichário. Verifique sua conexão e tente de novo.');
    return;
  }else{
    mdOutboxClear(key);
  }
  // Atualizar visual do card clicado
  const card=document.getElementById(`vcard-${ver}`);
  if(card){
    const col=VER_COLOR[ver];const nowCol=collected.has(key);
    card.style.borderColor=nowCol?col:'var(--border)';
    card.style.background=nowCol?col+'18':'';
    card.querySelector('.ver-card-dot').style.background=nowCol?col:'transparent';
    const lbl=card.querySelector('.ver-card-label');if(lbl)lbl.style.color=nowCol?col:'var(--text)';
    let status=card.querySelector('.ver-status');
    if(nowCol&&!status){const s=document.createElement('div');s.className='ver-status';s.style.cssText='color:var(--teal);font-size:10px;margin-top:4px';s.textContent='✓ Coletada';card.appendChild(s);}
    if(!nowCol&&status)status.remove();
  }
  updateDashProgress();
}

async function saveBinderModal(card,setId){
  // Verificar se quer registrar como tirada
  const purchaseId=document.getElementById('origin-purchase').value;
  if(purchaseId&&_selectedPulledVer){
    const purchase=purchases.find(p=>String(p.id)===String(purchaseId));
    const ver=_selectedPulledVer;
    const slots=getSlots(card,setId);
    const slot=slots.find(s=>s.ver===ver)||slots[0];
    const rMap={SP:'Ilustração Rara (IR)',F:'Rara (Holo)',RH:'Incomum (RH)',N:'Regular'};
    const icons={Grama:'🌿',Fogo:'🔥',Aquático:'💧',Raio:'⚡',Psíquico:'🔮',Lutador:'🥊',Escuridão:'⚫',Metal:'⚙️',Dragão:'🐉',Incolor:'⬜'};
    const row={
      name:card.name,
      num:`${card.n}/${String(setId==='me04'?86:setId==='me02'?94:setId==='meg'?132:card.n).padStart(3,'0')} — ${VER_LABEL[ver]}`,
      rar:card.rare||rMap[ver]||'Regular',
      src:purchase?purchase.product.substring(0,60):'Fichário',
      lote:`${purchase?new Date(purchase.date+'T12:00:00').toLocaleDateString('pt-BR',{day:'2-digit',month:'short'}):''} — ${setId.toUpperCase()}`,
      icon:icons[card.type||'']||'🃏',
      ic:'fp',
      bc:ver==='SP'?'bi':ver==='F'?'br':'bx',
      price:slot.price||card.price||null,
      psrc:'Fichário — preço estimado',
      purchase_id:purchase?purchase.id:null
    };
    if(!uid()) return;
    const {data:res}=await sbClient.from('pulled_cards').insert({...row,user_id:uid()}).select();
    if(Array.isArray(res))pulledCards.push(...res);
    renderCartas();renderDash();
  }
  closeModal('mbinder');
  _selectedPulledVer=null;
  renderBinder();
}

// ── ABERTURA DE BOOSTERS ─────────────────────────────────────────
let _boosterCards={}; // {cardN_setId: true}

function loadBoosterSlots(){
  const sel=document.getElementById('open-purchase');
  const pid=sel.value;
  const purchase=purchases.find(p=>String(p.id)===String(pid));
  if(!purchase){document.getElementById('open-slots').innerHTML='';return;}

  // Detectar qual set pela compra
  const prod=purchase.product.toLowerCase();
  let setId='me04',setCards=CARDS,setLabel='ME04(CRI) — Caos Ascendente';
  if(prod.includes('me02')||prod.includes('fogo')||prod.includes('phantasmal')){setId='me02';setCards=CARDS_ME02;setLabel='ME02';}
  else if((prod.includes('meg')||prod.includes('me01'))&&!prod.includes('me04')){setId='meg';setCards=CARDS_MEG;setLabel='MEG';}
  else if(prod.includes('parceiros')||prod.includes('partner')||prod.includes('mep')){setId='mep';setCards=CARDS_MEP;setLabel='MEP';}

  _boosterCards={};
  const boosters=purchase.boost||3;

  // Renderizar slots de boosters com lista de cartas
  let html=`<div style="font-family:'Space Mono',monospace;font-size:10px;color:var(--muted);letter-spacing:1px;margin-bottom:12px">${setLabel} · ${boosters} booster${boosters!==1?'s':''}</div>`;

  for(let b=1;b<=boosters;b++){
    html+=`<div class="booster-slot">
      <div class="booster-slot-title">📦 Booster ${b}</div>
      <div id="booster-search-${b}" style="margin-bottom:8px">
        <input placeholder="Buscar carta para adicionar..." class="bsrch" style="max-width:100%"
          oninput="filterBoosterCards(this.value,${b},'${setId}')">
      </div>
      <div id="booster-cards-${b}" style="max-height:200px;overflow-y:auto"></div>
      <div id="booster-selected-${b}" style="margin-top:8px"></div>
    </div>`;
  }
  document.getElementById('open-slots').innerHTML=html;
  // Inicializar cada booster vazio
  for(let b=1;b<=boosters;b++) filterBoosterCards('',b,setId);
}

function filterBoosterCards(q,boosterN,setId){
  const setCards={me04:CARDS,me02:CARDS_ME02,meg:CARDS_MEG,mep:CARDS_MEP}[setId]||CARDS;
  const term=q.toLowerCase();
  const filtered=q.length>1?setCards.filter(c=>(c.name+c.n).toLowerCase().includes(term)).slice(0,8):[];
  const container=document.getElementById(`booster-cards-${boosterN}`);
  if(!container)return;
  if(!filtered.length){container.innerHTML=q.length>1?'<div style="color:var(--muted);font-size:11px;padding:6px">Nenhuma carta encontrada</div>':'';return;}
  container.innerHTML=filtered.map(c=>{
    const imgSrc=imgThumb(getBinderImg(c,setId));
    return`<div class="card-pick">
      ${imgSrc?`<img class="card-pick-img" src="${imgSrc}" loading="lazy" decoding="async" alt="${c.name}" onerror="this.style.display='none'">`:
        `<div style="width:36px;height:50px;background:var(--surface2);border-radius:4px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:16px">${c.color?'🃏':'🃏'}</div>`}
      <div class="card-pick-info"><div class="card-pick-name">${c.name}</div><div class="card-pick-num">#${c.n} · ${c.rare||''}</div></div>
      <div class="card-pick-check" onclick='addToBooster(${safeJSON(c)},"${setId}",${boosterN})' title="Adicionar">＋</div>
    </div>`;
  }).join('');
}

let _boosterSelected={}; // {boosterN: [{card, setId, ver}]}

function addToBooster(card,setId,boosterN){
  if(!_boosterSelected[boosterN])_boosterSelected[boosterN]=[];
  // Verificar duplicata
  if(_boosterSelected[boosterN].find(x=>x.card.n===card.n&&x.setId===setId))return;
  const slots=getSlots(card,setId);
  const defaultVer=slots[slots.length-1].ver; // última versão como padrão
  _boosterSelected[boosterN].push({card,setId,ver:defaultVer});
  renderBoosterSelected(boosterN,setId);
}

function removeFromBooster(boosterN,cardN){
  if(!_boosterSelected[boosterN])return;
  _boosterSelected[boosterN]=_boosterSelected[boosterN].filter(x=>x.card.n!==cardN);
  renderBoosterSelected(boosterN,_boosterSelected[boosterN]?.[0]?.setId||currentSet);
}

function changeBoosterVer(boosterN,cardN,ver){
  const item=(_boosterSelected[boosterN]||[]).find(x=>x.card.n===cardN);
  if(item)item.ver=ver;
}

function renderBoosterSelected(boosterN,setId){
  const items=_boosterSelected[boosterN]||[];
  const container=document.getElementById(`booster-selected-${boosterN}`);
  if(!container)return;
  if(!items.length){container.innerHTML='';return;}
  container.innerHTML=`<div style="font-family:'Space Mono',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:6px">CARTAS ADICIONADAS</div>`+
    items.map(({card,setId:sid,ver})=>{
      const slots=getSlots(card,sid);
      const verOpts=slots.map(s=>`<option value="${s.ver}"${s.ver===ver?' selected':''}>${VER_LABEL[s.ver]}</option>`).join('');
      return`<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid rgba(30,36,54,.5)">
        <div style="width:8px;height:8px;border-radius:2px;background:${VER_COLOR[ver]};flex-shrink:0"></div>
        <div style="flex:1;font-size:12px;font-weight:600">${card.name} <span style="color:var(--muted);font-size:10px">#${card.n}</span></div>
        <select style="background:var(--surface2);border:1px solid var(--border);color:var(--text);border-radius:4px;padding:3px 6px;font-size:10px"
          onchange="changeBoosterVer(${boosterN},'${card.n}',this.value)">${verOpts}</select>
        <div onclick="removeFromBooster(${boosterN},'${card.n}')" style="cursor:pointer;color:var(--muted);font-size:16px;line-height:1" title="Remover">×</div>
      </div>`;
    }).join('');
}

async function saveBoosterOpening(){
  const sel=document.getElementById('open-purchase');
  const pid=sel.value;
  const purchase=purchases.find(p=>String(p.id)===String(pid));
  if(!purchase){toast('Selecione uma compra.','error');return;}

  const allItems=Object.values(_boosterSelected).flat();
  if(!allItems.length){toast('Adicione pelo menos uma carta.','error');return;}

  const d=new Date(purchase.date+'T12:00:00').toLocaleDateString('pt-BR',{day:'2-digit',month:'short'});
  const icons={Grama:'🌿',Fogo:'🔥',Aquático:'💧',Raio:'⚡',Psíquico:'🔮',Lutador:'🥊',Escuridão:'⚫',Metal:'⚙️',Dragão:'🐉',Incolor:'⬜'};

  const rows=allItems.map(({card,setId,ver})=>{
    const slots=getSlots(card,setId);
    const slot=slots.find(s=>s.ver===ver)||slots[0];
    const verBc={SP:'bi',F:'br',RH:'bx',N:'bx'};
    return{
      name:card.name,
      num:`${card.n} — ${VER_LABEL[ver]}`,
      rar:card.rare||'Regular',
      src:purchase.product.substring(0,60),
      lote:`${d} — ${setId.toUpperCase()} (Abertura)`,
      icon:icons[card.type||'']||'🃏',ic:'fp',
      bc:verBc[ver]||'bx',
      price:slot.price||card.price||null,
      psrc:'Abertura registrada',
      purchase_id:purchase.id
    };
  });

  // Salvar cartas tiradas
  if(uid()){
    const erros=[];
    for(const row of rows){
      const{data:res,error}=await sbClient.from('pulled_cards').insert({...row,user_id:uid()}).select();
      if(error){erros.push(row.name+': '+error.message);console.error('[pulled_cards insert]',error,row);}
      else if(Array.isArray(res))pulledCards.push(...res);
      else{
        // insert OK mas sem select retornado — adiciona versão local para UI
        pulledCards.push({...row,user_id:uid(),id:Date.now()+'_'+row.num});
      }
    }
    if(erros.length){alert('⚠️ Erro ao salvar:\n'+erros.join('\n'));return;}
    // Marcar slots como coletados
    for(const{card,setId,ver}of allItems){
      const key=slotKey(setId+':',card.n,ver);
      if(!collected.has(key)){
        collected.add(key);
        await sbClient.from('collection').upsert({slot_key:key,user_id:uid()},{onConflict:'user_id,slot_key'});
      }
    }
  }else{
    alert('⚠️ Faça login para salvar cartas tiradas.');return;
  }

  _boosterSelected={};
  closeModal('mopen');
  renderAll();
  toast(`✓ ${allItems.length} carta${allItems.length!==1?'s':''} registrada${allItems.length!==1?'s':''}! Fichário atualizado.`);
}

// ── MODAIS BASE ──────────────────────────────────────────────────
function openModal(id){
  document.getElementById(id).classList.add('open');
  if(id==='mp'){
    // Abrir sempre em modo "nova compra" — editPurchase() sobrescreve depois se for edição
    _editPurchaseId=null;
    const t=document.querySelector('#mp h3');if(t)t.textContent='Nova Compra';
    document.getElementById('m-data').value=new Date().toISOString().split('T')[0];
    ['m-prod','m-preco'].forEach(i=>{const e=document.getElementById(i);if(e)e.value='';});
    if(typeof mdPurchaseFormReset==='function')mdPurchaseFormReset();
  }
  if(id==='mopen'){
    _boosterSelected={};
    // Preencher lista de compras (mais recente primeiro, já está order=date.desc)
    const sel=document.getElementById('open-purchase');
    sel.innerHTML='<option value="">— Selecione a compra —</option>'+
      purchases.filter(p=>!p.acessorio).map(p=>{
        const d=new Date(p.date+'T12:00:00').toLocaleDateString('pt-BR',{day:'2-digit',month:'short',year:'numeric'});
        return`<option value="${p.id}">${d} — ${esc(p.product.substring(0,50))}</option>`;
      }).join('');
    document.getElementById('open-slots').innerHTML='';
  }
}
function closeModal(id){document.getElementById(id).classList.remove('open');}

// ── MODAIS COMPRA / CARTA ────────────────────────────────────────
const rIC={'Dupla Rara (RR)':'🔥','Ilustração Rara (IR)':'⭐','Ilustracao Rara (IR)':'⭐',
  'Ilustração Rara (SAR)':'⭐','Ilustracao Rara (SAR)':'⭐','Rara Ultra (UR)':'💎',
  'Rara (Holo)':'🌟','Incomum (RH)':'🟢','Comum (RH)':'🟢','Promocional':'🎁'};
const rBC={'Dupla Rara (RR)':'br','Ilustração Rara (IR)':'bi','Ilustracao Rara (IR)':'bi',
  'Ilustração Rara (SAR)':'bi','Ilustracao Rara (SAR)':'bi','Rara Ultra (UR)':'bi','Promocional':'bp'};

// Compra em edição (null = criando nova). Setado por editPurchase().
let _editPurchaseId=null;

let _savingPurchase=false;
async function addPurchase(){
  if(!uid()) return;
  if(_savingPurchase) return; // 17/10/2026: clique duplo em "Salvar" criava a compra duas vezes
  _savingPurchase=true;
  const _btn=document.querySelector('#mp .btn-add');if(_btn)_btn.disabled=true;
  try{await _addPurchaseInner();}finally{_savingPurchase=false;if(_btn)_btn.disabled=false;}
}
async function _addPurchaseInner(){
  const prod=document.getElementById('m-prod').value.trim();
  // 22/12/2026: tipo de compra (selado, carta, sleeve, moeda, deck, acessório, outro) e item do site vêm de purchase_form.js
  const fx=typeof mdPurchaseFormData==='function'?mdPurchaseFormData():null;
  const tipo=fx?fx.tipo:document.getElementById('m-tipo').value;
  const date=document.getElementById('m-data').value;
  const price=parseFloat(document.getElementById('m-preco').value);
  const boost=fx?fx.boost:(parseInt(document.getElementById('m-boost').value)||0);
  const acess=fx?fx.acessorio:document.getElementById('m-acess').checked;
  // Validação — nada de gravar lixo no banco (auditoria 03/08/2026)
  if(!prod){toast('Informe o nome do produto.','error');return;}
  if(!date){toast('Informe a data da compra.','error');return;}
  if(isNaN(price)||price<=0){toast('Preço inválido — informe um valor maior que zero.','error');return;}
  if(price>100000){toast('Preço muito alto — confira o valor digitado.','error');return;}
  if(boost<0||boost>2000){toast('Nº de boosters inválido.','error');return;}
  if(prod.length>200){toast('Nome muito longo (até 200 letras).','error');return;}
  const row={date,product:prod,tipo,boost,cards:boost*6,price,acessorio:acess};
  if(fx){row.categoria=fx.categoria;row.item_ref=fx.item_ref;row.qty=fx.qty;}
  if(_editPurchaseId!==null){
    const{data:res,error}=await sbClient.from('purchases').update(row).eq('id',_editPurchaseId).select();
    if(error||!Array.isArray(res)||!res.length){toast('Erro ao atualizar a compra. Tente de novo.','error');console.error('updatePurchase',error);return;}
    const i=purchases.findIndex(p=>String(p.id)===String(_editPurchaseId));
    if(i>=0)purchases[i]=res[0];
    _editPurchaseId=null;
    toast('Compra atualizada!');
  }else{
    const{data:res,error}=await sbClient.from('purchases').insert({...row,user_id:uid()}).select();
    if(error||!Array.isArray(res)){toast('Erro ao salvar a compra. Tente de novo.','error');console.error('addPurchase',error);return;}
    purchases.unshift(...res);
    toast('Compra registrada!');
  }
  closeModal('mp');renderGastos();renderDash();
}

function editPurchase(id){
  const p=purchases.find(x=>String(x.id)===String(id));
  if(!p){toast('Compra não encontrada.','error');return;}
  openModal('mp');
  _editPurchaseId=p.id;
  document.getElementById('m-prod').value=p.product||'';
  document.getElementById('m-tipo').value=p.tipo||'Outro';
  document.getElementById('m-data').value=p.date||'';
  document.getElementById('m-preco').value=p.price;
  document.getElementById('m-boost').value=p.boost||0;
  document.getElementById('m-acess').checked=!!p.acessorio;
  if(typeof mdPurchaseFormFill==='function')mdPurchaseFormFill(p);
  const t=document.querySelector('#mp h3');if(t)t.textContent='Editar Compra';
}

async function removePurchase(id){
  const p=purchases.find(x=>String(x.id)===String(id));
  if(!p)return;
  if(!confirm(`Remover a compra "${p.product}" (R$${fmtR(p.price)})?\nAs cartas tiradas vinculadas NÃO serão apagadas.`))return;
  const{error}=await sbClient.from('purchases').delete().eq('id',p.id);
  if(error){toast('Erro ao remover a compra.','error');console.error('removePurchase',error);return;}
  purchases=purchases.filter(x=>String(x.id)!==String(p.id));
  toast('Compra removida.');
  renderGastos();renderDash();
}
async function addCard(){
  if(!uid()) return;
  const nome=document.getElementById('c-nome').value.trim();
  const num=document.getElementById('c-num').value.trim();
  const rar=document.getElementById('c-rar').value;
  const src=document.getElementById('c-src').value.trim();
  const lote=document.getElementById('c-lote').value.trim();
  const price=parseFloat(document.getElementById('c-val').value)||0;
  if(!nome)return;
  const{data:res}=await sbClient.from('pulled_cards').insert({name:nome,num,rar,src,lote,icon:rIC[rar]||'🃏',ic:'fp',bc:rBC[rar]||'bx',price,psrc:'Manual',user_id:uid()}).select();
  if(Array.isArray(res))pulledCards.push(...res);
  closeModal('mc');renderCartas();renderDash();
}

// ════════════════════════════════════════════════════════════════
// FICHÁRIOS PERSONALIZADOS
// ════════════════════════════════════════════════════════════════

let customBinders=[];
let _cbDraft={};
let _cbManualSelected=new Set();
let _currentCustomBinderId=null;

// ── Presets temáticos ─────────────────────────────────────────────
const BINDER_PRESETS=[
  {key:'sv151_pokedex',   name:'Pokédex 151',         emoji:'💯',desc:'001–151 da Coleção 151, em ordem exata de Pokédex (só Pokémon)',
    // CORRIGIDO 22/07/2026: c.base sozinho pega 165 cartas (001-165), mas 152-165
    // são treinador (Antique Dome Fossil, Big Air Balloon, Energy Sticker, Erika's
    // Invitation etc.) — conferido carta por carta em cards_sv3pt5.js. Como as
    // cartas SV usam type:'Incolor' tanto pra Pokémon Normal quanto pra treinador
    // (não tem campo de supertipo separado — ver [[project_pokemon_tcg]]), filtrar
    // por tipo não funciona aqui. A sorte é que nesse set especificamente o número
    // da carta BATE com o número da Pokédex Nacional (n:150=Mewtwo, n:151=Mew ex,
    // conferido) — então basta cortar em 151 pelo número, não pelo tipo.
    filter:c=>c._setId==='sv3pt5'&&parseInt(c.n)<=151,                                                          color:'#E91E63'},
  {key:'sv151_arte',      name:'Galeria Kanto',       emoji:'🖼️',desc:'Ilustr. Rara + Esp. Rara da Coleção 151',
    filter:c=>c._setId==='sv3pt5'&&(c.rare==='Rara Ilustrada'||c.rare==='Rara Ilustrada Especial'),          color:'#7C3AED'},
  {key:'budget_151',      name:'151 de Pobre',        emoji:'🪙',desc:'Gen 1 < R$50 — carta mais barata de cada Pokémon original',
    filter:c=>{
      if(!c.price||c.price<=0||c.price>=50)return false;
      const nm=c.name.toLowerCase();
      return GEN1.some(g=>nm.includes(g.toLowerCase()));
    },color:'#10b981'},
  {key:'ilustr_esp_rara', name:'Galeria das Estrelas',emoji:'🌟',desc:'Todas as Ilustração Especial Rara',   filter:c=>c.rare==='Ilustr. Esp. Rara',              color:'#a855f7'},
  {key:'ilustr_rara',     name:'Museu da Arte',       emoji:'🎨',desc:'Todas as Ilustração Rara',            filter:c=>c.rare==='Ilustr. Rara',                   color:'#118ab2'},
  {key:'mega_attack',     name:'Coroa Dourada',       emoji:'👑',desc:'Mega Attack Rare e importantes ★',    filter:c=>c.important||c.rare==='Mega Attack Rare',  color:'#ffd166'},
  {key:'vitrine',         name:'Minha Vitrine',       emoji:'⭐',desc:'Cartas marcadas como importantes ★', filter:c=>!!c.important,                             color:'#e63946'},
  {key:'tipo_fogo',       name:'Chamas do Caos',      emoji:'🔥',desc:'Cartas de tipo Fogo',                filter:c=>c.type==='Fogo',                           color:'#ff6b35'},
  {key:'tipo_aquatico',   name:'Abismo Oceânico',     emoji:'🌊',desc:'Cartas de tipo Aquático',            filter:c=>c.type==='Aquático',                       color:'#118ab2'},
  {key:'tipo_grama',      name:'Floresta Primordial', emoji:'🌿',desc:'Cartas de tipo Grama',               filter:c=>c.type==='Grama',                          color:'#06d6a0'},
  {key:'tipo_raio',       name:'Tempestade Elétrica', emoji:'⚡',desc:'Cartas de tipo Raio',                filter:c=>c.type==='Raio',                           color:'#ffd166'},
  {key:'tipo_escuridao',  name:'Véu das Sombras',     emoji:'👻',desc:'Cartas de tipo Escuridão',           filter:c=>c.type==='Escuridão',                      color:'#a855f7'},
  {key:'tipo_dragao',     name:'Dragões Ancestrais',  emoji:'🐉',desc:'Cartas de tipo Dragão',              filter:c=>c.type==='Dragão',                         color:'#e63946'},
  {key:'tipo_lutador',    name:'Arena dos Titãs',     emoji:'⚔️',desc:'Cartas de tipo Lutador',             filter:c=>c.type==='Lutador',                        color:'#ff6b35'},
  {key:'tipo_psiquico',   name:'Mente Cósmica',       emoji:'🧠',desc:'Cartas de tipo Psíquico',            filter:c=>c.type==='Psíquico',                       color:'#c084fc'},
  {key:'tipo_metal',      name:'Aço Inabalável',      emoji:'🤖',desc:'Cartas de tipo Metal',               filter:c=>c.type==='Metal',                          color:'#8d96b5'},
];

const IMG_FNS={me04:imgMe04,me03:imgMe03,me02:imgMe02,meg:imgMeg,mep:imgMep,me05:imgMe05,me06:imgMe06,me2pt5:imgMe2pt5,cel30:imgCel30};
const CB_SET_LABELS={
  me04:'🔥 ME04(CRI) — Caos Ascendente',
  me03:'🔵 ME03(POR) — Equilíbrio Perfeito',
  me02:'👻 ME02(PFL) — Fogo Fantasmagórico',
  meg: '🌿 MEG(MEG) — Megaevolução',
  mep: '⭐ MEP(MEP) — Promos',
  me05:'🌑 ME05(PBL) — Escuridão Absoluta',
  me06:'💎 ME06 — Reinado Delta',
  me2pt5:'🦸 ME2.5(ASC) — Heróis Excelsos',
};

function getAllCardsWithSet(){
  // usa myCollections para incluir todos os sets ATIVOS (ME + SV) — é o que
  // o Fichário e os fichários personalizados devem respeitar (o usuário
  // escolheu quais coleções acompanhar). Para o sistema de Compra/Venda,
  // que precisa abranger TODO o catálogo (a carta pode ser de uma coleção
  // que o usuário não deixou "ativa" pra exibição), use getAllCatalogCards().
  const result=[];
  myCollections.forEach(id=>{
    const cards=SET_CARDS_MAP[id]?.()??[];
    cards.forEach(c=>result.push({...c,_setId:id}));
  });
  return result;
}

// Igual getAllCardsWithSet(), mas ignora o filtro de "coleções ativas"
// (myCollections) — varre TODO SET_CARDS_MAP. Usado pelo sistema de
// Compra/Venda (busca de cartas pra vender/comprar), que precisa achar
// qualquer carta do jogo, não só das coleções que o usuário deixou
// marcadas pra exibir no Fichário. Bug relatado 08/08/2026: a busca de
// "Todas as Cartas" só trazia Mega Evolução porque myCollections do
// usuário só tinha 'meg' ativo — a venda/compra não deveria depender
// dessa preferência de exibição.
function getAllCatalogCards(){
  const result=[];
  Object.keys(SET_CARDS_MAP).forEach(id=>{
    const cards=SET_CARDS_MAP[id]?.()??[];
    cards.forEach(c=>result.push({...c,_setId:id}));
  });
  return result;
}

function getBinderCards(binder){
  const all=getAllCardsWithSet();
  const cfg=binder.filter_config||{};
  if(cfg.type==='manual'){
    const ids=binder.card_ids||[];
    return all.filter(c=>ids.some(id=>id.set===c._setId&&id.n===c.n));
  }
  if(cfg.type==='preset'){
    const preset=BINDER_PRESETS.find(p=>p.key===cfg.key);
    return preset?all.filter(preset.filter):[];
  }
  if(cfg.type==='artist'){
    // varre TODO o catálogo (como o Master Set Nacional) — antes vinha de fichario_melhorias_23jul.js
    const out=[];
    Object.keys(SET_CARDS_MAP).forEach(setId=>{
      let cards=[];
      try{cards=SET_CARDS_MAP[setId]()||[];}catch(e){return;}
      cards.forEach(c=>{if(c.artist===cfg.artist)out.push({...c,_setId:setId});});
    });
    return out;
  }
  return[];
}

function binderProgress(binder){
  const cards=getBinderCards(binder);
  if(!cards.length)return 0;
  let col=0;
  cards.forEach(c=>{if(getSlots(c,c._setId).some(s=>collected.has(slotKey(c._setId+':',c.n,s.ver))))col++;});
  return Math.round(col/cards.length*100);
}

// ── Supabase CRUD ─────────────────────────────────────────────────
async function loadCustomBinders(){
  if(!uid())return;
  // 20/08/2026: try/catch + retry — essa função é chamada sem await (fire-
  // and-forget) lá em loadAll(), então se a query falhar por instabilidade
  // do Supabase, a exceção não tinha tratamento nenhum: quebrava aqui e os
  // dois re-renders do fim (que trazem "Meus Fichários"/fixados de volta
  // pras abas) nunca aconteciam — abas ficavam faltando até um F5 com sorte.
  let data,error;
  for(let attempt=1;attempt<=3;attempt++){
    try{
      // 16/12/2026: sem filtro de dono — o RLS devolve os fichários da pessoa e os cooperativos de que ela participa
      const res=await sbClient.from('custom_binders').select('*').order('created_at',{ascending:false});
      if(mdIsNetworkError(res))throw res.error;
      ({data,error}=res);
      break;
    }catch(e){
      console.error(`[loadCustomBinders] falha de conexão (tentativa ${attempt})`,e);
      if(attempt===3)return; // desiste sem mexer em customBinders — mantém o que já tinha em vez de zerar
      await new Promise(r=>setTimeout(r,attempt*1500));
    }
  }
  if(error){console.error('[loadCustomBinders] erro',error);return;}
  customBinders=data||[];
  // CORRIGIDO 27/07/2026: no login inicial, loadCustomBinders() é chamado
  // sem await (fire-and-forget) — renderTabs()/updateDashProgress() já
  // tinham rodado antes de customBinders chegar do Supabase, então
  // fichários fixados podiam não aparecer nem nas abas nem no Progresso
  // Master Set até o usuário trocar de aba e voltar. Agora, ao terminar de
  // carregar, dispara os dois re-renders sozinho.
  if(typeof renderTabs==='function')renderTabs();
  if(typeof updateDashProgress==='function')updateDashProgress();
}

async function saveCustomBinder(binder){
  if(!uid())return null;
  const payload={...binder,updated_at:new Date().toISOString()};
  // 16/12/2026 (fichário cooperativo): o dono continua sendo quem criou; numa edição não se manda user_id.
  if(payload.id)delete payload.user_id; else payload.user_id=uid();
  // Num fichário cooperativo, a gravação completa só vale se ninguém mudou o fichário desde a versão carregada
  // (senão apagaria o que a outra pessoa acabou de marcar). Marcações isoladas usam cb_apply_owned, por partes.
  const expectAt=(payload.id&&window.mdCoopIds&&window.mdCoopIds[payload.id]&&binder.updated_at)?binder.updated_at:null;
  // CORRIGIDO 02/11/2026 (relato de usuário: "não salva o fichário, ao voltar apaga o que marquei"): o update
  // antigo descartava o erro do Supabase — se a gravação fosse recusada (sessão/JWT vencido depois de ficar
  // um tempo fora, RLS filtrando a linha => 0 linhas afetadas, queda de rede), a tela seguia mostrando a
  // escolha como "salva" e, ao voltar, o servidor devolvia a versão antiga. Agora: confere erro E se alguma
  // linha foi realmente atualizada, tenta de novo uma vez com a sessão renovada e, se ainda falhar, AVISA e
  // devolve null (quem chama deve desfazer a mudança na tela).
  const _run=async()=>{
    if(payload.id){
      let qy=sbClient.from('custom_binders').update(payload).eq('id',payload.id);
      if(expectAt)qy=qy.eq('updated_at',expectAt);
      const{data,error}=await qy.select('id');
      if(error)return{error};
      if((!data||!data.length)&&expectAt)return{conflict:true,error:{message:'fichário cooperativo mudou em outro aparelho'}};
      if(!data||!data.length)return{error:{message:'nenhuma linha atualizada (sessão vencida ou fichário não encontrado)'}};
      return{ok:true};
    }
    const row={...payload};delete row.id;
    const{data,error}=await sbClient.from('custom_binders').insert(row).select();
    if(error||!data?.[0])return{error:error||{message:'insert sem retorno'}};
    return{ok:true,row:data[0]};
  };
  let res;
  try{res=await _run();}catch(e){res={error:e};}
  if(res.conflict){
    if(typeof window.mdCoopConflict==='function')window.mdCoopConflict(payload.id);
    if(typeof toast==='function')toast('Outra pessoa mudou este fichário agora. Atualizei a tela — faça de novo.','error');
    return null;
  }
  if(res.error){
    console.warn('[saveCustomBinder] falhou, renovando sessão e tentando de novo:',res.error);
    try{await sbClient.auth.refreshSession();}catch(e){}
    try{res=await _run();}catch(e){res={error:e};}
  }
  if(res.error){
    console.error('[saveCustomBinder] erro ao salvar fichário',res.error);
    if(typeof toast==='function')toast('Não foi possível salvar o fichário — confira a conexão e tente de novo','error');
    else alert('Não foi possível salvar o fichário — confira a conexão e tente de novo.');
    return null;
  }
  if(payload.id){
    const idx=customBinders.findIndex(b=>b.id===payload.id);
    if(idx>=0)customBinders[idx]={...customBinders[idx],...payload};
    return payload;
  }
  customBinders.unshift(res.row);
  return res.row;
}

async function deleteCustomBinder(id){
  if(!uid()||!confirm('Excluir este fichário?'))return;
  await sbClient.from('custom_binders').delete().eq('id',id).eq('user_id',uid());
  customBinders=customBinders.filter(b=>b.id!==id);
  _currentCustomBinderId=null;
  if(isBinderPinned(id)){pinnedBinders=pinnedBinders.filter(x=>x!==String(id));savePinnedBinders();}
  renderCustomBindersHome();
}

// ── GALERIA PRINCIPAL ─────────────────────────────────────────────
function renderCustomBindersHome(){
  _currentCustomBinderId=null;
  ['fic-binder-controls','fic-set-info','binder-stats'].forEach(id=>{
    const el=document.getElementById(id);if(el)el.style.display='none';
  });
  const bctl=document.querySelector('.bctl');if(bctl)bctl.style.display='none';

  const all=getAllCardsWithSet();

  const myHtml=customBinders.length===0
    ?`<div style="text-align:center;padding:40px 20px;color:var(--muted);font-family:'Space Mono',monospace;font-size:11px;line-height:2.2">
        Você ainda não criou nenhum fichário.<br>
        <span style="color:var(--accent)">Use os presets abaixo ou crie o seu próprio ✨</span>
      </div>`
    :`<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(148px,1fr));gap:12px;margin-bottom:28px">
      ${customBinders.map(b=>{
        const cards=getBinderCards(b);
        const pct=binderProgress(b);
        const col=b.cover_color||'#a855f7';
        const pinned=isBinderPinned(b.id);
        return`<div onclick="openCustomBinderView(${safeJSON(b)})"
          style="padding:16px;border-radius:10px;cursor:pointer;transition:all .2s;
                 border:1px solid var(--border);background:var(--surface2);position:relative;
                 border-left:3px solid ${col}"
          onmouseover="this.style.transform='translateY(-2px)';this.style.borderColor='${col}'"
          onmouseout="this.style.transform='';this.style.borderColor='var(--border)'">
          <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px">
            <div onclick="event.stopPropagation();toggleBinderPinned('${b.id}')"
              title="${pinned?'Fixado na aba principal — clique pra desfixar':'Fixar na aba principal do Fichário'}"
              style="width:15px;height:15px;border-radius:50%;flex-shrink:0;cursor:pointer;
                     border:2px solid ${pinned?col:'var(--muted)'};
                     background:${pinned?col:'transparent'};
                     display:flex;align-items:center;justify-content:center;
                     font-size:8px;color:#fff;font-weight:700;transition:all .15s">
              ${pinned?'✓':''}</div>
            <div style="font-size:26px">${b.emoji||'📚'}</div>
          </div>
          <div style="font-size:12px;font-weight:700;color:var(--text);margin-bottom:4px;word-break:break-word;line-height:1.3">${esc(b.name)}</div>
          <div style="font-size:9px;color:var(--muted);font-family:'Space Mono',monospace;margin-bottom:8px">${cards.length} cartas${pinned?' · 📌 fixado':''}</div>
          <div style="height:3px;background:var(--surface3);border-radius:2px;overflow:hidden;margin-bottom:4px">
            <div style="height:100%;width:${pct}%;background:${col};border-radius:2px"></div>
          </div>
          <div style="font-size:9px;color:${col};font-family:'Space Mono',monospace">${pct}% coletado</div>
          <div style="position:absolute;top:6px;right:6px;display:flex;gap:4px">
            <button onclick="event.stopPropagation();openCreateBinderModal(${safeJSON(b)})"
              style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:11px;padding:2px;
                     opacity:.5;transition:opacity .15s" title="Editar"
              onmouseover="this.style.opacity='1'" onmouseout="this.style.opacity='.5'">✏️</button>
            <button onclick="event.stopPropagation();shareCustomBinderPrompt(${safeJSON(b)})"
              style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:11px;padding:2px;
                     opacity:.5;transition:opacity .15s" title="Compartilhar"
              onmouseover="this.style.opacity='1';this.style.color='var(--teal)'"
              onmouseout="this.style.opacity='.5';this.style.color='var(--muted)'">🔗</button>
            <button onclick="event.stopPropagation();deleteCustomBinder('${b.id}')"
              style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:11px;padding:2px;
                     opacity:.5;transition:opacity .15s" title="Excluir"
              onmouseover="this.style.opacity='1';this.style.color='var(--accent)'"
              onmouseout="this.style.opacity='.5';this.style.color='var(--muted)'">✕</button>
          </div>
        </div>`;
      }).join('')}
    </div>`;

  const presetsHtml=BINDER_PRESETS.map(p=>{
    const count=all.filter(p.filter).length;
    const already=customBinders.some(b=>b.filter_config&&b.filter_config.key===p.key&&b.filter_config.type==='preset');
    return`<div onclick="openPresetPreview('${p.key}')"
      style="padding:14px;border-radius:10px;cursor:pointer;transition:all .2s;
             border:1px solid var(--border);background:var(--surface2);
             border-top:3px solid ${p.color};${already?'opacity:.55;':''}position:relative"
      onmouseover="this.style.transform='translateY(-2px)';this.style.boxShadow='0 4px 20px ${p.color}33'"
      onmouseout="this.style.transform='';this.style.boxShadow=''">
      <div style="font-size:22px;margin-bottom:8px">${p.emoji}</div>
      <div style="font-size:12px;font-weight:700;color:var(--text);margin-bottom:4px">${p.name}</div>
      <div style="font-size:9px;color:var(--muted);line-height:1.5;margin-bottom:8px">${p.desc}</div>
      <div style="font-size:9px;color:${p.color};font-family:'Space Mono',monospace">${count} cartas${already?' · Já criado':''}</div>
    </div>`;
  }).join('');

  // ── Seletor de coleções ──────────────────────────────────────────
  function setCard(s){
    const on=myCollections.includes(s.id);
    const lbl=s.id.toUpperCase().replace('SV8PT5','SV8.5').replace('SV6PT5','SV6.5')
                  .replace('SV4PT5','SV4.5').replace('SV3PT5','151');
    return`<div onclick="toggleCollection('${s.id}')"
      style="padding:10px;border-radius:8px;cursor:pointer;transition:all .18s;
             border:1px solid ${on?s.color:'var(--border)'};
             background:${on?s.color+'1a':'var(--surface2)'};
             border-left:3px solid ${s.color};user-select:none"
      onmouseover="this.style.transform='translateY(-2px)'"
      onmouseout="this.style.transform=''">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:5px">
        <span style="font-size:18px;line-height:1">${s.emoji}</span>
        <div style="width:15px;height:15px;border-radius:50%;flex-shrink:0;
                    border:2px solid ${on?s.color:'var(--muted)'};
                    background:${on?s.color:'transparent'};
                    display:flex;align-items:center;justify-content:center;
                    font-size:8px;color:white;font-weight:700">
          ${on?'✓':''}</div>
      </div>
      <div style="font-size:10px;font-weight:700;color:${on?'var(--text)':'var(--muted)'};
                  line-height:1.2;margin-bottom:2px">${lbl}</div>
      <div style="font-size:8px;font-family:'Space Mono',monospace;
                  color:${on?s.color:'var(--muted)'};line-height:1.3">
        ${s.upcoming?'breve':s.cards+' cartas'}</div>
    </div>`;
  }
  const seriesSections=Object.keys(SERIES_META)
    .map(sr=>({sr,sets:SET_CATALOG.filter(s=>s.series===sr)}))
    .filter(x=>x.sets.length)
    .map(x=>`
      <div style="font-size:9px;font-family:'Space Mono',monospace;color:var(--muted);
                  text-transform:uppercase;letter-spacing:.08em;margin:14px 0 8px">${(SERIES_META[x.sr]||{}).sub||x.sr}</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px">
        ${x.sets.map(setCard).join('')}
      </div>`).join('');

  document.getElementById('bwrap').innerHTML=`
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;flex-wrap:wrap;gap:10px">
      <div style="font-family:'Bebas Neue',sans-serif;font-size:20px;letter-spacing:2px">✨ MEUS FICHÁRIOS</div>
      <button onclick="openCreateBinderModal()"
        style="padding:8px 18px;background:var(--accent);color:#fff;border:none;border-radius:6px;
               font-family:'Space Mono',monospace;font-size:11px;font-weight:700;cursor:pointer;letter-spacing:1px;
               transition:opacity .15s"
        onmouseover="this.style.opacity='.8'" onmouseout="this.style.opacity='1'">+ NOVO FICHÁRIO</button>
    </div>

    <!-- ── Seletor de Coleções ─────────────────────────────────── -->
    <div style="margin-bottom:28px">
      <div style="font-family:'Space Mono',monospace;font-size:9px;color:var(--muted);
                  letter-spacing:2px;margin-bottom:12px;padding-bottom:8px;
                  border-bottom:1px solid var(--border)">
        MINHAS COLEÇÕES — TOQUE PARA ATIVAR NAS ABAS
      </div>
      ${seriesSections}
    </div>

    ${myHtml}
    <div style="font-family:'Space Mono',monospace;font-size:9px;color:var(--muted);letter-spacing:2px;
                margin-bottom:14px;padding-bottom:8px;border-bottom:1px solid var(--border)">
      SUGESTÕES TEMÁTICAS
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px">
      ${presetsHtml}
    </div>

    `;
}

// ── VISUALIZADOR ──────────────────────────────────────────────────
function openCustomBinderView(binder){
  if(typeof binder==='string')binder=JSON.parse(binder);
  _currentCustomBinderId=binder.id||'__preview__';
  ['fic-binder-controls','fic-set-info','binder-stats'].forEach(id=>{
    const el=document.getElementById(id);if(el)el.style.display='none';
  });
  const bctl=document.querySelector('.bctl');if(bctl)bctl.style.display='none';

  const cards=getBinderCards(binder);
  const layout=binder.layout||3;
  const color=binder.cover_color||'#a855f7';

  let colCount=0;
  cards.forEach(c=>{if(getSlots(c,c._setId).some(s=>collected.has(slotKey(c._setId+':',c.n,s.ver))))colCount++;});
  const pct=cards.length>0?Math.round(colCount/cards.length*100):0;

  window._cbCurrentBinder={...binder};

  // Busca/filtros próprios do fichário personalizado (22/07/2026) — antes essa
  // view não tinha busca nem "só coletadas"/"só faltantes", só o grid cru.
  function applyFilters(list){
    const q=(document.getElementById('cb-view-q')?.value||'').toLowerCase();
    const oc=document.getElementById('cb-view-oc')?.checked||false;
    const om=document.getElementById('cb-view-om')?.checked||false;
    return list.filter(c=>{
      if(q&&!(c.name+c.n+(c.type||'')).toLowerCase().includes(q))return false;
      const slots=getSlots(c,c._setId);
      const anyCol=slots.some(s=>collected.has(slotKey(c._setId+':',c.n,s.ver)));
      const allCol=slots.every(s=>collected.has(slotKey(c._setId+':',c.n,s.ver)));
      if(oc&&!anyCol)return false;
      if(om&&allCol)return false;
      return true;
    });
  }

  // CORRIGIDO 29/07/2026 (pedido do Eduardo: "mesmo tamanho, mesmas funções"
  // dos fichários oficiais ME04/ME05/etc): antes esse grid tinha card fluido
  // (aspect-ratio 2/3, tamanho variável conforme a tela) e abria um modal mais
  // simples (openBinderModal, sem contador de quantidade). Agora usa
  // window.ficCardHtml() — a MESMA função/CSS (.bc2/.fic-card/--cw/--ch) do
  // fichário oficial (fichario_patch.js) — e abre o MESMO modal de slot
  // (openSlotModal, com +/- de quantidade e registro de origem).
  function buildGrid(lay){
    const filteredCards=applyFilters(cards);
    if(filteredCards.length===0){
      return'<div style="text-align:center;padding:50px;color:var(--muted);font-family:\'Space Mono\',monospace;font-size:11px">Nenhuma carta encontrada.</div>';
    }
    // NOVO 30/07/2026 (pedido do Eduardo: "opção de visualização de grade e
    // fichário" também nos personalizados) — modo Fichário físico usa a mesma
    // renderBinderView() do oficial (páginas NxN), agnóstica de set (recebe
    // setIdOf explícito), então funciona igual mesmo com cartas de vários sets.
    if((window._cbViewMode||'grid')==='binder'){
      return (typeof window.renderBinderView==='function')
        ? window.renderBinderView(filteredCards, c=>c._setId)
        : '<div style="text-align:center;padding:30px;color:var(--muted)">Modo Fichário indisponível.</div>';
    }
    const bySets={};
    filteredCards.forEach(c=>{if(!bySets[c._setId])bySets[c._setId]=[];bySets[c._setId].push(c);});
    // lay (2/3/4) agora só define quantas colunas o grid força no máximo —
    // o TAMANHO de cada card continua fixo em --cw/--ch, igual ao oficial.
    return Object.entries(bySets).map(([setId,setCards])=>`
      <div class="bsec-lbl">${CB_SET_LABELS[setId]||setId}</div>
      <div class="bgrid" style="grid-template-columns:repeat(${lay},var(--cw,90px))">
        ${setCards.map(c=>(typeof window.ficCardHtml==='function'?window.ficCardHtml(c,setId):'')).join('')}
      </div>`).join('');
  }

  // Clique na carta abre o MESMO modal do fichário oficial (qty +/-, origem
  // da compra), passando o set de origem e o objeto da carta explicitamente
  // (o fichário personalizado mistura cartas de vários sets ao mesmo tempo,
  // então não dá pra confiar em currentSet/getSetCards() como o modal faz
  // por padrão). Ao salvar, re-renderiza esta mesma tela (onSaved).
  function wireGridClicks(){
    const cardsByKey={};
    cards.forEach(c=>{cardsByKey[c._setId+':'+c.n]=c;});
    document.querySelectorAll('#cb-view-grid .fic-card').forEach(el=>{
      el.addEventListener('click',()=>{
        const setId=el.dataset.setid;
        const cardObj=cardsByKey[setId+':'+el.dataset.n];
        if(typeof openSlotModal==='function'){
          openSlotModal(el.dataset.n, el.dataset.ver, setId, cardObj,
            ()=>openCustomBinderView(window._cbCurrentBinder||binder));
        }
      });
    });
  }

  const isPreview=!!binder._preview;
  const layoutBtns=[2,3,4].map(n=>`<button onclick="changeCustomLayout(${n})"
    style="padding:4px 12px;border-radius:5px;border:1px solid ${n===layout?color:'var(--border)'};
           background:${n===layout?color+'22':'var(--surface2)'};
           color:${n===layout?color:'var(--muted)'};font-family:'Space Mono',monospace;font-size:10px;
           cursor:pointer;font-weight:${n===layout?700:400};transition:all .15s">${n}×${n}</button>`).join('');

  // NOVO 30/07/2026 (pedido do Eduardo: "opção de visualização de grade e
  // fichário" nos personalizados, igual já existe no oficial) — dois botões
  // que alternam window._cbViewMode; em modo Fichário troca os botões de
  // coluna (2×2/3×3/4×4) pelo seletor de tamanho de página física (mesma
  // lógica/global ficBinderSize do fichário oficial).
  const cbViewMode=window._cbViewMode||'grid';
  const viewToggleBtns=`
    <button onclick="cbSetView('grid')"
      style="padding:5px 12px;border-radius:5px;border:1px solid ${cbViewMode==='grid'?color:'var(--border)'};
             background:${cbViewMode==='grid'?color:'var(--surface2)'};
             color:${cbViewMode==='grid'?'#fff':'var(--muted)'};font-family:'Space Mono',monospace;font-size:10px;
             cursor:pointer;font-weight:${cbViewMode==='grid'?700:400};white-space:nowrap">🔲 Grade</button>
    <button onclick="cbSetView('binder')"
      style="padding:5px 12px;border-radius:5px;border:1px solid ${cbViewMode==='binder'?color:'var(--border)'};
             background:${cbViewMode==='binder'?color:'var(--surface2)'};
             color:${cbViewMode==='binder'?'#fff':'var(--muted)'};font-family:'Space Mono',monospace;font-size:10px;
             cursor:pointer;font-weight:${cbViewMode==='binder'?700:400};white-space:nowrap">📖 Fichário físico</button>`;
  const cbBinderSize=(typeof ficBinderSize!=='undefined'&&ficBinderSize)||3;
  const binderSizeBtns=(window.BINDER_SIZES||[2,3,4,5,6]).map(n=>`<button id="cb-binder-${n}" onclick="cbSetBinderSize(${n})"
    style="padding:4px 12px;border-radius:5px;border:1px solid ${n===cbBinderSize?'var(--gold)':'var(--border)'};
           background:var(--surface2);color:${n===cbBinderSize?'var(--gold)':'var(--muted)'};
           font-family:'Space Mono',monospace;font-size:10px;cursor:pointer;
           font-weight:${n===cbBinderSize?700:400}">${(typeof binderSizeLabel==='function'?binderSizeLabel(n):n+'×'+n)} por página</button>`).join('');

  document.getElementById('bwrap').innerHTML=`
    <div style="display:flex;gap:12px;align-items:center;margin-bottom:14px;flex-wrap:wrap">
      <button onclick="renderCustomBindersHome()"
        style="padding:6px 12px;background:var(--surface2);border:1px solid var(--border);border-radius:6px;
               color:var(--muted);font-family:'Space Mono',monospace;font-size:10px;cursor:pointer">← Voltar</button>
      <div style="font-size:26px;line-height:1">${binder.emoji||'📚'}</div>
      <div style="flex:1;min-width:100px">
        <div style="font-family:'Bebas Neue',sans-serif;font-size:20px;letter-spacing:2px;color:var(--text)">${esc(binder.name)}</div>
        <div style="font-size:9px;color:var(--muted);font-family:'Space Mono',monospace">${cards.length} cartas · ${colCount} coletadas</div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;min-width:120px">
        <div style="flex:1;height:4px;background:var(--surface3);border-radius:2px;overflow:hidden">
          <div style="height:100%;width:${pct}%;background:${color};border-radius:2px;transition:width .4s"></div>
        </div>
        <span style="font-size:10px;color:${color};font-family:'Space Mono',monospace;font-weight:700;white-space:nowrap">${pct}%</span>
      </div>
      ${isPreview
        ?`<button onclick="createBinderFromPreset(${safeJSON(binder)})"
            style="padding:8px 14px;background:var(--accent);color:#fff;border:none;border-radius:6px;
                   font-family:'Space Mono',monospace;font-size:10px;font-weight:700;cursor:pointer;letter-spacing:1px">+ SALVAR</button>`
        :`<button onclick="cbOpenAddCard(${safeJSON(binder)})"
            style="padding:6px 12px;background:${color};border:none;border-radius:6px;
                   color:#fff;font-family:'Space Mono',monospace;font-size:10px;font-weight:700;cursor:pointer">+ Adicionar carta</button>
          <button onclick="openCreateBinderModal(${safeJSON(binder)})"
            style="padding:6px 12px;background:var(--surface2);border:1px solid var(--border);border-radius:6px;
                   color:var(--muted);font-family:'Space Mono',monospace;font-size:10px;cursor:pointer">✏️ Editar</button>`
      }
    </div>
    ${isPreview?'':(()=>{
      // CORRIGIDO 29/07/2026 (pedido do Eduardo: "fazer exatamente assim pra
      // todos os fichários personalizados, inclusive Kanto/Sinnoh/etc, igual
      // já fazemos no fichário nacional") — o Master Set Nacional já tinha
      // ganhado botão de fixar aba + compartilhar (24/07/2026); esta toolbar
      // é a mesma usada por TODO fichário personalizado (preset regional,
      // manual, temático), então generalizando aqui cobre todos de uma vez.
      const pinned=(typeof isBinderPinned==='function')&&binder.id&&isBinderPinned(binder.id);
      return `
    <div class="bctl" style="gap:10px;flex-wrap:wrap;margin-bottom:10px">
      <input class="bsrch" id="cb-view-q" placeholder="Buscar carta..." oninput="cbSearchDebounced()"
        style="padding:7px 12px;background:var(--surface2);border:1px solid var(--border);border-radius:6px;
               color:var(--text);font-size:12px;flex:1;min-width:120px;outline:none">
      <label style="display:flex;align-items:center;gap:5px;font-size:11px;color:var(--muted);cursor:pointer">
        <input type="checkbox" id="cb-view-oc" onchange="_cbRefreshGrid()">Só coletadas</label>
      <label style="display:flex;align-items:center;gap:5px;font-size:11px;color:var(--muted);cursor:pointer">
        <input type="checkbox" id="cb-view-om" onchange="_cbRefreshGrid()">Só faltantes</label>
      ${binder.id?`<button onclick="toggleBinderPinned('${binder.id}')"
        title="${pinned?'Remover da aba principal':'Fixar na aba principal (aparece junto com ME04, SV1 etc.)'}"
        style="padding:7px 12px;background:${pinned?color:'var(--surface2)'};border:1px solid ${pinned?color:'var(--border)'};
               border-radius:6px;color:${pinned?'#fff':'var(--text)'};font-family:'Space Mono',monospace;
               font-size:10px;cursor:pointer;white-space:nowrap">📌 ${pinned?'Fixado':'Fixar aba'}</button>`:''}
      <button onclick="exportCustomBinderText(${safeJSON(binder)})"
        style="padding:7px 12px;background:var(--surface2);border:1px solid var(--border);border-radius:6px;
               color:var(--text);font-family:'Space Mono',monospace;font-size:10px;cursor:pointer">📋 Copiar lista</button>
      ${binder.id?`<button onclick="shareCustomBinderPrompt(${safeJSON(binder)})"
        style="padding:7px 12px;background:var(--surface2);border:1px solid var(--border);border-radius:6px;
               color:var(--text);font-family:'Space Mono',monospace;font-size:10px;cursor:pointer">🔗 Compartilhar</button>`:''}
      <button onclick="cbPrintBinder(${safeJSON(binder)})"
        style="padding:7px 12px;background:var(--surface2);border:1px solid var(--border);border-radius:6px;
               color:var(--text);font-family:'Space Mono',monospace;font-size:10px;cursor:pointer">🖨️ Imprimir</button>
    </div>`;})()}
    <div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap">${viewToggleBtns}</div>
    <div style="display:flex;gap:6px;margin-bottom:16px;flex-wrap:wrap">${cbViewMode==='binder'?binderSizeBtns:layoutBtns}</div>
    <div id="cb-view-grid">${buildGrid(layout)}</div>`;
  wireGridClicks();

  // Exposto pro oninput/onchange dos filtros re-renderizarem só o grid, sem
  // reconstruir o header/toolbar inteiro (evita perder foco do campo de busca).
  window._cbRefreshGrid=function(){
    const g=document.getElementById('cb-view-grid');
    if(g)g.innerHTML=buildGrid(window._cbCurrentBinder?.layout||layout);
    wireGridClicks();
  };
}

// Atalho pedido pelo Eduardo: abrir direto na aba de seleção manual (busca no
// "banco de dados"/getAllCardsWithSet) em vez de precisar entrar em Editar e
// trocar de aba manualmente toda vez que quiser só adicionar uma carta.
function cbOpenAddCard(binder){
  if(typeof binder==='string')binder=JSON.parse(binder);
  openCreateBinderModal(binder);
  cbPickFilterType('manual');
  setTimeout(()=>document.getElementById('cb-msearch')?.focus(),50);
}

// NOVO 29/07/2026 (pedido do Eduardo: "imprimir o pdf" pros fichários
// personalizados também) — reaproveita o printBinder() de fichario_patch.js,
// que agora aceita cartas+setId explícitos (mesma ideia usada em ficCardHtml/
// openSlotModal pra tudo funcionar com cartas de vários sets misturados).
function cbPrintBinder(binder){
  if(typeof binder==='string')binder=JSON.parse(binder);
  const cards=getBinderCards(binder);
  // NOVO 30/07/2026 (pedido do Eduardo: imprimir só o que a tela está
  // mostrando — se marcou "Só faltantes", o PDF sai só com faltantes)
  const onlyState=typeof _printOnlyState==='function'?_printOnlyState():undefined;
  if(typeof printBinder==='function') printBinder(cards, c=>c._setId, binder.name, onlyState);
}

function changeCustomLayout(n){
  const b=window._cbCurrentBinder;
  if(!b)return;
  b.layout=n;
  window._cbCurrentBinder=b;
  if(b.id&&!b._preview){
    sbClient.from('custom_binders').update({layout:n,updated_at:new Date().toISOString()}).eq('id',b.id);
    const idx=customBinders.findIndex(x=>x.id===b.id);
    if(idx>=0)customBinders[idx].layout=n;
  }
  openCustomBinderView(b);
}

// NOVO 30/07/2026 (pedido do Eduardo: toggle Grade/Fichário físico nos
// personalizados) — window._cbViewMode persiste entre re-renders da mesma
// aba; re-abre a view inteira (igual changeCustomLayout) pra reconstruir a
// toolbar (troca layoutBtns<->binderSizeBtns) e o grid de uma vez.
function cbSetView(mode){
  window._cbViewMode=mode;
  openCustomBinderView(window._cbCurrentBinder);
}

// Reaproveita setBinderSize() de fichario_patch.js (mesmo global ficBinderSize
// do fichário oficial) só que com ids próprios (cb-binder-2/3/4) e refresh
// próprio, pra não interferir na toolbar oficial quando ambas existirem.
function cbSetBinderSize(n){
  if(typeof setBinderSize==='function'){
    setBinderSize(n, ()=>openCustomBinderView(window._cbCurrentBinder), {sizePrefix:'cb-binder-'});
  }
}

function openPresetPreview(key){
  const p=BINDER_PRESETS.find(x=>x.key===key);
  if(!p)return;
  openCustomBinderView({id:null,name:p.emoji+' '+p.name,emoji:p.emoji,layout:3,
    filter_config:{type:'preset',key},card_ids:[],cover_color:p.color,_preview:true});
}

async function createBinderFromPreset(previewBinder){
  if(typeof previewBinder==='string')previewBinder=JSON.parse(previewBinder);
  const{_preview,...payload}=previewBinder;
  delete payload.id;
  await saveCustomBinder(payload);
  const saved=customBinders[0];
  if(saved)openCustomBinderView(saved);
}

// ── MODAL CRIAR / EDITAR ──────────────────────────────────────────
function openCreateBinderModal(editBinder){
  if(typeof editBinder==='string')editBinder=JSON.parse(editBinder);
  _cbDraft=editBinder?{...editBinder}:{
    name:'',emoji:'📚',layout:3,
    filter_config:{type:'preset',key:'ilustr_esp_rara'},
    card_ids:[],cover_color:'#a855f7'
  };
  _cbManualSelected=new Set(
    (_cbDraft.filter_config&&_cbDraft.filter_config.type==='manual'?(_cbDraft.card_ids||[]):[])
    .map(id=>id.set+':'+id.n)
  );
  _renderCreateModal(!!editBinder,editBinder?editBinder.id:null);
  openModal('mcustom');
}

function _renderCreateModal(isEdit,editId){
  const colors=['#a855f7','#e63946','#ffd166','#06d6a0','#118ab2','#ff6b35','#c084fc','#8d96b5'];
  const emojis=['📚','🌟','🎨','👑','🔥','🌊','🌿','⚡','👻','🐉','⚔️','🧠','🤖','💎','🏆','🎯','🌈','🦋'];
  const ft=(_cbDraft.filter_config&&_cbDraft.filter_config.type)||'preset';
  const presetKey=(_cbDraft.filter_config&&_cbDraft.filter_config.key)||'ilustr_esp_rara';
  const curColor=_cbDraft.cover_color||'#a855f7';
  const curLayout=_cbDraft.layout||3;
  const all=getAllCardsWithSet();

  const presetGrid=BINDER_PRESETS.map(p=>{
    const cnt=all.filter(p.filter).length;
    const active=p.key===presetKey&&ft!=='manual';
    return`<div onclick="cbPickPreset('${p.key}')" id="cbp-${p.key}"
      style="padding:10px;border-radius:8px;cursor:pointer;transition:all .2s;
             border:1px solid ${active?p.color:'var(--border)'};
             background:${active?p.color+'22':'var(--surface2)'};
             ${active?'box-shadow:0 0 10px '+p.color+'44':''}">
      <div style="font-size:18px;margin-bottom:4px">${p.emoji}</div>
      <div style="font-size:10px;font-weight:700;color:${active?p.color:'var(--text)'};margin-bottom:2px;line-height:1.3">${p.name}</div>
      <div style="font-size:8px;color:var(--muted);font-family:'Space Mono',monospace">${cnt} cartas</div>
    </div>`;
  }).join('');

  document.getElementById('mcustom-content').innerHTML=`
    <div style="font-family:'Bebas Neue',sans-serif;font-size:22px;letter-spacing:2px;margin-bottom:18px">
      ${isEdit?'✏️ EDITAR FICHÁRIO':'✨ NOVO FICHÁRIO'}
    </div>
    <div style="display:flex;gap:10px;align-items:center;margin-bottom:14px">
      <div id="cb-emoji-disp" onclick="cbToggleEmojiPicker()"
        style="font-size:28px;cursor:pointer;padding:8px 10px;background:var(--surface2);
               border-radius:8px;border:1px solid var(--border);line-height:1;flex-shrink:0;
               transition:border-color .15s"
        onmouseover="this.style.borderColor='var(--accent)'"
        onmouseout="this.style.borderColor='var(--border)'">${_cbDraft.emoji||'📚'}</div>
      <input id="cb-name-inp" type="text" placeholder="Nome do fichário..." maxlength="40"
        value="${(_cbDraft.name||'').replace(/"/g,'&quot;').replace(/'/g,'&#39;')}"
        oninput="_cbDraft.name=this.value"
        style="flex:1;padding:10px 14px;background:var(--surface2);border:1px solid var(--border);
               border-radius:8px;color:var(--text);font-size:14px;font-family:'DM Sans',sans-serif;
               outline:none;transition:border-color .15s"
        onfocus="this.style.borderColor='var(--accent)'" onblur="this.style.borderColor='var(--border)'">
    </div>
    <div id="cb-emoji-pick" style="display:none;flex-wrap:wrap;gap:6px;margin-bottom:12px;padding:10px;
                                    background:var(--surface2);border-radius:8px;border:1px solid var(--border)">
      ${emojis.map(e=>`<span onclick="cbPickEmoji('${e}')"
        style="font-size:20px;cursor:pointer;padding:4px;border-radius:4px;transition:background .15s"
        onmouseover="this.style.background='var(--surface3)'"
        onmouseout="this.style.background=''">${e}</span>`).join('')}
    </div>
    <div style="margin-bottom:16px">
      <div style="font-family:'Space Mono',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:8px">COR DO FICHÁRIO</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${colors.map(col=>`<div onclick="cbPickColor('${col}')" id="cbcol-${col.replace('#','')}"
          style="width:26px;height:26px;border-radius:50%;background:${col};cursor:pointer;
                 border:2px solid ${col===curColor?'#fff':'transparent'};
                 transition:all .15s;box-shadow:0 0 0 1px rgba(255,255,255,.1)"
          onmouseover="this.style.transform='scale(1.2)'"
          onmouseout="this.style.transform=''"></div>`).join('')}
      </div>
    </div>
    <div style="margin-bottom:16px">
      <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12px;color:var(--text)">
        <input type="checkbox" id="cb-pin-inp" ${isEdit&&isBinderPinned(editId)?'checked':''}
          style="width:16px;height:16px;cursor:pointer;accent-color:var(--accent)">
        📌 Fixar na aba principal do Fichário (aparece junto com ME04, SV1 etc.)
      </label>
    </div>
    <div style="margin-bottom:16px">
      <div style="font-family:'Space Mono',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:8px">VISUALIZAÇÃO PADRÃO</div>
      <div style="display:flex;gap:6px">
        ${[2,3,4].map(n=>`<button onclick="cbPickLayout(${n})" id="cblay-${n}"
          style="padding:6px 14px;border-radius:6px;
                 border:1px solid ${n===curLayout?'var(--accent)':'var(--border)'};
                 background:${n===curLayout?'rgba(230,57,70,.15)':'var(--surface2)'};
                 color:${n===curLayout?'var(--accent)':'var(--muted)'};
                 font-family:'Space Mono',monospace;font-size:11px;cursor:pointer;transition:all .15s;
                 font-weight:${n===curLayout?700:400}">${n}×${n}</button>`).join('')}
      </div>
    </div>
    <div style="margin-bottom:16px">
      <div style="font-family:'Space Mono',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:10px">TIPO DE COLEÇÃO</div>
      <div style="display:flex;gap:8px;margin-bottom:12px">
        <button onclick="cbPickFilterType('preset')" id="cbft-preset"
          style="padding:8px 14px;border-radius:6px;
                 border:1px solid ${ft!=='manual'?'var(--accent)':'var(--border)'};
                 background:${ft!=='manual'?'rgba(230,57,70,.15)':'var(--surface2)'};
                 color:${ft!=='manual'?'var(--accent)':'var(--muted)'};
                 font-family:'DM Sans',sans-serif;font-size:12px;cursor:pointer;transition:all .15s">
          🏷️ Por tema / raridade
        </button>
        <button onclick="cbPickFilterType('manual')" id="cbft-manual"
          style="padding:8px 14px;border-radius:6px;
                 border:1px solid ${ft==='manual'?'var(--accent)':'var(--border)'};
                 background:${ft==='manual'?'rgba(230,57,70,.15)':'var(--surface2)'};
                 color:${ft==='manual'?'var(--accent)':'var(--muted)'};
                 font-family:'DM Sans',sans-serif;font-size:12px;cursor:pointer;transition:all .15s">
          🃏 Seleção manual
        </button>
      </div>
      <div id="cbsec-preset" style="display:${ft==='manual'?'none':'block'}">
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px;
                    max-height:230px;overflow-y:auto;padding:4px">
          ${presetGrid}
        </div>
      </div>
      <div id="cbsec-manual" style="display:${ft==='manual'?'block':'none'}">
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap">
          <input id="cb-msearch" type="text" placeholder="Buscar carta..." oninput="cbRenderManual()"
            style="padding:7px 12px;background:var(--surface2);border:1px solid var(--border);
                   border-radius:6px;color:var(--text);font-size:12px;flex:1;min-width:100px;outline:none">
          <select id="cb-mset" onchange="cbRenderManual()"
            style="padding:7px 10px;background:var(--surface2);border:1px solid var(--border);
                   border-radius:6px;color:var(--text);font-size:12px;cursor:pointer">
            <option value="">Todos os sets</option>
            ${
              /* CORRIGIDO 22/07/2026: antes era uma lista fixa de só 6 sets ME —
                 buscar carta pra fichário personalizado não achava nada de SV,
                 SVP ou legados mesmo esses estando em myCollections e disponíveis
                 em getAllCardsWithSet(). Agora lista toda coleção ativa do usuário
                 dinamicamente, na mesma ordem de exibição do fichário normal. */
              myCollections.map(id=>{
                const s=SET_CATALOG.find(x=>x.id===id);
                if(!s)return'';
                return`<option value="${id}">${s.emoji||''} ${id.toUpperCase()}</option>`;
              }).join('')
            }
          </select>
          <span id="cb-mcount" style="font-size:10px;color:var(--gold);font-family:'Space Mono',monospace;white-space:nowrap">${_cbManualSelected.size} selecionadas</span>
        </div>
        <div id="cb-mgrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(64px,1fr));
                                   gap:6px;max-height:240px;overflow-y:auto;padding:4px"></div>
      </div>
    </div>
    <div style="display:flex;gap:10px;margin-top:18px">
      <button onclick="cbConfirmSave('${isEdit?editId:''}')"
        style="flex:1;padding:12px;background:var(--accent);color:#fff;border:none;border-radius:8px;
               font-family:'Space Mono',monospace;font-size:12px;font-weight:700;cursor:pointer;
               letter-spacing:1px;transition:opacity .15s"
        onmouseover="this.style.opacity='.8'" onmouseout="this.style.opacity='1'">
        ${isEdit?'✓ SALVAR':'✨ CRIAR FICHÁRIO'}
      </button>
      <button onclick="closeModal('mcustom')"
        style="padding:12px 18px;background:var(--surface2);color:var(--muted);border:1px solid var(--border);
               border-radius:8px;font-family:'Space Mono',monospace;font-size:12px;cursor:pointer">CANCELAR</button>
    </div>`;

  if(ft==='manual')setTimeout(cbRenderManual,0);
}

function cbToggleEmojiPicker(){
  const el=document.getElementById('cb-emoji-pick');
  if(el)el.style.display=el.style.display==='none'?'flex':'none';
}
function cbPickEmoji(e){
  _cbDraft.emoji=e;
  const d=document.getElementById('cb-emoji-disp');if(d)d.textContent=e;
  const p=document.getElementById('cb-emoji-pick');if(p)p.style.display='none';
}
function cbPickColor(col){
  _cbDraft.cover_color=col;
  document.querySelectorAll('[id^="cbcol-"]').forEach(el=>el.style.borderColor='transparent');
  const el=document.getElementById('cbcol-'+col.replace('#',''));
  if(el)el.style.borderColor='#fff';
}
function cbPickLayout(n){
  _cbDraft.layout=n;
  [2,3,4].forEach(x=>{
    const btn=document.getElementById('cblay-'+x);if(!btn)return;
    const a=x===n;
    btn.style.borderColor=a?'var(--accent)':'var(--border)';
    btn.style.background=a?'rgba(230,57,70,.15)':'var(--surface2)';
    btn.style.color=a?'var(--accent)':'var(--muted)';
    btn.style.fontWeight=a?'700':'400';
  });
}
function cbPickFilterType(type){
  _cbDraft.filter_config=type==='manual'
    ?{type:'manual'}
    :{type:'preset',key:(_cbDraft.filter_config&&_cbDraft.filter_config.key)||'ilustr_esp_rara'};
  ['preset','manual'].forEach(t=>{
    const btn=document.getElementById('cbft-'+t);if(!btn)return;
    const a=t===type;
    btn.style.borderColor=a?'var(--accent)':'var(--border)';
    btn.style.background=a?'rgba(230,57,70,.15)':'var(--surface2)';
    btn.style.color=a?'var(--accent)':'var(--muted)';
  });
  const ps=document.getElementById('cbsec-preset');
  const ms=document.getElementById('cbsec-manual');
  if(ps)ps.style.display=type==='manual'?'none':'block';
  if(ms){ms.style.display=type==='manual'?'block':'none';if(type==='manual')setTimeout(cbRenderManual,0);}
}
function cbPickPreset(key){
  _cbDraft.filter_config={type:'preset',key};
  BINDER_PRESETS.forEach(p=>{
    const el=document.getElementById('cbp-'+p.key);if(!el)return;
    const a=p.key===key;
    el.style.borderColor=a?p.color:'var(--border)';
    el.style.background=a?p.color+'22':'var(--surface2)';
    el.style.boxShadow=a?'0 0 10px '+p.color+'44':'';
  });
}
function cbRenderManual(){
  const q=(document.getElementById('cb-msearch')&&document.getElementById('cb-msearch').value||'').toLowerCase();
  const sf=(document.getElementById('cb-mset')&&document.getElementById('cb-mset').value)||'';
  const filtered=getAllCardsWithSet().filter(c=>{
    if(sf&&c._setId!==sf)return false;
    if(q&&!(c.name+c.n).toLowerCase().includes(q))return false;
    return true;
  }).slice(0,120);
  const grid=document.getElementById('cb-mgrid');
  if(!grid)return;
  grid.innerHTML=filtered.map(c=>{
    const k=c._setId+':'+c.n;
    const sel=_cbManualSelected.has(k);
    const imgFn=IMG_FNS[c._setId];
    const src=imgFn?imgFn(c.n):'';
    return`<div onclick="cbToggleManual('${c._setId}','${c.n}')" title="${c.name} #${c.n}"
      style="border-radius:6px;overflow:hidden;cursor:pointer;position:relative;
             border:2px solid ${sel?'var(--teal)':'transparent'};
             background:${sel?'rgba(6,214,160,.1)':'var(--surface2)'};transition:all .15s">
      <img src="${src}" alt="${c.n}"
        style="width:100%;display:block;aspect-ratio:2/3;object-fit:cover;
               filter:${sel?'none':'brightness(.5)'}">
      ${sel?'<div style="position:absolute;top:3px;right:3px;width:14px;height:14px;background:var(--teal);border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:7px;color:#000;font-weight:700">✓</div>':''}
      <div style="font-size:7px;text-align:center;padding:2px;color:var(--muted);font-family:\'Space Mono\',monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${c.n}</div>
    </div>`;
  }).join('');
}
function cbToggleManual(setId,n){
  const k=setId+':'+n;
  _cbManualSelected.has(k)?_cbManualSelected.delete(k):_cbManualSelected.add(k);
  cbRenderManual();
  const cnt=document.getElementById('cb-mcount');
  if(cnt)cnt.textContent=_cbManualSelected.size+' selecionadas';
}

async function cbConfirmSave(editId){
  const name=((document.getElementById('cb-name-inp')&&document.getElementById('cb-name-inp').value)||_cbDraft.name||'').trim();
  if(!name){toast('Dê um nome ao fichário!','error');return;}
  const isManual=_cbDraft.filter_config&&_cbDraft.filter_config.type==='manual';
  const payload={
    ...(editId?{id:editId}:{}),
    name,
    emoji:_cbDraft.emoji||'📚',
    layout:_cbDraft.layout||3,
    filter_config:_cbDraft.filter_config||{type:'preset',key:'ilustr_esp_rara'},
    card_ids:isManual
      ?Array.from(_cbManualSelected).map(k=>{const parts=k.split(':');return{set:parts[0],n:parts[1]};})
      :[],
    cover_color:_cbDraft.cover_color||'#a855f7',
  };
  const wantsPin=!!(document.getElementById('cb-pin-inp')&&document.getElementById('cb-pin-inp').checked);
  // 02/11/2026: só fecha o modal se gravou — se falhar, o modal fica aberto com a seleção intacta
  // (saveCustomBinder já avisou o erro) em vez de sumir com o que a pessoa tinha marcado.
  const savedBinder=await saveCustomBinder(payload);
  if(!savedBinder) return;
  closeModal('mcustom');
  const binder=editId
    ?customBinders.find(b=>b.id===editId)
    :customBinders[0];
  // Sincroniza o "fixar na aba" (guardado local, ver toggleBinderPinned) — só
  // mexe se o estado mudou, e só depois de ter o id real (fichário novo só
  // ganha id depois do insert em saveCustomBinder()).
  if(binder){
    const bid=String(binder.id);
    if(wantsPin&&!isBinderPinned(bid)){pinnedBinders.push(bid);savePinnedBinders();}
    else if(!wantsPin&&isBinderPinned(bid)){pinnedBinders=pinnedBinders.filter(x=>x!==bid);savePinnedBinders();}
    renderTabs();
  }
  if(binder)openCustomBinderView(binder);
  else renderCustomBindersHome();
}

/* ═══════════════════════════════════════════════════════════════
   HOME PAGE — CARD ROTATION (top 3 por preço de cada coleção)
   ═══════════════════════════════════════════════════════════════ */
// ── INIT DE HEADER (29/08/2026) ───────────────────────────────────
// Antes esse IIFE também tocava o carrossel "Mega Evolução — Série Atual"
// da antiga pg-home (initHomeRotation + renderHomeSets, removidos junto
// com a página — ver [[project_pagina_inicial_unificada]]). Só sobrou o
// que ainda é usado de verdade fora dela: a busca global do header e o
// subtítulo dinâmico com os sets marcados.
(function(){
  function init(){
    initGlobalSearch();
    updateHsub();
  }
  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

function homeImg(setId,n){
  const legacy={me1:'meg',me2:'me02',me3:'me03',me4:'me04',me5:'me05',me6:'me06'};
  return imgThumb(getBinderImg({n:String(n)},legacy[setId]||setId));
}

function _topCards(id,k){
  const cards=SET_CARDS_MAP[id]?.()||[];
  return [...cards].filter(c=>(c.price||0)>0)
    .sort((a,b)=>b.price-a.price).slice(0,k)
    .map(c=>({n:c.n,name:c.name,price:c.price}));
}

function chaseFor(id){
  const t=_topCards(id,1)[0];
  if(!t)return'';
  const v=t.price>=100?'R$'+Math.round(t.price).toLocaleString('pt-BR'):'R$'+t.price.toFixed(2).replace('.',',');
  return`${t.name} — ${v}`;
}

function _fmtBadge(p){
  if(p>=1000)return'R$ '+Math.round(p).toLocaleString('pt-BR');
  if(p>=100) return'R$ '+p.toFixed(0);
  return'R$ '+p.toFixed(2).replace('.',',');
}

// (29/08/2026: HOME_ROW_SAFETY_MARGIN/_homeRowCardHtml/renderHomeSets/
// _buildRowCardsHtml removidas — só existiam pro carrossel de sets da
// antiga pg-home, eliminada junto com a página de entrada separada.
// homeImg()/_topCards()/chaseFor()/_fmtBadge() acima continuam vivas:
// usadas pelo "Chase" do Dashboard e pela busca global do header.)

// ── HEADER: subtítulo dinâmico ───────────────────────────────────
// 20/08/2026: com muitas coleções marcadas essa linha ficava poluída
// (sigla atrás de sigla sem fim antes de "MASTER SET TRACKER"). Agora
// mostra só as primeiras MAX_HSUB_SETS e resume o resto em "+N" — a
// lista completa continua acessível no title (tooltip ao passar o mouse).
// (MAX_HSUB_SETS foi movida pro topo do arquivo em 21/08/2026 — declará-la
// aqui embaixo causava "Cannot access before initialization" toda vez que
// updateHsub() era chamada no carregamento inicial da página.)
function updateHsub(){
  const el=document.getElementById('hsub-dyn');
  if(!el)return;
  const lbls=myCollections.map(id=>id.toUpperCase()
    .replace('SV8PT5','SV8.5').replace('SV6PT5','SV6.5')
    .replace('SV4PT5','SV4.5').replace('SV3PT5','151'));
  let setsTxt='';
  if(lbls.length){
    const visiveis=lbls.length>MAX_HSUB_SETS?lbls.slice(0,MAX_HSUB_SETS):lbls;
    const resto=lbls.length-visiveis.length;
    setsTxt=visiveis.join(' · ')+(resto>0?` +${resto}`:'')+'  /  ';
  }
  el.textContent=setsTxt+'MASTER SET TRACKER';
  el.title=lbls.length?lbls.join(' · '):'';
}

// ── BUSCA GLOBAL (header) — todos os sets ────────────────────────
function initGlobalSearch(){
  const header=document.querySelector('#pg-app header');
  if(!header||document.getElementById('gsearch'))return;
  const wrap=document.createElement('div');
  wrap.id='gsearch-wrap';
  wrap.innerHTML=`<input id="gsearch" type="search" placeholder="Buscar cartas, sleeves ou Pokémon…  ( / )" aria-label="Buscar cartas, sleeves ou Pokémon" autocomplete="off">
    <div id="gsearch-dd"></div>`;
  const st=header.querySelector('.hstatus');
  header.insertBefore(wrap,st||null);

  const inp=wrap.querySelector('#gsearch'),dd=wrap.querySelector('#gsearch-dd');
  // no celular o atalho de teclado "/" não faz sentido
  try{const mq=matchMedia('(max-width: 640px)');const ph=()=>{inp.placeholder=mq.matches?'Buscar cartas, sleeves ou Pokémon':'Buscar cartas, sleeves ou Pokémon…  ( / )';};ph();mq.addEventListener('change',ph);}catch(e){}
  try{new MutationObserver(()=>{try{gsInjectChecks(dd);}catch(e){}}).observe(dd,{childList:true});}catch(e){}
  let deb=null;
  // Visitante anônimo na Início não recebe o auto-load dos sets SV/legados
  // (ver gate perto de loadLazySets) — a busca global é a única coisa
  // pública que precisa deles, então dispara aqui no primeiro uso.
  inp.addEventListener('focus',()=>{if(typeof loadLazySets==='function')loadLazySets();gsLoadSleeves();},{once:true});
  inp.addEventListener('input',()=>{clearTimeout(deb);deb=setTimeout(run,160);});
  inp.addEventListener('keydown',e=>{if(e.key==='Escape'){dd.style.display='none';inp.blur();}});
  document.addEventListener('keydown',e=>{
    if(e.key==='/'&&!/INPUT|TEXTAREA/.test(document.activeElement?.tagName||'')){e.preventDefault();inp.focus();}
  });
  document.addEventListener('click',e=>{if(!wrap.contains(e.target))dd.style.display='none';});

  function run(){
    const raw=inp.value.trim();
    const q=raw.toLowerCase();
    if(q.length<2){dd.style.display='none';return;}
    const sl=gsSleeveResults(raw);
    const codeResults=searchCardsByCode(raw);
    const out=codeResults
      ? codeResults
      : (()=>{
          const r=[];
          for(const s of SET_CATALOG){
            const cards=SET_CARDS_MAP[s.id]?.()||[];
            for(const c of cards){
              if(c.name.toLowerCase().includes(q)){
                r.push({set:s,c});
                if(r.length>=24)break;
              }
            }
            if(r.length>=24)break;
          }
          return r;
        })();
    const cardsHtml=out.slice(0,sl.any?8:24).map(({set,c})=>`
      <a class="gs-item" href="${gsCardHref(set.id,c.n)}" data-gs-set="${esc(set.id)}" data-gs-n="${esc(String(c.n))}">
        <img loading="lazy" decoding="async" alt="${esc(c.name)} #${esc(c.n)}" src="${imgThumb(homeImg(set.id,c.n))}" onerror="this.style.visibility='hidden'">
        <div class="gs-txt"><div class="gs-name">${esc(c.name)}</div>
        <div class="gs-set">${gsSetIco(set.id)}<span>${esc(set.label.split('—')[0].trim())} · #${esc(c.n)}</span></div></div>
        <div class="gs-price">${c.price?_fmtBadge(c.price):''}</div>
      </a>`).join('');
    if(!out.length&&!sl.any&&!sl.loading){dd.innerHTML='<div class="gs-empty">Nada encontrado em cartas nem em sleeves</div>';dd.style.display='block';return;}
    // "Sleeves com <Pokémon>" vem primeiro: é o atalho para ver todas as sleeves daquele Pokémon
    dd.innerHTML=(out.length?'<div class="gs-sec">Cartas</div>'+cardsHtml:'')+sl.html;
    dd.style.display='block';
    if(sl.loading)gsLoadSleeves().then(()=>{if(inp.value.trim()===raw)run();});
  }
}
// ── busca global: sleeves (17/12/2026) — nome, série e os Pokémon que aparecem na sleeve ──
let GS_SLEEVES=null,GS_SLEEVES_P=null;
function gsLoadSleeves(){
  if(GS_SLEEVES_P||typeof sbClient==='undefined'||!sbClient)return GS_SLEEVES_P||Promise.resolve([]);
  GS_SLEEVES_P=(async()=>{
    const all=[];
    for(let from=0;from<10000;from+=1000){
      const{data,error}=await sbClient.from('sleeves').select('id,name,series,year,image_url,pokemon').eq('status','approved').order('name',{ascending:true}).range(from,from+999);
      if(error){console.warn('[busca] sleeves',error);break;}
      all.push(...(data||[]));
      if(!data||data.length<1000)break;
    }
    GS_SLEEVES=all;return all;
  })();
  return GS_SLEEVES_P;
}
// 18/12/2026: ícone da coleção (mesma imagem do fichário) e link direto para o detalhe da carta
function gsSetIco(id){
  const k=String(id||'').toLowerCase(),ok=k==='cel30'||(typeof LMT_CODES!=='undefined'&&LMT_CODES[k]);
  if(ok)return`<img class="gs-set-ico" src="site-imagens/colecoes/${esc(k)}.png" alt="" loading="lazy" decoding="async" onerror="this.remove()">`;
  // coleções antigas: símbolo oficial da coleção (mesmo servidor das imagens dessas cartas)
  return /^[a-z]+[0-9a-z]*$/.test(k)?`<img class="gs-set-ico gs-set-sym" src="https://images.pokemontcg.io/${esc(k)}/symbol.png" alt="" loading="lazy" decoding="async" onerror="this.remove()">`:'';
}
function gsCardHref(setId,n){return 'fichario-novo.html?carta='+encodeURIComponent(String(n))+'#'+encodeURIComponent(setId);}
function gsNorm(t){return String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();}
function gsSleeveResults(raw){
  if(!GS_SLEEVES){gsLoadSleeves();return{any:false,loading:true,html:'<div class="gs-sec">Sleeves</div><div class="gs-empty">Carregando sleeves…</div>'};}
  const q=gsNorm(raw.trim()),words=q.split(/\s+/).filter(Boolean);
  if(!words.length)return{any:false,loading:false,html:''};
  // Pokémon que batem com o texto (nome exato e começo do nome primeiro)
  const pk={};
  GS_SLEEVES.forEach(s=>(Array.isArray(s.pokemon)?s.pokemon:[]).forEach(n=>{const k=gsNorm(n);if(k.includes(q)){(pk[k]||(pk[k]={name:n,n:0})).n++;}}));
  const pks=Object.keys(pk).sort((a,b)=>(a===q?0:a.startsWith(q)?1:2)-(b===q?0:b.startsWith(q)?1:2)||pk[b].n-pk[a].n).slice(0,3).map(k=>pk[k]);
  const hits=GS_SLEEVES.filter(s=>{const t=gsNorm(s.name+' '+s.series+' '+(Array.isArray(s.pokemon)?s.pokemon.join(' '):''));return words.every(w=>t.includes(w));})
    .sort((a,b)=>(gsNorm(a.name).includes(q)?0:1)-(gsNorm(b.name).includes(q)?0:1)||(b.year||0)-(a.year||0)).slice(0,6);
  if(!pks.length&&!hits.length)return{any:false,loading:false,html:''};
  const pkHtml=pks.map(p=>`<a class="gs-item gs-pk" href="sleeves.html#p=${encodeURIComponent(p.name)}">
      <span class="gs-pk-ico" aria-hidden="true"></span>
      <div class="gs-txt"><div class="gs-name">Sleeves com ${esc(p.name)}</div><div class="gs-set">${p.n} sleeve${p.n===1?'':'s'} em que ${esc(p.name)} aparece</div></div>
      <span class="gs-pk-go" aria-hidden="true">›</span></a>`).join('');
  const slHtml=hits.map(s=>`<a class="gs-item" href="sleeves.html?sleeve=${encodeURIComponent(s.id)}">
      <img loading="lazy" decoding="async" alt="" src="${esc(s.image_url||'')}" onerror="this.style.visibility='hidden'" style="object-fit:contain">
      <div class="gs-txt"><div class="gs-name">${esc(s.name)}</div><div class="gs-set">Sleeve · ${esc(s.series||'')}${s.year?' · '+s.year:''}</div></div></a>`).join('');
  return{any:true,loading:false,pkHtml:pkHtml,html:slHtml?'<div class="gs-sec">Sleeves</div>'+slHtml:''};
}
// Aviso quando uma coleção que era "em breve" passa a estar ativa (1x por navegador). Veio de fichario_melhorias_23jul.js (#18).
// Na 1ª execução só grava a lista atual como referência (não avisa sobre o que já existia).
function checkNewlyActiveSets(){
  try{
    if(typeof SET_META==='undefined'||typeof SET_CATALOG==='undefined')return;
    const seenRaw=localStorage.getItem('fm_seen_active_sets');
    const seen=seenRaw?JSON.parse(seenRaw):null;
    const activeIds=[];
    Object.keys(SET_META).forEach(id=>{if(!SET_META[id].upcoming)activeIds.push(id);});
    SET_CATALOG.forEach(s=>{if(!s.upcoming&&!activeIds.includes(s.id))activeIds.push(s.id);});
    if(seen===null){localStorage.setItem('fm_seen_active_sets',JSON.stringify(activeIds));return;}
    const newOnes=activeIds.filter(id=>!seen.includes(id));
    if(newOnes.length){
      newOnes.forEach(id=>{
        const label=SET_META[id]?.label||SET_CATALOG.find(s=>s.id===id)?.label||id.toUpperCase();
        toast(`${label} já está disponível para colecionar!`);
      });
      localStorage.setItem('fm_seen_active_sets',JSON.stringify(activeIds));
    }
  }catch(e){}
}
document.addEventListener('DOMContentLoaded',()=>setTimeout(checkNewlyActiveSets,1500));

// Selo ✓ (tem todas as versões) / ½ (tem parte) nos resultados da busca global — só aparece se você tem a carta.
// Veio de fichario_melhorias_23jul.js; reaproveita collected/getSlots (mesma fonte do fichário).
function gsInjectChecks(dd){
  if(!dd||typeof getSlots!=='function'||typeof collected==='undefined'||typeof SET_CARDS_MAP==='undefined')return;
  dd.querySelectorAll('.gs-item').forEach(el=>{
    if(el.querySelector('.fm-gs-check'))return;
    const setId=el.dataset.gsSet,n=el.dataset.gsN;
    if(!setId||!n)return;
    const card=(SET_CARDS_MAP[setId]?.()||[]).find(c=>String(parseInt(c.n,10))===String(parseInt(n,10)));
    if(!card)return;
    const slots=getSlots(card,setId);
    if(!slots.length)return;
    const has=s=>collected.has(`${setId}:${card.n}:${s.ver}`);
    if(!slots.some(has))return;
    const all=slots.every(has);
    const chk=document.createElement('div');
    chk.className='fm-gs-check';
    chk.classList.add(all?'is-all':'is-part');
    chk.textContent=all?'Tenho':'Parte';
    chk.title=all?'Você já tem todas as versões dessa carta':'Você tem parte das versões dessa carta';
    el.appendChild(chk);
  });
}
function gsGo(setId,n){
  const dd=document.getElementById('gsearch-dd');if(dd)dd.style.display='none';
  const ficTab=[...document.querySelectorAll('.tabs .tab')].find(t=>(t.getAttribute('onclick')||'').includes("'fichario'"));
  if(typeof go==='function'&&ficTab)go('fichario',ficTab);
  switchSet(setId,null);
  const cards=SET_CARDS_MAP[setId]?.()||[];
  const card=cards.find(c=>String(parseInt(c.n))===String(parseInt(n)));
  const bs=document.getElementById('bsrch');
  if(bs&&card){bs.value=card.name;renderBinder();}
}

// ── EVOLUÇÃO MENSAL (dash) ───────────────────────────────────────
function renderEvolucao(){
  const el=document.getElementById('chart-evolucao');
  if(!el)return;
  if(!purchases.length){el.innerHTML='<div style="color:var(--muted);font-size:11px">Sem compras registradas ainda.</div>';return;}
  const MESES={jan:0,fev:1,mar:2,abr:3,mai:4,jun:5,jul:6,ago:7,set:8,out:9,nov:10,dez:11};
  const byMonth={};
  purchases.forEach(p=>{
    const k=(p.date||'').slice(0,7);if(!k)return;
    (byMonth[k]=byMonth[k]||{inv:0,pull:0}).inv+=Number(p.price)||0;
  });
  // pulls: tenta extrair "dd mmm" do lote; ano = ano de compra mais próximo.
  // CORRIGIDO 27/07/2026: cartas cujo lote não batia com o regex eram
  // simplesmente ignoradas (return sem somar nada) — o "Valor tirado" (accP)
  // deste gráfico ficava menor que o KPI "💎 Valor Tirado" da aba Gastos
  // (que soma pulledCards inteiro, sem depender de parse de texto). Agora
  // toda carta sem match cai no bucket "sem data", então accP sempre bate
  // com o total real.
  const anos=[...new Set(purchases.map(p=>(p.date||'').slice(0,4)).filter(Boolean))];
  const SEM_DATA='9999-00';
  // CORRIGIDO 02/08/2026: antes só existia o parse por regex do texto livre
  // `lote` — que quebra pra qualquer carta cujo lote não siga o padrão
  // "dd mmm" (ex: cartas adicionadas manualmente via addCard(), com lote
  // digitado à mão). Cartas que vieram de uma compra real (saveBinderModal,
  // saveBoosterOpening) já guardam `purchase_id` — usar a data real da
  // compra primeiro, só cair pro parse de texto (e depois "sem data") quando
  // não há purchase_id associado.
  const purchaseById={};
  purchases.forEach(p=>{purchaseById[p.id]=p;});
  pulledCards.forEach(c=>{
    const linked=c.purchase_id!=null?purchaseById[c.purchase_id]:null;
    let k;
    if(linked&&linked.date){
      k=linked.date.slice(0,7);
    }else{
      const m=(c.lote||'').toLowerCase().match(/(\d{1,2})\s*(?:de\s*)?([a-zç]{3})/);
      if(m&&m[2]in MESES){
        const mm=String(MESES[m[2]]+1).padStart(2,'0');
        k=(anos.find(a=>byMonth[`${a}-${mm}`])||anos[anos.length-1]||new Date().getFullYear())+'-'+mm;
      }else{
        k=SEM_DATA;
      }
    }
    (byMonth[k]=byMonth[k]||{inv:0,pull:0}).pull+=Number(c.price)||0;
  });
  const keys=Object.keys(byMonth).sort();
  const maxV=Math.max(...keys.map(k=>Math.max(byMonth[k].inv,byMonth[k].pull)),1);
  let accI=0,accP=0;
  el.innerHTML=keys.map(k=>{
    const{inv,pull}=byMonth[k];accI+=inv;accP+=pull;
    const lbl=k===SEM_DATA?'sem data':new Date(k+'-15T12:00:00').toLocaleDateString('pt-BR',{month:'short',year:'2-digit'});
    return (k===SEM_DATA&&inv===0?'':barHTML(lbl,inv,maxV,'var(--accent)','R$'+fmtR(inv)))+
           (pull>0?barHTML('↳ pulls',pull,maxV,'var(--teal)','R$'+fmtR(pull)):'');
  }).join('')+
  `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border);font-family:'Space Mono',monospace;font-size:11px;display:flex;gap:18px;flex-wrap:wrap">
    <span>Investido: <b style="color:var(--accent)">R$${fmtR(accI)}</b></span>
    <span>Valor tirado: <b style="color:var(--teal)">R$${fmtR(accP)}</b></span>
    <span>ROI: <b style="color:${accP>=accI?'var(--teal)':'var(--gold)'}">${accI>0?((accP/accI-1)*100).toFixed(0):0}%</b></span>
  </div>`;
}

// ── EVOLUÇÃO DO PATRIMÔNIO (snapshot diário via value_history) ────
// Os dados vêm de scripts/snapshot_value.js, rodado 1x/dia via GitHub
// Actions — não há gravação client-side aqui, só leitura.
let _ptDays=(function(){try{const raw=localStorage.getItem('dash_pt_days');if(raw===null)return 90;const v=+raw;return [30,90,0].indexOf(v)>=0?v:90;}catch(e){return 90;}})();
function setPtDays(d){_ptDays=d;try{localStorage.setItem('dash_pt_days',String(d));}catch(e){}renderPatrimonio();}
// 22/12/2026: o que o gráfico soma — tudo (cada carta uma vez), só coleções, só Pokédex ou só personalizados.
// Registros antigos (antes de 23/12/2026) só têm o total, que era só das coleções.
let _ptScope=(function(){try{const v=localStorage.getItem('dash_pt_scope');return ['tudo','col','dex','cb'].indexOf(v)>=0?v:'tudo';}catch(e){return 'tudo';}})();
function setPtScope(v){_ptScope=v;try{localStorage.setItem('dash_pt_scope',v);}catch(e){}renderPatrimonio();}
function ptVal(r){
  const t=Number(r.total_value)||0;
  if(_ptScope==='col')return r.val_col!=null?Number(r.val_col):t;
  if(_ptScope==='dex')return Number(r.val_dex)||0;
  if(_ptScope==='cb')return Number(r.val_cb)||0;
  return t;
}
// hoje: o Dashboard calcula na hora (dash_extra.js) e o gráfico mostra esse ponto até a gravação da noite
function ptRows(){
  const rows=(valueHistory||[]).slice(), live=window._dashLive;
  if(live&&live.date){const i=rows.findIndex(r=>r.date===live.date); const row={date:live.date,total_value:live.total,val_col:live.col,val_dex:live.dex,val_cb:live.cb,_live:1}; if(i>=0)rows[i]=row; else if(!rows.length||rows[rows.length-1].date<live.date)rows.push(row);}
  return rows;
}
function ptNice(v){ if(v<=0)return 1; const p=Math.pow(10,Math.floor(Math.log10(v))),m=v/p; return (m<=1?1:m<=2?2:m<=2.5?2.5:m<=5?5:10)*p; }
function renderPatrimonio(){
  // 18/12/2026 (2ª versão): período 30/90 dias/tudo, eixo do tempo pelas datas reais (dias sem registro não
  // "encolhem" o gráfico), eixo de valor começando no zero com números redondos, maior valor marcado, quadro com a
  // mudança em relação ao registro anterior e tabela. Dados: value_history (um registro por dia, à noite).
  const el=document.getElementById('chart-patrimonio');
  if(!el)return;
  const VH=ptRows();
  const scopes=[['tudo','Tudo'],['col','Coleções'],['dex','Pokédex'],['cb','Personalizados']].map(([v,l])=>`<button type="button" class="pt-chip${_ptScope===v?' on':''}" onclick="setPtScope('${v}')">${l}</button>`).join('');
  if(!VH||VH.length<2){
    el.innerHTML='<div class="dsh-none">Ainda sem histórico suficiente. O valor da coleção é registrado uma vez por dia, à noite. Volte amanhã.</div>';
    return;
  }
  const DAY=864e5, t=d=>new Date(d+'T12:00:00').getTime();
  const lastT=t(VH[VH.length-1].date);
  let rows=_ptDays?VH.filter(v=>t(v.date)>lastT-_ptDays*DAY):VH.slice();
  if(rows.length<2)rows=VH.slice(-2);
  const n=rows.length, vals=rows.map(ptVal), ts=rows.map(v=>t(v.date));
  const W=760,H=240,L=64,R=18,T=22,B=28;
  const t0=ts[0],t1=ts[n-1]||t0+DAY;
  const maxRaw=Math.max(...vals), step=ptNice(maxRaw/4), maxV=step*Math.ceil(maxRaw/step||1);
  const x=tt=>L+((tt-t0)/((t1-t0)||1))*(W-L-R), y=v=>T+(1-v/maxV)*(H-T-B);
  const brl=v=>'R$'+Math.round(v).toLocaleString('pt-BR');
  let grid='';
  for(let v=0;v<=maxV+1e-6;v+=step){const yy=y(v).toFixed(1);
    grid+=`<line class="pt-grid" x1="${L}" x2="${W-R}" y1="${yy}" y2="${yy}"/><text class="pt-ax" x="${L-8}" y="${+yy+3.5}" text-anchor="end">${brl(v)}</text>`;}
  const dl=(d,o)=>new Date(d+'T12:00:00').toLocaleDateString('pt-BR',o);
  const span=(t1-t0)/DAY, nt=Math.min(6,Math.max(2,Math.round(span/7)+1)); let xl='';
  for(let k=0;k<nt;k++){const tt=t0+(t1-t0)*k/(nt-1), d=new Date(tt).toISOString().slice(0,10);
    xl+=`<text class="pt-ax" x="${x(tt).toFixed(1)}" y="${H-8}" text-anchor="${k===0?'start':k===nt-1?'end':'middle'}">${dl(d,{day:'2-digit',month:'short'})}</text>`;}
  const d=vals.map((v,i)=>(i?'L':'M')+x(ts[i]).toFixed(1)+' '+y(v).toFixed(1)).join(' ');
  const last=vals[n-1],first=vals[0],delta=last-first,deltaPct=first>0?delta/first*100:0;
  const iMax=vals.indexOf(maxRaw), iMin=vals.indexOf(Math.min(...vals));
  const sign=v=>(v>=0?'+':'−'), pctTxt=v=>Math.abs(v).toFixed(1).replace('.',',')+'%';
  const mx=x(ts[iMax]),my=y(maxRaw), lblRight=mx<W-150;
  const chips=[[30,'30 dias'],[90,'90 dias'],[0,'Tudo']].map(([v,l])=>`<button type="button" class="pt-chip${_ptDays===v?' on':''}" onclick="setPtDays(${v})">${l}</button>`).join('');
  const table=rows.slice().reverse().map((r,j)=>{const i=n-1-j,ch=i>0?vals[i]-vals[i-1]:null;
    return `<tr><td>${dl(r.date,{day:'2-digit',month:'2-digit',year:'numeric'})}</td><td>R$${fmtR(vals[i])}</td><td class="${ch==null?'':ch>=0?'dsh-ok':'dsh-bad'}">${ch==null||Math.abs(ch)<.005?'—':sign(ch)+'R$'+fmtR(Math.abs(ch))}</td></tr>`;}).join('');
  el.innerHTML=`
    <div class="pt-head">
      <div class="pt-sum">
        <div><small>Valor atual${rows[n-1]._live?' (agora)':''}</small><b>R$${fmtR(last)}</b></div>
        <div><small>Variação ${_ptDays?'em '+_ptDays+' dias':'desde o início'}</small><b class="${delta>=0?'dsh-ok':'dsh-bad'}">${sign(delta)}R$${fmtR(Math.abs(delta))} ${first>0?`<span>(${sign(deltaPct)}${pctTxt(deltaPct)})</span>`:''}</b></div>
        <div><small>Maior valor</small><b>R$${fmtR(maxRaw)} <span>${dl(rows[iMax].date,{day:'2-digit',month:'short'})}</span></b></div>
        <div><small>Menor valor</small><b>R$${fmtR(vals[iMin])} <span>${dl(rows[iMin].date,{day:'2-digit',month:'short'})}</span></b></div>
      </div>
      <div class="pt-chipcol"><div class="pt-chips" role="group" aria-label="O que o gráfico soma">${scopes}</div><div class="pt-chips" role="group" aria-label="Período">${chips}</div></div>
    </div>
    ${_ptScope==='tudo'?'':`<div class="pt-note">${_ptScope==='col'?'Só as cartas marcadas nas coleções.':_ptScope==='dex'?'Só as cartas marcadas nas Pokédex (mesmo as que também estão nas coleções).':'Só as cartas marcadas nos fichários personalizados (mesmo as que também estão nas coleções).'} Pokédex e personalizados entram no registro diário a partir de 23/12/2026.</div>`}
    <div class="pt-plot">
      <svg class="pt-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução do valor da coleção">
        ${grid}
        <path class="pt-area" d="${d} L${x(t1).toFixed(1)} ${y(0)} L${x(t0).toFixed(1)} ${y(0)} Z"/>
        <path class="pt-line" d="${d}"/>
        ${iMax!==n-1?`<circle class="pt-max" cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="4"/><text class="pt-maxlbl" x="${(mx+(lblRight?8:-8)).toFixed(1)}" y="${(my+4).toFixed(1)}" text-anchor="${lblRight?'start':'end'}">maior: R$${fmtR(maxRaw)}</text>`:''}
        <circle class="pt-end" cx="${x(t1).toFixed(1)}" cy="${y(last).toFixed(1)}" r="4.5"/>
        ${xl}
        <line class="pt-cross" x1="0" x2="0" y1="${T}" y2="${H-B}" style="display:none"/>
        <circle class="pt-dot" r="5" style="display:none"/>
        <rect class="pt-hit" x="${L}" y="0" width="${W-L-R}" height="${H}"/>
      </svg>
      <div class="pt-tip" hidden></div>
    </div>
    <details class="pt-table"><summary>Ver tabela</summary><div class="pt-table-wrap"><table><thead><tr><th>Dia</th><th>Valor</th><th>Mudança</th></tr></thead><tbody>${table}</tbody></table></div></details>`;
  const plot=el.querySelector('.pt-plot'),svg=el.querySelector('.pt-svg'),hit=el.querySelector('.pt-hit'),cross=el.querySelector('.pt-cross'),dot=el.querySelector('.pt-dot'),tip=el.querySelector('.pt-tip');
  function show(ev){
    const pt=svg.createSVGPoint();pt.x=ev.clientX;pt.y=ev.clientY;const p=pt.matrixTransform(svg.getScreenCTM().inverse());
    const tt=t0+(p.x-L)/(W-L-R)*(t1-t0); let i=0,best=Infinity; ts.forEach((v,k)=>{const dd=Math.abs(v-tt);if(dd<best){best=dd;i=k;}});
    const xi=x(ts[i]),yi=y(vals[i]);
    cross.setAttribute('x1',xi);cross.setAttribute('x2',xi);cross.style.display='';dot.setAttribute('cx',xi);dot.setAttribute('cy',yi);dot.style.display='';
    const wd=dl(rows[i].date,{weekday:'long',day:'2-digit',month:'long'}), ch=i>0?vals[i]-vals[i-1]:null;
    tip.innerHTML=`<div class="pt-tip-d">${wd.charAt(0).toUpperCase()+wd.slice(1)}</div><b>R$${fmtR(vals[i])}</b>`+
      (ch!=null&&Math.abs(ch)>=.005?`<div class="pt-tip-c ${ch>=0?'dsh-ok':'dsh-bad'}">${sign(ch)}R$${fmtR(Math.abs(ch))} no dia</div>`:'');
    tip.hidden=false;
    const bw=plot.getBoundingClientRect().width,px=xi/W*bw,tw=tip.offsetWidth;
    tip.style.left=Math.max(0,Math.min(bw-tw,px+(px>bw/2?-tw-12:12)))+'px';
  }
  function hide(){cross.style.display='none';dot.style.display='none';tip.hidden=true;}
  hit.addEventListener('pointermove',show);hit.addEventListener('pointerdown',show);hit.addEventListener('pointerleave',hide);
}

// ── COMPARTILHAMENTO PÚBLICO DE FICHÁRIO (link + QR code) ─────────
let _shareCustomBinder=null; // {id,name,card_ids} quando compartilhando um fichário personalizado

// Compartilhar um fichário personalizado específico (chamado pelo botão 🔗 no card dele)
function shareCustomBinderPrompt(binder){
  if(!uid()){ alert('Faça login para gerar um link de compartilhamento.'); return; }
  const cards=getBinderCards(binder);
  if(!cards.length){ alert('Este fichário ainda não tem cartas — adicione cartas antes de compartilhar.'); return; }
  let refs=cards.map(c=>({set:c._setId,n:c.n}));
  // 16/11/2026 (André: "o link da pokedex só mostra as cartas que eu tenho, não vem com os placeholders"):
  // Master Set/Pokédex tem vagas SEM carta escolhida (arte neutra do Pokémon) — antes só as vagas preenchidas
  // entravam no snapshot. Agora todas as espécies da faixa entram, na ordem da Pokédex; a vaga vazia vira
  // {dex,name,empty:true} e é desenhada como placeholder na página compartilhada. Links já gerados não mudam.
  const _cfg=binder.filter_config||{};
  if(_cfg.type==='masterdex'&&typeof POKEDEX_NACIONAL!=='undefined'){
    const from=_cfg.dexFrom||1, to=_cfg.dexTo||POKEDEX_NACIONAL.length, byDex={};
    cards.forEach(c=>{ byDex[c._dex]=c; });
    refs=[];
    POKEDEX_NACIONAL.forEach(sp=>{
      if(sp.dex<from||sp.dex>to) return;
      const c=byDex[sp.dex];
      refs.push(c?{set:c._setId,n:c.n,dex:sp.dex}:{dex:sp.dex,name:sp.name,empty:true});
    });
  }
  _shareCustomBinder={ id:binder.id, name:binder.name, card_ids: refs };
  const modeRow=document.getElementById('share-mode-row'); if(modeRow) modeRow.style.display='none';
  const lbl=document.getElementById('share-set-label'); if(lbl) lbl.textContent=binder.name;
  const urlInp=document.getElementById('share-url'); if(urlInp) urlInp.value='';
  const qr=document.getElementById('share-qr'); if(qr){ const ctx=qr.getContext&&qr.getContext('2d'); if(ctx) ctx.clearRect(0,0,qr.width,qr.height); }
  document.getElementById('mshare').classList.add('open');
}

async function generateShareLink(){
  const btn=document.getElementById('share-gen-btn');
  const isCustom=!!_shareCustomBinder;
  const modeSel=document.getElementById('share-mode');
  const view_mode=isCustom?'grid':((modeSel&&modeSel.value==='binder')?'binder':'grid');
  const layout=ficBinderSize||3;
  if(btn){btn.disabled=true;btn.textContent='Gerando...';}
  try{
    const payload=isCustom
      ? {user_id:uid(), view_mode:'grid', layout, card_ids:_shareCustomBinder.card_ids, binder_name:_shareCustomBinder.name}
      : {user_id:uid(), set_key:currentSet, view_mode, layout};
    const{data,error}=await sbClient.from('binder_shares')
      .insert(payload)
      .select('token').single();
    if(error||!data){ alert('Erro ao gerar link. Verifique se rodou o SQL binder_shares_setup.sql (e a migração de card_ids) no Supabase.'); return; }
    const url=`${location.origin}${location.pathname}?share=${data.token}`;
    const urlInp=document.getElementById('share-url'); if(urlInp) urlInp.value=url;
    const qr=document.getElementById('share-qr');
    if(qr && window.QRCode){
      QRCode.toCanvas(qr, url, {width:220,margin:1,color:{dark:'#24211c',light:'#ffffff'}}, err=>{ if(err) console.error(err); });
    }
  }catch(e){ console.error(e); alert('Erro ao gerar link.'); }
  finally{ if(btn){btn.disabled=false;btn.textContent='🔗 Gerar Link e QR Code';} }
}

function copyShareUrl(){
  const inp=document.getElementById('share-url');
  if(!inp||!inp.value) return;
  inp.select(); inp.setSelectionRange(0,99999);
  try{ document.execCommand('copy'); }catch(e){}
  if(navigator.clipboard) navigator.clipboard.writeText(inp.value).catch(()=>{});
  const btn=document.getElementById('share-copy-btn');
  if(btn){ const old=btn.textContent; btn.textContent='Copiado ✓'; setTimeout(()=>btn.textContent=old,1500); }
}

// ═══════════════════════════════════════════════════════════════════
// LAZY LOAD DOS SETS PESADOS — auditoria 03/08/2026
// ═══════════════════════════════════════════════════════════════════
// Os 23 arquivos abaixo (~2,2 MB, sets SV + legados) NÃO carregam mais no
// boot (ver comentário no index.html). São injetados aqui depois do
// window.load, em paralelo, e quando TODOS chegam:
//   1. registra os sets legados em SET_CARDS_MAP/SET_CATALOG (mesmo código
//      que antes rodava no parse do app.js);
//   2. re-renderiza home/dashboard/fichário pra incluir os dados novos.
// Enquanto isso o site funciona 100% com os sets ME (uso diário) — os
// consumidores de SET_CARDS_MAP são todos guarded (typeof/?.()||[]).
const LAZY_SET_SCRIPTS=[
  'cards/cards_sv1.js','cards/cards_sv2.js','cards/cards_sv3.js','cards/cards_sv3pt5.js',
  'cards/cards_sv4.js','cards/cards_sv4pt5.js','cards/cards_sv5.js','cards/cards_sv6.js',
  'cards/cards_sv6pt5.js','cards/cards_sv7.js','cards/cards_sv8.js','cards/cards_sv8pt5.js',
  'cards/cards_sv9.js','cards/cards_sv10.js','cards/cards_zsv10pt5.js','cards/cards_zsv10pt5_cn.js','cards/cards_rsv10pt5.js','cards/cards_rsv10pt5_cn.js','cards/cards_svp.js','cards/cards_pgo.js',
  'legacy_swsh.js','legacy_sm.js','legacy_xy.js','legacy_bw.js',
  'legacy_hgss.js','legacy_dp.js','legacy_ex.js','legacy_classic.js',
];
let _lazySetsLoaded=false,_lazySetsLoading=false;

function _registerLazySets(){
  // Idêntico ao registro que roda no parse (linhas ~828/873) — mas agora os
  // LEGACY_SETS só existem depois do lazy load, então registra de novo aqui.
  (window.LEGACY_SETS||[]).forEach(ls=>{
    if(!SET_CARDS_MAP[ls.id])SET_CARDS_MAP[ls.id]=()=>ls.data;
  });
  (window.LEGACY_SETS||[]).forEach(ls=>{
    if(SET_CATALOG.some(s=>s.id===ls.id))return;
    SET_CATALOG.push({id:ls.id,label:ls.label,emoji:ls.emoji,cards:ls.cards,color:ls.color,series:ls.series});
  });
}

function loadLazySets(){
  if(_lazySetsLoaded||_lazySetsLoading)return;
  _lazySetsLoading=true;
  let pending=LAZY_SET_SCRIPTS.length;
  const done=()=>{
    if(--pending>0)return;
    _lazySetsLoaded=true;_lazySetsLoading=false;
    _registerLazySets();
    // Re-renderiza o que depende dos dados novos (tudo guarded).
    // (29/08/2026: o listener de 'lazy-sets-loaded' que religava o
    // carrossel da antiga pg-home foi removido junto com ela — o dispatch
    // abaixo ficou sem ouvinte, inofensivo, deixado por segurança caso
    // algo volte a escutar esse evento no futuro.)
    try{
      if(currentUser){
        if(typeof renderDash==='function')renderDash();
        if(typeof updateDashProgress==='function')updateDashProgress();
        // Se o usuário já estava com o fichário aberto num set SV/legado
        // (renderizado vazio), redesenha agora com os dados na mão.
        const fic=document.getElementById('fichario');
        if(fic&&fic.classList.contains('active')){
          if(currentSet==='__custom__'&&typeof renderCustomBindersHome==='function')renderCustomBindersHome();
          else if(typeof renderBinder==='function')renderBinder();
        }
      }
    }catch(e){console.error('lazy rerender',e);}
    document.dispatchEvent(new CustomEvent('lazy-sets-loaded'));
  };
  LAZY_SET_SCRIPTS.forEach(src=>{
    const s=document.createElement('script');
    s.src=src;s.async=true;
    s.onload=done;
    s.onerror=()=>{console.error('lazy set falhou:',src);done();};
    document.body.appendChild(s);
  });
}

// Dispara depois do load + folga, sem atrapalhar o primeiro paint — mas só
// automático pra quem já tem sessão (currentUser) ou tá vendo um fichário
// compartilhado (shareMode): são os únicos casos que HOJE mesmo vão pedir
// esses dados (Dashboard/Fichário exigem login — PUBLIC_TABS só tem
// 'inicio' — ver tabRequiresAuth). Visitante anônimo na Início não paga
// os ~2,2MB à toa; se ele usar a busca global, o próprio input dispara
// (ver initGlobalSearch). Login chegando depois também dispara sozinho
// (ver onAuthStateChange). Auditoria 04/09/2026.
function _autoLoadLazySetsIfNeeded(){
  if(shareMode||currentUser)loadLazySets();
}
if(document.readyState==='complete'){
  setTimeout(_autoLoadLazySetsIfNeeded,600);
}else{
  window.addEventListener('load',()=>setTimeout(_autoLoadLazySetsIfNeeded,600));
}

// ── Header compacto no scroll (mobile) — auditoria 03/08/2026 ──────
// Em telas pequenas o header (logo + badge + busca) ocupava ~1/3 da tela.
// Depois de 60px de scroll ele colapsa (CSS .hdr-compact, só <=768px).
(function(){
  let _hdrTick=false;
  function _updHdr(){
    _hdrTick=false;
    const hdr=document.querySelector('#pg-app header');
    if(!hdr)return;
    hdr.classList.toggle('hdr-compact',window.scrollY>60);
  }
  window.addEventListener('scroll',()=>{
    if(_hdrTick)return;
    _hdrTick=true;
    requestAnimationFrame(_updHdr);
  },{passive:true});
})();

// ================================================================
// MEU PERFIL — nome + endereço + WhatsApp (28/08/2026)
// Pedido do Eduardo: reaproveitar em qualquer lugar do site (leilão,
// rifa, o que vier depois) em vez de cada feature pedir nome/endereço
// avulso. Mesma tabela user_addresses de sempre (o leilão já usa ela
// pra endereço de entrega + WhatsApp) — só ganhou a coluna full_name
// (ver rifa_setup.sql seção 14). Fica em app.js (carrega antes de
// leilao.js/rifa.js) pra qualquer um dos dois poder chamar.
// ================================================================
let userProfile=null;
let _profileAfterSaveCb=null;

async function loadUserProfile(){
  if(!uid()){userProfile=null;return;}
  const{data,error}=await sbClient.from('user_addresses').select('*').eq('user_id',uid()).maybeSingle();
  if(error){console.error('[perfil] loadUserProfile',error);return;}
  userProfile=data||null;
}

function userProfileComplete(p){
  return!!(p&&p.full_name&&p.whatsapp);
}

// callback (opcional) roda depois que o perfil é salvo com sucesso —
// pra quem abriu o modal no meio de outro fluxo (ex: participar de rifa)
// continuar de onde parou sem precisar clicar de novo em nada.
function openProfileModal(callback){
  _profileAfterSaveCb=typeof callback==='function'?callback:null;
  fillProfileForm();
  if(typeof openModal==='function')openModal('perfil-ov');
}

function fillProfileForm(){
  const map={'perfil-cep':'cep','perfil-logradouro':'logradouro','perfil-numero':'numero','perfil-bairro':'bairro','perfil-cidade':'cidade','perfil-uf':'uf'};
  Object.keys(map).forEach(id=>{const el=document.getElementById(id);if(el)el.value=userProfile?.[map[id]]||'';});
  const nEl=document.getElementById('perfil-nome');
  if(nEl)nEl.value=userProfile?.full_name||'';
  const wEl=document.getElementById('perfil-whatsapp');
  if(wEl)wEl.value=typeof aucPhoneMask==='function'?aucPhoneMask(userProfile?.whatsapp||''):(userProfile?.whatsapp||'');
  const statusEl=document.getElementById('perfil-status');
  if(statusEl)statusEl.textContent='';
}

async function saveUserProfile(){
  if(!uid())return;
  const statusEl=document.getElementById('perfil-status');
  const fullName=(document.getElementById('perfil-nome')?.value||'').trim();
  const cep=(document.getElementById('perfil-cep')?.value||'').trim();
  const logradouro=(document.getElementById('perfil-logradouro')?.value||'').trim();
  const numero=(document.getElementById('perfil-numero')?.value||'').trim();
  const bairro=(document.getElementById('perfil-bairro')?.value||'').trim();
  const cidade=(document.getElementById('perfil-cidade')?.value||'').trim();
  const uf=document.getElementById('perfil-uf')?.value||'';
  const whatsappRaw=document.getElementById('perfil-whatsapp')?.value||'';
  const whatsappDigits=typeof aucPhoneDigits==='function'?aucPhoneDigits(whatsappRaw):whatsappRaw.replace(/\D/g,'');

  if(!fullName){if(statusEl)statusEl.textContent='Informe seu nome completo.';return;}
  if(whatsappDigits.length!==10&&whatsappDigits.length!==11){
    if(statusEl)statusEl.textContent='Informe um WhatsApp válido, com DDD — ex: (85) 98888-7777.';
    return;
  }
  const whatsapp=typeof aucPhoneMask==='function'?aucPhoneMask(whatsappDigits):whatsappDigits;

  if(statusEl)statusEl.textContent='Salvando...';
  const{data,error}=await sbClient.from('user_addresses')
    .upsert({user_id:uid(),full_name:fullName,cep:cep||null,logradouro:logradouro||null,numero:numero||null,bairro:bairro||null,cidade:cidade||null,uf:uf||null,whatsapp,updated_at:new Date().toISOString()},{onConflict:'user_id'})
    .select();
  if(error){
    console.error('[perfil] saveUserProfile',error);
    if(statusEl)statusEl.textContent='Erro ao salvar. Verifique se rodou rifa_setup.sql (seção 14) no Supabase.';
    return;
  }
  userProfile=Array.isArray(data)?data[0]:userProfile;
  if(typeof aucAddress!=='undefined')aucAddress=userProfile; // mesmo dado, mantém o leilão sincronizado também
  if(statusEl)statusEl.textContent='✓ Perfil salvo.';
  if(typeof setStatus==='function')setStatus('Perfil salvo','ok');
  if(typeof closeModal==='function')closeModal('perfil-ov');
  const cb=_profileAfterSaveCb;
  _profileAfterSaveCb=null;
  if(cb)cb();
}


// 17/10/2026: cartões do Dashboard (KPIs, painéis de coleção, destaques) são <div onclick>; role=link + tabindex=0 os
// deixam focáveis, e aqui Enter/Espaço dispara o mesmo clique do mouse.
document.addEventListener('keydown',function(e){
  if(e.key!=='Enter'&&e.key!==' ')return;
  const el=e.target;
  if(!el||!el.matches||!el.matches('.panel-link[tabindex],.kpi[tabindex],.pc[tabindex]'))return;
  e.preventDefault();el.click();
});
