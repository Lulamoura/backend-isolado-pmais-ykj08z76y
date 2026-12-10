const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')

const hook = fs.readFileSync(
  path.join(__dirname, '../pocketbase/hooks/com_ac_reconciliacao.js'),
  'utf8',
)
const sourceVersion = '2026-09-10T10:00:00.000Z'

function fixture() {
  let nextId = 0
  class Record {
    constructor(collection, fields = {}, id = `fixture-${++nextId}`) {
      Object.assign(this, { collection, fields, id })
    }
    set(key, value) {
      this.fields[key] = value
    }
    getString(key) {
      return String(this.fields[key] ?? '')
    }
    getBool(key) {
      return this.fields[key] === true
    }
  }
  const owner = new Record('com_vinculos_externos', {
    sistema_origem: 'activecampaign',
    external_type: 'business_owner',
    external_id: 'Vendedor 1',
    collection_name: 'users',
    record_id: 'user-a',
  })
  const cursor = new Record('com_parametros', {
    chave: 'ac_reconciliation_cursor',
    valor: '2026-09-09T10:00:00.000Z',
    ativo: true,
  })
  const rows = [
    owner,
    cursor,
    new Record('com_perfis', { slug: 'superadministrador' }, 'profile'),
    ...['ac_reconciliation_enabled', 'ac_synthetic_preview_enabled'].map(
      (chave) => new Record('com_parametros', { chave, valor: 'true', ativo: true }),
    ),
    new Record('com_alias_dimensoes', {
      dimensao: 'etapa',
      valor_original: 'negociacao',
      canonico_ref: 'stage',
    }),
    new Record('com_etapas', { codigo: 'negociacao' }, 'stage'),
  ]
  function required(record) {
    if (!record) throw new Error('not found')
    return record
  }
  function store(records) {
    return {
      findRecordById: (collection, id) =>
        required(records.find((r) => r.collection === collection && r.id === id)),
      findFirstRecordByData: (collection, key, value) =>
        required(records.find((r) => r.collection === collection && r.getString(key) === value)),
      findRecordsByFilter(collection, filter) {
        return records.filter(
          (r) =>
            r.collection === collection &&
            filter.split(' && ').every((term) => {
              const [, key, value] = /^([a-z_]+)='([^']*)'$/.exec(term)
              return r.getString(key) === value
            }),
        )
      },
      findFirstRecordByFilter(collection, filter) {
        return required(this.findRecordsByFilter(collection, filter)[0])
      },
      findCollectionByNameOrId: (collection) => collection,
      save(record) {
        if (!records.includes(record)) records.push(record)
      },
    }
  }
  const routes = {}
  let beforeTransaction = () => {}
  vm.runInNewContext(hook, {
    routerAdd: (method, route, handler) => {
      if (method === 'POST') routes[route.split('/').at(-1)] = handler
    },
    Record,
    $apis: { requireAuth: () => {}, bodyLimit: () => {} },
    $secrets: { get: () => '' },
    $http: { send: () => assert.fail('synthetic fixture must not call ActiveCampaign') },
    $security: { sha256: (value) => createHash('sha256').update(value).digest('hex') },
    $app: {
      ...store(rows),
      runInTransaction(callback) {
        beforeTransaction()
        const snapshot = rows.map((r) => new Record(r.collection, { ...r.fields }, r.id))
        callback(store(snapshot))
        rows.splice(0, rows.length, ...snapshot)
      },
    },
  })
  const actor = new Record('users', { perfil_id: 'profile', ativo_comercial: true }, 'actor')
  const base = {
    schema_version: '1',
    source: 'activecampaign',
    action: 'upsert',
    occurred_at: sourceVersion,
    source_version: sourceVersion,
    correlation_id: 't6-ac8-owner-regression',
    test_marker: '[TESTE]',
  }
  const events = [
    {
      ...base,
      event_id: 'test:contact',
      entity_type: 'contact',
      entity_id: '1',
      data: { first_name: 'Synthetic' },
      links: {},
    },
    {
      ...base,
      event_id: 'test:deal',
      entity_type: 'business',
      entity_id: '2',
      data: {
        title: '[TESTE]',
        stage: 'negociacao',
        status: '0',
        modality: 'evento',
        value_cents: 1000,
      },
      links: { contact_id: '1', owner_code: 'vendedor1' },
    },
  ]
  function call(route, body) {
    return routes[route]({
      auth: actor,
      requestInfo: () => ({ body }),
      json: (status, payload) => ({ status, payload }),
    })
  }
  return {
    simulate() {
      const result = call('simular', { mode: 'synthetic', synthetic_events: events })
      assert.equal(result.status, 200, JSON.stringify(result.payload))
      assert.equal(result.payload.counts.create, 2)
      return result.payload
    },
    execute(plan) {
      return call('executar', {
        dry_run_id: plan.dry_run_id,
        fingerprint: plan.fingerprint,
        command_idempotency_key: `command:${plan.dry_run_id}`,
        confirmation: 'RECONCILIAR ACTIVECAMPAIGN',
      })
    },
    remap(userId) {
      rows.find((r) => r.id === owner.id).set('record_id', userId)
    },
    removeMapping() {
      rows.splice(
        rows.findIndex((r) => r.id === owner.id),
        1,
      )
    },
    beforeTransaction(callback) {
      beforeTransaction = callback
    },
    snapshot() {
      return JSON.stringify(rows.filter((r) => r.id !== owner.id))
    },
    assignee() {
      return rows.find((r) => r.collection === 'com_negocios')?.getString('responsavel_id')
    },
  }
}

test('a remap changes the fingerprint for otherwise identical actionable events', () => {
  const f = fixture()
  const original = f.simulate()
  assert.equal(f.simulate().fingerprint, original.fingerprint)
  f.remap('user-b')
  const replacement = f.simulate()
  assert.notEqual(replacement.fingerprint, original.fingerprint)
  const state = f.snapshot()
  const stale = f.execute(original)
  assert.equal(stale.status, 409)
  assert.equal(stale.payload.error, 'FINGERPRINT_OBSOLETO')
  assert.equal(f.snapshot(), state)
  assert.equal(f.execute(replacement).status, 200)
  assert.equal(f.assignee(), 'user-b')
  f.remap('user-c')
  const completedState = f.snapshot()
  const replay = f.execute(replacement)
  assert.equal(replay.status, 200)
  assert.equal(replay.payload.replay, true)
  assert.equal(f.snapshot(), completedState)
})

for (const [change, mutate] of [
  ['remapped', (f) => f.remap('user-b')],
  ['removed', (f) => f.removeMapping()],
]) {
  test(`execution rolls back if the mapping is ${change} after the fingerprint check`, () => {
    const f = fixture()
    const plan = f.simulate()
    const before = f.snapshot()
    f.beforeTransaction(() => mutate(f))
    const result = f.execute(plan)
    assert.equal(result.status, 409)
    assert.equal(result.payload.error, 'FINGERPRINT_OBSOLETO')
    assert.equal(
      f.snapshot(),
      before,
      'no business, contact, command, or cursor changes may persist',
    )
  })
}
