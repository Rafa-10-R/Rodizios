/* Rodízio — service worker (PWA).
 * Cache dos arquivos do app para abrir offline.
 * Arquivos estáticos: cache-first.
 * Lista de restaurantes (restaurantes.json): network-first, com
 * fallback para o cache quando não há internet.
 * Ao atualizar o app, mude CACHE_NAME para forçar a renovação.
 */
var CACHE_NAME = 'rodizio-v26';

var APP_SHELL = [
  './',
  './index.html',
  './app.js',
  './style.css',
  './logo.png',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

// A lista de restaurantes: tenta data/ primeiro, depois a raiz
// (é o mesmo fallback que o app.js usa).
var DADOS_URLS = [
  './data/restaurantes.json',
  './restaurantes.json'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      // Os dados são opcionais na instalação: se um deles der 404,
      // o app continua instalando e tenta buscá-los depois.
      var dados = Promise.all(DADOS_URLS.map(function (url) {
        return cache.add(url).catch(function () { /* silencioso */ });
      }));
      return cache.addAll(APP_SHELL).then(function () { return dados; });
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (nomes) {
      return Promise.all(nomes.map(function (nome) {
        if (nome !== CACHE_NAME) return caches.delete(nome);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function ehDados(request) {
  // Lista de restaurantes e arquivo de avaliações: sempre network-first,
  // para nunca servir uma versão velha em cache. O avaliacoes.json do
  // GitHub é lido pela API (outra origem) e passa direto pelo worker.
  return request.url.indexOf('restaurantes.json') !== -1 ||
    request.url.indexOf('avaliacoes.json') !== -1;
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  // Só atende o próprio site; links externos (Instagram, Maps) passam direto.
  if (new URL(request.url).origin !== self.location.origin) return;

  if (ehDados(request)) {
    // Network-first: sempre tenta a lista mais nova; sem internet,
    // usa a última lista salva em cache.
    event.respondWith(
      fetch(request).then(function (resposta) {
        if (resposta && resposta.ok) {
          var copia = resposta.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(request, copia);
          });
        }
        return resposta;
      }).catch(function () {
        return caches.match(request);
      })
    );
    return;
  }

  // Network-first para HTML/JS/CSS: código novo entra sem depender
  // de limpar cache (lição de 01/01/2027, categorias novas presas
  // no cache). Sem internet, usa a última versão salva.
  if (/\.(html|js|css)(\?|$)/.test(request.url) || request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then(function (resposta) {
        if (resposta && resposta.ok) {
          var copia = resposta.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(request, copia);
          });
        }
        return resposta;
      }).catch(function () {
        return caches.match(request).then(function (emCache) {
          return emCache || caches.match('./index.html');
        });
      })
    );
    return;
  }

  // Cache-first para o restante (logo, ícones, manifest).
  event.respondWith(
    caches.match(request).then(function (emCache) {
      if (emCache) return emCache;
      return fetch(request).then(function (resposta) {
        if (resposta && resposta.ok) {
          var copia = resposta.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(request, copia);
          });
        }
        return resposta;
      });
    })
  );
});
