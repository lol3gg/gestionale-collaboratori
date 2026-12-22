import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useToast } from '../components/ui/Toast'
import {
  addExplanationExtraSlot,
  blockExplanationSlot,
  bookExplanation,
  cancelEmptyExplanationSlot,
  cancelExplanation,
  getExplanationBlockedSlots,
  getExplanationBookings,
  getOccupiedSlots,
  getExplanationExtraSlots,
  moveExplanation,
  queryKeys,
  removeExplanationExtraSlot,
  unblockExplanationSlot,
} from '../lib/api'
import { useActiveSettoreId, useSector } from '../lib/sector'
import { errorMessage } from '../lib/validators'
import type {
  Actor,
  AddExplanationExtraSlotInput,
  BlockExplanationSlotInput,
  BookExplanationInput,
  Profile,
} from '../types'

function toActor(profile: Profile): Actor {
  return { id: profile.id, full_name: profile.full_name, role: profile.role }
}

function useRefreshCalendar() {
  const queryClient = useQueryClient()
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['explanation-bookings'] }),
      queryClient.invalidateQueries({ queryKey: queryKeys.extraSlots }),
      queryClient.invalidateQueries({ queryKey: queryKeys.blockedSlots }),
    ])
  }
}

export function useExplanationBookings(profile: Profile | null) {
  const settoreId = useActiveSettoreId()
  const sectorReady = useSector().ready
  return useQuery({
    queryKey: settoreId ? queryKeys.bookings(settoreId) : ['explanation-bookings', 'pending'],
    queryFn: () => getExplanationBookings(),
    enabled: profile !== null && sectorReady && Boolean(settoreId),
    placeholderData: keepPreviousData,
    refetchInterval: 45_000,
    refetchOnWindowFocus: true,
  })
}

export function useOccupiedSlots(profile: Profile | null, fromIso: string, toIso: string) {
  return useQuery({
    queryKey: queryKeys.occupiedSlots(fromIso, toIso),
    queryFn: () => getOccupiedSlots(fromIso, toIso),
    enabled: profile !== null && Boolean(fromIso && toIso),
    placeholderData: keepPreviousData,
    refetchInterval: 45_000,
    refetchOnWindowFocus: true,
  })
}

export function useExplanationExtraSlots(profile: Profile | null) {
  return useQuery({
    queryKey: queryKeys.extraSlots,
    queryFn: () => getExplanationExtraSlots(),
    enabled: profile !== null,
    placeholderData: keepPreviousData,
    refetchInterval: 45_000,
    refetchOnWindowFocus: true,
  })
}

export function useExplanationBlockedSlots(profile: Profile | null) {
  return useQuery({
    queryKey: queryKeys.blockedSlots,
    queryFn: () => getExplanationBlockedSlots(),
    enabled: profile !== null,
    placeholderData: keepPreviousData,
    refetchInterval: 45_000,
    refetchOnWindowFocus: true,
  })
}

export function useBookExplanation(profile: Profile | null) {
  const refresh = useRefreshCalendar()
  const toast = useToast()
  return useMutation({
    mutationFn: (input: BookExplanationInput) => {
      if (!profile) throw new Error('Sessione non disponibile')
      return bookExplanation(input, toActor(profile))
    },
    onSuccess: async () => {
      await refresh()
      toast.success('Call di spiegazione fissata')
    },
    onError: async (error) => {
      toast.error(errorMessage(error))
      const message = errorMessage(error).toLowerCase()
      if (message.includes('già prenotat') || message.includes('gia prenotat') || message.includes('occupat')) {
        await refresh()
      }
    },
  })
}

export function useMoveExplanation(profile: Profile | null) {
  const refresh = useRefreshCalendar()
  const toast = useToast()
  return useMutation({
    mutationFn: (input: { bookingId: string; startsAt: string }) => {
      if (!profile) throw new Error('Sessione non disponibile')
      return moveExplanation(input.bookingId, input.startsAt)
    },
    onSuccess: async () => {
      await refresh()
      toast.success('Call spostata. Lo slot precedente è di nuovo libero.')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useCancelExplanation(profile: Profile | null) {
  const refresh = useRefreshCalendar()
  const toast = useToast()
  return useMutation({
    mutationFn: (id: string) => {
      if (!profile) throw new Error('Sessione non disponibile')
      return cancelExplanation(id, toActor(profile))
    },
    onSuccess: async () => {
      await refresh()
      toast.success('Prenotazione annullata')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useAddExplanationExtraSlot(profile: Profile | null) {
  const refresh = useRefreshCalendar()
  const toast = useToast()
  return useMutation({
    mutationFn: (input: AddExplanationExtraSlotInput) => {
      if (!profile) throw new Error('Sessione non disponibile')
      return addExplanationExtraSlot(input, toActor(profile))
    },
    onSuccess: async () => {
      await refresh()
      toast.success('Orario aggiunto')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useRemoveExplanationExtraSlot(profile: Profile | null) {
  const refresh = useRefreshCalendar()
  const toast = useToast()
  return useMutation({
    mutationFn: (id: string) => {
      if (!profile) throw new Error('Sessione non disponibile')
      return removeExplanationExtraSlot(id, toActor(profile))
    },
    onSuccess: async () => {
      await refresh()
      toast.success('Orario rimosso')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useCancelEmptyExplanationSlot(profile: Profile | null) {
  const refresh = useRefreshCalendar()
  const toast = useToast()
  return useMutation({
    mutationFn: (input: { dateKey: string; startMin: number; extraId?: string }) => {
      if (!profile) throw new Error('Sessione non disponibile')
      return cancelEmptyExplanationSlot(input, toActor(profile))
    },
    onSuccess: async () => {
      await refresh()
      toast.success('Slot annullato: i collaboratori non lo vedono più')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useBlockExplanationSlot(profile: Profile | null) {
  const refresh = useRefreshCalendar()
  const toast = useToast()
  return useMutation({
    mutationFn: (input: BlockExplanationSlotInput) => {
      if (!profile) throw new Error('Sessione non disponibile')
      return blockExplanationSlot(input, toActor(profile))
    },
    onSuccess: async () => {
      await refresh()
      toast.success('Slot annullato')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useUnblockExplanationSlot(profile: Profile | null) {
  const refresh = useRefreshCalendar()
  const toast = useToast()
  return useMutation({
    mutationFn: (id: string) => {
      if (!profile) throw new Error('Sessione non disponibile')
      return unblockExplanationSlot(id, toActor(profile))
    },
    onSuccess: async () => {
      await refresh()
      toast.success('Slot riaperto')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}
