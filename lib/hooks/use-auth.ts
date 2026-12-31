'use client'

import { useEffect, useState } from 'react'
import { isAuthSessionMissingError } from '@supabase/supabase-js'
import { signOutAction } from '@/app/actions/auth'
import { createClient } from '@/lib/supabase/client'
import type { Profile } from '@/lib/types'

export function useAuth() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const supabase = createClient()

  useEffect(() => {
    async function loadProfile() {
      const { data: { user }, error: userError } = await supabase.auth.getUser()
      if (!user) {
        // Session ended on the server (e.g. deactivated). Network, rate-limit or server errors shouldn't sign anyone out.
        if (isAuthSessionMissingError(userError) || userError?.status === 401 || userError?.status === 403) {
          await signOutAction()
        }
        setLoading(false)
        return
      }

      const { data, error } = await supabase
        .from('profiles')
        .select('*, department:departments(*), manager:profiles!manager_id(id, full_name, email)')
        .eq('id', user.id)
        .single()

      // No visible profile: deactivated while still signed in
      if (error?.code === 'PGRST116') await signOutAction()

      setProfile(data as Profile | null)
      setLoading(false)
    }

    loadProfile()

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        loadProfile()
      } else {
        setProfile(null)
        setLoading(false)
      }
    })

    return () => subscription.unsubscribe()
  }, [supabase]) // stable: the browser client is a singleton

  async function signOut() {
    await signOutAction()
  }

  return {
    profile,
    loading,
    signOut,
    isAdmin: profile?.role === 'admin',
    isApprover: profile?.role === 'approver' || profile?.role === 'admin',
    isViewer: profile?.role === 'viewer',
    canViewReports: profile?.role === 'admin' || profile?.role === 'approver' || profile?.role === 'viewer',
  }
}
