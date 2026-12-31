'use client'

import { useState, type FormEvent } from 'react'
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useResetPassword } from '@/lib/hooks/use-users'
import type { Profile } from '@/lib/types'

/** 16 random characters, without look-alikes (0/o, 1/l) as it may be read out loud. */
function generatePassword() {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789' // 32 characters, so % is unbiased
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => chars[n % chars.length]).join('')
}

interface ResetPasswordDialogProps {
  user: Profile
  onClose: () => void
}

export function ResetPasswordDialog({ user, onClose }: ResetPasswordDialogProps) {
  const [password, setPassword] = useState(generatePassword)
  const reset = useResetPassword()

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    reset.mutate({ id: user.id, password })
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(password)
      toast.success('Password copied')
    } catch {
      toast.error("Couldn't copy. Select the password and copy it yourself.")
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reset password: {user.full_name}</DialogTitle>
          <DialogDescription>
            {reset.isSuccess
              ? 'Password reset. Copy it now, as it won’t be shown again, and share it privately.'
              : 'Their current password will stop working. Ask them to change this one after they sign in.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="temporaryPassword">Temporary password</Label>
            <div className="flex gap-2">
              <Input
                id="temporaryPassword"
                className="font-mono"
                required
                minLength={8}
                maxLength={72}
                autoComplete="off"
                spellCheck={false}
                readOnly={reset.isPending || reset.isSuccess}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <Button type="button" variant="outline" size="icon" className="shrink-0" onClick={copy} aria-label="Copy password">
                <Copy className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <DialogFooter>
            {reset.isSuccess ? (
              <Button type="button" onClick={onClose}>Done</Button>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
                <Button type="submit" loading={reset.isPending}>Reset password</Button>
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
