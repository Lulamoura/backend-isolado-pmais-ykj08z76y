import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Fechamentos from '@/pages/Fechamentos'

const { send } = vi.hoisted(() => ({ send: vi.fn() }))
vi.mock('@/lib/pocketbase/client', () => ({ default: { send } }))
vi.mock('@/hooks/use-is-superadmin', () => ({
  useIsSuperAdmin: () => ({ perfilSlug: 'gestor-comercial' }),
}))
vi.mock('@/components/CommercialContextCard', () => ({ CommercialContextCard: () => null }))
vi.mock('@/components/CommercialFilters', () => ({ CommercialFilters: () => null }))
vi.mock('@/components/NexoBusinessActions', () => ({ NexoBusinessActions: () => null }))

const url = 'https://crm.example.test/app/deals/123'
const item = {
  negocio: { id: 'fixture', titulo: 'Negócio de teste', resultado: 'perdido', updated: 'rev1' },
  contexto: { activecampaign_url: url },
  agenda: { id: 'agenda-fixture', estado: 'ativa', data_alvo: '2027-07-05 00:00:00.000Z' },
}
const recoveryPath = '/fechamentos?recuperacao=acionavel'
const warning = /Alterar só a Data de Ação ou a nota não muda esta fila/iu

function open(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Fechamentos />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  send.mockReset().mockResolvedValue({ itens: [item] })
})

describe('orientação para reagendar recuperação', () => {
  it('identifica a data e explica o campo correto junto ao link, sem escrever no CRM', async () => {
    open(recoveryPath)
    const link = await screen.findByRole('link', { name: /recuperar no activecampaign/i })
    expect(link).toHaveAttribute('href', url)
    expect(link).toHaveAccessibleDescription(/Data de Recuperação Comercial.*Data de Ação.*nota/iu)
    expect(screen.getByText('Data de Recuperação Comercial: 05/07/2027')).toBeVisible()
    expect(screen.getByText(warning)).toBeVisible()
    expect(send).toHaveBeenCalledExactlyOnceWith('/backend/v1/fechamentos/fila', {
      method: 'GET',
      query: { recuperacao: 'acionavel', status: 'perdido' },
    })
  })

  it('não exibe aviso de edição no CRM quando o card não tem vínculo', async () => {
    send.mockResolvedValueOnce({ itens: [{ ...item, contexto: { activecampaign_url: null } }] })
    open(recoveryPath)
    expect(await screen.findByRole('button', { name: /sem vínculo no CRM/i })).toBeDisabled()
    expect(screen.queryByText(warning)).not.toBeInTheDocument()
  })

  it('mantém a ação de descarte e sua justificativa', async () => {
    send
      .mockResolvedValueOnce({ itens: [item] })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ itens: [] })
    open(recoveryPath)
    const discard = await screen.findByRole('button', { name: /descartar recuperação/i })
    expect(discard).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Justificativa para não recuperar'), {
      target: { value: 'Sem nova tentativa' },
    })
    fireEvent.click(discard)
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('/backend/v1/fechamentos/recuperacao/descartar', {
        method: 'POST',
        body: expect.objectContaining({
          agenda_id: 'agenda-fixture',
          justificativa: 'Sem nova tentativa',
        }),
      }),
    )
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: /descartar recuperação/i }),
      ).not.toBeInTheDocument(),
    )
  })

  it('não exibe o aviso na tela geral de fechamentos', async () => {
    open('/fechamentos')
    await screen.findByRole('link', { name: /recuperar no activecampaign/i })
    expect(screen.queryByText(warning)).not.toBeInTheDocument()
  })
})
