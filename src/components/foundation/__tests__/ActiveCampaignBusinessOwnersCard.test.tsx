import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import Foundation from '@/pages/Foundation'
import { ActiveCampaignBusinessOwnersCard } from '../ActiveCampaignBusinessOwnersCard'

vi.mock('@/lib/pocketbase/client', () => ({ default: { send: vi.fn() } }))
vi.mock('@/components/foundation/ActiveCampaignDealUrlCard', () => ({ ActiveCampaignDealUrlCard: () => null }))
vi.mock('@/components/foundation/ActiveCampaignReconciliationCard', () => ({ ActiveCampaignReconciliationCard: () => null }))
const { admin } = vi.hoisted(() => ({ admin: vi.fn() }))
vi.mock('@/hooks/use-is-superadmin', () => ({ useIsSuperAdmin: admin }))

const path = '/backend/v1/admin/activecampaign/business-owners'
const response = {
  mappings: [
    { code: 'Vendedor 12', user_id: 'id-ana' },
    { code: 'Vendedor 13', user_id: 'id-bruno' },
    { code: 'Vendedor 14', user_id: 'id-ausente' },
  ],
  users: [
    { id: 'id-ana', name: 'Ana', active: true },
    { id: 'id-bruno', name: 'Bruno', active: false },
    { id: 'id-clara', name: 'Clara', active: true },
  ],
}
const send = vi.mocked(pb.send)

beforeEach(() => {
  send.mockReset().mockResolvedValue(response)
})

describe('Vínculos do campo Responsável do ActiveCampaign', () => {
  it('só monta o card na integração quando o acesso de SuperAdmin está confirmado', async () => {
    const page = () => (
      <MemoryRouter initialEntries={['/foundation?tab=integracao']}>
        <Foundation />
      </MemoryRouter>
    )
    admin.mockReturnValue({ isSuperAdmin: false, loading: false })
    const { rerender } = render(page())
    expect(screen.queryByText('Vínculos do campo Responsável')).not.toBeInTheDocument()
    admin.mockReturnValue({ isSuperAdmin: true, loading: true })
    rerender(page())
    expect(screen.queryByText('Vínculos do campo Responsável')).not.toBeInTheDocument()
    expect(send).not.toHaveBeenCalled()
    admin.mockReturnValue({ isSuperAdmin: true, loading: false })
    rerender(page())
    expect(await screen.findByText('Vínculos do campo Responsável')).toBeVisible()
    expect(await screen.findByRole('table')).toBeVisible()
  })

  it('lista os vínculos por nome, distinguindo contas inativas e não encontradas', async () => {
    render(<ActiveCampaignBusinessOwnersCard />)

    const table = await screen.findByRole('table')
    expect(within(table).getByRole('row', { name: /Vendedor 12.*Ana/ })).toBeVisible()
    expect(within(table).getByRole('row', { name: /Vendedor 13.*Bruno.*inativo/i })).toBeVisible()
    expect(within(table).getByRole('row', { name: /Vendedor 14.*Usuário não encontrado/ })).toBeVisible()
    expect(table).not.toHaveTextContent(/id-(ana|bruno|ausente)/)
    expect(send).toHaveBeenCalledExactlyOnceWith(path, { method: 'GET' })
  })

  it('mostra a opção antiga e seu usuário sem oferecer edição quando a API sinaliza revisão técnica', async () => {
    send.mockResolvedValueOnce({
      ...response,
      mappings: [...response.mappings, { code: 'Vendedor / 15', user_id: 'id-clara', editable: false }],
    })
    render(<ActiveCampaignBusinessOwnersCard />)

    const row = await screen.findByRole('row', { name: /Vendedor \/ 15.*Clara/ })
    expect(row).toBeVisible()
    expect(within(row).getByText(/opção antiga.*revisão técnica/i)).toBeVisible()
    expect(within(row).queryByRole('button', { name: /editar/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Editar vínculo de Vendedor 12' })).toBeEnabled()
    expect(send).toHaveBeenCalledExactlyOnceWith(path, { method: 'GET' })
  })

  it('cria um vínculo com uma conta ativa e atualiza a lista após o sucesso', async () => {
    const mapping = { code: 'Véndedor 15-A.', user_id: 'id-clara' }
    send.mockResolvedValueOnce(response).mockResolvedValueOnce(mapping).mockResolvedValueOnce({
      ...response, mappings: [...response.mappings, mapping],
    })
    render(<ActiveCampaignBusinessOwnersCard />)
    const code = await screen.findByRole('textbox', { name: /opção do campo responsável/i })
    expect(code).toHaveAccessibleDescription(/exatamente como.*ActiveCampaign/i)
    expect(code).toHaveAttribute('maxlength', '120')
    const user = screen.getByRole('combobox', { name: /usuário no aplicativo/i })
    expect(within(user).queryByRole('option', { name: /Bruno/ })).not.toBeInTheDocument()
    fireEvent.change(code, { target: { value: mapping.code } })
    fireEvent.change(user, { target: { value: mapping.user_id } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar vínculo' }))

    expect(await screen.findByRole('row', { name: /Véndedor 15-A.*Clara/ })).toBeVisible()
    expect(send).toHaveBeenNthCalledWith(2, path, {
      method: 'POST',
      body: JSON.stringify({ ...mapping, expected_user_id: '' }),
      headers: { 'Content-Type': 'application/json' },
    })
    expect(send).toHaveBeenNthCalledWith(3, path, { method: 'GET' })
    expect(screen.getByText('Vínculo criado.')).toBeVisible()
  })

  it('só troca o usuário de uma opção existente após confirmação explícita', async () => {
    const mapping = { code: 'Vendedor 12', user_id: 'id-clara' }
    send.mockResolvedValueOnce(response).mockResolvedValueOnce(mapping).mockResolvedValueOnce({
      ...response, mappings: [mapping, ...response.mappings.slice(1)],
    })
    render(<ActiveCampaignBusinessOwnersCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Editar vínculo de Vendedor 12' }))
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reatribuir vínculo' })).toBeDisabled()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'id-clara' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reatribuir vínculo' }))
    let confirmation = screen.getByRole('alertdialog')
    expect(confirmation).toHaveTextContent(/Vendedor 12.*Ana.*Clara/)
    expect(send).toHaveBeenCalledTimes(1)
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Cancelar' }))
    expect(send).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Reatribuir vínculo' }))
    confirmation = screen.getByRole('alertdialog')
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Confirmar reatribuição' }))

    expect(await screen.findByRole('row', { name: /Vendedor 12.*Clara/ })).toBeVisible()
    expect(send).toHaveBeenNthCalledWith(2, path, {
      method: 'POST',
      body: JSON.stringify({ ...mapping, expected_user_id: 'id-ana' }),
      headers: { 'Content-Type': 'application/json' },
    })
    expect(send).toHaveBeenCalledTimes(3)
  })

  it('bloqueia a edição desatualizada até atualizar e exige nova confirmação', async () => {
    send.mockResolvedValueOnce(response)
      .mockRejectedValueOnce({ status: 409, response: { error: 'VINCULO_DESATUALIZADO' } })
      .mockResolvedValueOnce({
        ...response, mappings: [{ code: 'Vendedor 12', user_id: 'id-clara' }, ...response.mappings.slice(1)],
      })
    render(<ActiveCampaignBusinessOwnersCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Editar vínculo de Vendedor 12' }))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'id-clara' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reatribuir vínculo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar reatribuição' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/alterado desde a última consulta/)
    expect(screen.getByRole('row', { name: /Vendedor 12.*Ana/ })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Editar vínculo de Vendedor 12' })).toBeDisabled()
    expect(screen.queryByText('Vínculo reatribuído.')).not.toBeInTheDocument()
    expect(send).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar lista' }))
    expect(await screen.findByRole('row', { name: /Vendedor 12.*Clara/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Reatribuir vínculo' })).not.toBeInTheDocument()
    expect(send).toHaveBeenNthCalledWith(3, path, { method: 'GET' })
  })

  it('explica a recusa por opção antiga e fecha a edição sem confirmar a alteração', async () => {
    send.mockResolvedValueOnce(response)
      .mockRejectedValueOnce({ status: 409, response: { error: 'VINCULO_LEGADO' } })
    render(<ActiveCampaignBusinessOwnersCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Editar vínculo de Vendedor 12' }))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'id-clara' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reatribuir vínculo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar reatribuição' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/opção antiga.*revisão técnica/i)
    expect(screen.getByRole('row', { name: /Vendedor 12.*Ana/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Reatribuir vínculo' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Atualizar lista' })).toBeEnabled()
    expect(screen.queryByText('Vínculo reatribuído.')).not.toBeInTheDocument()
    expect(send).toHaveBeenCalledTimes(2)
  })

  it.each([
    [409, 'VINCULO_JA_EXISTE', /já tem um vínculo/],
    [400, 'RESPONSAVEL_INVALIDO', /até 120 caracteres/],
    [400, 'USUARIO_INVALIDO', /não está mais disponível/],
  ] as const)('orienta em caso de recusa %s %s sem alterar a lista', async (status, error, message) => {
    send.mockResolvedValueOnce(response).mockRejectedValueOnce({ status, data: { error } })
    render(<ActiveCampaignBusinessOwnersCard />)
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'Vendedor 16' } })
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'id-clara' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar vínculo' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.queryByRole('row', { name: /Vendedor 16/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Vínculo criado.')).not.toBeInTheDocument()
    expect(send).toHaveBeenCalledTimes(2)
  })

  it.each(['Vendedor / 15', 'a'.repeat(121), '   '])('recusa opção inválida sem enviar POST (%s)', async (value) => {
    render(<ActiveCampaignBusinessOwnersCard />)
    fireEvent.change(await screen.findByRole('textbox'), { target: { value } })
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'id-clara' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar vínculo' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/até 120 caracteres/)
    expect(send).toHaveBeenCalledTimes(1)
  })
})
