import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import pb from '@/lib/pocketbase/client'

const PATH = '/backend/v1/admin/activecampaign/business-owners'
const MAX_CODE_LENGTH = 120
const INVALID_CODE = 'Digite a opção do campo Responsável com até 120 caracteres. Use apenas letras, acentos, números, espaços, pontos e hífens.'
const LEGACY_OPTION = 'Esta opção antiga precisa de revisão técnica e não pode ser editada aqui.'
type Mapping = { code: string; user_id: string; editable?: boolean }
type User = { id: string; name: string; active: boolean }
type BusinessOwners = { mappings: Mapping[]; users: User[] }

function userLabel(user?: User) {
  if (!user) return 'Usuário não encontrado'
  return `${user.name}${user.active ? '' : ' (inativo)'}`
}

export function ActiveCampaignBusinessOwnersCard() {
  const [data, setData] = useState<BusinessOwners | null>(null)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [needsRefresh, setNeedsRefresh] = useState(false)
  const [code, setCode] = useState('')
  const [userId, setUserId] = useState('')
  const [editing, setEditing] = useState<Mapping | null>(null)
  const userSelect = useRef<HTMLSelectElement>(null)
  const id = useId()

  useEffect(() => {
    let canceled = false
    void pb.send<BusinessOwners>(PATH, { method: 'GET' }).then(
      (result) => {
        if (canceled) return
        setData(result)
        setLoading(false)
      },
      () => {
        if (canceled) return
        setData(null)
        setError('Não foi possível carregar os vínculos. Tente atualizar a lista.')
        setLoading(false)
      },
    )
    return () => { canceled = true }
  }, [revision])

  useEffect(() => {
    if (editing) userSelect.current?.focus()
  }, [editing])

  const users = new Map(data?.users.map((user) => [user.id, user]))
  const activeUsers = data?.users.filter((user) => user.active) ?? []
  const disabled = loading || saving || needsRefresh || activeUsers.length === 0

  const refresh = () => {
    setError('')
    setNeedsRefresh(false)
    setLoading(true)
    setRevision((current) => current + 1)
  }

  const clearForm = () => {
    setEditing(null)
    setCode('')
    setUserId('')
  }

  const save = async (mappingCode: string, expectedUserId: string) => {
    if (disabled || !users.get(userId)?.active || userId === expectedUserId) return
    setError('')
    setSuccess('')
    setSaving(true)
    try {
      await pb.send<Mapping>(PATH, {
        method: 'POST',
        body: JSON.stringify({ code: mappingCode, user_id: userId, expected_user_id: expectedUserId }),
        headers: { 'Content-Type': 'application/json' },
      })
      clearForm()
      setSuccess(expectedUserId ? 'Vínculo reatribuído.' : 'Vínculo criado.')
      refresh()
    } catch (error) {
      const failure = error as { status?: number; response?: { error?: string }; data?: { error?: string } } | null
      const reason = failure?.response?.error ?? failure?.data?.error
      if (reason === 'RESPONSAVEL_INVALIDO') {
        setError(expectedUserId
          ? 'Esta opção existente tem um formato que não permite reatribuição.'
          : INVALID_CODE)
      } else {
        // Do not retry a conflict or an unconfirmed write against an old snapshot.
        clearForm()
        setNeedsRefresh(true)
        if (reason === 'VINCULO_LEGADO') {
          setError(`${LEGACY_OPTION} Atualize a lista.`)
        } else if (reason === 'VINCULO_JA_EXISTE') {
          setError('Essa opção já tem um vínculo. Atualize a lista para consultar ou editar o vínculo existente.')
        } else if (reason === 'VINCULO_DESATUALIZADO' || failure?.status === 409) {
          setError('O vínculo foi alterado desde a última consulta. Atualize a lista e confira o usuário atual antes de editar novamente.')
        } else if (reason === 'USUARIO_INVALIDO') {
          setError('Esse usuário não está mais disponível para o vínculo. Atualize a lista e selecione um usuário ativo.')
        } else {
          setError('Não foi possível confirmar a gravação do vínculo. Atualize a lista antes de tentar novamente.')
        }
      }
    } finally {
      setSaving(false)
    }
  }

  const create = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (editing || disabled) return
    setError('')
    setSuccess('')
    if (code.length > MAX_CODE_LENGTH || !code.trim() || /[^\p{L}\p{M}\p{Nd} .-]/u.test(code)) {
      setError(INVALID_CODE)
      return
    }
    if (!users.get(userId)?.active) {
      setError('Selecione um usuário ativo do aplicativo.')
      return
    }
    void save(code, '')
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Vínculos do campo Responsável</CardTitle>
        <CardDescription>
          Associe as opções do campo personalizado Responsável do ActiveCampaign a usuários do
          aplicativo. Isso não altera o proprietário nativo do CRM nem os negócios existentes e
          não inicia uma sincronização.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {success && <p role="status" className="text-sm">{success}</p>}
        {loading && <p role="status" className="text-sm">Carregando vínculos…</p>}
        {saving && <p role="status" className="text-sm">Salvando vínculo…</p>}
        {(!data || needsRefresh) && !loading && (
          <Button type="button" variant="outline" onClick={refresh}>Atualizar lista</Button>
        )}
        {data && (data.mappings.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum vínculo cadastrado.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Opção no ActiveCampaign</TableHead>
                <TableHead>Usuário no aplicativo</TableHead>
                <TableHead>Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.mappings.map((mapping) => (
                <TableRow key={mapping.code}>
                  <TableCell className="break-words">{mapping.code}</TableCell>
                  <TableCell>{userLabel(users.get(mapping.user_id))}</TableCell>
                  <TableCell>
                    {mapping.editable === false ? (
                      <span className="text-sm text-muted-foreground">{LEGACY_OPTION}</span>
                    ) : (
                      <Button type="button" variant="outline" size="sm" disabled={disabled}
                        aria-label={`Editar vínculo de ${mapping.code}`}
                        onClick={() => {
                          setError('')
                          setSuccess('')
                          setEditing(mapping)
                          setUserId(users.get(mapping.user_id)?.active ? mapping.user_id : '')
                        }}>
                        Editar vínculo
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ))}
        {data && (
          <form onSubmit={create} className="space-y-3 rounded-md border p-4">
            <fieldset disabled={disabled} className="space-y-3">
              {editing ? (
                <p className="break-words text-sm">
                  Editando <strong>{editing.code}</strong> · Usuário atual: {userLabel(users.get(editing.user_id))}
                </p>
              ) : (
                <div className="space-y-1">
                  <Label htmlFor={`${id}-code`}>Opção do campo Responsável</Label>
                  <Input id={`${id}-code`} value={code} maxLength={MAX_CODE_LENGTH}
                    placeholder="Ex.: Vendedor 12" aria-describedby={`${id}-hint`}
                    onChange={(event) => setCode(event.target.value)} />
                  <p id={`${id}-hint`} className="text-sm text-muted-foreground">
                    Digite a opção exatamente como está configurada no ActiveCampaign (ex.: Vendedor 12).
                  </p>
                </div>
              )}
              <div className="space-y-1">
                <Label htmlFor={`${id}-user`}>Usuário no aplicativo</Label>
                <select ref={userSelect} id={`${id}-user`} value={userId} onChange={(event) => setUserId(event.target.value)}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">Selecione um usuário ativo</option>
                  {activeUsers.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
                </select>
              </div>
              {editing ? (
                <div className="flex flex-wrap gap-2">
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button type="button" disabled={!userId || userId === editing.user_id}>
                        Reatribuir vínculo
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Confirmar reatribuição?</AlertDialogTitle>
                        <AlertDialogDescription className="break-words">
                          A opção <strong>{editing.code}</strong> deixará de apontar para{' '}
                          <strong>{userLabel(users.get(editing.user_id))}</strong> e passará a apontar para{' '}
                          <strong>{userLabel(users.get(userId))}</strong> no aplicativo.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction onClick={() => void save(editing.code, editing.user_id)}>
                          Confirmar reatribuição
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                  <Button type="button" variant="outline" onClick={clearForm}>Cancelar edição</Button>
                </div>
              ) : <Button type="submit">Criar vínculo</Button>}
            </fieldset>
            {activeUsers.length === 0 && <p className="text-sm text-muted-foreground">Não há usuários ativos disponíveis.</p>}
          </form>
        )}
      </CardContent>
    </Card>
  )
}
