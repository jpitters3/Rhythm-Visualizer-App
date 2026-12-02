/**
 * tekmatix-sync
 *
 * Admin-only "Sync with Tekmatix" for the Clients page (js/clients-sync.js):
 *   { action: 'check' }                      → { missing, unlinked, tekmatixOnly, counts, canWrite }
 *   { action: 'push', people: [{ userId, firstName?, lastName? }] }
 *                                            → Panafide accounts → Tekmatix contacts, with the
 *                                              names the admin confirmed (blank = keep)
 *   { action: 'invite', contactIds, redirectTo } → emails Panafide invites to Tekmatix contacts
 *
 * Staging shares the real Tekmatix account, so push and invite only run on
 * production. Rules live in ../_shared/tekmatix-contact.ts.
 * Secrets: TEKMATIX_API_TOKEN.
 */

import { adminUser, serviceClient } from '../_shared/admin.ts'
import { allContacts, tekmatix, upsertContact, type Tekmatix } from '../_shared/tekmatix.ts'
import { compareAccounts, contactName, type PanafideUser } from '../_shared/tekmatix-contact.ts'

const PRODUCTION_PROJECT = 'ycdlqkaymkgpbpgtqubs'
const MAX_PER_CALL = 50
const BATCH_SIZE = 5 // HighLevel allows ~100 requests / 10s
const PROFILE_FIELDS = 'user_id, first_name, last_name, role, subscription_tier, subscription_status, subscription_expires_at, handpan_scale'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })

type Supabase = ReturnType<typeof serviceClient>

const canWrite = () => (Deno.env.get('SUPABASE_URL') ?? '').includes(PRODUCTION_PROJECT)

async function panafideUsers(supabase: Supabase): Promise<PanafideUser[]> {
  const users: { id: string, email?: string, created_at: string }[] = []
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    users.push(...data.users)
    if (data.users.length < 1000) break
  }
  const { data: profiles, error } = await supabase.from('profiles').select(PROFILE_FIELDS)
  if (error) throw error
  const byId = new Map(profiles.map(p => [p.user_id, p]))
  return users
    .filter(u => u.email)
    .map(u => ({ ...byId.get(u.id), id: u.id, email: u.email!, created_at: u.created_at }))
}

async function inBatches<T, R>(items: T[], work: (item: T) => Promise<R>) {
  const results: R[] = []
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    results.push(...await Promise.all(items.slice(i, i + BATCH_SIZE).map(work)))
  }
  return results
}

interface Person { userId: string, firstName?: string, lastName?: string }

async function push(supabase: Supabase, api: Tekmatix, people: Person[]) {
  const byId = new Map(people.map(p => [p.userId, p]))
  const users = (await panafideUsers(supabase)).filter(u => byId.has(u.id))
  const results = await inBatches(users, async (u) => {
    const names = byId.get(u.id)!
    const clean = (s?: string) => (typeof s === 'string' ? s.trim().slice(0, 80) : '')
    try {
      await upsertContact(api, {
        ...u,
        first_name: clean(names.firstName) || u.first_name,
        last_name: clean(names.lastName) || u.last_name,
      })
      return { userId: u.id, ok: true }
    } catch (err) {
      console.error('[tekmatix-sync] push failed', u.id, err)
      return { userId: u.id, ok: false }
    }
  })
  return { sent: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).map(r => r.userId) }
}

// Creates the Panafide account (it gets its profile on first sign-in, from
// these names) and links the contact to it straight away.
async function invite(supabase: Supabase, api: Tekmatix, contactIds: string[], redirectTo?: string) {
  const results = await inBatches(contactIds, async (id) => {
    try {
      const { contact } = await api(`/contacts/${id}`)
      if (!contact?.email) return { contactId: id, ok: false, reason: 'No email on this contact' }
      const { data, error } = await supabase.auth.admin.inviteUserByEmail(contact.email, {
        data: { first_name: contact.firstName ?? null, last_name: contact.lastName ?? null },
        ...(redirectTo ? { redirectTo } : {}),
      })
      if (error) return { contactId: id, ok: false, reason: error.message }
      await upsertContact(api, { id: data.user.id, email: contact.email, created_at: data.user.created_at })
      return { contactId: id, ok: true, name: contactName(contact) }
    } catch (err) {
      console.error('[tekmatix-sync] invite failed', id, err)
      return { contactId: id, ok: false, reason: 'Something went wrong' }
    }
  })
  return { invited: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok) }
}

const idList = (value: unknown) =>
  [...new Set((Array.isArray(value) ? value : []).map(String).filter(Boolean))]

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const token = Deno.env.get('TEKMATIX_API_TOKEN')
  if (!token) return reply({ error: 'TEKMATIX_API_TOKEN not set' }, 500)
  if (!await adminUser(req)) return reply({ error: 'Admins only' }, 403)

  let body: any
  try {
    body = await req.json()
  } catch {
    return reply({ error: 'Invalid JSON' }, 400)
  }

  const supabase = serviceClient()
  const api = tekmatix(token)

  try {
    if (body?.action === 'check') {
      const [users, contacts] = await Promise.all([panafideUsers(supabase), allContacts(api)])
      return reply({
        ...compareAccounts(users, contacts),
        counts: { panafide: users.length, tekmatix: contacts.length },
        canWrite: canWrite(),
        checkedAt: new Date().toISOString(),
      })
    }

    if (body?.action === 'push' || body?.action === 'invite') {
      if (!canWrite()) return reply({ error: 'Syncing only runs on panafide.com: staging shares the real Tekmatix account.' }, 409)
      const people: Person[] = body.action === 'push'
        ? (Array.isArray(body.people) ? body.people : idList(body.userIds).map(userId => ({ userId })))
          .filter((p: Person) => p && typeof p.userId === 'string')
        : []
      const ids = body.action === 'push' ? people.map(p => p.userId) : idList(body.contactIds)
      if (!ids.length) return reply({ error: 'Nothing chosen' }, 400)
      if (ids.length > MAX_PER_CALL) return reply({ error: `At most ${MAX_PER_CALL} at a time` }, 400)
      const result = body.action === 'push'
        ? await push(supabase, api, people)
        : await invite(supabase, api, ids, typeof body.redirectTo === 'string' ? body.redirectTo : undefined)
      console.log('[tekmatix-sync]', body.action, ids.length, result)
      return reply(result)
    }

    return reply({ error: 'action must be check, push or invite' }, 400)
  } catch (err) {
    console.error('[tekmatix-sync]', err)
    return reply({ error: 'Tekmatix request failed' }, 502)
  }
})
