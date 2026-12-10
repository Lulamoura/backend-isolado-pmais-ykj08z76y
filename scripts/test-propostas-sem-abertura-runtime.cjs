const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const record = (id, data) => ({
  id,
  get: (key) => data[key],
  getString: (key) => data[key] ?? '',
  getBool: (key) => !!data[key],
})
const date = '2026-08-10T12:00:00Z'
const fixtures = [
  ['aberto', '', '', false, 'own'],
  ['perdido', 'perdido', '', false, 'own'],
  ['ganho', 'ganho', '', false, 'own'],
  ['ja-aberto', '', '', true, 'own'],
  ['decidido', '', 'aceita', false, 'own'],
  ['fora-escopo', '', '', false, 'other'],
]
const stores = {
  com_negocios: {},
  com_propostas: {},
  com_proposta_versoes: {},
  com_proposta_publicacoes: {},
  com_perfis: { operador: record('operador', { slug: 'analista' }) },
}
const envios = fixtures.map(([id, resultado, decisao_publica, abriu, responsavel_id]) => {
  stores.com_negocios[id] = record(id, { resultado, responsavel_id, created: date })
  stores.com_propostas[id] = record(id, { negocio_id: id, decisao_publica })
  stores.com_proposta_versoes[id] = record(id, { valor_total_centavos: 123400 })
  stores.com_proposta_publicacoes[id] = record(id, { proposta_id: id, versao_id: id, abriu })
  return record('envio-' + id, { proposta_id: id, publicacao_id: id, enviado_em: date })
})
const app = {
  findRecordById(collection, id) {
    const row = stores[collection]?.[id]
    if (!row) throw Error('not found')
    return row
  },
  findFirstRecordByData() {
    throw Error('not found')
  },
  findFirstRecordByFilter() {
    throw Error('not found')
  },
  findRecordsByFilter(collection, filter) {
    if (collection === 'com_proposta_envios') return envios
    if (collection === 'com_calendario_feriados') return []
    const id = filter.match(/='([^']+)'/)?.[1]
    const pub = stores.com_proposta_publicacoes[id]
    if (collection === 'com_proposta_publicacoes') return pub ? [pub] : []
    if (collection === 'com_proposta_eventos_publicos') return pub?.getBool('abriu') ? [{}] : []
    throw Error('unexpected collection')
  },
}
let route
vm.runInNewContext(fs.readFileSync('pocketbase/hooks/com_proposta_alertas.js', 'utf8'), {
  $app: app,
  $apis: { requireAuth: () => {} },
  routerAdd(method, path, handler) {
    if (method === 'GET' && path === '/backend/v1/propostas/sem-abertura') route = handler
  },
})
assert.equal(typeof route, 'function')
const payload = route({
  auth: record('own', { perfil_id: 'operador', ativo_comercial: true }),
  json(status, body) {
    assert.equal(status, 200)
    return body
  },
})
assert.deepEqual(
  Array.from(payload.itens, (row) => row.negocio_id),
  ['aberto'],
  'a fila só deve manter proposta sem abertura de negócio em aberto e dentro do escopo',
)
assert.equal(payload.itens[0].valor_centavos, 123400)
console.log(
  'Fila sem abertura: somente o negócio aberto, pendente, sem abertura e autorizado permanece.',
)
