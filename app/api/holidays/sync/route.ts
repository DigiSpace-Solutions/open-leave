import { NextRequest, NextResponse } from 'next/server'
import { createClient as createServerClient } from '@/lib/supabase/server'
import { createClient } from '@supabase/supabase-js'

interface NagerHoliday {
  date: string
  name: string
  localName: string
  countryCode: string
  fixed: boolean
  global: boolean
  counties: string[] | null
  types: string[]
}

function createAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

// Australian holidays that keep their own date when an extra weekday is given for a weekend.
// The source lists only the weekday, under the plain name. (Australia Day isn't here: it moves instead.)
const AU_FIXED_DAYS: Record<string, { name: string; day: string }> = {
  "New Year's Day": { name: "New Year's Day", day: '01-01' },
  'Anzac Day': { name: 'Anzac Day', day: '04-25' },
  'Christmas Day': { name: 'Christmas Day', day: '12-25' },
  "St. Stephen's Day": { name: 'Boxing Day', day: '12-26' },
}

export async function POST(request: NextRequest) {
  // Verify caller is admin
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (profile?.role !== 'admin' && profile?.role !== 'viewer') {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403 })
  }

  const { countryCode, year, region } = await request.json()

  if (!countryCode || !/^[A-Z]{2}$/.test(countryCode)) {
    return NextResponse.json({ message: 'Invalid country code' }, { status: 400 })
  }

  if (region && (typeof region !== 'string' || !/^[A-Z]{2}-[A-Z0-9]{1,3}$/.test(region) || !region.startsWith(`${countryCode}-`))) {
    return NextResponse.json({ message: 'Invalid state' }, { status: 400 })
  }

  const targetYear = year ?? new Date().getFullYear()
  if (!Number.isInteger(targetYear) || targetYear < 2000 || targetYear > 2100) {
    return NextResponse.json({ message: 'Invalid year' }, { status: 400 })
  }

  // Fetch from Nager.Date public API (free, no key required)
  const res = await fetch(
    `https://date.nager.at/api/v3/PublicHolidays/${targetYear}/${countryCode}`,
    { next: { revalidate: 86400 } } // Cache 24h
  )

  if (!res.ok) {
    if (res.status === 404) {
      return NextResponse.json(
        { message: `No holiday data found for country "${countryCode}" in ${targetYear}` },
        { status: 404 }
      )
    }
    return NextResponse.json({ message: 'Failed to fetch holidays from provider' }, { status: 502 })
  }

  const holidays: NagerHoliday[] = await res.json()

  // National holidays, plus the chosen state's own. One per date, as the table allows.
  const seen = new Set<string>()
  const selected = holidays.filter(
    (h) => (h.global || (region && h.counties?.includes(region))) && !seen.has(h.date) && seen.add(h.date)
  )

  if (selected.length === 0) {
    return NextResponse.json({ message: 'No holidays found' }, { status: 404 })
  }

  const adminClient = createAdminClient()

  // Delete existing holidays for this year before re-importing
  await adminClient
    .from('public_holidays')
    .delete()
    .gte('date', `${targetYear}-01-01`)
    .lte('date', `${targetYear}-12-31`)

  // Upsert all holidays
  const rows = selected.flatMap((h) => {
    const description = `Public holiday in ${h.global ? countryCode : region}`
    const fixed = countryCode === 'AU' ? AU_FIXED_DAYS[h.name] : undefined
    if (!fixed) {
      return [{ name: h.localName !== h.name ? `${h.localName} (${h.name})` : h.name, date: h.date, description }]
    }

    const actualDate = `${targetYear}-${fixed.day}`
    if (h.date === actualDate) return [{ name: fixed.name, date: h.date, description }]

    const additional = { name: `${fixed.name} (additional day)`, date: h.date, description }
    if (seen.has(actualDate)) return [additional]
    seen.add(actualDate)
    return [{ name: fixed.name, date: actualDate, description }, additional]
  })

  const { error } = await adminClient.from('public_holidays').insert(rows)

  if (error) {
    return NextResponse.json({ message: error.message }, { status: 500 })
  }

  return NextResponse.json({ inserted: rows.length, year: targetYear, countryCode })
}
