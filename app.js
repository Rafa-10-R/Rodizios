/* Rodízio — app estático, sem backend, sem login.
   Dados: data/restaurantes.json (352 restaurantes).
   Avaliações: localStorage, chave "avaliacoes-restaurantes-v1".
   Sincronização (opcional): arquivo avaliacoes.json no repositório
   Rafa-10-R/Rodizios, via GitHub Contents API. O token (fine-grained,
   Contents: Read and write só no repositório Rodizios) fica SÓ no
   navegador do usuário, na chave "rodizio-github-token" — nunca vai
   para o código, para o repositório nem para os logs. */
'use strict';

var STORAGE_KEY = 'avaliacoes-restaurantes-v1';
var APAGADAS_KEY = 'rodizio-avaliacoes-apagadas-v1';
var TOKEN_KEY = 'rodizio-github-token';
var SYNC_KEY = 'rodizio-github-sync';
/* Última vez que a lista de restaurantes foi carregada/atualizada.
   A data vem do cabeçalho Last-Modified do restaurantes.json quando
   o servidor envia; senão, é a hora em que o app verificou a lista.
   Nunca é inventada uma "data da base" que não exista. */
var ULTIMA_ATUALIZACAO_KEY = 'rodizio-ultima-atualizacao-dados';
/* Filtros salvos: busca e filtros voltam como estavam depois de
   deixar o app em segundo plano ou recarregar a página. A lista e as
   avaliações têm suas próprias chaves/arquivos e não entram aqui. */
var FILTROS_KEY = 'rodizio-filtros-v1';
var filtrosTimer = null;
var restauracaoPertoFeita = false; // "Perto de mim" só é pedido de novo 1x por visita
var GITHUB_OWNER = 'Rafa-10-R';
var GITHUB_REPO = 'Rodizios';
var GITHUB_BRANCH = 'main';
var GITHUB_ARQUIVO = 'avaliacoes.json';
var TIPOS = ['Pizzaria', 'Japonês', 'Churrascaria', 'Hamburgueria', 'Bar e boteco', 'Internacional', 'Árabe', 'Mexicano', 'Italiano', 'Lanchonete', 'Brasileiro', 'Café e doceria', 'Asiático', 'Frutos do mar', 'Outro'];
/* Zonas: Norte/Sul/Leste/Oeste/Centro só para a capital; ABC e Grande SP
   para a região metropolitana; Interior para as demais cidades de SP;
   Outra UF para os demais estados. "Não informado" quando não há
   bairro/cidade para classificar (redes sem unidade definida, delivery). */
var ZONAS = ['Centro', 'Norte', 'Sul', 'Leste', 'Oeste', 'ABC', 'Grande SP', 'Interior', 'Outra UF'];
var FAIXAS = [
  { valor: '$', rotulo: '$ — até R$ 49,99' },
  { valor: '$$', rotulo: '$$ — R$ 50,00 a R$ 79,99' },
  { valor: '$$$', rotulo: '$$$ — R$ 80,00 a R$ 109,99' },
  { valor: '$$$$', rotulo: '$$$$ — R$ 110,00 a R$ 149,99' },
  { valor: '$$$$$', rotulo: '$$$$$ — R$ 150,00 ou mais' },
  { valor: '__sem__', rotulo: 'Sem preço' }
];

var restaurantes = [];
var rodizioConfirmado = false; // filtro rápido: só tem_rodizio = "Sim"
var abertoAgora = false; // filtro rápido: só restaurantes confirmados abertos neste instante
var pertoDeMim = false; // "Perto de mim": só restaurantes a até RAIO_PERTO_KM da posição, ordenados por distância
var RAIO_PERTO_KM = 5; // raio do filtro "Perto de mim" (km, linha reta)
var posicaoUsuario = null; // {latitude, longitude} — só na memória, nunca salvo nem enviado
var gpsWatchId = null; // watchPosition ativo (pausado com o app em segundo plano)
var gpsUltimoRender = 0; // última atualização da lista por movimento do GPS
var mapa = null; // instância Leaflet (só existe com internet, carregada sob demanda)
var camadaMarcadores = null;
var camadaUsuario = null; // posição do usuário, fora do agrupamento
var mapaAberto = false;
var leafletCarregando = null;
var clusterCarregando = null;
var clusterDisponivel = false; // Leaflet.markercluster carregou do CDN
var marcadoresMapa = []; // { marcador, id, unidade, lat, lon }
var rotulosPermanentes = false; // nomes fixos nos marcadores quando o zoom >= 15
var avaliacoes = {}; // { id: { estrelas, comentario, data } }
var apagadas = {}; // { id: "AAAA-MM-DD" } — lápides de exclusão (ver mesclarAvaliacoes)
var modalId = null;
var estrelasSelecionadas = 0;
var syncTimer = null;
var sincronizando = false;
var iniciado = false;

function $(id) { return document.getElementById(id); }

function normalizar(texto) {
  return String(texto || '').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function carregarAvaliacoes() {
  try {
    var raw = localStorage.getItem(STORAGE_KEY);
    avaliacoes = raw ? JSON.parse(raw) : {};
    if (!avaliacoes || typeof avaliacoes !== 'object') avaliacoes = {};
  } catch (e) { avaliacoes = {}; }
}

function salvarAvaliacoes() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(avaliacoes)); }
  catch (e) { alert('Não foi possível salvar a avaliação neste navegador.'); }
}

function carregarApagadas() {
  try {
    var raw = localStorage.getItem(APAGADAS_KEY);
    apagadas = raw ? JSON.parse(raw) : {};
    if (!apagadas || typeof apagadas !== 'object') apagadas = {};
  } catch (e) { apagadas = {}; }
}

function salvarApagadas() {
  try { localStorage.setItem(APAGADAS_KEY, JSON.stringify(apagadas)); }
  catch (e) { /* silencioso */ }
}

/* ---------- Sincronização com o GitHub (avaliacoes.json) ---------- */
/* O token fica SÓ neste aparelho (localStorage, chave TOKEN_KEY).
   Nunca é registrado em log nem exibido inteiro na tela. */

function obterToken() {
  try { return (localStorage.getItem(TOKEN_KEY) || '').trim(); }
  catch (e) { return ''; }
}

function tokenMascarado() {
  var t = obterToken();
  return t ? '…' + t.slice(-4) : '';
}

function githubUrl() {
  return 'https://api.github.com/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO +
    '/contents/' + GITHUB_ARQUIVO;
}

function githubHeaders(token) {
  return {
    'Authorization': 'Bearer ' + token,
    'Accept': 'application/vnd.github+json',
    'Content-Type': 'application/json'
  };
}

/* base64 com acentos: btoa direto quebra com UTF-8. */
function base64Utf8Encode(texto) {
  if (typeof TextEncoder !== 'undefined') {
    var bytes = new TextEncoder().encode(texto);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  return btoa(unescape(encodeURIComponent(texto)));
}

function base64Utf8Decode(b64) {
  var bin = atob(b64.replace(/\s/g, ''));
  if (typeof TextDecoder !== 'undefined') {
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }
  return decodeURIComponent(escape(bin));
}

function validarAvaliacao(v) {
  if (!v || typeof v !== 'object') return null;
  var estrelas = Number(v.estrelas);
  if (estrelas < 1 || estrelas > 5) return null;
  return {
    estrelas: estrelas,
    comentario: String(v.comentario || '').slice(0, 500),
    data: String(v.data || hojeISO())
  };
}

function validarMapaAvaliacoes(dados) {
  var mapa = {};
  if (!dados || typeof dados !== 'object') return mapa;
  Object.keys(dados).forEach(function (id) {
    var v = validarAvaliacao(dados[id]);
    if (v) mapa[id] = v;
  });
  return mapa;
}

/* Mescla: por restaurante, vence a avaliação com a `data` mais recente;
   em empate, vence a local. O que só existe de um lado continua no
   resultado — EXCETO o que foi apagado: apagar registra uma lápide
   (id → data da exclusão) em `apagadas`. Sem isso, a exclusão nunca
   se propagaria: o GET antes do PUT traria a avaliação apagada de
   volta do GitHub. Regra da lápide: uma entrada remota só volta se a
   `data` dela for mais recente que a exclusão (ex.: avaliado de novo
   em outro aparelho depois de apagar aqui); nesse caso a lápide some. */
function mesclarAvaliacoes(local, remoto) {
  var resultado = {};
  Object.keys(remoto).forEach(function (id) { resultado[id] = remoto[id]; });
  Object.keys(local).forEach(function (id) {
    var l = local[id], r = resultado[id];
    if (!r) { resultado[id] = l; return; }
    var dl = String(l.data || ''), dr = String(r.data || '');
    if (dl >= dr) resultado[id] = l; // empate: vence a local
  });
  var mudouLapides = false;
  Object.keys(apagadas).forEach(function (id) {
    var entrada = resultado[id];
    if (!entrada) { return; }
    if (String(apagadas[id] || '') >= String(entrada.data || '')) {
      delete resultado[id]; // exclusão é mais recente: não ressuscita
    } else {
      delete apagadas[id]; // avaliação mais recente que a exclusão: volta
      mudouLapides = true;
    }
  });
  if (mudouLapides) salvarApagadas();
  return resultado;
}

function formatarHora(iso) {
  try {
    var d = new Date(iso);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  } catch (e) { return ''; }
}

function atualizarStatusSync(texto) {
  var el = $('status-sync');
  if (el) el.textContent = texto;
  var msg = $('msg-sync');
  if (msg) msg.textContent = texto;
}

function mostrarStatusSyncInicial() {
  var token = obterToken();
  if (!token) { atualizarStatusSync('Não sincronizado'); return; }
  var ultimo = null;
  try { ultimo = localStorage.getItem(SYNC_KEY); } catch (e) { ultimo = null; }
  atualizarStatusSync(ultimo
    ? 'Sincronizado em ' + formatarHora(ultimo)
    : 'Sincronização configurada');
}

function marcarSincronizado() {
  try { localStorage.setItem(SYNC_KEY, new Date().toISOString()); } catch (e) { /* silencioso */ }
  atualizarStatusSync('Sincronizado em ' + formatarHora(new Date().toISOString()));
}

/* GET do avaliacoes.json: { dados, sha } ou { dados: null, sha: null }
   quando o arquivo ainda não existe (404). Lança erro com .status. */
function githubLerAvaliacoes(token) {
  return fetch(githubUrl(), { method: 'GET', headers: githubHeaders(token), cache: 'no-store' })
    .then(function (resp) {
      if (resp.status === 404) return { dados: null, sha: null };
      if (!resp.ok) {
        var err = new Error('GitHub HTTP ' + resp.status);
        err.status = resp.status;
        throw err;
      }
      return resp.json();
    })
    .then(function (json) {
      if (!json) return { dados: null, sha: null };
      var dados = {};
      try { dados = validarMapaAvaliacoes(JSON.parse(base64Utf8Decode(json.content || ''))); }
      catch (e) { dados = {}; }
      return { dados: dados, sha: json.sha || null };
    });
}

function githubEscreverAvaliacoes(token, mapa, sha) {
  var corpo = {
    message: 'Atualiza avaliações',
    content: base64Utf8Encode(JSON.stringify(mapa, null, 2) + '\n'),
    branch: GITHUB_BRANCH
  };
  if (sha) corpo.sha = sha;
  return fetch(githubUrl(), { method: 'PUT', headers: githubHeaders(token), body: JSON.stringify(corpo) })
    .then(function (resp) {
      if (!resp.ok) {
        var err = new Error('GitHub HTTP ' + resp.status);
        err.status = resp.status;
        throw err;
      }
      return resp.json();
    });
}

function erroSyncLegivel(err) {
  if (err && err.status === 401) return 'Token inválido ou expirado. Crie um novo token e configure de novo.';
  if (err && err.status === 403) return 'Token sem permissão para este repositório. Confira as permissões do token.';
  if (err && err.status === 404) return 'Repositório não encontrado. Confira o nome do repositório.';
  if (err && err.name === 'TypeError') return 'Sem internet. Avaliação salva só neste aparelho.';
  return 'Não foi possível sincronizar agora. Avaliação salva só neste aparelho.';
}

/* Baixa o arquivo do GitHub, mescla com o local e salva o resultado.
   Usado ao abrir o app com token configurado. Nunca apaga o local. */
function baixarESincronizar() {
  var token = obterToken();
  if (!token) return Promise.resolve(false);
  if (sincronizando) return Promise.resolve(false);
  sincronizando = true;
  atualizarStatusSync('Sincronizando…');
  return githubLerAvaliacoes(token)
    .then(function (remoto) {
      if (remoto.dados === null) {
        // Arquivo ainda não existe no GitHub: cria com o que já há local.
        if (Object.keys(avaliacoes).length === 0) {
          atualizarStatusSync('Sincronização configurada');
          return false;
        }
        return githubEscreverAvaliacoes(token, avaliacoes, null)
          .then(function () { marcarSincronizado(); return true; });
      }
      avaliacoes = mesclarAvaliacoes(avaliacoes, remoto.dados);
      salvarAvaliacoes();
      renderizar();
      // Envia a mescla de volta, para o GitHub ficar igual ao local.
      return githubEscreverAvaliacoes(token, avaliacoes, remoto.sha)
        .then(function () { marcarSincronizado(); return true; });
    })
    .catch(function (err) {
      atualizarStatusSync(erroSyncLegivel(err));
      return false;
    })
    .then(function (ok) { sincronizando = false; return ok; });
}

/* Envia as avaliações locais para o GitHub. Antes de escrever, lê o
   arquivo remoto e mescla, para não apagar o que veio de outro aparelho.
   Em conflito 409, tenta de novo uma vez com o SHA atualizado. */
function sincronizar() {
  var token = obterToken();
  if (!token) {
    atualizarStatusSync('Configure o token para sincronizar.');
    abrirPainelSync();
    return Promise.resolve(false);
  }
  if (sincronizando) return Promise.resolve(false);
  sincronizando = true;
  atualizarStatusSync('Sincronizando…');
  var tentativa = 0;
  function tentar() {
    tentativa++;
    return githubLerAvaliacoes(token)
      .then(function (remoto) {
        var base = remoto.dados === null ? {} : remoto.dados;
        avaliacoes = mesclarAvaliacoes(avaliacoes, base);
        salvarAvaliacoes();
        renderizar();
        return githubEscreverAvaliacoes(token, avaliacoes, remoto.sha);
      })
      .catch(function (err) {
        if (err && err.status === 409 && tentativa < 2) return tentar();
        throw err;
      });
  }
  return tentar()
    .then(function () { marcarSincronizado(); return true; })
    .catch(function (err) {
      atualizarStatusSync(erroSyncLegivel(err));
      return false;
    })
    .then(function (ok) { sincronizando = false; return ok; });
}

/* Dispara a sincronização em segundo plano, sem travar a tela. */
function agendarSync() {
  if (!obterToken()) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(function () { sincronizar(); }, 800);
}

/* Avaliação efetiva: localStorage (v1) tem prioridade; se o JSON já trouxer
   média/total, usa esses valores. Sem nada, é "Sem avaliação". */
function avaliacaoDe(r) {
  var local = avaliacoes[r.id];
  if (local && local.estrelas) {
    return { media: Number(local.estrelas), total: 1, local: local };
  }
  if (r.avaliacao_media != null && r.total_avaliacoes) {
    return { media: Number(r.avaliacao_media), total: Number(r.total_avaliacoes), local: null };
  }
  if (Array.isArray(r.avaliacoes) && r.avaliacoes.length) {
    var soma = r.avaliacoes.reduce(function (a, x) { return a + Number(x.estrelas || 0); }, 0);
    return { media: soma / r.avaliacoes.length, total: r.avaliacoes.length, local: null };
  }
  return { media: null, total: 0, local: null };
}

function faixaEstrelas(media) {
  if (media == null) return 'sem';
  if (media >= 4.5) return '5';
  if (media >= 3.5) return '4';
  if (media >= 2.5) return '3';
  if (media >= 1.5) return '2';
  return '1';
}

function estrelasTexto(media) {
  if (media == null) return 'Sem avaliação';
  var cheias = Math.round(media);
  var s = '';
  for (var i = 1; i <= 5; i++) s += (i <= cheias ? '★' : '☆');
  return s + ' ' + String(media).replace('.', ',');
}

function escapar(texto) {
  return String(texto == null ? '' : texto)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* Iniciais para o avatar de fallback quando não há foto (ou a foto
   do Instagram expirou): primeira letra das duas primeiras palavras. */
function iniciaisDe(nome) {
  var palavras = String(nome || '').replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/)
    .filter(function (p) { return p; });
  if (!palavras.length) return '?';
  var ini = palavras[0].charAt(0);
  if (palavras.length > 1) ini += palavras[1].charAt(0);
  return ini.toUpperCase();
}

function localidade(r) {
  var partes = [r.bairro, r.cidade, r.estado].filter(function (x) { return x; });
  return partes.length ? partes.join(' · ') : 'Local não informado';
}

function precoExibicao(r) {
  if (r.faixa_preco) return r.faixa_preco;
  return 'Sem preço';
}

/* ---------- Filtros ---------- */

function lerFiltros() {
  var tipos = Array.prototype.slice.call(document.querySelectorAll('#filtro-tipo input:checked')).map(function (el) { return el.value; });
  var zonas = Array.prototype.slice.call(document.querySelectorAll('#filtro-zona input:checked')).map(function (el) { return el.value; });
  var precos = Array.prototype.slice.call(document.querySelectorAll('#filtro-preco input:checked')).map(function (el) { return el.value; });
  // "Aberto em:" — dias marcados no painel (0=dom … 6=sáb).
  var dias = Array.prototype.slice.call(document.querySelectorAll('#filtro-dias input:checked')).map(function (el) { return Number(el.value); });
  var av = document.querySelector('#filtro-avaliacao input:checked');
  return {
    busca: normalizar($('busca').value.trim()),
    tipos: tipos,
    zonas: zonas,
    precos: precos,
    dias: dias,
    bairro: $('filtro-bairro').value,
    estado: $('filtro-estado').value,
    avaliacao: av ? av.value : '',
    rodizioConfirmado: rodizioConfirmado,
    abertoAgora: abertoAgora,
    ordenacao: $('ordenacao').value
  };
}

/* ---------- Filtros persistentes (localStorage) ---------- */
/* Salva busca, chips, filtros do painel (incl. dias de "Aberto em:"),
   ordenação e os botões "Rodízio confirmado" / "Aberto agora" /
   "Perto de mim" a cada mudança
   (com debounce, para não gravar a cada tecla). A posição em si
   nunca é salva: só o estado do botão, e a localização é pedida
   de novo ao voltar (ver tentarRestaurarPertoDeMim). */

function salvarFiltros() {
  try {
    var f = lerFiltros();
    localStorage.setItem(FILTROS_KEY, JSON.stringify({
      busca: $('busca').value,
      tipos: f.tipos,
      zonas: f.zonas,
      precos: f.precos,
      dias: f.dias,
      bairro: f.bairro,
      estado: f.estado,
      avaliacao: f.avaliacao,
      ordenacao: f.ordenacao,
      rodizioConfirmado: rodizioConfirmado,
      abertoAgora: abertoAgora,
      pertoDeMim: pertoDeMim,
      painelFiltrosAberto: !$('painel-filtros').hidden
    }));
  } catch (e) { /* silencioso */ }
}

function agendarSalvarFiltros() {
  if (filtrosTimer) clearTimeout(filtrosTimer);
  filtrosTimer = setTimeout(salvarFiltros, 300);
}

function restaurarFiltros() {
  var salvo = null;
  try { salvo = JSON.parse(localStorage.getItem(FILTROS_KEY) || 'null'); } catch (e) { salvo = null; }
  if (!salvo || typeof salvo !== 'object') return;
  if (typeof salvo.busca === 'string') $('busca').value = salvo.busca;
  function marcar(raiz, valores, validos) {
    var lista = Array.isArray(valores) ? valores : [];
    document.querySelectorAll(raiz + ' input').forEach(function (el) {
      el.checked = lista.indexOf(el.value) !== -1 && (!validos || validos.indexOf(el.value) !== -1);
    });
  }
  marcar('#filtro-tipo', salvo.tipos, TIPOS);
  marcar('#filtro-zona', salvo.zonas, ZONAS.concat(['Não informado']));
  marcar('#filtro-preco', salvo.precos, FAIXAS.map(function (x) { return x.valor; }));
  // Dias de "Aberto em:". Migração do estado antigo: quem tinha o
  // botão "Aberto hoje" ligado volta com o dia de hoje marcado.
  var diasSalvos = Array.isArray(salvo.dias)
    ? salvo.dias.filter(function (d) { return [0, 1, 2, 3, 4, 5, 6].indexOf(d) !== -1; }).map(String)
    : (salvo.abertoHoje ? [String(new Date().getDay())] : []);
  marcar('#filtro-dias', diasSalvos, ['0', '1', '2', '3', '4', '5', '6']);
  function selecionar(select, valor) {
    if (typeof valor !== 'string' || !select) return;
    for (var i = 0; i < select.options.length; i++) {
      if (select.options[i].value === valor) { select.value = valor; return; }
    }
  }
  selecionar($('filtro-bairro'), salvo.bairro);
  selecionar($('filtro-estado'), salvo.estado);
  if (salvo.avaliacao === '' || salvo.avaliacao === 'sem' ||
      ['1', '2', '3', '4', '5'].indexOf(salvo.avaliacao) !== -1) {
    var radio = document.querySelector('#filtro-avaliacao input[value="' + salvo.avaliacao + '"]');
    if (radio) radio.checked = true;
  }
  if (['nome', 'preco', 'avaliacao', 'distancia'].indexOf(salvo.ordenacao) !== -1) {
    $('ordenacao').value = salvo.ordenacao;
  }
  definirRodizioConfirmado(!!salvo.rodizioConfirmado);
  definirAbertoAgora(!!salvo.abertoAgora);
  // "Perto de mim": o botão volta ligado; a posição é pedida de novo
  // em tentarRestaurarPertoDeMim (sem posição salva, nunca inventada).
  if (salvo.pertoDeMim) definirPertoDeMim(true);
  if (salvo.painelFiltrosAberto) abrirFiltros();
}

/* Pede a localização de novo quando o app volta com "Perto de mim"
   ligado. Sem gesto do usuário o navegador pode bloquear (ou o
   usuário pode negar): nesse caso o botão desliga e aparece a
   mensagem de sempre, e os outros filtros continuam restaurados. */
function tentarRestaurarPertoDeMim() {
  if (restauracaoPertoFeita) return;
  restauracaoPertoFeita = true;
  if (!pertoDeMim) return;
  if (posicaoUsuario) { renderizar(); return; }
  if (!navigator.geolocation) { definirPertoDeMim(false); renderizar(); return; }
  navigator.geolocation.getCurrentPosition(function (pos) {
    registrarPosicao(pos);
    esconderErroLocalizacao();
    renderizar();
  }, function () {
    definirPertoDeMim(false);
    mostrarErroLocalizacao('Não consegui sua localização — verifique a permissão do navegador.');
    renderizar();
  }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
}

/* GPS automático (pedido do Rafa, 24/12/2026): ao abrir o app, pede
   a localização para a distância aparecer em cada card e o mapa já
   abrir na posição dele — sem precisar tocar em "Perto de mim", que
   continua sendo só o filtro de 5 km. A posição fica só na memória,
   nunca é salva nem enviada. Sem permissão, nada trava: os cards
   ficam sem distância e aparece uma dica discreta de como ativar. */
function registrarPosicao(pos) {
  posicaoUsuario = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
  var dica = $('dica-gps');
  if (dica) dica.hidden = true;
  marcarBotaoPosicao();
}

function mostrarDicaGps() {
  var dica = $('dica-gps');
  if (dica && !posicaoUsuario) dica.hidden = false;
}

function iniciarGpsAutomatico() {
  if (!navigator.geolocation) { mostrarDicaGps(); return; }
  navigator.geolocation.getCurrentPosition(function (pos) {
    registrarPosicao(pos);
    if (restaurantes.length) renderizar();
    acompanharPosicao();
  }, function (err) {
    // Negado/indisponível: sem erro na tela, só a dica discreta.
    if (err && err.code === 1) mostrarDicaGps();
  }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
}

/* Acompanha o deslocamento com parcimônia: só re-renderiza se a
   posição mudou mais de ~100 m e pelo menos 30 s desde a última vez.
   Pausa com o app em segundo plano para não gastar bateria. */
function acompanharPosicao() {
  if (!navigator.geolocation || gpsWatchId != null) return;
  if (document.visibilityState && document.visibilityState !== 'visible') return;
  gpsWatchId = navigator.geolocation.watchPosition(function (pos) {
    var anterior = posicaoUsuario;
    registrarPosicao(pos);
    if (!restaurantes.length) return;
    var agora = Date.now();
    var moveu = !anterior || haversineKm(anterior.latitude, anterior.longitude,
      posicaoUsuario.latitude, posicaoUsuario.longitude) > 0.1;
    if (moveu && agora - gpsUltimoRender > 30000) {
      gpsUltimoRender = agora;
      renderizar();
    }
  }, function () { /* silencioso: mantém a última posição conhecida */ },
  { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 });
}

function pausarGps() {
  if (gpsWatchId != null && navigator.geolocation) {
    navigator.geolocation.clearWatch(gpsWatchId);
    gpsWatchId = null;
  }
}

/* "Aberto em:" (painel +Filtros): só entra quem tem o dia confirmado
   no campo `dias` (0=dom … 6=sáb) em QUALQUER um dos dias marcados.
   Restaurante sem dias informados NÃO aparece como aberto — dia
   desconhecido não é dia aberto. Restaurante com várias unidades
   entra se QUALQUER unidade abrir no dia. */
function abertoNoDia(r, diaSemana) {
  if (Array.isArray(r.dias) && r.dias.indexOf(diaSemana) !== -1) return true;
  if (Array.isArray(r.unidades)) {
    for (var i = 0; i < r.unidades.length; i++) {
      var u = r.unidades[i];
      if (Array.isArray(u.dias) && u.dias.indexOf(diaSemana) !== -1) return true;
    }
  }
  return false;
}

/* ---------- "Aberto agora" (parser de horários) ---------- */
/* O campo `horarios_texto` é texto livre ("11h - 23h45",
   "Seg e Ter 11h30–17h; Qua e Qui 11h30–23h; Sex e Sáb 11h30–00h;
   Dom 11h30–19h", "11h30–15h / 18h–22h",
   "18h–23h30 (Sáb e Dom a partir das 12h)",
   "Rodízio: Sáb, 12h–22h"). Este parser transforma o texto em
   intervalos por dia da semana, sem inventar nada: sem horário ou
   com texto que não dá para transformar em ao menos um intervalo, o
   restaurante NÃO aparece como aberto agora — continua na lista
   normal e em "Aberto em:", só não entra em "Aberto agora".
   Rótulo do botão é estático ("Aberto agora", sem a hora): a hora
   viva no rótulo exigiria um relógio e complicaria os testes. */

var DIA_POR_NOME = {
  dom: 0, domingo: 0,
  seg: 1, segunda: 1,
  ter: 2, terca: 2,
  qua: 3, quarta: 3,
  qui: 4, quinta: 4,
  sex: 5, sexta: 5,
  sab: 6, sabado: 6
};

/* "Seg a Qui", "Ter-Qui, Dom", "Sex e Sáb", "Dom a Sex",
   "Todos os dias". Devolve dias (0=dom..6=sáb) ou null sem dia.
   Procura os nomes dos dias por posição: "Sex e Sáb até 23h" dá
   [5,6] (o "até 23h" não pode "colar" no Sáb e fazê-lo sumir). */
function parseDiasExpressao(texto) {
  if (texto == null) return null;
  var t = normalizar(texto);
  if (/todos os dias/.test(t)) return [0, 1, 2, 3, 4, 5, 6];
  var re = /\b(domingo|dom|segunda|seg|terca|ter|quarta|qua|quinta|qui|sexta|sex|sabado|sab)\b/g;
  var ocorr = [], m;
  while ((m = re.exec(t)) !== null) {
    ocorr.push({ dia: DIA_POR_NOME[m[1]], inicio: m.index, fim: m.index + m[0].length });
  }
  if (!ocorr.length) return null;
  var dias = {};
  for (var i = 0; i < ocorr.length; i++) {
    var cur = ocorr[i];
    var prox = ocorr[i + 1];
    if (prox) {
      var entre = t.slice(cur.fim, prox.inicio);
      if (/^\s*(a|-)\s*$/.test(entre)) {
        // Faixa "X a Y" / "X-Y", com volta (ex.: "Sex a Dom" = 5,6,0).
        var d = cur.dia, n = 0;
        while (n < 7) {
          dias[d] = true;
          if (d === prox.dia) break;
          d = (d + 1) % 7; n++;
        }
        i++; // consome o próximo nome
        continue;
      }
    }
    dias[cur.dia] = true;
  }
  return Object.keys(dias).map(Number).sort(function (a, b) { return a - b; });
}

/* Verdadeiro quando o texto é SÓ uma expressão de dias ("Seg-Qui",
   "Dom, Qua, Qui", "Sex e Sáb"). "Sex e Sáb até 23h" não é pura. */
function ehExpressaoDiasPura(texto) {
  var limpo = normalizar(limparPrefixoDias(texto));
  var resto = limpo
    .replace(/todos os dias/g, '')
    .replace(/\b(domingo|dom|segunda|seg|terca|ter|quarta|qua|quinta|qui|sexta|sex|sabado|sab)\b/g, '')
    .replace(/[\s,;:\-\/–e]+/g, ' ')
    .trim();
  return resto === '';
}

/* "11h30" -> 690. "24h" -> 1440. null quando inválido. */
function tempoParaMinutos(h, m) {
  var hora = Number(h), min = m ? Number(m) : 0;
  if (hora < 0 || hora > 24 || min < 0 || min > 59) return null;
  if (hora === 24 && min !== 0) return null;
  return hora * 60 + min;
}

/* Normaliza um intervalo: fim 0h vira 24h; fim <= início cruza a
   meia-noite (ex.: "17h - 1h" vira 17h–25h). */
function normalizarIntervalo(ini, fim) {
  if (ini == null || fim == null) return null;
  if (fim === 0) fim = 1440;
  if (fim <= ini) fim += 1440;
  if (fim - ini > 24 * 60 || fim - ini <= 0) return null;
  return { ini: ini, fim: fim };
}

/* Tira do começo de um trecho palavras que não são dias, para achar
   o qualificador de dias: "Almoço Seg a Sex" -> "Seg a Sex". */
function limparPrefixoDias(texto) {
  return String(texto || '')
    .replace(/almoço|almoco|jantar|noite|buffet|rodízio|rodizio|de pizza|só|so|delivery|todos os dias: /gi, ' ')
    .replace(/[:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/* Divide o texto em trechos de nível superior, fora dos parênteses:
   ';' e '·' sempre; '/' só entre horários ("15h / 18h"), nunca em
   "Sex/Sáb". */
function dividirTrechos(texto) {
  var out = [];
  var atual = '';
  var i = 0;
  while (i < texto.length) {
    var c = texto[i];
    if (c === ';' || c === '·') {
      out.push(atual); atual = ''; i++;
    } else if (c === '/') {
      var antes = atual.replace(/\s+$/, '').slice(-1);
      var depois = texto[i + 1] || '';
      if (/[0-9h)]/.test(antes) && /\d/.test(depois)) { out.push(atual); atual = ''; i++; }
      else { atual += c; i++; }
    } else { atual += c; i++; }
  }
  out.push(atual);
  return out.map(function (s) { return s.trim(); }).filter(function (s) { return s; });
}

/* Extrai grupos "(...)" do texto, substituindo por marcadores §N.
   Devolve { texto, grupos }. */
function extrairGrupos(texto) {
  var grupos = [];
  var novo = texto.replace(/\(([^()]*)\)/g, function (m, conteudo) {
    grupos.push(conteudo);
    return ' §' + (grupos.length - 1) + ' ';
  });
  return { texto: novo, grupos: grupos };
}

function novoAcumulador() {
  return { regrasBase: [], regrasExcecao: [], overrides: [], iniciosAbertos: [] };
}

/* Analisa um trecho (ou subtrecho de grupo) e acumula regras/overrides.
   escopoHeranca: dias a usar quando o trecho não tem qualificador
   próprio (null = todos os dias). emGrupo: dentro de parênteses,
   "a partir das" vira override de início em vez de início aberto.
   Devolve o escopo final (para o próximo subtrecho herdar, ex.:
   "Sáb 12h-16h / 19h-23h"). */
function parseTrecho(trecho, grupos, acc, escopoHeranca, emGrupo) {
  var escopoAtual = escopoHeranca || null; // null = todos os dias
  var ultimaFaixa = null; // { dias, intervalos } da última faixa encontrada
  var reToken = /(§\d+)|(\d{1,2}h\d{0,2}\s*-\s*\d{1,2}h\d{0,2})|(\b24h\b)|(a partir das\s+\d{1,2}h\d{0,2})|(até\s+\d{1,2}h\d{0,2})/g;
  var pos = 0, m;
  function escopoDoTrecho(ate) {
    var gap = trecho.slice(pos, ate);
    var limpo = limparPrefixoDias(gap);
    var dias = parseDiasExpressao(limpo);
    if (dias) escopoAtual = dias;
    return escopoAtual;
  }
  function registrarFaixa(iniMin, fimMin, dias) {
    var iv = normalizarIntervalo(iniMin, fimMin);
    if (!iv) return;
    // explícito: o texto diz o dia (ex.: "Sáb 11h-18h"). Herdado:
    // faixa sem dia, que vale para todos os dias de `dias` — nunca
    // sozinha prova que um dia fora de `dias` está aberto.
    iv.explicito = dias != null;
    var regra = { dias: dias, intervalos: [iv] };
    acc.regrasBase.push(regra);
    ultimaFaixa = regra;
  }
  while ((m = reToken.exec(trecho)) !== null) {
    var token = m[0];
    var indice = m.index;
    if (/^§\d+$/.test(token)) {
      // Grupo entre parênteses: analisa o conteúdo como subtrechos.
      var gi = Number(token.slice(1));
      var conteudo = grupos[gi] || '';
      if (/rod[íi]zio/i.test(conteudo)) { pos = reToken.lastIndex; continue; } // sobre o rodízio, não sobre abrir
      var subAcc = novoAcumulador();
      var subTrechos = dividirTrechos(conteudo);
      var escopoGrupo = escopoAtual;
      for (var s = 0; s < subTrechos.length; s++) {
        escopoGrupo = parseTrecho(subTrechos[s], grupos, subAcc, escopoGrupo, true);
      }
      // Subtrecho com faixas e dias próprios vira regra de exceção;
      // subtrecho sem faixas e sem dias (ex.: "(só jantar)") é ignorado.
      // Faixa "pura de dias" (sem tempos) vira escopo retroativo.
      var tinhaFaixa = false;
      for (var r = 0; r < subAcc.regrasBase.length; r++) {
        acc.regrasExcecao.push(subAcc.regrasBase[r]);
        tinhaFaixa = true;
      }
      for (var o = 0; o < subAcc.overrides.length; o++) acc.overrides.push(subAcc.overrides[o]);
      for (var a = 0; a < subAcc.iniciosAbertos.length; a++) acc.iniciosAbertos.push(subAcc.iniciosAbertos[a]);
      if (!tinhaFaixa && subAcc.regrasBase.length === 0 && ehExpressaoDiasPura(conteudo)) {
        // "(Seg-Qui)": só dias, sem tempos — escopo retroativo da última
        // faixa deste trecho. Grupos com "até"/"a partir" não entram aqui.
        var diasGrupo = parseDiasExpressao(limparPrefixoDias(conteudo));
        if (diasGrupo) {
          if (ultimaFaixa) ultimaFaixa.dias = diasGrupo;
          escopoAtual = diasGrupo;
        }
      }
      pos = reToken.lastIndex;
      continue;
    }
    if (/^\d{1,2}h\d{0,2}\s*-/.test(token)) {
      var partes = token.match(/(\d{1,2})h(\d{2})?\s*-\s*(\d{1,2})h(\d{2})?/);
      var ini = tempoParaMinutos(partes[1], partes[2]);
      var fim = tempoParaMinutos(partes[3], partes[4]);
      var diasFaixa = escopoDoTrecho(indice);
      registrarFaixa(ini, fim, diasFaixa);
      pos = reToken.lastIndex;
      continue;
    }
    if (token === '24h') {
      var dias24 = escopoDoTrecho(indice);
      registrarFaixa(0, 1440, dias24);
      pos = reToken.lastIndex;
      continue;
    }
    if (/^a partir das/.test(token)) {
      var hp = token.match(/(\d{1,2})h(\d{2})?/);
      var iniA = tempoParaMinutos(hp[1], hp[2]);
      var diasA = escopoDoTrecho(indice);
      if (iniA != null) {
        if (emGrupo) {
          // Dentro do parêntese, "a partir das X" muda a abertura.
          acc.overrides.push({ dias: diasA, ini: iniA, alvo: 'primeiro' });
        } else {
          acc.iniciosAbertos.push({ ini: iniA, dias: diasA });
        }
      }
      pos = reToken.lastIndex;
      continue;
    }
    if (/^até/.test(token)) {
      var ht = token.match(/(\d{1,2})h(\d{2})?/);
      var fimA = tempoParaMinutos(ht[1], ht[2]);
      if (fimA != null) {
        acc.overrides.push({ dias: escopoDoTrecho(indice), fim: fimA, alvo: /almo[cç]o/i.test(trecho.slice(pos, indice)) ? 'primeiro' : 'ultimo' });
      }
      pos = reToken.lastIndex;
      continue;
    }
    pos = reToken.lastIndex;
  }
  return escopoAtual;
}

/* Aplica overrides de um trecho aos intervalos daquele dia.
   ini-override mexe no primeiro intervalo; fim-override, no último
   (ou no primeiro quando menciona "almoço"). */
function aplicarOverrides(intervalos, overrides, dia) {
  var lista = intervalos.slice();
  if (!lista.length) return lista;
  lista.sort(function (a, b) { return a.ini - b.ini; });
  overrides.forEach(function (ov) {
    if (ov.dias && ov.dias.indexOf(dia) === -1) return;
    if (ov.ini != null) {
      var alvoIni = lista[0];
      if (ov.ini < alvoIni.fim) lista[0] = { ini: ov.ini, fim: alvoIni.fim, explicito: alvoIni.explicito };
    }
    if (ov.fim != null) {
      var alvoFim = ov.alvo === 'primeiro' ? lista[0] : lista[lista.length - 1];
      var idx = lista.indexOf(alvoFim);
      var fim = ov.fim === 0 ? 1440 : ov.fim;
      if (fim <= alvoFim.ini) fim += 1440;
      if (fim > alvoFim.ini) lista[idx] = { ini: alvoFim.ini, fim: fim, explicito: alvoFim.explicito };
    }
  });
  return lista;
}

/* Regra de exceção "abrangente": cobre almoço e jantar — nesse caso
   ela substitui a base do dia, em vez de se somar a ela. */
function intervaloCobre(iv) {
  if (iv.fim - iv.ini >= 24 * 60) return true;
  return iv.ini <= 15 * 60 && iv.fim >= 18 * 60;
}

function fundirIntervalos(lista) {
  var l = lista.slice().sort(function (a, b) { return a.ini - b.ini; });
  var out = [];
  l.forEach(function (iv) {
    var ultimo = out[out.length - 1];
    if (ultimo && iv.ini <= ultimo.fim) {
      if (iv.fim > ultimo.fim) ultimo.fim = iv.fim;
      ultimo.explicito = ultimo.explicito || iv.explicito;
    } else out.push({ ini: iv.ini, fim: iv.fim, explicito: !!iv.explicito });
  });
  return out;
}

/* Parse principal: devolve { porDia: [7 listas], parseavel: bool,
   intervalosTotais: n }. */
function parseHorarios(texto) {
  var porDia = [[], [], [], [], [], [], []];
  if (!texto || typeof texto !== 'string') return { porDia: porDia, parseavel: false, intervalosTotais: 0 };
  var t = texto.replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
  if (!t) return { porDia: porDia, parseavel: false, intervalosTotais: 0 };
  var ext = extrairGrupos(t);
  var trechos = dividirTrechos(ext.texto);
  var total = 0;
  trechos.forEach(function (trecho) {
    var acc = novoAcumulador();
    parseTrecho(trecho, ext.grupos, acc, null);
    // Intervalos por dia vindos das regras base e das de exceção.
    for (var dia = 0; dia < 7; dia++) {
      var baseDoDia = [];
      acc.regrasBase.forEach(function (regra) {
        if (!regra.dias || regra.dias.indexOf(dia) !== -1) baseDoDia = baseDoDia.concat(regra.intervalos);
      });
      var excecaoDoDia = [];
      var excecaoAbrangente = false;
      acc.regrasExcecao.forEach(function (regra) {
        if (!regra.dias || regra.dias.indexOf(dia) !== -1) {
          excecaoDoDia = excecaoDoDia.concat(regra.intervalos);
          if (regra.intervalos.some(intervaloCobre)) excecaoAbrangente = true;
        }
      });
      var intervalos = excecaoAbrangente ? excecaoDoDia : baseDoDia.concat(excecaoDoDia);
      // Início aberto ("a partir das X") + override de fim no mesmo dia.
      acc.iniciosAbertos.forEach(function (ia) {
        if (ia.dias && ia.dias.indexOf(dia) === -1) return;
        acc.overrides.forEach(function (ov) {
          if (ov.fim == null) return;
          if (ov.dias && ov.dias.indexOf(dia) === -1) return;
          var fim = ov.fim === 0 ? 1440 : ov.fim;
          if (fim <= ia.ini) fim += 1440;
          intervalos.push({ ini: ia.ini, fim: fim, explicito: ia.dias != null });
        });
      });
      intervalos = aplicarOverrides(intervalos, acc.overrides, dia);
      intervalos = fundirIntervalos(intervalos);
      porDia[dia] = porDia[dia].concat(intervalos);
    }
  });
  for (var d = 0; d < 7; d++) {
    porDia[d] = fundirIntervalos(porDia[d]);
    total += porDia[d].length;
  }
  return { porDia: porDia, parseavel: total > 0, intervalosTotais: total };
}

/* Um intervalo prova abertura num dia quando é explícito para ele
   (o texto diz o dia) ou quando é herdado (faixa sem dia) e o dia
   está no campo `dias`. */
function intervaloVale(iv, dia, dias) {
  return iv.explicito || dias.indexOf(dia) !== -1;
}

/* Estado de um ponto (restaurante ou unidade) num instante.
   estado: 'aberto' | 'fechado' | 'desconhecido'. fechaMin: minuto
   de fechamento (pode passar de 1440 quando cruza a meia-noite). */
function statusAbertoAgora(ponto, data) {
  var dia = data.getDay();
  if (!ponto || !Array.isArray(ponto.dias) || ponto.dias.length === 0) {
    return { estado: 'desconhecido', fechaMin: null };
  }
  var parsed = parseHorarios(ponto.horarios_texto);
  if (!parsed.parseavel) return { estado: 'desconhecido', fechaMin: null };
  var agoraMin = data.getHours() * 60 + data.getMinutes();
  var hoje = parsed.porDia[dia] || [];
  for (var i = 0; i < hoje.length; i++) {
    if (agoraMin >= hoje[i].ini && agoraMin < hoje[i].fim && intervaloVale(hoje[i], dia, ponto.dias)) {
      return { estado: 'aberto', fechaMin: hoje[i].fim };
    }
  }
  // Madrugada: serviço de ontem que cruza a meia-noite.
  var ontem = (dia + 6) % 7;
  var ivs = parsed.porDia[ontem] || [];
  for (var j = 0; j < ivs.length; j++) {
    if (ivs[j].fim > 1440 && agoraMin < ivs[j].fim - 1440 && intervaloVale(ivs[j], ontem, ponto.dias)) {
      return { estado: 'aberto', fechaMin: ivs[j].fim };
    }
  }
  // Nada cobre agora. Dia fora de `dias` = fechado.
  if (ponto.dias.indexOf(dia) === -1) return { estado: 'fechado', fechaMin: null };
  // O dia está em `dias`, mas o texto não traz nenhum horário para ele
  // (ex.: "Dom até 22h" sem abertura, ou só "Seg a Sex ..."): não dá
  // para afirmar que está fechado — horário desconhecido.
  if (hoje.length === 0) return { estado: 'desconhecido', fechaMin: null };
  return { estado: 'fechado', fechaMin: null };
}

/* Estado do restaurante: aberto se QUALQUER ponto (principal ou
   unidade) estiver aberto; senão, vale o status da unidade principal.
   Se a principal está fechada, o restaurante está fechado agora,
   mesmo que outras unidades não tenham horário informado. */
function statusRestaurante(r, data) {
  var pontos = [r].concat(Array.isArray(r.unidades) ? r.unidades : []);
  for (var i = 0; i < pontos.length; i++) {
    var st = statusAbertoAgora(pontos[i], data);
    if (st.estado === 'aberto') return st;
  }
  var stMain = statusAbertoAgora(pontos[0], data);
  if (stMain.estado === 'fechado') return { estado: 'fechado', fechaMin: null };
  return { estado: 'desconhecido', fechaMin: null };
}

/* Cache do status por minuto: o filtro roda a cada tecla digitada;
   sem cache, os 352 horários seriam reparseados a cada render. */
var cacheAbertoAgora = { minuto: -1, porId: {} };

function statusRestauranteCache(r, data) {
  var minuto = Math.floor(data.getTime() / 60000);
  if (cacheAbertoAgora.minuto !== minuto) {
    cacheAbertoAgora = { minuto: minuto, porId: {} };
  }
  if (!cacheAbertoAgora.porId[r.id]) {
    cacheAbertoAgora.porId[r.id] = statusRestaurante(r, data);
  }
  return cacheAbertoAgora.porId[r.id];
}

/* 1440 -> "00h", 1500 -> "01h", 1425 -> "23h45". */
function formatarHoraFechamento(minutos) {
  var m = minutos % 1440;
  var h = Math.floor(m / 60);
  var min = m % 60;
  return String(h).padStart(2, '0') + 'h' + (min ? String(min).padStart(2, '0') : '');
}

/* ---------- Distância ("Perto de mim") ---------- */
/* Distância em linha reta (haversine). Não é distância de carro nem
   tempo de trajeto: é a distância direta entre dois pontos. */

function haversineKm(lat1, lon1, lat2, lon2) {
  var R = 6371;
  var dLat = (lat2 - lat1) * Math.PI / 180;
  var dLon = (lon2 - lon1) * Math.PI / 180;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}

/* Todos os pontos de um restaurante: a unidade principal e cada unidade
   com coordenadas. Sem coordenadas, o restaurante não tem ponto. */
function coordenadasDe(r) {
  var pts = [];
  if (r.latitude != null && r.longitude != null) {
    pts.push({ latitude: r.latitude, longitude: r.longitude, unidade: null });
  }
  if (Array.isArray(r.unidades)) {
    r.unidades.forEach(function (u) {
      if (u.latitude != null && u.longitude != null) {
        pts.push({ latitude: u.latitude, longitude: u.longitude, unidade: u.nome || null });
      }
    });
  }
  return pts;
}

/* Distância até o ponto mais próximo do restaurante (unidade mais
   perto, quando há várias). Sem posição do usuário ou sem coordenadas,
   devolve null — nunca uma distância inventada. */
function distanciaDe(r) {
  if (!posicaoUsuario) return null;
  var pts = coordenadasDe(r);
  var menor = null;
  pts.forEach(function (p) {
    var d = haversineKm(posicaoUsuario.latitude, posicaoUsuario.longitude, p.latitude, p.longitude);
    if (menor == null || d < menor) menor = d;
  });
  return menor;
}

function formatarDistancia(km) {
  if (km == null) return '';
  if (km < 1) return Math.round(km * 1000) + ' m';
  return km.toFixed(1).replace('.', ',') + ' km';
}

/* Texto de busca: nome, usuário, tipo e, quando houver, nomes e bairros
   das unidades (ex.: buscar "Morumbi" acha o Outback de lá). */
function textoBusca(r) {
  var base = r.nome + ' ' + r.username + ' ' + r.tipo;
  if (Array.isArray(r.unidades)) {
    r.unidades.forEach(function (u) {
      base += ' ' + (u.nome || '') + ' ' + (u.bairro || '') + ' ' + (u.cidade || '');
    });
  }
  return normalizar(base);
}

/* Um restaurante passa nos filtros ativos? Com ignorarTipo, o filtro
   de tipo fica fora da conta — é assim que as contagens dos chips são
   facetadas: cada chip mostra quantos daquele tipo passariam nos
   OUTROS filtros, e "Todos" mostra esse total. */
function passaFiltros(r, f, ignorarTipo) {
    if (f.busca) {
      if (textoBusca(r).indexOf(f.busca) === -1) return false;
    }
    if (!ignorarTipo && f.tipos.length && f.tipos.indexOf(r.tipo) === -1) return false;
    if (f.zonas.length) {
      var zona = r.zona || 'Não informado';
      if (f.zonas.indexOf(zona) === -1) return false;
    }
    // "Aberto em:": aberto em qualquer um dos dias marcados.
    if (f.dias.length && !f.dias.some(function (d) { return abertoNoDia(r, d); })) return false;
    if (f.rodizioConfirmado && r.tem_rodizio !== 'Sim') return false;
    // "Perto de mim": só quem tem unidade a até RAIO_PERTO_KM da
    // posição atual. Sem coordenadas, a distância não dá para
    // confirmar e o restaurante fica fora enquanto o filtro estiver
    // ligado. Sem posição ainda (restaurando), não filtra — a lista
    // não some enquanto a localização não chega.
    if (pertoDeMim && posicaoUsuario) {
      var distPerto = distanciaDe(r);
      if (distPerto == null || distPerto > RAIO_PERTO_KM) return false;
    }
    // "Aberto agora": só quem tem abertura confirmada neste instante
    // (dias + horário parseado). Sem horário, não entra — nunca é
    // adivinhado que está aberto.
    if (f.abertoAgora && statusRestauranteCache(r, new Date()).estado !== 'aberto') return false;
    if (f.precos.length) {
      var faixa = r.faixa_preco || '__sem__';
      if (f.precos.indexOf(faixa) === -1) return false;
    }
    if (f.bairro) {
      if (f.bairro === '__sem__') { if (r.bairro) return false; }
      else if (r.bairro !== f.bairro) return false;
    }
    if (f.estado) {
      if (f.estado === '__sem__') { if (r.estado) return false; }
      else if (r.estado !== f.estado) return false;
    }
    if (f.avaliacao) {
      var av = avaliacaoDe(r);
      var faixaAv = faixaEstrelas(av.media);
      if (faixaAv !== f.avaliacao) return false;
    }
    return true;
}

function filtrar() {
  var f = lerFiltros();
  var lista = restaurantes.filter(function (r) { return passaFiltros(r, f, false); });

  if (f.ordenacao === 'nome') {
    lista.sort(function (a, b) { return a.nome.localeCompare(b.nome, 'pt-BR'); });
  } else if (f.ordenacao === 'preco') {
    lista.sort(function (a, b) {
      if (a.preco_min_por_pessoa == null && b.preco_min_por_pessoa == null) return a.nome.localeCompare(b.nome, 'pt-BR');
      if (a.preco_min_por_pessoa == null) return 1;
      if (b.preco_min_por_pessoa == null) return -1;
      return a.preco_min_por_pessoa - b.preco_min_por_pessoa || a.nome.localeCompare(b.nome, 'pt-BR');
    });
  } else if (f.ordenacao === 'avaliacao') {
    lista.sort(function (a, b) {
      var ma = avaliacaoDe(a).media, mb = avaliacaoDe(b).media;
      if (ma == null && mb == null) return a.nome.localeCompare(b.nome, 'pt-BR');
      if (ma == null) return 1;
      if (mb == null) return -1;
      return mb - ma || a.nome.localeCompare(b.nome, 'pt-BR');
    });
  } else if (f.ordenacao === 'distancia') {
    // Sem posição ou sem coordenadas: vai para o fim, sem distância.
    lista.sort(function (a, b) {
      var da = distanciaDe(a), db = distanciaDe(b);
      if (da == null && db == null) return a.nome.localeCompare(b.nome, 'pt-BR');
      if (da == null) return 1;
      if (db == null) return -1;
      return da - db || a.nome.localeCompare(b.nome, 'pt-BR');
    });
  }
  return lista;
}

/* Filtros do painel +Filtros (é o que o badge conta; os dias de
   "Aberto em:" contam como um filtro só). */
function filtrosPainelCount() {
  var f = lerFiltros();
  var n = 0;
  n += f.tipos.length;
  n += f.zonas.length;
  n += f.precos.length;
  if (f.dias.length) n++;
  if (f.bairro) n++;
  if (f.estado) n++;
  if (f.avaliacao) n++;
  return n;
}

/* Todos os filtros ativos, incluindo os botões da tela inicial. */
function filtrosAtivosCount() {
  var f = lerFiltros();
  var n = filtrosPainelCount();
  if (f.rodizioConfirmado) n++;
  if (f.abertoAgora) n++;
  if (pertoDeMim) n++;
  return n;
}

function formatarPreco(valor) {
  return 'R$ ' + Number(valor).toFixed(2).replace('.', ',');
}

function atualizarBadge() {
  var badge = $('badge-filtros');
  if (!badge) return;
  var n = filtrosPainelCount();
  badge.hidden = n === 0;
  badge.textContent = String(n);
}

function atualizarChips() {
  var f = lerFiltros();
  // Contagens facetadas: os números dos chips conversam com os filtros
  // ativos (busca, Rodízio confirmado, Aberto agora, dias, Zona, preço,
  // avaliação, bairro/estado). Só o próprio tipo fica fora da conta,
  // para dar para ver o que se ganha ao trocar de chip. "Todos" é o
  // total com os outros filtros aplicados. Chip com 0 continua
  // visível, só esmaecido.
  var contTipo = {};
  var total = 0;
  restaurantes.forEach(function (r) {
    if (!passaFiltros(r, f, true)) return;
    total++;
    contTipo[r.tipo] = (contTipo[r.tipo] || 0) + 1;
  });
  document.querySelectorAll('.chip').forEach(function (chip) {
    var tipo = chip.getAttribute('data-tipo');
    var ativo = tipo === '' ? f.tipos.length === 0 : (f.tipos.length === 1 && f.tipos[0] === tipo);
    chip.setAttribute('aria-pressed', String(ativo));
    var n = tipo === '' ? total : (contTipo[tipo] || 0);
    var span = chip.querySelector('.chip-contagem');
    if (span) span.textContent = String(n);
    chip.classList.toggle('chip-zero', n === 0 && !ativo);
  });
}

function renderizar() {
  var lista = filtrar();
  var el = $('lista');
  var semFiltro = !lerFiltros().busca && filtrosAtivosCount() === 0;
  var textoContagem = (semFiltro && lista.length === restaurantes.length)
    ? restaurantes.length + (restaurantes.length === 1 ? ' restaurante' : ' restaurantes')
    : lista.length + (lista.length === 1 ? ' restaurante encontrado' : ' restaurantes encontrados');
  $('contagem').textContent = textoContagem;
  var painelContagem = $('contagem-painel');
  if (painelContagem) painelContagem.textContent = textoContagem + ' de ' + restaurantes.length;
  atualizarBadge();
  atualizarChips();
  $('vazio').hidden = lista.length !== 0;
  el.innerHTML = '';
  lista.forEach(function (r) {
    var av = avaliacaoDe(r);
    // Foto de perfil do Instagram com fallback de iniciais: as
    // iniciais ficam atrás da imagem; se a URL expirar/falhar, a
    // imagem sai e as iniciais aparecem (cores do app).
    var fotoHtml = '<span class="card-foto" aria-hidden="true"><span class="card-iniciais">' +
      escapar(iniciaisDe(r.nome)) + '</span>' +
      (r.foto_url
        ? '<img src="' + escapar(r.foto_url) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">'
        : '') +
      '</span>';
    // Linha de destaque: preço, nota e distância grandes e legíveis.
    var destaquePartes = [];
    if (r.preco_min_por_pessoa != null) {
      var precoCurto = formatarPreco(r.preco_min_por_pessoa);
      if (r.preco_max_por_pessoa != null && r.preco_max_por_pessoa > r.preco_min_por_pessoa) {
        precoCurto += '–' + formatarPreco(r.preco_max_por_pessoa);
      }
      destaquePartes.push('<span class="destaque-preco">' + escapar(precoCurto) +
        '<span class="por-pessoa"> /pessoa</span></span>');
    } else {
      destaquePartes.push('<span class="destaque-preco sem">Sem preço</span>');
    }
    if (av.media != null) {
      destaquePartes.push('<span class="destaque-nota">' +
        escapar(estrelasTexto(av.media) + ' (' + av.total + ')') + '</span>');
    }
    var dist = distanciaDe(r);
    if (dist != null) {
      destaquePartes.push('<span class="destaque-distancia">' +
        escapar(formatarDistancia(dist)) + ' daqui</span>');
    }
    var destaqueHtml = '<p class="card-destaque">' + destaquePartes.join('<span class="destaque-sep">·</span>') + '</p>';
    var precoDetalheHtml = r.rodizio_preco_texto
      ? '<p class="card-preco-detalhe">' + escapar(r.rodizio_preco_texto) +
        (r.faixa_preco ? ' <span class="faixa" title="Faixa de preço">' + escapar(r.faixa_preco) + '</span>' : '') + '</p>'
      : '';
    var rodizioHtml = r.tem_rodizio === 'Sim'
      ? '<span class="selo-rodizio">Rodízio confirmado</span>'
      : '<span class="rodizio-neutro">' + escapar(r.tem_rodizio === 'Não' ? 'Sem rodízio' : 'Rodízio não informado') + '</span>';
    var confirmadoHtml = r.confirmado_dez_2026
      ? '<span class="selo-confirmado">✓ Confirmado em dez/2026</span>'
      : '';
    var avaliacaoHtml = av.media == null
      ? '<span class="card-avaliacao sem">Sem avaliação</span>'
      : '';
    var horariosHtml = '';
    if (r.dias_texto || r.horarios_texto) {
      var horariosTexto = (r.dias_texto || '') + (r.horarios_texto ? ' · ' + r.horarios_texto : '');
      horariosHtml = '<p class="card-horarios">' + escapar(horariosTexto) + '</p>';
    }
    var unidadesHtml = '';
    if (Array.isArray(r.unidades) && r.unidades.length > 1) {
      unidadesHtml = '<p class="card-unidades">' + r.unidades.length + ' unidades</p>';
    }
    // No modo "Aberto agora", o cartão mostra até quando está aberto.
    var fechaHtml = '';
    if (abertoAgora) {
      var stAgora = statusRestauranteCache(r, new Date());
      if (stAgora.estado === 'aberto' && stAgora.fechaMin != null) {
        fechaHtml = '<p class="card-fecha">Fecha às ' + escapar(formatarHoraFechamento(stAgora.fechaMin)) + '</p>';
      }
    }
    var card = document.createElement('article');
    card.className = 'card';
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', r.nome + ', ' + r.tipo);
    card.innerHTML =
      '<div class="card-cabecalho">' + fotoHtml +
      '<div class="card-titulo"><div class="card-topo"><h2>' + escapar(r.nome) + '</h2><span class="tag">' + escapar(r.tipo) + '</span></div>' +
      '<p class="card-user">@' + escapar(r.username) + '</p></div></div>' +
      destaqueHtml +
      precoDetalheHtml +
      '<p class="card-local">' + escapar(localidade(r)) + '</p>' +
      unidadesHtml +
      horariosHtml +
      fechaHtml +
      '<p class="card-linha">' + rodizioHtml + confirmadoHtml + avaliacaoHtml + '</p>';
    card.addEventListener('click', function () { abrirModal(r.id); });
    card.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); abrirModal(r.id); } });
    el.appendChild(card);
  });
  if (mapaAberto) atualizarMapa();
  // Qualquer mudança que chega aqui (busca, chip, painel, botões)
  // fica salva com debounce: ao voltar, os filtros estão como estavam.
  agendarSalvarFiltros();
}

/* ---------- Filtros: montar opções ---------- */

function montarFiltros() {
  var contTipo = {};
  restaurantes.forEach(function (r) { contTipo[r.tipo] = (contTipo[r.tipo] || 0) + 1; });
  var tipoEl = $('filtro-tipo');
  tipoEl.innerHTML = '';
  TIPOS.forEach(function (t) {
    var n = contTipo[t] || 0;
    if (!n) return;
    var label = document.createElement('label');
    label.innerHTML = '<input type="checkbox" value="' + escapar(t) + '"> ' + escapar(t) + ' (' + n + ')';
    tipoEl.appendChild(label);
  });

  var contZona = {};
  restaurantes.forEach(function (r) { var k = r.zona || 'Não informado'; contZona[k] = (contZona[k] || 0) + 1; });
  var zonaEl = $('filtro-zona');
  zonaEl.innerHTML = '';
  ZONAS.forEach(function (z) {
    var n = contZona[z] || 0;
    if (!n) return;
    var label = document.createElement('label');
    label.innerHTML = '<input type="checkbox" value="' + escapar(z) + '"> ' + escapar(z) + ' (' + n + ')';
    zonaEl.appendChild(label);
  });
  if (contZona['Não informado']) {
    var labelZonaSem = document.createElement('label');
    labelZonaSem.innerHTML = '<input type="checkbox" value="Não informado"> Não informado (' + contZona['Não informado'] + ')';
    zonaEl.appendChild(labelZonaSem);
  }

  var contPreco = {};
  restaurantes.forEach(function (r) { var k = r.faixa_preco || '__sem__'; contPreco[k] = (contPreco[k] || 0) + 1; });
  var precoEl = $('filtro-preco');
  precoEl.innerHTML = '';
  FAIXAS.forEach(function (f) {
    var n = contPreco[f.valor] || 0;
    if (!n) return;
    var label = document.createElement('label');
    label.innerHTML = '<input type="checkbox" value="' + escapar(f.valor) + '"> ' + escapar(f.rotulo) + ' (' + n + ')';
    precoEl.appendChild(label);
  });

  var bairros = {};
  restaurantes.forEach(function (r) { if (r.bairro) bairros[r.bairro] = (bairros[r.bairro] || 0) + 1; });
  var bairroEl = $('filtro-bairro');
  // Limpa as opções antes de montar: sem isso, recarregar a lista
  // (botão "Atualizar lista") duplicaria bairro e estado.
  bairroEl.innerHTML = '<option value="">Todos os bairros</option>';
  Object.keys(bairros).sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); }).forEach(function (b) {
    var opt = document.createElement('option');
    opt.value = b; opt.textContent = b + ' (' + bairros[b] + ')';
    bairroEl.appendChild(opt);
  });
  var semBairro = restaurantes.filter(function (r) { return !r.bairro; }).length;
  if (semBairro) {
    var optB = document.createElement('option');
    optB.value = '__sem__'; optB.textContent = 'Bairro não informado (' + semBairro + ')';
    bairroEl.appendChild(optB);
  }

  // Contagens reais dos chips de categoria em destaque.
  var todosEl = document.querySelector('[data-contagem="todos"]');
  if (todosEl) todosEl.textContent = String(restaurantes.length);
  Object.keys(contTipo).forEach(function (t) {
    var chipEl = document.querySelector('[data-contagem="' + t + '"]');
    if (chipEl) chipEl.textContent = String(contTipo[t]);
  });

  var estados = {};
  restaurantes.forEach(function (r) { if (r.estado) estados[r.estado] = (estados[r.estado] || 0) + 1; });
  var estadoEl = $('filtro-estado');
  estadoEl.innerHTML = '<option value="">Todos os estados</option>';
  Object.keys(estados).sort().forEach(function (e) {
    var opt = document.createElement('option');
    opt.value = e; opt.textContent = e + ' (' + estados[e] + ')';
    estadoEl.appendChild(opt);
  });
  var semEstado = restaurantes.filter(function (r) { return !r.estado; }).length;
  if (semEstado) {
    var optE = document.createElement('option');
    optE.value = '__sem__'; optE.textContent = 'Estado não informado (' + semEstado + ')';
    estadoEl.appendChild(optE);
  }
}

function limparFiltros() {
  $('busca').value = '';
  document.querySelectorAll('#filtro-tipo input:checked, #filtro-zona input:checked, #filtro-preco input:checked, #filtro-dias input:checked').forEach(function (el) { el.checked = false; });
  $('filtro-bairro').value = '';
  $('filtro-estado').value = '';
  var todas = document.querySelector('#filtro-avaliacao input[value=""]');
  if (todas) todas.checked = true;
  $('ordenacao').value = 'nome';
  definirRodizioConfirmado(false);
  definirAbertoAgora(false);
  definirPertoDeMim(false);
  renderizar();
}

/* Liga/desliga o filtro "Rodízio confirmado" e atualiza o botão. */
function definirRodizioConfirmado(valor) {
  rodizioConfirmado = !!valor;
  var btn = $('btn-rodizio-confirmado');
  if (btn) btn.setAttribute('aria-pressed', String(rodizioConfirmado));
}

function alternarRodizioConfirmado() {
  definirRodizioConfirmado(!rodizioConfirmado);
  renderizar();
}

/* Atalho "Hoje" do painel: marca só o dia atual em "Aberto em:". */
function marcarDiaHoje() {
  var hoje = String(new Date().getDay());
  document.querySelectorAll('#filtro-dias input').forEach(function (el) {
    el.checked = el.value === hoje;
  });
  renderizar();
}

/* Liga/desliga o filtro "Aberto agora" e atualiza o botão. */
function definirAbertoAgora(valor) {
  abertoAgora = !!valor;
  var btn = $('btn-aberto-agora');
  if (btn) btn.setAttribute('aria-pressed', String(abertoAgora));
}

function alternarAbertoAgora() {
  definirAbertoAgora(!abertoAgora);
  renderizar();
}

/* ---------- "Perto de mim" (geolocalização) ---------- */
/* A localização só é pedida quando o usuário toca no botão, fica só
   na memória desta visita (nunca é salva nem enviada a lugar nenhum)
   e pode ser negada: nesse caso a lista continua como estava. */

function definirPertoDeMim(valor) {
  pertoDeMim = !!valor;
  var btn = $('btn-perto');
  if (btn) {
    btn.setAttribute('aria-pressed', String(pertoDeMim));
    // Ligado, o próprio botão diz o raio do filtro.
    btn.textContent = pertoDeMim ? 'Perto de mim · até 5 km' : 'Perto de mim';
  }
}

function mostrarErroLocalizacao(msg) {
  var el = $('erro');
  if (el) { el.textContent = msg; el.hidden = false; }
}

function esconderErroLocalizacao() {
  var el = $('erro');
  if (el) { el.hidden = true; el.textContent = ''; }
}

function alternarPertoDeMim() {
  if (pertoDeMim) { definirPertoDeMim(false); renderizar(); return; }
  // Com o GPS automático já tendo a posição, o filtro liga na hora.
  if (posicaoUsuario) {
    definirPertoDeMim(true);
    $('ordenacao').value = 'distancia';
    esconderErroLocalizacao();
    renderizar();
    iniciarGpsAutomatico(); // refresca a posição em segundo plano
    return;
  }
  if (!navigator.geolocation) {
    mostrarErroLocalizacao('Este navegador não suporta geolocalização.');
    return;
  }
  var btn = $('btn-perto');
  if (btn) { btn.disabled = true; btn.textContent = 'Buscando localização…'; }
  navigator.geolocation.getCurrentPosition(function (pos) {
    registrarPosicao(pos);
    if (btn) { btn.disabled = false; btn.textContent = 'Perto de mim'; }
    definirPertoDeMim(true);
    $('ordenacao').value = 'distancia';
    esconderErroLocalizacao();
    renderizar();
    acompanharPosicao();
  }, function () {
    if (btn) { btn.disabled = false; btn.textContent = 'Perto de mim'; }
    mostrarErroLocalizacao('Não consegui sua localização — verifique a permissão do navegador.');
    mostrarDicaGps();
  }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
}

/* ---------- "Minha posição" no mapa ---------- */
/* Botão de reposicionar dentro do painel do mapa: pede a localização
   (mesmo fluxo do "Perto de mim"), centra o mapa na posição do
   usuário com zoom 15 e reordena os marcadores por distância.
   Funciona mesmo quando o mapa foi aberto sem localização (aí ele
   estava centrado na Sé). Sem permissão, mostra a mensagem no painel
   do mapa e o mapa continua como estava. */

function mostrarErroMapa(msg) {
  var el = $('msg-mapa');
  if (el) el.textContent = msg;
}

function marcarBotaoPosicao() {
  var btn = $('btn-minha-posicao');
  if (btn) btn.classList.toggle('ativo', !!posicaoUsuario);
}

function centralizarMinhaPosicao() {
  var btn = $('btn-minha-posicao');
  if (btn) btn.disabled = true;
  carregarLeaflet().then(function (ok) {
    if (!ok || !window.L) {
      mostrarErroMapa('Não foi possível carregar o mapa sem internet. A lista continua funcionando.');
      if (btn) btn.disabled = false;
      return;
    }
    return carregarCluster();
  }).then(function () {
    if (!window.L) { if (btn) btn.disabled = false; return; }
    if (!mapa) criarMapaSeNecessario([-23.5505, -46.6333], 11);
    if (!navigator.geolocation) {
      mostrarErroMapa('Este navegador não suporta geolocalização.');
      if (btn) btn.disabled = false;
      return;
    }
    navigator.geolocation.getCurrentPosition(function (pos) {
      registrarPosicao(pos);
      esconderErroLocalizacao();
      // Re-renderiza: com "Perto de mim" ligado, o raio de 5 km passa
      // a valer ao redor da nova posição (lista e marcadores juntos).
      renderizar();
      mapa.setView([posicaoUsuario.latitude, posicaoUsuario.longitude], 15);
      marcarBotaoPosicao();
      if (btn) btn.disabled = false;
    }, function () {
      mostrarErroMapa('Não consegui sua localização — verifique a permissão do navegador.');
      if (btn) btn.disabled = false;
    }, { timeout: 10000 });
  });
}

/* ---------- Mapa (Leaflet + OpenStreetMap) ---------- */
/* O mapa precisa de internet para carregar os azulejos e a biblioteca
   Leaflet (CDN, sem chave de API). Por isso o Leaflet só é carregado
   quando o mapa é aberto pela primeira vez — sem internet, a lista
   continua funcionando normalmente. Os arquivos do CDN NÃO entram no
   cache do service worker. */

function carregarLeaflet() {
  if (window.L) return Promise.resolve(true);
  if (leafletCarregando) return leafletCarregando;
  leafletCarregando = new Promise(function (resolve) {
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(link);
    var script = document.createElement('script');
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.onload = function () { resolve(true); };
    script.onerror = function () { resolve(false); };
    document.head.appendChild(script);
  });
  return leafletCarregando;
}

/* Agrupamento de marcadores (Leaflet.markercluster, CDN, sob demanda
   junto com o Leaflet; NÃO entra no cache do service worker). Sem ele,
   o mapa volta ao comportamento antigo: marcadores soltos com limite
   de 200 pontos. */
function carregarCluster() {
  if (clusterDisponivel) return Promise.resolve(true);
  if (window.L && window.L.markerClusterGroup) {
    clusterDisponivel = true;
    return Promise.resolve(true);
  }
  if (clusterCarregando) return clusterCarregando;
  clusterCarregando = new Promise(function (resolve) {
    var css1 = document.createElement('link');
    css1.rel = 'stylesheet';
    css1.href = 'https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.css';
    document.head.appendChild(css1);
    var css2 = document.createElement('link');
    css2.rel = 'stylesheet';
    css2.href = 'https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.Default.css';
    document.head.appendChild(css2);
    var script = document.createElement('script');
    script.src = 'https://unpkg.com/leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js';
    script.onload = function () {
      clusterDisponivel = !!(window.L && window.L.markerClusterGroup);
      resolve(clusterDisponivel);
    };
    script.onerror = function () { resolve(false); };
    document.head.appendChild(script);
  });
  return clusterCarregando;
}

/* Cria o mapa e suas camadas na primeira abertura. Com agrupamento,
   todos os pontos cabem no mapa; sem ele, camada simples de 200. */
function criarMapaSeNecessario(centro, zoom) {
  if (mapa) return;
  mapa = window.L.map('mapa').setView(centro, zoom);
  window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(mapa);
  if (clusterDisponivel) {
    camadaMarcadores = window.L.markerClusterGroup({
      showCoverageOnHover: false,
      maxClusterRadius: 60,
      spiderfyOnMaxZoom: true
    }).addTo(mapa);
  } else {
    camadaMarcadores = window.L.layerGroup().addTo(mapa);
  }
  camadaUsuario = window.L.layerGroup().addTo(mapa);
  mapa.on('zoomend', atualizarRotulos);
}

function abrirMapa() {
  mapaAberto = true;
  $('mapa-wrap').hidden = false;
  $('btn-mapa').setAttribute('aria-pressed', 'true');
  var msg = $('msg-mapa');
  carregarLeaflet().then(function (ok) {
    if (!ok || !window.L) {
      if (msg) msg.textContent = 'Não foi possível carregar o mapa sem internet. A lista continua funcionando.';
      return;
    }
    return carregarCluster();
  }).then(function () {
    if (!window.L) return;
    var centro = posicaoUsuario
      ? [posicaoUsuario.latitude, posicaoUsuario.longitude]
      : [-23.5505, -46.6333]; // Sé, São Paulo
    criarMapaSeNecessario(centro, posicaoUsuario ? 13 : 11);
    if (posicaoUsuario) {
      // Com GPS, o mapa abre centrado na posição do usuário (com o
      // marcador "Você está aqui"), sem enquadrar a lista inteira.
      atualizarMapa(false);
      mapa.setView(centro, 13);
      marcarBotaoPosicao();
    } else {
      atualizarMapa(true);
      iniciarGpsAutomatico(); // tenta obter a posição para os cards/mapa
    }
    setTimeout(function () { if (mapa) mapa.invalidateSize(); }, 100);
  });
}

function fecharMapa() {
  mapaAberto = false;
  $('mapa-wrap').hidden = true;
  $('btn-mapa').setAttribute('aria-pressed', 'false');
}

/* Rótulo com o nome do restaurante em cada marcador. Sem zoom, o nome
   aparece ao passar o dedo/mouse (tooltip) e no balão ao tocar. Com
   zoom >= 15, o nome fica fixo no marcador. Só troca no cruzamento
   do limite, para não recriar centenas de rótulos a cada zoom. */
function aplicarRotulo(marcador, titulo) {
  marcador.bindTooltip(titulo, {
    direction: 'top',
    offset: [0, -12],
    permanent: rotulosPermanentes,
    className: rotulosPermanentes ? 'rotulo-mapa' : ''
  });
}

function atualizarRotulos() {
  if (!mapa) return;
  var quer = mapa.getZoom() >= 15;
  if (quer === rotulosPermanentes) return;
  rotulosPermanentes = quer;
  marcadoresMapa.forEach(function (item) {
    if (item.marcador.unbindTooltip) item.marcador.unbindTooltip();
    aplicarRotulo(item.marcador, item.titulo);
  });
}

function encontrarMarcador(id, unidade) {
  for (var i = 0; i < marcadoresMapa.length; i++) {
    var item = marcadoresMapa[i];
    if (item.id === id && (item.unidade || null) === (unidade || null)) return item.marcador;
  }
  return null;
}

/* Cria um marcador com balão e rótulo e o registra para o "Ver no mapa". */
function criarMarcador(pt, r) {
  var titulo = pt.r.nome + (pt.unidade ? ' — ' + pt.unidade : '');
  var marcador = window.L.marker([pt.lat, pt.lon], { title: titulo });
  marcador.bindPopup('<strong>' + escapar(titulo) + '</strong><br>' + escapar(pt.r.tipo) +
    (pt.d != null ? ' · ' + escapar(formatarDistancia(pt.d)) + ' daqui' : ''));
  aplicarRotulo(marcador, titulo);
  marcador.on('click', function () { abrirModal(pt.r.id); });
  marcador.addTo(camadaMarcadores);
  marcadoresMapa.push({ marcador: marcador, id: pt.r.id, unidade: pt.unidade || null, titulo: titulo, lat: pt.lat, lon: pt.lon });
  return marcador;
}

/* Abre o mapa do app centrado num restaurante (do botão "Ver no mapa"
   do detalhe): zoom 16 e balão do marcador aberto. Se o restaurante
   estiver fora dos filtros atuais, o marcador é incluído mesmo assim. */
function abrirMapaNoRestaurante(id, lat, lon, unidade) {
  var r = encontrar(id);
  if (!r || lat == null || lon == null) return;
  fecharModal();
  mapaAberto = true;
  $('mapa-wrap').hidden = false;
  $('btn-mapa').setAttribute('aria-pressed', 'true');
  var msg = $('msg-mapa');
  carregarLeaflet().then(function (ok) {
    if (!ok || !window.L) {
      if (msg) msg.textContent = 'Não foi possível carregar o mapa sem internet. A lista continua funcionando.';
      return;
    }
    return carregarCluster();
  }).then(function () {
    if (!window.L) return;
    criarMapaSeNecessario([lat, lon], 16);
    atualizarMapa(false);
    var marcador = encontrarMarcador(id, unidade);
    if (!marcador) {
      marcador = criarMarcador({ r: r, lat: lat, lon: lon, unidade: unidade || null, d: null }, r);
    }
    mapa.setView([lat, lon], 16);
    setTimeout(function () { if (mapa) mapa.invalidateSize(); }, 100);
    if (clusterDisponivel && camadaMarcadores.zoomToShowLayer) {
      camadaMarcadores.zoomToShowLayer(marcador, function () { marcador.openPopup(); });
    } else {
      marcador.openPopup();
    }
    var wrap = $('mapa-wrap');
    if (wrap && wrap.scrollIntoView) wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

/* Plota os restaurantes da lista atual (respeita busca e filtros).
   Um marcador por unidade com coordenadas. Com agrupamento, todos os
   pontos aparecem; sem ele, no máximo 200, os mais próximos primeiro
   quando a localização está ativa. Tocar no marcador abre o detalhe
   do restaurante. */
function atualizarMapa(ajustarVisao) {
  if (!mapa || !camadaMarcadores || typeof window.L === 'undefined') return;
  camadaMarcadores.clearLayers();
  if (camadaUsuario) camadaUsuario.clearLayers();
  marcadoresMapa = [];
  var lista = filtrar();
  var pontos = [];
  lista.forEach(function (r) {
    coordenadasDe(r).forEach(function (p) {
      var d = posicaoUsuario
        ? haversineKm(posicaoUsuario.latitude, posicaoUsuario.longitude, p.latitude, p.longitude)
        : null;
      pontos.push({ r: r, lat: p.latitude, lon: p.longitude, unidade: p.unidade, d: d });
    });
  });
  if (posicaoUsuario) {
    pontos.sort(function (a, b) { return (a.d == null ? 1e9 : a.d) - (b.d == null ? 1e9 : b.d); });
  }
  var totalPontos = pontos.length;
  var cortados = 0;
  if (!clusterDisponivel && pontos.length > 200) {
    cortados = pontos.length - 200;
    pontos = pontos.slice(0, 200);
  }
  pontos.forEach(function (pt) { criarMarcador(pt); });
  if (posicaoUsuario && camadaUsuario) {
    window.L.circleMarker([posicaoUsuario.latitude, posicaoUsuario.longitude], {
      radius: 8, color: '#173D32', weight: 2, fillColor: '#E7A64B', fillOpacity: 0.9
    }).addTo(camadaUsuario).bindPopup('Você está aqui');
  }
  var msg = $('msg-mapa');
  if (msg) {
    if (totalPontos === 0) {
      msg.textContent = 'Nenhum restaurante com localização na lista atual.';
    } else if (cortados > 0) {
      msg.textContent = 'Mostrando os 200 mais próximos no mapa (de ' + totalPontos + ' pontos na lista). Refine os filtros para ver os demais.';
    } else if (clusterDisponivel) {
      msg.textContent = totalPontos + ' ponto' + (totalPontos === 1 ? '' : 's') + ' no mapa. Toque num grupo para aproximar.';
    } else {
      msg.textContent = '';
    }
  }
  if (ajustarVisao && pontos.length) {
    var bounds = camadaMarcadores.getBounds();
    if (bounds.isValid()) mapa.fitBounds(bounds.pad(0.1));
  }
}

/* ---------- Menu ⋮, chips e painel de filtros ---------- */

function fecharMenu() {
  var menu = $('menu-avaliacoes');
  if (menu) menu.hidden = true;
  var btn = $('btn-menu');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function alternarMenu() {
  var menu = $('menu-avaliacoes');
  if (!menu) return;
  var aberto = menu.hidden;
  menu.hidden = !aberto;
  $('btn-menu').setAttribute('aria-expanded', String(aberto));
}

/* ---------- Painel de sincronização (token do GitHub) ---------- */

function abrirPainelSync() {
  fecharMenu();
  var token = obterToken();
  var salvo = $('token-salvo');
  if (salvo) {
    salvo.hidden = !token;
    if (token) salvo.textContent = 'Token salvo (' + tokenMascarado() + ') — ele fica só neste aparelho.';
  }
  var input = $('input-token');
  if (input) input.value = '';
  $('painel-sync').hidden = false;
  $('overlay-sync').hidden = false;
  document.body.classList.add('painel-aberto');
  if (input) input.focus();
}

function fecharPainelSync() {
  $('painel-sync').hidden = true;
  $('overlay-sync').hidden = true;
  document.body.classList.remove('painel-aberto');
}

function salvarToken() {
  var input = $('input-token');
  var valor = input ? input.value.trim() : '';
  var msg = $('msg-sync');
  if (!valor) {
    if (msg) msg.textContent = 'Cole o token para salvar.';
    return;
  }
  if (valor.indexOf('github_pat_') !== 0 && valor.indexOf('ghp_') !== 0) {
    if (msg) msg.textContent = 'Esse token não parece um token do GitHub (começa com github_pat_ ou ghp_). Confira e cole de novo.';
    return;
  }
  try { localStorage.setItem(TOKEN_KEY, valor); } catch (e) { /* silencioso */ }
  if (input) input.value = '';
  var salvo = $('token-salvo');
  if (salvo) {
    salvo.hidden = false;
    salvo.textContent = 'Token salvo (' + tokenMascarado() + ') — ele fica só neste aparelho.';
  }
  mostrarStatusSyncInicial();
  if (msg) msg.textContent = 'Token salvo. Sincronizando…';
  fecharPainelSync();
  sincronizar();
}

function removerToken() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(SYNC_KEY);
  } catch (e) { /* silencioso */ }
  var salvo = $('token-salvo');
  if (salvo) salvo.hidden = true;
  atualizarStatusSync('Não sincronizado');
  var msg = $('msg-sync');
  if (msg) msg.textContent = 'Token removido. As avaliações continuam salvas neste aparelho.';
}

function abrirFiltros() {
  $('painel-filtros').hidden = false;
  $('overlay-filtros').hidden = false;
  document.body.classList.add('painel-aberto');
  $('btn-filtros').setAttribute('aria-expanded', 'true');
}

function fecharFiltros() {
  $('painel-filtros').hidden = true;
  $('overlay-filtros').hidden = true;
  document.body.classList.remove('painel-aberto');
  $('btn-filtros').setAttribute('aria-expanded', 'false');
}

function aplicarChip(tipo) {
  document.querySelectorAll('#filtro-tipo input').forEach(function (el) {
    el.checked = tipo !== '' && el.value === tipo;
  });
  renderizar();
}

/* ---------- Perfil / modal ---------- */

function encontrar(id) {
  for (var i = 0; i < restaurantes.length; i++) if (restaurantes[i].id === id) return restaurantes[i];
  return null;
}

function hojeISO() {
  var d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

/* Lista de unidades no modal: endereço, bairro/cidade/zona, dias/horários
   e rodízio de cada unidade, com link para o Google Maps. */
function unidadesHtml(r) {
  if (!Array.isArray(r.unidades) || r.unidades.length < 2) return '';
  var itens = r.unidades.map(function (u) {
    var local = [u.bairro, u.cidade, u.estado].filter(function (x) { return x; }).join(' · ');
    if (u.zona) local += (local ? ' · ' : '') + 'Zona ' + u.zona;
    var func = (u.dias_texto || 'Dias não informados') + (u.horarios_texto ? ' · ' + u.horarios_texto : '');
    var rod = u.tem_rodizio === 'Sim'
      ? 'Rodízio: Sim' + (u.rodizio_preco_texto ? ' — ' + u.rodizio_preco_texto : '')
      : 'Rodízio: ' + (u.tem_rodizio || 'Não informado');
    var mapsU = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(u.endereco || (u.nome + ' ' + (u.cidade || '')));
    var verNoMapa = (u.latitude != null && u.longitude != null)
      ? ' · <button type="button" class="link-mapa" data-ver-mapa data-lat="' + u.latitude + '" data-lon="' + u.longitude + '" data-unidade="' + escapar(u.nome || '') + '">Ver no mapa</button>'
      : '';
    return '<li><strong>' + escapar(u.nome || 'Unidade') + '</strong><br>' +
      escapar(u.endereco || 'Endereço não informado') + '<br>' +
      escapar(local || 'Local não informado') + '<br>' +
      escapar(func) + '<br>' + escapar(rod) + ' · ' +
      '<a href="' + escapar(mapsU) + '" target="_blank" rel="noopener">Google Maps</a>' + verNoMapa + '</li>';
  }).join('');
  return '<h3>Unidades (' + r.unidades.length + ')</h3><ul class="unidades-lista">' + itens + '</ul>';
}

/* Linha de status no modal: "Aberto agora · Fecha às 23h",
   "Fechado agora" ou "Horário não informado" (sem horário ou com
   texto que não dá para interpretar — nunca inventado). */
function statusAgoraHtml(r) {
  var st = statusRestaurante(r, new Date());
  if (st.estado === 'aberto') {
    return '<p class="status-agora aberto"><strong>Agora:</strong> Aberto agora' +
      (st.fechaMin != null ? ' · Fecha às ' + escapar(formatarHoraFechamento(st.fechaMin)) : '') + '</p>';
  }
  if (st.estado === 'fechado') {
    return '<p class="status-agora"><strong>Agora:</strong> Fechado agora</p>';
  }
  return '<p class="status-agora"><strong>Agora:</strong> Horário não informado</p>';
}

function abrirModal(id) {
  var r = encontrar(id);
  if (!r) return;
  modalId = id;
  var av = avaliacaoDe(r);
  var local = av.local;
  estrelasSelecionadas = local ? Number(local.estrelas) : 0;
  var mapsUrl = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(r.endereco || (r.nome + ' ' + (r.cidade || '')));
  var corpo = $('modal-corpo');
  corpo.innerHTML =
    '<h2 id="modal-nome">' + escapar(r.nome) + '</h2>' +
    '<p><a href="' + escapar(r.instagram_url) + '" target="_blank" rel="noopener">@' + escapar(r.username) + '</a></p>' +
    '<p><strong>Tipo:</strong> ' + escapar(r.tipo) + '</p>' +
    '<p><strong>Endereço:</strong> ' + escapar(r.endereco || 'Não encontrado') + '</p>' +
    '<p><strong>Bairro:</strong> ' + escapar(r.bairro || 'Não informado') + ' · <strong>Cidade:</strong> ' + escapar(r.cidade || 'Não informada') + ' · <strong>Estado:</strong> ' + escapar(r.estado || 'Não informado') + ' · <strong>Zona:</strong> ' + escapar(r.zona || 'Não informado') + '</p>' +
    '<p><strong>Funcionamento:</strong> ' + escapar((r.dias_texto || 'Dias não informados') + (r.horarios_texto ? ' · ' + r.horarios_texto : '')) + '</p>' +
    statusAgoraHtml(r) +
    '<p><strong>Rodízio:</strong> ' + escapar(r.tem_rodizio) + '</p>' +
    '<p><strong>Preço do rodízio:</strong> ' + escapar(r.rodizio_preco_texto || '—') + ' <span class="faixa">' + escapar(precoExibicao(r)) + '</span></p>' +
    unidadesHtml(r) +
    '<p class="acoes-perfil"><a class="botao" href="' + escapar(r.instagram_url) + '" target="_blank" rel="noopener">Abrir no Instagram</a> ' +
    '<a class="botao" href="' + escapar(mapsUrl) + '" target="_blank" rel="noopener">Ver no Google Maps</a>' +
    (coordenadasDe(r).length
      ? ' <button type="button" class="botao" id="btn-ver-no-mapa">Ver no mapa</button>'
      : '') + '</p>' +
    '<hr>' +
    '<section aria-label="Avaliação">' +
    '<h3>Sua avaliação</h3>' +
    '<p>' + escapar(av.media == null ? 'Sem avaliação ainda.' : estrelasTexto(av.media) + ' — ' + av.total + (av.total === 1 ? ' avaliação' : ' avaliações')) + '</p>' +
    (local && local.comentario ? '<p class="comentario">“' + escapar(local.comentario) + '” — ' + escapar(local.data || '') + '</p>' : '') +
    '<p class="aviso-local">' + (obterToken() ? 'Sua avaliação fica salva neste aparelho e no GitHub.' : 'Sua avaliação fica salva neste aparelho. Ative a sincronização no menu ⋮ para salvar também no GitHub.') + '</p>' +
    '<div class="estrelas-input" role="radiogroup" aria-label="Estrelas de 1 a 5">' +
    [1, 2, 3, 4, 5].map(function (n) {
      return '<button type="button" class="estrela" data-n="' + n + '" aria-label="' + n + (n === 1 ? ' estrela' : ' estrelas') + '" aria-pressed="' + (n <= estrelasSelecionadas) + '">' + (n <= estrelasSelecionadas ? '★' : '☆') + '</button>';
    }).join('') +
    '</div>' +
    '<label for="comentario">Comentário (opcional, até 500 caracteres)</label>' +
    '<textarea id="comentario" maxlength="500" rows="3" placeholder="Como foi? Vale o rodízio?">' + escapar(local ? (local.comentario || '') : '') + '</textarea>' +
    '<p class="contador"><span id="contador-caracteres">' + (local && local.comentario ? local.comentario.length : 0) + '</span>/500</p>' +
    '<div class="acoes-perfil">' +
    '<button id="btn-salvar-avaliacao" type="button">Salvar avaliação</button>' +
    (local ? ' <button id="btn-apagar-avaliacao" type="button">Apagar avaliação</button>' : '') +
    '</div>' +
    '<p id="msg-avaliacao" role="status"></p>' +
    '</section>';
  $('modal').hidden = false;
  document.body.classList.add('modal-aberto');

  var btnVerMapa = $('btn-ver-no-mapa');
  if (btnVerMapa) {
    btnVerMapa.addEventListener('click', function () {
      var p = coordenadasDe(r)[0];
      if (p) abrirMapaNoRestaurante(r.id, p.latitude, p.longitude, null);
    });
  }
  Array.prototype.slice.call(corpo.querySelectorAll('[data-ver-mapa]')).forEach(function (btn) {
    btn.addEventListener('click', function () {
      abrirMapaNoRestaurante(r.id, Number(btn.getAttribute('data-lat')), Number(btn.getAttribute('data-lon')), btn.getAttribute('data-unidade') || null);
    });
  });
  Array.prototype.slice.call(corpo.querySelectorAll('.estrela')).forEach(function (btn) {
    btn.addEventListener('click', function () {
      estrelasSelecionadas = Number(btn.getAttribute('data-n'));
      Array.prototype.slice.call(corpo.querySelectorAll('.estrela')).forEach(function (b) {
        var n = Number(b.getAttribute('data-n'));
        b.textContent = n <= estrelasSelecionadas ? '★' : '☆';
        b.setAttribute('aria-pressed', String(n <= estrelasSelecionadas));
      });
    });
  });
  $('comentario').addEventListener('input', function () {
    $('contador-caracteres').textContent = String($('comentario').value.length);
  });
  $('btn-salvar-avaliacao').addEventListener('click', function () {
    if (!estrelasSelecionadas || estrelasSelecionadas < 1 || estrelasSelecionadas > 5) {
      $('msg-avaliacao').textContent = 'Escolha de 1 a 5 estrelas para salvar.';
      return;
    }
    var comentario = $('comentario').value.trim().slice(0, 500);
    avaliacoes[r.id] = { estrelas: estrelasSelecionadas, comentario: comentario, data: hojeISO() };
    salvarAvaliacoes();
    agendarSync();
    $('msg-avaliacao').textContent = 'Avaliação salva.';
    renderizar();
    abrirModal(r.id);
  });
  var apagar = $('btn-apagar-avaliacao');
  if (apagar) {
    apagar.addEventListener('click', function () {
      if (!confirm('Apagar sua avaliação deste restaurante?')) return;
      delete avaliacoes[r.id];
      apagadas[r.id] = hojeISO(); // lápide: sem ela, o GitHub traria a nota de volta
      salvarApagadas();
      salvarAvaliacoes();
      agendarSync();
      renderizar();
      abrirModal(r.id);
    });
  }
}

function fecharModal() {
  $('modal').hidden = true;
  document.body.classList.remove('modal-aberto');
  modalId = null;
}

/* ---------- Exportar para Excel (.xlsx) ---------- */
/* Gera a planilha no próprio navegador, sem biblioteca externa
   (funciona offline): um .xlsx é um ZIP de XMLs (OpenXML). Aqui o
   ZIP vai sem compressão e os textos como strings inline, formato
   que Excel, Google Sheets e LibreOffice abrem normalmente.
   Planilha "Restaurantes": uma linha por restaurante da lista
   atual, com a avaliação do usuário. Planilha "Unidades": uma
   linha por unidade dos restaurantes com mais de uma unidade. */

function escaparXml(texto) {
  return String(texto)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function codificarUtf8(texto) {
  var bytes = [];
  for (var i = 0; i < texto.length; i++) {
    var c = texto.codePointAt(i);
    if (c > 0xFFFF) i++; // par substituto (emoji etc.)
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
    else if (c < 0x10000) bytes.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
    else bytes.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 0x3F), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
  }
  return new Uint8Array(bytes);
}

var tabelaCrc32 = null;
function crc32(bytes) {
  if (!tabelaCrc32) {
    tabelaCrc32 = [];
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      tabelaCrc32[n] = c >>> 0;
    }
  }
  var crc = 0xFFFFFFFF;
  for (var i = 0; i < bytes.length; i++) {
    crc = tabelaCrc32[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

/* ZIP mínimo, entradas sem compressão (método "stored"). */
function montarZip(arquivos) {
  var agora = new Date();
  var horaDos = ((agora.getHours() & 31) << 11) | ((agora.getMinutes() & 63) << 5) |
    (Math.floor(agora.getSeconds() / 2) & 31);
  var dataDos = ((Math.max(0, agora.getFullYear() - 1980) & 127) << 9) |
    (((agora.getMonth() + 1) & 15) << 5) | (agora.getDate() & 31);
  var partes = [];
  var central = [];
  var deslocamento = 0;
  arquivos.forEach(function (arq) {
    var nome = codificarUtf8(arq.nome);
    var crc = crc32(arq.dados);
    var cab = new DataView(new ArrayBuffer(30));
    cab.setUint32(0, 0x04034b50, true);
    cab.setUint16(4, 20, true);
    cab.setUint16(6, 0x0800, true); // nomes em UTF-8
    cab.setUint16(8, 0, true); // sem compressão
    cab.setUint16(10, horaDos, true);
    cab.setUint16(12, dataDos, true);
    cab.setUint32(14, crc, true);
    cab.setUint32(18, arq.dados.length, true);
    cab.setUint32(22, arq.dados.length, true);
    cab.setUint16(26, nome.length, true);
    partes.push(new Uint8Array(cab.buffer), nome, arq.dados);

    var cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint16(12, horaDos, true);
    cen.setUint16(14, dataDos, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, arq.dados.length, true);
    cen.setUint32(24, arq.dados.length, true);
    cen.setUint16(28, nome.length, true);
    cen.setUint32(42, deslocamento, true);
    central.push(new Uint8Array(cen.buffer), nome);
    deslocamento += 30 + nome.length + arq.dados.length;
  });
  var tamanhoCentral = central.reduce(function (s, p) { return s + p.length; }, 0);
  var fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true);
  fim.setUint16(8, arquivos.length, true);
  fim.setUint16(10, arquivos.length, true);
  fim.setUint32(12, tamanhoCentral, true);
  fim.setUint32(16, deslocamento, true);
  var todas = partes.concat(central, [new Uint8Array(fim.buffer)]);
  var total = todas.reduce(function (s, p) { return s + p.length; }, 0);
  var saida = new Uint8Array(total);
  var pos = 0;
  todas.forEach(function (p) { saida.set(p, pos); pos += p.length; });
  return saida;
}

/* Estilos: 1 = cabeçalho (negrito branco sobre verde do app),
   2 = moeda (R$), 3 = coordenada (6 casas decimais). */
var ESTILOS_XLSX = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="2">' +
  '<numFmt numFmtId="164" formatCode="&quot;R$&quot; #,##0.00"/>' +
  '<numFmt numFmtId="165" formatCode="0.000000"/>' +
  '</numFmts>' +
  '<fonts count="2">' +
  '<font><sz val="11"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
  '</fonts>' +
  '<fills count="3">' +
  '<fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF173D32"/><bgColor rgb="FF173D32"/></patternFill></fill>' +
  '</fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="4">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1">' +
  '<alignment wrapText="1" vertical="center"/></xf>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>';

function letraColuna(indice) { // 0 -> A, 26 -> AA
  var letra = '';
  var n = indice + 1;
  while (n > 0) {
    var resto = (n - 1) % 26;
    letra = String.fromCharCode(65 + resto) + letra;
    n = Math.floor((n - 1) / 26);
  }
  return letra;
}

/* Valor da célula: null/'' = vazia; número = número; objeto
   {numero, estilo} = número formatado; texto = string inline. */
function celulaXml(ref, valor) {
  if (valor === null || valor === undefined || valor === '') return '';
  if (typeof valor === 'object') {
    return '<c r="' + ref + '" s="' + valor.estilo + '"><v>' + valor.numero + '</v></c>';
  }
  if (typeof valor === 'number') {
    return '<c r="' + ref + '"><v>' + valor + '</v></c>';
  }
  return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' +
    escaparXml(valor) + '</t></is></c>';
}

function planilhaXml(colunas, linhas) {
  var xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetViews><sheetView workbookViewId="0">' +
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/>' +
    '</sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="15"/><cols>';
  colunas.forEach(function (col, i) {
    xml += '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' +
      col.largura + '" customWidth="1"/>';
  });
  xml += '</cols><sheetData><row r="1" ht="30" customHeight="1">';
  colunas.forEach(function (col, i) {
    xml += '<c r="' + letraColuna(i) + '1" s="1" t="inlineStr"><is>' +
      '<t xml:space="preserve">' + escaparXml(col.titulo) + '</t></is></c>';
  });
  xml += '</row>';
  linhas.forEach(function (linha, li) {
    var r = li + 2;
    xml += '<row r="' + r + '">';
    linha.forEach(function (valor, ci) {
      xml += celulaXml(letraColuna(ci) + r, valor);
    });
    xml += '</row>';
  });
  xml += '</sheetData><autoFilter ref="A1:' + letraColuna(colunas.length - 1) +
    (linhas.length + 1) + '"/></worksheet>';
  return xml;
}

function textoPlanilha(valor) {
  if (valor === null || valor === undefined) return null;
  var t = String(valor).trim();
  return t ? t : null;
}

function numeroPlanilha(valor, estilo) {
  if (valor === null || valor === undefined || valor === '') return null;
  var n = Number(valor);
  if (!isFinite(n)) return null;
  return estilo ? { numero: n, estilo: estilo } : n;
}

function gerarXlsxRestaurantes() {
  var colunasRestaurantes = [
    { titulo: 'Nome', largura: 38 },
    { titulo: 'Instagram', largura: 24 },
    { titulo: 'Link do Instagram', largura: 38 },
    { titulo: 'Tipo', largura: 16 },
    { titulo: 'Endereço', largura: 44 },
    { titulo: 'Bairro', largura: 20 },
    { titulo: 'Cidade', largura: 18 },
    { titulo: 'Estado', largura: 8 },
    { titulo: 'Zona', largura: 13 },
    { titulo: 'Tem rodízio', largura: 13 },
    { titulo: 'Preço do rodízio (texto)', largura: 44 },
    { titulo: 'Preço mínimo por pessoa (R$)', largura: 17 },
    { titulo: 'Preço máximo por pessoa (R$)', largura: 17 },
    { titulo: 'Faixa de preço', largura: 13 },
    { titulo: 'Dias de funcionamento', largura: 22 },
    { titulo: 'Horários', largura: 44 },
    { titulo: 'Latitude', largura: 15 },
    { titulo: 'Longitude', largura: 15 },
    { titulo: 'Nº de unidades', largura: 13 },
    { titulo: 'Minha avaliação (estrelas)', largura: 16 },
    { titulo: 'Meu comentário', largura: 44 }
  ];
  var colunasUnidades = [
    { titulo: 'Restaurante', largura: 38 },
    { titulo: 'Unidade', largura: 26 },
    { titulo: 'Endereço', largura: 44 },
    { titulo: 'Bairro', largura: 20 },
    { titulo: 'Cidade', largura: 18 },
    { titulo: 'Estado', largura: 8 },
    { titulo: 'Zona', largura: 13 },
    { titulo: 'Tem rodízio', largura: 13 },
    { titulo: 'Preço do rodízio (texto)', largura: 36 },
    { titulo: 'Preço mínimo por pessoa (R$)', largura: 17 },
    { titulo: 'Preço máximo por pessoa (R$)', largura: 17 },
    { titulo: 'Dias de funcionamento', largura: 22 },
    { titulo: 'Horários', largura: 44 },
    { titulo: 'Latitude', largura: 15 },
    { titulo: 'Longitude', largura: 15 }
  ];

  var ordenados = restaurantes.slice().sort(function (a, b) {
    return String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR');
  });

  var linhasRestaurantes = ordenados.map(function (r) {
    var minha = avaliacoes[r.id] || null;
    var unidades = (r.unidades && r.unidades.length) ? r.unidades : null;
    return [
      textoPlanilha(r.nome),
      r.username ? '@' + r.username : null,
      textoPlanilha(r.instagram_url),
      textoPlanilha(r.tipo),
      textoPlanilha(r.endereco),
      textoPlanilha(r.bairro),
      textoPlanilha(r.cidade),
      textoPlanilha(r.estado),
      textoPlanilha(r.zona),
      textoPlanilha(r.tem_rodizio),
      textoPlanilha(r.rodizio_preco_texto),
      numeroPlanilha(r.preco_min_por_pessoa, 2),
      numeroPlanilha(r.preco_max_por_pessoa, 2),
      textoPlanilha(r.faixa_preco),
      textoPlanilha(r.dias_texto),
      textoPlanilha(r.horarios_texto),
      numeroPlanilha(r.latitude, 3),
      numeroPlanilha(r.longitude, 3),
      unidades ? unidades.length : 1,
      minha ? numeroPlanilha(minha.estrelas) : null,
      minha ? textoPlanilha(minha.comentario) : null
    ];
  });

  var linhasUnidades = [];
  ordenados.forEach(function (r) {
    if (!r.unidades || !r.unidades.length) return;
    r.unidades.forEach(function (u) {
      linhasUnidades.push([
        textoPlanilha(r.nome),
        textoPlanilha(u.nome),
        textoPlanilha(u.endereco),
        textoPlanilha(u.bairro),
        textoPlanilha(u.cidade),
        textoPlanilha(u.estado),
        textoPlanilha(u.zona),
        textoPlanilha(u.tem_rodizio),
        textoPlanilha(u.rodizio_preco_texto),
        numeroPlanilha(u.preco_min_por_pessoa, 2),
        numeroPlanilha(u.preco_max_por_pessoa, 2),
        textoPlanilha(u.dias_texto),
        textoPlanilha(u.horarios_texto),
        numeroPlanilha(u.latitude, 3),
        numeroPlanilha(u.longitude, 3)
      ]);
    });
  });

  var tiposConteudo = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '</Types>';
  var relsRaiz = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';
  var pastaTrabalho = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets>' +
    '<sheet name="Restaurantes" sheetId="1" r:id="rId1"/>' +
    '<sheet name="Unidades" sheetId="2" r:id="rId2"/>' +
    '</sheets></workbook>';
  var relsPasta = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>';

  return montarZip([
    { nome: '[Content_Types].xml', dados: codificarUtf8(tiposConteudo) },
    { nome: '_rels/.rels', dados: codificarUtf8(relsRaiz) },
    { nome: 'xl/workbook.xml', dados: codificarUtf8(pastaTrabalho) },
    { nome: 'xl/_rels/workbook.xml.rels', dados: codificarUtf8(relsPasta) },
    { nome: 'xl/styles.xml', dados: codificarUtf8(ESTILOS_XLSX) },
    { nome: 'xl/worksheets/sheet1.xml', dados: codificarUtf8(planilhaXml(colunasRestaurantes, linhasRestaurantes)) },
    { nome: 'xl/worksheets/sheet2.xml', dados: codificarUtf8(planilhaXml(colunasUnidades, linhasUnidades)) }
  ]);
}

function exportarExcel() {
  if (!restaurantes.length) {
    alert('A lista ainda não carregou. Aguarde alguns segundos e tente de novo.');
    return;
  }
  var bytes = gerarXlsxRestaurantes();
  var blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  var url = URL.createObjectURL(blob);
  var hoje = new Date();
  var dataArquivo = hoje.getFullYear() + '-' +
    String(hoje.getMonth() + 1).padStart(2, '0') + '-' +
    String(hoje.getDate()).padStart(2, '0');
  var a = document.createElement('a');
  a.href = url;
  a.download = 'rodizio-restaurantes-' + dataArquivo + '.xlsx';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  var msg = $('msg-atualizacao');
  if (msg) {
    msg.textContent = 'Arquivo gerado com ' + restaurantes.length +
      ' restaurantes (planilha Excel, com a aba Unidades).';
    setTimeout(mostrarUltimaAtualizacao, 6000);
  }
}

/* ---------- Atualizar lista (refresh) ---------- */
/* O botão "Atualizar lista" recarrega o restaurantes.json já publicado
   no GitHub, ignorando o cache. Ele NÃO busca o Instagram direto do
   celular (conta privada, login e CORS impedem) — novos restaurantes
   do Instagram só entram na checagem semanal da Muse (ver o item
   "Verificar novos do Instagram" no menu ⋮). */

function formatarDataHora(iso) {
  try {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var dia = String(d.getDate()).padStart(2, '0');
    var mes = String(d.getMonth() + 1).padStart(2, '0');
    return dia + '/' + mes + '/' + d.getFullYear() + ' ' +
      String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  } catch (e) { return ''; }
}

function mostrarUltimaAtualizacao() {
  var el = $('msg-atualizacao');
  if (!el) return;
  var base = 'Atualiza com a última lista publicada. Novos restaurantes do Instagram entram na checagem semanal.';
  var ultimo = null;
  try { ultimo = localStorage.getItem(ULTIMA_ATUALIZACAO_KEY); } catch (e) { ultimo = null; }
  var texto = formatarDataHora(ultimo);
  el.textContent = texto ? 'Lista atualizada em ' + texto + '. ' + base : base;
}

function registrarAtualizacaoDados(lastModified) {
  var iso = null;
  if (lastModified) {
    var d = new Date(lastModified);
    if (!isNaN(d.getTime())) iso = d.toISOString();
  }
  if (!iso) iso = new Date().toISOString();
  try { localStorage.setItem(ULTIMA_ATUALIZACAO_KEY, iso); } catch (e) { /* silencioso */ }
  mostrarUltimaAtualizacao();
  return iso;
}

/* Remove do cache do service worker as cópias velhas da lista, para
   o refresh buscar a versão publicada mais recente. */
function limparCacheDados() {
  if (typeof caches === 'undefined') return Promise.resolve();
  return caches.keys().then(function (nomes) {
    return Promise.all(nomes.map(function (nome) {
      return caches.open(nome).then(function (cache) {
        return cache.keys().then(function (reqs) {
          return Promise.all(reqs.map(function (req) {
            if (req.url.indexOf('restaurantes.json') !== -1) return cache.delete(req);
            return null;
          }));
        });
      });
    }));
  }).catch(function () { /* silencioso: sem cache, segue direto */ });
}

/* Carrega a lista (data/restaurantes.json, com fallback para a raiz).
   Com forcar=true, ignora o cache com ?t= e limpa o cache de dados. */
function carregarRestaurantes(forcar) {
  var sufixo = forcar ? '?t=' + Date.now() : '';
  var ultimoModificado = null;
  function buscar(url) {
    return fetch(url + sufixo, { cache: 'no-store' }).then(function (resp) {
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      try { ultimoModificado = resp.headers.get('Last-Modified'); } catch (e) { /* sem cabeçalho */ }
      return resp.json();
    });
  }
  var trabalho = forcar ? limparCacheDados().then(function () { return buscar('data/restaurantes.json'); })
    : buscar('data/restaurantes.json');
  return trabalho
    .catch(function () {
      // Fallback: o arquivo também pode estar na raiz do repositório.
      return buscar('restaurantes.json');
    })
    .then(function (dados) {
      if (!Array.isArray(dados) || !dados.length) throw new Error('lista vazia');
      restaurantes = dados;
      registrarAtualizacaoDados(ultimoModificado);
      if ($('total')) $('total').textContent = String(restaurantes.length);
      montarFiltros();
      document.querySelectorAll('#filtro-tipo input, #filtro-zona input, #filtro-preco input').forEach(function (el) {
        el.addEventListener('change', renderizar);
      });
      // Os filtros voltam como estavam (busca, painel, botões) antes
      // da primeira renderização desta carga — inclusive no refresh.
      restaurarFiltros();
      renderizar();
      tentarRestaurarPertoDeMim();
      return restaurantes.length;
    });
}

function atualizarLista() {
  var btn = $('btn-atualizar');
  var msg = $('msg-atualizacao');
  // Grava os filtros agora (sem esperar o debounce): a recarga
  // remonta os filtros e os restaura do que está salvo.
  salvarFiltros();
  // "Atualizar lista" também procura versão nova do CÓDIGO: se houver
  // service worker novo, ele ativa na hora e a página recarrega uma
  // vez (listener de controllerchange no index.html).
  if (typeof window.__rodizioVerificarAtualizacaoApp === 'function') {
    window.__rodizioVerificarAtualizacaoApp();
  }
  if (btn) { btn.disabled = true; btn.textContent = '↻ Atualizando…'; }
  if (msg) msg.textContent = 'Buscando a última lista publicada…';
  return carregarRestaurantes(true)
    .then(function (total) {
      if (msg) {
        var ultimo = null;
        try { ultimo = localStorage.getItem(ULTIMA_ATUALIZACAO_KEY); } catch (e) { ultimo = null; }
        msg.textContent = 'Lista atualizada — ' + total + ' restaurantes' +
          (formatarDataHora(ultimo) ? ' · atualizada em ' + formatarDataHora(ultimo) : '') +
          '. Novos restaurantes do Instagram entram na checagem semanal.';
      }
      return total;
    })
    .catch(function (err) {
      var erroEl = $('erro');
      erroEl.textContent = 'Não foi possível atualizar agora (' + err.message + '). A lista anterior continua na tela — tente de novo com internet.';
      erroEl.hidden = false;
      mostrarUltimaAtualizacao();
      return null;
    })
    .then(function (total) {
      if (btn) { btn.disabled = false; btn.textContent = '↻ Atualizar lista'; }
      return total;
    });
}

/* ---------- Painel "Verificar novos do Instagram" ---------- */
/* Só exibe o aviso: não finge sincronizar com o Instagram. */

function abrirPainelNovos() {
  fecharMenu();
  $('painel-novos').hidden = false;
  $('overlay-novos').hidden = false;
  document.body.classList.add('painel-aberto');
}

function fecharPainelNovos() {
  $('painel-novos').hidden = true;
  $('overlay-novos').hidden = true;
  document.body.classList.remove('painel-aberto');
}

/* ---------- Inicialização ---------- */

function iniciar() {
  // Proteção contra inicialização dupla (ex.: DOMContentLoaded
  // disparado duas vezes): sem ela, listeners e sincronizações
  // rodariam em duplicata.
  if (iniciado) return;
  iniciado = true;
  carregarAvaliacoes();
  carregarApagadas();
  $('busca').addEventListener('input', renderizar);
  $('ordenacao').addEventListener('change', renderizar);
  $('filtro-bairro').addEventListener('change', renderizar);
  $('filtro-estado').addEventListener('change', renderizar);
  $('filtro-avaliacao').addEventListener('change', renderizar);
  $('btn-limpar').addEventListener('click', limparFiltros);
  $('btn-limpar-2').addEventListener('click', limparFiltros);

  // Filtro rápido "Rodízio confirmado" (só tem_rodizio = "Sim").
  $('btn-rodizio-confirmado').addEventListener('click', alternarRodizioConfirmado);

  // "Aberto em:" no painel +Filtros (dias marcados + atalho "Hoje").
  document.querySelectorAll('#filtro-dias input').forEach(function (el) {
    el.addEventListener('change', renderizar);
  });
  $('btn-dia-hoje').addEventListener('click', marcarDiaHoje);

  // Filtro rápido "Aberto agora" (dias + horário parseado; sem horário, não entra).
  $('btn-aberto-agora').addEventListener('click', alternarAbertoAgora);

  // "Perto de mim" (geolocalização sob demanda) e mapa.
  $('btn-perto').addEventListener('click', alternarPertoDeMim);
  $('btn-mapa').addEventListener('click', function () {
    if (mapaAberto) fecharMapa(); else abrirMapa();
  });
  $('btn-fechar-mapa').addEventListener('click', fecharMapa);
  $('btn-minha-posicao').addEventListener('click', centralizarMinhaPosicao);
  $('modal-fechar').addEventListener('click', fecharModal);
  $('modal').addEventListener('click', function (ev) { if (ev.target === $('modal')) fecharModal(); });
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    if (!$('modal').hidden) fecharModal();
    else if (!$('painel-sync').hidden) fecharPainelSync();
    else if (!$('painel-novos').hidden) fecharPainelNovos();
    else if (!$('painel-filtros').hidden) fecharFiltros();
    else if (mapaAberto) fecharMapa();
    else fecharMenu();
  });
  $('btn-exportar-excel').addEventListener('click', function () { fecharMenu(); exportarExcel(); });

  // Sincronização com o GitHub (menu ⋮).
  mostrarStatusSyncInicial();
  $('btn-sincronizar').addEventListener('click', function () { fecharMenu(); sincronizar(); });
  $('btn-config-sync').addEventListener('click', function () { abrirPainelSync(); });
  $('btn-salvar-token').addEventListener('click', salvarToken);
  $('btn-remover-token').addEventListener('click', removerToken);
  $('btn-fechar-sync').addEventListener('click', fecharPainelSync);
  $('overlay-sync').addEventListener('click', fecharPainelSync);

  // Menu ⋮ do cabeçalho.
  $('btn-menu').addEventListener('click', function (ev) { ev.stopPropagation(); alternarMenu(); });
  document.addEventListener('click', function (ev) {
    var menu = $('menu-avaliacoes');
    if (menu && !menu.hidden && !ev.target.closest('.menu-wrap')) fecharMenu();
  });

  // Chips de categoria em destaque.
  document.querySelectorAll('.chip').forEach(function (chip) {
    chip.addEventListener('click', function () { aplicarChip(chip.getAttribute('data-tipo')); });
  });

  // Painel de filtros (bottom sheet no mobile, painel no desktop).
  $('btn-filtros').addEventListener('click', abrirFiltros);
  $('btn-fechar-filtros').addEventListener('click', fecharFiltros);
  $('overlay-filtros').addEventListener('click', fecharFiltros);
  $('btn-aplicar').addEventListener('click', function () { renderizar(); fecharFiltros(); });

  // Botão "Atualizar lista" (refresh) e painel "Verificar novos".
  mostrarUltimaAtualizacao();
  $('btn-atualizar').addEventListener('click', atualizarLista);
  $('btn-verificar-novos').addEventListener('click', abrirPainelNovos);
  $('btn-fechar-novos').addEventListener('click', fecharPainelNovos);
  $('overlay-novos').addEventListener('click', fecharPainelNovos);

  // GPS automático: distância nos cards e mapa na posição do usuário.
  iniciarGpsAutomatico();
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') {
      if (posicaoUsuario) acompanharPosicao();
    } else {
      pausarGps();
    }
  });

  carregarRestaurantes(false)
    .then(function () {
      // Com token configurado, baixa as avaliações do GitHub e mescla.
      baixarESincronizar();
    })
    .catch(function (err) {
      var msg = 'Não foi possível carregar a lista de restaurantes (data/restaurantes.json ou restaurantes.json na raiz). Verifique se o arquivo está no repositório e recarregue a página. Detalhe: ' + err.message;
      var erroEl = $('erro');
      erroEl.textContent = msg;
      erroEl.hidden = false;
      if ($('total')) $('total').textContent = '0';
      $('contagem').textContent = '0 restaurantes encontrados';
    });
}

document.addEventListener('DOMContentLoaded', iniciar);
