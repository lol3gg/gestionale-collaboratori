import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../auth/AuthProvider'
import {
  createCollaborator,
  decideSignup,
  getCollaborators,
  listPeople,
  queryKeys,
  resetCollaboratorPassword,
  deleteCollaborator,
  setCollaboratorActive,
  setCollaboratorSettori,
  updateCollaborator,
} from '../lib/api'
import { errorMessage } from '../lib/validators'
import type { Collaborator, CollaboratorDraft } from '../types'
import { useToast } from '../components/ui/Toast'

export function useCollaborators() {
  return useQuery({
    queryKey: queryKeys.collaborators,
    queryFn: getCollaborators,
  })
}

export function usePeople() {
  return useQuery({
    queryKey: queryKeys.people,
    queryFn: listPeople,
    staleTime: 60_000,
  })
}

function useRefreshCollaboratorData() {
  const queryClient = useQueryClient()
  const { refreshProfile } = useAuth()
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.collaborators }),
      queryClient.invalidateQueries({ queryKey: queryKeys.people }),
      queryClient.invalidateQueries({ queryKey: ['companies'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['call-queue'] }),
      refreshProfile(),
    ])
  }
}

export function useCreateCollaborator() {
  const refresh = useRefreshCollaboratorData()
  const toast = useToast()
  return useMutation({
    mutationFn: (input: CollaboratorDraft) => createCollaborator(input),
    onSuccess: async () => {
      await refresh()
      toast.success('Collaboratore creato')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useUpdateCollaborator() {
  const refresh = useRefreshCollaboratorData()
  const toast = useToast()
  return useMutation({
    mutationFn: (input: CollaboratorDraft & { user_id: string; actor_id: string }) =>
      updateCollaborator(input.user_id, input, input.actor_id),
    onSuccess: async () => {
      await refresh()
      toast.success('Collaboratore aggiornato')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useSetCollaboratorActive() {
  const refresh = useRefreshCollaboratorData()
  const toast = useToast()
  return useMutation({
    mutationFn: (input: { user_id: string; active: boolean; actor_id: string }) =>
      setCollaboratorActive(input.user_id, input.active, input.actor_id),
    onSuccess: async (_data, input) => {
      await refresh()
      toast.success(input.active ? 'Account riattivato' : 'Collaboratore disattivato')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useDeleteCollaborator() {
  const refresh = useRefreshCollaboratorData()
  const toast = useToast()
  return useMutation({
    mutationFn: (userId: string) => deleteCollaborator(userId),
    onSuccess: async () => {
      await refresh()
      toast.success('Accesso eliminato')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useResetCollaboratorPassword() {
  const toast = useToast()
  return useMutation({
    mutationFn: (input: { user_id: string; password: string; actor_id: string }) =>
      resetCollaboratorPassword(input.user_id, input.password, input.actor_id),
    onSuccess: () => {
      toast.success('Password aggiornata')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useDecideSignup() {
  const refresh = useRefreshCollaboratorData()
  const toast = useToast()
  return useMutation({
    mutationFn: (input: { user_id: string; accept: boolean; settore_ids?: string[] }) =>
      decideSignup(input.user_id, input.accept, input.settore_ids ?? []),
    onSuccess: async (_data, input) => {
      await refresh()
      toast.success(input.accept ? 'Accesso accettato' : 'Richiesta rifiutata')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useSetCollaboratorSettori() {
  const refresh = useRefreshCollaboratorData()
  const toast = useToast()
  return useMutation({
    mutationFn: (input: { collaborator: Collaborator; settore_ids: string[] }) =>
      setCollaboratorSettori(input.collaborator, input.settore_ids),
    onSuccess: async () => {
      await refresh()
      toast.success('Settori aggiornati')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}
