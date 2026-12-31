'use client'

import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useLeaveBalances, useSetLeaveAllowances } from '@/lib/hooks/use-leaves'
import { useLeaveTypes } from '@/lib/hooks/use-leave-types'
import { cn, financialYear, formatFinancialYear } from '@/lib/utils'
import type { Profile } from '@/lib/types'

interface LeaveBalancesDialogProps {
  user: Profile
  onClose: () => void
}

export function LeaveBalancesDialog({ user, onClose }: LeaveBalancesDialogProps) {
  const year = financialYear()
  const balancesQuery = useLeaveBalances(user.id)
  const typesQuery = useLeaveTypes(true)
  const save = useSetLeaveAllowances()
  // Only what was typed, so untouched rows always show the saved value
  const [edits, setEdits] = useState<Record<string, string>>({})

  const rows = (typesQuery.data ?? []).map((type) => {
    const balance = balancesQuery.data?.find((b) => b.leave_type_id === type.id)
    const saved = balance ? String(balance.total_days) : ''
    const value = edits[type.id] ?? saved
    const used = balance?.used_days ?? 0
    return { type, value, used, hasBalance: !!balance, changed: value !== saved, left: Math.round((Number(value) - used) * 10) / 10 }
  })
  const changed = rows.filter((r) => r.changed)

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    save.mutate(
      {
        userId: user.id,
        year,
        allowances: changed.map((r) => ({ leave_type_id: r.type.id, total_days: Number(r.value) })),
      },
      { onSuccess: onClose }
    )
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Leave balances: {user.full_name}</DialogTitle>
          <DialogDescription>
            {formatFinancialYear(year)}, in days. Used days come from approved leave.
          </DialogDescription>
        </DialogHeader>

        {balancesQuery.isError || typesQuery.isError ? (
          <p className="py-6 text-sm text-destructive">Couldn&apos;t load leave balances. Close this and try again.</p>
        ) : balancesQuery.isLoading || typesQuery.isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="pb-2 text-left font-medium">Leave type</th>
                  <th className="pb-2 text-right font-medium">Allowance</th>
                  <th className="pb-2 text-right font-medium">Used</th>
                  <th className="pb-2 text-right font-medium">Left</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map(({ type, value, used, hasBalance, left }) => (
                  <tr key={type.id}>
                    <td className="py-2 pr-2">{type.name}</td>
                    <td className="py-2">
                      <Input
                        type="number"
                        min={0}
                        max={999}
                        step={0.1}
                        required={hasBalance}
                        placeholder="Not set"
                        aria-label={`${type.name} allowance in days`}
                        className="ml-auto h-8 w-24 text-right"
                        value={value}
                        onChange={(e) => setEdits((prev) => ({ ...prev, [type.id]: e.target.value }))}
                      />
                    </td>
                    <td className="py-2 pl-3 text-right tabular-nums text-muted-foreground">{used}</td>
                    <td className={cn('py-2 pl-3 text-right font-medium tabular-nums', left < 0 && 'text-destructive')}>
                      {value === '' ? '—' : left}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
              <Button type="submit" loading={save.isPending} disabled={changed.length === 0}>Save</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
