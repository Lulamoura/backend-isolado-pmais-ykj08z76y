// Central operacional do Nexo — análise agregada por frente, escopo e responsável.
// Endpoint: POST /backend/v1/nexo/central/analise

routerAdd(
  'POST',
  '/backend/v1/nexo/central/analise',
  (e) => {
    var ator = e.auth
    if (!ator || !ator.getBool('ativo_comercial'))
      return e.forbiddenError('Usuario comercial necessario')

    function esc(value) {
      return String(value || '')
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
    }

    function limparTexto(value, max) {
      var text = String(value || '')
        .replace(/<br\s*\/?\s*>/gi, '\n')
        .replace(/<\/p>/gi, '\n\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n[ \t]+/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
      if (max && text.length > max) text = text.slice(0, max - 1).trim() + '…'
      return text
    }

    function limparIdentificadoresTecnicos(value, max) {
      return limparTexto(value, max)
        .replace(/\bPROP-[A-Z0-9_-]+\b/gi, '')
        .replace(/\b(?=[a-z0-9]{15}\b)(?=[a-z0-9]*\d)[a-z0-9]{15}\b/g, '')
        .replace(/[ \t]{2,}/g, ' ')
        .trim()
    }

    function envValue(nome) {
      try {
        if (typeof $os !== 'undefined' && $os.getenv) return $os.getenv(nome) || ''
      } catch (_) {}
      return ''
    }

    function pmaisAgentGatewayAjudaUrl(base) {
      var url = String(base || '').replace(/\/+$/, '')
      if (!url) return ''
      return url + '/v1/comercial/nexo/ajuda-negocio'
    }

    function perfilSlug(userRec) {
      try {
        return $app.findRecordById('com_perfis', userRec.getString('perfil_id')).getString('slug')
      } catch (_) {
        return ''
      }
    }

    function nomeUsuario(id) {
      if (!id) return ''
      try {
        var u = $app.findRecordById('users', id)
        return u.getString('name') || u.getString('email') || id
      } catch (_) {
        return id
      }
    }

    function nomeRelacionado(collection, id, fields) {
      if (!id) return ''
      try {
        var rec = $app.findRecordById(collection, id)
        for (var i = 0; i < fields.length; i++) {
          var value = rec.getString(fields[i])
          if (value) return value
        }
      } catch (_) {}
      return ''
    }

    function podeVisaoGeral(slug) {
      return (
        slug === 'superadministrador' ||
        slug === 'leitura-executiva' ||
        slug === 'gestor' ||
        slug === 'gestor-comercial'
      )
    }

    function hojeRecife() {
      return new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10)
    }

    function dataCivil(value) {
      return value ? String(value).slice(0, 10) : ''
    }

    function valorNegocioCentavosConsulta(rec) {
      var valor = Number(rec.get('valor') || 0)
      if (!isFinite(valor) || valor <= 0) valor = Number(rec.get('valor_centavos') || 0)
      if (!isFinite(valor) || valor < 0) return 0
      return Math.round(valor)
    }

    function formatarDataBR(value) {
      var d = dataCivil(value)
      if (!d || d.length !== 10) return ''
      return d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4)
    }

    function proximaFmt(n) {
      return formatarDataBR(n.proxima_acao_em) || 'sem data definida'
    }

    function diasPara(n) {
      if (n.dias_ate_proxima_acao === null || n.dias_ate_proxima_acao === undefined) return null
      return -n.dias_ate_proxima_acao
    }

    function nomeHumanoModelo(modelo) {
      var m = String(modelo || '').trim()
      if (!m) return 'modelo não informado'
      if (m === 'gpt-5.5') return 'Gpt 5.5 Codex'
      if (m === 'gpt-6-astra') return 'Gpt 6 Astra Codex'
      return m.replace(/^gpt-/, 'Gpt ').replace(/-/g, ' ')
    }

    function diasDesde(value) {
      var d = dataCivil(value)
      if (!d) return null
      var a = new Date(d + 'T00:00:00Z').getTime()
      var b = new Date(hojeRecife() + 'T00:00:00Z').getTime()
      return Math.floor((b - a) / 86400000)
    }

    function frenteInstrucao(frente) {
      var mapa = {
        'recomendacoes-dia':
          'Analise os negócios abertos e gere recomendações do dia, priorizando ação concreta, risco e oportunidade de avanço.',
        'risco-esfriamento':
          'Identifique negócios com risco de esfriamento por silêncio, próxima ação distante, falta de decisor, falta de prazo ou histórico fraco.',
        'propostas-sem-retorno':
          'Analise propostas enviadas ou publicadas sem retorno objetivo, diferenciando sem abertura, aberta sem resposta e follow-up insuficiente.',
        'notas-incompletas':
          'Encontre negócios com notas ruins ou incompletas: sem decisor, sem prazo, sem objeção, sem pendência clara ou sem próximo passo verificável.',
        'followups-atrasados':
          'Identifique follow-ups vencidos, ausentes ou mal definidos e sugira correção objetiva para cada prioridade.',
        'aprendizados-comerciais':
          'Extraia aprendizados comerciais dos padrões dos negócios: objeções recorrentes, serviços demandados, motivos prováveis de perda e boas práticas para playbook.',
      }
      return mapa[frente] || mapa['recomendacoes-dia']
    }

    function acaoParaGateway(frente) {
      if (frente === 'notas-incompletas') return 'melhorar_notas'
      if (frente === 'risco-esfriamento') return 'avaliar_risco_perda'
      if (frente === 'propostas-sem-retorno') return 'proximo_follow_up'
      if (frente === 'followups-atrasados') return 'proximo_follow_up'
      if (frente === 'aprendizados-comerciais') return 'avaliar_risco_perda'
      return 'proximo_follow_up'
    }

    function externalIdNegocio(negocio) {
      try {
        var rows = $app.findRecordsByFilter(
          'com_vinculos_externos',
          "collection_name = 'com_negocios' && record_id = '" +
            esc(negocio.id) +
            "' && sistema_origem = 'activecampaign' && external_type = 'business'",
          '-created',
          1,
          0,
        )
        if (rows.length) return rows[0].getString('external_id')
      } catch (_) {}
      try {
        return negocio.getString('external_id') || null
      } catch (_) {}
      return null
    }

    function propostaResumo(negocioId) {
      try {
        var proposta = $app.findFirstRecordByData('com_propostas', 'negocio_id', negocioId)
        var resumo = {
          id: proposta.id,
          identificador: proposta.getString('identificador') || null,
          status: proposta.getString('status') || null,
          publicacao_estado: null,
          ultimo_envio_email_em: null,
          aberta: false,
        }
        try {
          var pub = $app.findFirstRecordByFilter(
            'com_proposta_publicacoes',
            "proposta_id='" + esc(proposta.id) + "' && estado='ativa'",
          )
          resumo.publicacao_estado = pub.getString('estado')
          var acessos = $app.findRecordsByFilter(
            'com_proposta_eventos_publicos',
            "publicacao_id='" + esc(pub.id) + "' && tipo='pagina_acessada'",
            '-ocorrido_em',
            1,
            0,
          )
          resumo.aberta = acessos.length > 0
        } catch (_) {}
        try {
          var envios = $app.findRecordsByFilter(
            'com_proposta_envios',
            "proposta_id='" + esc(proposta.id) + "' && canal='email' && estado='enviado'",
            '-enviado_em',
            1,
            0,
          )
          if (envios.length)
            resumo.ultimo_envio_email_em = envios[0].getString('enviado_em') || null
        } catch (_) {}
        return resumo
      } catch (_) {
        return null
      }
    }

    function notasResumo(negocioId) {
      var notas = []
      try {
        var rows = $app.findRecordsByFilter(
          'com_notas_negocio',
          "negocio_id='" + esc(negocioId) + "'",
          '-created',
          5,
          0,
        )
        for (var i = 0; i < rows.length; i++) {
          notas.push({
            data: rows[i].getString('created'),
            texto: limparTexto(
              rows[i].getString('texto') ||
                rows[i].getString('conteudo') ||
                rows[i].getString('nota'),
              800,
            ),
          })
        }
      } catch (_) {}
      return notas
    }

    function negocioResumo(n) {
      var responsavelId = n.getString('responsavel_id')
      var empresaId = n.getString('empresa_id')
      var contatoId = n.getString('contato_principal_id')
      var external = externalIdNegocio(n)
      var oeNumero = ''
      try {
        oeNumero = n.getString('oe_numero') || ''
      } catch (_) {}
      return {
        negocio_id: n.id,
        external_id: external,
        id_negocio: oeNumero || null,
        titulo: n.getString('titulo') || 'Negócio sem título',
        cliente_nome: nomeRelacionado('com_empresas', empresaId, ['nome', 'razao_social']),
        contato_nome: nomeRelacionado('com_contatos', contatoId, ['nome']),
        etapa: n.getString('etapa') || null,
        fase_crm: n.getString('fase_crm') || null,
        valor_centavos: valorNegocioCentavosConsulta(n),
        responsavel_id: responsavelId,
        responsavel_nome: nomeUsuario(responsavelId),
        equipe_id: n.getString('equipe_id') || null,
        proxima_acao_em: n.getString('proxima_acao_em') || null,
        updated: n.getString('updated'),
        criado_em: n.getString('crm_created_at') || n.getString('created'),
        dias_desde_atualizacao: diasDesde(n.getString('updated')),
        dias_ate_proxima_acao: diasDesde(n.getString('proxima_acao_em')),
        proposta: propostaResumo(n.id),
        notas_followups: notasResumo(n.id),
      }
    }

    function contextoNegocioParaModelo(n) {
      return {
        titulo: n.titulo,
        cliente_nome: n.cliente_nome || null,
        contato_nome: n.contato_nome || null,
        etapa: n.etapa || null,
        fase_crm: n.fase_crm || null,
        valor_centavos: n.valor_centavos,
        responsavel_nome: n.responsavel_nome || null,
        proxima_acao_em: formatarDataBR(n.proxima_acao_em) || null,
        dias_desde_atualizacao: n.dias_desde_atualizacao,
        dias_ate_proxima_acao: n.dias_ate_proxima_acao,
        proposta: n.proposta
          ? {
              status: n.proposta.status || null,
              publicacao_estado: n.proposta.publicacao_estado || null,
              ultimo_envio_email_em: formatarDataBR(n.proposta.ultimo_envio_email_em) || null,
              aberta: !!n.proposta.aberta,
            }
          : null,
        notas_followups: (n.notas_followups || []).map(function (nota) {
          return {
            data: formatarDataBR(nota.data) || null,
            texto: limparIdentificadoresTecnicos(nota.texto, 800),
          }
        }),
      }
    }

    function contextoEscopoParaModelo(escopo) {
      return {
        tipo: escopo.tipo,
        label: escopo.label,
        responsavel_nome: escopo.responsavel_nome || null,
        perfil_slug: escopo.perfil_slug,
      }
    }

    function sanitizarSaidaCentral(value, negocios, max) {
      var text = limparIdentificadoresTecnicos(value, max)
      for (var i = 0; i < negocios.length; i++) {
        var ids = [negocios[i].negocio_id, negocios[i].external_id, negocios[i].id_negocio]
        for (var j = 0; j < ids.length; j++) {
          var id = String(ids[j] || '').trim()
          if (!id) continue
          var escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          text = text.replace(
            new RegExp('\\bnegócio\\s+(?:AC\\s*#)?' + escaped + '\\b', 'gi'),
            'negócio',
          )
        }
      }
      return text.replace(/[ \t]{2,}/g, ' ').trim()
    }

    function destinoCliente(n) {
      if (n.contato_nome && n.cliente_nome) return n.contato_nome + ' / ' + n.cliente_nome
      if (n.contato_nome) return n.contato_nome
      if (n.cliente_nome) return n.cliente_nome
      return 'cliente solicitante'
    }

    function detalhamentoPropostaItemCentral(n) {
      var partes = []
      if (n.proposta) {
        partes.push(n.proposta.aberta ? 'aberta pelo cliente' : 'sem abertura confirmada')
        if (n.proposta.ultimo_envio_email_em)
          partes.push('último envio em ' + formatarDataBR(n.proposta.ultimo_envio_email_em))
      } else {
        partes.push('sem proposta vinculada')
      }
      partes.push('etapa ' + (n.etapa || 'não informada'))
      partes.push('próxima ação ' + (formatarDataBR(n.proxima_acao_em) || 'não informada'))
      if (!n.notas_followups || !n.notas_followups.length) partes.push('sem nota/follow-up recente')
      else partes.push(n.notas_followups.length + ' nota(s)/follow-up(s) recente(s)')
      return partes.join('; ') + '.'
    }

    function riscoItemCentral(frente, n) {
      if (frente === 'notas-incompletas' && (!n.notas_followups || !n.notas_followups.length))
        return 'Histórico insuficiente para o Nexo orientar com precisão.'
      if (
        (frente === 'followups-atrasados' || frente === 'recomendacoes-dia') &&
        n.dias_ate_proxima_acao !== null &&
        n.dias_ate_proxima_acao > 0
      )
        return 'Próxima ação vencida ou anterior à data civil atual.'
      if (frente === 'propostas-sem-retorno' && n.proposta && !n.proposta.aberta)
        return 'Proposta enviada/publicada sem abertura confirmada.'
      if (
        frente === 'risco-esfriamento' &&
        n.dias_desde_atualizacao !== null &&
        n.dias_desde_atualizacao >= 7
      )
        return 'Negócio sem atualização recente suficiente.'
      return 'Requer acompanhamento conforme contexto do negócio.'
    }

    function contar(negocios, pred) {
      var total = 0
      for (var i = 0; i < negocios.length; i++) if (pred(negocios[i])) total++
      return total
    }

    function analiseCentralOperacional(frente, escopo, negocios) {
      var total = negocios.length
      var citados = negocios.slice(0, 6)
      var vencidos = contar(negocios, function (n) {
        return n.dias_ate_proxima_acao !== null && n.dias_ate_proxima_acao > 0
      })
      var proximos = contar(negocios, function (n) {
        var d = diasPara(n)
        return d !== null && d >= 0 && d <= 3
      })
      var distantes = contar(negocios, function (n) {
        var d = diasPara(n)
        return d !== null && d >= 10
      })
      var semNotas = contar(negocios, function (n) {
        return !n.notas_followups || !n.notas_followups.length
      })
      var semAbertura = contar(negocios, function (n) {
        return n.proposta && !n.proposta.aberta
      })
      var comProposta = contar(negocios, function (n) {
        return !!n.proposta
      })
      var linhas = []
      if (frente === 'propostas-sem-retorno') {
        linhas.push(
          'Síntese da Central: a leitura procura propostas abertas ou enviadas sem resposta objetiva. Foram considerados ' +
            total +
            ' negócio(s) no escopo atual; ' +
            comProposta +
            ' têm proposta vinculada e ' +
            semAbertura +
            ' aparecem sem abertura confirmada.',
        )
        linhas.push(
          'Prioridade prática: confirmar recebimento quando não houver abertura e buscar prazo/decisor quando a proposta já tiver sido analisada pelo cliente.',
        )
      } else if (frente === 'recomendacoes-dia') {
        linhas.push(
          'Síntese da Central: a recomendação do dia organiza quais negócios merecem atenção agora no escopo atual. Foram considerados ' +
            total +
            ' negócio(s); ' +
            vencidos +
            ' têm ação vencida, ' +
            proximos +
            ' têm próxima ação muito próxima e ' +
            semNotas +
            ' precisam de histórico melhor para orientar o contato.',
        )
        linhas.push(
          'Prioridade prática: atacar primeiro ações vencidas e propostas sem abertura; depois qualificar negócios com histórico fraco para evitar follow-up genérico.',
        )
      } else if (frente === 'risco-esfriamento') {
        linhas.push(
          'Síntese da Central: a leitura aponta negócios que podem perder temperatura por silêncio, próxima ação distante ou histórico fraco. No escopo atual, ' +
            distantes +
            ' negócio(s) têm próxima ação distante e ' +
            semNotas +
            ' estão com histórico insuficiente.',
        )
        linhas.push(
          'Prioridade prática: antecipar contato nos casos de prazo distante e registrar decisor, pendência e prazo real de retorno.',
        )
      } else if (frente === 'notas-incompletas') {
        linhas.push(
          'Síntese da Central: a leitura identifica negócios em que o registro atual limita a atuação do Nexo. No escopo atual, ' +
            semNotas +
            ' negócio(s) não têm nota ou follow-up recente suficiente.',
        )
        linhas.push(
          'Prioridade prática: completar as notas com cliente/contato, necessidade, decisor, prazo, objeção e próximo passo antes de pedir nova recomendação comercial.',
        )
      } else if (frente === 'followups-atrasados') {
        linhas.push(
          'Síntese da Central: a leitura separa follow-ups vencidos, sem data clara ou incompatíveis com o ritmo do cliente. No escopo atual, ' +
            vencidos +
            ' negócio(s) têm próxima ação vencida e ' +
            proximos +
            ' exigem atenção nos próximos dias.',
        )
        linhas.push(
          'Prioridade prática: regularizar os vencidos hoje e registrar novo compromisso verificável com o cliente/contato externo.',
        )
      } else {
        linhas.push(
          'Síntese da Central: a leitura busca padrões comerciais nos negócios abertos do escopo atual. Foram considerados ' +
            total +
            ' negócio(s), com ' +
            semNotas +
            ' casos em que o histórico ainda limita aprendizado confiável.',
        )
        linhas.push(
          'Prioridade prática: transformar os casos citados em orientação de playbook apenas quando houver contexto suficiente de proposta, objeção, prazo e resultado.',
        )
      }
      if (citados.length) {
        var exemplos = []
        for (var i = 0; i < citados.length && i < 3; i++)
          exemplos.push(
            (citados[i].titulo || 'Negócio sem título') + ' — ' + destinoCliente(citados[i]),
          )
        linhas.push('Primeiros negócios citados: ' + exemplos.join('; ') + '.')
      }
      linhas.push('Nenhuma mensagem foi enviada e nenhum negócio foi alterado automaticamente.')
      return linhas.join('\n\n')
    }

    function acaoItemCentral(frente, n) {
      var destino = destinoCliente(n)
      var proxima = proximaFmt(n)
      var prazoDias = diasPara(n)
      var semNotas = !n.notas_followups || !n.notas_followups.length
      var proposta = n.proposta || null
      var vencida = n.dias_ate_proxima_acao !== null && n.dias_ate_proxima_acao > 0
      var semAbertura = proposta && !proposta.aberta
      var referenciaNegocio = n.titulo || destino
      if (frente === 'notas-incompletas') {
        if (semAbertura)
          return (
            'Registrar no negócio ' +
            referenciaNegocio +
            ' se ' +
            destino +
            ' recebeu a proposta, quem analisa e qual prazo de retorno; a pendência principal é confirmar recebimento antes de cobrar decisão.'
          )
        if (vencida)
          return (
            'Atualizar o negócio ' +
            referenciaNegocio +
            ' com o resultado do follow-up vencido em ' +
            proxima +
            ', registrando quem respondeu, objeção e novo compromisso.'
          )
        if (semNotas)
          return (
            'Criar nota mínima no negócio ' +
            referenciaNegocio +
            ' com necessidade do cliente, decisor, prazo e próximo passo combinado com ' +
            destino +
            '.'
          )
        return (
          'Complementar a última nota do negócio ' +
          referenciaNegocio +
          ' com prazo de decisão, objeção objetiva e responsável externo pela resposta.'
        )
      }
      if (frente === 'propostas-sem-retorno') {
        if (proposta && proposta.aberta)
          return (
            'Abordar ' +
            destino +
            ' sobre o negócio ' +
            referenciaNegocio +
            ' perguntando quais pontos da proposta aberta precisam de esclarecimento e qual prazo real de decisão.'
          )
        if (semAbertura)
          return (
            'Confirmar com ' +
            destino +
            ' se o link da proposta do negócio ' +
            referenciaNegocio +
            ' chegou corretamente e oferecer reenvio ou esclarecimento, sem cobrança genérica.'
          )
        return (
          'Verificar com ' +
          destino +
          ' se o negócio ' +
          referenciaNegocio +
          ' já está pronto para proposta formal ou se ainda falta qualificação.'
        )
      }
      if (frente === 'followups-atrasados') {
        if (vencida)
          return (
            'Regularizar hoje o follow-up vencido do negócio ' +
            referenciaNegocio +
            ' com ' +
            destino +
            ', registrando retorno esperado e novo prazo combinado.'
          )
        if (!n.proxima_acao_em)
          return (
            'Definir e registrar uma próxima ação objetiva para o negócio ' +
            referenciaNegocio +
            ' com ' +
            destino +
            ', incluindo data, assunto e resultado esperado.'
          )
        return (
          'Revisar se a próxima ação do negócio ' +
          referenciaNegocio +
          ' com ' +
          destino +
          ' tem objetivo claro e prazo compatível com o cliente.'
        )
      }
      if (frente === 'risco-esfriamento') {
        if (n.dias_desde_atualizacao !== null && n.dias_desde_atualizacao >= 7)
          return (
            'Reaquecer o negócio ' +
            referenciaNegocio +
            ' com ' +
            destino +
            ' porque está sem atualização recente; retomar necessidade e pendência específica antes da próxima data (' +
            proxima +
            ').'
          )
        if (semAbertura)
          return (
            'Reduzir risco de esfriamento do negócio ' +
            referenciaNegocio +
            ' confirmando recebimento da proposta com ' +
            destino +
            ' antes que o prazo se alongue.'
          )
        if (prazoDias !== null && prazoDias <= 3)
          return (
            'Preparar contato próximo com ' +
            destino +
            ' no negócio ' +
            referenciaNegocio +
            ', pois a próxima ação está prevista para ' +
            proxima +
            ' e precisa sair com objetivo claro.'
          )
        if (prazoDias !== null && prazoDias >= 10)
          return (
            'Antecipar leitura do negócio ' +
            referenciaNegocio +
            ' com ' +
            destino +
            ': a próxima ação ficou distante (' +
            proxima +
            '), então vale confirmar interesse e prazo real de decisão.'
          )
        return (
          'Acompanhar o negócio ' +
          referenciaNegocio +
          ' com ' +
          destino +
          ' antes de ' +
          proxima +
          ', focando em decisor, interesse atual e obstáculo específico.'
        )
      }
      if (frente === 'aprendizados-comerciais') {
        if (semAbertura)
          return (
            'Aprendizado do negócio ' +
            referenciaNegocio +
            ': proposta enviada sem abertura exige checagem rápida de recebimento antes de interpretar silêncio como desinteresse.'
          )
        if (vencida)
          return (
            'Aprendizado do negócio ' +
            referenciaNegocio +
            ': próxima ação vencida indica necessidade de disciplina de prazo e registro de retorno combinado com ' +
            destino +
            '.'
          )
        if (semNotas)
          return (
            'Aprendizado do negócio ' +
            referenciaNegocio +
            ': histórico fraco limita a inteligência do Nexo; padronizar nota com necessidade, decisor, prazo e objeção.'
          )
        return (
          'Aprendizado do negócio ' +
          referenciaNegocio +
          ': transformar a interação com ' +
          destino +
          ' em orientação de abordagem, objeção e cadência para casos semelhantes.'
        )
      }
      if (vencida)
        return (
          'Prioridade do dia: recuperar o negócio ' +
          referenciaNegocio +
          ' com ' +
          destino +
          ' por causa da próxima ação vencida em ' +
          proxima +
          ' e registrar novo compromisso verificável.'
        )
      if (semAbertura)
        return (
          'Prioridade do dia: confirmar com ' +
          destino +
          ' se a proposta do negócio ' +
          referenciaNegocio +
          ' chegou corretamente, pois ainda não há abertura confirmada.'
        )
      if (semNotas && prazoDias !== null && prazoDias <= 3)
        return (
          'Prioridade do dia: qualificar hoje o histórico do negócio ' +
          referenciaNegocio +
          ' com ' +
          destino +
          ', porque a próxima ação está próxima (' +
          proxima +
          ') e faltam dados para orientar o contato.'
        )
      if (semNotas && prazoDias !== null && prazoDias >= 10)
        return (
          'Prioridade do dia: revisar antecipadamente o negócio ' +
          referenciaNegocio +
          ' com ' +
          destino +
          ', pois a próxima ação está distante (' +
          proxima +
          ') e o histórico ainda está fraco.'
        )
      if (semNotas)
        return (
          'Prioridade do dia: qualificar melhor o histórico do negócio ' +
          referenciaNegocio +
          ' com ' +
          destino +
          ' antes de novo avanço comercial previsto para ' +
          proxima +
          '.'
        )
      return (
        'Prioridade do dia: contato objetivo no negócio ' +
        referenciaNegocio +
        ' com ' +
        destino +
        ' para avançar etapa, confirmar decisor e prazo de retorno.'
      )
    }

    function respostaFallback(frente, escopo, negocios, motivo) {
      var linhas = []
      linhas.push(
        'A IA do Nexo não respondeu nesta tentativa. Esta é uma contingência contextual, baseada apenas no resumo operacional disponível.',
      )
      linhas.push(
        'Frente analisada: ' +
          frente +
          '. Escopo: ' +
          escopo.label +
          '. Negócios considerados: ' +
          negocios.length +
          '.',
      )
      for (var i = 0; i < negocios.length && i < 5; i++) {
        linhas.push(
          '- ' +
            negocios[i].titulo +
            ': responsável ' +
            (negocios[i].responsavel_nome || 'não informado') +
            ', etapa ' +
            (negocios[i].etapa || 'não informada') +
            ', próxima ação ' +
            (formatarDataBR(negocios[i].proxima_acao_em) || 'não informada') +
            '.',
        )
      }
      return {
        contrato: 'nexo_central_operacional_v1',
        frente: frente,
        escopo: escopo,
        total_negocios: negocios.length,
        analise: linhas.join('\n\n'),
        itens: negocios.slice(0, 6).map(function (n) {
          return {
            negocio_id: n.negocio_id,
            external_id: n.external_id,
            id_negocio: n.id_negocio,
            titulo: n.titulo,
            cliente: n.cliente_nome || null,
            contato: n.contato_nome || null,
            responsavel: n.responsavel_nome,
            detalhamento_proposta: detalhamentoPropostaItemCentral(n),
            acao_sugerida: acaoItemCentral(frente, n),
            risco: riscoItemCentral(frente, n) + ' Motivo do fallback: ' + motivo,
          }
        }),
        aviso: 'Fallback contextual. Nenhuma mensagem foi enviada e nenhum negócio foi alterado.',
        provider: 'pmais_app_contextual',
        nexo_provider: 'fallback_contextual',
        modelo: 'fallback_contextual',
        agent_display: 'Fallback contextual',
        model_display: 'Sem modelo de IA real',
        fallback: true,
        second_brain: null,
      }
    }

    function respostaGateway(frente, escopo, negocios, gatewayJson) {
      if (!gatewayJson || typeof gatewayJson !== 'object')
        throw new Error('GATEWAY_CONTRACT_INVALID')
      var modeloGateway =
        gatewayJson.modelo || (gatewayJson.model_routing || {}).selected_model || ''
      if (
        gatewayJson.ok !== true ||
        gatewayJson.contract_version !== 'pmais_agent_gateway_nexo_ajuda_v1' ||
        typeof gatewayJson.provider !== 'string' ||
        !gatewayJson.provider.trim() ||
        typeof gatewayJson.nexo_provider !== 'string' ||
        !gatewayJson.nexo_provider.trim() ||
        typeof gatewayJson.fallback !== 'boolean' ||
        !modeloGateway ||
        typeof gatewayJson.resposta_curta !== 'string'
      ) {
        throw new Error('GATEWAY_CONTRACT_INVALID')
      }
      var texto = sanitizarSaidaCentral(gatewayJson.resposta_curta, negocios, 12000)
      return {
        contrato: 'nexo_central_operacional_v1',
        frente: frente,
        escopo: escopo,
        total_negocios: negocios.length,
        analise: texto,
        itens: negocios.slice(0, 6).map(function (n) {
          return {
            negocio_id: n.negocio_id,
            external_id: n.external_id,
            id_negocio: n.id_negocio,
            titulo: n.titulo,
            cliente: n.cliente_nome || null,
            contato: n.contato_nome || null,
            responsavel: n.responsavel_nome,
            detalhamento_proposta: detalhamentoPropostaItemCentral(n),
            acao_sugerida: acaoItemCentral(frente, n),
            risco: riscoItemCentral(frente, n),
          }
        }),
        aviso:
          limparTexto(gatewayJson.aviso, 500) ||
          'Sugestão gerada para revisão humana. Nenhuma mensagem foi enviada e nenhum negócio foi alterado.',
        provider: gatewayJson.provider,
        nexo_provider: gatewayJson.nexo_provider,
        modelo: modeloGateway,
        agent_display: 'Agente Nexo',
        model_display: nomeHumanoModelo(
          gatewayJson.modelo ||
            (gatewayJson.model_routing && gatewayJson.model_routing.selected_model) ||
            gatewayJson.nexo_provider,
        ),
        fallback: gatewayJson.fallback,
        second_brain: gatewayJson.second_brain || null,
      }
    }

    var body = e.requestInfo().body || {}
    var frente = String(body.frente || 'recomendacoes-dia')
    var permitidas = {
      'recomendacoes-dia': true,
      'risco-esfriamento': true,
      'propostas-sem-retorno': true,
      'notas-incompletas': true,
      'followups-atrasados': true,
      'aprendizados-comerciais': true,
    }
    if (!permitidas[frente]) return e.json(400, { error: 'FRENTE_INVALIDA' })

    var slug = perfilSlug(ator)
    var responsavelId = String(body.responsavel_id || '').trim()
    var escopo = {
      tipo: 'proprios',
      label: 'Escopo da análise: seus negócios',
      responsavel_id: ator.id,
      responsavel_nome: nomeUsuario(ator.id),
      perfil_slug: slug,
    }

    var filtro =
      "inativo = false && (etapa != 'ganho' && etapa != 'perdido' && etapa != 'desqualificado')"
    if (frente !== 'aprendizados-comerciais') {
      filtro += " && resultado = '' && etapa != 'prospects' && qualificacao != 'pendente'"
    }
    if (podeVisaoGeral(slug)) {
      if (responsavelId) {
        filtro += " && responsavel_id='" + esc(responsavelId) + "'"
        escopo = {
          tipo: 'responsavel',
          label: 'Escopo da análise: responsável selecionado — ' + nomeUsuario(responsavelId),
          responsavel_id: responsavelId,
          responsavel_nome: nomeUsuario(responsavelId),
          perfil_slug: slug,
        }
      } else {
        escopo = {
          tipo: 'todos',
          label: 'Escopo da análise: visão geral da operação comercial',
          responsavel_id: null,
          responsavel_nome: null,
          perfil_slug: slug,
        }
      }
    } else {
      responsavelId = ator.id
      filtro += " && responsavel_id='" + esc(ator.id) + "'"
    }

    var negocios = []
    try {
      var rows = $app.findRecordsByFilter('com_negocios', filtro, '-updated', 30, 0)
      for (var i = 0; i < rows.length; i++) negocios.push(negocioResumo(rows[i]))
    } catch (err) {
      return e.json(500, { error: 'NEXO_CENTRAL_NEGOCIOS', message: String(err).substring(0, 200) })
    }

    var pmaisGatewayUrlBase = ''
    var pmaisGatewayApiKey = ''
    var pmaisGatewayHmacSecret = ''
    var bridgeSecret = ''
    try {
      pmaisGatewayUrlBase =
        $secrets.get('PMAIS_AGENT_GATEWAY_URL') || envValue('PMAIS_AGENT_GATEWAY_URL') || ''
      pmaisGatewayApiKey =
        $secrets.get('PMAIS_AGENT_GATEWAY_API_KEY') || envValue('PMAIS_AGENT_GATEWAY_API_KEY') || ''
      pmaisGatewayHmacSecret =
        $secrets.get('PMAIS_AGENT_GATEWAY_HMAC_SECRET') ||
        envValue('PMAIS_AGENT_GATEWAY_HMAC_SECRET') ||
        ''
      bridgeSecret = $secrets.get('AC_WEBHOOK_SECRET') || ''
    } catch (_) {}
    var signedGatewayUrl = pmaisAgentGatewayAjudaUrl(pmaisGatewayUrlBase)
    if (!signedGatewayUrl && !bridgeSecret)
      return e.json(200, respostaFallback(frente, escopo, negocios, 'SEGREDO_GATEWAY_AUSENTE'))

    var contexto = {
      tipo: 'central_operacional',
      frente: frente,
      escopo: contextoEscopoParaModelo(escopo),
      total_negocios: negocios.length,
      negocios: negocios.map(contextoNegocioParaModelo),
      instrucoes_saida: [
        'Responda como análise operacional da Central Assistente Nexo, não como ajuda de um único negócio.',
        'Priorize negócios concretos pelo cliente, contato solicitante, título e responsável quando houver dados suficientes.',
        'Nunca trate responsavel_nome como cliente ou destinatário do follow-up; responsável é membro interno PMais.',
        'Para cada negócio citado, gere orientação específica; não repita a mesma ação textual para todos os negócios.',
        'Explique por que cada prioridade importa e qual ação humana deve ser tomada.',
        'Use o segundo cérebro do Nexo para linguagem, critérios comerciais e limites de promessa.',
        'Não envie mensagem, não altere CRM, não prometa preço, prazo operacional ou disponibilidade.',
      ],
    }

    var gatewayBody = JSON.stringify({
      negocio_external_id: 'central-' + frente,
      acao: acaoParaGateway(frente),
      instrucao_operador: frenteInstrucao(frente) + ' ' + escopo.label + '.',
      contexto: contexto,
    })

    function chamarGatewayAssinado() {
      if (!signedGatewayUrl || !pmaisGatewayApiKey || !pmaisGatewayHmacSecret) return null
      var timestamp = String(Math.floor(Date.now() / 1000))
      var signature = $security.hs256(timestamp + '.' + gatewayBody, pmaisGatewayHmacSecret)
      return $http.send({
        url: signedGatewayUrl,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'x-pmais-api-key': pmaisGatewayApiKey,
          'x-pmais-timestamp': timestamp,
          'x-pmais-signature': signature,
        },
        body: gatewayBody,
        timeout: 120,
      })
    }

    function chamarSkipBridge() {
      if (!bridgeSecret) return null
      return $http.send({
        url: 'https://agents.pmaisservicos.com.br/v1/comercial/skip/nexo/ajuda-negocio',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'x-pmais-skip-bridge-secret': bridgeSecret,
        },
        body: gatewayBody,
        timeout: 120,
      })
    }

    try {
      var response = chamarGatewayAssinado() || chamarSkipBridge()
      if (!response)
        return e.json(200, respostaFallback(frente, escopo, negocios, 'SEGREDO_GATEWAY_AUSENTE'))
      if (response.statusCode >= 200 && response.statusCode < 300)
        return e.json(200, respostaGateway(frente, escopo, negocios, response.json || {}))
      console.error('NEXO_CENTRAL_GATEWAY_ERRO', JSON.stringify({ status: response.statusCode }))
      return e.json(
        200,
        respostaFallback(frente, escopo, negocios, 'GATEWAY_HTTP_' + response.statusCode),
      )
    } catch (err) {
      return e.json(200, respostaFallback(frente, escopo, negocios, 'GATEWAY_FALHA'))
    }
  },
  $apis.requireAuth('users'),
)

// Nexo — consulta técnica e somente leitura ao Aplicativo Comercial.
// Endpoint: POST /backend/v1/nexo/consulta-app
// Uso: canal governado para o Nexo responder perguntas específicas sem login humano.
routerAdd('POST', '/backend/v1/nexo/consulta-app', (e) => {
  function esc(value) {
    return String(value || '')
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
  }

  function limparTexto(value, max) {
    var text = String(value || '')
      .replace(/<br\s*\/?\s*>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
    if (max && text.length > max) text = text.slice(0, max - 1).trim() + '…'
    return text
  }

  function dataCivil(value) {
    return value ? String(value).slice(0, 10) : ''
  }

  function valorNegocioCentavosConsulta(rec) {
    var valor = Number(rec.get('valor') || 0)
    if (!isFinite(valor) || valor <= 0) valor = Number(rec.get('valor_centavos') || 0)
    if (!isFinite(valor) || valor < 0) return 0
    return Math.round(valor)
  }

  function hojeRecife() {
    return new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10)
  }

  function formatarDataBR(value) {
    var d = dataCivil(value)
    if (!d || d.length !== 10) return null
    return d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4)
  }

  function nomeUsuario(id) {
    if (!id) return null
    try {
      var u = $app.findRecordById('users', id)
      return u.getString('name') || u.getString('email') || id
    } catch (_) {
      return id
    }
  }

  function nomeRelacionado(collection, id, fields) {
    if (!id) return null
    try {
      var rec = $app.findRecordById(collection, id)
      for (var i = 0; i < fields.length; i++) {
        var value = rec.getString(fields[i])
        if (value) return value
      }
    } catch (_) {}
    return null
  }

  function moneyCentavos(value) {
    var n = Number(value || 0)
    if (!isFinite(n)) n = 0
    var cents = Math.round(n)
    var sinal = cents < 0 ? '-' : ''
    cents = Math.abs(cents)
    var inteiro = Math.floor(cents / 100)
    var decimal = String(cents % 100)
    if (decimal.length < 2) decimal = '0' + decimal
    var inteiroStr = String(inteiro)
    var partes = []
    while (inteiroStr.length > 3) {
      partes.unshift(inteiroStr.slice(-3))
      inteiroStr = inteiroStr.slice(0, -3)
    }
    partes.unshift(inteiroStr || '0')
    return sinal + 'R$ ' + partes.join('.') + ',' + decimal
  }

  function externalIdNegocio(negocio) {
    try {
      var rows = $app.findRecordsByFilter(
        'com_vinculos_externos',
        "collection_name = 'com_negocios' && record_id = '" +
          esc(negocio.id) +
          "' && sistema_origem = 'activecampaign' && external_type = 'business'",
        '-created',
        1,
        0,
      )
      if (rows.length) return rows[0].getString('external_id')
    } catch (_) {}
    try {
      return negocio.getString('external_id') || null
    } catch (_) {}
    return null
  }

  function resumoNegocio(n) {
    var responsavelId = n.getString('responsavel_id')
    var empresaId = n.getString('empresa_id')
    var contatoId = n.getString('contato_principal_id')
    var external = externalIdNegocio(n)
    var oeNumero = ''
    try {
      oeNumero = n.getString('oe_numero') || ''
    } catch (_) {}
    return {
      id: n.id,
      id_negocio: oeNumero || external || n.getString('codigo') || 'Sem número legível',
      external_id: external,
      titulo: n.getString('titulo') || 'Negócio sem título',
      cliente: nomeRelacionado('com_empresas', empresaId, ['nome', 'razao_social']),
      contato: nomeRelacionado('com_contatos', contatoId, ['nome']),
      responsavel: nomeUsuario(responsavelId),
      etapa: n.getString('etapa') || null,
      fase_crm: n.getString('fase_crm') || null,
      qualificacao: n.getString('qualificacao') || null,
      resultado: n.getString('resultado') || null,
      modalidade: n.getString('modalidade') || null,
      valor_centavos: valorNegocioCentavosConsulta(n),
      valor_formatado: moneyCentavos(valorNegocioCentavosConsulta(n)),
      proxima_acao_em: formatarDataBR(n.getString('proxima_acao_em')),
      atualizado_em: formatarDataBR(n.getString('updated')),
    }
  }

  function contratoBase(tipo) {
    return {
      contrato: 'nexo_consulta_app_v1',
      tipo_consulta: tipo,
      somente_leitura: true,
      read_only: true,
      sem_mutacao: true,
      no_mutation: true,
      aviso:
        'Consulta técnica do Nexo. Nenhuma mensagem foi enviada e nenhum dado do aplicativo foi alterado.',
    }
  }

  function resposta(tipo, dados) {
    var base = contratoBase(tipo)
    for (var k in dados) base[k] = dados[k]
    return e.json(200, base)
  }

  function leituraPayloadIpcp(record) {
    if (!record) return {}
    try {
      function parseObjeto(json) {
        var parsed = JSON.parse(json || '{}')
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
      }

      function parseBytes(bytes, length) {
        if (!length) return {}
        var encoded = ''
        for (var i = 0; i < length; i++) {
          var value = bytes[i]
          if (!Number.isInteger(value) || value < 0 || value > 255) return {}
          var hex = value.toString(16).toUpperCase()
          encoded += '%' + (hex.length < 2 ? '0' + hex : hex)
        }
        return parseObjeto(decodeURIComponent(encoded))
      }

      var raw = record.get('payload')
      if (!raw) return {}
      if (typeof raw === 'string') return parseObjeto(raw)
      if (Array.isArray(raw)) return parseBytes(raw, raw.length)
      if (typeof raw !== 'object') return {}

      if (Object.prototype.hasOwnProperty.call(raw, 'raw')) {
        return typeof raw.raw === 'string' ? parseObjeto(raw.raw) : {}
      }

      if (Number.isInteger(raw.length) && raw.length >= 0) {
        return parseBytes(raw, raw.length)
      }

      var keys = Object.keys(raw)
      if (keys.length) {
        var numericKeys = true
        for (var k = 0; k < keys.length; k++) {
          if (!/^(0|[1-9][0-9]*)$/.test(keys[k])) {
            numericKeys = false
            break
          }
        }
        if (numericKeys) {
          keys.sort(function (a, b) {
            return Number(a) - Number(b)
          })
          var bytes = []
          for (var n = 0; n < keys.length; n++) {
            if (Number(keys[n]) !== n) return {}
            bytes.push(raw[keys[n]])
          }
          return parseBytes(bytes, bytes.length)
        }
      }

      var serialized = String(raw)
      if (serialized && serialized !== '[object Object]') return parseObjeto(serialized)
      return raw
    } catch (_) {
      return {}
    }
  }

  function blocoIpcpLista(blocos) {
    var b = blocos || {}
    return [
      {
        chave: 'resultado_comercial',
        titulo: 'Resultado comercial',
        valor: Number(b.resultado_comercial || 0),
      },
      {
        chave: 'valor_estrategico',
        titulo: 'Valor estratégico',
        valor: Number(b.valor_estrategico || 0),
      },
      {
        chave: 'disciplina_carteira',
        titulo: 'Disciplina da carteira',
        valor: Number(b.disciplina_carteira || 0),
      },
      {
        chave: 'qualidade_followup',
        titulo: 'Qualidade de follow-up',
        valor: Number(b.qualidade_followup || 0),
      },
      {
        chave: 'registros_aprendizado',
        titulo: 'Registros e aprendizados',
        valor: Number(b.registros_aprendizado || 0),
      },
    ]
  }

  function consultaIpcpHistoricoDiario(body) {
    var autorizados = {
      g6pxypm3844lq68: 'Raquel Trindade Bezerra da Silva',
      '2l6xnywtiwm53xq': 'Cristiane Maria da Silva',
      d1spnjkg3g7l6fd: 'Viviane Marculino da Silva',
      pmdghnoqc5x3rnn: 'Shirleide Andrade do Nascimento',
    }
    var chavesBlocos = [
      'resultado_comercial',
      'valor_estrategico',
      'disciplina_carteira',
      'qualidade_followup',
      'registros_aprendizado',
    ]

    function dataValida(value) {
      var text = String(value || '')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return ''
      var partes = text.split('-')
      var data = new Date(Date.UTC(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2])))
      if (data.toISOString().slice(0, 10) !== text) return ''
      return text
    }

    function proximoDia(value) {
      var partes = value.split('-')
      var data = new Date(Date.UTC(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]) + 1))
      return data.toISOString().slice(0, 10)
    }

    function datasPeriodo(inicio, fim) {
      var datas = []
      var cursor = inicio
      while (cursor <= fim && datas.length <= 93) {
        datas.push(cursor)
        cursor = proximoDia(cursor)
      }
      return datas
    }

    function idsSolicitados() {
      var raw = body.responsavel_ids
      var lista = []
      if (Array.isArray(raw)) lista = raw
      else if (raw) lista = String(raw).split(',')
      else if (body.responsavel_id) lista = [body.responsavel_id]
      var unicos = []
      for (var i = 0; i < lista.length; i++) {
        var id = String(lista[i] || '').trim()
        if (id && unicos.indexOf(id) < 0) unicos.push(id)
      }
      return unicos
    }

    function registroCompletoOperacional(record) {
      if (!record) return false
      var modo = record.getString('modo')
      var status = record.getString('status')
      if (modo !== 'processamento_diario' || status !== 'producao_assistida') return false
      var payload = leituraPayloadIpcp(record)
      var ipcp = payload.ipcp || {}
      var blocos = ipcp.blocos || {}
      function numeroPreenchido(value) {
        if (typeof value === 'number') return isFinite(value)
        if (typeof value !== 'string') return false
        var texto = value.trim()
        if (!texto || !/^-?(?:\d+\.?\d*|\.\d+)$/.test(texto)) return false
        return isFinite(Number(texto))
      }
      if (!numeroPreenchido(ipcp.total)) return false
      for (var i = 0; i < chavesBlocos.length; i++) {
        if (!numeroPreenchido(blocos[chavesBlocos[i]])) return false
      }
      return payload.pacote_completo === true
    }

    function pontoSnapshot(record, responsavelId, responsavelNome) {
      var payload = leituraPayloadIpcp(record)
      var ipcp = payload.ipcp || {}
      var blocosOrigem = ipcp.blocos || {}
      var blocos = {}
      var soma = 0
      for (var i = 0; i < chavesBlocos.length; i++) {
        var chave = chavesBlocos[i]
        blocos[chave] = Number(blocosOrigem[chave] || 0)
        soma += blocos[chave]
      }
      var total = Number(ipcp.total)
      if (!isFinite(total)) total = Number(record.get('ipcp_total') || 0)
      return {
        data_referencia: record.getString('data_referencia'),
        responsavel_id: responsavelId,
        responsavel_nome: responsavelNome,
        ipcp_total: Math.round(total * 10) / 10,
        blocos: blocos,
        soma_blocos: Math.round(soma * 10) / 10,
        diferenca_total_blocos: Math.round((total - soma) * 10) / 10,
        formula_version: record.getString('formula_version') || null,
        modo: record.getString('modo') || null,
        status: record.getString('status') || null,
        origem: record.getString('origem') || null,
        snapshot_completo: true,
        calculado_em: record.getString('updated') || record.getString('created') || null,
      }
    }

    var inicio = dataValida(body.inicio || body.data_inicio)
    var fim = dataValida(body.fim || body.data_fim)
    if (!inicio || !fim || inicio > fim)
      return e.json(400, { error: 'IPCP_HISTORICO_PERIODO_INVALIDO' })
    var datas = datasPeriodo(inicio, fim)
    if (!datas.length || datas.length > 93)
      return e.json(400, { error: 'IPCP_HISTORICO_PERIODO_MAXIMO_93_DIAS' })

    var responsavelIds = idsSolicitados()
    if (!responsavelIds.length)
      return e.json(400, { error: 'IPCP_HISTORICO_RESPONSAVEL_OBRIGATORIO' })
    if (responsavelIds.length > 4)
      return e.json(400, { error: 'IPCP_HISTORICO_MAXIMO_4_RESPONSAVEIS' })
    for (var ai = 0; ai < responsavelIds.length; ai++) {
      if (!autorizados[responsavelIds[ai]])
        return e.json(403, {
          error: 'IPCP_HISTORICO_RESPONSAVEL_NAO_AUTORIZADO',
          responsavel_id: responsavelIds[ai],
        })
    }

    var pontos = []
    var ausencias = []
    var series = []
    var fonteDisponivel = true
    for (var ri = 0; ri < responsavelIds.length; ri++) {
      var responsavelId = responsavelIds[ri]
      var responsavelNome = autorizados[responsavelId]
      var rows = []
      try {
        var paginaTamanho = 100
        var paginaOffset = 0
        var paginaCompleta = true
        while (paginaCompleta && paginaOffset < 2000) {
          var lote = $app.findRecordsByFilter(
            'com_ipcp_snapshots',
            "data_referencia >= '" +
              esc(inicio) +
              "' && data_referencia <= '" +
              esc(fim) +
              "' && escopo = 'equipe' && responsavel_id = '" +
              esc(responsavelId) +
              "' && modo = 'processamento_diario' && status = 'producao_assistida'",
            '-data_referencia,-updated,-created',
            paginaTamanho,
            paginaOffset,
          )
          for (var li = 0; li < lote.length; li++) rows.push(lote[li])
          paginaCompleta = lote.length === paginaTamanho
          paginaOffset += lote.length
        }
        if (paginaCompleta)
          return e.json(503, {
            error: 'IPCP_HISTORICO_LIMITE_SEGURO_EXCEDIDO',
            responsavel_id: responsavelId,
          })
      } catch (_) {
        return e.json(503, {
          error: 'IPCP_HISTORICO_FONTE_INDISPONIVEL',
          responsavel_id: responsavelId,
        })
      }
      var porData = {}
      for (var si = 0; si < rows.length; si++) {
        var dataSnapshot = rows[si].getString('data_referencia')
        if (dataSnapshot < inicio || dataSnapshot > fim || porData[dataSnapshot]) continue
        if (!registroCompletoOperacional(rows[si])) continue
        porData[dataSnapshot] = pontoSnapshot(rows[si], responsavelId, responsavelNome)
      }
      var pontosResponsavel = []
      var ausenciasResponsavel = []
      for (var di = 0; di < datas.length; di++) {
        if (porData[datas[di]]) {
          pontos.push(porData[datas[di]])
          pontosResponsavel.push(porData[datas[di]])
        } else {
          var ausencia = {
            data_referencia: datas[di],
            responsavel_id: responsavelId,
            responsavel_nome: responsavelNome,
            status: 'sem_snapshot_operacional_completo',
          }
          ausencias.push(ausencia)
          ausenciasResponsavel.push(ausencia)
        }
      }
      series.push({
        responsavel_id: responsavelId,
        responsavel_nome: responsavelNome,
        pontos: pontosResponsavel,
        datas_sem_snapshot: ausenciasResponsavel,
      })
    }

    return resposta('ipcp_historico_diario', {
      contrato_ipcp: 'nexo_ipcp_historico_diario_v1',
      fonte_dados: 'com_ipcp_snapshots',
      escopo_efetivo: 'equipe_gerencial_autorizada',
      periodo_aplicado: {
        inicio: inicio,
        fim: fim,
        timezone: 'America/Recife',
      },
      regra_selecao:
        'Último snapshot completo de produção assistida por dia e responsável; simulações e registros incompletos são excluídos.',
      fonte_disponivel: fonteDisponivel,
      total_pontos: pontos.length,
      total_datas_sem_snapshot: ausencias.length,
      pontos: pontos,
      datas_sem_snapshot: ausencias,
      series_por_responsavel: series,
      guardrails: {
        somente_leitura: true,
        read_only: true,
        sem_mutacao: true,
        no_mutation: true,
        sem_crm_write: true,
        sem_app_write: true,
        sem_snapshot_novo: true,
        sem_recalculo_retroativo: true,
        sem_envio: true,
        sem_ranking_punitivo: true,
        credenciais_pessoais_operadoras: false,
      },
    })
  }

  function consultaIpcpGerencial(body) {
    var data = hojeRecife()
    var escopoReq = String(body.escopo || 'equipe').trim()
    var escopo = escopoReq === 'todos' ? 'todos' : 'equipe'
    var responsavelId = String(body.responsavel_id || '').trim()
    if (responsavelId) escopo = 'equipe'
    var filtro = "data_referencia <= '" + esc(data) + "' && escopo = '" + esc(escopo) + "'"
    if (responsavelId) filtro += " && responsavel_id = '" + esc(responsavelId) + "'"
    var snapshots = []
    var fonteDisponivel = true
    try {
      snapshots = $app.findRecordsByFilter(
        'com_ipcp_snapshots',
        filtro,
        '-data_referencia,-created',
        5,
        0,
      )
      if (!snapshots.length && responsavelId) {
        snapshots = $app.findRecordsByFilter(
          'com_ipcp_snapshots',
          "data_referencia <= '" + esc(data) + "' && escopo = '" + esc(escopo) + "'",
          '-data_referencia,-created',
          5,
          0,
        )
      }
    } catch (_) {
      fonteDisponivel = false
      snapshots = []
    }
    var snapshot = snapshots.length ? snapshots[0] : null
    var payload = leituraPayloadIpcp(snapshot)
    var ipcp = payload.ipcp || {}
    var resumo = payload.resumo_nexo || {}
    var prioridades = resumo.prioridades || []
    var negocios = payload.negocios_atencao || []

    if (!Number(ipcp.total || 0)) {
      var filtroNegocios = 'inativo = false'
      if (responsavelId) filtroNegocios += " && responsavel_id = '" + esc(responsavelId) + "'"
      var negociosRows = []
      var atividadesRows = []
      var propostasRows = []
      try {
        negociosRows = $app.findRecordsByFilter(
          'com_negocios',
          filtroNegocios,
          '-updated,-created',
          200,
          0,
        )
      } catch (_) {}
      var IPCP_ALTO_VALOR_REFERENCIA_REAIS = 10000
      var IPCP_ALTO_VALOR_REFERENCIA = IPCP_ALTO_VALOR_REFERENCIA_REAIS * 100
      var IPCP_MIN_DECIDIDOS_CONFIANCA_TOTAL = 5
      function clampLocal(v, min, max) {
        if (v < min) return min
        if (v > max) return max
        return v
      }
      function roundLocal(v) {
        return Math.round(Number(v || 0) * 10) / 10
      }
      function valorNegocioIpcpTelegram(rec) {
        var valor = Number(rec.get('valor') || 0)
        if (!isFinite(valor) || valor <= 0) valor = Number(rec.get('valor_centavos') || 0)
        if (!isFinite(valor) || valor < 0) return 0
        return valor
      }
      function negocioComputavelIpcpTelegram(rec) {
        if (!rec.getString('responsavel_id')) return false
        if (!rec.getString('modalidade')) return false
        if (valorNegocioIpcpTelegram(rec) <= 1) return false
        return true
      }
      var negociosComputaveisRows = []
      for (var nci = 0; nci < negociosRows.length; nci++) {
        if (negocioComputavelIpcpTelegram(negociosRows[nci]))
          negociosComputaveisRows.push(negociosRows[nci])
      }
      function filtroPorIdsIpcpTelegram(campo, ids) {
        if (!ids || !ids.length) return "id = '__sem_registros__'"
        var partes = []
        for (var fi = 0; fi < ids.length && fi < 80; fi++)
          partes.push(campo + " = '" + esc(ids[fi]) + "'")
        return partes.length ? '(' + partes.join(' || ') + ')' : "id = '__sem_registros__'"
      }
      function filtroPorNegociosIpcpTelegram(campo, negocios) {
        var ids = []
        for (var fni = 0; fni < negocios.length; fni++) ids.push(negocios[fni].id)
        return filtroPorIdsIpcpTelegram(campo, ids)
      }
      function filtroPorPropostasIpcpTelegram(campo, propostasCarteira) {
        var ids = []
        for (var fpi = 0; fpi < propostasCarteira.length; fpi++) ids.push(propostasCarteira[fpi].id)
        return filtroPorIdsIpcpTelegram(campo, ids)
      }
      function negocioRecorrenteIpcp(rec) {
        return String(rec.getString('modalidade') || '').toLowerCase() === 'recorrente'
      }
      function negocioAltoValorIpcp(valor) {
        return Number(valor || 0) >= IPCP_ALTO_VALOR_REFERENCIA
      }
      function calcularResultadoComercialIpcp(ganhos, perdidos) {
        var totalDecididos = ganhos + perdidos
        var conversao = totalDecididos ? ganhos / totalDecididos : 0
        var confiancaDecididos = Math.min(1, totalDecididos / IPCP_MIN_DECIDIDOS_CONFIANCA_TOTAL)
        return roundLocal(
          clampLocal(12 + conversao * 10 * confiancaDecididos + Math.min(8, ganhos * 0.8), 8, 30),
        )
      }
      function calcularValorEstrategicoIpcp(metricas) {
        var abertos = Math.max(0, Number(metricas.abertos || 0))
        var recorrenciaCarteiraAberta = Math.min(
          3,
          abertos ? (Number(metricas.abertosRecorrentes || 0) / abertos) * 3 : 0,
        )
        var valorFinanceiroCarteiraAberta = Math.min(1, Number(metricas.valorAberto || 0) / 200000)
        var recorrenteAltoValor = Math.min(
          5,
          abertos ? (Number(metricas.abertosRecorrentesAltoValor || 0) / abertos) * 5 : 0,
        )
        var valorGanhoEstrategico = Math.min(
          5,
          Number(metricas.ganhosEstrategicos || 0) * 2.5 +
            Number(metricas.valorGanhoEstrategico || 0) / 50000,
        )
        var maturidadeComercialQualificada = Math.min(
          1,
          abertos ? Number(metricas.madurosQualificados || 0) / abertos : 0,
        )
        return roundLocal(
          clampLocal(
            recorrenciaCarteiraAberta +
              valorFinanceiroCarteiraAberta +
              recorrenteAltoValor +
              valorGanhoEstrategico +
              maturidadeComercialQualificada,
            0,
            15,
          ),
        )
      }
      var filtroNegociosRelacionadosTelegram = filtroPorNegociosIpcpTelegram(
        'negocio_id',
        negociosComputaveisRows,
      )
      var propostasCarteiraRows = []
      try {
        atividadesRows = $app.findRecordsByFilter(
          'com_atividades',
          filtroNegociosRelacionadosTelegram,
          '-created',
          200,
          0,
        )
        propostasCarteiraRows = $app.findRecordsByFilter(
          'com_propostas',
          filtroNegociosRelacionadosTelegram,
          '-created',
          200,
          0,
        )
        propostasRows = $app.findRecordsByFilter(
          'com_proposta_envios',
          filtroPorPropostasIpcpTelegram('proposta_id', propostasCarteiraRows),
          '-created',
          200,
          0,
        )
      } catch (_) {}
      var abertos = 0
      var ganhos = 0
      var perdidos = 0
      var semResponsavel = 0
      var semModalidade = 0
      var valorAberto = 0
      var abertosRecorrentes = 0
      var abertosRecorrentesAltoValor = 0
      var ganhosEstrategicos = 0
      var valorGanhoEstrategico = 0
      var madurosQualificados = 0
      for (var gi = 0; gi < negociosComputaveisRows.length; gi++) {
        var nr = negociosComputaveisRows[gi]
        var resultado = nr.getString('resultado') || ''
        var valor = valorNegocioIpcpTelegram(nr)
        var recorrente = negocioRecorrenteIpcp(nr)
        var altoValor = negocioAltoValorIpcp(valor)
        if (resultado === 'ganho') {
          ganhos++
          if (recorrente || altoValor) {
            ganhosEstrategicos++
            if (valor > 1) valorGanhoEstrategico += valor
          }
        } else if (resultado) perdidos++
        else {
          abertos++
          if (valor > 1) valorAberto += valor
          if (recorrente) abertosRecorrentes++
          if (recorrente && altoValor) abertosRecorrentesAltoValor++
          if (nr.getString('modalidade') && valor > 1 && nr.getString('proxima_acao_em'))
            madurosQualificados++
        }
        if (!nr.getString('responsavel_id')) semResponsavel++
        if (!nr.getString('modalidade')) semModalidade++
      }
      var coberturaResponsavel = negociosComputaveisRows.length
        ? (negociosComputaveisRows.length - semResponsavel) / negociosComputaveisRows.length
        : 1
      var coberturaModalidade = negociosComputaveisRows.length
        ? (negociosComputaveisRows.length - semModalidade) / negociosComputaveisRows.length
        : 1
      var atividadePorAberto = abertos ? atividadesRows.length / abertos : atividadesRows.length
      var blocosVivos = {
        resultado_comercial: calcularResultadoComercialIpcp(ganhos, perdidos),
        valor_estrategico: calcularValorEstrategicoIpcp({
          abertos: abertos,
          valorAberto: valorAberto,
          abertosRecorrentes: abertosRecorrentes,
          abertosRecorrentesAltoValor: abertosRecorrentesAltoValor,
          ganhosEstrategicos: ganhosEstrategicos,
          valorGanhoEstrategico: valorGanhoEstrategico,
          madurosQualificados: madurosQualificados,
        }),
        disciplina_carteira: roundLocal(
          clampLocal(7 + Math.min(8, atividadePorAberto * 1.6) + coberturaResponsavel * 4, 4, 20),
        ),
        qualidade_followup: roundLocal(
          clampLocal(
            6 + Math.min(7, atividadesRows.length / 8) + Math.min(4, propostasRows.length / 10),
            4,
            20,
          ),
        ),
        registros_aprendizado: roundLocal(
          clampLocal(3 + coberturaModalidade * 6 + Math.min(3, atividadesRows.length / 20), 3, 15),
        ),
      }
      ipcp = {
        total: roundLocal(
          blocosVivos.resultado_comercial +
            blocosVivos.valor_estrategico +
            blocosVivos.disciplina_carteira +
            blocosVivos.qualidade_followup +
            blocosVivos.registros_aprendizado,
        ),
        blocos: blocosVivos,
      }
      prioridades = [
        {
          titulo: 'Qualificar registros comerciais',
          motivo: semModalidade + ' negócio(s) sem modalidade ou dados comerciais completos.',
          bloco_afetado: 'registros_aprendizado',
        },
        {
          titulo: 'Manter cadência da carteira aberta',
          motivo:
            abertos + ' negócio(s) aberto(s) exigem responsável, próxima ação e acompanhamento.',
          bloco_afetado: 'disciplina_carteira',
        },
      ]
      resumo = {
        texto:
          'Leitura IPCP gerencial calculada para o Nexo Telegram com base nos sinais comerciais vivos disponíveis: negócios, atividades e propostas.',
      }
      negocios = []
      for (var ni = 0; ni < negociosRows.length && negocios.length < 5; ni++) {
        var ng = resumoNegocio(negociosRows[ni])
        if (ng.resultado) continue
        negocios.push({
          id_negocio: ng.id_negocio,
          cliente: ng.cliente || ng.titulo || 'Negócio sem nome',
          motivo: 'negócio aberto requer qualificação e próximo passo verificável',
          acao_recomendada:
            'Registrar decisor, pendência, prazo de retorno e próxima ação objetiva.',
        })
      }
    }

    return resposta('ipcp_gerencial', {
      contrato_ipcp: 'nexo_telegram_ipcp_v1',
      data_referencia: snapshot ? snapshot.getString('data_referencia') || data : data,
      escopo_efetivo: {
        tipo: escopo,
        responsavel_id: responsavelId || null,
        responsavel_nome: responsavelId
          ? nomeUsuario(responsavelId)
          : escopo === 'todos'
            ? 'Todos'
            : 'Equipe',
      },
      fonte_dados: 'com_ipcp_snapshots',
      dados_vivos: {
        consultados: true,
        fonte_disponivel: fonteDisponivel,
        snapshot_encontrado: !!snapshot,
        total_lido: snapshots.length,
        limite_leitura: 5,
      },
      ipcp: {
        total: Number(ipcp.total || 0),
        carater: 'educativo_gerencial',
        blocos: ipcp.blocos || {},
        blocos_lista: blocoIpcpLista(ipcp.blocos || {}),
      },
      resumo_ipcp: {
        texto: limparTexto(
          resumo.texto || 'Leitura IPCP gerencial disponível para consulta do Nexo.',
          700,
        ),
        recomendacoes: prioridades.slice(0, 5),
      },
      negocios_atencao: negocios.slice(0, 5),
      evidencias: payload.evidencias || {},
      guardrails: {
        somente_leitura: true,
        read_only: true,
        sem_mutacao: true,
        sem_crm_write: true,
        sem_app_write: true,
        sem_envio: true,
        sem_ranking_punitivo: true,
        fallback_openai_bloqueado: true,
        provider_oficial: 'nexo_hermes',
      },
    })
  }

  function consultaAprendizadosWhatsappComercial(body) {
    var limite = Number(body.limite || 25)
    if (!isFinite(limite) || limite <= 0) limite = 25
    if (limite > 80) limite = 80

    var inicio = String(body.inicio || body.data_inicio || '').slice(0, 10)
    var fim = String(body.fim || body.data_fim || '').slice(0, 10)

    function proximoDiaCivil(data) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return ''
      var partes = data.split('-')
      var d = new Date(Date.UTC(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]) + 1))
      var ano = String(d.getUTCFullYear())
      var mes = String(d.getUTCMonth() + 1)
      if (mes.length < 2) mes = '0' + mes
      var dia = String(d.getUTCDate())
      if (dia.length < 2) dia = '0' + dia
      return ano + '-' + mes + '-' + dia
    }

    function filtroPeriodoCampo(campo) {
      var filtro = ''
      if (/^\d{4}-\d{2}-\d{2}$/.test(inicio))
        filtro += ' && ' + campo + " >= '" + esc(inicio) + " 03:00:00.000Z'"
      if (/^\d{4}-\d{2}-\d{2}$/.test(fim))
        filtro += ' && ' + campo + " <= '" + esc(proximoDiaCivil(fim)) + " 02:59:59.999Z'"
      return filtro
    }

    function safeGet(rec, field) {
      try {
        return rec.getString(field) || ''
      } catch (_) {
        return ''
      }
    }

    function safeBool(rec, field) {
      try {
        return Boolean(rec.getBool(field))
      } catch (_) {
        return false
      }
    }

    function itemLedger(rec) {
      return {
        data: dataCivil(safeGet(rec, 'occurred_at') || safeGet(rec, 'created')),
        fonte: safeGet(rec, 'fonte'),
        canal: safeGet(rec, 'canal'),
        tipo_evento: safeGet(rec, 'tipo_evento'),
        fato: limparTexto(safeGet(rec, 'fato'), 420),
        destino_sugerido: safeGet(rec, 'destino_sugerido'),
        risco: safeGet(rec, 'risco'),
        status: safeGet(rec, 'status'),
        empresa: safeGet(rec, 'empresa_nome') || null,
        contato: safeGet(rec, 'contato_nome') || null,
        negocio: safeGet(rec, 'negocio_ref') || null,
        responsavel: safeGet(rec, 'responsavel') || null,
      }
    }

    var ledgerRows = []
    var mensagensRows = []
    var curadoriaRows = []
    var conhecimentosAtivosRows = []
    var fontes = {
      ledger_disponivel: true,
      mensagens_whatsapp_disponivel: true,
      curadoria_disponivel: true,
      decisoes_disponivel: true,
    }

    try {
      var filtroLedger =
        "(fonte ~ 'whatsapp' || canal ~ 'WhatsApp' || origem ~ 'whatsapp' || origem ~ 'uazapi')" +
        filtroPeriodoCampo('occurred_at')
      ledgerRows = $app.findRecordsByFilter(
        'com_ledger_comercial',
        filtroLedger,
        '-occurred_at',
        limite,
        0,
      )
    } catch (_) {
      fontes.ledger_disponivel = false
      ledgerRows = []
    }

    try {
      var filtroMsg = "provider != ''" + filtroPeriodoCampo('message_at')
      mensagensRows = $app.findRecordsByFilter(
        'com_whatsapp_mensagens',
        filtroMsg,
        '-message_at,-received_at,-id',
        limite,
        0,
      )
    } catch (_) {
      fontes.mensagens_whatsapp_disponivel = false
      mensagensRows = []
    }

    try {
      var filtroCuradoria =
        'whatsapp_evidencia = true' +
        " && triagem_status = 'curadoria_necessaria' && human_review_required = true" +
        filtroPeriodoCampo('created_at')
      curadoriaRows = $app.findRecordsByFilter(
        'com_nexo_aprendizado_eventos',
        filtroCuradoria,
        '-created_at,-created',
        limite,
        0,
      )
    } catch (_) {
      fontes.curadoria_disponivel = false
      curadoriaRows = []
    }

    try {
      var filtroConhecimento =
        "status = 'aprovado' && conhecimento_status = 'ativo'" +
        " && conhecimento_audit_id != '' && conhecimento_versao != ''" +
        filtroPeriodoCampo('last_seen_at')
      var casosAtivos = $app.findRecordsByFilter(
        'com_nexo_curadoria_casos',
        filtroConhecimento,
        '-decisao_em,-last_seen_at,-created',
        limite,
        0,
      )
      for (var di = 0; di < casosAtivos.length; di++) {
        var fontesCaso = []
        try {
          fontesCaso = casosAtivos[di].get('fontes') || []
          if (typeof fontesCaso === 'string') fontesCaso = JSON.parse(fontesCaso)
        } catch (_) {
          fontesCaso = []
        }
        var origemWhatsapp = false
        for (var fi = 0; fi < fontesCaso.length; fi++) {
          if (String(fontesCaso[fi]).toLowerCase().indexOf('whatsapp') !== -1) {
            origemWhatsapp = true
            break
          }
        }
        if (origemWhatsapp) conhecimentosAtivosRows.push(casosAtivos[di])
      }
    } catch (_) {
      fontes.decisoes_disponivel = false
      conhecimentosAtivosRows = []
    }

    var fatos = []
    for (var i = 0; i < ledgerRows.length && fatos.length < 8; i++)
      fatos.push(itemLedger(ledgerRows[i]))

    var candidatos = []
    for (var c = 0; c < ledgerRows.length && candidatos.length < 8; c++) {
      var l = itemLedger(ledgerRows[c])
      if (
        l.destino_sugerido === 'curadoria' ||
        l.destino_sugerido === 'escalar_direcao' ||
        l.destino_sugerido === 'promover_baixo_risco'
      )
        candidatos.push(l)
    }
    for (var a = 0; a < curadoriaRows.length && candidatos.length < 8; a++) {
      var ev = curadoriaRows[a]
      candidatos.push({
        data: dataCivil(safeGet(ev, 'created_at') || safeGet(ev, 'created')),
        fonte: 'nexo_curadoria',
        tipo_evento: safeGet(ev, 'tipo_evento'),
        fato: limparTexto(safeGet(ev, 'motivo_curadoria') || safeGet(ev, 'resposta_resumo'), 420),
        destino_sugerido: 'curadoria',
        risco: safeGet(ev, 'impacto_ipcp_potencial') ? 'medio' : 'baixo',
        empresa: safeGet(ev, 'empresa_nome') || null,
        contato: safeGet(ev, 'contato_nome') || null,
        negocio: safeGet(ev, 'negocio_titulo') || null,
        responsavel: safeGet(ev, 'responsavel_nome') || null,
      })
    }

    var aprovados = []
    for (var d = 0; d < conhecimentosAtivosRows.length && aprovados.length < 8; d++) {
      var dec = conhecimentosAtivosRows[d]
      aprovados.push({
        data: dataCivil(safeGet(dec, 'decisao_em') || safeGet(dec, 'last_seen_at')),
        regra: limparTexto(safeGet(dec, 'regra_candidata'), 500),
        empresa: safeGet(dec, 'empresa_nome') || null,
        negocio: safeGet(dec, 'negocio_numero') || safeGet(dec, 'negocio_titulo') || null,
        status: safeGet(dec, 'status'),
        conhecimento_status: safeGet(dec, 'conhecimento_status'),
      })
    }

    var fontesIndisponiveis =
      !fontes.ledger_disponivel ||
      !fontes.mensagens_whatsapp_disponivel ||
      !fontes.curadoria_disponivel ||
      !fontes.decisoes_disponivel

    return resposta('aprendizados_whatsapp_comercial', {
      contrato_whatsapp_aprendizados: 'nexo_whatsapp_aprendizados_v1',
      periodo: {
        inicio: inicio || null,
        fim: fim || null,
      },
      fontes: fontes,
      contadores: {
        ledger_whatsapp_lidos: ledgerRows.length,
        mensagens_whatsapp_lidas: mensagensRows.length,
        candidatos_curadoria_lidos: curadoriaRows.length,
        conhecimentos_aprovados_lidos: conhecimentosAtivosRows.length,
      },
      leitura_governada: {
        status: aprovados.length
          ? 'ha_conhecimento_aprovado'
          : candidatos.length
            ? 'ha_candidatos_sem_promocao_final'
            : fontesIndisponiveis
              ? 'inconclusivo_fontes_indisponiveis'
              : fatos.length
                ? 'ha_fatos_sem_aprendizado_aprovado'
                : 'sem_sinal_suficiente',
        resposta_curta: aprovados.length
          ? 'Há conhecimento operacional aprovado relacionado ao WhatsApp Comercial. Separar fatos e decisões antes de usar como regra.'
          : candidatos.length
            ? 'Há sinais/candidatos vindos do WhatsApp Comercial, mas eles ainda exigem curadoria antes de virarem conhecimento oficial.'
            : fontesIndisponiveis
              ? 'A consulta encontrou informação parcial, mas uma ou mais fontes necessárias estão indisponíveis. Não é possível concluir se existem recorrências, candidatos ou conhecimento aprovado neste recorte.'
              : fatos.length
                ? 'Há registros factuais do WhatsApp Comercial no ledger, mas ainda não há aprendizado aprovado a partir deles.'
                : 'Não encontrei sinal suficiente de aprendizado do WhatsApp Comercial no recorte consultado.',
      },
      fatos_observados: fatos,
      possiveis_aprendizados: candidatos,
      conhecimento_aprovado: aprovados,
      guardrails: {
        somente_leitura: true,
        sem_mutacao: true,
        sem_envio: true,
        nao_expoe_payload_bruto: true,
        nao_promove_conhecimento_sozinho: true,
        captura_nao_e_aprendizado: true,
      },
    })
  }

  function consultaRevisoesIpcpPendentes() {
    var rows = []
    try {
      rows = $app.findRecordsByFilter(
        'com_nexo_curadoria_decisoes',
        "status = 'aprovada_uso_operacional'",
        '-updated_at,-created_at',
        40,
        0,
      )
    } catch (_) {
      rows = []
    }

    function parseImpacto(raw) {
      try {
        return JSON.parse(String(raw || '{}'))
      } catch (_) {
        return {}
      }
    }
    function textoDecisao(decisao) {
      return [
        decisao.getString('regra_proposta'),
        decisao.getString('excecao_condicao'),
        decisao.getString('decisao_observacao'),
        decisao.getString('responsavel_validacao'),
      ]
        .join(' ')
        .toLowerCase()
    }
    function impactaIpcp(decisao) {
      var impacto = parseImpacto(decisao.getString('impacto_json'))
      var texto = textoDecisao(decisao)
      return Boolean(
        impacto.altera_indicador ||
        impacto.altera_politica_comercial ||
        impacto.altera_funil ||
        impacto.altera_risco ||
        impacto.altera_perda ||
        /ipcp|indicador|política comercial|politica comercial|fórmula|formula|peso|pontuação|pontuacao|follow[- ]?up|valor estratégico|valor estrategico|conversão|conversao|perda|ganho|proposta enviada|recorrência|recorrencia|alto valor|qualidade do registro|maturidade comercial/.test(
          texto,
        ),
      )
    }
    function blocos(decisao) {
      var texto = textoDecisao(decisao)
      var lista = []
      function add(item) {
        if (lista.indexOf(item) < 0) lista.push(item)
      }
      if (/ipcp|indicador|fórmula|formula|peso|pontuação|pontuacao/.test(texto)) add('IPCP geral')
      if (/follow[- ]?up|próximo passo|proximo passo|retorno|prazo/.test(texto))
        add('Qualidade do follow-up')
      if (
        /registro|aprendizado|decisor|necessidade|objeção|objecao|risco|pendência|pendencia/.test(
          texto,
        )
      )
        add('Registros e aprendizado')
      if (
        /proposta enviada|valor estratégico|valor estrategico|recorrência|recorrencia|alto valor|maturidade comercial/.test(
          texto,
        )
      )
        add('Valor estratégico')
      if (/ganho|perda|conversão|conversao/.test(texto)) add('Resultado comercial')
      if (/funil|etapa|fase|carteira|sla|cadência|cadencia/.test(texto))
        add('Disciplina da carteira')
      return lista.length ? lista : ['IPCP geral']
    }

    var itens = []
    for (var i = 0; i < rows.length && itens.length < 10; i++) {
      var d = rows[i]
      var revisaoStatus = ''
      try {
        revisaoStatus = d.getString('ipcp_revisao_status')
      } catch (_) {
        revisaoStatus = ''
      }
      if (
        revisaoStatus &&
        revisaoStatus !== 'pendente' &&
        revisaoStatus !== 'ajuste_solicitado' &&
        revisaoStatus !== 'alteracao_formula_aprovada' &&
        revisaoStatus !== 'estudo_autorizado'
      )
        continue
      if (!impactaIpcp(d)) continue
      itens.push({
        id: d.id,
        external_id: d.getString('external_id') || null,
        empresa_nome: d.getString('empresa_nome') || null,
        contato_nome: d.getString('contato_nome') || null,
        negocio_titulo: d.getString('negocio_titulo') || null,
        regra_proposta: limparTexto(d.getString('regra_proposta'), 800),
        status_revisao_ipcp: revisaoStatus || 'pendente',
        blocos_ipcp: blocos(d),
        gatilho:
          'Decisão aprovada pode impactar indicador, política comercial, follow-up, conversão, valor estratégico, risco, perda ou registro comercial.',
        atualizado_em:
          d.getString('updated_at') || d.getString('created_at') || d.getString('created'),
      })
    }

    return resposta('ipcp_revisoes_pendentes', {
      contrato_ipcp_revisao: 'nexo_ipcp_revisoes_pendentes_v1',
      total: itens.length,
      itens: itens,
      aviso_telegram_recomendado: itens.length > 0,
      guardrails: {
        somente_leitura: true,
        sem_mutacao: true,
        nao_altera_formula: true,
        formula_ipcp_exige_aprovacao_lula_direcao: true,
      },
    })
  }

  function filtroPeriodo(body) {
    var filtro = 'inativo = false'
    var inicio = String(body.inicio || body.data_inicio || '').slice(0, 10)
    var fim = String(body.fim || body.data_fim || '').slice(0, 10)
    if (/^\d{4}-\d{2}-\d{2}$/.test(inicio))
      filtro += " && created >= '" + esc(inicio) + " 03:00:00.000Z'"
    if (/^\d{4}-\d{2}-\d{2}$/.test(fim)) filtro += " && created <= '" + esc(fim) + " 23:59:59.999Z'"
    return filtro
  }

  function resolverTipo(body) {
    var tipo = String(body.tipo_consulta || '').trim()
    var pergunta = String(body.pergunta || '').toLowerCase()
    if (tipo) return tipo
    if (pergunta.indexOf('revis') >= 0 && pergunta.indexOf('ipcp') >= 0)
      return 'ipcp_revisoes_pendentes'
    if (
      pergunta.indexOf('proposta') >= 0 &&
      (pergunta.indexOf('retorno') >= 0 || pergunta.indexOf('abertura') >= 0)
    )
      return 'propostas_sem_retorno'
    if (
      pergunta.indexOf('follow') >= 0 ||
      pergunta.indexOf('vencid') >= 0 ||
      pergunta.indexOf('atrasad') >= 0
    )
      return 'followups_vencidos'
    if (pergunta.indexOf('ipcp') >= 0 || pergunta.indexOf('índice de performance') >= 0)
      return 'ipcp_gerencial'
    if (
      pergunta.indexOf('aprendizado') >= 0 &&
      (pergunta.indexOf('whatsapp') >= 0 ||
        pergunta.indexOf('uazapi') >= 0 ||
        pergunta.indexOf('conversa') >= 0)
    )
      return 'aprendizados_whatsapp_comercial'
    if (
      pergunta.indexOf('aprendizado') >= 0 ||
      pergunta.indexOf('perdid') >= 0 ||
      pergunta.indexOf('ganh') >= 0
    )
      return 'aprendizados_comerciais'
    if (
      pergunta.indexOf('negócio') >= 0 ||
      pergunta.indexOf('negocio') >= 0 ||
      body.id_negocio ||
      body.external_id
    )
      return 'negocio_por_id'
    return 'resumo_pipeline'
  }

  var body = e.requestInfo().body || {}
  var tipo = resolverTipo(body)
  var expected = ''
  try {
    if (tipo === 'ipcp_historico_diario') {
      expected = $secrets.get('PMAIS_NEXO_SERVICE_SECRET') || ''
    } else {
      expected =
        $secrets.get('PMAIS_NEXO_SERVICE_SECRET') || $secrets.get('AC_WEBHOOK_SECRET') || ''
    }
  } catch (_) {}
  var provided =
    e.request.header.get('x-pmais-nexo-service-secret') ||
    e.request.header.get('x-pmais-skip-bridge-secret') ||
    ''
  if (!expected || provided !== expected) return e.forbiddenError('NEXO_CONSULTA_FORBIDDEN')

  var permitidas = {
    resumo_pipeline: true,
    negocio_por_id: true,
    propostas_sem_retorno: true,
    followups_vencidos: true,
    aprendizados_comerciais: true,
    aprendizados_whatsapp_comercial: true,
    ipcp_gerencial: true,
    ipcp_historico_diario: true,
    ipcp_revisoes_pendentes: true,
  }
  if (!permitidas[tipo])
    return e.json(400, { error: 'TIPO_CONSULTA_INVALIDO', permitidas: Object.keys(permitidas) })

  if (tipo === 'ipcp_historico_diario') return consultaIpcpHistoricoDiario(body)
  if (tipo === 'ipcp_gerencial') return consultaIpcpGerencial(body)
  if (tipo === 'ipcp_revisoes_pendentes') return consultaRevisoesIpcpPendentes()
  if (tipo === 'aprendizados_whatsapp_comercial') return consultaAprendizadosWhatsappComercial(body)

  if (tipo === 'negocio_por_id') {
    var id = String(body.id_negocio || body.external_id || '').trim()
    if (!id) return e.json(400, { error: 'ID_NEGOCIO_OBRIGATORIO' })
    var negocio = null
    try {
      var vinculos = $app.findRecordsByFilter(
        'com_vinculos_externos',
        "collection_name = 'com_negocios' && external_id = '" +
          esc(id) +
          "' && sistema_origem = 'activecampaign' && external_type = 'business'",
        '-created',
        1,
        0,
      )
      if (vinculos.length)
        negocio = $app.findRecordById('com_negocios', vinculos[0].getString('record_id'))
    } catch (_) {}
    if (!negocio) {
      try {
        negocio = $app.findFirstRecordByFilter(
          'com_negocios',
          "oe_numero = '" + esc(id) + "' || id = '" + esc(id) + "'",
        )
      } catch (_) {}
    }
    if (!negocio) return e.json(404, { error: 'NEGOCIO_NAO_ENCONTRADO' })
    return resposta(tipo, { negocio: resumoNegocio(negocio) })
  }

  var filtro = filtroPeriodo(body)
  if (tipo === 'propostas_sem_retorno') filtro += " && resultado = ''"
  if (tipo === 'followups_vencidos')
    filtro += " && resultado = '' && proxima_acao_em < '" + hojeRecife() + " 03:00:00.000Z'"

  var rows = []
  try {
    rows = $app.findRecordsByFilter('com_negocios', filtro, '-updated', 80, 0)
  } catch (err) {
    return e.json(500, { error: 'NEXO_CONSULTA_APP_FALHA', message: String(err).substring(0, 180) })
  }

  var resumo = {
    total_lido: rows.length,
    abertos: 0,
    ganhos: 0,
    perdidos_ou_desqualificados: 0,
    em_qualificacao: 0,
    valor_total_formatado: 'R$ 0,00',
  }
  var totalCentavos = 0
  var itens = []
  for (var i = 0; i < rows.length; i++) {
    var r = resumoNegocio(rows[i])
    totalCentavos += r.valor_centavos || 0
    if (r.resultado === 'ganho') resumo.ganhos++
    else if (r.resultado) resumo.perdidos_ou_desqualificados++
    else resumo.abertos++
    if (r.etapa === 'prospects' && (r.qualificacao === 'pendente' || !r.qualificacao))
      resumo.em_qualificacao++
    if (tipo !== 'resumo_pipeline' && itens.length < 15) itens.push(r)
  }
  resumo.valor_total_formatado = moneyCentavos(totalCentavos)

  if (tipo === 'aprendizados_comerciais') {
    return resposta(tipo, {
      resumo: resumo,
      leitura:
        'Base liberada para leitura histórica do Nexo, incluindo ganhos, perdas/desqualificações e qualificação quando existirem no escopo consultado.',
      itens: itens,
    })
  }

  return resposta(tipo, { resumo: resumo, itens: itens })
})

// Leitura restrita do piloto assistido, separada das rotas operacionais de consulta.
routerAdd(
  'GET',
  '/backend/v1/nexo/piloto-comercial/whatsapp/lote',
  (e) => {
    e.response.header().set('X-Nexo-Pilot-Revision', 'locator-v2')
    return e.noContent(503)
  },
  new Middleware((e) => {
    const path = '/backend/v1/nexo/piloto-comercial/whatsapp/lote'
    const day = 86400
    const maxScan = 1200
    const req = e.request
    e.response.header().set('Cache-Control', 'no-store')
    e.response.header().set('X-Nexo-Pilot-Revision', 'locator-v2')
    const invalid = () => e.noContent(400)
    const deny = () => e.noContent(401)
    const unavailable = () => e.noContent(503)
    const epoch = /^[1-9][0-9]{9}$/
    const hex = /^[0-9a-f]{64}$/

    try {
      if (req.method !== 'GET' || req.requestURI !== path || req.contentLength !== 0 ||
          (req.transferEncoding && req.transferEncoding.length)) return invalid()
      const values = (name) => req.header.values(name)
      if (['Authorization', 'Cookie', 'X-Nexo-Business', 'X-HTTP-Method-Override',
        'X-Method-Override', 'X-HTTP-Method'].some(name => values(name).length)) return deny()
      const timestamps = values('X-Nexo-Timestamp')
      const signatures = values('X-Nexo-Signature')
      const starts = values('X-Nexo-From')
      const ends = values('X-Nexo-To')
      const offsets = values('X-Nexo-Offset')
      if (timestamps.length !== 1 || signatures.length !== 1 || !epoch.test(timestamps[0]) ||
          !hex.test(signatures[0])) return deny()
      const now = Math.floor(Date.now() / 1000)
      if (Math.abs(now - Number(timestamps[0])) > 60) return deny()
      const explicit = starts.length !== 0 || ends.length !== 0
      if ((explicit && (starts.length !== 1 || ends.length !== 1 || !epoch.test(starts[0]) ||
          !epoch.test(ends[0]))) || (offsets.length && (!explicit || offsets.length !== 1 ||
          !/^(0|[1-9][0-9]{0,3})$/.test(offsets[0])))) return invalid()

      const key = $secrets.get('NEXO_WHATSAPP_PILOTO_CONTEXT_KEY')
      const scope = $secrets.get('NEXO_WHATSAPP_PILOTO_SCOPE')
      if (typeof key !== 'string' || !hex.test(key) || typeof scope !== 'string') return unavailable()
      const grant = /^([1-9][0-9]{9}):(0|[1-9][0-9]{9})$/.exec(scope)
      if (!grant) return unavailable()
      const grantStart = Number(grant[1])
      const grantEnd = Number(grant[2])
      const persistent = grantEnd === 0
      if (grantStart > now || (!persistent && (grantEnd <= now || grantEnd - grantStart > 7 * day)))
        return unavailable()
      const wire = ['nexo-whatsapp-piloto-contextual-v1', 'GET', path, scope, timestamps[0],
        starts[0] || '', ends[0] || '', offsets[0] || ''].join('\n')
      if (!$security.equal($security.hs256(wire, key), signatures[0])) return deny()
      if (persistent && !explicit) return invalid()

      const previousWeekday = (at) => {
        let start = Math.floor((at - 10800) / day) * day + 10800 - day
        while ([0, 6].indexOf(new Date((start - 10800) * 1000).getUTCDay()) >= 0) start -= day
        return start
      }
      // Persistent access starts at the configured floor, not at the preceding weekday.
      const earliest = persistent ? grantStart : previousWeekday(grantStart)
      let from = Number(starts[0])
      let to = Number(ends[0])
      if (!explicit) {
        from = previousWeekday(now)
        to = from + day
      }
      const offset = Number(offsets[0] || 0)
      if (from < earliest || from < now - 4 * day || to > now || to <= from || to - from > day || offset >= maxScan)
        return invalid()
      const stamp = (n) => new Date(n * 1000).toISOString().replace('T', ' ')
      const rowCap = Math.min(120, maxScan - offset)
      const rows = arrayOf(new DynamicModel({
        row_id: '', business_id: '', moment: '', direction: '', disposition: '', texto: '', reason: 0, external_id: '',
      }))

      // One statement/snapshot. Capture drives the page; ledger team is never authority.
      // Ledger, when trustworthy, corroborates older turns; contradictory evidence vetoes.
      $app.db().newQuery(`
        WITH page AS (
          SELECT id, provider, instance_name, owner, message_id, chat_id, evento_id,
                 message_at, received_at, direcao, message_type, media_type
          FROM com_whatsapp_mensagens
          WHERE provider = 'uazapi' AND is_group = 0 AND status = 'capturada'
            AND message_at >= {:start} AND message_at < {:end}
          ORDER BY message_at, id LIMIT {:limit} OFFSET {:offset}
        ), event_use AS (
          SELECT evento_id, count(*) AS n FROM com_whatsapp_mensagens
          WHERE evento_id <> '' AND evento_id IN (SELECT evento_id FROM page)
          GROUP BY evento_id
        ), ledger AS (
          SELECT evidencia_ref, occurred_at, count(*) AS n,
            max(coalesce(negocio_id, '')) AS business_id,
            max(coalesce(equipe_id, '')) AS team_id,
            max(coalesce(origem, '')) AS origin,
            max(CASE WHEN status IN ('novo', 'promovido') AND retencao = 'operacional'
              AND tipo_evento = 'mensagem' THEN 0 ELSE 1 END) AS unsafe,
            max(CASE WHEN status IN ('novo', 'promovido') AND retencao = 'operacional'
              AND tipo_evento = 'mensagem_midia' THEN 1 ELSE 0 END) AS media_kind
          FROM com_ledger_comercial
          WHERE fonte = 'whatsapp_uazapi' AND occurred_at >= {:start} AND occurred_at < {:end}
            AND evidencia_ref IN (SELECT evento_id FROM page)
          GROUP BY evidencia_ref, occurred_at
        ), reasons AS (
          SELECT m.id, b.id AS business_id, m.message_at, m.direcao,
            CASE
              WHEN v.id IS NULL OR b.id IS NULL THEN 1
              WHEN t.id IS NULL THEN 2
              WHEN t.slug IS NOT 'comercial' OR t.ativo IS NOT 1 THEN 3
              WHEN w.id IS NULL OR event_use.n IS NOT 1 OR coalesce(m.message_id, '') = ''
                OR coalesce(m.chat_id, '') = '' OR coalesce(m.owner, '') = ''
                OR coalesce(m.instance_name, '') = '' OR coalesce(m.direcao, '') NOT IN ('recebida','enviada_operadora')
                OR strftime('%Y-%m-%d %H:%M:%fZ', m.message_at) IS NOT m.message_at
                OR strftime('%Y-%m-%d %H:%M:%fZ', m.received_at) IS NOT m.received_at
                OR coalesce(m.received_at, '') = ''
                OR EXISTS (SELECT 1 FROM com_whatsapp_mensagens a WHERE a.id <> m.id
                  AND a.message_id = m.message_id AND a.provider = m.provider
                  AND a.instance_name = m.instance_name AND a.owner = m.owner) THEN 4
              WHEN coalesce(lower(m.message_type), '') NOT IN ('text','conversation','extendedtextmessage')
                OR coalesce(lower(m.media_type), '?') NOT IN ('','text','conversation')
                OR coalesce(lower(w.media_type), '?') NOT IN ('','text','conversation')
                OR EXISTS (SELECT 1 FROM com_whatsapp_midias x WHERE x.message_id = m.message_id
                  AND x.provider = m.provider AND x.instance_name = m.instance_name
                  AND x.owner = m.owner) THEN 5
              -- The captured ledger, not a mutable link timestamp, attests business/team at ingestion.
              WHEN l.n = 1 AND l.business_id = b.id AND l.team_id = t.id
                AND l.origin = CASE WHEN m.direcao = 'recebida' THEN 'cliente_ou_contato' ELSE 'operadora_comercial' END
                THEN CASE
                  WHEN l.unsafe = 0 THEN 0
                  -- Uazapi can label text as media in the ledger. Require compatible source types,
                  -- no stored media (above) and real bounded text, without updating the ledger.
                  WHEN l.media_kind = 1 AND EXISTS (SELECT 1 FROM com_whatsapp_mensagens s
                    WHERE s.id = m.id AND typeof(s.texto) = 'text'
                      AND length(CAST(s.texto AS BLOB)) BETWEEN 1 AND 512 AND instr(s.texto, char(0)) = 0
                      AND trim(s.texto, char(9,10,11,12,13,32)) <> '') THEN 0
                  ELSE 6 END
              ELSE 6
            END AS reason
          FROM page m
          LEFT JOIN event_use ON event_use.evento_id = m.evento_id
          LEFT JOIN com_whatsapp_eventos w ON w.id = m.evento_id AND w.provider = m.provider
            AND w.instance_name = m.instance_name AND w.owner = m.owner AND w.message_id = m.message_id
            AND w.event_type = 'messages' AND w.status = 'recebido' AND w.is_group = 0
            AND w.received_at = m.received_at AND w.from_me = (m.direcao = 'enviada_operadora')
          LEFT JOIN com_whatsapp_vinculos v ON v.provider = m.provider AND v.instance_name = m.instance_name
            AND v.owner = m.owner AND v.chat_id = m.chat_id
            AND v.status IN ('vinculado_manual','vinculado_automatico','vinculado')
            AND CASE WHEN json_valid(v.negocio_ids) THEN json_type(v.negocio_ids) = 'array'
              AND json_array_length(v.negocio_ids) = 1
              AND json_extract(v.negocio_ids, '$[0]') = v.negocio_id ELSE 0 END
            AND NOT EXISTS (SELECT 1 FROM com_whatsapp_vinculos a WHERE a.id <> v.id
              AND a.provider = m.provider AND a.instance_name = m.instance_name
              AND a.owner = m.owner AND a.chat_id = m.chat_id)
          LEFT JOIN com_negocios b ON b.id = v.negocio_id AND b.id <> ''
          LEFT JOIN com_equipes t ON t.id = b.equipe_id
          LEFT JOIN ledger l ON l.evidencia_ref = w.id AND l.occurred_at = m.message_at
        ), decisions AS (
          SELECT *, CASE reason WHEN 0 THEN 'eligible' WHEN 3 THEN 'outside'
            WHEN 5 THEN 'unsupported' ELSE 'pending' END AS disposition
          FROM reasons
        )
        SELECT d.id AS row_id, CASE WHEN disposition = 'eligible' THEN business_id ELSE '' END AS business_id,
          CASE WHEN disposition = 'eligible' THEN d.message_at ELSE '' END AS moment,
          CASE WHEN disposition = 'eligible' THEN d.direcao ELSE '' END AS direction, disposition, d.reason,
          CASE WHEN disposition = 'eligible' AND typeof(src.texto) = 'text'
            AND length(CAST(src.texto AS BLOB)) BETWEEN 1 AND 512 AND instr(src.texto, char(0)) = 0
            THEN src.texto ELSE '' END AS texto,
          -- Match the reviewer lookup in reverse, without a collection filter.
          CASE WHEN disposition = 'eligible' THEN coalesce((
            SELECT max(v.external_id) FROM com_vinculos_externos v
            WHERE v.collection_name = 'com_negocios' AND v.record_id = d.business_id
              AND v.sistema_origem = 'activecampaign' AND v.external_type = 'business'
              AND typeof(v.external_id) = 'text' AND length(v.external_id) BETWEEN 1 AND 20
              AND instr(v.external_id, char(0)) = 0 AND v.external_id GLOB '[1-9]*'
              AND v.external_id NOT GLOB '*[^0-9]*'
            HAVING count(*) = 1 AND max((
              SELECT count(*) FROM com_vinculos_externos r
              WHERE r.sistema_origem = 'activecampaign' AND r.external_type = 'business'
                AND r.external_id = v.external_id
            )) = 1
          ), '') ELSE '' END AS external_id
        FROM decisions d LEFT JOIN com_whatsapp_mensagens src ON src.id = d.id AND d.disposition = 'eligible'
        ORDER BY d.message_at, d.id
      `).bind({ start: stamp(from), end: stamp(to), limit: rowCap + 1, offset }).all(rows)

      const groups = []
      const locators = []
      const seen = Object.create(null)
      // Scope-specific pseudonyms, stable across pages in this grant only.
      const ref = (kind, id) => $security.hs256(['nexo-whatsapp-piloto-ref-v1', scope, kind, id].join('\n'), key)
      let scanned = 0
      let pending = 0
      let omitted = 0
      const bytes = (s) => encodeURIComponent(s).replace(/%[A-Fa-f0-9]{2}/g, 'x').length
      const maxBytes = 8192
      const envelope = (count) => {
        const more = count < rows.length
        const next = offset + count
        return { contract: 'nexo_whatsapp_piloto_contextual_v1', window: { from, to }, coverage: 'partial',
          page: { offset, scanned: count, pending, omitted,
            status: !more ? 'end_of_scan' : (next >= maxScan ? 'scan_cap' : 'more'),
            next_offset: more && next < maxScan ? next : null }, groups }
      }
      for (; scanned < Math.min(rows.length, rowCap); scanned++) {
        const row = rows[scanned]
        if (row.disposition === 'outside') continue
        if (row.disposition === 'pending' || row.disposition === 'unsupported') { pending++; continue }
        if (row.disposition !== 'eligible') return unavailable()
        if (!row.business_id || !row.row_id || !row.moment ||
            (row.direction !== 'recebida' && row.direction !== 'enviada_operadora')) return unavailable()
        const text = row.texto
        // Reject the whole turn rather than redact or clip it. Pattern checks are defense in depth only.
        let short = false
        if (typeof text === 'string' && text.length <= 512 && text.trim() &&
            !/[\x00-\x09\x0b-\x1f\x7f-\x9f\ufffd\u202a-\u202e\u2066-\u2069]|https?:\/\/|www\.|\b(?:password|senha|api[_ -]?key|token|secret|segredo)\s*[:=]|\bbearer\s+|-----BEGIN /i.test(text)) {
          try { short = bytes(text) <= 512 } catch (_) { /* invalid Unicode */ }
        }
        if (!short) { omitted++; continue }
        let group = seen[row.business_id]
        const fresh = !group
        if (fresh) {
          if (groups.length === 3) break
          group = { ref: ref('business', row.business_id), turns: [] }
          seen[row.business_id] = group
          groups.push(group)
        }
        if (group.turns.length === 8) break
        group.turns.push({
          ref: ref('turn', row.row_id),
          at: row.moment.replace(' ', 'T'),
          role: row.direction === 'recebida' ? 'cliente' : 'operadora',
          text,
        })
        // Keep a little room for aggregate counters/status as the scan advances.
        if (bytes(JSON.stringify(envelope(scanned + 1))) > maxBytes - 64) {
          group.turns.pop()
          if (fresh) groups.pop()
          break
        }
        if (fresh && typeof row.external_id === 'string' && /^[1-9][0-9]{0,19}$/.test(row.external_id)) {
          locators.push(group.ref + ':' + row.external_id)
        }
      }
      const output = JSON.stringify(envelope(scanned))
      if (bytes(output) > maxBytes) return unavailable()
      // Durable observer is metadata-only by server policy, regardless of caller.
      if (persistent) {
        e.response.header().set('X-Nexo-Movement', locators.length > 0 ? '1' : '0')
        return e.noContent(204)
      }
      if (!persistent && Date.now() >= grantEnd * 1000) return unavailable()
      // No payload when the page offered no context and had denied/unverified rows.
      // 204 is a lacuna, not an end-of-scan or a permission to fall back.
      if (groups.length === 0 && scanned > omitted) {
        const counts = [0, 0, 0, 0, 0, 0, 0, 0]
        for (let i = 0; i < scanned; i++) {
          if (rows[i].disposition === 'eligible') continue
          const reason = rows[i].reason
          if (!Number.isInteger(reason) || reason < 1 || reason > 7) return unavailable()
          counts[reason]++
        }
        const headers = e.response.header()
        headers.set('X-Nexo-Diag-Link', String(counts[1]))
        headers.set('X-Nexo-Diag-Team', String(counts[2] + counts[3]))
        headers.set('X-Nexo-Diag-Event', String(counts[4]))
        headers.set('X-Nexo-Diag-Source-Media', String(counts[5]))
        headers.set('X-Nexo-Diag-Ledger', String(counts[6]))
        headers.set('X-Nexo-Diag-Ledger-Media-Text', String(counts[7]))
        headers.set('X-Nexo-Diag-Omitted', String(omitted))
        return e.noContent(204)
      }
      e.response.header().set('Content-Type', 'application/json; charset=utf-8')
      if (locators.length) e.response.header().set('X-Nexo-App-Locators', locators.sort().join(','))
      return e.string(200, output)
    } catch (_) { return unavailable() }
  }, -100000),
)
