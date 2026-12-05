/* Rodízio — app estático, sem backend, sem login.
   Dados: data/restaurantes.json (299 restaurantes).
   Avaliações: localStorage, chave "avaliacoes-restaurantes-v1". */
'use strict';

var STORAGE_KEY = 'avaliacoes-restaurantes-v1';
var TIPOS = ['Pizzaria', 'Japonês', 'Churrascaria', 'Hamburgueria', 'Bar e boteco', 'Internacional', 'Árabe', 'Mexicano', 'Italiano', 'Lanchonete', 'Brasileiro', 'Café e doceria', 'Asiático', 'Frutos do mar', 'Outro'];
var FAIXAS = [
  { valor: '$', rotulo: '$ — até R$ 49,99' },
  { valor: '$$', rotulo: '$$ — R$ 50,00 a R$ 79,99' },
  { valor: '$$$', rotulo: '$$$ — R$ 80,00 a R$ 109,99' },
  { valor: '$$$$', rotulo: '$$$$ — R$ 110,00 a R$ 149,99' },
  { valor: '$$$$$', rotulo: '$$$$$ — R$ 150,00 ou mais' },
  { valor: '__sem__', rotulo: 'Sem preço' }
];

var restaurantes = [];
var avaliacoes = {}; // { id: { estrelas, comentario, data } }
var modalId = null;
var estrelasSelecionadas = 0;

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
  var precos = Array.prototype.slice.call(document.querySelectorAll('#filtro-preco input:checked')).map(function (el) { return el.value; });
  var av = document.querySelector('#filtro-avaliacao input:checked');
  return {
    busca: normalizar($('busca').value.trim()),
    tipos: tipos,
    precos: precos,
    bairro: $('filtro-bairro').value,
    estado: $('filtro-estado').value,
    avaliacao: av ? av.value : '',
    ordenacao: $('ordenacao').value
  };
}

function filtrar() {
  var f = lerFiltros();
  var lista = restaurantes.filter(function (r) {
    if (f.busca) {
      var alvo = normalizar(r.nome + ' ' + r.username + ' ' + r.tipo);
      if (alvo.indexOf(f.busca) === -1) return false;
    }
    if (f.tipos.length && f.tipos.indexOf(r.tipo) === -1) return false;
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
  });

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
  }
  return lista;
}

function filtrosAtivosCount() {
  var f = lerFiltros();
  var n = 0;
  n += f.tipos.length;
  n += f.precos.length;
  if (f.bairro) n++;
  if (f.estado) n++;
  if (f.avaliacao) n++;
  return n;
}

function formatarPreco(valor) {
  return 'R$ ' + Number(valor).toFixed(2).replace('.', ',');
}

function atualizarBadge() {
  var badge = $('badge-filtros');
  if (!badge) return;
  var n = filtrosAtivosCount();
  badge.hidden = n === 0;
  badge.textContent = String(n);
}

function atualizarChips() {
  var f = lerFiltros();
  document.querySelectorAll('.chip').forEach(function (chip) {
    var tipo = chip.getAttribute('data-tipo');
    var ativo = tipo === '' ? f.tipos.length === 0 : (f.tipos.length === 1 && f.tipos[0] === tipo);
    chip.setAttribute('aria-pressed', String(ativo));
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
    var precoHtml;
    if (r.preco_min_por_pessoa != null) {
      var precoTexto = r.rodizio_preco_texto ? escapar(r.rodizio_preco_texto) : formatarPreco(r.preco_min_por_pessoa);
      precoHtml = '<p class="card-preco"><strong>' + precoTexto + '</strong>' +
        (r.rodizio_preco_texto ? '' : ' <span class="por-pessoa">/ pessoa</span>') +
        (r.faixa_preco ? ' <span class="faixa" title="Faixa de preço">' + escapar(r.faixa_preco) + '</span>' : '') + '</p>';
    } else {
      precoHtml = '<p class="card-preco sem">Preço não informado</p>';
    }
    var rodizioHtml = r.tem_rodizio === 'Sim'
      ? '<span class="selo-rodizio">Rodízio confirmado</span>'
      : '<span class="rodizio-neutro">' + escapar(r.tem_rodizio === 'Não' ? 'Sem rodízio' : 'Rodízio não informado') + '</span>';
    var avaliacaoHtml = av.media == null
      ? '<span class="card-avaliacao sem">Sem avaliação</span>'
      : '<span class="card-avaliacao">' + escapar(estrelasTexto(av.media) + ' — ' + av.total + (av.total === 1 ? ' avaliação' : ' avaliações')) + '</span>';
    var card = document.createElement('article');
    card.className = 'card';
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', r.nome + ', ' + r.tipo);
    card.innerHTML =
      '<div class="card-topo"><h2>' + escapar(r.nome) + '</h2><span class="tag">' + escapar(r.tipo) + '</span></div>' +
      '<p class="card-user">@' + escapar(r.username) + '</p>' +
      precoHtml +
      '<p class="card-local">' + escapar(localidade(r)) + '</p>' +
      '<p class="card-linha">' + rodizioHtml + ' · ' + avaliacaoHtml + '</p>';
    card.addEventListener('click', function () { abrirModal(r.id); });
    card.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); abrirModal(r.id); } });
    el.appendChild(card);
  });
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
  document.querySelectorAll('#filtro-tipo input:checked, #filtro-preco input:checked').forEach(function (el) { el.checked = false; });
  $('filtro-bairro').value = '';
  $('filtro-estado').value = '';
  var todas = document.querySelector('#filtro-avaliacao input[value=""]');
  if (todas) todas.checked = true;
  $('ordenacao').value = 'nome';
  renderizar();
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
    '<p><strong>Bairro:</strong> ' + escapar(r.bairro || 'Não informado') + ' · <strong>Cidade:</strong> ' + escapar(r.cidade || 'Não informada') + ' · <strong>Estado:</strong> ' + escapar(r.estado || 'Não informado') + '</p>' +
    '<p><strong>Rodízio:</strong> ' + escapar(r.tem_rodizio) + '</p>' +
    '<p><strong>Preço do rodízio:</strong> ' + escapar(r.rodizio_preco_texto || '—') + ' <span class="faixa">' + escapar(precoExibicao(r)) + '</span></p>' +
    '<p class="acoes-perfil"><a class="botao" href="' + escapar(r.instagram_url) + '" target="_blank" rel="noopener">Abrir no Instagram</a> ' +
    '<a class="botao" href="' + escapar(mapsUrl) + '" target="_blank" rel="noopener">Ver no Google Maps</a></p>' +
    '<hr>' +
    '<section aria-label="Avaliação">' +
    '<h3>Sua avaliação</h3>' +
    '<p>' + escapar(av.media == null ? 'Sem avaliação ainda.' : estrelasTexto(av.media) + ' — ' + av.total + (av.total === 1 ? ' avaliação' : ' avaliações')) + '</p>' +
    (local && local.comentario ? '<p class="comentario">“' + escapar(local.comentario) + '” — ' + escapar(local.data || '') + '</p>' : '') +
    '<p class="aviso-local">Sua avaliação fica salva neste aparelho.</p>' +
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
    $('msg-avaliacao').textContent = 'Avaliação salva.';
    renderizar();
    abrirModal(r.id);
  });
  var apagar = $('btn-apagar-avaliacao');
  if (apagar) {
    apagar.addEventListener('click', function () {
      if (!confirm('Apagar sua avaliação deste restaurante?')) return;
      delete avaliacoes[r.id];
      salvarAvaliacoes();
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

/* ---------- Exportar / importar ---------- */

function exportar() {
  var blob = new Blob([JSON.stringify(avaliacoes, null, 2)], { type: 'application/json' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url; a.download = 'avaliacoes-restaurantes.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
}

function importarArquivo(file) {
  if (!file) return;
  var leitor = new FileReader();
  leitor.onload = function () {
    try {
      var dados = JSON.parse(leitor.result);
      if (!dados || typeof dados !== 'object') throw new Error('formato inválido');
      var importadas = 0, ignoradas = 0;
      Object.keys(dados).forEach(function (id) {
        var v = dados[id];
        var existe = restaurantes.some(function (r) { return r.id === id; });
        var estrelas = v && Number(v.estrelas);
        if (existe && estrelas >= 1 && estrelas <= 5) {
          avaliacoes[id] = {
            estrelas: estrelas,
            comentario: String(v.comentario || '').slice(0, 500),
            data: String(v.data || hojeISO())
          };
          importadas++;
        } else { ignoradas++; }
      });
      salvarAvaliacoes();
      renderizar();
      alert('Importação concluída: ' + importadas + ' avaliação(ões) importada(s)' + (ignoradas ? ', ' + ignoradas + ' ignorada(s) (restaurante não encontrado ou estrelas inválidas).' : '.'));
    } catch (e) {
      alert('Não foi possível importar: arquivo JSON inválido.');
    }
  };
  leitor.readAsText(file);
}

/* ---------- Inicialização ---------- */

function iniciar() {
  carregarAvaliacoes();
  $('busca').addEventListener('input', renderizar);
  $('ordenacao').addEventListener('change', renderizar);
  $('filtro-bairro').addEventListener('change', renderizar);
  $('filtro-estado').addEventListener('change', renderizar);
  $('filtro-avaliacao').addEventListener('change', renderizar);
  $('btn-limpar').addEventListener('click', limparFiltros);
  $('btn-limpar-2').addEventListener('click', limparFiltros);
  $('modal-fechar').addEventListener('click', fecharModal);
  $('modal').addEventListener('click', function (ev) { if (ev.target === $('modal')) fecharModal(); });
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    if (!$('modal').hidden) fecharModal();
    else if (!$('painel-filtros').hidden) fecharFiltros();
    else fecharMenu();
  });
  $('btn-exportar').addEventListener('click', function () { fecharMenu(); exportar(); });
  $('btn-importar').addEventListener('click', function () { fecharMenu(); $('input-importar').click(); });
  $('input-importar').addEventListener('change', function () {
    importarArquivo(this.files && this.files[0]);
    this.value = '';
  });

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

  fetch('data/restaurantes.json')
    .then(function (resp) {
      if (resp.ok) return resp.json();
      // Fallback: o arquivo também pode estar na raiz do repositório
      // como restaurantes.json (é onde ele acabou sendo enviado).
      return fetch('restaurantes.json').then(function (resp2) {
        if (!resp2.ok) throw new Error('HTTP ' + resp.status);
        return resp2.json();
      });
    })
    .then(function (dados) {
      if (!Array.isArray(dados) || !dados.length) throw new Error('lista vazia');
      restaurantes = dados;
      if ($('total')) $('total').textContent = String(restaurantes.length);
      montarFiltros();
      document.querySelectorAll('#filtro-tipo input, #filtro-preco input').forEach(function (el) {
        el.addEventListener('change', renderizar);
      });
      renderizar();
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
