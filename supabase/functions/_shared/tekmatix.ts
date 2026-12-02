// Tekmatix (HighLevel API v2) client shared by the Tekmatix edge functions.

import { contactBody, type Contact, type PanafideUser } from './tekmatix-contact.ts'

const API = 'https://services.leadconnectorhq.com'
const PAGE = 100
const MAX_PAGES = 50

export const locationId = () => Deno.env.get('TEKMATIX_LOCATION_ID') ?? 'UoK8VlrzTaf0VmOFilzH'

type Json = Record<string, any>

export function tekmatix(token: string) {
  return async (path: string, init: RequestInit = {}): Promise<Json> => {
    const res = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        Version: '2021-07-28',
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    })
    if (!res.ok) throw new Error(`${path.split('?')[0]} → ${res.status} ${(await res.text()).slice(0, 200)}`)
    return res.json()
  }
}

export type Tekmatix = ReturnType<typeof tekmatix>

export async function allContacts(api: Tekmatix): Promise<Contact[]> {
  const contacts: Contact[] = []
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { contacts: batch = [] } = await api('/contacts/search', {
      method: 'POST',
      body: JSON.stringify({ locationId: locationId(), pageLimit: PAGE, page }),
    })
    contacts.push(...batch)
    if (batch.length < PAGE) break
  }
  return contacts
}

// Creates or updates the contact for a Panafide user, matched on email.
export async function upsertContact(api: Tekmatix, user: PanafideUser) {
  const { contact } = await api('/contacts/upsert', {
    method: 'POST',
    body: JSON.stringify(contactBody(locationId(), user)),
  })
  return contact?.id as string | undefined
}
