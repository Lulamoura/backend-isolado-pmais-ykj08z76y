// Run with POCKETBASE_BIN=/path/to/pocketbase node scripts/test-admin-ac-business-owners.cjs
// Uses the real baseline schema and synthetic records in a disposable, loopback-only server.
const assert = require('node:assert/strict')
const { spawn, spawnSync } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { once } = require('node:events')
const { setTimeout: sleep } = require('node:timers/promises')

const bin = process.env.POCKETBASE_BIN
assert(bin && fs.existsSync(bin), 'Set POCKETBASE_BIN to the PocketBase 0.36.x binary')
const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-ac-business-owners-'))
const repo = path.resolve(__dirname, '..')
const route = '/backend/v1/admin/activecampaign/business-owners'
const admin = 'user00000000001'
const first = 'user00000000002'
const second = 'user00000000003'
const inactive = 'user00000000004'
const missing = 'user00000000005'
const password = randomBytes(24).toString('hex')
const legacy = 'VENDEDOR 08'
const longLegacy = 'L'.repeat(130)
const unsafeLegacy = 'CRM / antigo'
const paddedLegacy = ' CRM anterior '

async function main() {
  const hooks = path.join(workspace, 'hooks')
  const migrations = path.join(workspace, 'migrations')
  fs.mkdirSync(hooks)
  fs.mkdirSync(migrations)
  const source = path.join(repo, 'pocketbase/hooks/admin_users.js')
  // Let the first assertion demonstrate the missing endpoint on the baseline.
  if (fs.existsSync(source)) fs.copyFileSync(source, path.join(hooks, 'owners.pb.js'))
  // Project the relevant baseline definitions: the full clean-install migration has
  // unrelated forward relation references that stock PocketBase 0.36.3 rejects.
  const baseline = fs.readFileSync(path.join(repo, 'pocketbase/migrations/0001_baseline_pmais_v1.js'), 'utf8')
  const schema = require('node:vm').runInNewContext(`${baseline}\n;({
    collections: BASELINE_COLLECTIONS.filter((c) => ['com_equipes', 'com_perfis', 'com_vinculos_externos'].includes(c.name)),
    userFields: USER_EXTENSION_FIELDS, userRules: USER_RULES,
    roles: STRUCTURAL_SEEDS.com_perfis.filter((p) => ['superadministrador', 'gestor-comercial'].includes(p.slug))
  })`, { migrate() {} })
  assert.equal(schema.collections.length, 3)
  fs.writeFileSync(path.join(migrations, '9999_fixtures.js'), `migrate(function (app) {
    var schema = ${JSON.stringify(schema)}
    schema.collections.forEach(function (definition) { app.save(new Collection(definition)) })
    var users = app.findCollectionByNameOrId('users')
    schema.userFields.forEach(function (field) {
      users.fields.add(field.type === 'relation' ? new RelationField(field) : new BoolField(field))
    })
    Object.assign(users, schema.userRules)
    app.save(users)
    var nativeSuperuser = new Record(app.findCollectionByNameOrId('_superusers'))
    nativeSuperuser.set('email', 'synthetic-superuser@example.test')
    nativeSuperuser.setPassword(${JSON.stringify(password)})
    app.save(nativeSuperuser)
    var profiles = app.findCollectionByNameOrId('com_perfis')
    schema.roles.forEach(function (definition) {
      var profile = new Record(profiles)
      Object.keys(definition).forEach(function (key) { profile.set(key, definition[key]) })
      app.save(profile)
    })
    var admins = app.findFirstRecordByFilter(profiles, 'slug = "superadministrador"')
    var managers = app.findFirstRecordByFilter(profiles, 'slug = "gestor-comercial"')
    var fixtures = ${JSON.stringify([admin, first, second, inactive])}
    fixtures.forEach(function (id, index) {
      var user = new Record(users)
      user.id = id
      user.set('name', ['Admin', 'Primeiro', 'Segundo', 'Inativo'][index])
      user.set('email', id + '@example.test')
      user.setPassword(${JSON.stringify(password)})
      user.set('perfil_id', index === 0 || index === 3 ? admins.id : managers.id)
      user.set('ativo_comercial', index !== 3)
      app.save(user)
    })
    var links = app.findCollectionByNameOrId('com_vinculos_externos')
    var linkFixtures = ${JSON.stringify([
      [legacy, first, 'users', 'business_owner', 'activecampaign'],
      [longLegacy, inactive, 'users', 'business_owner', 'activecampaign'],
      [unsafeLegacy, first, 'users', 'business_owner', 'activecampaign'],
      [paddedLegacy, first, 'users', 'business_owner', 'activecampaign'],
      ['Outro destino', 'record000000001', 'other', 'business_owner', 'activecampaign'],
      ['Vendedor 9', first, 'users', 'business', 'activecampaign'],
      ['Vendedor 9', second, 'users', 'business_owner', 'other'],
    ])}
    linkFixtures.forEach(function (fixture) {
      var row = new Record(links)
      ;['external_id', 'record_id', 'collection_name', 'external_type', 'sistema_origem']
        .forEach(function (field, index) { row.set(field, fixture[index]) })
      app.save(row)
    })
  }, function () {})`)
  fs.writeFileSync(path.join(hooks, 'fixtures.pb.js'), `
    routerAdd('POST', '/fixture/disable-admin', function (e) {
      var actor = $app.findRecordById('users', e.auth.id)
      actor.set('ativo_comercial', false)
      $app.save(actor)
      return e.json(200, {})
    }, $apis.requireAuth('users'))
    routerAdd('GET', '/fixture/links', function (e) {
      return e.json(200, $app.findRecordsByFilter('com_vinculos_externos', '', 'id', 0, 0)
        .map(function (r) { return [r.id, r.getString('external_id'), r.getString('record_id'),
          r.getString('collection_name'), r.getString('external_type'), r.getString('sistema_origem')] }))
    }, $apis.requireAuth('users'))
  `)
  const flags = ['--dev=false', `--dir=${path.join(workspace, 'data')}`, `--hooksDir=${hooks}`, `--migrationsDir=${migrations}`]
  const bootstrap = spawnSync(bin, ['migrate', 'up', ...flags], { encoding: 'utf8', timeout: 30000 })
  assert(bootstrap.status === 0 && !/failed to apply migration/i.test(bootstrap.stdout + bootstrap.stderr),
    `PocketBase migration failed: ${bootstrap.stdout}\n${bootstrap.stderr}`)
  const listener = net.createServer()
  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve))
  const port = listener.address().port
  await new Promise((resolve) => listener.close(resolve))
  const server = spawn(bin, ['serve', ...flags, `--http=127.0.0.1:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] })
  const exit = once(server, 'exit')
  let logs = ''
  for (const stream of [server.stdout, server.stderr]) stream.on('data', (data) => { logs += data })
  const base = `http://127.0.0.1:${port}`
  async function request(url, method, token, body) {
    const result = await fetch(base + url, {
      method,
      headers: { ...(token ? { Authorization: token } : {}), 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    })
    return { status: result.status, body: result.status === 204 ? null : await result.json() }
  }
  async function login(id) {
    const result = await request('/api/collections/users/auth-with-password', 'POST', '', {
      identity: `${id}@example.test`, password,
    })
    assert.equal(result.status, 200)
    return result.body.token
  }
  try {
    for (let attempt = 0; ; attempt++) {
      const ready = await fetch(base + '/api/health', { signal: AbortSignal.timeout(1000) }).catch(() => null)
      if (ready?.ok) break
      assert(attempt < 100 && server.exitCode === null, 'PocketBase did not start')
      await sleep(50)
    }
    const token = await login(admin)
    const get = (auth = token) => request(route, 'GET', auth)
    const post = (code, user_id, expected_user_id, auth = token) =>
      request(route, 'POST', auth, { code, user_id, expected_user_id })
    const error = (status, code) => ({ status, body: { error: code } })
    const saved = (code, user_id) => ({ status: 200, body: { code, user_id } })
    const links = async () => (await request('/fixture/links', 'GET', token)).body

    const direct = '/api/collections/com_vinculos_externos/records'
    const ordinaryToken = await login(first)
    const nativeLogin = await request('/api/collections/_superusers/auth-with-password', 'POST', '', {
      identity: 'synthetic-superuser@example.test', password,
    })
    assert.equal(nativeLogin.status, 200)
    const nativeToken = nativeLogin.body.token
    const initial = await links()
    const legacyRow = initial.find((row) => row[1] === legacy)
    const dealRow = initial.find((row) => row[4] === 'business')
    const otherSourceRow = initial.find((row) => row[5] === 'other')
    const otherDestination = initial.find((row) => row[3] === 'other')
    const newOwner = {
      sistema_origem: 'activecampaign', external_type: 'business_owner', external_id: 'CRM direto',
      collection_name: 'users', record_id: first,
    }
    for (const [method, row, auth, body] of [
      ['POST', null, token, newOwner],
      ['POST', null, nativeToken, { ...newOwner, collection_name: 'other' }],
      ['PATCH', legacyRow, ordinaryToken, { record_id: second }],
      ['PATCH', legacyRow, token, { external_type: 'business' }],
      ['PATCH', dealRow, token, { external_type: 'business_owner' }],
      ['PATCH', otherSourceRow, token, { sistema_origem: 'activecampaign' }],
      ['DELETE', otherDestination, nativeToken],
    ]) {
      const result = await request(row ? `${direct}/${row[0]}` : direct, method, auth, body)
      assert.equal(result.status, 403, `generic ${method} of an AC owner tuple must be forbidden`)
    }
    assert.deepEqual(await links(), initial, 'denied collection writes must leave tuples unchanged')
    const rawList = await request(direct, 'GET', token)
    assert.equal(rawList.status, 200)
    assert(rawList.body.items.some((row) => row.id === legacyRow[0]))
    assert.equal((await request(`${direct}/${legacyRow[0]}`, 'GET', token)).body.record_id, first)
    for (const other of [{ external_type: 'contact' }, { sistema_origem: 'other' }]) {
      const created = await request(direct, 'POST', token, { ...newOwner, ...other })
      assert.equal(created.status, 200)
      const url = `${direct}/${created.body.id}`
      assert.equal((await request(url, 'PATCH', ordinaryToken, { record_id: second })).status, 200)
      assert.equal((await request(url, 'GET', token)).body.record_id, second)
      assert.equal((await request(url, 'DELETE', nativeToken)).status, 204)
    }
    assert.deepEqual(await links(), initial, 'unrelated CRUD must not change existing tuples')

    const listed = await get()
    assert.equal(listed.status, 200, 'GET business-owners must be registered and authorized')
    assert.deepEqual(Object.keys(listed.body).sort(), ['mappings', 'users'])
    assert.deepEqual(listed.body.mappings.sort((a, b) => a.code.localeCompare(b.code)), [
      { code: longLegacy, user_id: inactive, editable: false },
      ...[unsafeLegacy, legacy, paddedLegacy].map((code) => ({ code, user_id: first, editable: false })),
    ].sort((a, b) => a.code.localeCompare(b.code)))
    assert.deepEqual(listed.body.users.sort((a, b) => a.id.localeCompare(b.id)), [
      { id: admin, name: 'Admin', active: true }, { id: first, name: 'Primeiro', active: true },
      { id: second, name: 'Segundo', active: true }, { id: inactive, name: 'Inativo', active: false },
    ])
    const before = await links()
    for (const auth of ['', ordinaryToken, await login(inactive)]) {
      assert.equal((await get(auth)).status, auth ? 403 : 401)
      assert.equal((await post('Negado', first, '', auth)).status, auth ? 403 : 401)
    }
    for (const bad of [null, 123, '', '  ', 'D’Ávila', 'A/B', 'A_B', 'A\\B', 'A\nB', 'A\tB', 'A\u00a0B', 'A😀', 'A'.repeat(121)]) {
      assert.deepEqual(await post(bad, first, ''), error(400, 'RESPONSAVEL_INVALIDO'))
    }
    for (const id of [inactive, missing, '', [first]]) {
      assert.deepEqual(await post('CRM válido', id, ''), error(400, 'USUARIO_INVALIDO'))
    }
    for (const expected of [undefined, null, []]) {
      assert.deepEqual(await post('CRM válido', first, expected), error(400, 'USUARIO_INVALIDO'))
    }
    for (const [code, owner] of [[legacy, first], [longLegacy, inactive], [unsafeLegacy, first], [paddedLegacy, first]]) {
      assert.deepEqual(await post(code, second, owner), error(409, 'VINCULO_LEGADO'))
    }
    assert.deepEqual(await post('Vendedor 08', second, ''), error(409, 'VINCULO_JA_EXISTE'))
    assert.deepEqual(await post('CRM anterior', second, ''), error(409, 'VINCULO_JA_EXISTE'))
    assert.deepEqual(await post('Outro destino', first, ''), error(409, 'VINCULO_JA_EXISTE'))
    assert.deepEqual(await post('Outro destino', first, 'record000000001'), error(409, 'VINCULO_DESATUALIZADO'))
    assert.deepEqual(await post('CRM inexistente', second, first), error(409, 'VINCULO_DESATUALIZADO'))
    assert.deepEqual(await links(), before, 'rejected mutations must leave all tuples unchanged')

    assert.deepEqual(await post('  vEnDeDoR09  ', first, ''), saved('Vendedor 09', first))
    assert.deepEqual((await get()).body.mappings.find((row) => row.code === 'Vendedor 09'), saved('Vendedor 09', first).body)
    assert.deepEqual(await post('  ÁREA A\u0301frica. ١-2  ', first, ''), saved('ÁREA A\u0301frica. ١-2', first))
    assert.deepEqual(await post('vendedor 09', second, ''), error(409, 'VINCULO_JA_EXISTE'))
    assert.deepEqual(await post('Vendedor 09', second, first), saved('Vendedor 09', second))
    assert.deepEqual(await post('Vendedor 09', first, first), error(409, 'VINCULO_DESATUALIZADO'))
    const afterEdits = await links()
    for (const untouched of before) {
      assert.deepEqual(afterEdits.find((row) => row[0] === untouched[0]), untouched)
    }

    for (let i = 1; i <= 8; i++) {
      const code = `CRM concorrente ${i}`
      const creates = await Promise.all([post(code, first, ''), post(code, second, '')])
      assert.deepEqual(creates.map((r) => r.status).sort(), [200, 409])
      assert.deepEqual(creates.find((r) => r.status === 409), error(409, 'VINCULO_JA_EXISTE'))
      const winner = creates.find((r) => r.status === 200).body.user_id
      const other = winner === first ? second : first
      const edits = await Promise.all([post(code, other, winner), post(code, admin, winner)])
      assert.deepEqual(edits.map((r) => r.status).sort(), [200, 409])
      assert.deepEqual(edits.find((r) => r.status === 409), error(409, 'VINCULO_DESATUALIZADO'))
      const persisted = (await links()).filter((row) => row[1] === code)
      assert.equal(persisted.length, 1)
      assert.deepEqual(persisted[0].slice(2), [edits.find((r) => r.status === 200).body.user_id, 'users', 'business_owner', 'activecampaign'])
    }
    assert.equal((await request('/fixture/disable-admin', 'POST', token)).status, 200)
    assert.equal((await get()).status, 403)
    assert.equal((await post('Token antigo', first, '')).status, 403)
    assert(!(await links()).some((row) => row[1] === 'Token antigo'))
    console.log('ActiveCampaign business-owner API: direct-write denials, unrelated CRUD, read-only legacy rows, and concurrent CAS passed')
  } catch (err) {
    if (logs) console.error(logs.replaceAll(password, '[fixture password]'))
    throw err
  } finally {
    if (server.exitCode === null) server.kill('SIGTERM')
    await exit
  }
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
}).finally(() => fs.rmSync(workspace, { recursive: true, force: true }))
