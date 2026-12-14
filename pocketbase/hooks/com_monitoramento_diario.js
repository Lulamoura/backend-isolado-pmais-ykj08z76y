// Relatorio agregado somente leitura para o acompanhamento comercial diario.
// A rota nao altera dados e e restrita ao perfil tecnico de integracao e ao SuperAdmin.
routerAdd(
  'GET',
  '/backend/v1/monitoramento-comercial/diario',
  function (e) {
    if (!e.auth) return e.unauthorizedError('Autenticacao necessaria')
    if (!e.auth.getBool('ativo_comercial')) return e.forbiddenError('Usuario comercial inativo')

    var slug = ''
    try {
      slug = $app.findRecordById('com_perfis', e.auth.getString('perfil_id')).getString('slug')
    } catch (_) {}
    if (slug !== 'integracao' && slug !== 'superadministrador')
      return e.forbiddenError('Acesso restrito ao monitoramento comercial')

    function safeRecords(collection, filter, sort, limit) {
      try {
        return $app.findRecordsByFilter(collection, filter || '', sort || 'id', limit || 5000, 0)
      } catch (_) {
        return []
      }
    }
    function indexById(records) {
      var out = {}
      for (var i = 0; i < records.length; i++) out[records[i].id] = records[i]
      return out
    }
    function iso(record, field) {
      var value = record.getString(field)
      return value || null
    }

    var users = safeRecords('users', '', 'name,id', 500)
    var companies = safeRecords('com_empresas', '', 'nome,id', 5000)
    var userById = indexById(users)
    var companyById = indexById(companies)
    var notes = safeRecords('com_notas_negocio', '', 'criada_em,id', 10000)
    var activities = safeRecords('com_atividades', '', 'planejada_para,id', 10000)
    var recoveries = safeRecords('com_recuperacao_agendas', '', 'data_alvo,id', 5000)
    var links = safeRecords(
      'com_vinculos_externos',
      "sistema_origem='activecampaign' && external_type='business' && collection_name='com_negocios'",
      'record_id,id',
      10000,
    )

    var notesByDeal = {},
      activitiesByDeal = {},
      recoveriesByDeal = {},
      externalByDeal = {}
    var i
    for (i = 0; i < notes.length; i++) {
      var noteDeal = notes[i].getString('negocio_id')
      if (!notesByDeal[noteDeal]) notesByDeal[noteDeal] = []
      notesByDeal[noteDeal].push({
        id: notes[i].id,
        texto: notes[i].getString('texto'),
        autor_nome: notes[i].getString('autor_nome') || null,
        criada_em: iso(notes[i], 'criada_em'),
        alterada_em: iso(notes[i], 'alterada_em'),
      })
    }
    for (i = 0; i < activities.length; i++) {
      var activityDeal = activities[i].getString('negocio_id')
      if (!activitiesByDeal[activityDeal]) activitiesByDeal[activityDeal] = []
      activitiesByDeal[activityDeal].push({
        id: activities[i].id,
        tipo: activities[i].getString('tipo'),
        descricao: activities[i].getString('descricao') || null,
        canal: activities[i].getString('canal') || null,
        estado: activities[i].getString('estado'),
        planejada_para: iso(activities[i], 'planejada_para'),
        realizada_em: iso(activities[i], 'realizada_em'),
        resultado: activities[i].getString('resultado') || null,
      })
    }
    for (i = 0; i < recoveries.length; i++) {
      var recoveryDeal = recoveries[i].getString('negocio_perdido_id')
      if (!recoveriesByDeal[recoveryDeal]) recoveriesByDeal[recoveryDeal] = []
      recoveriesByDeal[recoveryDeal].push({
        id: recoveries[i].id,
        data_alvo: iso(recoveries[i], 'data_alvo'),
        antecedencia_dias: recoveries[i].getInt('antecedencia_dias'),
        contexto: recoveries[i].getString('contexto') || null,
        estado: recoveries[i].getString('estado'),
      })
    }
    for (i = 0; i < links.length; i++)
      externalByDeal[links[i].getString('record_id')] = links[i].getString('external_id') || null

    var deals = safeRecords('com_negocios', 'inativo=false', '-valor,titulo,id', 10000)
    var output = []
    for (i = 0; i < deals.length; i++) {
      var d = deals[i]
      var owner = userById[d.getString('responsavel_id')]
      var company = companyById[d.getString('empresa_id')]
      output.push({
        id: d.id,
        activecampaign_id: externalByDeal[d.id] || null,
        titulo: d.getString('titulo'),
        empresa: company ? { id: company.id, nome: company.getString('nome') } : null,
        responsavel: owner
          ? { id: owner.id, nome: owner.getString('name'), email: owner.getString('email') }
          : null,
        valor: d.getFloat('valor'),
        modalidade: d.getString('modalidade') || null,
        etapa: d.getString('etapa') || null,
        fase_crm: d.getString('fase_crm') || null,
        resultado: d.getString('resultado') || null,
        status: d.getString('status') || null,
        proxima_acao_em: iso(d, 'proxima_acao_em'),
        etapa_entrou_em: iso(d, 'etapa_entrou_em'),
        crm_created_at: iso(d, 'crm_created_at'),
        crm_updated_at: iso(d, 'crm_updated_at'),
        notas: notesByDeal[d.id] || [],
        atividades: activitiesByDeal[d.id] || [],
        recuperacoes: recoveriesByDeal[d.id] || [],
      })
    }

    return e.json(200, {
      schema_version: 1,
      generated_at: new Date().toISOString(),
      read_only: true,
      total: output.length,
      negocios: output,
    })
  },
  $apis.requireAuth('users'),
)

// Leitura técnica temporária da Curadoria. Não aceita sessão humana nem lê o CRM.
routerAdd('GET', '/backend/v1/nexo/curadoria/qualificacao-preview/{id}', function (e) {
  e.response.header().set('Cache-Control', 'no-store')
  function erro(status, code) { return e.json(status, { error: code }) }
  function asIso(value) {
    if (!/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) return null
    var input = value.replace(' ', 'T')
    var time = Date.parse(input)
    if (!Number.isFinite(time)) return null
    var iso = new Date(time).toISOString()
    return iso.slice(0, 19) === input.slice(0, 19) ? iso : null
  }
  var id = e.request.pathValue('id')
  if (!/^[a-z0-9]{15}$/.test(id) || e.request.url.rawQuery || e.request.header.get('Authorization'))
    return erro(400, 'QUALIFICACAO_REQUISICAO_INVALIDA')
  var time = e.request.header.get('X-Nexo-Qualificacao-Time')
  var sig = e.request.header.get('X-Nexo-Qualificacao-Signature')
  var now = Date.now()
  if (!/^\d{13}$/.test(time) || Math.abs(now - Number(time)) > 60000 || !/^[a-f0-9]{64}$/.test(sig))
    return erro(401, 'QUALIFICACAO_ASSINATURA_EXIGIDA')
  var secret, scope, expiry
  try {
    secret = String($secrets.get('NEXO_QUALIFICACAO_PREVIEW_HMAC') || '')
    scope = String($secrets.get('NEXO_QUALIFICACAO_PREVIEW_IDS') || '')
    expiry = String($secrets.get('NEXO_QUALIFICACAO_PREVIEW_ATE_MS') || '')
  } catch (_) { return erro(503, 'QUALIFICACAO_PREVIEW_INDISPONIVEL') }
  if (!/^[a-f0-9]{64}$/.test(secret) || !/^[a-z0-9]{15}$/.test(scope) ||
      !/^\d{13}$/.test(expiry) || Number(expiry) <= now || Number(expiry) - now > 86400000)
    return erro(503, 'QUALIFICACAO_PREVIEW_INDISPONIVEL')
  var signed = 'nexo-qualificacao-preview-v1\nGET\n/backend/v1/nexo/curadoria/qualificacao-preview/' + id + '\n' + time
  if (!$security.equal(sig, $security.hs256(signed, secret)))
    return erro(401, 'QUALIFICACAO_ASSINATURA_EXIGIDA')
  if (scope !== id) return erro(403, 'QUALIFICACAO_FORA_DO_RECORTE')
  try {
    var deal = $app.findRecordById('com_negocios', id)
    if (deal.getBool('inativo') || deal.getString('resultado') || deal.getString('status') !== '' ||
        ['producao_proposta', 'negociacao'].indexOf(deal.getString('etapa')) < 0)
      return erro(403, 'QUALIFICACAO_FORA_DO_RECORTE')
    var links = $app.findRecordsByFilter('com_vinculos_externos',
      "record_id = {:id} && sistema_origem = 'activecampaign' && external_type = 'business' && collection_name = 'com_negocios'",
      'id', 2, 0, { id: id })
    var externalDealId = links.length === 1 ? links[0].getString('external_id') : ''
    if (!/^[1-9][0-9]{0,9}$/.test(externalDealId) || Number(externalDealId) > 2147483647)
      return erro(422, 'QUALIFICACAO_EVIDENCIA_INCONCLUSIVA')
    var proposals = $app.findRecordsByFilter('com_propostas', 'negocio_id = {:id}', 'id', 2, 0, { id: id })
    if (proposals.length !== 1) return erro(422, 'QUALIFICACAO_EVIDENCIA_INCONCLUSIVA')
    var sends = $app.findRecordsByFilter('com_proposta_envios', "proposta_id = {:id} && estado = 'enviado'", 'enviado_em,id', 1, 0, { id: proposals[0].id })
    var first = sends.length === 1 && asIso(sends[0].getString('enviado_em'))
    if (!first || Date.parse(first) > now) return erro(422, 'QUALIFICACAO_EVIDENCIA_INCONCLUSIVA')
    var notes = $app.findRecordsByFilter('com_notas_negocio', "negocio_id = {:id} && origem = 'activecampaign'", 'id', 101, 0, { id: id })
    if (notes.length > 100) return erro(422, 'QUALIFICACAO_EVIDENCIA_INCONCLUSIVA')
    var output = [], seen = {}
    for (var i = 0; i < notes.length; i++) {
      var ext = notes[i].getString('external_id'), c = asIso(notes[i].getString('criada_em')), r = asIso(notes[i].getString('alterada_em'))
      if (!/^[0-9]{1,16}$/.test(ext) || !c || !r || r < c || Date.parse(r) > now || seen[ext])
        return erro(422, 'QUALIFICACAO_EVIDENCIA_INCONCLUSIVA')
      seen[ext] = true
      output.push({ external_note_id: ext, created_at: c, revision_at: r })
    }
    return e.json(200, { contract: 'nexo_qualificacao_preview_v1', read_only: true,
      source_deal_id: externalDealId, first_send_at: first, mirror_notes: output, source_revision_verified: false })
  } catch (_) { return erro(422, 'QUALIFICACAO_EVIDENCIA_INCONCLUSIVA') }
})
