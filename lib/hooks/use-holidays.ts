'use client'

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { toast } from 'sonner'
import type { PublicHoliday } from '@/lib/types'

const supabase = createClient()

/** One year's holidays or, without a year, everything from the start of this year onwards. */
export function useHolidays(year?: number) {
  const from = year ?? new Date().getFullYear()

  return useQuery({
    queryKey: ['holidays', from, year ? 'year' : 'onwards'],
    queryFn: async () => {
      let query = supabase.from('public_holidays').select('*').gte('date', `${from}-01-01`).order('date')
      if (year) query = query.lte('date', `${year}-12-31`)
      const { data, error } = await query

      if (error) throw error
      return data as PublicHoliday[]
    },
  })
}

export function useCreateHoliday() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (payload: { name: string; date: string; description?: string }) => {
      const { data, error } = await supabase
        .from('public_holidays')
        .insert(payload)
        .select()
        .single()

      if (error) throw error
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['holidays'] })
      toast.success('Holiday added!')
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to add holiday')
    },
  })
}

export function useDeleteHoliday() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('public_holidays').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['holidays'] })
      toast.success('Holiday removed!')
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to remove holiday')
    },
  })
}

export function useSyncHolidays() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ countryCode, year, region }: { countryCode: string; year: number; region?: string }) => {
      const res = await fetch('/api/holidays/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ countryCode, year, region }),
      })

      const data = await res.json()
      if (!res.ok) throw new Error(data.message || 'Failed to sync holidays')
      return data as { inserted: number; year: number; countryCode: string }
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['holidays'] })
      toast.success(`Imported ${data.inserted} public holidays for ${data.year}`)
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to sync holidays')
    },
  })
}
