// Panafide ⇄ Tekmatix contact rules, free of Deno/Supabase imports so
// tests/tekmatix-sync.spec.js can run them.

// Custom field ids in the Tekmatix (HighLevel) location.
export const FIELD = {
  userId: 'gsyEjT0IGLQmOav4zhji',
  role: 'kLspqvj7IGLMKl87nX1q',
  tier: 'IFAgFVtjMJTnevT1PbOE',
  status: 'okctsc8QROGrwydoJ48e',
  expiresAt: 'RnnAsKyTE6qM01ysZpCx',
  scale: 'uHke5aUOXYGMskELpndo',
  signedUpAt: 'dYQUgDEsFzp3IJfbpMQI',
}

const CLIENT_TAGS = ['client mentorship', 'client group']

export interface PanafideUser {
  id: string
  email: string
  created_at?: string
  first_name?: string | null
  last_name?: string | null
  role?: string | null
  subscription_tier?: string | null
  subscription_status?: string | null
  subscription_expires_at?: string | null
  handpan_scale?: string | null
}

export interface Contact {
  id: string
  email?: string | null
  firstName?: string | null
  lastName?: string | null
  contactName?: string | null
  tags?: string[]
  customFields?: { id: string, value?: unknown }[]
}

const filled = (v: unknown) => v !== null && v !== undefined && v !== ''
const lower = (s?: string | null) => (s ?? '').trim().toLowerCase()

export const panafideIdOf = (c: Contact) =>
  (c.customFields ?? []).find(f => f.id === FIELD.userId)?.value as string | undefined

export const contactName = (c: Contact) =>
  [c.firstName, c.lastName].filter(Boolean).join(' ') || c.contactName || c.email || 'Unnamed'

export const isClient = (c: Contact) => (c.tags ?? []).some(t => CLIENT_TAGS.includes(t.toLowerCase()))

// Body for POST /contacts/upsert (matches on email). Blank Panafide values are
// left out so they can't wipe what Tekmatix already has (e.g. a Podia name).
export function contactBody(locationId: string, user: PanafideUser) {
  const fields: [string, unknown][] = [
    [FIELD.userId, user.id],
    [FIELD.role, user.role],
    [FIELD.tier, user.subscription_tier],
    [FIELD.status, user.subscription_status],
    [FIELD.expiresAt, user.subscription_expires_at],
    [FIELD.scale, user.handpan_scale],
    [FIELD.signedUpAt, user.created_at],
  ]
  return {
    locationId,
    email: user.email,
    ...(filled(user.first_name) ? { firstName: user.first_name } : {}),
    ...(filled(user.last_name) ? { lastName: user.last_name } : {}),
    source: 'Panafide',
    customFields: fields.filter(([, v]) => filled(v)).map(([id, v]) => ({ id, field_value: String(v) })),
  }
}

// What's out of step between the two sides, matched by email.
export function compareAccounts(users: PanafideUser[], contacts: Contact[]) {
  const contactByEmail = new Map(contacts.filter(c => c.email).map(c => [lower(c.email), c]))
  const userEmails = new Set(users.map(u => lower(u.email)))
  const person = (u: PanafideUser) => ({
    userId: u.id,
    email: u.email,
    name: [u.first_name, u.last_name].filter(Boolean).join(' ') || null,
    firstName: u.first_name ?? null,
    lastName: u.last_name ?? null,
    signedUpAt: u.created_at ?? null,
  })

  const missing = users.filter(u => !contactByEmail.has(lower(u.email))).map(person)
  const unlinked = users
    .filter(u => {
      const c = contactByEmail.get(lower(u.email))
      return c && panafideIdOf(c) !== u.id
    })
    .map(u => {
      const c = contactByEmail.get(lower(u.email))!
      return { ...person(u), contactId: c.id, tekmatixFirstName: c.firstName ?? null, tekmatixLastName: c.lastName ?? null }
    })
  // Linked correctly, but Tekmatix is missing a first or last name.
  const unnamed = users
    .filter(u => {
      const c = contactByEmail.get(lower(u.email))
      return c && panafideIdOf(c) === u.id && (!filled(c.firstName) || !filled(c.lastName))
    })
    .map(u => {
      const c = contactByEmail.get(lower(u.email))!
      return { ...person(u), contactId: c.id, tekmatixFirstName: c.firstName ?? null, tekmatixLastName: c.lastName ?? null }
    })
  const tekmatixOnly = contacts
    .filter(c => !userEmails.has(lower(c.email)))
    .map(c => ({ contactId: c.id, name: contactName(c), email: c.email || null, isClient: isClient(c), tags: c.tags ?? [] }))
    .sort((a, b) => Number(b.isClient) - Number(a.isClient) || a.name.localeCompare(b.name))

  return { missing, unlinked, unnamed, tekmatixOnly }
}
