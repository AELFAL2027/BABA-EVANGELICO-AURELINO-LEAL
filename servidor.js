// Servidor local do Baba Evangélico. Node 18+, sem dependências.
// Uso: node servidor.js  (porta 3001, variável PORT)
const http=require('http');const https=require('https');
const fs=require('fs');const path=require('path');const crypto=require('crypto');
const PORTA=Number(process.env.PORT)||3001;
const ARQUIVO=process.env.DADOS||path.join(__dirname,'dados-servidor.json');
const APP=path.join(__dirname,'baba-evangelico.html');
let banco={usuarios:[],estado:null,revisao:0,segredo:crypto.randomBytes(32).toString('hex')};
try{banco=Object.assign(banco,JSON.parse(fs.readFileSync(ARQUIVO,'utf8')));}catch(e){}
function gravar(){fs.mkdirSync(path.dirname(ARQUIVO),{recursive:true});
  try{const dia=new Date().toISOString().slice(0,10);const dir=path.join(path.dirname(ARQUIVO),'backups');
  fs.mkdirSync(dir,{recursive:true});const arq=path.join(dir,'backup-'+dia+'.json');
  if(!fs.existsSync(arq))fs.writeFileSync(arq,JSON.stringify(banco));
  const lista=fs.readdirSync(dir).filter(x=>x.startsWith('backup-')).sort();
  while(lista.length>20)fs.unlinkSync(path.join(dir,lista.shift()));}catch(e){}
  const tmp=ARQUIVO+'.tmp';fs.writeFileSync(tmp,JSON.stringify(banco));fs.renameSync(tmp,ARQUIVO);}
function hashSenha(senha,salt){return crypto.scryptSync(senha,salt,64).toString('hex');}

function tokenDispositivo(socio){
  socio.dispositivos=socio.dispositivos||[];
  const token=crypto.randomBytes(24).toString('hex');
  socio.dispositivos.push({hash:hashSenha(token,socio.id),criado:new Date().toISOString()});
  socio.dispositivos=socio.dispositivos.slice(-3);
  return token;
}
function dispositivoValido(socio,token){
  return !!(socio&&token&&(socio.dispositivos||[]).some(d=>d.hash===hashSenha(String(token),socio.id)));
}

function tokenDe(usuario){
  const corpo=Buffer.from(JSON.stringify({nome:usuario.nome,papel:usuario.papel,
    exp:Date.now()+7*24*3600*1000})).toString('base64url');
  const assinatura=crypto.createHmac('sha256',banco.segredo).update(corpo).digest('base64url');
  return corpo+'.'+assinatura;
}
function usuarioDoToken(req){
  const cab=req.headers.authorization||'';
  const token=cab.replace(/^Bearer /,'');
  const partes=token.split('.');
  if(partes.length!==2)return null;
  const esperado=crypto.createHmac('sha256',banco.segredo).update(partes[0]).digest('base64url');
  if(esperado!==partes[1])return null;
  try{const dados=JSON.parse(Buffer.from(partes[0],'base64url').toString());
    if(dados.exp<Date.now())return null;return dados;}catch(e){return null;}
}
function responder(res,status,objeto){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',
    'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type,Authorization',
    'Access-Control-Allow-Methods':'GET,PUT,POST,OPTIONS'});
  res.end(JSON.stringify(objeto));
}
function lerCorpo(req){return new Promise((resolve)=>{
  let texto='';req.on('data',c=>texto+=c);req.on('end',()=>{
    try{resolve(JSON.parse(texto||'{}'));}catch(e){resolve({});}});});}
const manipulador=async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(req.method==='OPTIONS'){responder(res,200,{});return;}
  if(url.pathname==='/'||url.pathname==='/baba-evangelico.html'){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    res.end(fs.readFileSync(APP));return;
  }
  if(url.pathname==='/manifest.webmanifest'){
    res.writeHead(200,{'Content-Type':'application/manifest+json'});
    res.end(JSON.stringify({name:'Baba Evangélico',short_name:'Baba',start_url:'/',
      display:'standalone',background_color:'#f3f6f3',theme_color:'#14532d',icons:[]}));return;
  }
  if(url.pathname==='/sw.js'){
    res.writeHead(200,{'Content-Type':'text/javascript'});
    res.end("self.addEventListener('fetch',function(e){e.respondWith(fetch(e.request).catch(function(){return caches.match('/');}));});"+
      "self.addEventListener('install',function(e){e.waitUntil(caches.open('baba-v1').then(function(c){return c.add('/');}));});");return;
  }
  if(url.pathname==='/placar'){
    const p=(banco.estado&&banco.estado.placarAoVivo)||{};
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    res.end('<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">'+
      '<meta name="viewport" content="width=device-width,initial-scale=1">'+
      '<meta http-equiv="refresh" content="15"><title>Placar ao vivo, Baba Evangélico</title></head>'+
      '<body style="font-family:Arial;text-align:center;background:#14532d;color:#fff;padding:40px 16px">'+
      '<h1>Baba Evangélico</h1><p style="font-size:1.2rem">Placar ao vivo</p>'+
      '<p style="font-size:3rem;font-weight:bold">Bayern '+(p.bayern||0)+' x '+(p.borussia||0)+' Borussia</p>'+
      ((p.eventos||[]).map(e=>'<p>'+String(e).replace(/</g,'&lt;')+'</p>').join(''))+
      '<p>Atualiza sozinho a cada 15 segundos.</p></body></html>');return;
  }
  
  if(url.pathname.startsWith('/votar/')){
    const codigo=decodeURIComponent(url.pathname.slice(7));
    const votacao=banco.estado&&banco.estado.votacaoAtual;
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    if(!votacao||votacao.codigo!==codigo||!votacao.aberta){
      res.end('<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Votação</title></head><body style="font-family:Arial;text-align:center;padding:40px 16px"><h1>Baba Evangélico</h1><p>Esta votação não está aberta.</p></body></html>');return;
    }
    const socios=(banco.estado.socios||[]);
    const nome=id=>{const s=socios.find(x=>x.id===id);return s?s.nome:id;};
    const opcoes=ids=>ids.map(id=>'<option value="'+id+'">'+nome(id).replace(/</g,'&lt;')+'</option>').join('');
    res.end('<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Melhor do baba</title></head>'+
      '<body style="font-family:Arial;max-width:520px;margin:32px auto;padding:0 16px;background:#f3f6f3">'+
      '<h1 style="color:#14532d">Votação do baba</h1><p>Baba de '+votacao.data+'. Só vota quem foi ao baba neste dia, um voto por pessoa. Dê as notas nos jogadores, nos goleiros e na arbitragem, e escolha o bola cheia e o bola murcha.</p>'+
      '<label>Seu WhatsApp cadastrado<input id="whatsapp" inputmode="tel" style="width:100%;padding:12px;margin:8px 0 16px"></label>'+'<label>Sua senha de 4 dígitos<input id="pin" inputmode="numeric" maxlength="4" style="width:100%;padding:12px;margin:8px 0 16px"></label>'+'<label>Quem é você?<select id="votante" style="width:100%;padding:12px;margin:8px 0 16px">'+opcoes(votacao.elegiveis)+'</select></label>'+
      (votacao.modo==='notas'
        ? '<div id="notas"></div>'
        : '<label>Melhor do baba<select id="candidato" style="width:100%;padding:12px;margin:8px 0 16px">'+opcoes(votacao.candidatos)+'</select></label>')+
      '<label>Bola cheia do baba<select id="bola-cheia" style="width:100%;padding:12px;margin:8px 0 16px">'+opcoes(votacao.candidatos)+'</select></label>'+
      '<label>Bola murcha do baba<select id="bola-murcha" style="width:100%;padding:12px;margin:8px 0 16px">'+opcoes(votacao.candidatos)+'</select></label>'+
      '<button id="votar" style="width:100%;padding:14px;background:#14532d;color:#fff;border:0;border-radius:10px;font-size:1rem">Votar</button>'+
      '<p id="msg"></p><script>'+
      'var dados='+JSON.stringify({modo:votacao.modo||'melhor',escopo:votacao.escopo||'todos',
        candidatos:votacao.candidatos,times:votacao.times||{},
        nomes:Object.fromEntries(socios.map(x=>[x.id,x.nome]))})+';'+
      'function candidatosDoVotante(){var v=document.getElementById("votante").value;'+
      'return dados.candidatos.filter(function(id){if(id===v)return false;'+
      'if(dados.escopo==="meu-time")return dados.times[id]===dados.times[v];'+
      'if(dados.escopo==="adversario")return dados.times[id]!==dados.times[v];return true;});}'+
      'function desenharNotas(){if(dados.modo!=="notas")return;'+
      'document.getElementById("notas").innerHTML=candidatosDoVotante().map(function(id){'+
      'return "<label>"+dados.nomes[id]+" nota de 0 a 10<input data-nota=\""+id+"\" type=\"number\" min=\"0\" max=\"10\" step=\"0.5\" style=\"width:100%;padding:12px;margin:8px 0 16px\"></label>";}).join("");}'+
      'document.getElementById("votante").onchange=desenharNotas;desenharNotas();'+
      'document.getElementById("votar").onclick=async function(){'+
      'var corpo={codigo:"'+codigo+'",whatsapp:document.getElementById("whatsapp").value,pin:document.getElementById("pin").value,dispositivo:localStorage.getItem(\"baba-dispositivo\")||\"\",votanteId:document.getElementById("votante").value,bolaCheiaId:document.getElementById("bola-cheia").value,bolaMurchaId:document.getElementById("bola-murcha").value};'+
      'if(dados.modo==="notas"){corpo.notas={};document.querySelectorAll("[data-nota]").forEach(function(i){if(i.value!=="")corpo.notas[i.dataset.nota]=Number(i.value);});}'+
      'else corpo.candidatoId=document.getElementById("candidato").value;'+
      'var r=await fetch("/api/votar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(corpo)});'+
      'var d=await r.json();if(d.dispositivo)localStorage.setItem(\"baba-dispositivo\",d.dispositivo);document.getElementById("msg").textContent=r.ok?"Voto registrado. Deus abençoe!":(d.erro||"Não foi possível votar.");};'+
      '</script></body></html>');return;
  }
  if(url.pathname==='/api/votar'&&req.method==='POST'){
    const corpo=await lerCorpo(req);
    const votacao=banco.estado&&banco.estado.votacaoAtual;
    if(!votacao||votacao.codigo!==corpo.codigo||!votacao.aberta){
      responder(res,403,{erro:'Votação fechada.'});return;}
    const votante=(banco.estado.socios||[]).find(x=>x.id===corpo.votanteId);
    const digV=String(corpo.whatsapp||'').replace(/\D/g,'').replace(/^55/,'');
    if(!votante||String(votante.telefone||'').replace(/\D/g,'').replace(/^55/,'')!==digV||!digV){
      responder(res,403,{erro:'WhatsApp não confere com o cadastro do votante.'});return;}
    const reconhecidoV=dispositivoValido(votante,corpo.dispositivo);
    if(!reconhecidoV&&votante.pinSocio&&String(corpo.pin||'')!==String(votante.pinSocio)){
      responder(res,403,{erro:'Senha de 4 dígitos não confere. Procure a diretoria.'});return;}
    const novoTokenV=reconhecidoV?corpo.dispositivo:tokenDispositivo(votante);
    votacao.elegiveis=votacao.elegiveis||votacao.votantes||[];votacao.candidatos=votacao.candidatos||votacao.elegiveis;
    if(!votacao.elegiveis.includes(corpo.votanteId)){
      responder(res,403,{erro:'Só vota quem foi ao baba neste dia.'});return;}
    if(votacao.modo==='notas'){
      if(!corpo.notas||!Object.keys(corpo.notas).length){
        responder(res,400,{erro:'Dê nota para pelo menos um jogador.'});return;}
      for(const [id,nota] of Object.entries(corpo.notas)){
        if(!votacao.candidatos.includes(id)||nota<0||nota>10){
          responder(res,400,{erro:'Nota inválida.'});return;}
      }
    }else if(!votacao.candidatos.includes(corpo.candidatoId)){
      responder(res,400,{erro:'Candidato inválido.'});return;}
    banco.estado.votosCraque=banco.estado.votosCraque||[];
    if(banco.estado.votosCraque.some(v=>v.votacaoId===votacao.id&&v.votanteId===corpo.votanteId)){
      responder(res,409,{erro:'Você já votou nesta votação.'});return;}
    if(votacao.modo==='notas'){
      for(const [id,nota] of Object.entries(corpo.notas)){
        banco.estado.votosCraque.push({id:Date.now().toString(36)+id,votacaoId:votacao.id,
          votanteId:corpo.votanteId,socioId:id,nota,data:votacao.data});
      }
    }else{
      banco.estado.votosCraque.push({id:Date.now().toString(36),votacaoId:votacao.id,
        votanteId:corpo.votanteId,socioId:corpo.candidatoId,data:votacao.data});
    }
    if(votacao.candidatos.includes(corpo.bolaCheiaId)){
      banco.estado.votosCraque.push({id:Date.now().toString(36)+'cheia',votacaoId:votacao.id,
        votanteId:corpo.votanteId,tipo:'bola-cheia',socioId:corpo.bolaCheiaId,data:votacao.data});}
    if(votacao.candidatos.includes(corpo.bolaMurchaId)){
      banco.estado.votosCraque.push({id:Date.now().toString(36)+'murcha',votacaoId:votacao.id,
        votanteId:corpo.votanteId,tipo:'bola-murcha',socioId:corpo.bolaMurchaId,data:votacao.data});}
    banco.revisao++;gravar();
    responder(res,201,{ok:true,dispositivo:novoTokenV});return;
  }
  

  if(url.pathname.startsWith('/cadastro/')){
    const codigo=decodeURIComponent(url.pathname.slice(10));
    const cadastro=banco.estado&&banco.estado.cadastroAtual;
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    if(!cadastro||cadastro.codigo!==codigo||!cadastro.aberto){
      res.end('<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cadastro</title></head><body style="font-family:Arial;text-align:center;padding:40px 16px"><h1>Baba Evangélico</h1><p>O cadastro pelo link não está aberto. Fale com a diretoria.</p></body></html>');return;
    }
    const campos=[['nome','Nome completo'],['telefone','WhatsApp com DDD'],['nascimento','Data de nascimento'],
      ['estadoCivil','Estado civil, solteiro ou casado'],['endereco','Endereço'],['igreja','Igreja que frequenta'],
      ['pastor','Pastor'],['cargoIgreja','Cargo na igreja'],['funcaoIgreja','Função na igreja'],
      ['timeTorce','Time que torce'],['posicao','Posição preferencial'],['posicoes','Outras posições, até três'],
      ['numeroCamisa','Número da camisa'],['tamanhoCamisa','Tamanho da camisa, P M G GG'],
      ['perna','Perna que chuta'],['uniformeBayern','Uniforme Bayern, já tenho ou faltando'],['uniformeBorussia','Uniforme Borussia, já tenho ou faltando'],['mangaLonga','Manga longa, sim ou não'],['nivelTecnico','Nível técnico'],['quemIndicou','Quem indicou'],['ataque','Ataque 0 a 99'],['meioCampo','Meio-campo 0 a 99'],['defesa','Defesa 0 a 99'],['velocidade','Velocidade 0 a 99'],['forca','Força 0 a 99'],['pin','Senha de 4 dígitos recebida da diretoria, se já tiver']];
    res.end('<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cadastro do sócio</title></head>'+
      '<body style="font-family:Arial;max-width:560px;margin:24px auto;padding:0 16px;background:#fff8e6">'+
      '<h1 style="color:#3a2c05">Baba Evangélico</h1><p>Preencha seus dados para a associação. Deus abençoe!</p>'+
      campos.map(function(c){return '<label>'+c[1]+'<input id="'+c[0]+'" style="width:100%;padding:12px;margin:6px 0 14px;border-radius:10px;border:1px solid #ccc"></label>';}).join('')+
      '<button id="enviar" style="width:100%;padding:15px;background:#f5c518;color:#111;border:0;border-radius:12px;font-size:1rem;font-weight:900">Enviar meu cadastro</button>'+
      '<p id="msg"></p><script>'+
      'document.getElementById("enviar").onclick=async function(){var dados={codigo:"'+codigo+'"};'+
      JSON.stringify(campos.map(function(c){return c[0];}))+
      '.forEach(function(id){dados[id]=document.getElementById(id).value;});'+
      'var r=await fetch("/api/cadastro",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(dados)});'+
      'var d=await r.json();document.getElementById("msg").textContent=d.mensagem||d.erro||"";};'+
      '</script></body></html>');return;
  }
  if(url.pathname==='/api/cadastro'&&req.method==='POST'){
    const corpo=await lerCorpo(req);
    const estado=banco.estado||{};
    const cadastro=estado.cadastroAtual;
    if(!cadastro||cadastro.codigo!==corpo.codigo||!cadastro.aberto){
      responder(res,403,{erro:'Cadastro pelo link não está aberto.'});return;}
    if(!corpo.nome||!corpo.telefone){
      responder(res,400,{erro:'Informe nome completo e WhatsApp.'});return;}
    estado.socios=estado.socios||[];estado.filaQueda=estado.filaQueda||[];
    const digitos=String(corpo.telefone).replace(/\D/g,'').replace(/^55/,'');
    let socio=estado.socios.find(function(x){
      return String(x.telefone||'').replace(/\D/g,'').replace(/^55/,'')===digitos&&digitos;});
    const dados={nome:corpo.nome,telefone:corpo.telefone,nascimento:corpo.nascimento||'',
      estadoCivil:corpo.estadoCivil||'',endereco:corpo.endereco||'',igreja:corpo.igreja||'',
      pastor:corpo.pastor||'',cargoIgreja:corpo.cargoIgreja||'',funcaoIgreja:corpo.funcaoIgreja||'',
      timeTorce:corpo.timeTorce||'',posicao:corpo.posicao||'',posicoes:corpo.posicoes||'',
      numeroCamisa:corpo.numeroCamisa||'',tamanhoCamisa:corpo.tamanhoCamisa||'',perna:corpo.perna||'',uniformeBayern:corpo.uniformeBayern||'',uniformeBorussia:corpo.uniformeBorussia||'',mangaLonga:corpo.mangaLonga||'',nivelTecnico:corpo.nivelTecnico||'',quemIndicou:corpo.quemIndicou||'',ataque:corpo.ataque||'',meioCampo:corpo.meioCampo||'',defesa:corpo.defesa||'',velocidade:corpo.velocidade||'',forca:corpo.forca||'',
      ativo:true};
    if(socio&&socio.pinSocio&&String(corpo.pin||'')!==String(socio.pinSocio)){
      responder(res,403,{erro:'Senha de 4 dígitos não confere para este WhatsApp. Procure a diretoria.'});return;}
    estado.cadastrosPendentes=estado.cadastrosPendentes||[];estado.cadastrosPendentes.push({id:'pend-'+Date.now(),socioId:socio?socio.id:'',dados:dados,data:new Date().toISOString(),status:'pendente'});
    banco.estado=estado;banco.revisao++;gravar();
    responder(res,201,{mensagem:'Cadastro recebido, '+dados.nome+'. Ele ficou pendente de aprovação da diretoria. Deus abençoe!'});return;
  }

  if(url.pathname.startsWith('/assinar/')){
    const codigo=decodeURIComponent(url.pathname.slice(9));
    const assinatura=banco.estado&&banco.estado.assinaturaAtual;
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    if(!assinatura||assinatura.codigo!==codigo||!assinatura.aberta){
      res.end('<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Assinatura</title></head><body style="font-family:Arial;text-align:center;padding:40px 16px"><h1>Baba Evangélico</h1><p>A lista de assinatura não está aberta.</p></body></html>');return;
    }
    res.end('<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Assinar o baba</title></head>'+
      '<body style="font-family:Arial;max-width:520px;margin:32px auto;padding:0 16px;background:#f3f6f3">'+
      '<h1 style="color:#14532d">Assinar o baba</h1><p>Baba de '+assinatura.data+'. Informe o WhatsApp cadastrado. A senha de 4 dígitos é pedida só na primeira vez neste celular, depois ele fica reconhecido e assina rápido.</p>'+
      '<label>Seu WhatsApp com DDD<input id="whatsapp" inputmode="tel" placeholder="73 99999-9999" style="width:100%;padding:12px;margin:8px 0 16px"></label>'+
      '<label>Sua senha de 4 dígitos<input id="pin" inputmode="numeric" maxlength="4" placeholder="0000" style="width:100%;padding:12px;margin:8px 0 16px"></label>'+'<button id="assinar" style="width:100%;padding:14px;background:#14532d;color:#fff;border:0;border-radius:10px;font-size:1rem">Assinar a lista</button>'+
      '<p id="msg"></p><script>'+
      'document.getElementById("assinar").onclick=async function(){'+
      'var r=await fetch("/api/assinar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({codigo:"'+codigo+'",whatsapp:document.getElementById("whatsapp").value,pin:document.getElementById("pin").value,dispositivo:localStorage.getItem(\"baba-dispositivo\")||\"\"})});'+
      'var d=await r.json();if(d.dispositivo)localStorage.setItem(\"baba-dispositivo\",d.dispositivo);document.getElementById("msg").textContent=d.mensagem||d.erro||"";};'+
      '</script></body></html>');return;
  }
  if(url.pathname==='/api/assinar'&&req.method==='POST'){
    const corpo=await lerCorpo(req);
    const estado=banco.estado||{};
    const assinatura=estado.assinaturaAtual;
    if(!assinatura||assinatura.codigo!==corpo.codigo||!assinatura.aberta){
      responder(res,403,{erro:'Lista de assinatura fechada.'});return;}
    const digitos=String(corpo.whatsapp||'').replace(/\D/g,'').replace(/^55/,'');
    const socio=(estado.socios||[]).find(s=>
      String(s.telefone||'').replace(/\D/g,'').replace(/^55/,'')===digitos&&digitos.length>=10);
    if(!socio){
      responder(res,404,{erro:'WhatsApp não encontrado no cadastro. Procure a diretoria para cadastrar seu número.'});return;}
    const reconhecido=dispositivoValido(socio,corpo.dispositivo);
    if(!reconhecido&&socio.pinSocio&&String(corpo.pin||'')!==String(socio.pinSocio)){
      responder(res,403,{erro:'Senha de 4 dígitos não confere para este WhatsApp. Procure a diretoria.'});return;}
    const novoToken=reconhecido?corpo.dispositivo:tokenDispositivo(socio);
    assinatura.assinaturas=assinatura.assinaturas||[];
    if(assinatura.assinaturas.includes(socio.id)){
      responder(res,409,{erro:socio.nome+', você já assinou a lista deste baba.'});return;}
    if(assinatura.assinaturas.length>=32){banco.estado.listaEspera=banco.estado.listaEspera||[];if(!banco.estado.listaEspera.includes(socio.id)){if(socio.prioridadeAssinatura)banco.estado.listaEspera.unshift(socio.id);else banco.estado.listaEspera.push(socio.id);}banco.revisao++;gravar();responder(res,201,{ok:true,espera:true,mensagem:socio.nome+', a lista encheu com 32. Você entrou na lista de espera e sobe se alguém desistir.'});return;}if(false){
      responder(res,403,{erro:'Lista cheia: limite de 32 pessoas.'});return;}
    const hoje=assinatura.data;
    const impedidoMensalidade=!socio.isentoMensalidade&&estado.config&&estado.config.bloquearInadimplente!==false&&
      (estado.mensalidades||[]).some(m=>m.socioId===socio.id&&!m.pagamento&&m.vencimento<hoje);
    if(impedidoMensalidade){
      responder(res,403,{erro:socio.nome+', você está impedido de assinar: mensalidade atrasada. Procure a tesouraria.'});return;}
    const suspenso=(estado.sancoes||[]).some(s=>s.socioId===socio.id&&s.tipo==='Suspensão'&&
      (!s.inicio||s.inicio<=hoje)&&(!s.fim||s.fim>=hoje));
    if(suspenso){
      responder(res,403,{erro:socio.nome+', você está suspenso por sanção disciplinar e não pode assinar.'});return;}
    if(estado.config&&estado.config.travarNaoVotou&&estado.votacaoAtual&&hoje>estado.votacaoAtual.data){
      const votou=(estado.votosCraque||[]).some(v=>v.votacaoId===estado.votacaoAtual.id&&v.votanteId===socio.id);
      if(estado.votacaoAtual.elegiveis.includes(socio.id)&&!votou){
        responder(res,403,{erro:socio.nome+', você não votou no melhor do baba anterior. Faça a votação para poder assinar.'});return;}
    }
    assinatura.assinaturas.push(socio.id);
    banco.revisao++;gravar();
    const posicao=assinatura.assinaturas.length+(assinatura.assinaturas.length>20?2:0);
    responder(res,201,{dispositivo:novoToken,mensagem:'Assinatura registrada, '+socio.nome+'. Você é o '+posicao+'º da lista. Este celular ficou reconhecido para as próximas assinaturas. Deus abençoe!'});return;
  }
  
  if(url.pathname==='/socio'){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    res.end('<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Área do sócio</title></head>'+
    '<body style="font-family:Arial;max-width:560px;margin:24px auto;padding:0 16px;background:#111318;color:#fff">'+
    '<h1 style="color:#f5c518">Baba Evangélico</h1><p>Área do sócio. Informe WhatsApp cadastrado e senha de 4 dígitos só na primeira vez neste celular.</p>'+
    '<label>WhatsApp com DDD<input id="whatsapp" inputmode="tel" style="width:100%;padding:12px;margin:8px 0 14px;border-radius:10px"></label>'+
    '<label>Senha de 4 dígitos<input id="pin" inputmode="numeric" maxlength="4" style="width:100%;padding:12px;margin:8px 0 14px;border-radius:10px"></label>'+
    '<button id="entrar" style="width:100%;padding:15px;background:#f5c518;color:#111;border:0;border-radius:12px;font-weight:900">Entrar na minha área</button>'+
    '<div id="area" style="margin-top:18px"></div><script>'+
    'document.getElementById("entrar").onclick=async function(){'+
    'var r=await fetch("/api/socio",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({whatsapp:document.getElementById("whatsapp").value,pin:document.getElementById("pin").value,dispositivo:localStorage.getItem("baba-dispositivo")||""})});'+
    'var d=await r.json();if(d.dispositivo)localStorage.setItem("baba-dispositivo",d.dispositivo);'+
    'document.getElementById("area").innerHTML=r.ok?d.html:("<p>"+(d.erro||"Não foi possível entrar.")+"</p>");};'+
    '</script></body></html>');return;
  }
  if(url.pathname==='/api/socio'&&req.method==='POST'){
    const corpo=await lerCorpo(req);const estado=banco.estado||{};
    const digitos=String(corpo.whatsapp||'').replace(/\D/g,'').replace(/^55/,'');
    const socio=(estado.socios||[]).find(x=>String(x.telefone||'').replace(/\D/g,'').replace(/^55/,'')===digitos&&digitos);
    if(!socio){responder(res,404,{erro:'WhatsApp não encontrado no cadastro. Procure a diretoria.'});return;}
    const reconhecido=dispositivoValido(socio,corpo.dispositivo);
    if(!reconhecido&&socio.pinSocio&&String(corpo.pin||'')!==String(socio.pinSocio)){
      responder(res,403,{erro:'Senha de 4 dígitos não confere.'});return;}
    const token=reconhecido?corpo.dispositivo:tokenDispositivo(socio);
    const vis=(estado.config&&estado.config.visibilidadeSocio)||{rankings:true,mensalidades:true,assinatura:true,votacao:true,carteirinha:true};
    const mens=(estado.mensalidades||[]).filter(m=>m.socioId===socio.id);
    const devendo=mens.filter(m=>!m.pagamento).length;
    const partidas=(estado.partidas||[]).filter(p=>(p.escalacao||[]).some(x=>x.socioId===socio.id));
    let vitorias=0,empates=0,derrotas=0,gols=0,assistencias=0,amarelos=0,vermelhos=0;
    partidas.forEach(p=>{const eu=p.escalacao.find(x=>x.socioId===socio.id);
      gols+=Number(eu.gols)||0;assistencias+=Number(eu.assistencias)||0;
      amarelos+=Number(eu.cartoesAmarelos)||0;vermelhos+=Number(eu.cartoesVermelhos)||0;
      const meus=eu.time==='bayern'?p.placarBayern:p.placarBorussia;
      const deles=eu.time==='bayern'?p.placarBorussia:p.placarBayern;
      if(meus>deles)vitorias++;else if(meus===deles)empates++;else derrotas++;});
    const pontos=vitorias*3+empates;
    const dividas=(estado.dividas||[]).filter(d=>d.socioId===socio.id&&!d.pagamento);
    const caixaBaba=(estado.caixa||[]).reduce((a,l)=>a+(l.tipo==='saida'?-1:1)*Number(l.valor||0),0);
    const limiteTopo=new Date();limiteTopo.setDate(limiteTopo.getDate()-365);const saldoTopo=(estado.talentos||[]).filter(t=>t.socioId===socio.id&&(!t.data||t.data>=limiteTopo.toISOString().slice(0,10))).reduce((a,t)=>a+(Number(t.valor)||0),0);
    let html='<div style="background:linear-gradient(160deg,#1b2634,#0d141d);border:1px solid rgba(245,197,66,.4);border-radius:24px;padding:20px;margin-bottom:14px"><span style="color:#f5c542;font-weight:900">Sexta, 16h, Estádio Arinhão</span><h2 style="margin:8px 0">Olá, '+socio.nome+'</h2><p>Bayern x Borussia. Assinar o baba é a prioridade.</p>'+(estado.assinaturaAtual&&estado.assinaturaAtual.aberta?'<a href="/assinar/'+estado.assinaturaAtual.codigo+'" style="display:block;text-align:center;padding:16px;background:linear-gradient(180deg,#3ddc84,#16a34a);color:#03130a;border-radius:16px;font-weight:1000;text-decoration:none;box-shadow:0 7px 0 #0b6b35">ASSINAR O BABA</a>':'<p><strong>Assinatura abre quinta-feira às 22h.</strong></p>')+'</div>';
    html+='<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:14px"><div style="background:#151e29;border:1px solid rgba(245,197,66,.3);border-radius:18px;padding:14px"><span>Ranking</span><strong style="display:block;color:#f5c542;font-size:1.4rem">'+pontos+' pts</strong></div><div style="background:#151e29;border:1px solid rgba(245,197,66,.3);border-radius:18px;padding:14px"><span>Caixa do baba</span><strong style="display:block;color:#f5c542;font-size:1.2rem">R$ '+caixaBaba.toFixed(2).replace('.',',')+'</strong></div><div style="background:#151e29;border:1px solid rgba(245,197,66,.3);border-radius:18px;padding:14px"><span>Talentos</span><strong style="display:block;color:#f5c542;font-size:1.4rem">'+saldoTopo+'</strong></div></div>';
    if(socio.isentoMensalidade)html+='<p><strong>Mensalidade:</strong> você é isento de mensalidade.</p>';
    if(devendo&&!socio.isentoMensalidade)html+='<div style="background:#7f1d1d;border:1px solid #fca5a5;border-radius:12px;padding:12px"><strong>Aviso de cobrança:</strong> você tem '+devendo+' mensalidade(s) em aberto. Procure a tesouraria para regularizar e não ficar impedido de assinar.</div>';
    if(dividas.length)html+='<p><strong>Dívidas em aberto:</strong> '+dividas.map(d=>d.descricao+' R$ '+Number(d.valor).toFixed(2).replace('.',',')).join('; ')+'.</p>';
    if(vis.carteirinha)html+='<p><strong>Carteirinha:</strong> camisa '+(socio.numeroCamisa||'sem número')+', '+(socio.posicao||'posição a completar')+', '+(socio.igreja||'igreja a completar')+'.</p>';
    
    const precos=(estado.config||{}).beneficiosTalentos||{};const beneficios=[['oracao','Escolher oração ou palavra do baba',precos.oracao||50],['carteirinha','Carteirinha premium ou card especial',precos.carteirinha||100],['assinatura','Assinatura automática garantida',precos.assinatura||200],['queda','Pular a queda e ir para o fim da fila',precos.queda||300],['metade','Metade da mensalidade',precos.metade||400],['mensalidade','Mensalidade grátis',precos.mensalidade||650],['meia-confraternizacao','Meia contribuição na confraternização',precos['meia-confraternizacao']||500],['convidar-confraternizacao','Convidar uma pessoa para a confraternização, convidado pagando valor cheio',precos['convidar-confraternizacao']||500],['convidar-jogo-churrasco','Convidar uma pessoa para o jogo e para o churrasco',precos['convidar-jogo-churrasco']||650]];
    const limiteTalentos=new Date();limiteTalentos.setDate(limiteTalentos.getDate()-365);const limiteISO=limiteTalentos.toISOString().slice(0,10);const saldoTalentos=(estado.talentos||[]).filter(t=>t.socioId===socio.id&&(!t.data||t.data>=limiteISO)).reduce((total,t)=>total+(Number(t.valor)||0),0);
    html+='<h3>Meu Banco de Talentos</h3><p>Você tem <strong>'+saldoTalentos+' talentos</strong>.</p>';
    beneficios.forEach(function(b){
      const percentual=Math.max(0,Math.min(100,Math.round(saldoTalentos/b[2]*100)));
      html+='<div style="border:1px solid #555;border-radius:12px;padding:12px;margin:10px 0"><strong>'+b[1]+'</strong><br>'+b[2]+' talentos, você já tem '+percentual+'% deste benefício.'+
      '<div style="background:#333;border-radius:999px;height:14px;margin:8px 0"><div style="background:#f5c518;height:14px;border-radius:999px;width:'+percentual+'%"></div></div>'+
      (saldoTalentos>=b[2]?'<button data-pedir-beneficio="'+b[0]+'" style="width:100%;padding:12px;background:#f5c518;color:#111;border:0;border-radius:12px;font-weight:900">Pedir este benefício</button>':'<span>Faltam '+(b[2]-saldoTalentos)+' talentos.</span>')+'</div>';
    });
    const conquistas=[];
    if(gols>0)conquistas.push('Primeiro gol');
    if(partidas.length>=10)conquistas.push('10 jogos');
    if(partidas.length>=50)conquistas.push('50 jogos');
    if(!vermelhos&&partidas.length)conquistas.push('Sem cartão vermelho');
    if(!devendo)conquistas.push('Pagador exemplar');
    if(partidas.length>=25)conquistas.push('25 jogos');
    if(partidas.length>=100)conquistas.push('100 jogos');
    conquistas.push('Catálogo completo de selos no Painel da diretoria, recompensas de 2 a 30 talentos');
    const missoesSocio=(estado.missoes||[]).filter(m=>m.socioId===socio.id);
    const golsSocio=(estado.partidas||[]).flatMap(p=>(p.golsDetalhe||[]).filter(g=>g.autorId===socio.id).map(g=>g.tipo));
    const assistSocio=(estado.partidas||[]).flatMap(p=>(p.golsDetalhe||[]).filter(g=>g.assistenciaId===socio.id));
    html+='<h3>Meus troféus, missões e gols</h3><p><strong>Missões cumpridas:</strong> '+(missoesSocio.length?missoesSocio.map(m=>m.missao).join(', '):'nenhuma missão confirmada ainda')+'.</p><p><strong>Gols detalhados:</strong> '+golsSocio.length+' gol(s)'+(golsSocio.length?' ('+golsSocio.join(', ')+')':'')+'. <strong>Assistências:</strong> '+assistSocio.length+'.</p>';
    const negativos=[];
    if(amarelos>=5)negativos.push('Rei do cartão amarelo');
    if(vermelhos>=3)negativos.push('Vermelho garantido');
    if(devendo>=3)negativos.push('Caloteiro');
    if(derrotas>=10)negativos.push('Dormiu na marcação');
    if(partidas.length>=10&&gols===0&&assistencias===0)negativos.push('Atacante sumido');
    html+='<h3>Meus troféus de resenha</h3><p>'+(negativos.length?negativos.join(', '):'Nenhum selo de resenha ainda. Continue assim.')+'</p><p>Troféus de resenha não tiram talento, são só brincadeira da associação.</p>';
    html+='<h3>Meu progresso e conquistas</h3><p>Presença em '+partidas.length+' baba(s), '+pontos+' ponto(s), saldo de talentos no Banco de Talentos acima.</p><p><strong>Selos:</strong> '+(conquistas.join(', ')||'continue participando para conquistar selos')+'.</p>';
    (estado.eleicoes||[]).filter(e=>e.aberta).forEach(function(e){
      html+='<h3>Eleição: '+e.nome+'</h3>'+e.chapas.map(function(c){return '<p><strong>'+c.nome+'</strong><br>'+c.candidatos+'</p><button data-votar-eleicao="'+e.id+'" data-chapa="'+c.nome+'" style="width:100%;padding:12px;background:#f5c518;color:#111;border:0;border-radius:12px;font-weight:900;margin:6px 0">Votar nesta chapa</button>';}).join('');
    });
    html+='<script>document.querySelectorAll("[data-votar-eleicao]").forEach(function(b){b.onclick=async function(){var r=await fetch("/api/votar-eleicao",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({whatsapp:document.getElementById("whatsapp").value,pin:document.getElementById("pin").value,eleicaoId:b.dataset.votarEleicao,chapa:b.dataset.chapa})});var d=await r.json();alert(d.mensagem||d.erro||"");};});<\/script>';
    html+='<h3>Caixinha de feedback do baba</h3><p>Conte para a diretoria alguma situação que aconteceu no campo.</p><textarea id="feedback-baba" style="width:100%;min-height:90px;padding:12px;border-radius:12px" placeholder="Escreva seu feedback"></textarea><label><input type="checkbox" id="feedback-anonimo"> Enviar como ouvidoria anônima</label><button id="enviar-feedback" style="width:100%;padding:14px;background:#f5c518;color:#111;border:0;border-radius:12px;font-weight:900;margin-top:8px">Enviar feedback para a diretoria</button>';
    html+='<script>document.getElementById("enviar-feedback").onclick=async function(){var r=await fetch("/api/feedback",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({whatsapp:document.getElementById("whatsapp").value,pin:document.getElementById("pin").value,dispositivo:localStorage.getItem("baba-dispositivo")||"",mensagem:document.getElementById("feedback-baba").value,anonimo:document.getElementById("feedback-anonimo").checked})});var d=await r.json();alert(d.mensagem||d.erro||"");};<\/script>';
    html+='<script>document.querySelectorAll("[data-pedir-beneficio]").forEach(function(botao){botao.onclick=async function(){var r=await fetch("/api/pedir-talento",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({whatsapp:document.getElementById("whatsapp").value,pin:document.getElementById("pin").value,dispositivo:localStorage.getItem("baba-dispositivo")||"",tipo:botao.dataset.pedirBeneficio})});var d=await r.json();alert(d.mensagem||d.erro||"");};});<\/script>';

    html+='<p><strong>Meu histórico:</strong> '+partidas.length+' jogo(s), '+vitorias+' vitória(s), '+empates+' empate(s), '+derrotas+' derrota(s), '+pontos+' ponto(s), '+gols+' gol(s), '+assistencias+' assistência(s), '+amarelos+' amarelo(s), '+vermelhos+' vermelho(s).</p>';
    if(vis.mensalidades)html+='<p><strong>Mensalidades:</strong> '+(mens.length?mens.map(m=>m.competencia+': '+(m.pagamento?'paga em '+m.pagamento:'em aberto')).join('; '):'sem cobrança lançada.')+'</p>';
    if(vis.rankings)html+='<p><strong>Rankings:</strong> liberados pela diretoria no aplicativo e nos cards do grupo. Seus pontos no futebol: '+pontos+'.</p>';
    if(vis.assinatura&&estado.assinaturaAtual&&estado.assinaturaAtual.aberta)html+='<p><a style="color:#f5c518" href="/assinar/'+estado.assinaturaAtual.codigo+'">Assinar o baba</a></p>';
    if(vis.votacao&&estado.votacaoAtual&&estado.votacaoAtual.aberta)html+='<p><a style="color:#f5c518" href="/votar/'+estado.votacaoAtual.codigo+'">Votar no baba</a></p>';
    if(estado.cadastroAtual&&estado.cadastroAtual.aberto)html+='<p><a style="color:#f5c518" href="/cadastro/'+estado.cadastroAtual.codigo+'">Atualizar meu cadastro</a></p>';
    const div=estado.divisaoAtual;
    if(div&&!div.fechada&&(div.capitaoBayern===socio.id||div.capitaoBorussia===socio.id)){
      const meuTime=div.capitaoBayern===socio.id?'bayern':'borussia';
      const livres=(div.presentes||[]).filter(id=>!div.times[id]);
      html+='<h3>Divisão do baba, você é capitão do '+(meuTime==='bayern'?'Bayern':'Borussia')+'</h3>';
      if(div.turno===meuTime&&livres.length){
        html+='<label>Escolha o jogador<select id="div-jogador" style="width:100%;padding:12px;margin:8px 0">'+
        livres.map(id=>{const x=(estado.socios||[]).find(y=>y.id===id);return '<option value="'+id+'">'+(x?x.nome:id)+'</option>';}).join('')+'</select></label>'+
        '<label>Posição dele na escalação<select id="div-posicao" style="width:100%;padding:12px;margin:8px 0">'+
        ['Goleiro','Zagueiro','Lateral','Volante','Meia','Atacante','Centroavante','Ponta','Polivalente'].map(x=>'<option>'+x+'</option>').join('')+'</select></label>'+
        '<button id="div-escolher" style="width:100%;padding:14px;background:#f5c518;color:#111;border:0;border-radius:12px;font-weight:900">Escolher para meu time</button>'+
        '<script>document.getElementById("div-escolher").onclick=async function(){var r=await fetch("/api/divisao",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({whatsapp:document.getElementById("whatsapp").value,pin:document.getElementById("pin").value,dispositivo:localStorage.getItem("baba-dispositivo")||"",jogadorId:document.getElementById("div-jogador").value,posicao:document.getElementById("div-posicao").value})});var d=await r.json();alert(d.mensagem||d.erro||"");location.reload();};<\/script>';
      }else html+='<p>Aguarde a escolha do outro capitão. A diretoria pode interferir e fechar a divisão.</p>';
      html+='<p>Já escolhidos: '+Object.keys(div.times).length+' de '+(div.presentes||[]).length+'.</p>';
    }
    banco.revisao++;gravar();
    responder(res,200,{dispositivo:token,html});return;
  }

  
  if(url.pathname==='/api/divisao'&&req.method==='POST'){
    const corpo=await lerCorpo(req);const estado=banco.estado||{};const div=estado.divisaoAtual;
    if(!div||div.fechada){responder(res,403,{erro:'Divisão não está aberta.'});return;}
    const digitos=String(corpo.whatsapp||'').replace(/\D/g,'').replace(/^55/,'');
    const socio=(estado.socios||[]).find(x=>String(x.telefone||'').replace(/\D/g,'').replace(/^55/,'')===digitos&&digitos);
    if(!socio||(div.capitaoBayern!==socio.id&&div.capitaoBorussia!==socio.id)){responder(res,403,{erro:'Só o capitão do dia faz a divisão pelo painel.'});return;}
    const reconhecido=dispositivoValido(socio,corpo.dispositivo);
    if(!reconhecido&&socio.pinSocio&&String(corpo.pin||'')!==String(socio.pinSocio)){responder(res,403,{erro:'Senha de 4 dígitos não confere.'});return;}
    const meuTime=div.capitaoBayern===socio.id?'bayern':'borussia';
    if(div.turno!==meuTime){responder(res,409,{erro:'Agora é a vez do outro capitão.'});return;}
    if(!(div.presentes||[]).includes(corpo.jogadorId)||div.times[corpo.jogadorId]){responder(res,409,{erro:'Jogador já escolhido ou fora da lista do dia.'});return;}
    div.times[corpo.jogadorId]=meuTime;div.posicoes=div.posicoes||{};div.posicoes[corpo.jogadorId]=corpo.posicao||'Polivalente';
    div.turno=meuTime==='bayern'?'borussia':'bayern';
    if(Object.keys(div.times).length>=(div.presentes||[]).length)div.fechada=true;
    banco.revisao++;gravar();
    responder(res,201,{mensagem:'Jogador escolhido para o '+(meuTime==='bayern'?'Bayern':'Borussia')+', posição '+div.posicoes[corpo.jogadorId]+'.'});return;
  }

  
  if(url.pathname==='/api/pedir-talento'&&req.method==='POST'){
    const corpo=await lerCorpo(req);const estado=banco.estado||{};
    const digitos=String(corpo.whatsapp||'').replace(/\D/g,'').replace(/^55/,'');
    const socio=(estado.socios||[]).find(x=>String(x.telefone||'').replace(/\D/g,'').replace(/^55/,'')===digitos&&digitos);
    if(!socio){responder(res,404,{erro:'WhatsApp não encontrado.'});return;}
    const reconhecido=dispositivoValido(socio,corpo.dispositivo);
    if(!reconhecido&&socio.pinSocio&&String(corpo.pin||'')!==String(socio.pinSocio)){responder(res,403,{erro:'Senha de 4 dígitos não confere.'});return;}
    const precos=(estado.config||{}).beneficiosTalentos||{};const beneficios={oracao:precos.oracao||50,carteirinha:precos.carteirinha||100,assinatura:precos.assinatura||200,queda:precos.queda||300,metade:precos.metade||400,mensalidade:precos.mensalidade||650,'meia-confraternizacao':precos['meia-confraternizacao']||500,'convidar-confraternizacao':precos['convidar-confraternizacao']||500,'convidar-jogo-churrasco':precos['convidar-jogo-churrasco']||650};
    const custo=beneficios[corpo.tipo];
    if(!custo){responder(res,400,{erro:'Benefício inválido.'});return;}
    const limiteTalentos=new Date();limiteTalentos.setDate(limiteTalentos.getDate()-365);const limiteISO=limiteTalentos.toISOString().slice(0,10);const saldo=(estado.talentos||[]).filter(t=>t.socioId===socio.id&&(!t.data||t.data>=limiteISO)).reduce((total,t)=>total+(Number(t.valor)||0),0);
    if(saldo<custo){responder(res,403,{erro:'Você tem '+saldo+' talentos e precisa de '+custo+'.'});return;}
    estado.pedidosTalentos=estado.pedidosTalentos||[];
    const mes=new Date().toISOString().slice(0,7);
    const limites={mensalidade:2,metade:2,queda:8,assinatura:8,carteirinha:10,oracao:4,'meia-confraternizacao':2,'convidar-confraternizacao':2,'convidar-jogo-churrasco':2};
    const extra=((estado.config||{}).talentosExtras||{})[corpo.tipo]||0;
    const aprovados=estado.pedidosTalentos.filter(p=>p.tipo===corpo.tipo&&p.situacao==='aprovado'&&p.data.slice(0,7)===mes).length;
    const situacao=aprovados>=limites[corpo.tipo]+Number(extra)?'fila de espera':'aguardando aprovação';
    estado.pedidosTalentos.push({id:Date.now().toString(36),socioId:socio.id,tipo:corpo.tipo,custo,data:new Date().toISOString().slice(0,10),situacao});
    banco.revisao++;gravar();
    responder(res,201,{mensagem:situacao==='fila de espera'?'Limite deste mês atingido. Seu pedido entrou na fila de espera.':'Pedido enviado para aprovação da diretoria.'});return;
  }

  

  if(url.pathname==='/api/sinalizar-missao'&&req.method==='POST'){
    const corpo=await lerCorpo(req);const estado=banco.estado||{};
    const digitos=String(corpo.whatsapp||'').replace(/\D/g,'').replace(/^55/,'');
    const socio=(estado.socios||[]).find(x=>String(x.telefone||'').replace(/\D/g,'').replace(/^55/,'')===digitos);
    if(!socio||!corpo.missao){responder(res,400,{erro:'Informe WhatsApp cadastrado e a missão realizada.'});return;}
    estado.missoesSinalizadas=estado.missoesSinalizadas||[];
    estado.missoesSinalizadas.push({id:'missao-'+Date.now(),socioId:socio.id,missao:corpo.missao,valor:Number(corpo.valor)||10,status:'pendente',data:new Date().toISOString()});
    banco.estado=estado;banco.revisao++;gravar();
    responder(res,201,{mensagem:'Missão sinalizada. A diretoria vai confirmar.'});return;
  }
  if(url.pathname==='/api/feedback'&&req.method==='POST'){
    const corpo=await lerCorpo(req);const estado=banco.estado||{};
    const digitos=String(corpo.whatsapp||'').replace(/\D/g,'').replace(/^55/,'');
    const socio=(estado.socios||[]).find(x=>String(x.telefone||'').replace(/\D/g,'').replace(/^55/,'')===digitos&&digitos);
    if(!socio){responder(res,404,{erro:'WhatsApp não encontrado.'});return;}
    const reconhecido=dispositivoValido(socio,corpo.dispositivo);
    if(!reconhecido&&socio.pinSocio&&String(corpo.pin||'')!==String(socio.pinSocio)){responder(res,403,{erro:'Senha de 4 dígitos não confere.'});return;}
    if(!String(corpo.mensagem||'').trim()){responder(res,400,{erro:'Escreva o feedback.'});return;}
    estado.feedbacks=estado.feedbacks||[];
    estado.feedbacks.push({id:Date.now().toString(36),socioId:corpo.anonimo?'anonimo':socio.id,data:new Date().toISOString().slice(0,10),mensagem:String(corpo.mensagem).trim()});
    banco.revisao++;gravar();
    responder(res,201,{mensagem:'Feedback enviado para a diretoria. Obrigado.'});return;
  }

  if(url.pathname==='/api/votar-eleicao'&&req.method==='POST'){
    const corpo=await lerCorpo(req);const estado=banco.estado||{};
    const digitos=String(corpo.whatsapp||'').replace(/\D/g,'').replace(/^55/,'');
    const socio=(estado.socios||[]).find(s=>String(s.telefone||'').replace(/\D/g,'').replace(/^55/,'')===digitos);
    if(!socio){responder(res,404,{erro:'WhatsApp não encontrado.'});return;}
    const eleicao=(estado.eleicoes||[]).find(e=>e.id===corpo.eleicaoId&&e.aberta);
    if(!eleicao){responder(res,403,{erro:'Eleição fechada.'});return;}
    eleicao.votos=eleicao.votos||[];
    if(eleicao.votos.some(v=>v.socioId===socio.id)){responder(res,409,{erro:'Você já votou nesta eleição.'});return;}
    eleicao.votos.push({socioId:socio.id,chapa:corpo.chapa,data:new Date().toISOString().slice(0,10)});
    banco.revisao++;gravar();responder(res,201,{ok:true,mensagem:'Voto registrado na chapa '+corpo.chapa+'.'});return;}
  if(url.pathname==='/api/status'){responder(res,200,{ok:true,usuarios:banco.usuarios.length});return;}
  
  if(url.pathname==='/api/reset-diretoria'&&req.method==='POST'){
    const corpo=await lerCorpo(req);
    if(!process.env.RESET_DIRETORIA||corpo.chave!==process.env.RESET_DIRETORIA){
      responder(res,403,{erro:'Chave de recuperação não confere.'});return;}
    banco.usuarios=[];gravar();
    responder(res,200,{ok:true,mensagem:'Usuários da diretoria apagados. Faça o primeiro acesso e crie nova senha.'});return;
  }

  if(url.pathname==='/api/registro'&&req.method==='POST'){
    if(banco.usuarios.length){responder(res,403,{erro:'Já existe usuário. Peça ao presidente para criar o seu.'});return;}
    const corpo=await lerCorpo(req);
    if(!corpo.nome||!corpo.senha){responder(res,400,{erro:'Informe nome e senha.'});return;}
    const salt=crypto.randomBytes(16).toString('hex');
    const usuario={nome:corpo.nome,papel:['presidente','vice-presidente'].includes(corpo.papel)?corpo.papel:'presidente',salt,hash:hashSenha(corpo.senha,salt)};
    banco.usuarios.push(usuario);gravar();
    responder(res,201,{token:tokenDe(usuario),usuario:{nome:usuario.nome,papel:usuario.papel}});return;
  }
  if(url.pathname==='/api/login'&&req.method==='POST'){
    const corpo=await lerCorpo(req);
    const nomeBusca=String(corpo.nome||'').trim().toLowerCase();const usuario=banco.usuarios.find(u=>String(u.nome).trim().toLowerCase()===nomeBusca);
    if(!usuario||hashSenha(corpo.senha||'',usuario.salt)!==usuario.hash){
      responder(res,401,{erro:banco.usuarios.length?'Nome ou senha inválidos. Confira maiúsculas e espaços.':'Nenhum usuário cadastrado neste servidor. Use Primeiro acesso para criar o usuário da diretoria.'});return;}
    responder(res,200,{token:tokenDe(usuario),usuario:{nome:usuario.nome,papel:usuario.papel}});return;
  }
  const autenticado=usuarioDoToken(req);
  if(!autenticado){responder(res,401,{erro:'Faça login.'});return;}
  if(url.pathname==='/api/usuarios'&&req.method==='GET'){
    responder(res,200,{usuarios:banco.usuarios.map(u=>({nome:u.nome,papel:u.papel,permissoes:u.permissoes||{}}))});return;
  }
  if(url.pathname==='/api/usuarios'&&req.method==='POST'){
    if(!['presidente','vice-presidente'].includes(autenticado.papel)){responder(res,403,{erro:'Só presidente ou vice-presidente cria usuários.'});return;}
    const corpo=await lerCorpo(req);
    if(!corpo.nome||!corpo.senha){responder(res,400,{erro:'Informe nome e senha.'});return;}
    if(banco.usuarios.some(u=>u.nome===corpo.nome)){responder(res,409,{erro:'Usuário já existe.'});return;}
    const salt=crypto.randomBytes(16).toString('hex');
    banco.usuarios.push({nome:corpo.nome,
      papel:['presidente','vice-presidente','tesoureiro','secretario','diretor-esporte','diretor-social','conselheiro'].includes(corpo.papel)?corpo.papel:'secretario',permissoes:corpo.permissoes||{},
      salt,hash:hashSenha(corpo.senha,salt)});
    gravar();responder(res,201,{ok:true});return;
  }
  if(url.pathname==='/api/estado'&&req.method==='GET'){
    responder(res,200,{estado:banco.estado,revisao:banco.revisao});return;
  }
  if(url.pathname==='/api/estado'&&req.method==='PUT'){
    const corpo=await lerCorpo(req);
    if(banco.estado&&corpo.revisaoBase!==banco.revisao){
      responder(res,409,{erro:'Conflito: outro aparelho atualizou os dados.'});return;}
    banco.estado=corpo.estado;banco.revisao++;gravar();
    responder(res,200,{revisao:banco.revisao});return;
  }
  responder(res,404,{erro:'Não encontrado.'});
};
let servidor;
if(process.env.CERT&&process.env.CHAVE){
  servidor=https.createServer({cert:fs.readFileSync(process.env.CERT),
    key:fs.readFileSync(process.env.CHAVE)},manipulador);
}else servidor=http.createServer(manipulador);
servidor.listen(PORTA,()=>{
  console.log('Baba Evangélico no ar: '+(process.env.CERT?'https':'http')+'://localhost:'+PORTA);
  console.log('Placar ao vivo: /placar');
});
