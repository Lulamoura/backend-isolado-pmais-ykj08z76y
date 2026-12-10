routerAdd(
  'POST',
  '/backend/v1/admin/users',
  function (e) {
    function profileSlug(user) {
      try {
        return $app.findRecordById('com_perfis', user.getString('perfil_id')).getString('slug')
      } catch (_) {
        return ''
      }
    }
    function response(record) {
      return {
        id: record.id,
        name: record.getString('name'),
        email: record.getString('email'),
        telefone: record.getString('telefone'),
        perfil_id: record.getString('perfil_id'),
        equipe_id: record.getString('equipe_id'),
        ativo_comercial: record.getBool('ativo_comercial'),
        verified: record.getBool('verified'),
        updated: record.getString('updated'),
      }
    }

    if (!e.auth) return e.unauthorizedError('Autenticacao necessaria')
    if (!e.auth.getBool('ativo_comercial')) return e.forbiddenError('Usuario comercial inativo')
    if (profileSlug(e.auth) !== 'superadministrador')
      return e.forbiddenError('SuperAdmin necessario')

    var body
    try {
      body = JSON.parse(toString(e.request.body))
    } catch (_) {
      return e.json(400, { error: 'JSON_INVALIDO' })
    }
    var name = String((body && body.name) || '').trim()
    var email = String((body && body.email) || '')
      .trim()
      .toLowerCase()
    var password = String((body && body.password) || '')
    var telefone = String((body && body.telefone) || '').trim()
    var perfilId = String((body && body.perfil_id) || '')
    var equipeId = String((body && body.equipe_id) || '')
    if (name.length < 2 || name.length > 150) return e.json(400, { error: 'NOME_INVALIDO' })
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return e.json(400, { error: 'EMAIL_INVALIDO' })
    if (password.length < 8) return e.json(400, { error: 'SENHA_INVALIDA' })
    if (telefone.length > 40) return e.json(400, { error: 'TELEFONE_INVALIDO' })
    if (!perfilId) return e.json(400, { error: 'PERFIL_OBRIGATORIO' })
    if (!equipeId) return e.json(400, { error: 'EQUIPE_OBRIGATORIA' })
    try {
      if (!$app.findRecordById('com_perfis', perfilId).getBool('ativo'))
        return e.json(400, { error: 'PERFIL_INATIVO' })
    } catch (_) {
      return e.json(400, { error: 'PERFIL_INVALIDO' })
    }
    try {
      if (!$app.findRecordById('com_equipes', equipeId).getBool('ativo'))
        return e.json(400, { error: 'EQUIPE_INATIVA' })
    } catch (_) {
      return e.json(400, { error: 'EQUIPE_INVALIDA' })
    }
    try {
      if ($app.findAuthRecordByEmail('users', email))
        return e.json(409, { error: 'EMAIL_JA_CADASTRADO' })
    } catch (_) {}

    try {
      var created
      $app.runInTransaction(function (tx) {
        var record = new Record(tx.findCollectionByNameOrId('users'))
        record.set('name', name)
        record.set('email', email)
        record.set('telefone', telefone)
        record.setPassword(password)
        record.set('verified', true)
        record.set('perfil_id', perfilId)
        record.set('equipe_id', equipeId)
        record.set('ativo_comercial', body.ativo_comercial !== false)
        tx.save(record)
        created = response(record)
      })
      return e.json(201, created)
    } catch (err) {
      $app.logger().error('admin user create failed', 'error', String(err))
      return e.json(400, { error: 'USUARIO_NAO_CRIADO' })
    }
  },
  $apis.requireAuth('users'),
)

routerAdd(
  'PATCH',
  '/backend/v1/admin/users/{id}',
  function (e) {
    function profileSlug(user) {
      try {
        return $app.findRecordById('com_perfis', user.getString('perfil_id')).getString('slug')
      } catch (_) {
        return ''
      }
    }
    function response(record) {
      return {
        id: record.id,
        name: record.getString('name'),
        email: record.getString('email'),
        telefone: record.getString('telefone'),
        perfil_id: record.getString('perfil_id'),
        equipe_id: record.getString('equipe_id'),
        ativo_comercial: record.getBool('ativo_comercial'),
        verified: record.getBool('verified'),
        updated: record.getString('updated'),
      }
    }

    if (!e.auth) return e.unauthorizedError('Autenticacao necessaria')
    if (!e.auth.getBool('ativo_comercial')) return e.forbiddenError('Usuario comercial inativo')
    if (profileSlug(e.auth) !== 'superadministrador')
      return e.forbiddenError('SuperAdmin necessario')

    var body
    try {
      body = JSON.parse(toString(e.request.body))
    } catch (_) {
      return e.json(400, { error: 'JSON_INVALIDO' })
    }
    var name = String((body && body.name) || '').trim()
    var email = String((body && body.email) || '')
      .trim()
      .toLowerCase()
    var perfilId = String((body && body.perfil_id) || '')
    var telefone = String((body && body.telefone) || '').trim()
    var equipeId = String((body && body.equipe_id) || '')
    if (name.length < 2 || name.length > 150) return e.json(400, { error: 'NOME_INVALIDO' })
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return e.json(400, { error: 'EMAIL_INVALIDO' })
    if (!perfilId) return e.json(400, { error: 'PERFIL_OBRIGATORIO' })
    if (telefone.length > 40) return e.json(400, { error: 'TELEFONE_INVALIDO' })
    if (!equipeId) return e.json(400, { error: 'EQUIPE_OBRIGATORIA' })
    try {
      if (!$app.findRecordById('com_perfis', perfilId).getBool('ativo'))
        return e.json(400, { error: 'PERFIL_INATIVO' })
    } catch (_) {
      return e.json(400, { error: 'PERFIL_INVALIDO' })
    }
    try {
      if (!$app.findRecordById('com_equipes', equipeId).getBool('ativo'))
        return e.json(400, { error: 'EQUIPE_INATIVA' })
    } catch (_) {
      return e.json(400, { error: 'EQUIPE_INVALIDA' })
    }

    try {
      var updated
      $app.runInTransaction(function (tx) {
        var record = tx.findRecordById('users', String(e.request.pathValue('id') || ''))
        record.set('name', name)
        record.set('email', email)
        record.set('telefone', telefone)
        record.set('perfil_id', perfilId)
        record.set('equipe_id', equipeId)
        record.set('ativo_comercial', body.ativo_comercial !== false)
        tx.save(record)
        updated = response(record)
      })
      return e.json(200, updated)
    } catch (err) {
      $app.logger().error('admin user update failed', 'error', String(err))
      return e.json(400, { error: 'USUARIO_NAO_ATUALIZADO' })
    }
  },
  $apis.requireAuth('users'),
)

// Keep generic record requests out of the dedicated admin write path. Internal
// saves and the collection's existing read permissions are not affected.
;[onRecordCreateRequest, onRecordDeleteRequest].forEach(function (register) {
  register(function (e) {
    if (e.record.getString('sistema_origem') === 'activecampaign' && e.record.getString('external_type') === 'business_owner') {
      throw new ForbiddenError('Use a administração de responsáveis do ActiveCampaign.')
    }
    return e.next()
  }, 'com_vinculos_externos')
})

onRecordUpdateRequest(function (e) {
  function isOwnerMapping(record) {
    return record.getString('sistema_origem') === 'activecampaign' && record.getString('external_type') === 'business_owner'
  }
  if (isOwnerMapping(e.record) || isOwnerMapping(e.record.original())) {
    throw new ForbiddenError('Use a administração de responsáveis do ActiveCampaign.')
  }
  return e.next()
}, 'com_vinculos_externos')

;['GET', 'POST'].forEach(function (method) {
  routerAdd(
    method,
    '/backend/v1/admin/activecampaign/business-owners',
    function (e) {
      var links = 'com_vinculos_externos'
      var tuple = 'sistema_origem = "activecampaign" && external_type = "business_owner"'

      function isAdmin(app) {
        var actor = app.findRecordsByFilter(
          'users', 'id = {:id} && ativo_comercial = true', '', 1, 0, { id: e.auth.id },
        )[0]
        if (!actor) return false
        return app.findRecordsByFilter(
          'com_perfis', 'id = {:id} && slug = "superadministrador" && ativo = true', '', 1, 0,
          { id: actor.getString('perfil_id') },
        ).length === 1
      }

      function canonicalCode(code) {
        // Match the Vendedor N normalization in AC webhook and reconciliation.
        var text = code.trim()
        var vendedor = text.toLowerCase().replace(/\s+/g, ' ').match(/^vendedor\s*(\d+)$/)
        return vendedor ? 'Vendedor ' + vendedor[1] : text
      }

      // Consumers match the normalized code exactly and bound it to 120 chars.
      // Use PocketBase's Go validator for Unicode categories in the JSVM.
      var safeCode = new TextField({ max: 200, pattern: '^[\\p{L}\\p{M}\\p{Nd} .-]+$' })
      function isSafeCode(code) {
        if (!code || code.length > 120) return false
        try {
          safeCode.validatePlainValue(code)
          return true
        } catch (_) {
          return false
        }
      }

      function isUsableCode(code) {
        return isSafeCode(code) && canonicalCode(code) === code
      }

      if (!e.auth) return e.unauthorizedError('Autenticacao necessaria')
      if (e.request.method === 'GET') {
        if (!isAdmin(e.app)) return e.forbiddenError('SuperAdmin ativo necessario')
        var records = e.app.findRecordsByFilter(links, tuple + ' && collection_name = "users"', 'external_id', 0, 0)
        var users = e.app.findRecordsByFilter('users', '', 'name,id', 0, 0)
        return e.json(200, {
          mappings: records.map(function (row) {
            var code = row.getString('external_id')
            var mapping = { code: code, user_id: row.getString('record_id') }
            if (!isUsableCode(code)) mapping.editable = false
            return mapping
          }),
          users: users.map(function (row) {
            return { id: row.id, name: row.getString('name'), active: row.getBool('ativo_comercial') }
          }),
        })
      }

      var status = 200
      var result
      function reject(code, error) {
        status = code
        result = { error: error }
      }

      // PocketBase serializes these transactions on its main writer connection.
      // Fresh role, target and expected owner checks share the same transaction as
      // the save. The baseline unique index also enforces exact tuple uniqueness.
      e.app.runInTransaction(function (tx) {
        if (!isAdmin(tx)) {
          status = 403
          return
        }
        var body
        try {
          body = JSON.parse(toString(e.request.body))
        } catch (_) {
          return reject(400, 'RESPONSAVEL_INVALIDO')
        }
        var raw = body && body.code
        var trimmed = typeof raw === 'string' ? raw.trim() : ''
        if (!trimmed) return reject(400, 'RESPONSAVEL_INVALIDO')
        var target = body.user_id
        var expected = body.expected_user_id
        if (typeof target !== 'string' || !target || typeof expected !== 'string') {
          return reject(400, 'USUARIO_INVALIDO')
        }
        var code = canonicalCode(trimmed)
        var create = expected === ''
        var row
        if (create) {
          // Normalization must not hide invalid characters or exceed the bound.
          if (!isSafeCode(trimmed) || code.length > 120) return reject(400, 'RESPONSAVEL_INVALIDO')
        } else {
          // Only the exact stored code identifies the row being reassigned.
          row = tx.findRecordsByFilter(links, tuple + ' && external_id = {:code}', '', 1, 0, { code: raw })[0]
          if (!row || row.getString('collection_name') !== 'users') return reject(409, 'VINCULO_DESATUALIZADO')
          if (!isUsableCode(row.getString('external_id'))) return reject(409, 'VINCULO_LEGADO')
          if (row.getString('record_id') !== expected) return reject(409, 'VINCULO_DESATUALIZADO')
        }
        var user = tx.findRecordsByFilter(
          'users', 'id = {:id} && ativo_comercial = true', '', 1, 0, { id: target },
        )[0]
        if (!user) return reject(400, 'USUARIO_INVALIDO')

        if (create) {
          // Include all destinations: collection_name is not part of the unique
          // tuple. Compare canonical forms to avoid adding aliases of legacy rows.
          var existing = tx.findRecordsByFilter(links, tuple, '', 0, 0)
          if (existing.some(function (item) { return canonicalCode(item.getString('external_id')) === code })) {
            return reject(409, 'VINCULO_JA_EXISTE')
          }
          row = new Record(tx.findCollectionByNameOrId(links))
          row.set('sistema_origem', 'activecampaign')
          row.set('external_type', 'business_owner')
          row.set('external_id', code)
          row.set('collection_name', 'users')
        }
        if (row.getString('record_id') !== user.id) {
          row.set('record_id', user.id)
          tx.save(row)
        }
        result = { code: row.getString('external_id'), user_id: user.id }
      })
      if (status === 403) return e.forbiddenError('SuperAdmin ativo necessario')
      return e.json(status, result)
    },
    $apis.requireAuth('users'),
  )
})
