'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

// redirect is still used by signOutAction below

export async function loginAction(email: string, password: string) {
  const supabase = await createClient()

  const { error } = await supabase.auth.signInWithPassword({ email, password })

  if (error) {
    return {
      error: error.code === 'user_banned' ? 'Your account has been deactivated. Ask your admin for help.' : error.message,
    }
  }

  return { success: true }
}

export async function signOutAction() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}
