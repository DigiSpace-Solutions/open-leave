import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'

const idSchema = z.string().uuid()
const bodySchema = z.object({
  // 72 is the most bcrypt (used by Supabase) can handle
  password: z.string().min(8, 'Password must be at least 8 characters').max(72, 'Password must be at most 72 characters'),
})

/** Admin sets a temporary password for someone else. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  const { data: caller } = await supabase.from('profiles').select('role, is_active').eq('id', user.id).single()
  if (caller?.role !== 'admin' || caller.is_active === false) {
    return NextResponse.json({ message: 'Only an admin can reset passwords' }, { status: 403 })
  }

  const id = idSchema.safeParse((await params).id)
  if (!id.success) return NextResponse.json({ message: 'Unknown person' }, { status: 400 })
  // Your own password needs the current one, so an unattended admin session can't take over the account
  if (id.data === user.id) {
    return NextResponse.json({ message: 'Use "Change password" in the menu for your own account' }, { status: 400 })
  }

  const body = bodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) return NextResponse.json({ message: body.error.issues[0].message }, { status: 400 })

  try {
    const { error } = await createAdminClient().auth.admin.updateUserById(id.data, { password: body.data.password })
    if (error) return NextResponse.json({ message: error.message }, { status: error.status ?? 400 })
  } catch (err) {
    console.error('Password reset failed', err)
    return NextResponse.json({ message: 'Password reset is not available right now' }, { status: 500 })
  }

  console.info(`Password reset: admin ${user.id} reset user ${id.data}`)
  return NextResponse.json({ success: true })
}
