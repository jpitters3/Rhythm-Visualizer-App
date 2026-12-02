// @ts-check
const { test, expect } = require('./fixtures');
const { compareAccounts, contactBody, FIELD } = require('../supabase/functions/_shared/tekmatix-contact.ts');

const linked = (id) => [{ id: FIELD.userId, value: id }];

test.describe('Tekmatix sync rules', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'pure logic; one project is enough');
  });

  test('sorts accounts into missing, not linked and Tekmatix-only, matching emails loosely', () => {
    const users = [
      { id: 'u1', email: 'Ana@Example.com', first_name: 'Ana', created_at: '2026-01-01' },
      { id: 'u2', email: 'ben@example.com' },
      { id: 'u3', email: 'cy@example.com' },
    ];
    const contacts = [
      { id: 'c1', email: ' ana@example.com', customFields: linked('u1') },
      { id: 'c2', email: 'ben@example.com', customFields: linked('someone-else') },
      { id: 'c3', email: 'lead@example.com', firstName: 'Lee', tags: ['newsletter'] },
      { id: 'c4', email: 'client@example.com', firstName: 'Cleo', tags: ['Client Group'] },
      { id: 'c5', firstName: 'No', lastName: 'Email' },
    ];
    const { missing, unlinked, tekmatixOnly } = compareAccounts(users, contacts);

    expect(missing.map(u => u.userId)).toEqual(['u3']);
    expect(unlinked).toEqual([{ userId: 'u2', email: 'ben@example.com', name: null, signedUpAt: null, contactId: 'c2' }]);
    expect(tekmatixOnly.map(c => [c.contactId, c.isClient, c.email])).toEqual([
      ['c4', true, 'client@example.com'],
      ['c3', false, 'lead@example.com'],
      ['c5', false, null],
    ]);
  });

  test('contact upsert carries the Panafide fields and never blanks Tekmatix data', () => {
    const body = contactBody('loc', {
      id: 'u1', email: 'ana@example.com', first_name: 'Ana', last_name: '',
      role: 'student', subscription_tier: 'player_plus', subscription_status: null,
      handpan_scale: 'D Kurd', created_at: '2026-04-19T10:00:00Z',
    });
    expect(body).toEqual({
      locationId: 'loc',
      email: 'ana@example.com',
      firstName: 'Ana',
      source: 'Panafide',
      customFields: [
        { id: FIELD.userId, field_value: 'u1' },
        { id: FIELD.role, field_value: 'student' },
        { id: FIELD.tier, field_value: 'player_plus' },
        { id: FIELD.scale, field_value: 'D Kurd' },
        { id: FIELD.signedUpAt, field_value: '2026-04-19T10:00:00Z' },
      ],
    });
  });
});
