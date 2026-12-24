import { createPublicKey, verify } from 'node:crypto';

// Only the public verification key belongs in this list. Guest passes are
// signed offline for one event and guest ID and never enter the roster.
const guests = [
  {
    event: 'civil-war-2026', key: 'guest:zip', name: 'Zip',
    publicKey: createPublicKey({
      key: Buffer.from('MCowBQYDK2VwAyEAzipXewWgRqwwZgD14rRrVjvJB7giSoqePEzimfoWfeg=', 'base64'), type: 'spki', format: 'der'
    })
  }
];

export function predictionGuests(event) {
  return guests.filter(guest => guest.event === event);
}

export function guestKey(code, invitations) {
  const encoded = /^FTAP-GUEST-([A-Za-z0-9_-]{86})$/.exec(code)?.[1];
  if (!encoded) return null;
  const signature = Buffer.from(encoded, 'base64url');
  if (signature.toString('base64url') !== encoded) return null;
  const guest = invitations.find(invite => verify(null,
    Buffer.from('ftap:predictions:' + invite.event + ':' + invite.key), invite.publicKey, signature));
  return guest?.key ?? null;
}
