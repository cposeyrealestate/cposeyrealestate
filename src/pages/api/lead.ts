export const prerender = false;

import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';

/**
 * Lead submission endpoint.
 *
 * Posts leads to the BoldTrail / kvCORE vendor API using a JWT Bearer
 * token. The token is issued from BoldTrail admin → Lead Engine →
 * "My API Tokens" with either "All" or "Contacts" scope (Contacts is
 * the minimum required to create leads).
 *
 * Only failed deliveries go to restricted, expiring KV storage.
 */

// Endpoint can be overridden by env var if BoldTrail ever changes paths.
const BOLDTRAIL_API_URL =
  (import.meta.env.BOLDTRAIL_API_URL as string | undefined) ||
  'https://api.kvcore.com/v2/public/contact';

// kvCORE classifies contacts as "buyer" or "seller". Forms whose source
// indicates the lead is selling go to seller; everything else is buyer.
function dealTypeForSource(source: string | undefined): 'buyer' | 'seller' {
  if (!source) return 'buyer';
  const s = source.toLowerCase();
  if (
    s.includes('valuation') ||
    s.includes('seller') ||
    s.includes('net sheet') ||
    s.includes('home value')
  ) {
    return 'seller';
  }
  return 'buyer';
}

// Best-effort parse of "123 Main St, New Braunfels, TX 78130" into
// kvCORE's primary_address / primary_city / primary_state / primary_zip.
// Falls back gracefully when the user types a freeform address.
function parseAddress(addr: string): {
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
} {
  const parts = addr
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return {};
  if (parts.length === 1) return { street: parts[0] };

  const last = parts[parts.length - 1];
  const stateZip = last.match(/^([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/);
  const zipOnly = last.match(/^(\d{5}(?:-\d{4})?)$/);
  const stateOnly = last.match(/^([A-Za-z]{2})$/);

  let state: string | undefined;
  let zip: string | undefined;
  let city: string | undefined;
  let street: string | undefined;

  if (stateZip) {
    state = stateZip[1].toUpperCase();
    zip = stateZip[2];
    if (parts.length >= 3) {
      city = parts[parts.length - 2];
      street = parts.slice(0, -2).join(', ');
    } else {
      street = parts[0];
    }
  } else if (zipOnly) {
    zip = zipOnly[1];
    if (parts.length >= 3) {
      city = parts[parts.length - 2];
      street = parts.slice(0, -2).join(', ');
    } else {
      street = parts[0];
    }
  } else if (stateOnly) {
    state = stateOnly[1].toUpperCase();
    if (parts.length >= 3) {
      city = parts[parts.length - 2];
      street = parts.slice(0, -2).join(', ');
    } else {
      street = parts[0];
    }
  } else {
    city = last;
    street = parts.slice(0, -1).join(', ');
  }

  return { street, city, state, zip };
}

export const POST: APIRoute = async ({ request }) => {
  const apiKey = (env as any).BOLDTRAIL_API_KEY as string | undefined;

  const requestId = crypto.randomUUID();
  const timestamp = new Date().toISOString();
  const metadata = { requestId, timestamp };
  const invalid = () => json({ error: 'Invalid contact details', requestId }, 400);
  let leadData: Record<string, string>;
  const failed = async (reason: string, status: number, vendorStatus?: number) => {
    let saved = false;
    try {
      await (env as any).FAILED_LEADS.put(
        'failed:' + timestamp + ':' + requestId,
        JSON.stringify({ ...metadata, reason, vendorStatus, lead: leadData }),
        { expirationTtl: 7 * 86400 },
      );
      saved = true;
    } catch { /* Do not expose storage exceptions or request contents. */ }
    console.error('[lead]', { ...metadata, reason, vendorStatus, saved });
    return json({ error: 'Unable to confirm delivery. Please contact Cody directly.', requestId }, status);
  };

  try {
    const raw = await request.text();
    if (raw.length > 32768) return invalid();
    const body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid();
    for (const key of ['name','firstName','lastName','email','address','message','listing','listingUrl','source']) {
      if (body[key] != null && typeof body[key] !== 'string') return invalid();
    }
    const {
      name,
      firstName,
      lastName,
      email,
      phone,
      address,
      message,
      source,
      // Listing context — sent from ContactForm.astro when the user
      // inquires from a /portfolio/[id] detail page. Maps to kvCORE's
      // Property of Interest (POI) fields so the agent can see exactly
      // which property the buyer is asking about.
      listing,
      mls,
      listingUrl,
    } = body;

    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return json({ error: 'Email is required' }, 400);
    }

    // Prefer explicit firstName/lastName, otherwise split the single name field.
    let first = firstName || '';
    let last = lastName || '';
    if (!first && !last && name) {
      const parts = String(name).trim().split(/\s+/);
      first = parts[0] || '';
      last = parts.slice(1).join(' ') || '';
    }

    const finalSource = source || 'cposeyrealestate.com';

    // Compose the contact payload using kvCORE/BoldTrail field names.
    leadData = {
      first_name: first,
      last_name: last,
      email: email.trim(),
      source: finalSource,
      deal_type: dealTypeForSource(finalSource),
    };

    // kvCORE expects cell_phone_1, not "phone".
    if (phone) leadData.cell_phone_1 = String(phone).trim();

    // Map address into structured primary_* fields when possible.
    if (address) {
      const parsed = parseAddress(String(address));
      leadData.primary_address = parsed.street || String(address);
      if (parsed.city) leadData.primary_city = parsed.city;
      if (parsed.state) leadData.primary_state = parsed.state;
      if (parsed.zip) leadData.primary_zip = parsed.zip;
    }

    // Property of Interest — the listing the buyer is asking about.
    // ContactForm sends `listing` as "Street, City, ST ZIP", which we parse
    // into kvCORE's poi_* fields. MLS# stamps active_mls_id for searchability.
    if (listing) {
      const poi = parseAddress(String(listing));
      leadData.poi_address = poi.street || String(listing);
      if (poi.city) leadData.poi_city = poi.city;
      if (poi.state) leadData.poi_state = poi.state;
      if (poi.zip) leadData.poi_zip = poi.zip;
    }
    if (mls) leadData.active_mls_id = String(mls).trim();

    // Also keep a human-readable note so the agent sees full context.
    const notes: string[] = [];
    if (message) notes.push(String(message));
    if (address) notes.push(`Property: ${address}`);
    if (listing) {
      const mlsTag = mls ? ` (MLS# ${mls})` : '';
      notes.push(`Inquiring about: ${listing}${mlsTag}`);
    }
    if (listingUrl) notes.push(`Listing URL: ${listingUrl}`);
    if (notes.length) leadData.message = notes.join('\n');

  } catch {
    return invalid();
  }

  if (!apiKey) return failed('configuration', 500);
  try {
    const res = await fetch(BOLDTRAIL_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(leadData),
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
    });
    if (!res.ok) return failed('rejected', 502, res.status);
    console.log('[lead]', { ...metadata, outcome: 'accepted', vendorStatus: res.status });
    return json({ success: true, requestId }, 200);
  } catch {
    return failed('delivery_unconfirmed', 502);
  }
};

function json(data: unknown, status: number) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
